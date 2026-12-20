import { useCallback, useContext, useMemo } from 'react';

import { useAppDispatch, useAppSelector } from '@/hooks/reduxHooks';
import { useHydrationSafeInCart } from '@/hooks/useHydrationSafeInCart';
import { useHasHydrated } from '@/hooks/useHasHydrated';
import { SubmitContext } from '@/components/Context';
import { addCartItem, incrementCartItem, decrementCartItem, removeCartItem } from '@/slices/cartSlice';
import type { CartItemFormInterface } from '@/types/cart/Cart';

interface UseCartItemOptionsInterface {
  /** id строки корзины, если на экране несколько операций по одной строке */
  cartRowId?: string;
  /** Количество из подтверждённого расчёта, если оно расходится со стором */
  effectiveCount?: number;
}

/**
 * Управление добавлением товара в корзину и изменением количества
 * @param itemId - идентификатор товара
 * @param options - привязка к строке корзины и отображаемое количество после пересчёта
 * @returns состояние позиции в корзине и обработчики add/increment/decrement
 */
export const useCartItem = (itemId: number, options?: UseCartItemOptionsInterface) => {
  const dispatch = useAppDispatch();
  const { setIsSubmit } = useContext(SubmitContext);
  const inCartByItemId = useHydrationSafeInCart(itemId);
  const hasHydrated = useHasHydrated();
  const { cart } = useAppSelector((state) => state.cart);
  const { cartRowId, effectiveCount } = options ?? {};
  const inCart = useMemo(() => {
    if (!hasHydrated) {
      return undefined;
    }

    if (cartRowId) {
      const cartRow = cart.find((cartItem) => cartItem.id === cartRowId);

      return cartRow ?? inCartByItemId;
    }

    return inCartByItemId;
  }, [cart, cartRowId, hasHydrated, inCartByItemId]);
  const quantityForControls = effectiveCount ?? inCart?.count;

  const handleAdd = useCallback(async (count = 1) => {
    setIsSubmit(true);
    await dispatch(addCartItem({ count, item: { id: itemId } } as CartItemFormInterface));
    setIsSubmit(false);
  }, [dispatch, itemId, setIsSubmit]);

  const handleIncrement = useCallback(async () => {
    if (!inCart) {
      return;
    }
    setIsSubmit(true);
    await dispatch(incrementCartItem(inCart.id));
    setIsSubmit(false);
  }, [dispatch, inCart, setIsSubmit]);

  const handleDecrement = useCallback(async () => {
    if (!inCart) {
      return;
    }
    setIsSubmit(true);
    const currentQuantity = effectiveCount ?? inCart.count;

    await dispatch(currentQuantity > 1 ? decrementCartItem(inCart.id) : removeCartItem(inCart.id));
    setIsSubmit(false);
  }, [dispatch, effectiveCount, inCart, setIsSubmit]);

  return { inCart, quantityForControls, handleAdd, handleIncrement, handleDecrement };
};
