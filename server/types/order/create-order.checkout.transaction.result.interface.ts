import { CreateOrderCheckoutTransactionOutcomeEnum } from '@server/types/order/enums/create-order.checkout.transaction.outcome.enum';
import type { OrderEntity } from '@server/db/entities/order.entity';
import type { PromotionalEntity } from '@server/db/entities/promotional.entity';
import type { PromotionalInterface } from '@/types/promotional/PromotionalInterface';
import type { CheckoutPublicPositionInterface } from '@/utilities/order/checkoutPublicPositions';
import type { CheckoutExpectedTotalsInterface } from '@/utilities/order/resolveCheckoutSettlement';
import type { CheckoutRecalculationReasonEnum } from '@server/types/order/enums/checkout.recalculation.reason.enum';
import type { OrderDiscountSourceEnum } from '@server/types/order/enums/order.discount.source.enum';

/** Пересчёт внутри транзакции оформления */
export interface CreateOrderCheckoutRecalculationTransactionInterface {
  outcome: CreateOrderCheckoutTransactionOutcomeEnum.RECALCULATION;
  reason: CheckoutRecalculationReasonEnum;
  expectedTotals: CheckoutExpectedTotalsInterface;
  discountSource: OrderDiscountSourceEnum | null;
  promotional: PromotionalInterface | null;
  checkoutPositions: CheckoutPublicPositionInterface[];
}

/** Успешное создание заказа внутри транзакции */
export interface CreateOrderCheckoutCreatedTransactionInterface {
  outcome: CreateOrderCheckoutTransactionOutcomeEnum.CREATED;
  order: OrderEntity;
  refreshToken: string | undefined;
  /** Промокод, участвовавший в сверке суммы до записи заказа */
  verifiedPromotional: PromotionalEntity | null;
}

/** Результат транзакции createOne до оплаты и уведомлений */
export type CreateOrderCheckoutTransactionResultInterface =
  | CreateOrderCheckoutRecalculationTransactionInterface
  | CreateOrderCheckoutCreatedTransactionInterface;

/**
 * Проверяет, что транзакция завершилась пересчётом без записи заказа
 * @param result - результат транзакции createOne
 * @returns true, если нужен ответ code 3
 */
export const isCreateOrderCheckoutRecalculationTransaction = (
  result: CreateOrderCheckoutTransactionResultInterface,
): result is CreateOrderCheckoutRecalculationTransactionInterface => (
  result.outcome === CreateOrderCheckoutTransactionOutcomeEnum.RECALCULATION
);