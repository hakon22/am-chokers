import type { CheckoutRecalculationResponseInterface, OrderInterface } from '@/types/order/Order';

export interface CreateOrderCreatedPayloadInterface {
  order: OrderInterface;
  url: string;
  refreshToken?: string;
}

export type CreateOrderServiceResult =
  | CheckoutRecalculationResponseInterface
  | CreateOrderCreatedPayloadInterface;

/**
 * Проверяет, что createOne вернул пересчёт оформления, а не созданный заказ
 * @param result - ответ OrderService.createOne
 * @returns true для code 3 с reason и актуальными суммами
 */
export const isCheckoutRecalculationResponse = (
  result: CreateOrderServiceResult,
): result is CheckoutRecalculationResponseInterface => (
  'code' in result && result.code === 3
);