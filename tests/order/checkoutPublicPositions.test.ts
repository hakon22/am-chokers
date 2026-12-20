import { describe, expect, it } from 'vitest';

import {
  aggregateCheckoutPublicPositionsByItemId,
  buildKitQuoteFromCheckoutPublicPositions,
  buildCheckoutPublicPositions,
  buildKitCartLinesFromCheckoutPublicPositions,
  calculateCatalogGoodsTotalRubFromCheckoutPositions,
  mapCheckoutPublicPositionsToCatalogOrderPositions,
} from '@/utilities/order/checkoutPublicPositions';
import type { CartItemInterface } from '@/types/cart/Cart';

describe('checkoutPublicPositions', () => {
  it('сохраняет kitId и отдельную скидку комплекта при каталожной скидке', () => {
    const preparedPositions = buildCheckoutPublicPositions([
      {
        count: 1,
        price: 3000,
        discountPrice: 840,
        catalogDiscountPrice: 600,
        kitDiscountAmount: 240,
        kitId: 42,
        kitName: 'Комплект',
        kitDiscountPercent: 10,
        item: { id: 10 },
      },
    ]);
    const kitQuote = buildKitQuoteFromCheckoutPublicPositions(preparedPositions);
    const part = kitQuote.lines[0]?.parts[0];

    expect(part?.kitDiscountAmount).toBe(240);
    expect(part?.catalogDiscountPrice).toBe(600);
    expect(part?.kitId).toBe(42);
    expect(kitQuote.discounts).toEqual([{
      kitId: 42,
      kitName: 'Комплект',
      discountPercent: 10,
      amount: 240,
    }]);
    expect(kitQuote.lines[0]?.payAmount).toBe(2160);
  });

  it('считает товарную сумму до скидки комплекта и хранит серверное количество', () => {
    const preparedPositions = buildCheckoutPublicPositions([
      {
        count: 2,
        price: 1200,
        discountPrice: 0,
        catalogDiscountPrice: 0,
        kitDiscountAmount: 0,
        kitId: null,
        item: { id: 11 },
      },
    ]);
    const catalogGoodsTotal = calculateCatalogGoodsTotalRubFromCheckoutPositions(preparedPositions);
    const totalsByItemId = aggregateCheckoutPublicPositionsByItemId(preparedPositions);

    expect(catalogGoodsTotal).toBe(2400);
    expect(totalsByItemId.get(11)?.count).toBe(2);
    expect(totalsByItemId.get(11)?.payAmount).toBe(2400);
    expect(totalsByItemId.get(11)?.unitCatalogPayPrice).toBe(1200);
  });

  it('строит каталожные позиции и строки комплекта для сравнения вариантов', () => {
    const preparedPositions = buildCheckoutPublicPositions([
      {
        count: 1,
        price: 3000,
        discountPrice: 840,
        catalogDiscountPrice: 600,
        kitDiscountAmount: 240,
        kitId: 42,
        item: { id: 10 },
      },
    ]);
    const catalogPositions = mapCheckoutPublicPositionsToCatalogOrderPositions(preparedPositions);
    const kitCartLines = buildKitCartLinesFromCheckoutPublicPositions(preparedPositions, [{
      id: 'cart-row',
      count: 1,
      item: {
        id: 10,
        price: 3000,
        discountPrice: 600,
        group: { id: 5 },
      },
    } as CartItemInterface]);

    expect(catalogPositions[0]?.discountPrice).toBe(600);
    expect(kitCartLines).toEqual([{
      itemId: 10,
      groupId: 5,
      price: 3000,
      discountPrice: 600,
      count: 1,
    }]);
  });
});