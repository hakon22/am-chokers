// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';

import cartReducer, { decrementCartItem, removeCartItem } from '@/slices/cartSlice';
import { useCartItem } from '@/hooks/useCartItem';
import { SubmitContext } from '@/components/Context';
import type { CartItemInterface } from '@/types/cart/Cart';

vi.mock('@/hooks/useHasHydrated', () => ({
  useHasHydrated: () => true,
}));

const makeStore = (cartItem: CartItemInterface) => configureStore({
  reducer: { cart: cartReducer },
  preloadedState: { cart: { loadingStatus: 'finish', error: null, cart: [cartItem] } },
});

describe('useCartItem effectiveCount', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('уменьшает количество при effectiveCount > 1, даже если в сторе одна штука', async () => {
    const cartItem: CartItemInterface = {
      id: 'row-1',
      count: 1,
      item: { id: 99, price: 500, discountPrice: 0 },
    };
    const store = makeStore(cartItem);
    const decrementSpy = vi.spyOn(store, 'dispatch').mockImplementation((action) => {
      if (typeof action === 'function') {
        return action(store.dispatch, store.getState, undefined);
      }

      return action;
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <Provider store={store}>
        <SubmitContext.Provider value={{ isSubmit: false, setIsSubmit: vi.fn() }}>
          {children}
        </SubmitContext.Provider>
      </Provider>
    );

    const { result } = renderHook(
      () => useCartItem(99, { cartRowId: 'row-1', effectiveCount: 2 }),
      { wrapper },
    );

    await act(async () => {
      await result.current.handleDecrement();
    });

    expect(decrementSpy).toHaveBeenCalledWith(expect.objectContaining({ type: decrementCartItem.pending.type }));
    expect(decrementSpy).not.toHaveBeenCalledWith(expect.objectContaining({ type: removeCartItem.pending.type }));
  });
});