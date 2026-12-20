/** Причина ответа пересчёта при оформлении без создания заказа */
export enum CheckoutRecalculationReasonEnum {
  /** Серверный итог не совпал с expectedTotals клиента */
  CHECKOUT_TOTAL_CHANGED = 'CHECKOUT_TOTAL_CHANGED',
  /** Нужна котировка доставки для выбранного способа */
  DELIVERY_QUOTE_REQUIRED = 'DELIVERY_QUOTE_REQUIRED',
}