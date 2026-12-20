import { describe, expect, it } from 'vitest';

import { mapKitCalculationTarget } from '@/utilities/order/mapKitCalculationTarget';

describe('mapKitCalculationTarget', () => {
  it('сохраняет id удалённого товара и текущую группу живого товара', () => {
    expect(mapKitCalculationTarget({
      id: 11,
      itemId: 2,
      referencedItemId: 2,
      groupId: null,
      referencedGroupId: null,
      itemGroupId: 1,
    })).toEqual({
      id: 11,
      itemId: 2,
      groupId: null,
      itemGroupId: 1,
    });

    expect(mapKitCalculationTarget({
      id: 12,
      itemId: null,
      referencedItemId: 4,
      groupId: null,
      referencedGroupId: null,
      itemGroupId: null,
    })).toEqual({
      id: 12,
      itemId: 4,
      groupId: null,
      itemGroupId: null,
    });
  });
});
