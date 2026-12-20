import { Container, Singleton } from 'typescript-ioc';
import _ from 'lodash';
import type { EntityManager } from 'typeorm';

import { SiteSettingsService } from '@server/services/settings/site-settings.service';
import { OrderEntity } from '@server/db/entities/order.entity';
import { OrderPositionEntity } from '@server/db/entities/order.position.entity';
import { DeliveryEntity } from '@server/db/entities/delivery.entity';
import { UserService } from '@server/services/user/user.service';
import { PromotionalService } from '@server/services/promotional/promotional.service';
import { KitService } from '@server/services/kit/kit.service';
import { AcquiringService } from '@server/services/acquiring/acquiring.service';
import { BaseService } from '@server/services/app/base.service';
import { OrderStatusEnum } from '@server/types/order/enums/order.status.enum';
import { AcquiringTypeEnum } from '@server/types/acquiring/enums/acquiring.type.enum';
import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import { CartService } from '@server/services/cart/cart.service';
import { CDEKService } from '@server/services/delivery/cdek.service';
import { BullMQQueuesService } from '@microservices/sender/queues/bull-mq-queues.service';
import { getNextOrderStatuses } from '@/utilities/order/getNextOrderStatus';
import { getOrderStatusTranslate } from '@/utilities/order/getOrderStatusTranslate';
import { routes } from '@/routes';
import { getOrderPrice } from '@/utilities/order/getOrderPrice';
import { calculateKitDiscount, itemMatchesKitInclude, resolveStoredDiscountSource } from '@/utilities/order/kitDiscount';
import { mapCartItemsToKitCartLines, mergeReturnedItemCounts } from '@/utilities/order/kitCheckout';
import { buildCheckoutPublicPositions } from '@/utilities/order/checkoutPublicPositions';
import { projectOrderForCheckoutResponse } from '@/utilities/order/projectOrderForCheckoutResponse';
import { projectCheckoutPublicPromotional } from '@/utilities/promotional/projectCheckoutPublicPromotional';
import { hasCheckoutPromotionalRequest, requiresStrictPromotionalValidation } from '@/utilities/order/requiresStrictPromotionalValidation';
import { buildOrderPromotionalSnapshot } from '@/utilities/order/buildOrderPromotionalSnapshot';
import { mergeOrderPromotionalFromSnapshot } from '@/utilities/order/applyOrderPromotionalSnapshot';
import { resolveCheckoutSettlement, type CheckoutExpectedTotalsInterface } from '@/utilities/order/resolveCheckoutSettlement';
import { CheckoutRecalculationReasonEnum } from '@server/types/order/enums/checkout.recalculation.reason.enum';
import { CreateOrderCheckoutTransactionOutcomeEnum } from '@server/types/order/enums/create-order.checkout.transaction.outcome.enum';
import { OrderDiscountSourceEnum } from '@server/types/order/enums/order.discount.source.enum';
import { isCreateOrderCheckoutRecalculationTransaction } from '@server/types/order/create-order.checkout.transaction.result.interface';
import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import { isMoscowCalendarDayBetween } from '@server/utilities/moscow-time';
import { PromotionalEntity } from '@server/db/entities/promotional.entity';
import type { CartItemInterface } from '@/types/cart/Cart';
import type { OrderQueryInterface } from '@server/types/order/order.query.interface';
import type { OrderOptionsInterface } from '@server/types/order/order.options.interface';
import type { ParamsIdInterface } from '@server/types/params.id.interface';
import type { PassportRequestInterface } from '@server/types/user/user.request.interface';
import type {
  CreateDeliveryInterface,
  FetchOrdersInterface,
  OrderInterface,
} from '@/types/order/Order';
import type { CreateOrderCreatedPayloadInterface, CreateOrderServiceResult } from '@server/types/order/create-order.service.result.interface';
import type { OrderPositionInterface } from '@/types/order/OrderPosition';
import type { PromotionalInterface } from '@/types/promotional/PromotionalInterface';
import type { ItemEntity } from '@server/db/entities/item.entity';

@Singleton
export class OrderService extends BaseService {
  private readonly siteSettingsService = Container.get(SiteSettingsService);

  private readonly cartService = Container.get(CartService);

  private readonly userService = Container.get(UserService);

  private readonly promotionalService = Container.get(PromotionalService);

  private readonly kitService = Container.get(KitService);

  private readonly acquiringService = Container.get(AcquiringService);

  private readonly bullMQQueuesService = Container.get(BullMQQueuesService);

  private TAG = 'OrderService';

  private createQueryBuilder = (query?: OrderQueryInterface, options?: OrderOptionsInterface) => {
    const manager = options?.manager || this.databaseService.getManager();

    const builder = manager.createQueryBuilder(OrderEntity, 'order');

    if (options?.onlyIds) {
      builder
        .select('order.id')
        .orderBy('order.id', 'DESC');

      if (query?.statuses?.length) {
        builder.andWhere('order.status IN(:...statuses)', { statuses: query.statuses });
      }

      if (!_.isNil(query?.limit) && !_.isNil(query?.offset)) {
        builder
          .limit(query.limit)
          .offset(query.offset);
      }
    } else {
      builder
        .select([
          'order.id',
          'order.created',
          'order.status',
          'order.deliveryPrice',
          'order.deleted',
          'order.comment',
          'order.receiptId',
          'order.discountSource',
          'order.promotionalSnapshot',
        ])
        .leftJoin('order.user', 'user')
        .addSelect([
          'user.id',
          'user.name',
          'user.lang',
          'user.phone',
          'user.telegramId',
          'user.telegramUsername',
        ])
        .leftJoin('order.positions', 'positions')
        .addSelect([
          'positions.id',
          'positions.price',
          'positions.discount',
          'positions.discountPrice',
          'positions.kitName',
          'positions.kitDiscountPercent',
          'positions.count',
        ])
        .leftJoin('positions.grade', 'grade')
        .addSelect('grade.id')
        .leftJoin('positions.item', 'item')
        .addSelect([
          'item.id',
          'item.translateName',
        ])
        .leftJoin('item.translations', 'translations')
        .addSelect([
          'translations.name',
          'translations.lang',
        ])
        .leftJoin('item.group', 'group')
        .addSelect([
          'group.code',
        ])
        .leftJoin('order.promotional', 'promotional')
        .addSelect([
          'promotional.id',
          'promotional.name',
          'promotional.discount',
          'promotional.discountPercent',
          'promotional.freeDelivery',
          'promotional.buyTwoGetOne',
          'promotional.singleUse',
        ])
        .leftJoin('promotional.items', 'items')
        .addSelect('items.id')
        .leftJoin('order.transactions', 'transactions')
        .addSelect([
          'transactions.id',
          'transactions.status',
        ])
        .leftJoinAndSelect('order.delivery', 'delivery')
        .leftJoin('item.images', 'images', 'images.deleted IS NULL')
        .addSelect([
          'images.id',
          'images.name',
          'images.path',
          'images.order',
        ])
        .orderBy('order.id', 'DESC')
        .addOrderBy('images.order', 'ASC');
    }

    if (options?.userId) {
      builder.andWhere('order.user = :userId', { userId: options.userId });
    }
    if (options?.ids?.length) {
      builder.andWhere('order.id IN(:...ids)', { ids: options.ids });
    }
    if (options?.withDeleted) {
      builder.withDeleted();
    }

    return builder;
  };

  public findOne = async (params: ParamsIdInterface, lang: UserLangEnum, query?: OrderQueryInterface, options?: OrderOptionsInterface) => {
    const builder = this.createQueryBuilder(query, options)
      .andWhere('order.id = :id', { id: params.id });

    const order = await builder.getOne();

    if (!order) {
      throw new Error(lang === UserLangEnum.RU
        ? `Заказа с номером #${params.id} не существует.`
        : `Order with number #${params.id} does not exist.`);
    }

    return mergeOrderPromotionalFromSnapshot(order);
  };

  public getUserOrders = async (query?: OrderQueryInterface, options?: OrderOptionsInterface) => {
    const builder = this.createQueryBuilder(query, options);

    const orders = await builder.getMany();
    return orders.map(mergeOrderPromotionalFromSnapshot);
  };

  public getAllOrders = async (query: FetchOrdersInterface): Promise<[OrderEntity[], number]> => {
    const idsBuilder = this.createQueryBuilder(query, { ...query, onlyIds: true });
  
    const [ids, count] = await idsBuilder.getManyAndCount();
  
    let orders: OrderEntity[] = [];
  
    if (ids.length) {
      const builder = this.createQueryBuilder({}, { ...(query?.withDeleted ? { withDeleted: true } : {}), ids: ids.map(({ id }) => id) });
  
      orders = (await builder.getMany()).map(mergeOrderPromotionalFromSnapshot);
    }
  
    return [orders, count];
  };

  public createOne = async (
    body: CartItemInterface[],
    user: PassportRequestInterface,
    delivery: CreateDeliveryInterface,
    comment?: string,
    promotional?: PromotionalInterface,
    yclid?: string,
    discountSource?: OrderDiscountSourceEnum | null,
    expectedTotals?: CheckoutExpectedTotalsInterface,
  ): Promise<CreateOrderServiceResult> => {
    const cartIds = body.map(({ id }) => id);
    const requestedKitDiscount = discountSource === OrderDiscountSourceEnum.KIT;
    const hasPromotionalRequest = hasCheckoutPromotionalRequest(promotional);
    const strictPromotionalValidation = requiresStrictPromotionalValidation(discountSource, hasPromotionalRequest);
    let reservePromotionalId: number | undefined;
    let strictlyValidatedPromotional: PromotionalEntity | undefined;

    const requestedPromotionalId = promotional?.id;

    if (!_.isNil(requestedPromotionalId) && strictPromotionalValidation) {
      const loadedPromotional = await this.promotionalService.findOne({ id: requestedPromotionalId }, user.lang);

      await this.assertPromotionalEligibleForCheckoutWithWelcome(loadedPromotional, promotional?.name ?? loadedPromotional.name, user);
      strictlyValidatedPromotional = loadedPromotional;
    } else if (!_.isNil(requestedPromotionalId) && requestedKitDiscount) {
      reservePromotionalId = requestedPromotionalId;
    }

    if (delivery.type === DeliveryTypeEnum.PICKUP && delivery.deliveryDateTime) {
      const blockedRanges = await this.siteSettingsService.getPickupBlockedDateRangesFromDatabase();
      this.siteSettingsService.assertPickupDateTimeNotBlocked(delivery.deliveryDateTime, blockedRanges, user.lang);
    }

    const checkoutManager = this.databaseService.getManager();
    const checkoutTransactionResult = await checkoutManager.transaction(async (manager) => {
      const cart = await this.cartService.findManyLockedByIds(cartIds, manager);

      if (!cart.length) {
        throw new Error(user.lang === UserLangEnum.RU
          ? 'Нет позиций для заказа. Обновите страницу'
          : 'There are no items to order. Refresh the page.',
        );
      }

      if (cart.length !== cartIds.length) {
        throw new Error(user.lang === UserLangEnum.RU
          ? 'Состав корзины изменился. Обновите страницу'
          : 'The cart has changed. Refresh the page.',
        );
      }

      const { deleted, absent } = cart.reduce((acc, { item }) => {
        if (item.deleted) {
          acc.deleted = item;
        }
        if (item.outStock) {
          acc.absent = item;
        }
        return acc;
      }, { deleted: null, absent: null } as { deleted: ItemEntity | null; absent: ItemEntity | null; });

      if (deleted) {
        const name = deleted.translations.find((translation) => translation.lang === user.lang)?.name;

        throw new Error(user.lang === UserLangEnum.RU
          ? `Заказ не может быть оформлен: Товар ${name} закончился`
          : `Order cannot be placed: Item ${name} is out of stock`);
      }

      if (absent) {
        const name = absent.translations.find((translation) => translation.lang === user.lang)?.name;

        throw new Error(user.lang === UserLangEnum.RU
          ? `Заказ не может быть оформлен: Товара ${name} временно нет в наличии`
          : `Order cannot be placed: Item ${name} is temporarily out of stock`);
      }

      let preparedPositions = requestedKitDiscount
        ? await this.buildKitPositions(cart, manager)
        : this.mapCartToCatalogOrderPositions(cart);
      let applyKitDiscount = requestedKitDiscount && preparedPositions.some(({ kitDiscountPercent }) => kitDiscountPercent);

      if (requestedKitDiscount && !applyKitDiscount) {
        preparedPositions = this.mapCartToCatalogOrderPositions(cart);
        applyKitDiscount = false;
      }

      const existingOrderUserId = await this.resolveExistingOrderUserId(user);
      let checkoutPromo: PromotionalEntity | undefined;

      if (!applyKitDiscount) {
        if (strictlyValidatedPromotional) {
          checkoutPromo = await this.resolveTransactionalPromotional(
            strictlyValidatedPromotional,
            manager,
            user,
            true,
          );
        } else if (reservePromotionalId) {
          checkoutPromo = await this.resolveReservePromotionalById(
            reservePromotionalId,
            manager,
            user,
            existingOrderUserId,
          );
        }
      }

      const orderPromotional = applyKitDiscount || !checkoutPromo
        ? undefined
        : checkoutPromo as PromotionalInterface;
      const storedDiscountSource = resolveStoredDiscountSource(
        discountSource,
        applyKitDiscount,
        !applyKitDiscount && !!checkoutPromo,
      );
      const settlementPositions = preparedPositions.map((position, positionIndex) => ({
        id: positionIndex + 1,
        count: position.count,
        price: position.price,
        discountPrice: position.discountPrice,
        item: { id: position.item.id },
      })) as OrderPositionInterface[];

      const settlement = resolveCheckoutSettlement({
        positions: settlementPositions,
        deliveryType: delivery.type,
        quotedDeliveryPrice: delivery.quotedPrice,
        legacyDeliveryPriceRub: expectedTotals ? undefined : delivery.price,
        promotional: orderPromotional,
      });

      if (expectedTotals) {
        if (settlement.quoteRequired) {
          return {
            outcome: CreateOrderCheckoutTransactionOutcomeEnum.RECALCULATION,
            reason: CheckoutRecalculationReasonEnum.DELIVERY_QUOTE_REQUIRED,
            expectedTotals: {
              goodsKopecks: settlement.goodsKopecks,
              deliveryKopecks: settlement.deliveryKopecks,
              payableKopecks: settlement.payableKopecks,
            },
            discountSource: storedDiscountSource,
            promotional: orderPromotional ?? null,
            checkoutPositions: buildCheckoutPublicPositions(preparedPositions),
          } as const;
        }

        const totalsMatch = settlement.payableKopecks === expectedTotals.payableKopecks
          && settlement.goodsKopecks === expectedTotals.goodsKopecks
          && settlement.deliveryKopecks === expectedTotals.deliveryKopecks;

        if (!totalsMatch) {
          return {
            outcome: CreateOrderCheckoutTransactionOutcomeEnum.RECALCULATION,
            reason: CheckoutRecalculationReasonEnum.CHECKOUT_TOTAL_CHANGED,
            expectedTotals: {
              goodsKopecks: settlement.goodsKopecks,
              deliveryKopecks: settlement.deliveryKopecks,
              payableKopecks: settlement.payableKopecks,
            },
            discountSource: storedDiscountSource,
            promotional: orderPromotional ?? null,
            checkoutPositions: buildCheckoutPublicPositions(preparedPositions),
          } as const;
        }
      }

      this.acquiringService.assertReceiptPositionsWithinLimit(
        cart.map(({ item, count }) => ({ price: item.price, count })),
        settlement.deliveryPriceRub,
        user.lang,
      );

      const createdUser = await this.userService.createOne(user?.name, user?.phone, user?.lang, manager);
      const finalOrderUserId = user.id || createdUser.user?.id;

      if (checkoutPromo && !applyKitDiscount) {
        await this.promotionalService.assertSingleUsePromotionalAvailable(
          checkoutPromo,
          finalOrderUserId,
          user.lang,
        );
      }

      const resolvedDelivery: CreateDeliveryInterface = {
        ...delivery,
        price: settlement.deliveryPriceRub,
      };
      const orderRepo = manager.getRepository(OrderEntity);
      const orderPositionRepo = manager.getRepository(OrderPositionEntity);
      const deliveryRepo = manager.getRepository(DeliveryEntity);

      const positions = await orderPositionRepo.save(
        preparedPositions.map((position) => ({
          count: position.count,
          price: position.price,
          discount: position.discount,
          discountPrice: position.discountPrice,
          kitName: position.kitName,
          kitDiscountPercent: position.kitDiscountPercent,
          item: position.item,
        })),
      );
      await this.cartService.deleteMany(null, cartIds, { manager });
      const promotionalSnapshot = !applyKitDiscount && checkoutPromo
        ? buildOrderPromotionalSnapshot(
          checkoutPromo as PromotionalInterface,
          positions as OrderPositionInterface[],
          resolvedDelivery.price,
          {
            goodsKopecks: settlement.goodsKopecks,
            deliveryKopecks: settlement.deliveryKopecks,
            payableKopecks: settlement.payableKopecks,
          },
        )
        : null;
      const created = await orderRepo.save({
        status: OrderStatusEnum.NOT_PAID,
        user: { id: finalOrderUserId },
        deliveryPrice: resolvedDelivery.price,
        quotedDeliveryPrice: resolvedDelivery.quotedPrice ?? null,
        positions,
        promotional: applyKitDiscount ? null : checkoutPromo ?? null,
        promotionalSnapshot,
        discountSource: storedDiscountSource,
        comment,
        yclid: yclid || null,
        delivery: await deliveryRepo.create(resolvedDelivery).save(),
      } as OrderEntity);
      const newOrder = await this.findOne({ id: created.id }, user.lang, {}, { manager });
      const verifiedPromotional = applyKitDiscount ? null : checkoutPromo ?? null;

      if (verifiedPromotional) {
        newOrder.promotional = verifiedPromotional;
      }

      return {
        outcome: CreateOrderCheckoutTransactionOutcomeEnum.CREATED,
        order: newOrder,
        refreshToken: createdUser.refreshToken,
        verifiedPromotional,
      } as const;
    });

    if (isCreateOrderCheckoutRecalculationTransaction(checkoutTransactionResult)) {
      const {
        reason,
        expectedTotals: recalculatedTotals,
        discountSource: recalculatedDiscountSource,
        promotional: recalculatedPromotional,
        checkoutPositions: recalculatedCheckoutPositions,
      } = checkoutTransactionResult;

      return {
        code: 3,
        reason,
        expectedTotals: recalculatedTotals,
        discountSource: recalculatedDiscountSource,
        promotional: projectCheckoutPublicPromotional(recalculatedPromotional),
        checkoutPositions: recalculatedCheckoutPositions,
      };
    }

    const { order, refreshToken } = checkoutTransactionResult;

    if (user?.telegramId) {
      const message = user.lang === UserLangEnum.RU
        ? [
          `Создан заказ <b>№${order.id}</b>.`,
          `Следите за статусами в личном кабинете: ${process.env.NEXT_PUBLIC_PRODUCTION_HOST}${routes.page.profile.orderHistory}`,
        ]
        : [
          `Order <b>№${order.id}</b> created.`,
          `Follow the statuses in your personal account: ${process.env.NEXT_PUBLIC_PRODUCTION_HOST}${routes.page.profile.orderHistory}`,
        ];
      this.bullMQQueuesService.sendTelegramMessage({ message, telegramId: user.telegramId });
    }

    const messageRu = [
      `Создан заказ <b>№${order.id}</b>`,
      '',
      `Сумма: <b>${getOrderPrice(order)} ₽</b>`,
      ...(comment ? [`Комментарий: <b>${comment}</b>`] : []),
      '',
      `${process.env.NEXT_PUBLIC_PRODUCTION_HOST}${routes.page.admin.allOrders}/${order.id}`,
    ];

    const messageEn = [
      `Order <b>№${order.id}</b> created.`,
      '',
      `Amount: <b>${getOrderPrice(order)} ₽</b>`,
      ...(comment ? [`Comment: <b>${comment}</b>`] : []),
      '',
      `${process.env.NEXT_PUBLIC_PRODUCTION_HOST}${routes.page.admin.allOrders}/${order.id}`,
    ];

    this.bullMQQueuesService.sendTelegramAdminMessage({ messageRu, messageEn, isNewOrderAlert: true });

    const url = await this.acquiringService.createOrder(order, AcquiringTypeEnum.YOOKASSA, user.lang) as string;

    await this.redisService.setEx(`checkOrderPayment_${order.id}`, {}, 60 * 60);

    if (order.delivery.type === DeliveryTypeEnum.CDEK) {
      this.bullMQQueuesService.CDEKCreateDeliveryOrder(order);
    }

    return {
      order: projectOrderForCheckoutResponse(order),
      url,
      refreshToken,
    };
  };

  public updateStatus = async (params: ParamsIdInterface, { status }: Pick<OrderInterface, 'status'>, lang: UserLangEnum, options?: OrderOptionsInterface) => {
    const manager = options?.manager || this.databaseService.getManager();

    const order = await this.findOne(params, lang, {}, { ...(options || {}), manager });

    if (!options?.withoutCheck) {
      const { back, next } = getNextOrderStatuses(order.status);

      if (![back, next].includes(status)) {
        throw new Error(lang === UserLangEnum.RU
          ? `Статус заказа №${order.id} со статусом ${order.status} нельзя поменять на статус ${status}. Доступные статусы: ${back}, ${next}`
          : `Order status #${order.id} with status ${order.status} cannot be changed to status ${status}. Available statuses: ${back}, ${next}`);
      }
    }

    if (order.status === status) {
      return;
    }

    await manager
      .getRepository(OrderEntity)
      .update(order.id, { status });

    if (order.user.telegramId) {
      const message = order.user.lang === UserLangEnum.RU
        ? `Заказ <b>№${order.id}</b> сменил статус с <b>${getOrderStatusTranslate(order.status, order.user.lang)}</b> на <b>${getOrderStatusTranslate(status, order.user.lang)}</b>.`
        : `Order <b>№${order.id}</b> changed status from <b>${getOrderStatusTranslate(order.status, order.user.lang)}</b> to <b>${getOrderStatusTranslate(status, order.user.lang)}</b>.`;
      this.bullMQQueuesService.sendTelegramMessage({ message, telegramId: order.user.telegramId });
    }

    this.loggerService.info(this.TAG, `Изменился статус заказа с ${order.status} на ${status}`);

    order.status = status;

    return order;
  };

  public cancel = async (params: ParamsIdInterface, user?: PassportRequestInterface) => {
    const manager = this.databaseService.getManager();

    const order = await this.findOne(params, UserLangEnum.RU, undefined, { manager });

    const status = OrderStatusEnum.CANCELED;

    if (!user || user.id !== order.user.id) {
      user = order.user as PassportRequestInterface;
    }

    const lang = user.lang;

    const { cart, canceledNow } = await manager.transaction(async (entityManager) => {
      const orderRepo = entityManager.getRepository(OrderEntity);
      const lockedOrder = await orderRepo
        .createQueryBuilder('order')
        .where('order.id = :id', { id: order.id })
        .setLock('pessimistic_write')
        .getOne();

      if (!lockedOrder || lockedOrder.status === OrderStatusEnum.CANCELED) {
        return {
          cart: await this.cartService.findMany(user, undefined, undefined, { manager: entityManager }),
          canceledNow: false,
        };
      }

      if (!user.isAdmin && lockedOrder.isPayment) {
        throw new Error(lang === UserLangEnum.RU
          ? `Заказ №${order.id} и статусом ${order.status} нельзя поменять на статус ${status}`
          : `Order №${order.id} and status ${order.status} cannot be changed to status ${status}`);
      }

      const returnedLines = mergeReturnedItemCounts([], order.positions.map((position) => ({
        itemId: position.item.id,
        count: position.count,
      })));
      const newCart = await this.cartService.addReturnedItems(user, returnedLines, { manager: entityManager });

      await orderRepo.update(order.id, { status });

      return { cart: newCart, canceledNow: true };
    });

    if (!canceledNow) {
      await this.redisService.delete(`checkOrderPayment_${order.id}`);

      return { order, cart };
    }

    await this.redisService.delete(`checkOrderPayment_${order.id}`);

    if (user.telegramId) {
      const message = lang === UserLangEnum.RU
        ? `Заказ <b>№${order.id}</b> был отменён.`
        : `Order <b>№${order.id}</b> has been cancelled.`;
      this.bullMQQueuesService.sendTelegramMessage({ message, telegramId: user.telegramId });
    }

    order.status = status;

    if (!user.isAdmin) {
      const messageRu = [
        `Отмена заказа <b>№${order.id}</b>`,
        '',
        `Сумма: <b>${getOrderPrice(order)} ₽</b>`,
        '',
        `${process.env.NEXT_PUBLIC_PRODUCTION_HOST}${routes.page.admin.allOrders}/${order.id}`,
      ];

      const messageEn = [
        `Cancel order <b>№${order.id}</b>`,
        '',
        `Amount: <b>${getOrderPrice(order)} ₽</b>`,
        '',
        `${process.env.NEXT_PUBLIC_PRODUCTION_HOST}${routes.page.admin.allOrders}/${order.id}`,
      ];

      this.bullMQQueuesService.sendTelegramAdminMessage({ messageRu, messageEn });
    }

    if (order.delivery.type === DeliveryTypeEnum.CDEK) {
      await Container.get(CDEKService).deleteOrderByUuid(order.delivery.deliveryId);
    }
  
    return { order, cart };
  };

  /**
   * Создаёт ссылку на оплату заказа; в non-production эмулирует успешный вебхук без ЮKassa / НПД / SMS.
   * @param params - идентификатор заказа
   * @param lang - язык сообщений об ошибках
   * @returns URL редиректа и оплаченный заказ при эмуляции (для обновления UI)
   */
  public pay = async (params: ParamsIdInterface, lang: UserLangEnum): Promise<{ url: string; order?: OrderEntity; }> => {
    const order = await this.findOne(params, lang);

    if (order.isPayment) {
      throw new Error(lang === UserLangEnum.RU ? 'Заказ уже оплачен' : 'The order has already been paid');
    }

    if (process.env.NODE_ENV !== 'production') {
      const url = await this.acquiringService.emulateSuccessfulPayment(order);
      const paidOrder = await this.findOne(params, lang);

      return { url, order: paidOrder };
    }

    const url = await this.acquiringService.createOrder(order, AcquiringTypeEnum.YOOKASSA, lang);

    if (!url) {
      throw new Error(lang === UserLangEnum.RU
        ? 'Не удалось получить ссылку на оплату'
        : 'Failed to get payment URL');
    }

    return { url };
  };

  public deleteOne = async (params: ParamsIdInterface, lang: UserLangEnum) => {
    const order = await this.findOne(params, lang);

    return order.softRemove();
  };

  public restoreOne = async (params: ParamsIdInterface, lang: UserLangEnum) => {
    const deletedOrder = await this.findOne(params, lang, {}, { withDeleted: true });

    const order = await deletedOrder.recover();

    return order;
  };

  public subscribe = async () => {
    await this.redisService.subscribeRedis.subscribe('__keyevent@0__:expired', async (message) => {
      if (message.includes('checkOrderPayment')) {
        const orderId = message.replace(`${this.redisService.commonOptions.prefix}checkOrderPayment_`, '') as string;

        this.loggerService.info(this.TAG, `Обработка истёкшей оплаты для заказа ${orderId}`);

        await this.cancel({ id: +orderId });
      }
    });
    this.loggerService.info(this.TAG, 'Подписка на события Redis выполнена успешно');
  };

  /**
   * Проверяет, что промокод можно применить к заказу
   * @param promotionalEntity - промокод из базы
   * @param promotionalName - имя для сообщения об ошибке
   * @param user - покупатель
   */
  private assertPromotionalEligibleForCheckout = (
    promotionalEntity: PromotionalEntity,
    promotionalName: string,
    user: PassportRequestInterface,
  ): void => {
    if (!isMoscowCalendarDayBetween(promotionalEntity.start, promotionalEntity.end) || !promotionalEntity.active) {
      throw new Error(user.lang === UserLangEnum.RU
        ? `Промокод "${promotionalName}" не активен или истёк`
        : `Promo code "${promotionalName}" is not active or has expired`);
    }
  };

  /**
   * Проверяет промокод перед оформлением, включая акцию для новых покупателей
   * @param promotionalEntity - промокод из базы
   * @param promotionalName - имя для сообщения об ошибке
   * @param user - покупатель
   */
  private assertPromotionalEligibleForCheckoutWithWelcome = async (
    promotionalEntity: PromotionalEntity,
    promotionalName: string,
    user: PassportRequestInterface,
  ): Promise<void> => {
    if (promotionalEntity.name === process.env.NEXT_PUBLIC_PROMO && user?.phone) {
      const fetchedUser = await this.userService.findOne({ phone: user.phone }, { withOrders: true });

      if (fetchedUser?.orders.some((order) => order.isPayment)) {
        throw new Error(user.lang === UserLangEnum.RU
          ? `Промокод "${promotionalName}" не может быть использован`
          : `Promo code "${promotionalName}" cannot be used`);
      }
    }

    this.assertPromotionalEligibleForCheckout(promotionalEntity, promotionalName, user);
  };

  /**
   * Проверяет ограничение промокода для новых покупателей
   * @param promotionalName - имя промокода
   * @param user - покупатель
   */
  private assertWelcomePromotionalForNewBuyer = async (
    promotionalName: string,
    user: PassportRequestInterface,
  ): Promise<void> => {
    if (promotionalName !== process.env.NEXT_PUBLIC_PROMO || !user?.phone) {
      return;
    }

    const fetchedUser = await this.userService.findOne({ phone: user.phone }, { withOrders: true });

    if (fetchedUser?.orders.some((order) => order.isPayment)) {
      throw new Error(user.lang === UserLangEnum.RU
        ? `Промокод "${promotionalName}" не может быть использован`
        : `Promo code "${promotionalName}" cannot be used`);
    }
  };

  /**
   * Подгружает промокод в транзакции и при необходимости проверяет ограничения
   * @param promotionalEntity - промокод, найденный до транзакции
   * @param manager - менеджер транзакции
   * @param user - покупатель
   * @param strictValidation - бросать ошибку при недоступности промокода
   * @returns промокод для расчёта или undefined для резерва при мягкой проверке
   */
  private resolveTransactionalPromotional = async (
    promotionalEntity: PromotionalEntity,
    manager: EntityManager,
    user: PassportRequestInterface,
    strictValidation: boolean,
  ): Promise<PromotionalEntity | undefined> => {
    const checkoutPromo = await this.promotionalService.findOne(
      { id: promotionalEntity.id },
      user.lang,
      undefined,
      { manager },
    );

    return this.validateTransactionalPromotional(
      checkoutPromo,
      user,
      strictValidation,
      await this.resolveExistingOrderUserId(user),
    );
  };

  /**
   * Загружает резервный промокод после расчёта комплекта
   * @param promotionalId - id промокода из корзины
   * @param manager - менеджер транзакции
   * @param user - покупатель
   * @param existingOrderUserId - id уже существующего пользователя
   * @returns промокод для расчёта или undefined, если резерв недоступен
   */
  private resolveReservePromotionalById = async (
    promotionalId: number,
    manager: EntityManager,
    user: PassportRequestInterface,
    existingOrderUserId?: number,
  ): Promise<PromotionalEntity | undefined> => {
    const checkoutPromo = await this.promotionalService.findOneOptional({ id: promotionalId }, { manager });

    if (!checkoutPromo) {
      return undefined;
    }

    return this.validateTransactionalPromotional(
      checkoutPromo,
      user,
      false,
      existingOrderUserId,
    );
  };

  /**
   * Возвращает id покупателя без создания нового аккаунта
   * @param user - данные из запроса оформления
   * @returns id пользователя или undefined для нового гостя
   */
  private resolveExistingOrderUserId = async (
    user: PassportRequestInterface,
  ): Promise<number | undefined> => {
    if (user.id) {
      return user.id;
    }

    if (!user.phone) {
      return undefined;
    }

    const existingUser = await this.userService.findOne({ phone: user.phone }, { withDeleted: true });

    return existingUser?.id;
  };

  /**
   * Проверяет активность промокода в транзакции без одноразового ограничения
   * @param checkoutPromo - промокод из базы
   * @param user - покупатель
   * @param strictValidation - бросать ошибку при недоступности
   * @param existingOrderUserId - id существующего пользователя для мягкой проверки одноразового кода
   * @returns промокод или undefined
   */
  private validateTransactionalPromotional = async (
    checkoutPromo: PromotionalEntity,
    user: PassportRequestInterface,
    strictValidation: boolean,
    existingOrderUserId?: number,
  ): Promise<PromotionalEntity | undefined> => {
    const promoUnavailable = !isMoscowCalendarDayBetween(checkoutPromo.start, checkoutPromo.end)
      || !checkoutPromo.active;

    if (promoUnavailable) {
      if (strictValidation) {
        throw new Error(user.lang === UserLangEnum.RU
          ? `Промокод "${checkoutPromo.name}" не активен или истёк`
          : `Promo code "${checkoutPromo.name}" is not active or has expired`);
      }

      return undefined;
    }

    try {
      await this.assertWelcomePromotionalForNewBuyer(checkoutPromo.name, user);

      if (existingOrderUserId) {
        await this.promotionalService.assertSingleUsePromotionalAvailable(
          checkoutPromo,
          existingOrderUserId,
          user.lang,
        );
      }
    } catch (error) {
      if (strictValidation) {
        throw error;
      }

      return undefined;
    }

    return checkoutPromo;
  };

  /**
   * Готовит позиции заказа без скидок комплекта
   * @param cart - строки корзины
   * @returns позиции каталога
   */
  private mapCartToCatalogOrderPositions = (cart: CartItemInterface[]) => (
    cart.map((value) => ({
      count: value.count,
      price: value.item.price,
      discount: value.item.discount,
      discountPrice: value.item.discountPrice,
      catalogDiscountPrice: value.item.discountPrice,
      kitDiscountAmount: 0,
      kitId: null,
      kitName: null,
      kitDiscountPercent: null,
      item: { id: value.item.id },
    }))
  );

  /**
   * Делит строки корзины по скидкам комплектов
   * @param cart - отмеченные строки корзины
   * @param manager - менеджер транзакции заказа
   * @returns позиции заказа со снимком комплекта
   */
  private buildKitPositions = async (cart: CartItemInterface[], manager: EntityManager) => {
    const kitRules = await this.kitService.findCalculationRulesForItemIds(cart.map(({ item }) => item.id), manager);
    const quote = calculateKitDiscount(mapCartItemsToKitCartLines(cart), kitRules);

    this.loggerService.info(this.TAG, `Скидка комплектов применена к ${quote.discounts.length} комплектам`);

    const winningKits = quote.discounts.flatMap(({ kitId }) => {
      const kit = kitRules.find((candidate) => candidate.id === kitId);

      return kit ? [kit] : [];
    });
    const kitNameByIncludeItemId = new Map<number, string>();

    cart.forEach(({ item }) => {
      const winningIncludeKit = winningKits.find((kit) => (
        itemMatchesKitInclude(item.id, item.group?.id ?? null, kit)
      ));

      if (winningIncludeKit) {
        kitNameByIncludeItemId.set(item.id, winningIncludeKit.name);
      }
    });

    const preparedPositions = quote.lines.flatMap((line) => {
      const source = cart.find(({ item }) => item.id === line.itemId);
      const includeKitName = kitNameByIncludeItemId.get(line.itemId) ?? null;

      return line.parts.map((part) => ({
        count: part.count,
        price: part.price,
        discount: source?.item.discount ?? 0,
        discountPrice: part.discountPrice,
        catalogDiscountPrice: part.catalogDiscountPrice,
        kitDiscountAmount: part.kitDiscountAmount,
        kitId: part.kitId,
        kitName: part.kitDiscountAmount > 0 ? part.kitName : includeKitName,
        kitDiscountPercent: part.kitDiscountAmount > 0 ? part.kitDiscountPercent : null,
        item: { id: line.itemId },
      }));
    });
    const kitNameByDiscountedItemId = new Map<number, string>();

    preparedPositions.forEach((position) => {
      const { kitName, kitDiscountPercent, item } = position;

      if (kitName && kitDiscountPercent) {
        kitNameByDiscountedItemId.set(item.id, kitName);
      }
    });

    return preparedPositions.map((position) => {
      const { kitName, item } = position;
      const siblingKitName = kitNameByDiscountedItemId.get(item.id);

      if (kitName || !siblingKitName) {
        return position;
      }

      return {
        ...position,
        kitName: siblingKitName,
      };
    });
  };
}
