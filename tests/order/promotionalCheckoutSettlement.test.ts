import { describe, expect, it } from 'vitest';

import { resolveCheckoutSettlement } from '@/utilities/order/resolveCheckoutSettlement';
import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import { makePosition, makePromotional } from '@tests/order/getOrderPrice.fixtures';

describe('promotionalCheckoutSettlement', () => {
  it('учитывает ограничение промокода по товару при сверке оформления', () => {
    const positions = [
      makePosition({ id: 1, itemId: 10, price: 1000, count: 1 }),
      makePosition({ id: 2, itemId: 11, price: 1000, count: 1 }),
    ];
    const promotionalWithItemRestriction = makePromotional({
      discountPercent: 10,
      items: [{ id: 10 }],
    });
    const promotionalWithoutItems = makePromotional({
      discountPercent: 10,
    });

    const restrictedSettlement = resolveCheckoutSettlement({
      positions,
      deliveryType: DeliveryTypeEnum.PICKUP,
      promotional: promotionalWithItemRestriction,
    });
    const unrestrictedSettlement = resolveCheckoutSettlement({
      positions,
      deliveryType: DeliveryTypeEnum.PICKUP,
      promotional: promotionalWithoutItems,
    });

    expect(restrictedSettlement.payableKopecks).toBe(190000);
    expect(unrestrictedSettlement.payableKopecks).toBe(180000);
  });
});