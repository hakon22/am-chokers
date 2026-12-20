import { describe, expect, it } from 'vitest';

import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import { resolveCheckoutSettlement } from '@/utilities/order/resolveCheckoutSettlement';
import { makePosition, makePromotional } from '@tests/order/getOrderPrice.fixtures';

describe('compareCheckoutDiscountOptions', () => {
  it('считает альтернативный промокод с доставкой после скидки, а не по каталожной сумме', () => {
    const catalogPositions = [makePosition({ id: 1, itemId: 10, price: 10100, count: 1 })];
    const promotionalSettlement = resolveCheckoutSettlement({
      positions: catalogPositions,
      deliveryType: DeliveryTypeEnum.YANDEX_DELIVERY,
      quotedDeliveryPrice: 350,
      promotional: makePromotional({ discountPercent: 10 }),
      priceForFreeDeliveryRub: 10000,
    });
    const catalogOnlyPayableRub = 9090;
    const kitPayableRub = 9400;

    expect(promotionalSettlement.payableKopecks / 100).toBe(9405);
    expect(promotionalSettlement.payableKopecks / 100).toBeGreaterThan(catalogOnlyPayableRub);
    expect(kitPayableRub).toBeLessThan(promotionalSettlement.payableKopecks / 100);
  });

  it('не считает итог к оплате при неизвестной котировке доставки', () => {
    const kitPositions = [makePosition({ id: 1, itemId: 10, price: 9050, count: 1 })];
    const kitSettlement = resolveCheckoutSettlement({
      positions: kitPositions,
      deliveryType: DeliveryTypeEnum.YANDEX_DELIVERY,
      quotedDeliveryPrice: undefined,
      priceForFreeDeliveryRub: 10000,
    });

    expect(kitSettlement.quoteRequired).toBe(true);
    expect(kitSettlement.payableKopecks).toBe(905000);
  });
});