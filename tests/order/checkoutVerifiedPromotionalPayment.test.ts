import { describe, expect, it } from 'vitest';

import { buildAcquiringReceiptItems } from '@/utilities/order/buildAcquiringReceiptItems';
import { getOrderPrice } from '@/utilities/order/getOrderPrice';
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

    const orderWithVerifiedPromo = makeOrder({
      positions,
      deliveryPrice: 0,
      promotional: verifiedPromotional,
    });
    const orderWithReloadedPromo = makeOrder({
      positions,
      deliveryPrice: 0,
      promotional: staleReloadedPromotional,
    });

    expect(getOrderPrice(orderWithVerifiedPromo)).toBe(1900);
    expect(getOrderPrice(orderWithReloadedPromo)).toBe(1800);
    expect(buildAcquiringReceiptItems(orderWithVerifiedPromo).amount).toBe(1900);
  });
});