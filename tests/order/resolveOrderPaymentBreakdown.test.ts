import { describe, expect, it } from 'vitest';

import { buildAcquiringReceiptItems, getAcquiringReceiptItemsTotalKopecks } from '@/utilities/order/buildAcquiringReceiptItems';
import { buildNpdReceiptItems, buildNpdReceiptItemsFromBreakdown, getNpdReceiptItemsTotalKopecks } from '@/utilities/order/buildNpdReceiptItems';
import { buildPaidOrderNpdReceiptItems } from '@/utilities/order/buildPaidOrderNpdReceiptItems';
import { buildOrderPromotionalSnapshot } from '@/utilities/order/buildOrderPromotionalSnapshot';
import { getOrderPrice } from '@/utilities/order/getOrderPrice';
import { resolveCheckoutSettlement } from '@/utilities/order/resolveCheckoutSettlement';
import {
  alignOrderPaymentBreakdownToPayable,
  resolveOrderPaymentBreakdown,
} from '@/utilities/order/resolveOrderPaymentBreakdown';
import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import {
  makeOrder,
  makeOrderWithFreeDeliveryByThreshold,
  makePickupOrder,
  makePosition,
  makePromotional,
} from '@tests/order/getOrderPrice.fixtures';

/**
 * Сверяет checkout, ЮKassa и НПД с одним итогом в копейках
 * @param order - заказ для расчёта
 */
const assertCheckoutPaymentAndReceiptsMatch = (
  order: ReturnType<typeof makeOrder>,
): void => {
  const paymentBreakdown = resolveOrderPaymentBreakdown(order);
  const settlement = resolveCheckoutSettlement({
    positions: order.positions,
    deliveryType: order.deliveryPrice ? DeliveryTypeEnum.YANDEX_DELIVERY : DeliveryTypeEnum.PICKUP,
    quotedDeliveryPrice: order.deliveryPrice,
    promotional: order.promotional,
  });
  const acquiringReceipt = buildAcquiringReceiptItems(order);
  const npdItems = buildNpdReceiptItems(order);

  expect(settlement.payableKopecks).toBe(paymentBreakdown.payableKopecks);
  expect(Math.round(acquiringReceipt.amount * 100)).toBe(paymentBreakdown.payableKopecks);
  expect(getAcquiringReceiptItemsTotalKopecks(acquiringReceipt.items)).toBe(paymentBreakdown.payableKopecks);
  expect(getNpdReceiptItemsTotalKopecks(npdItems)).toBe(paymentBreakdown.payableKopecks);
  expect(getOrderPrice(order)).toBe(acquiringReceipt.amount);
};

describe('resolveOrderPaymentBreakdown', () => {
  it('считает обычный заказ с платной доставкой', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 4000, name: 'Колье' })],
      deliveryPrice: 300,
    });
    const paymentBreakdown = resolveOrderPaymentBreakdown(order);

    expect(paymentBreakdown.goodsKopecks).toBe(400000);
    expect(paymentBreakdown.deliveryKopecks).toBe(30000);
    expect(paymentBreakdown.payableDeliveryKopecks).toBe(30000);
    expect(paymentBreakdown.payableKopecks).toBe(430000);
    assertCheckoutPaymentAndReceiptsMatch(order);
  });

  it('распределяет остаток копейки между единицами одной позиции', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 100, count: 3, name: 'Чокер' })],
      promotional: makePromotional({ discount: 1 }),
    });
    const paymentBreakdown = resolveOrderPaymentBreakdown(order);
    const [position] = paymentBreakdown.positions;
    const unitTotalKopecks = position.unitAmountsKopecks.reduce((accumulator, amount) => accumulator + amount, 0);

    expect(unitTotalKopecks).toBe(position.lineAmountKopecks);
    expect(position.unitAmountsKopecks).toHaveLength(3);
    expect(Math.max(...position.unitAmountsKopecks) - Math.min(...position.unitAmountsKopecks)).toBe(1);
    assertCheckoutPaymentAndReceiptsMatch(order);
  });

  it('подгоняет процентную скидку к прежнему итогу getOrderPrice', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 500, count: 2, name: 'Чокер' })],
      deliveryPrice: 267.13,
      promotional: makePromotional({ discountPercent: 50 }),
    });
    const paymentBreakdown = resolveOrderPaymentBreakdown(order);

    expect(getOrderPrice(order)).toBe(633.56);
    expect(paymentBreakdown.payableKopecks).toBe(63356);
    expect(paymentBreakdown.positions[0].lineAmountKopecks).toBe(50000);
    expect(paymentBreakdown.payableDeliveryKopecks).toBe(13356);
    assertCheckoutPaymentAndReceiptsMatch(order);
  });

  it('держит строки 500,00 и 150,01 при промокоде 50% и доставке 300,01', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 1000, name: 'Чокер' })],
      deliveryPrice: 300.01,
      promotional: makePromotional({ discountPercent: 50 }),
    });
    const paymentBreakdown = resolveOrderPaymentBreakdown(order);

    expect(paymentBreakdown.payableKopecks).toBe(65001);
    expect(paymentBreakdown.positions[0].lineAmountKopecks).toBe(50000);
    expect(paymentBreakdown.payableDeliveryKopecks).toBe(15001);
    expect(paymentBreakdown.deliveryKopecks).toBe(30001);
    assertCheckoutPaymentAndReceiptsMatch(order);
  });

  it('применяет фиксированный промокод с ограничением по товарам', () => {
    const order = makeOrder({
      positions: [
        makePosition({ id: 1, itemId: 10, price: 4000 }),
        makePosition({ id: 2, itemId: 20, price: 2000 }),
      ],
      deliveryPrice: 300,
      promotional: makePromotional({ discount: 1000, items: [{ id: 10 }] }),
    });

    assertCheckoutPaymentAndReceiptsMatch(order);
    expect(resolveOrderPaymentBreakdown(order).payableKopecks).toBe(530000);
  });

  it('считает акцию 2+1 с подарочной единицей', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 1000, count: 3 })],
      deliveryPrice: 300,
      promotional: makePromotional({ buyTwoGetOne: true }),
    });
    const paymentBreakdown = resolveOrderPaymentBreakdown(order);

    expect(paymentBreakdown.payableKopecks).toBe(230100);
    expect(paymentBreakdown.positions[0].unitAmountsKopecks).toContain(100);
    assertCheckoutPaymentAndReceiptsMatch(order);
  });

  it('сохраняет скидку комплекта из discountPrice позиции', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 4000, discountPrice: 400 })],
      deliveryPrice: 300,
    });

    expect(resolveOrderPaymentBreakdown(order).payableKopecks).toBe(390000);
    assertCheckoutPaymentAndReceiptsMatch(order);
  });

  it('не добавляет строку доставки при самовывозе и бесплатной доставке', () => {
    const pickupOrder = makePickupOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 4000 })],
    });
    const freeDeliveryOrder = makeOrderWithFreeDeliveryByThreshold(
      [makePosition({ id: 1, itemId: 10, price: 12000 })],
    );

    expect(resolveOrderPaymentBreakdown(pickupOrder).delivery).toBeNull();
    expect(resolveOrderPaymentBreakdown(freeDeliveryOrder).delivery).toBeNull();
    assertCheckoutPaymentAndReceiptsMatch(pickupOrder);
    assertCheckoutPaymentAndReceiptsMatch(freeDeliveryOrder);
  });

  it('даёт одинаковые строки НПД при повторном расчёте того же заказа', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 1000, count: 2, name: 'Чокер' })],
      deliveryPrice: 300.01,
      promotional: makePromotional({ discountPercent: 50 }),
    });
    const automaticItems = buildNpdReceiptItems(order);
    const manualItems = buildNpdReceiptItems(order);

    expect(manualItems).toEqual(automaticItems);
  });

  it('сохраняет распределение при другом порядке позиций', () => {
    const firstOrder = makeOrder({
      positions: [
        makePosition({ id: 2, itemId: 20, price: 1000 }),
        makePosition({ id: 1, itemId: 10, price: 1000 }),
      ],
      deliveryPrice: 0,
      promotional: makePromotional({ discount: 1 }),
    });
    const secondOrder = makeOrder({
      positions: [
        makePosition({ id: 1, itemId: 10, price: 1000 }),
        makePosition({ id: 2, itemId: 20, price: 1000 }),
      ],
      deliveryPrice: 0,
      promotional: makePromotional({ discount: 1 }),
    });
    const firstAmounts = resolveOrderPaymentBreakdown(firstOrder).positions
      .slice()
      .sort((left, right) => left.orderPositionId - right.orderPositionId)
      .map((position) => position.lineAmountKopecks);
    const secondAmounts = resolveOrderPaymentBreakdown(secondOrder).positions
      .slice()
      .sort((left, right) => left.orderPositionId - right.orderPositionId)
      .map((position) => position.lineAmountKopecks);

    expect(firstAmounts).toEqual(secondAmounts);
  });

  it('читает суммы из снимка промокода без повторного округления', () => {
    const positions = [makePosition({ id: 1, itemId: 10, price: 1000, name: 'Чокер' })];
    const promotional = makePromotional({ discountPercent: 10 });
    const orderForSnapshot = makeOrder({
      positions,
      deliveryPrice: 300,
      promotional,
    });
    const settlement = resolveCheckoutSettlement({
      positions,
      deliveryType: DeliveryTypeEnum.YANDEX_DELIVERY,
      quotedDeliveryPrice: 300,
      promotional,
    });
    const promotionalSnapshot = buildOrderPromotionalSnapshot(
      promotional,
      positions,
      300,
      settlement,
    );
    const order = makeOrder({
      positions,
      deliveryPrice: 300,
      promotional,
      promotionalSnapshot,
    });
    const paymentBreakdown = resolveOrderPaymentBreakdown(order);

    expect(paymentBreakdown.payableKopecks).toBe(settlement.payableKopecks);
    expect(buildNpdReceiptItems(order)).toEqual(buildNpdReceiptItems(orderForSnapshot));
    assertCheckoutPaymentAndReceiptsMatch(orderForSnapshot);
  });

  it('подгоняет строки НПД к сумме транзакции, а не к сумме вебхука', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 1000, name: 'Чокер' })],
      deliveryPrice: 300.01,
      promotional: makePromotional({ discountPercent: 50 }),
    });
    const transactionKopecks = 65001;
    const webhookKopecks = 65000;
    const automaticItems = buildPaidOrderNpdReceiptItems(order, transactionKopecks);
    const manualItems = buildPaidOrderNpdReceiptItems(order, transactionKopecks);
    const webhookAlignedItems = buildNpdReceiptItemsFromBreakdown(
      alignOrderPaymentBreakdownToPayable(resolveOrderPaymentBreakdown(order), webhookKopecks),
    );

    expect(automaticItems).toEqual(manualItems);
    expect(getNpdReceiptItemsTotalKopecks(automaticItems)).toBe(transactionKopecks);
    expect(automaticItems.find(({ name }) => name === 'Доставка')?.amount).toBe(150.01);
    expect(getNpdReceiptItemsTotalKopecks(webhookAlignedItems)).toBe(webhookKopecks);
  });

  it('не переносит остаток копейки на другой товар при перестановке позиций без доставки', () => {
    const firstOrder = makePickupOrder({
      positions: [
        makePosition({ id: 2, itemId: 20, price: 1000 }),
        makePosition({ id: 1, itemId: 10, price: 1000 }),
      ],
    });
    const secondOrder = makePickupOrder({
      positions: [
        makePosition({ id: 1, itemId: 10, price: 1000 }),
        makePosition({ id: 2, itemId: 20, price: 1000 }),
      ],
    });
    const firstAligned = alignOrderPaymentBreakdownToPayable(
      resolveOrderPaymentBreakdown(firstOrder),
      199999,
    );
    const secondAligned = alignOrderPaymentBreakdownToPayable(
      resolveOrderPaymentBreakdown(secondOrder),
      199999,
    );
    const firstAmounts = firstAligned.positions
      .slice()
      .sort((left, right) => left.orderPositionId - right.orderPositionId)
      .map((position) => position.lineAmountKopecks);
    const secondAmounts = secondAligned.positions
      .slice()
      .sort((left, right) => left.orderPositionId - right.orderPositionId)
      .map((position) => position.lineAmountKopecks);

    expect(firstAmounts).toEqual(secondAmounts);
    expect(firstAmounts.reduce((accumulator, amount) => accumulator + amount, 0)).toBe(199999);
  });

  it('не собирает положительную доставку из отрицательной товарной строки при нулевом итоге', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 1000, name: 'Чокер' })],
      deliveryPrice: 300,
      promotional: makePromotional({ discount: 1500 }),
    });
    const paymentBreakdown = resolveOrderPaymentBreakdown(order);
    const acquiringReceipt = buildAcquiringReceiptItems(order);
    const npdItems = buildNpdReceiptItems(order);

    expect(getOrderPrice(order)).toBe(0);
    expect(paymentBreakdown.payableKopecks).toBe(0);
    expect(paymentBreakdown.delivery).toBeNull();
    expect(paymentBreakdown.positions.every((position) => position.lineAmountKopecks >= 0)).toBe(true);
    expect(acquiringReceipt.amount).toBe(0);
    expect(getAcquiringReceiptItemsTotalKopecks(acquiringReceipt.items)).toBe(0);
    expect(getNpdReceiptItemsTotalKopecks(npdItems)).toBe(0);
  });
});
