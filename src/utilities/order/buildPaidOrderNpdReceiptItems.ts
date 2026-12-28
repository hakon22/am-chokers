import {
  alignOrderPaymentBreakdownToPayable,
  resolveOrderPaymentBreakdown,
} from '@/utilities/order/resolveOrderPaymentBreakdown';
import { buildNpdReceiptItemsFromBreakdown } from '@/utilities/order/buildNpdReceiptItems';
import type { OrderInterface } from '@/types/order/Order';
import type { NpdNalogCreateIncomeInterface } from '@server/types/integration/npd-nalog/npd-nalog-create-income.interface';

type OrderForPaidNpdReceipt = Omit<OrderInterface, 'error' | 'loadingStatus'>;

/**
 * Собирает строки НПД-чека по сумме оплаченной транзакции
 * @param order - оплаченный заказ с позициями, доставкой и промокодом или снимком
 * @param paidKopecks - сумма транзакции в копейках
 * @returns поштучные строки чека, подогнанные к сумме транзакции
 */
export const buildPaidOrderNpdReceiptItems = (
  order: OrderForPaidNpdReceipt,
  paidKopecks: number,
): NpdNalogCreateIncomeInterface[] => {
  const paymentBreakdown = alignOrderPaymentBreakdownToPayable(
    resolveOrderPaymentBreakdown(order),
    paidKopecks,
  );

  return buildNpdReceiptItemsFromBreakdown(paymentBreakdown);
};
