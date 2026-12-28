import { parseArgs } from 'node:util';
import { Container } from 'typescript-ioc';
import 'dotenv/config';
import _ from 'lodash';

import { LoggerService } from '@server/services/app/logger.service';
import { DatabaseService } from '@server/db/database.service';
import { RedisService } from '@server/db/redis.service';
import { OrderService } from '@server/services/order/order.service';
import { NpdNalogService } from '@server/services/integration/npd-nalog.service';
import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import { AcquiringTransactionEntity } from '@server/db/entities/acquiring.transaction.entity';
import { TransactionStatusEnum } from '@server/types/acquiring/enums/transaction.status.enum';
import { reissuePaidOrderNpdReceipt } from '@/utilities/order/reissuePaidOrderNpdReceipt';
import { moneyToKopecks } from '@/utilities/order/resolveCheckoutSettlement';
import type { OrderEntity } from '@server/db/entities/order.entity';

const TAG = 'ReissueNpdReceipt';

/** Довыпускает НПД-чек по номеру оплаченного заказа с необязательным уведомлением */
class ReissueNpdReceiptCron {
  private readonly databaseService = Container.get(DatabaseService);

  private readonly redisService = Container.get(RedisService);

  private readonly orderService = Container.get(OrderService);

  private readonly npdNalogService = Container.get(NpdNalogService);

  public readonly loggerService = Container.get(LoggerService);

  /**
   * Инициализирует БД и Redis и обрабатывает чек по номеру заказа
   * @returns `Promise`, завершающийся выходом процесса
   */
  public start = async () => {
    const { positionals, values } = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: true,
      options: { 'no-sms': { type: 'boolean' } },
    });
    const [orderIdArgument, ...extraArguments] = positionals;
    if (!_.isEmpty(extraArguments)) {
      throw new Error('Укажите один номер заказа и при необходимости флаг --no-sms');
    }

    const orderId = this.parseOrderId(orderIdArgument);
    const sendReceiptNotification = !values['no-sms'];

    await this.databaseService.init();
    await this.redisService.init({ withoutSubscribles: true });

    this.loggerService.info(TAG, `Процесс запущен для заказа №${orderId}`);

    const order = await this.orderService.findOne({ id: orderId }, UserLangEnum.RU);
    this.assertPaidOrder(order);

    const paidKopecks = await this.resolvePaidKopecks(order);
    const reissueResult = await reissuePaidOrderNpdReceipt(
      order,
      paidKopecks,
      sendReceiptNotification,
      {
        addIncome: this.addIncome,
        logReceiptMismatch: this.logReceiptMismatch,
      },
    );

    this.loggerService.info(TAG, reissueResult.message);
    process.exit(0);
  };

  /**
   * Читает номер заказа из аргумента командной строки
   * @param orderIdArgument - сырой аргумент после имени скрипта
   * @returns целочисленный номер заказа
   */
  private parseOrderId = (orderIdArgument: string | undefined): number => {
    if (_.isEmpty(orderIdArgument)) {
      throw new Error('Необходимо указать номер заказа');
    }

    const orderId = Number(orderIdArgument);

    if (!Number.isInteger(orderId) || orderId <= 0) {
      throw new Error(`Некорректный номер заказа: ${orderIdArgument}`);
    }

    return orderId;
  };

  /**
   * Проверяет, что по заказу можно выпускать чек
   * @param order - загруженный заказ
   */
  private assertPaidOrder = (order: OrderEntity): void => {
    if (!order.isPayment) {
      throw new Error(`Заказ №${order.id} не оплачен, чек не создаётся`);
    }
  };

  /**
   * Возвращает сумму последней успешной оплаты заказа
   * @param order - оплаченный заказ
   * @returns сумма оплаты в копейках
   */
  private resolvePaidKopecks = async (order: OrderEntity): Promise<number> => {
    const paidTransactions = await AcquiringTransactionEntity.find({
      where: {
        order: { id: order.id },
        status: TransactionStatusEnum.PAID,
      },
      order: { id: 'DESC' },
    });

    if (_.isEmpty(paidTransactions)) {
      throw new Error(`У заказа №${order.id} нет успешной оплаты`);
    }

    if (paidTransactions.length > 1) {
      this.loggerService.info(
        TAG,
        `У заказа №${order.id} несколько оплат, чек подгоняется к транзакции ${paidTransactions[0].transactionId}`,
      );
    }

    return moneyToKopecks(paidTransactions[0].amount);
  };

  /**
   * Передаёт выпуск чека в сервис НПД
   * @param payload - заказ и позиции чека
   * @param options - режим уведомления покупателя
   * @returns `Promise`, завершающийся после обработки чека
   */
  private addIncome = async (
    payload: { order: OrderEntity; items: Parameters<NpdNalogService['addIncome']>[0]['items']; },
    options: { sendReceiptNotification: boolean; },
  ): Promise<void> => {
    await this.npdNalogService.addIncome(payload, options);
  };

  /**
   * Пишет в журнал расхождение суммы чека и оплаты
   * @param message - текст расхождения
   * @param items - позиции сформированного чека
   */
  private logReceiptMismatch = (
    message: string,
    items: Parameters<NpdNalogService['addIncome']>[0]['items'],
  ): void => {
    this.loggerService.error(TAG, message, { items });
  };
}

const cron = new ReissueNpdReceiptCron();

await cron.start().catch((error) => {
  cron.loggerService.error(TAG, error);
  process.exit(1);
});
