import { describe, expect, it } from 'vitest';

import { buildAcquiringReceiptItems } from '@/utilities/order/buildAcquiringReceiptItems';
import { getOrderPrice } from '@/utilities/order/getOrderPrice';

import {
  getAcquiringReceiptTotal,
  makeOrder,
  makePickupOrder,
  makePosition,
  makePromotional,
  makeOrderWithFreeDeliveryByThreshold,
} from '@tests/order/getOrderPrice.fixtures';

const sumReceiptItems = (items: ReturnType<typeof buildAcquiringReceiptItems>['items']) => +items
  .reduce((acc, item) => acc + (+item.amount.value * +item.quantity), 0)
  .toFixed(2);

describe('buildAcquiringReceiptItems', () => {
  it('J1: fixed item discount 4000+300', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 4000 })],
      deliveryPrice: 300,
      promotional: makePromotional({ discount: 1000, items: [{ id: 10 }] }),
    });

    const { items, amount } = buildAcquiringReceiptItems(order);

    expect(amount).toBe(3300);
    expect(sumReceiptItems(items)).toBe(3300);
    expect(getAcquiringReceiptTotal(order)).toBe(3300);
  });

  it('J2: buy two get one 3×1000+300', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 1000, count: 3 })],
      deliveryPrice: 300,
      promotional: makePromotional({ buyTwoGetOne: true }),
    });

    const { items, amount } = buildAcquiringReceiptItems(order);

    expect(amount).toBe(2301);
    expect(sumReceiptItems(items)).toBe(2301);
    expect(items.some((item) => item.amount.value === '1' && item.quantity === '1')).toBe(true);
    expect(items.some((item) => item.amount.value === '1000' && item.quantity === '2')).toBe(true);
  });

  it('J3: order-wide percent promo matches getOrderPrice', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 4000 })],
      deliveryPrice: 300,
      promotional: makePromotional({ discountPercent: 25 }),
    });

    const { items, amount } = buildAcquiringReceiptItems(order);

    expect(amount).toBe(getOrderPrice(order));
    expect(sumReceiptItems(items)).toBe(getOrderPrice(order));
  });

  it('J4: corrects cent difference on first line item', () => {
    const order = makeOrder({
      positions: [
        makePosition({ id: 1, itemId: 10, price: 1000, count: 1 }),
        makePosition({ id: 2, itemId: 20, price: 1000, count: 1 }),
        makePosition({ id: 3, itemId: 30, price: 1000, count: 1 }),
      ],
      deliveryPrice: 0,
      promotional: makePromotional({ discount: 1000, items: [{ id: 10 }, { id: 20 }, { id: 30 }] }),
    });

    const { items, amount } = buildAcquiringReceiptItems(order);

    expect(amount).toBe(2000);
    expect(sumReceiptItems(items)).toBe(amount);
  });

  it('J5: pickup order has no delivery line', () => {
    const order = makePickupOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 4000 })],
    });

    const { items } = buildAcquiringReceiptItems(order);

    expect(items.some((item) => item.description === 'Доставка')).toBe(false);
    expect(getAcquiringReceiptTotal(order)).toBe(4000);
  });

  it('J6: threshold free delivery includes only goods lines', () => {
    const order = makeOrderWithFreeDeliveryByThreshold(
      [makePosition({ id: 1, itemId: 10, price: 12000 })],
    );

    const { items } = buildAcquiringReceiptItems(order);

    expect(items).toHaveLength(1);
    expect(items[0].description).toBe('Товар');
    expect(items[0].amount.value).toBe('12000');
  });

  it('includes delivery translation for paid delivery', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 4000, name: 'Колье' })],
      deliveryPrice: 300,
    });

    const { items } = buildAcquiringReceiptItems(order);
    const deliveryItem = items.find((item) => item.description === 'Доставка');

    expect(deliveryItem).toBeDefined();
    expect(deliveryItem?.amount.currency).toBe('RUB');
    expect(deliveryItem?.quantity).toBe('1');
  });

  it('J7: fractional delivery 234.56 in receipt', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 4000 })],
      deliveryPrice: 234.56,
    });

    const { items, amount } = buildAcquiringReceiptItems(order);

    expect(amount).toBe(4234.56);
    expect(sumReceiptItems(items)).toBe(4234.56);
    expect(items.find((item) => item.description === 'Доставка')?.amount.value).toBe('234.56');
  });

  it('J8: fractional delivery 267.13 with percent order-wide promo', () => {
    const order = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 4000 })],
      deliveryPrice: 267.13,
      promotional: makePromotional({ discountPercent: 25 }),
    });

    const { items, amount } = buildAcquiringReceiptItems(order);

    expect(amount).toBe(3200.35);
    expect(sumReceiptItems(items)).toBe(3200.35);
    expect(getOrderPrice(order)).toBe(amount);
  });

  it('не передаёт в ЮKassa нулевые и отрицательные строки', () => {
    const overflowingDiscountOrder = makeOrder({
      positions: [
        makePosition({ id: 1, itemId: 10, price: 5015 }),
        makePosition({ id: 2, itemId: 11, price: 4985 }),
        makePosition({ id: 3, itemId: 12, price: 20 }),
        makePosition({ id: 4, itemId: 20, price: 1000 }),
      ],
      promotional: makePromotional({ discount: 10019, items: [{ id: 10 }, { id: 11 }, { id: 12 }] }),
    });
    const zeroPriceOrder = makeOrder({
      positions: [
        makePosition({ id: 1, itemId: 10, price: 1000 }),
        makePosition({ id: 2, itemId: 20, price: 1500 }),
      ],
      promotional: makePromotional({ discount: 1000, items: [{ id: 10 }] }),
    });

    [overflowingDiscountOrder, zeroPriceOrder].forEach((order) => {
      const { items, amount } = buildAcquiringReceiptItems(order);

      expect(items.every((item) => Number(item.amount.value) > 0)).toBe(true);
      expect(sumReceiptItems(items)).toBe(amount);
      expect(amount).toBe(getOrderPrice(order));
    });
  });

  it('не оставляет положительную доставку при нулевой сумме платежа', () => {
    const fullOrderDiscount = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 1000 })],
      deliveryPrice: 300,
      promotional: makePromotional({ discount: 1500 }),
    });
    const fullItemDiscount = makePickupOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 1000 })],
      promotional: makePromotional({ discount: 1000, items: [{ id: 10 }] }),
    });
    const partialDiscount = makeOrder({
      positions: [makePosition({ id: 1, itemId: 10, price: 1000 })],
      deliveryPrice: 300,
      promotional: makePromotional({ discount: 200 }),
    });

    [fullOrderDiscount, fullItemDiscount].forEach((order) => {
      const { items, amount } = buildAcquiringReceiptItems(order);

      expect(amount).toBe(0);
      expect(items).toEqual([]);
      expect(sumReceiptItems(items)).toBe(0);
    });

    const partialReceipt = buildAcquiringReceiptItems(partialDiscount);
    expect(partialReceipt.amount).toBe(getOrderPrice(partialDiscount));
    expect(partialReceipt.amount).toBeGreaterThan(0);
    expect(sumReceiptItems(partialReceipt.items)).toBe(partialReceipt.amount);
    expect(partialReceipt.items.every((item) => Number(item.amount.value) > 0)).toBe(true);
  });
});
