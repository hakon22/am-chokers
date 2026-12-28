import type { IItemWithoutData } from '@a2seven/yoo-checkout';

import {
  kopecksToRubles,
  resolveOrderPaymentBreakdown,
} from '@/utilities/order/resolveOrderPaymentBreakdown';
import type { OrderInterface } from '@/types/order/Order';
import type { OrderPaymentBreakdownInterface } from '@/utilities/order/resolveOrderPaymentBreakdown';

export type AcquiringReceiptItemsResult = {
  items: IItemWithoutData[];
  amount: number;
};

/**
 * Форматирует сумму ЮKassa: целые рубли без дробной части, иначе два знака
 * @param kopecks - сумма в копейках
 * @returns строка суммы для API ЮKassa
 */
const formatYookassaAmount = (kopecks: number): string => {
  const rubles = kopecksToRubles(kopecks);

  if (Number.isInteger(rubles)) {
    return String(rubles);
  }

  return rubles.toFixed(2);
};

/**
 * Собирает строку чека ЮKassa
 * @param description - название позиции
 * @param unitAmountKopecks - цена единицы в копейках
 * @param quantity - количество единиц с этой ценой
 * @returns строка receipt.items
 */
const buildAcquiringReceiptItem = (
  description: string,
  unitAmountKopecks: number,
  quantity: number,
): IItemWithoutData => ({
  description,
  amount: {
    value: formatYookassaAmount(unitAmountKopecks),
    currency: 'RUB',
  },
  quantity: String(quantity),
  vat_code: 1,
  payment_subject: 'commodity',
  payment_mode: 'full_payment',
});

/**
 * Группирует единицы позиции с одинаковой ценой в строки ЮKassa
 * @param description - название позиции
 * @param unitAmountsKopecks - цены единиц в копейках
 * @returns строки чека, где quantity × amount совпадает с суммой единиц
 */
const groupUnitAmountsToAcquiringItems = (
  description: string,
  unitAmountsKopecks: number[],
): IItemWithoutData[] => {
  const groupedItems: IItemWithoutData[] = [];

  unitAmountsKopecks.forEach((unitAmountKopecks) => {
    const lastItem = groupedItems[groupedItems.length - 1];
    const lastUnitAmountKopecks = lastItem
      ? Math.round(Number(lastItem.amount.value) * 100)
      : undefined;

    if (lastItem && lastUnitAmountKopecks === unitAmountKopecks) {
      lastItem.quantity = String(Number(lastItem.quantity) + 1);
      return;
    }

    groupedItems.push(buildAcquiringReceiptItem(description, unitAmountKopecks, 1));
  });

  return groupedItems;
};

/**
 * Считает сумму строк чека ЮKassa в копейках
 * @param items - строки receipt.items
 * @returns сумма quantity × amount по всем строкам
 */
export const getAcquiringReceiptItemsTotalKopecks = (items: IItemWithoutData[]): number => (
  items.reduce((acc, item) => (
    acc + (Math.round(Number(item.amount.value) * 100) * Number(item.quantity))
  ), 0)
);

/**
 * Преобразует единый расчёт в строки и сумму платежа ЮKassa
 * @param paymentBreakdown - расчёт сумм заказа в копейках
 * @returns строки чека и итог платежа в рублях
 */
export const buildAcquiringReceiptItemsFromBreakdown = (
  paymentBreakdown: OrderPaymentBreakdownInterface,
): AcquiringReceiptItemsResult => {
  const items = paymentBreakdown.positions.flatMap((position) => (
    groupUnitAmountsToAcquiringItems(
      position.nameRu,
      position.unitAmountsKopecks.filter((unitAmountKopecks) => unitAmountKopecks > 0),
    )
  ));

  if (paymentBreakdown.delivery) {
    items.push(buildAcquiringReceiptItem(
      paymentBreakdown.delivery.nameRu,
      paymentBreakdown.delivery.payableKopecks,
      1,
    ));
  }

  return {
    items,
    amount: kopecksToRubles(paymentBreakdown.payableKopecks),
  };
};

/**
 * Формирует позиции чека ЮKassa для заказа.
 * @param order - заказ с позициями, доставкой и промокодом
 * @returns строки чека и итоговая сумма из единого расчёта
 */
export const buildAcquiringReceiptItems = (
  order: Omit<OrderInterface, 'error' | 'loadingStatus'>,
): AcquiringReceiptItemsResult => {
  const paymentBreakdown = resolveOrderPaymentBreakdown(order);
  return buildAcquiringReceiptItemsFromBreakdown(paymentBreakdown);
};

/**
 * Суммирует строки чека в рублях.
 * @param order - заказ
 * @returns сумма всех строк чека
 */
export const getAcquiringReceiptTotal = (order: Omit<OrderInterface, 'error' | 'loadingStatus'>): number => {
  const { items } = buildAcquiringReceiptItems(order);
  return kopecksToRubles(getAcquiringReceiptItemsTotalKopecks(items));
};
