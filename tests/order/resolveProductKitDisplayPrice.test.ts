import { describe, expect, it } from 'vitest';

import {
  calculateKitDiscount,
  type KitCartLine,
  type KitRule,
} from '@/utilities/order/kitDiscount';
import { ProductKitDisplayForecastKindEnum } from '@/utilities/enums/product.kit.display.forecast.kind.enum';
import { resolveProductKitDisplayPrice, resolvePromotedKitUnitPrice } from '@/utilities/order/resolveProductKitDisplayPrice';
import type { ItemInterface } from '@/types/item/Item';

const makeItem = (id: number, groupId: number, price: number, discountPrice: number): ItemInterface => ({
  id,
  price,
  discountPrice,
  group: { id: groupId, code: 'g', translations: [] },
} as unknown as ItemInterface);

const cartLine = (
  itemId: number,
  groupId: number,
  price: number,
  discountPrice: number,
  count = 1,
): KitCartLine => ({
  itemId,
  groupId,
  price,
  discountPrice,
  count,
});

describe('resolveProductKitDisplayPrice', () => {
  const jewelryGroup = 1;
  const packagingGroup = 2;

  it('matches cart settlement for an item that is already in the cart', () => {
    const itemOnCard = makeItem(10, jewelryGroup, 2100, 252);
    const emeraldItem = makeItem(11, jewelryGroup, 2100, 0);

    const cartLines = [
      cartLine(emeraldItem.id, jewelryGroup, 2100, 0),
      cartLine(itemOnCard.id, jewelryGroup, 2100, 252),
      cartLine(20, packagingGroup, 1500, 0),
      cartLine(21, jewelryGroup, 1400, 0),
    ];

    const kit12Rule: KitRule = {
      id: 1,
      name: 'Комплект #2',
      discountPercent: 12,
      oneSetCoversGroup: false,
      oneDiscountedUnitPerSet: false,
      includeTargets: [{ id: 1, itemId: 21, groupId: null, itemGroupId: null }],
      discountTargets: [{ id: 2, itemId: emeraldItem.id, groupId: null, itemGroupId: null }],
    };

    const kit10Rule: KitRule = {
      id: 2,
      name: 'Подарочная упаковка',
      discountPercent: 10,
      oneSetCoversGroup: true,
      oneDiscountedUnitPerSet: false,
      includeTargets: [{ id: 3, itemId: 20, groupId: null, itemGroupId: null }],
      discountTargets: [{ id: 4, itemId: null, groupId: jewelryGroup, itemGroupId: null }],
    };

    const kitQuote = calculateKitDiscount(cartLines, [kit12Rule, kit10Rule]);
    const quoteLine = kitQuote.lines.find((line) => line.itemId === itemOnCard.id);
    const discountedPart = quoteLine?.parts.find((part) => part.kitDiscountAmount > 0 && part.kitId === kit10Rule.id);

    const displayPrice = resolveProductKitDisplayPrice(itemOnCard, [kit12Rule, kit10Rule], cartLines);

    expect(displayPrice?.showcaseUnitPrice).toBe(1848);
    expect(displayPrice?.parts[0]?.kitDiscountPercent).toBe(10);
    expect(displayPrice?.parts[0]?.unitPayPrice).toBe(discountedPart ? discountedPart.price - discountedPart.discountPrice : 0);
  });

  it('shows kit preview when only include items are in the cart', () => {
    const item = makeItem(10, jewelryGroup, 2100, 0);
    const kitRule: KitRule = {
      id: 2,
      name: 'Подарочная упаковка',
      discountPercent: 10,
      oneSetCoversGroup: true,
      oneDiscountedUnitPerSet: false,
      includeTargets: [{ id: 3, itemId: 20, groupId: null, itemGroupId: null }],
      discountTargets: [{ id: 4, itemId: null, groupId: jewelryGroup, itemGroupId: null }],
    };

    const cartLines = [cartLine(20, packagingGroup, 1500, 0)];
    const forecastLines = [
      ...cartLines,
      cartLine(item.id, jewelryGroup, item.price, item.discountPrice),
    ];
    const kitQuote = calculateKitDiscount(forecastLines, [kitRule]);
    const quoteLine = kitQuote.lines.find((line) => line.itemId === item.id);
    const forecastPart = quoteLine?.parts.find((part) => part.kitDiscountAmount > 0);
    const displayPrice = resolveProductKitDisplayPrice(item, [kitRule], cartLines);

    expect(displayPrice?.parts[0]?.kitDiscountPercent).toBe(10);
    expect(displayPrice?.parts[0]?.isForecast).toBe(true);
    expect(displayPrice?.parts[0]?.unitPayPrice).toBe(forecastPart ? forecastPart.price - forecastPart.discountPrice : 0);
  });

  it('shows next-unit forecast when one discounted unit is already in the cart', () => {
    const item = makeItem(10, jewelryGroup, 3000, 0);
    const kitRule: KitRule = {
      id: 1,
      name: 'Комплект',
      discountPercent: 10,
      oneSetCoversGroup: true,
      oneDiscountedUnitPerSet: false,
      includeTargets: [{ id: 1, itemId: 20, groupId: null, itemGroupId: null }],
      discountTargets: [{ id: 2, itemId: null, groupId: jewelryGroup, itemGroupId: null }],
    };

    const cartLines = [
      cartLine(20, packagingGroup, 1500, 0),
      cartLine(item.id, jewelryGroup, 3000, 0, 1),
    ];
    const displayPrice = resolveProductKitDisplayPrice(item, [kitRule], cartLines);
    const forecastParts = displayPrice?.parts.filter((part) => part.isForecast) ?? [];

    expect(forecastParts).toHaveLength(1);
    expect(forecastParts[0]?.forecastKind).toBe(ProductKitDisplayForecastKindEnum.NEXT_UNIT);
    expect(forecastParts[0]?.count).toBe(1);
  });

  it('forecasts kit price from an empty cart for a self-contained kit item', () => {
    const item = makeItem(10, jewelryGroup, 2400, 0);
    const kitRule: KitRule = {
      id: 1,
      name: 'Соло комплект',
      discountPercent: 10,
      oneSetCoversGroup: true,
      oneDiscountedUnitPerSet: false,
      includeTargets: [{ id: 1, itemId: item.id, groupId: null, itemGroupId: null }],
      discountTargets: [{ id: 2, itemId: item.id, groupId: null, itemGroupId: null }],
    };

    const displayPrice = resolveProductKitDisplayPrice(item, [kitRule], []);

    expect(displayPrice?.parts[0]?.unitPayPrice).toBe(2160);
    expect(displayPrice?.parts[0]?.isForecast).toBe(true);
  });

  it('promotes a single kit price when every visible part has the same discount', () => {
    expect(resolvePromotedKitUnitPrice([
      {
        count: 1,
        unitPayPrice: 2340,
        kitName: 'Упаковка',
        kitDiscountPercent: 10,
        isForecast: false,
        hasKitDiscount: true,
      },
    ], 2600)).toEqual({
      unitPayPrice: 2340,
      kitDiscountPercent: 10,
    });
  });

  it('keeps the showcase price when kit parts are mixed with undiscounted units', () => {
    expect(resolvePromotedKitUnitPrice([
      {
        count: 1,
        unitPayPrice: 2340,
        kitName: 'Упаковка',
        kitDiscountPercent: 10,
        isForecast: false,
        hasKitDiscount: true,
      },
      {
        count: 1,
        unitPayPrice: 2600,
        kitName: null,
        kitDiscountPercent: null,
        isForecast: false,
        hasKitDiscount: false,
      },
    ], 2600)).toBeNull();
  });

  it('returns null when the cart is empty', () => {
    const item = makeItem(10, jewelryGroup, 2100, 0);
    const kitRule: KitRule = {
      id: 2,
      name: 'Подарочная упаковка',
      discountPercent: 10,
      oneSetCoversGroup: true,
      oneDiscountedUnitPerSet: false,
      includeTargets: [{ id: 3, itemId: 20, groupId: null, itemGroupId: null }],
      discountTargets: [{ id: 4, itemId: null, groupId: jewelryGroup, itemGroupId: null }],
    };

    expect(resolveProductKitDisplayPrice(item, [kitRule], [])).toBeNull();
  });
});