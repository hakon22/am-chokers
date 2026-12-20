import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import type { KitCartLine } from '@/utilities/order/kitDiscount';
import type { CartItemInterface } from '@/types/cart/Cart';

interface CartLineInterface {
  itemId: number;
  count: number;
}

/**
 * Преобразует строки корзины в формат расчёта комплектов
 * @param cartItems - доступные строки корзины
 * @returns строки для calculateKitDiscount
 */
export const mapCartItemsToKitCartLines = (cartItems: CartItemInterface[]): KitCartLine[] => (
  cartItems.map(({ item, count }) => ({
    itemId: item.id,
    groupId: item.group?.id ?? null,
    price: item.price,
    discountPrice: item.discountPrice,
    count,
  }))
);

/**
 * Тариф доставки одного варианта скидки до вызова getOrderPrice
 * @param goodsTotal - сумма товаров после скидки этого варианта
 * @param deliveryType - уже выбранный способ доставки
 * @param savedDeliveryPrice - сохранённая цена пункта
 * @param promotionalFreeDelivery - у этого варианта включена бесплатная доставка промокода
 * @param priceForFreeDelivery - порог бесплатной доставки в рублях
 * @returns цена доставки, которую нужно передать в getOrderPrice
 */
export const resolveVariantDeliveryPrice = (
  goodsTotal: number,
  deliveryType: DeliveryTypeEnum | undefined,
  savedDeliveryPrice: number,
  promotionalFreeDelivery: boolean,
  priceForFreeDelivery: number,
): number => {
  if (deliveryType === DeliveryTypeEnum.PICKUP) {
    return 0;
  }

  if (goodsTotal >= priceForFreeDelivery || promotionalFreeDelivery) {
    return 0;
  }

  return savedDeliveryPrice;
};

/**
 * Цена одной штуки для Яндекс Доставки в копейках
 * @param price - цена товара
 * @param discountPrice - скидка за штуку в рублях
 * @returns цена единицы в копейках
 */
export const getYandexUnitPriceKopecks = (price: number, discountPrice: number): number => Math.round((price - discountPrice) * 100);

/**
 * Число исходных строк корзины: доли одного товара не увеличивают посылку
 * @param itemIds - id товаров сохранённых позиций
 * @returns сколько строк было до деления по скидкам
 */
export const countOriginalCartLines = (itemIds: number[]): number => new Set(itemIds).size;

/**
 * Складывает штуки отменённого заказа с уже лежащими в корзине
 * @param cartLines - текущие строки корзины
 * @param returnedLines - доли заказа, уже сложенные по товару не требуются: функция сама суммирует
 * @returns одна строка на товар
 */
export const mergeReturnedItemCounts = (cartLines: CartLineInterface[], returnedLines: CartLineInterface[]): CartLineInterface[] => {
  const counts = new Map<number, number>();

  cartLines.forEach((line) => {
    counts.set(line.itemId, (counts.get(line.itemId) ?? 0) + line.count);
  });

  returnedLines.forEach((line) => {
    counts.set(line.itemId, (counts.get(line.itemId) ?? 0) + line.count);
  });

  return [...counts.entries()].map(([itemId, count]) => ({ itemId, count }));
};
