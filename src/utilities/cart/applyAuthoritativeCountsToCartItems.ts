import type { CartItemInterface } from '@/types/cart/Cart';
import type { AuthoritativeCheckoutItemTotalsInterface } from '@/utilities/order/checkoutPublicPositions';

/**
 * Подставляет количество из подтверждённого расчёта в строки выбранных товаров
 * @param cartItems - все позиции корзины в сторе
 * @param selectedCartItems - отмеченные к оформлению строки
 * @param totalsByItemId - сводка по товару из checkoutPositions
 * @returns новый массив корзины с актуальным count для выбранных товаров
 */
export const applyAuthoritativeCountsToCartItems = (
  cartItems: CartItemInterface[],
  selectedCartItems: CartItemInterface[],
  totalsByItemId: Map<number, AuthoritativeCheckoutItemTotalsInterface>,
): CartItemInterface[] => {
  const selectedItemIds = new Set(selectedCartItems.map(({ item }) => item.id));

  return cartItems.map((cartItem) => {
    if (!selectedItemIds.has(cartItem.item.id)) {
      return cartItem;
    }

    const authoritativeTotals = totalsByItemId.get(cartItem.item.id);

    if (!authoritativeTotals || authoritativeTotals.count === cartItem.count) {
      return cartItem;
    }

    return {
      ...cartItem,
      count: authoritativeTotals.count,
    };
  });
};