import { In, IsNull } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { YooCheckout, Payment, type ICreateError, type ICreatePayment, type ICheckoutCustomer } from '@a2seven/yoo-checkout';
import { Container } from 'typescript-ioc';
import _ from 'lodash';

import { BaseService } from '@server/services/app/base.service';
import { YandexMetrikaOfflineConversionService } from '@server/services/integration/yandex-metrika-offline-conversion.service';
import { TransactionStatusEnum } from '@server/types/acquiring/enums/transaction.status.enum';
import { YookassaErrorTranslate } from '@server/types/acquiring/enums/yookassa.error.translate';
import { AcquiringTransactionEntity } from '@server/db/entities/acquiring.transaction.entity';
import { AcquiringCredentialsEntity } from '@server/db/entities/acquiring.credentials.entity';
import { BullMQQueuesService } from '@microservices/sender/queues/bull-mq-queues.service';
import { getOrderPrice } from '@/utilities/order/getOrderPrice';
import { getNpdReceiptItemsTotalKopecks } from '@/utilities/order/buildNpdReceiptItems';
import { buildPaidOrderNpdReceiptItems } from '@/utilities/order/buildPaidOrderNpdReceiptItems';
import { getOrderPromotionalSnapshot } from '@/utilities/order/applyOrderPromotionalSnapshot';
import { buildAcquiringReceiptItemsFromBreakdown } from '@/utilities/order/buildAcquiringReceiptItems';
import { resolveOrderPaymentBreakdown } from '@/utilities/order/resolveOrderPaymentBreakdown';
import { moneyToKopecks } from '@/utilities/order/resolveCheckoutSettlement';
import {
  compareWebhookAndTransactionAmount,
  formatWebhookTransactionAmountMismatchMessage,
} from '@/utilities/order/resolveWebhookTransactionAmount';
import { routes } from '@/routes';
import { ItemEntity } from '@server/db/entities/item.entity';
import { ItemHistoryService, ITEM_HISTORY_FIELD_YOOKASSA_INVOICE_ID } from '@server/services/item/item.history.service';
import { ItemService } from '@server/services/item/item.service';
import { SingleUsePromotionalOrderService } from '@server/services/order/single-use-promotional-order.service';
import { OrderEntity } from '@server/db/entities/order.entity';
import { OrderStatusEnum } from '@server/types/order/enums/order.status.enum';
import { getOrderStatusTranslate } from '@/utilities/order/getOrderStatusTranslate';
import { AcquiringTypeEnum } from '@server/types/acquiring/enums/acquiring.type.enum';
import { YOOKASSA_ADMIN_ITEM_INVOICE_METADATA_PURPOSE } from '@server/types/acquiring/yookassa-admin-item-invoice.metadata';
import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import { DateFormatEnum } from '@/utilities/enums/date.format.enum';
import { getDeliveryTypeTranslate } from '@/utilities/order/getDeliveryTypeTranslate';
import { getRussianPostRussianPostTranslate } from '@/utilities/order/getRussianPostTypeTranslate';
import { formatMoscowTime } from '@shared/moscow-time';
import type { OrderInterface } from '@/types/order/Order';

type Data = {
  userName: string;
  password: string;
  orderNumber: string;
  amount: number;
  description: string;
  returnUrl: string;
  failUrl: string;
  email?: string;
};

export class AcquiringService extends BaseService {
  private readonly bullMQQueuesService = Container.get(BullMQQueuesService);

  private readonly itemHistoryService = Container.get(ItemHistoryService);

  private readonly itemService = Container.get(ItemService);

  private readonly yandexMetrikaOfflineConversionService = Container.get(YandexMetrikaOfflineConversionService);

  private readonly singleUsePromotionalOrderService = Container.get(SingleUsePromotionalOrderService);

  private readonly TAG = 'AcquiringService';

  private readonly NPD_MAX_RECEIPT_POSITIONS = 6;

  /**
   * НПД: не более 6 строк в чеке — товарные позиции с ненулевой ценой + одна строка доставки при deliveryPrice > 0.
   * Доставка 0 ₽ в чек не входит. Используется в `OrderService` и при формировании платежа.
   */
  public assertReceiptPositionsWithinLimit = (productLines: { price: number; count: number; }[], deliveryPrice: number, lang: UserLangEnum): void => {
    const deliveryLineCount = deliveryPrice ? 1 : 0;

    const npdReceiptPositionCount = productLines
      .filter((line) => line.price)
      .reduce((acc, line) => acc + line.count, 0) + deliveryLineCount;

    if (npdReceiptPositionCount > this.NPD_MAX_RECEIPT_POSITIONS) {
      const message = lang === UserLangEnum.RU
        ? `Максимум ${this.NPD_MAX_RECEIPT_POSITIONS} позиций в одном заказе (включая доставку). Доставка 0 ₽ не учитывается.`
        : `Maximum ${this.NPD_MAX_RECEIPT_POSITIONS} items per order (including delivery). Free delivery does not count as a line.`;
      throw new Error(message);
    }
  };

  public checkYookassaOrder = async (payment: Payment) => {
    try {
      this.loggerService.info(this.TAG, `Обработка уведомления от YooKassa со статусом ${payment.status} для платежа id: ${payment.id}`);

      const transaction = await AcquiringTransactionEntity.findOne({
        where: { transactionId: payment.id },
        relations: [
          'order',
          'order.user',
          'order.promotional',
          'order.promotional.items',
          'order.delivery',
          'order.positions',
          'order.positions.item',
          'order.positions.item.translations',
        ],
      });

      if (!transaction) {
        await this.clearItemYookassaInvoiceIfPaymentFinalized(payment);

        const suppressUnknownPaymentTelegram = payment.metadata?.purpose === YOOKASSA_ADMIN_ITEM_INVOICE_METADATA_PURPOSE;

        if (payment.status === 'succeeded' && !suppressUnknownPaymentTelegram) {
          this.bullMQQueuesService.sendTelegramAdminMessage({
            messageRu: `‼️Поступила оплата на сумму: <b>${payment.amount.value} ₽</b>‼️`,
            messageEn: `‼️Payment received in the amount of: <b>${payment.amount.value} ₽</b>‼️`,
          });
        }

        return;
      }

      if (transaction.status !== TransactionStatusEnum.CREATE) {
        return;
      }

      if (payment.status === 'succeeded') {
        this.logWebhookAndTransactionAmountMismatch(transaction, payment);
        await this.successfulPayment(transaction);
      } else if (payment.status === 'canceled') {
        const { reason, party } = payment.cancellation_details;

        await AcquiringTransactionEntity.update(transaction.id, {
          status: TransactionStatusEnum.REJECTED,
          reason: `[${party}]: ${YookassaErrorTranslate[reason]}`,
        });
      }
    } catch (error) {
      this.loggerService.error(this.TAG, error);
    }
  };

  public createOrder = async (order: OrderInterface | OrderEntity, type: AcquiringTypeEnum, lang: UserLangEnum) => {
    const payableRubles = getOrderPrice(order);

    if (!payableRubles) {
      return this.completeZeroAmountOrder(order);
    }

    const credential = await AcquiringCredentialsEntity.findOne({ where: { issuer: type, isDevelopment: process.env.NODE_ENV === 'development' } });

    if (!credential || credential?.deleted) {
      throw new Error(lang === UserLangEnum.RU
        ? 'Недоступна онлайн оплата для данного заказа'
        : 'Online payment is not available for this order');
    }

    const transactions = await AcquiringTransactionEntity.find({
      where: {
        status: In([TransactionStatusEnum.REJECTED, TransactionStatusEnum.PAID]),
        order: { id: order.id },
      },
    });

    const orderId = `${order.id}-1${transactions.length}`;

    this.assertReceiptPositionsWithinLimit(order.positions, order.deliveryPrice, lang);

    const paymentBreakdown = resolveOrderPaymentBreakdown(order, {
      payableKopecks: moneyToKopecks(payableRubles),
    });
    const { items, amount } = buildAcquiringReceiptItemsFromBreakdown(paymentBreakdown);

    const data: Data = {
      userName: credential.login,
      password: credential.password,
      orderNumber: orderId,
      amount,
      description: `Оплата по заказу №${order.id}`,
      returnUrl: `${process.env.NEXT_PUBLIC_PRODUCTION_HOST}/payment/success`,
      failUrl: `${process.env.NEXT_PUBLIC_PRODUCTION_HOST}/payment/error`,
    };

    const checkout = new YooCheckout({ shopId: data.userName, secretKey: data.password });

    const idempotenceKey = uuidv4();

    const { phone, name } = order.user;

    if (!phone && !name) {
      throw new Error(lang === UserLangEnum.RU
        ? 'В профиле не указаны имя пользователя или номер телефона'
        : 'The profile does not contain a username or phone number');
    }

    const keys: (keyof ICheckoutCustomer)[] = ['phone', 'full_name'];
    const values = [phone, name];

    const customer: ICheckoutCustomer = keys.reduce((acc, key, index) => {
      if (values[index]) { // Проверяем, что значение не ложное
        acc[key] = values[index];
      }
      return acc;
    }, {} as ICheckoutCustomer);

    const createPayload: ICreatePayment = {
      amount: {
        value: amount.toString(),
        currency: 'RUB',
      },
      confirmation: {
        type: 'redirect',
        return_url: data.returnUrl,
      },
      description: data.description,
      capture: true,
      receipt: {
        customer,
        items,
      },
    };

    this.loggerService.info(this.TAG, JSON.stringify(createPayload));

    try {
      this.loggerService.info(this.TAG, `Создание заявки на платёж в ${credential.issuer} для заказа №${order.id}. Параметры: ${JSON.stringify(data)}`);
      const payment = await checkout.createPayment(createPayload, idempotenceKey);
      this.loggerService.info(this.TAG, `Заявка на платёж ${payment.id} зарегистрирована.`);

      await AcquiringTransactionEntity.save({
        order: { id: order.id },
        amount: +amount,
        transactionId: payment.id,
        url: payment.confirmation.confirmation_url,
        type: credential.issuer,
      } as AcquiringTransactionEntity);
  
      return payment.confirmation.confirmation_url;

    } catch (e: unknown) {
      const error = e as ICreateError;
      this.loggerService.error(error.description);
      if (error.description === 'Idempotence key duplicated') {
        this.loggerService.info(this.TAG, `Заявка на платёж ${orderId} уже зарегистрирована в ${credential.issuer}. Поиск в базе.`);

        const transaction = await AcquiringTransactionEntity.findOne({
          where: {
            order: { id: order.id },
            status: TransactionStatusEnum.CREATE,
            type,
          },
        });

        if (!transaction) {
          throw error;
        }

        return transaction.url;
      }
      throw new Error(error.description);
    }
  };

  /**
   * Завершает заказ с нулевой суммой без ЮKassa, чека НПД и платёжного чека.
   * @param order - неоплаченный заказ с нулевым итогом
   * @returns URL страницы успешной оплаты для редиректа клиента
   */
  public completeZeroAmountOrder = async (order: OrderInterface | OrderEntity): Promise<string> => {
    const successUrl = '/payment/success';
    const transactionId = `zero-${order.id}-${uuidv4()}`;

    this.loggerService.info(
      this.TAG,
      `Заказ №${order.id} с нулевой суммой завершён без онлайн-оплаты и без чека НПД`,
    );

    const savedTransaction = await AcquiringTransactionEntity.save({
      order: { id: order.id },
      amount: 0,
      transactionId,
      url: successUrl,
      type: AcquiringTypeEnum.YOOKASSA,
    } as AcquiringTransactionEntity);

    const transaction = await AcquiringTransactionEntity.findOne({
      where: { id: savedTransaction.id },
      relations: [
        'order',
        'order.user',
        'order.promotional',
        'order.promotional.items',
        'order.delivery',
        'order.positions',
        'order.positions.item',
        'order.positions.item.translations',
      ],
    });

    if (_.isNil(transaction)) {
      throw new Error(`Не удалось загрузить нулевую транзакцию для заказа №${order.id}`);
    }

    await this.markOrderPaidFromTransaction(transaction);

    return successUrl;
  };

  /**
   * Эмулирует успешную оплату заказа без ЮKassa (non-production): создаёт транзакцию и помечает заказ оплаченным.
   * Не ставит в очередь НПД-чек, SMS, Telegram и офлайн-конверсии Метрики.
   * @param order - неоплаченный заказ с user, promotional, positions, delivery
   * @returns URL страницы успешной оплаты для редиректа клиента
   */
  public emulateSuccessfulPayment = async (order: OrderInterface | OrderEntity): Promise<string> => {
    const successUrl = '/payment/success';
    const amount = getOrderPrice(order);
    const transactionId = `emulated-${order.id}-${uuidv4()}`;

    this.loggerService.info(
      this.TAG,
      `Эмуляция успешной оплаты заказа №${order.id} (NODE_ENV=${process.env.NODE_ENV}): без ЮKassa, НПД, SMS и Метрики`,
    );

    const savedTransaction = await AcquiringTransactionEntity.save({
      order: { id: order.id },
      amount,
      transactionId,
      url: successUrl,
      type: AcquiringTypeEnum.YOOKASSA,
    } as AcquiringTransactionEntity);

    const transaction = await AcquiringTransactionEntity.findOne({
      where: { id: savedTransaction.id },
      relations: [
        'order',
        'order.user',
        'order.promotional',
        'order.promotional.items',
        'order.delivery',
        'order.positions',
        'order.positions.item',
        'order.positions.item.translations',
      ],
    });

    if (_.isNil(transaction)) {
      throw new Error(`Не удалось загрузить эмулированную транзакцию для заказа №${order.id}`);
    }

    await this.markOrderPaidFromTransaction(transaction);

    return successUrl;
  };

  /**
   * Сбрасывает `item.yookassa_invoice_id`, если платёж завершён по счёту, привязанному к товару (без записи в acquiring_transaction).
   * @param payment - объект платежа из уведомления ЮKassa
   */
  private clearItemYookassaInvoiceIfPaymentFinalized = async (payment: Payment): Promise<void> => {
    const paymentWithInvoice = payment as Payment & { invoice_details?: { id?: string; }; };
    const { invoice_details: invoiceDetails } = paymentWithInvoice;
    const invoiceId = invoiceDetails?.id;
    if (!invoiceId) {
      return;
    }
    if (payment.status !== 'succeeded' && payment.status !== 'canceled') {
      return;
    }
    const itemRow = await ItemEntity.findOne({ where: { yookassaInvoiceId: invoiceId } });
    if (!itemRow) {
      return;
    }
    await this.databaseService.getManager().transaction(async (manager) => {
      await manager.update(ItemEntity, { id: itemRow.id }, { yookassaInvoiceId: null });
      await this.itemHistoryService.persistSingleDelta(manager, itemRow.id, null, {
        field: ITEM_HISTORY_FIELD_YOOKASSA_INVOICE_ID,
        oldValue: invoiceId,
        newValue: null,
      });
    });
    await this.itemService.refreshCachedItemById(itemRow.id);
  };

  /**
   * Помечает транзакцию оплаченной и переводит заказ в NEW; инвалидирует одноразовый промокод на других неоплаченных заказах.
   * @param transaction - транзакция эквайринга со связанным заказом
   */
  private markOrderPaidFromTransaction = async (transaction: AcquiringTransactionEntity): Promise<void> => {
    const { order } = transaction;

    await this.redisService.delete(`checkOrderPayment_${order.id}`);

    await AcquiringTransactionEntity.update(transaction.id, { status: TransactionStatusEnum.PAID });
    await OrderEntity.update(order.id, { status: OrderStatusEnum.NEW });

    const promotionalSnapshot = getOrderPromotionalSnapshot(order);
    const promotionalSingleUse = promotionalSnapshot?.singleUse ?? order.promotional?.singleUse;
    if (promotionalSingleUse && order.promotional) {
      await this.singleUsePromotionalOrderService.invalidateOnUnpaidOrders(
        order.user.id,
        {
          id: order.promotional.id,
          singleUse: promotionalSingleUse,
        },
        order.id,
      );
    }
  };

  /**
   * Пишет в журнал расхождение суммы вебхука и суммы транзакции
   * @param transaction - транзакция, найденная по идентификатору платежа
   * @param payment - уведомление ЮKassa
   */
  private logWebhookAndTransactionAmountMismatch = (
    transaction: AcquiringTransactionEntity,
    payment: Payment,
  ): void => {
    const comparison = compareWebhookAndTransactionAmount(payment.amount?.value, transaction.amount);

    if (!comparison.hasMismatch) {
      return;
    }

    const { order } = transaction;
    this.loggerService.error(
      this.TAG,
      formatWebhookTransactionAmountMismatchMessage(order.id, payment.id, comparison),
    );
  };

  /**
   * Обрабатывает успешную оплату из вебхука ЮKassa: статус заказа, уведомления, НПД-чек и Метрику.
   * @param transaction - транзакция в статусе CREATE со связанным заказом
   */
  private successfulPayment = async (transaction: AcquiringTransactionEntity) => {
    try {
      const { order } = transaction;
      const paidKopecks = moneyToKopecks(transaction.amount);

      await this.markOrderPaidFromTransaction(transaction);

      if (order.user.telegramId) {
        const message = order.user.lang === UserLangEnum.RU
          ? `Заказ <b>№${order.id}</b> сменил статус с <b>${getOrderStatusTranslate(order.status, order.user.lang)}</b> на <b>${getOrderStatusTranslate(OrderStatusEnum.NEW, order.user.lang)}</b>.`
          : `Order <b>№${order.id}</b> changed status from <b>${getOrderStatusTranslate(order.status, order.user.lang)}</b> to <b>${getOrderStatusTranslate(OrderStatusEnum.NEW, order.user.lang)}</b>.`;

        this.bullMQQueuesService.sendTelegramMessage({ message, telegramId: order.user.telegramId });
      }

      const deliveryRu = getDeliveryTypeTranslate(order.delivery.type, UserLangEnum.RU);
      const deliveryEn = getDeliveryTypeTranslate(order.delivery.type, UserLangEnum.EN);

      const messageRu = [
        `‼️Оплачен заказ <b>№${order.id}</b>‼️`,
        '',
        `Сумма: <b>${getOrderPrice(order)} ₽</b>`,
        `Способ доставки: <b>${deliveryRu}</b>`,
        `Адрес доставки: <b>${order.delivery.address}</b>`,
        ...(order.delivery.type === DeliveryTypeEnum.RUSSIAN_POST && order.delivery.mailType ? [`Тип доставки: <b>${getRussianPostRussianPostTranslate(order.delivery.mailType, UserLangEnum.RU)}</b>`] : []),
        ...([DeliveryTypeEnum.RUSSIAN_POST, DeliveryTypeEnum.CDEK].includes(order.delivery.type) && order.delivery.index ? [`Индекс ПВЗ: <b>${order.delivery.index}</b>`] : []),
        ...(order.delivery.type === DeliveryTypeEnum.CDEK && order.delivery.platformStationTo ? [`Код ПВЗ клиента: <b>${order.delivery.platformStationTo}</b>`] : []),
        ...(order.delivery.type === DeliveryTypeEnum.CDEK && order.delivery.tariffName ? [`Тариф: <b>${order.delivery.tariffName}</b>`] : []),
        ...(order.delivery.type === DeliveryTypeEnum.CDEK && order.delivery.tariffDescription ? [`Описание тарифа: <b>${order.delivery.tariffDescription}</b>`] : []),
        ...(order.delivery.type === DeliveryTypeEnum.CDEK && order.delivery.deliveryFrom && order.delivery.deliveryTo ? [`Срок доставки: с <b>${formatMoscowTime(order.delivery.deliveryFrom, DateFormatEnum.DD_MM_YYYY)}</b> по <b>${formatMoscowTime(order.delivery.deliveryTo, DateFormatEnum.DD_MM_YYYY)}</b>`] : []),
        ...(order.delivery.type === DeliveryTypeEnum.PICKUP && order.delivery.deliveryDateTime ? [`Дата и время самовывоза: <b>${formatMoscowTime(order.delivery.deliveryDateTime, DateFormatEnum.DD_MM_YYYY_HH_MM)}</b>`] : []),
        ...(order.delivery.type === DeliveryTypeEnum.PICKUP && order.delivery.telegramNickname ? [`Telegram: <code>${order.delivery.telegramNickname}</code>`] : []),
        '',
        `${process.env.NEXT_PUBLIC_PRODUCTION_HOST}${routes.page.admin.allOrders}/${order.id}`,
      ];

      const messageEn = [
        `‼️Paid order <b>№${order.id}</b>‼️`,
        '',
        `Amount: <b>${getOrderPrice(order)} ₽</b>`,
        `Delivery method: <b>${deliveryEn}</b>`,
        `Delivery address: <b>${order.delivery.address}</b>`,
        ...(order.delivery.type === DeliveryTypeEnum.RUSSIAN_POST && order.delivery.mailType ? [`Delivery type: <b>${getRussianPostRussianPostTranslate(order.delivery.mailType, UserLangEnum.RU)}</b>`] : []),
        ...([DeliveryTypeEnum.RUSSIAN_POST, DeliveryTypeEnum.CDEK].includes(order.delivery.type) && order.delivery.index ? [`Pickup point index: <b>${order.delivery.index}</b>`] : []),
        ...(order.delivery.type === DeliveryTypeEnum.CDEK && order.delivery.platformStationTo ? [`Pickup point code: <b>${order.delivery.platformStationTo}</b>`] : []),
        ...(order.delivery.type === DeliveryTypeEnum.CDEK && order.delivery.tariffName ? [`Tariff: <b>${order.delivery.tariffName}</b>`] : []),
        ...(order.delivery.type === DeliveryTypeEnum.CDEK && order.delivery.tariffDescription ? [`Tariff description: <b>${order.delivery.tariffDescription}</b>`] : []),
        ...(order.delivery.type === DeliveryTypeEnum.CDEK && order.delivery.deliveryFrom && order.delivery.deliveryTo ? [`Delivery time: from <b>${formatMoscowTime(order.delivery.deliveryFrom, DateFormatEnum.DD_MM_YYYY)}</b> to <b>${formatMoscowTime(order.delivery.deliveryTo, DateFormatEnum.DD_MM_YYYY)}</b>`] : []),
        ...(order.delivery.type === DeliveryTypeEnum.PICKUP && order.delivery.deliveryDateTime ? [`Pickup date and time: <b>${formatMoscowTime(order.delivery.deliveryDateTime, DateFormatEnum.DD_MM_YYYY_HH_MM)}</b>`] : []),
        ...(order.delivery.type === DeliveryTypeEnum.PICKUP && order.delivery.telegramNickname ? [`Telegram: <code>${order.delivery.telegramNickname}</code>`] : []),
        '',
        `${process.env.NEXT_PUBLIC_PRODUCTION_HOST}${routes.page.admin.allOrders}/${order.id}`,
      ];

      const calculatedKopecks = moneyToKopecks(getOrderPrice(order));
      if (calculatedKopecks !== paidKopecks) {
        this.loggerService.error(
          this.TAG,
          `Расхождение суммы заказа №${order.id} и фактической оплаты: заказ ${calculatedKopecks / 100}, оплата ${paidKopecks / 100}`,
        );
      }

      const items = buildPaidOrderNpdReceiptItems(order, paidKopecks);
      const receiptAmountInCents = getNpdReceiptItemsTotalKopecks(items);

      if (receiptAmountInCents !== paidKopecks) {
        this.loggerService.error(
          this.TAG,
          `Расхождение суммы НПД-чека и оплаты заказа №${order.id}: чек ${receiptAmountInCents / 100}, оплата ${paidKopecks / 100}`,
          { items },
        );
      }
      this.bullMQQueuesService.sendTelegramAdminMessage({ messageRu, messageEn });
      this.bullMQQueuesService.NPDNalogCreateOrder({ order: transaction.order, items });
      await this.sendOrderPaidOfflineConversion(order);
    } catch (e) {
      this.loggerService.error(this.TAG, 'Ошибка во время занесения оплаты!', e);
    }
  };

  /**
   * Отправляет офлайн-конверсию order_paid и фиксирует идемпотентность в БД
   * @param order - оплаченный заказ с yclid
   */
  private sendOrderPaidOfflineConversion = async (order: OrderEntity): Promise<void> => {
    if (_.isNil(order.yclid)) {
      this.loggerService.warn(this.TAG, 'yclid отсутствует — order_paid не отправлен', { orderId: order.id });
      return;
    }

    if (!_.isNil(order.metricaPurchaseSentAt)) {
      return;
    }

    const uploaded = await this.yandexMetrikaOfflineConversionService.uploadOrderPaid(order);

    if (!uploaded) {
      return;
    }

    await OrderEntity.update(
      { id: order.id, metricaPurchaseSentAt: IsNull() },
      { metricaPurchaseSentAt: new Date() },
    );
  };
}
