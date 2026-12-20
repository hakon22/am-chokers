import { describe, expect, it } from 'vitest';

import {
  isDeliveryQuoteRequired,
  resolveCheckoutQuotedDeliveryPrice,
  resolveCheckoutSettlement,
} from '@/utilities/order/resolveCheckoutSettlement';
import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import { makePosition, makePromotional } from '@tests/order/getOrderPrice.fixtures';

describe('resolveCheckoutSettlement', () => {
  it('принимает явную нулевую котировку доставки', () => {
    const quoted = resolveCheckoutQuotedDeliveryPrice(0, 350, false);
    expect(quoted).toBe(0);
    expect(isDeliveryQuoteRequired(4000, DeliveryTypeEnum.YANDEX_DELIVERY, quoted, false)).toBe(false);
  });

  it('сохраняет legacy-тариф без expectedTotals', () => {
    const quoted = resolveCheckoutQuotedDeliveryPrice(undefined, 350, true);
    expect(quoted).toBe(350);
  });

  it('требует котировку для v2 без legacy и без quotedPrice', () => {
    const positions = [makePosition({ id: 1, itemId: 10, price: 4000, count: 1 })];
    const settlement = resolveCheckoutSettlement({
      positions,
      deliveryType: DeliveryTypeEnum.YANDEX_DELIVERY,
      quotedDeliveryPrice: undefined,
    });

    expect(settlement.quoteRequired).toBe(true);
    expect(settlement.deliveryKopecks).toBe(0);
  });

  it('считает платную доставку по legacy-тарифу', () => {
    const positions = [makePosition({ id: 1, itemId: 10, price: 4000, count: 1 })];
    const settlement = resolveCheckoutSettlement({
      positions,
      deliveryType: DeliveryTypeEnum.YANDEX_DELIVERY,
      legacyDeliveryPriceRub: 350,
    });

    expect(settlement.quoteRequired).toBe(false);
    expect(settlement.deliveryKopecks).toBe(35000);
    expect(settlement.payableKopecks).toBe(435000);
  });

  it('оценивает доставку по сумме товаров после скидки промокода', () => {
    const positions = [makePosition({ id: 1, itemId: 10, price: 10100, count: 1 })];
    const settlement = resolveCheckoutSettlement({
      positions,
      deliveryType: DeliveryTypeEnum.YANDEX_DELIVERY,
      quotedDeliveryPrice: 350,
      promotional: makePromotional({ discountPercent: 10 }),
      priceForFreeDeliveryRub: 10000,
    });

    expect(settlement.goodsKopecks).toBe(909000);
    expect(settlement.deliveryKopecks).toBe(35000);
    expect(settlement.payableKopecks).toBe(940500);
  });
});