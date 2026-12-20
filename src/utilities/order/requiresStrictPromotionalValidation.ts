import _ from 'lodash';

import { OrderDiscountSourceEnum } from '@server/types/order/enums/order.discount.source.enum';

/**
 * Есть ли в запросе оформления промокод с валидным id
 * @param promotional - промокод из тела запроса
 * @returns true, если передан id промокода
 */
export const hasCheckoutPromotionalRequest = (
  promotional: { id?: number; } | null | undefined,
): boolean => !_.isNil(promotional?.id);

/**
 * Нужно ли проверить промокод до расчёта комплекта
 * @param discountSource - выбранный источник скидки
 * @param hasPromotional - передан ли промокод в запросе
 * @returns true для оформления только по промокоду или без комплекта
 */
export const requiresStrictPromotionalValidation = (
  discountSource: OrderDiscountSourceEnum | null | undefined,
  hasPromotional: boolean,
): boolean => (
  discountSource === OrderDiscountSourceEnum.PROMOTIONAL
  || (hasPromotional && discountSource !== OrderDiscountSourceEnum.KIT)
);