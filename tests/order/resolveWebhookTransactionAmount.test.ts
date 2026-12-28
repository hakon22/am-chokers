import { describe, expect, it } from 'vitest';

import {
  compareWebhookAndTransactionAmount,
  formatWebhookTransactionAmountMismatchMessage,
} from '@/utilities/order/resolveWebhookTransactionAmount';

describe('resolveWebhookTransactionAmount', () => {
  it('не считает расхождением одинаковые суммы вебхука и транзакции', () => {
    const comparison = compareWebhookAndTransactionAmount('650.01', 650.01);

    expect(comparison.hasMismatch).toBe(false);
    expect(comparison.webhookKopecks).toBe(65001);
    expect(comparison.transactionKopecks).toBe(65001);
  });

  it('фиксирует обе суммы, если вебхук отличается от транзакции', () => {
    const comparison = compareWebhookAndTransactionAmount('650.00', 650.01);
    const message = formatWebhookTransactionAmountMismatchMessage(62, 'payment-62', comparison);

    expect(comparison.hasMismatch).toBe(true);
    expect(comparison.webhookKopecks).toBe(65000);
    expect(comparison.transactionKopecks).toBe(65001);
    expect(message).toContain('вебхук 650');
    expect(message).toContain('транзакция 650.01');
    expect(message).toContain('payment-62');
    expect(message).toContain('№62');
  });
});
