import { describe, expect, it } from 'vitest';

import { buildOrderPromotionalSnapshot } from '@/utilities/order/buildOrderPromotionalSnapshot';
import { buildAcquiringReceiptItems } from '@/utilities/order/buildAcquiringReceiptItems';
import { mergeOrderPromotionalFromSnapshot } from '@/utilities/order/applyOrderPromotionalSnapshot';
import { getOrderPrice } from '@/utilities/order/getOrderPrice';
import { moneyToKopecks } from '@/utilities/order/resolveCheckoutSettlement';
import { makeOrder, makePosition, makePromotional } from '@tests/order/getOrderPrice.fixtures';
describe('orderPromotionalSnapshot', () => {
  it('сохраняет итог заказа после изменения промокода в справочнике', () => {
    const positions = [
      makePosition({ id: 1, itemId: 10, price: 1000, count: 1 }),
      makePosition({ id: 2, itemId: 11, price: 1000, count: 1 }),
    ];
    const checkoutPromotional = makePromotional({
      discountPercent: 10,
      items: [{ id: 10 }],
    });
    const expectedTotals = {
      goodsKopecks: moneyToKopecks(1900),
      deliveryKopecks: 0,
      payableKopecks: moneyToKopecks(1900),
    };
    const promotionalSnapshot = buildOrderPromotionalSnapshot(
      checkoutPromotional,
      positions,
      0,
      expectedTotals,
    );
    const stalePromotional = makePromotional({
      discountPercent: 10,
    });
    const orderWithSnapshot = makeOrder({
      positions,
      deliveryPrice: 0,
      promotional: stalePromotional,
      promotionalSnapshot,
    });

    expect(getOrderPrice(orderWithSnapshot)).toBe(1900);
    expect(buildAcquiringReceiptItems(orderWithSnapshot).amount).toBe(1900);

    const mergedOrder = mergeOrderPromotionalFromSnapshot(orderWithSnapshot);
    expect(mergedOrder.promotional?.name).toBe(checkoutPromotional.name);
  });
});