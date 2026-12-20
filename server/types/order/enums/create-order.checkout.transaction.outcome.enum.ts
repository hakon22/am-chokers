/** Исход транзакции createOne до ответа клиенту */
export enum CreateOrderCheckoutTransactionOutcomeEnum {
  /** Нужен пересчёт или котировка, заказ не создан */
  RECALCULATION = 'RECALCULATION',
  /** Заказ записан в БД */
  CREATED = 'CREATED',
}