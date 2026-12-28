import { describe, expect, it } from 'vitest';

import { buildNpdReceiptItems } from '@/utilities/order/buildNpdReceiptItems';
import { buildOrderPromotionalSnapshot } from '@/utilities/order/buildOrderPromotionalSnapshot';
import { getOrderPrice } from '@/utilities/order/getOrderPrice';
import { moneyToKopecks } from '@/utilities/order/resolveCheckoutSettlement';
import { makeOrder, makePosition, makePromotional } from '@tests/order/getOrderPrice.fixtures';

/**
 * Считает сумму строк НПД-чека в копейках
 * @param items - строки чека
 * @returns сумма в копейках
 */
const getReceiptTotalKopecks = (items: { amount: number | string; quantity: number; }[]): number => (
  items.reduce(
    (accumulator, item) => accumulator + (Math.round(Number(item.amount) * 100) * item.quantity),
    0,
  )
);

describe('buildNpdReceiptItems', () => {
  it('собирает поштучные строки товаров и сохраняет сумму заказа', () => {
    const order = makeOrder({
      positions: [
        makePosition({ id: 1, itemId: 10, price: 500, count: 2, name: 'Чокер' }),
      ],
    });
    const items = buildNpdReceiptItems(order);

    expect(items).toHaveLength(2);
    expect(items.every(({ name, quantity }) => name === 'Чокер' && quantity === 1)).toBe(true);
    expect(getReceiptTotalKopecks(items)).toBe(moneyToKopecks(getOrderPrice(order)));
  });

  it('добавляет строку доставки и включает её сумму в чек', () => {
    const order = makeOrder({
      positions: [
        makePosition({ id: 1, itemId: 10, price: 1000, count: 1, name: 'Чокер' }),
      ],
      deliveryPrice: 300,
    });
    const items = buildNpdReceiptItems(order);
    const deliveryItem = items.find(({ name }) => name === 'Доставка');

    expect(deliveryItem).toEqual({
      name: 'Доставка',
      quantity: 1,
      amount: 300,
    });
    expect(getReceiptTotalKopecks(items)).toBe(moneyToKopecks(getOrderPrice(order)));
  });

  it('включает сумму доставки в строки чека при скидке по снимку промокода', () => {
    const positions = [
      makePosition({ id: 1, itemId: 10, price: 1000, count: 1, name: 'Чокер' }),
    ];
    const promotional = makePromotional({ discountPercent: 10 });
    const deliveryPrice = 300;
    const orderForSnapshot = makeOrder({
      positions,
      deliveryPrice,
      promotional,
    });
    const promotionalSnapshot = buildOrderPromotionalSnapshot(
      promotional,
      positions,
      deliveryPrice,
      {
        goodsKopecks: moneyToKopecks(getOrderPrice({ ...orderForSnapshot, deliveryPrice: 0 })),
        deliveryKopecks: moneyToKopecks(deliveryPrice),
        payableKopecks: moneyToKopecks(getOrderPrice(orderForSnapshot)),
      },
    );
    const order = makeOrder({
      positions,
      deliveryPrice,
      promotional,
      promotionalSnapshot,
    });
    const items = buildNpdReceiptItems(order);

    expect(items.some(({ name }) => name === 'Доставка')).toBe(true);
    expect(items.some(({ name }) => name === 'Чокер')).toBe(true);
    expect(getReceiptTotalKopecks(items)).toBe(moneyToKopecks(1170));
    expect(getOrderPrice(order)).toBe(1170);
  });

  it('не включает в НПД нулевые и отрицательные строки и сохраняет итог', () => {
    const order = makeOrder({
      positions: [
        makePosition({ id: 1, itemId: 10, price: 5015, name: 'Колье' }),
        makePosition({ id: 2, itemId: 11, price: 4985, name: 'Браслет' }),
        makePosition({ id: 3, itemId: 12, price: 20, name: 'Подвеска' }),
        makePosition({ id: 4, itemId: 20, price: 1000, name: 'Чокер' }),
      ],
      promotional: makePromotional({ discount: 10019, items: [{ id: 10 }, { id: 11 }, { id: 12 }] }),
    });
    const items = buildNpdReceiptItems(order);

    expect(items.every(({ amount }) => Number(amount) > 0)).toBe(true);
    expect(getReceiptTotalKopecks(items)).toBe(moneyToKopecks(getOrderPrice(order)));
  });

  it('не выпускает положительные строки НПД при нулевой сумме заказа', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 1000, name: 'Чокер' })],
      deliveryPrice: 300,
      promotional: makePromotional({ discount: 1500 }),
    });
    const items = buildNpdReceiptItems(order);

    expect(getOrderPrice(order)).toBe(0);
    expect(items).toEqual([]);
    expect(getReceiptTotalKopecks(items)).toBe(0);
  });
});
