import _ from 'lodash';

import type { PromotionalEntity } from '@server/db/entities/promotional.entity';
import type { PromotionalInterface } from '@/types/promotional/PromotionalInterface';
import type { OrderPromotionalSnapshotInterface } from '@shared/order/order-promotional-snapshot.interface';

/** Объект с полем снимка промокода (достаточно для чтения снимка) */
type OrderWithPromotionalSnapshotFieldInterface = {
  promotionalSnapshot?: OrderPromotionalSnapshotInterface | null;
};

/** Заказ или DTO, у которого можно подменить promotional из снимка */
type OrderForPromotionalSnapshotMergeInterface = OrderWithPromotionalSnapshotFieldInterface & {
  promotional?: PromotionalInterface | PromotionalEntity;
};

/**
 * Возвращает снимок промокода заказа, если он сохранён
 * @param order - заказ с опциональным снимком
 * @returns снимок или undefined
 */
export const getOrderPromotionalSnapshot = (
  order: OrderWithPromotionalSnapshotFieldInterface,
): OrderPromotionalSnapshotInterface | undefined => {
  const snapshot = order.promotionalSnapshot as OrderPromotionalSnapshotInterface | null | undefined;
  if (_.isEmpty(snapshot) || snapshot?.backfillSkipped) {
    return undefined;
  }

  return snapshot;
};

/**
 * Считает сумму строки доставки для чека по снимку заказа
 * @param snapshot - снимок с итогом и суммами товарных строк
 * @returns сумма доставки для НПД и эквайринга в копейках
 */
export const getSnapshotDeliveryReceiptKopecks = (
  snapshot: OrderPromotionalSnapshotInterface,
): number => {
  const goodsLinesKopecks = snapshot.positionAmounts.reduce(
    (acc, positionAmount) => acc + positionAmount.lineAmountKopecks,
    0,
  );

  return Math.max(0, snapshot.payableKopecks - goodsLinesKopecks);
};

/**
 * Строит промокод для отображения и группировки из снимка заказа
 * @param snapshot - снимок промокода
 * @returns промокод с зафиксированными полями
 */
export const buildPromotionalFromSnapshot = (
  snapshot: OrderPromotionalSnapshotInterface,
): PromotionalInterface => ({
  id: snapshot.promotionalId,
  name: snapshot.name,
  description: snapshot.description,
  discount: snapshot.discount,
  discountPercent: snapshot.discountPercent,
  freeDelivery: snapshot.freeDelivery,
  buyTwoGetOne: snapshot.buyTwoGetOne,
  singleUse: snapshot.singleUse,
  items: snapshot.items as PromotionalInterface['items'],
  users: [],
} as unknown as PromotionalInterface);

/**
 * Подставляет в заказ зафиксированные поля промокода из снимка
 * @param order - заказ после загрузки из БД
 * @returns тот же заказ с актуальным для карточки promotional
 */
export const mergeOrderPromotionalFromSnapshot = <T extends OrderForPromotionalSnapshotMergeInterface>(
  order: T,
): T => {
  const snapshot = getOrderPromotionalSnapshot(order);

  if (!snapshot) {
    return order;
  }

  const snapshotPromotional = buildPromotionalFromSnapshot(snapshot);

  if (order.promotional) {
    order.promotional = {
      ...order.promotional,
      ...snapshotPromotional,
    } as typeof order.promotional;
    return order;
  }

  if (!_.isNil(snapshot.promotionalId)) {
    order.promotional = snapshotPromotional as unknown as typeof order.promotional;
  }

  return order;
};

/**
 * Возвращает название промокода для отчётов с учётом снимка
 * @param order - заказ
 * @returns отображаемое имя промокода
 */
export const resolveOrderPromotionalDisplayName = (
  order: OrderForPromotionalSnapshotMergeInterface,
): string | undefined => {
  const snapshot = getOrderPromotionalSnapshot(order);
  if (snapshot?.name) {
    return snapshot.name;
  }

  return order.promotional?.name;
};