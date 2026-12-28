import {
  kopecksToRubles,
  resolveOrderPaymentBreakdown,
} from '@/utilities/order/resolveOrderPaymentBreakdown';
import type { OrderInterface } from '@/types/order/Order';
import type { NpdNalogCreateIncomeInterface } from '@server/types/integration/npd-nalog/npd-nalog-create-income.interface';
import type { OrderPaymentBreakdownInterface } from '@/utilities/order/resolveOrderPaymentBreakdown';

type OrderForNpdReceipt = Omit<OrderInterface, 'error' | 'loadingStatus'>;

/**
 * Считает сумму строк НПД-чека в копейках
 * @param items - строки чека
 * @returns сумма в копейках
 */
export const getNpdReceiptItemsTotalKopecks = (
  items: NpdNalogCreateIncomeInterface[],
): number => items.reduce(
  (accumulator, item) => accumulator + (Math.round(Number(item.amount) * 100) * item.quantity),
  0,
);

/**
 * Преобразует единый расчёт в поштучные строки НПД
 * @param paymentBreakdown - расчёт сумм заказа в копейках
 * @returns строки чека для `lknpd.nalog.ru`
 */
export const buildNpdReceiptItemsFromBreakdown = (
  paymentBreakdown: OrderPaymentBreakdownInterface,
): NpdNalogCreateIncomeInterface[] => {
  const items = paymentBreakdown.positions.flatMap((position) => (
    position.unitAmountsKopecks
      .filter((unitAmountKopecks) => unitAmountKopecks > 0)
      .map((unitAmountKopecks) => ({
        name: position.nameRu,
        quantity: 1,
        amount: kopecksToRubles(unitAmountKopecks),
      }))
  ));

  if (paymentBreakdown.delivery) {
    items.push({
      name: paymentBreakdown.delivery.nameRu,
      quantity: 1,
      amount: kopecksToRubles(paymentBreakdown.delivery.payableKopecks),
    });
  }

  return items;
};

/**
 * Формирует позиции НПД-чека по заказу: товары поштучно и доставка отдельной строкой
 * @param order - заказ с позициями, доставкой и промокодом
 * @returns строки чека для `lknpd.nalog.ru`
 */
export const buildNpdReceiptItems = (order: OrderForNpdReceipt): NpdNalogCreateIncomeInterface[] => {
  const paymentBreakdown = resolveOrderPaymentBreakdown(order);
  return buildNpdReceiptItemsFromBreakdown(paymentBreakdown);
};
