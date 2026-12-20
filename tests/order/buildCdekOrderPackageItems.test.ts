import { describe, expect, it } from 'vitest';

import { buildCdekOrderPackageItems } from '@/utilities/order/buildCdekOrderPackageItems';

import { makeOrder, makePosition } from '@tests/order/getOrderPrice.fixtures';

describe('buildCdekOrderPackageItems', () => {
  it('ставит cost по позиции заказа, а не по id товара, и сохраняет вес каждой строки', () => {
    const positions = [
      makePosition({ id: 101, itemId: 7, price: 2400, discountPrice: 240, count: 2 }),
      makePosition({ id: 102, itemId: 7, price: 2400, discountPrice: 0, count: 1 }),
      makePosition({ id: 201, itemId: 9, price: 1500, discountPrice: 0, count: 3 }),
    ];
    const order = makeOrder({ positions, deliveryPrice: 0 });
    const result = buildCdekOrderPackageItems(order);

    expect(result.items).toEqual([
      expect.objectContaining({ positionIndex: 0, amount: 2, cost: 2160, itemId: 7, weight: 50, weightGross: 50 }),
      expect.objectContaining({ positionIndex: 1, amount: 1, cost: 2400, itemId: 7, weight: 50, weightGross: 50 }),
      expect.objectContaining({ positionIndex: 2, amount: 3, cost: 1500, itemId: 9, weight: 50, weightGross: 50 }),
    ]);
    expect(result.items.reduce((sum, row) => sum + (row.cost * row.amount), 0)).toBe(6720 + 4500);
    expect(result.originalLineCount).toBe(2);
    expect(result.packageWeightGrams).toBe(100);
    expect(JSON.stringify(result.items)).toContain('"cost":2160');
  });
});