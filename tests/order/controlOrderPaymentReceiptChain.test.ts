import { describe, expect, it } from 'vitest';

import { buildAcquiringReceiptItems, getAcquiringReceiptItemsTotalKopecks } from '@/utilities/order/buildAcquiringReceiptItems';
import { getNpdReceiptItemsTotalKopecks } from '@/utilities/order/buildNpdReceiptItems';
import { buildPaidOrderNpdReceiptItems } from '@/utilities/order/buildPaidOrderNpdReceiptItems';
import { buildOrderPromotionalSnapshot } from '@/utilities/order/buildOrderPromotionalSnapshot';
import { getOrderPrice } from '@/utilities/order/getOrderPrice';
import { moneyToKopecks, resolveCheckoutSettlement } from '@/utilities/order/resolveCheckoutSettlement';
import { compareWebhookAndTransactionAmount } from '@/utilities/order/resolveWebhookTransactionAmount';
import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import { makeOrder, makePosition, makePromotional } from '@tests/order/getOrderPrice.fixtures';

/**
 * Собирает новый заказ так же, как checkout: settlement, снимок и сохранённые суммы
 * @param positions - позиции контрольного заказа
 * @param deliveryPrice - тариф доставки в рублях
 * @param promotional - промокод оформления
 * @returns заказ со снимком промокода
 */
const makeControlOrder = (
  positions: ReturnType<typeof makePosition>[],
  deliveryPrice: number,
  promotional: ReturnType<typeof makePromotional>,
) => {
  const settlement = resolveCheckoutSettlement({
    positions,
    deliveryType: DeliveryTypeEnum.YANDEX_DELIVERY,
    quotedDeliveryPrice: deliveryPrice,
    promotional,
  });
  const promotionalSnapshot = buildOrderPromotionalSnapshot(
    promotional,
    positions,
    settlement.deliveryPriceRub,
    settlement,
  );

  return makeOrder({
    positions,
    deliveryPrice: settlement.deliveryPriceRub,
    promotional,
    promotionalSnapshot,
  });
};

describe('controlOrderPaymentReceiptChain', () => {
  it('проводит контрольный заказ 650,01 через checkout, ЮKassa и оба пути НПД', () => {
    const positions = [makePosition({ id: 1, itemId: 10, price: 1000, name: 'Чокер' })];
    const promotional = makePromotional({ discountPercent: 50 });
    const order = makeControlOrder(positions, 300.01, promotional);
    const acquiringReceipt = buildAcquiringReceiptItems(order);
    const transactionAmount = acquiringReceipt.amount;
    const automaticItems = buildPaidOrderNpdReceiptItems(order, moneyToKopecks(transactionAmount));
    const manualItems = buildPaidOrderNpdReceiptItems(order, moneyToKopecks(transactionAmount));
    const comparison = compareWebhookAndTransactionAmount('650.00', transactionAmount);

    expect(getOrderPrice(order)).toBe(650.01);
    expect(transactionAmount).toBe(650.01);
    expect(getAcquiringReceiptItemsTotalKopecks(acquiringReceipt.items)).toBe(65001);
    expect(acquiringReceipt.items.every((item) => Number(item.amount.value) > 0)).toBe(true);
    expect(automaticItems).toEqual(manualItems);
    expect(getNpdReceiptItemsTotalKopecks(automaticItems)).toBe(65001);
    expect(automaticItems.find(({ name }) => name === 'Доставка')?.amount).toBe(150.01);
    expect(comparison.hasMismatch).toBe(true);
    expect(comparison.transactionKopecks).toBe(65001);
  });

  it('проводит контрольный заказ с полной скидкой позиции без нулевых строк в чеках', () => {
    const positions = [
      makePosition({ id: 1, itemId: 10, price: 1000, name: 'Колье' }),
      makePosition({ id: 2, itemId: 20, price: 1500, name: 'Чокер' }),
    ];
    const promotional = makePromotional({ discount: 1000, items: [{ id: 10 }] });
    const order = makeControlOrder(positions, 0, promotional);
    const acquiringReceipt = buildAcquiringReceiptItems(order);
    const npdItems = buildPaidOrderNpdReceiptItems(order, moneyToKopecks(acquiringReceipt.amount));

    expect(getOrderPrice(order)).toBe(1500);
    expect(acquiringReceipt.items.every((item) => Number(item.amount.value) > 0)).toBe(true);
    expect(npdItems.every(({ amount }) => Number(amount) > 0)).toBe(true);
    expect(getAcquiringReceiptItemsTotalKopecks(acquiringReceipt.items)).toBe(150000);
    expect(getNpdReceiptItemsTotalKopecks(npdItems)).toBe(150000);
  });

  it('проводит контрольный заказ с промокодом 1500 без положительных строк при нулевой оплате', () => {
    const positions = [makePosition({ id: 1, itemId: 10, price: 1000, name: 'Чокер' })];
    const promotional = makePromotional({ discount: 1500 });
    const order = makeControlOrder(positions, 300, promotional);
    const acquiringReceipt = buildAcquiringReceiptItems(order);
    const npdItems = buildPaidOrderNpdReceiptItems(order, 0);

    expect(getOrderPrice(order)).toBe(0);
    expect(acquiringReceipt.amount).toBe(0);
    expect(acquiringReceipt.items).toEqual([]);
    expect(getAcquiringReceiptItemsTotalKopecks(acquiringReceipt.items)).toBe(0);
    expect(npdItems).toEqual([]);
    expect(getNpdReceiptItemsTotalKopecks(npdItems)).toBe(0);
  });
});
