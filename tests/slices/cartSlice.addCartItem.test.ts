import { describe, expect, it } from 'vitest';

import reducer, { addCartItem } from '@/slices/cartSlice';
import type { CartItemInterface } from '@/types/cart/Cart';

const makeCartItem = (id: string, count: number): CartItemInterface => ({
  id,
  count,
  user: { id: 42 },
  item: {
    id: 10,
    price: 1000,
    discountPrice: 0,
    translations: [],
    group: { id: 1, code: 'g', translations: [] },
  },
} as unknown as CartItemInterface);

describe('cartSlice addCartItem', () => {
  it('заменяет строку по id, если сервер объединил количество', () => {
    const initialState = {
      cart: [makeCartItem('line-1', 1)],
      loadingStatus: 'finish' as const,
      error: null,
    };

    const mergedState = reducer(initialState, {
      type: addCartItem.fulfilled.type,
      payload: { code: 1, cartItem: makeCartItem('line-1', 2) },
    });

    expect(mergedState.cart).toHaveLength(1);
    expect(mergedState.cart[0].count).toBe(2);
  });

  it('добавляет новую строку, если id отсутствует', () => {
    const initialState = {
      cart: [makeCartItem('line-1', 1)],
      loadingStatus: 'finish' as const,
      error: null,
    };

    const nextState = reducer(initialState, {
      type: addCartItem.fulfilled.type,
      payload: { code: 1, cartItem: makeCartItem('line-2', 1) },
    });

    expect(nextState.cart).toHaveLength(2);
  });
});