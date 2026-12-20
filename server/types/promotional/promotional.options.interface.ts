import type { EntityManager } from 'typeorm';

export interface PromotionalOptionsInterface {
  /** С заказами */
  withOrders?: boolean;
  /** Учитывать параметр `withExpired` */
  considerWithExpired?: boolean;
  /** Менеджер текущей транзакции оформления */
  manager?: EntityManager;
}
