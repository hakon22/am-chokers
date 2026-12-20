import { describe, expect, it } from 'vitest';

import { buildOrderPromotionalSnapshot } from '@/utilities/order/buildOrderPromotionalSnapshot';
import { buildAcquiringReceiptItems } from '@/utilities/order/buildAcquiringReceiptItems';
import { getOrderPrice } from '@/utilities/order/getOrderPrice';
import { moneyToKopecks } from '@/utilities/order/resolveCheckoutSettlement';
import { makeOrder, makePosition, makePromotional } from '@tests/order/getOrderPrice.fixtures';

describe('checkoutVerifiedPromotionalPayment', () => {
  it('считает оплату по промокоду из сверки, а не по повторно загруженному', () => {
    const positions = [
      makePosition({ id: 1, itemId: 10, price: 1000, count: 1 }),
      makePosition({ id: 2, itemId: 11, price: 1000, count: 1 }),
    ];
    const verifiedPromotional = makePromotional({
      discountPercent: 10,
      items: [{ id: 10 }],
    });
    const staleReloadedPromotional = makePromotional({
      discountPercent: 10,
    });

    const expectedTotals = {
      goodsKopecks: moneyToKopecks(1900),
      deliveryKopecks: 0,
      payableKopecks: moneyToKopecks(1900),
    };
    const promotionalSnapshot = buildOrderPromotionalSnapshot(
      verifiedPromotional,
      positions,
      0,
      expectedTotals,
    );
    const orderWithSnapshot = makeOrder({
      positions,
      deliveryPrice: 0,
      promotional: staleReloadedPromotional,
      promotionalSnapshot,
    });
    const orderWithReloadedPromo = makeOrder({
      positions,
      deliveryPrice: 0,
      promotional: staleReloadedPromotional,
    });

    expect(getOrderPrice(orderWithSnapshot)).toBe(1900);
    expect(getOrderPrice(orderWithReloadedPromo)).toBe(1800);
    expect(buildAcquiringReceiptItems(orderWithSnapshot).amount).toBe(1900);
  });
});