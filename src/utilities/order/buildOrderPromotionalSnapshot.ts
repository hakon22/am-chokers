import _ from 'lodash';

import {
  getOrderDiscount,
  getOrderPrice,
  getOrderUnitAmounts,
  getPositionAmount,
} from '@/utilities/order/getOrderPrice';
import { moneyToKopecks } from '@/utilities/order/resolveCheckoutSettlement';
import type { OrderInterface } from '@/types/order/Order';
import type { OrderPositionInterface } from '@/types/order/OrderPosition';
import type { PromotionalInterface } from '@/types/promotional/PromotionalInterface';
import type { CheckoutExpectedTotalsInterface } from '@/utilities/order/resolveCheckoutSettlement';
import type {
  OrderPromotionalSnapshotInterface,
  OrderPromotionalSnapshotPositionAmountInterface,
} from '@shared/order/order-promotional-snapshot.interface';

/**
 * Формирует построчные суммы снимка из расчёта заказа
 * @param positions - сохранённые позиции заказа с id
 * @param orderForCalculation - заказ для расчёта сумм
 * @returns суммы по id позиции в копейках
 */
const buildSnapshotPositionAmounts = (
  positions: OrderPositionInterface[],
  orderForCalculation: Omit<OrderInterface, 'error' | 'loadingStatus'>,
): OrderPromotionalSnapshotPositionAmountInterface[] => {
  const positionAmountRub = getPositionAmount(orderForCalculation);
  const unitAmounts = getOrderUnitAmounts(orderForCalculation);

  return positions.map((position, positionIndex) => {
    const orderPositionId = position.id;
    if (_.isNil(orderPositionId)) {
      throw new Error('Order position id is required to build promotional snapshot');
    }

    const lineAmountRub = positionAmountRub[orderPositionId] ?? 0;
    const unitAmountsRub = unitAmounts
      .filter((unitAmount) => unitAmount.positionIndex === positionIndex)
      .map((unitAmount) => unitAmount.amount);

    return {
      orderPositionId,
      lineAmountKopecks: moneyToKopecks(lineAmountRub),
      unitAmountsKopecks: unitAmountsRub.map(moneyToKopecks),
    };
  });
};

/**
 * Собирает снимок промокода из проверенного расчёта оформления
 * @param promotional - промокод, применённый при checkout
 * @param positions - сохранённые позиции заказа
 * @param deliveryPriceRub - итоговая стоимость доставки в рублях
 * @param expectedTotals - согласованные суммы checkout в копейках
 * @returns снимок для записи в заказ
 */
export const buildOrderPromotionalSnapshot = (
  promotional: PromotionalInterface,
  positions: OrderPositionInterface[],
  deliveryPriceRub: number,
  expectedTotals: CheckoutExpectedTotalsInterface,
): OrderPromotionalSnapshotInterface => {
  if (_.isEmpty(positions)) {
    throw new Error('Order positions are required to build promotional snapshot');
  }

  const orderForCalculation = {
    positions,
    deliveryPrice: deliveryPriceRub,
    promotional,
  } as Omit<OrderInterface, 'error' | 'loadingStatus'>;

  const payableKopecks = moneyToKopecks(getOrderPrice(orderForCalculation));
  const goodsKopecks = moneyToKopecks(getOrderPrice({
    ...orderForCalculation,
    deliveryPrice: 0,
  }));
  const deliveryKopecks = moneyToKopecks(deliveryPriceRub);
  const discountKopecks = moneyToKopecks(getOrderDiscount(orderForCalculation));

  if (payableKopecks !== expectedTotals.payableKopecks
    || goodsKopecks !== expectedTotals.goodsKopecks
    || deliveryKopecks !== expectedTotals.deliveryKopecks) {
    throw new Error('Promotional snapshot totals do not match checkout settlement');
  }

  return {
    promotionalId: promotional.id,
    name: promotional.name,
    description: promotional.description,
    discount: promotional.discount ?? null,
    discountPercent: promotional.discountPercent ?? null,
    freeDelivery: promotional.freeDelivery,
    buyTwoGetOne: promotional.buyTwoGetOne,
    singleUse: promotional.singleUse,
    items: (promotional.items ?? []).map((item) => ({ id: item.id })),
    discountKopecks,
    goodsKopecks,
    deliveryKopecks,
    payableKopecks,
    positionAmounts: buildSnapshotPositionAmounts(positions, orderForCalculation),
  };
};