import { describe, expect, it } from 'vitest';

import { applyAuthoritativeCountsToCartItems } from '@/utilities/cart/applyAuthoritativeCountsToCartItems';
import type { CartItemInterface } from '@/types/cart/Cart';

const makeCartItem = (rowId: string, itemId: number, count: number): CartItemInterface => ({
  id: rowId,
  count,
  item: {
    id: itemId,
    price: 1000,
    discountPrice: 0,
    deleted: false,
    outStock: false,
    translations: [],
    images: [],
  },
});

describe('applyAuthoritativeCountsToCartItems', () => {
  it('обновляет количество только у выбранных товаров с расхождением', () => {
    const cartItems = [
      makeCartItem('row-a', 1, 1),
      makeCartItem('row-b', 2, 3),
    ];
    const selectedCartItems = [makeCartItem('row-a', 1, 1)];
    const totalsByItemId = new Map([
      [1, {
        count: 2,
        payAmount: 2000,
        fullAmount: 2000,
        catalogGoodsAmount: 2000,
        unitCatalogPayPrice: 1000,
      }],
    ]);

    const syncedCart = applyAuthoritativeCountsToCartItems(cartItems, selectedCartItems, totalsByItemId);

    expect(syncedCart[0].count).toBe(2);
    expect(syncedCart[1].count).toBe(3);
  });
});