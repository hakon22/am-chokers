import { describe, expect, it, vi } from 'vitest';

import {
  issueOrReuseNpdIncome,
  reissuePaidOrderNpdReceipt,
  shouldCreateNpdIncome,
} from '@/utilities/order/reissuePaidOrderNpdReceipt';
import { makeOrder, makePosition, makePromotional } from '@tests/order/getOrderPrice.fixtures';

/**
 * Собирает оплаченный заказ с нулевым итогом
 * @returns заказ 1000 ₽ + доставка 300 ₽ и промокод 1500 ₽
 */
const makeZeroOrder = () => ({
  ...makeOrder({
    positions: [makePosition({ id: 1, itemId: 10, price: 1000, name: 'Чокер' })],
    deliveryPrice: 300,
    promotional: makePromotional({ discount: 1500 }),
  }),
  id: 62,
});

describe('reissuePaidOrderNpdReceipt', () => {
  it.each([true, false])('не вызывает ФНС и уведомление при оплате 0 ₽, sendReceiptNotification=%s', async (sendReceiptNotification) => {
    const addIncome = vi.fn();
    const logReceiptMismatch = vi.fn();
    const result = await reissuePaidOrderNpdReceipt(
      makeZeroOrder(),
      0,
      sendReceiptNotification,
      { addIncome, logReceiptMismatch },
    );

    expect(result.skipped).toBe(true);
    expect(result.message).toContain('пропущен');
    expect(result.message).toContain('0 ₽');
    expect(result.message).toContain('№62');
    expect(addIncome).not.toHaveBeenCalled();
    expect(logReceiptMismatch).not.toHaveBeenCalled();
  });

  it('выпускает чек по положительной сумме и передаёт режим уведомления', async () => {
    const addIncome = vi.fn();
    const order = {
      ...makeOrder({
        positions: [makePosition({ id: 1, itemId: 10, price: 1000, name: 'Чокер' })],
        deliveryPrice: 300.01,
        promotional: makePromotional({ discountPercent: 50 }),
      }),
      id: 63,
    };
    const withoutNotification = await reissuePaidOrderNpdReceipt(order, 65001, false, {
      addIncome,
      logReceiptMismatch: vi.fn(),
    });
    const withNotification = await reissuePaidOrderNpdReceipt(order, 65001, true, {
      addIncome,
      logReceiptMismatch: vi.fn(),
    });

    expect(withoutNotification.skipped).toBe(false);
    expect(withNotification.skipped).toBe(false);
    expect(addIncome).toHaveBeenCalledTimes(2);
    expect(addIncome.mock.calls[0][1]).toEqual({ sendReceiptNotification: false });
    expect(addIncome.mock.calls[1][1]).toEqual({ sendReceiptNotification: true });
    expect(addIncome.mock.calls[0][0].items.find(({ name }) => name === 'Доставка')?.amount).toBe(150.01);
  });

  it('создаёт чек только когда receiptId ещё не сохранён', () => {
    expect(shouldCreateNpdIncome(undefined)).toBe(true);
    expect(shouldCreateNpdIncome(null)).toBe(true);
    expect(shouldCreateNpdIncome('')).toBe(true);
    expect(shouldCreateNpdIncome('receipt-63')).toBe(false);
  });

  it('выпускает новый чек и переиспользует сохранённый receiptId', async () => {
    const createIncome = vi.fn(async () => 'receipt-new');
    const persistReceiptId = vi.fn(async () => undefined);
    const notifyCustomer = vi.fn(async () => undefined);
    const items = [{ name: 'Чокер', amount: 650.01, quantity: 1 }];

    await issueOrReuseNpdIncome(undefined, items, false, {
      createIncome,
      persistReceiptId,
      notifyCustomer,
    });

    expect(createIncome).toHaveBeenCalledTimes(1);
    expect(persistReceiptId).toHaveBeenCalledWith('receipt-new');
    expect(notifyCustomer).not.toHaveBeenCalled();

    createIncome.mockClear();
    persistReceiptId.mockClear();

    await issueOrReuseNpdIncome('receipt-63', items, true, {
      createIncome,
      persistReceiptId,
      notifyCustomer,
    });

    expect(createIncome).not.toHaveBeenCalled();
    expect(persistReceiptId).not.toHaveBeenCalled();
    expect(notifyCustomer).toHaveBeenCalledTimes(1);
  });
});
