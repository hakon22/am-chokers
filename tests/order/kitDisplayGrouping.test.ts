import { describe, expect, it } from 'vitest';

import { buildCartKitGroups, buildOrderKitSections, countKitQuoteLineRegularPriceUnits } from '@/utilities/order/kitDisplayGrouping';
import type { CartItemInterface } from '@/types/cart/Cart';
import type { OrderPositionInterface } from '@/types/order/OrderPosition';
import type { KitAllocationPart, KitQuote, KitRule } from '@/utilities/order/kitDiscount';

/**
 * Минимальная доля строки kitQuote для тестов группировки
 * @param itemId - id товара
 * @param kitId - id комплекта или null
 * @param kitName - название комплекта или null
 * @returns доля распределения скидки
 */
const kitAllocationPart = (itemId: number, kitId: number | null, kitName: string | null): KitAllocationPart => ({
  itemId,
  count: 1,
  price: 1000,
  catalogDiscountPrice: 0,
  discountPrice: kitId ? 100 : 0,
  kitId,
  kitName,
  kitDiscountPercent: kitId ? 10 : null,
  kitDiscountAmount: kitId ? 100 : 0,
});

const cartRow = (id: string, itemId: number, groupId: number | null = null): CartItemInterface => ({
  id,
  count: 1,
  item: { id: itemId, price: 1000, discountPrice: 0, group: groupId ? { id: groupId } : undefined } as CartItemInterface['item'],
} as CartItemInterface);

const orderPosition = (id: number, itemId: number, kitName: string | null): OrderPositionInterface => ({
  id,
  count: 1,
  price: 1000,
  discountPrice: 0,
  kitName,
  kitDiscountPercent: kitName ? 10 : null,
  item: { id: itemId } as OrderPositionInterface['item'],
} as OrderPositionInterface);

describe('buildCartKitGroups', () => {
  it('groups selected cart rows by active kit discounts', () => {
    const cart = [cartRow('row-1', 10), cartRow('row-2', 20), cartRow('row-3', 30)];
    const cartList = [cart[0], cart[1]];
    const kitQuote: KitQuote = {
      lines: [
        { itemId: 10, count: 1, price: 1000, fullAmount: 1000, payAmount: 900, parts: [kitAllocationPart(10, 5, 'Set A')] },
        { itemId: 20, count: 1, price: 1000, fullAmount: 1000, payAmount: 900, parts: [kitAllocationPart(20, 5, 'Set A')] },
        { itemId: 30, count: 1, price: 1000, fullAmount: 1000, payAmount: 1000, parts: [kitAllocationPart(30, null, null)] },
      ],
      discounts: [{ kitId: 5, kitName: 'Set A', discountPercent: 10, amount: 200 }],
    };

    const kits: KitRule[] = [{
      id: 5,
      name: 'Set A',
      discountPercent: 10,
      oneSetCoversGroup: false,
      oneDiscountedUnitPerSet: false,
      includeTargets: [{ id: 1, itemId: 20, groupId: null, itemGroupId: null }],
      discountTargets: [{ id: 2, itemId: 10, groupId: null, itemGroupId: null }],
    }];

    const { groups, rest } = buildCartKitGroups(cart, cartList, kitQuote, kits);

    expect(groups).toHaveLength(1);
    expect(groups[0]?.items.map(({ id }) => id)).toEqual(['row-1', 'row-2']);
    expect(rest.map(({ id }) => id)).toEqual(['row-3']);
  });

  it('adds include-only items to the kit block without a discount part', () => {
    const cart = [cartRow('row-discount', 10), cartRow('row-include', 20)];
    const cartList = cart;
    const kitQuote: KitQuote = {
      lines: [
        { itemId: 10, count: 1, price: 1000, fullAmount: 1000, payAmount: 900, parts: [kitAllocationPart(10, 5, 'Set A')] },
        { itemId: 20, count: 1, price: 3200, fullAmount: 3200, payAmount: 3200, parts: [kitAllocationPart(20, null, null)] },
      ],
      discounts: [{ kitId: 5, kitName: 'Set A', discountPercent: 99, amount: 990 }],
    };
    const kits: KitRule[] = [{
      id: 5,
      name: 'Set A',
      discountPercent: 99,
      oneSetCoversGroup: false,
      oneDiscountedUnitPerSet: false,
      includeTargets: [{ id: 1, itemId: 20, groupId: null, itemGroupId: null }],
      discountTargets: [{ id: 2, itemId: null, groupId: 100, itemGroupId: null }],
    }];

    const { groups, rest } = buildCartKitGroups(cart, cartList, kitQuote, kits);

    expect(groups).toHaveLength(1);
    expect(groups[0]?.items.map(({ id }) => id)).toEqual(['row-discount', 'row-include']);
    expect(rest).toHaveLength(0);
  });
});

describe('buildOrderKitSections', () => {
  it('places kit positions in a dedicated section before standalone items', () => {
    const positions = [
      orderPosition(1, 10, 'Set A'),
      orderPosition(2, 20, 'Set A'),
      orderPosition(3, 30, null),
    ];

    const sections = buildOrderKitSections(positions);

    expect(sections).toHaveLength(2);
    expect(sections[0]?.kind).toBe('kit');
    if (sections[0]?.kind === 'kit') {
      expect(sections[0].kitName).toBe('Set A');
      expect(sections[0].positionGroups).toHaveLength(2);
    }
    expect(sections[1]?.kind).toBe('standalone');
  });

  it('counts units in kit quote line without kit discount', () => {
    expect(countKitQuoteLineRegularPriceUnits([
      { ...kitAllocationPart(10, 1, 'Pack'), count: 1 },
      { ...kitAllocationPart(10, null, null), count: 1, kitDiscountAmount: 0 },
    ])).toBe(1);
  });
});