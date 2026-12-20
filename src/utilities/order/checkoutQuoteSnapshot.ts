import type { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import type { OrderDiscountSourceEnum } from '@server/types/order/enums/order.discount.source.enum';
import type { CartItemInterface } from '@/types/cart/Cart';
import type { CheckoutExpectedTotalsInterface } from '@/utilities/order/resolveCheckoutSettlement';
import type { CheckoutPublicPositionInterface } from '@/utilities/order/checkoutPublicPositions';
import type { CheckoutPublicPromotionalInterface } from '@/utilities/promotional/projectCheckoutPublicPromotional';

/** Доставка и выбор корзины, с которыми согласован подтверждённый расчёт */
export interface ConfirmedQuoteCheckoutBindingContextInterface {
  deliveryType?: DeliveryTypeEnum;
  savedDeliveryPrice?: number;
  deliveryAddress: string;
}

/** Снимок итога после серверного пересчёта до следующего изменения корзины */
export interface ConfirmedCheckoutQuoteInterface {
  discountSource: OrderDiscountSourceEnum | null;
  expectedTotals: CheckoutExpectedTotalsInterface;
  promotional?: CheckoutPublicPromotionalInterface | null;
  checkoutPositions?: CheckoutPublicPositionInterface[];
}

/**
 * Формирует снимок из ответа пересчёта оформления
 * @param discountSource - источник скидки, который подтвердил сервер
 * @param expectedTotals - актуальные суммы в копейках
 * @param promotional - конфигурация промокода из ответа сервера
 * @param checkoutPositions - согласованная разбивка позиций выбранного расчёта
 * @returns снимок для отображения и повторного POST
 */
export const buildConfirmedCheckoutQuote = (
  discountSource: OrderDiscountSourceEnum | null,
  expectedTotals: CheckoutExpectedTotalsInterface,
  promotional?: CheckoutPublicPromotionalInterface | null,
  checkoutPositions?: CheckoutPublicPositionInterface[],
): ConfirmedCheckoutQuoteInterface => ({
  discountSource,
  expectedTotals,
  promotional,
  checkoutPositions,
});

/**
 * Подпись выбранных строк корзины по фактическому количеству в каждой строке
 * @param selectedCartItems - отмеченные позиции корзины
 * @returns стабильная строка для сравнения
 */
export const buildConfirmedQuoteCartSelectionSignature = (
  selectedCartItems: CartItemInterface[],
): string => (
  selectedCartItems
    .map((cartItem) => `${cartItem.id}:${cartItem.count}`)
    .sort()
    .join('|')
);

/**
 * Подпись контекста оформления для проверки актуальности подтверждённого расчёта
 * @param selectedCartItems - отмеченные позиции корзины с актуальным count
 * @param deliveryBinding - способ доставки, котировка и адрес ПВЗ
 * @returns строка для сравнения с сохранённой при принятии ответа
 */
export const buildConfirmedQuoteCheckoutBindingSignature = (
  selectedCartItems: CartItemInterface[],
  deliveryBinding: ConfirmedQuoteCheckoutBindingContextInterface,
): string => {
  const cartSignature = buildConfirmedQuoteCartSelectionSignature(selectedCartItems);
  const { deliveryType, savedDeliveryPrice, deliveryAddress } = deliveryBinding;

  return `${cartSignature}@@${deliveryType ?? ''}@@${savedDeliveryPrice ?? ''}@@${deliveryAddress}`;
};

/**
 * Подпись выбора корзины и доставки, если сервер не вернул разбивку позиций
 * @param selectedCartItems - отмеченные позиции корзины
 * @param deliveryBinding - способ доставки, котировка и адрес ПВЗ
 * @returns строка для сравнения с сохранённой при принятии ответа
 */
export const buildConfirmedQuoteSelectionBindingSignature = (
  selectedCartItems: CartItemInterface[],
  deliveryBinding: ConfirmedQuoteCheckoutBindingContextInterface,
): string => (
  buildConfirmedQuoteCheckoutBindingSignature(selectedCartItems, deliveryBinding)
);