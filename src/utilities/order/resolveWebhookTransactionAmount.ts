import _ from 'lodash';

import { moneyToKopecks } from '@/utilities/order/resolveCheckoutSettlement';

/** Сверка суммы вебхука ЮKassa и суммы транзакции */
export interface WebhookTransactionAmountComparisonInterface {
  webhookKopecks: number | null;
  transactionKopecks: number;
  hasMismatch: boolean;
}

/**
 * Сравнивает сумму из вебхука ЮKassa с суммой транзакции в копейках
 * @param webhookAmountValue - `payment.amount.value` из уведомления, в рублях
 * @param transactionAmount - сумма транзакции в рублях, записанная при создании платежа
 * @returns суммы в копейках и признак расхождения
 */
export const compareWebhookAndTransactionAmount = (
  webhookAmountValue: string | undefined,
  transactionAmount: number,
): WebhookTransactionAmountComparisonInterface => {
  const transactionKopecks = moneyToKopecks(transactionAmount);
  const webhookKopecks = _.isEmpty(webhookAmountValue)
    ? null
    : moneyToKopecks(Number(webhookAmountValue));
  const hasMismatch = _.isNil(webhookKopecks) || webhookKopecks !== transactionKopecks;

  return {
    webhookKopecks,
    transactionKopecks,
    hasMismatch,
  };
};

/**
 * Собирает текст журнала о расхождении суммы вебхука и транзакции
 * @param orderId - номер заказа
 * @param paymentId - идентификатор платежа ЮKassa
 * @param comparison - результат сверки сумм в копейках
 * @returns сообщение для `LoggerService`
 */
export const formatWebhookTransactionAmountMismatchMessage = (
  orderId: number,
  paymentId: string,
  comparison: WebhookTransactionAmountComparisonInterface,
): string => {
  const webhookAmountLabel = _.isNil(comparison.webhookKopecks)
    ? 'нет'
    : String(comparison.webhookKopecks / 100);

  return `Расхождение суммы вебхука и транзакции заказа №${orderId}, платёж ${paymentId}: вебхук ${webhookAmountLabel}, транзакция ${comparison.transactionKopecks / 100}`;
};
