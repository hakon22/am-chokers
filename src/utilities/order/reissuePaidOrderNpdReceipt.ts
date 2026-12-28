import _ from 'lodash';

import { buildPaidOrderNpdReceiptItems } from '@/utilities/order/buildPaidOrderNpdReceiptItems';
import { getNpdReceiptItemsTotalKopecks } from '@/utilities/order/buildNpdReceiptItems';
import type { OrderInterface } from '@/types/order/Order';
import type { NpdNalogCreateIncomeInterface } from '@server/types/integration/npd-nalog/npd-nalog-create-income.interface';

type OrderForNpdReissue = Omit<OrderInterface, 'error' | 'loadingStatus'> & { id: number; };

/** Результат ручного довыпуска НПД-чека */
export interface ReissuePaidOrderNpdReceiptResultInterface {
  skipped: boolean;
  message: string;
}

/** Зависимости ручного довыпуска, которые обращаются к ФНС и уведомлению */
export interface ReissuePaidOrderNpdReceiptDependenciesInterface<OrderType extends OrderForNpdReissue> {
  addIncome: (
    payload: { order: OrderType; items: NpdNalogCreateIncomeInterface[]; },
    options: { sendReceiptNotification: boolean; },
  ) => Promise<void>;
  logReceiptMismatch: (message: string, items: NpdNalogCreateIncomeInterface[]) => void;
}

/**
 * Формирует сообщение оператору о пропуске чека для нулевой оплаты
 * @param orderId - номер заказа
 * @returns текст для журнала
 */
export const formatZeroNpdReissueSkippedMessage = (orderId: number): string => (
  `Выпуск НПД-чека для заказа №${orderId} пропущен: оплата 0 ₽`
);

/**
 * Выпускает чек по сумме транзакции или останавливается до вызова ФНС, если оплата нулевая
 * @param order - оплаченный заказ
 * @param paidKopecks - сумма оплаченной транзакции в копейках
 * @param sendReceiptNotification - true, если после чека нужно уведомить покупателя
 * @param dependencies - выпуск чека и запись расхождения сумм
 * @returns признак пропуска и сообщение для оператора
 */
export const reissuePaidOrderNpdReceipt = async <OrderType extends OrderForNpdReissue>(
  order: OrderType,
  paidKopecks: number,
  sendReceiptNotification: boolean,
  dependencies: ReissuePaidOrderNpdReceiptDependenciesInterface<OrderType>,
): Promise<ReissuePaidOrderNpdReceiptResultInterface> => {
  if (!paidKopecks) {
    return {
      skipped: true,
      message: formatZeroNpdReissueSkippedMessage(order.id),
    };
  }

  const items = buildPaidOrderNpdReceiptItems(order, paidKopecks);
  const receiptKopecks = getNpdReceiptItemsTotalKopecks(items);

  if (receiptKopecks !== paidKopecks) {
    dependencies.logReceiptMismatch(
      `Расхождение суммы НПД-чека и оплаты заказа №${order.id}: чек ${receiptKopecks / 100}, оплата ${paidKopecks / 100}`,
      items,
    );
  }

  await dependencies.addIncome({ order, items }, { sendReceiptNotification });

  return {
    skipped: false,
    message: sendReceiptNotification
      ? `Чек для заказа №${order.id} обработан, уведомление поставлено в очередь`
      : `Чек для заказа №${order.id} обработан без уведомления покупателя`,
  };
};

/** Зависимости выпуска или переиспользования НПД-чека */
export interface IssueOrReuseNpdIncomeDependenciesInterface {
  createIncome: (items: NpdNalogCreateIncomeInterface[]) => Promise<string | undefined>;
  persistReceiptId: (receiptId: string) => Promise<void>;
  notifyCustomer: () => Promise<void>;
}

/**
 * Проверяет, нужно ли создавать новый чек в ФНС
 * @param receiptId - уже сохранённый идентификатор чека
 * @returns true, если чека ещё нет
 */
export const shouldCreateNpdIncome = (receiptId?: string | null): boolean => _.isEmpty(receiptId);

/**
 * Создаёт чек в ФНС только при отсутствии receiptId и при необходимости уведомляет покупателя
 * @param receiptId - уже сохранённый идентификатор чека
 * @param items - позиции чека
 * @param sendReceiptNotification - true, если после чека нужно уведомить покупателя
 * @param dependencies - создание чека, сохранение идентификатора и уведомление
 * @returns `Promise`, завершающийся после выпуска или переиспользования чека
 */
export const issueOrReuseNpdIncome = async (
  receiptId: string | null | undefined,
  items: NpdNalogCreateIncomeInterface[],
  sendReceiptNotification: boolean,
  dependencies: IssueOrReuseNpdIncomeDependenciesInterface,
): Promise<void> => {
  if (shouldCreateNpdIncome(receiptId)) {
    const createdReceiptId = await dependencies.createIncome(items);

    if (createdReceiptId) {
      await dependencies.persistReceiptId(createdReceiptId);
    }
  }

  if (!sendReceiptNotification) {
    return;
  }

  await dependencies.notifyCustomer();
};
