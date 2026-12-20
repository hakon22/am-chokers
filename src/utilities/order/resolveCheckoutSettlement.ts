import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import { PRICE_FOR_FREE_DELIVERY_RUB } from '@shared/delivery-config';
import { getOrderPrice } from '@/utilities/order/getOrderPrice';
import { resolveVariantDeliveryPrice } from '@/utilities/order/kitCheckout';
import type { OrderInterface } from '@/types/order/Order';
import type { OrderPositionInterface } from '@/types/order/OrderPosition';
import type { PromotionalInterface } from '@/types/promotional/PromotionalInterface';

export interface CheckoutExpectedTotalsInterface {
  payableKopecks: number;
  goodsKopecks: number;
  deliveryKopecks: number;
}

export interface CheckoutSettlementInterface extends CheckoutExpectedTotalsInterface {
  deliveryPriceRub: number;
  quoteRequired: boolean;
}

/** Входные данные для расчёта итога оформления одного варианта скидки */
export interface ResolveCheckoutSettlementParamsInterface {
  positions: OrderPositionInterface[];
  deliveryType?: DeliveryTypeEnum;
  quotedDeliveryPrice?: number;
  /** Тариф из тела запроса для клиентов без quotedPrice и expectedTotals */
  legacyDeliveryPriceRub?: number;
  promotional?: PromotionalInterface;
  priceForFreeDeliveryRub?: number;
}

/**
 * Определяет котировку доставки для расчёта оформления
 * @param quotedPrice - котировка виджета из тела запроса
 * @param deliveryPrice - сохранённый тариф доставки в заказе
 * @param useLegacyDeliveryPriceFallback - true для запросов без expectedTotals
 * @returns котировка или undefined, если v2 ещё не получил тариф
 */
export const resolveCheckoutQuotedDeliveryPrice = (
  quotedPrice: number | undefined,
  deliveryPrice: number,
  useLegacyDeliveryPriceFallback: boolean,
): number | undefined => {
  if (quotedPrice !== undefined) {
    return quotedPrice;
  }

  if (useLegacyDeliveryPriceFallback) {
    return deliveryPrice;
  }

  return undefined;
};

/**
 * Переводит рубли в целые копейки для сверки оформления
 * @param rubles - сумма в рублях
 * @returns копейки без дробной части
 */
export const moneyToKopecks = (rubles: number): number => Math.round(rubles * 100);

/**
 * Проверяет, нужна ли котировка доставки до оформления
 * @param goodsTotalRub - сумма товаров после скидки варианта
 * @param deliveryType - способ доставки
 * @param quotedDeliveryPrice - исходная котировка виджета
 * @param promotionalFreeDelivery - бесплатная доставка по промокоду
 * @param priceForFreeDeliveryRub - порог бесплатной доставки
 * @returns true, если платная доставка ожидается, но котировки нет
 */
export const isDeliveryQuoteRequired = (
  goodsTotalRub: number,
  deliveryType: DeliveryTypeEnum | undefined,
  quotedDeliveryPrice: number | undefined,
  promotionalFreeDelivery: boolean,
  priceForFreeDeliveryRub: number = PRICE_FOR_FREE_DELIVERY_RUB,
): boolean => {
  if (deliveryType === DeliveryTypeEnum.PICKUP) {
    return false;
  }

  if (goodsTotalRub >= priceForFreeDeliveryRub || promotionalFreeDelivery) {
    return false;
  }

  return quotedDeliveryPrice === undefined;
};

/**
 * Считает итог оформления для выбранного варианта скидки
 * @param params - позиции, доставка, котировка и промокод варианта
 * @returns суммы в копейках и признак отсутствующей котировки
 */
export const resolveCheckoutSettlement = ({
  positions,
  deliveryType,
  quotedDeliveryPrice,
  legacyDeliveryPriceRub,
  promotional,
  priceForFreeDeliveryRub = PRICE_FOR_FREE_DELIVERY_RUB,
}: ResolveCheckoutSettlementParamsInterface): CheckoutSettlementInterface => {
  const goodsTotalRub = getOrderPrice({ positions, deliveryPrice: 0, promotional } as Omit<OrderInterface, 'error' | 'loadingStatus'>);
  const promotionalFreeDelivery = !!promotional?.freeDelivery;
  const effectiveQuotedDeliveryPrice = quotedDeliveryPrice !== undefined
    ? quotedDeliveryPrice
    : legacyDeliveryPriceRub;
  const quoteRequired = isDeliveryQuoteRequired(
    goodsTotalRub,
    deliveryType,
    effectiveQuotedDeliveryPrice,
    promotionalFreeDelivery,
    priceForFreeDeliveryRub,
  );
  const deliveryPriceRub = quoteRequired
    ? 0
    : resolveVariantDeliveryPrice(
      goodsTotalRub,
      deliveryType,
      effectiveQuotedDeliveryPrice ?? 0,
      promotionalFreeDelivery,
      priceForFreeDeliveryRub,
    );
  const payableRub = quoteRequired
    ? goodsTotalRub
    : getOrderPrice({ positions, deliveryPrice: deliveryPriceRub, promotional } as Omit<OrderInterface, 'error' | 'loadingStatus'>);

  return {
    goodsKopecks: moneyToKopecks(goodsTotalRub),
    deliveryKopecks: moneyToKopecks(deliveryPriceRub),
    payableKopecks: moneyToKopecks(payableRub),
    deliveryPriceRub,
    quoteRequired,
  };
};