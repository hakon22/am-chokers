import { describe, expect, it } from 'vitest';

import { newKitValidation } from '@/validations/validations';

const baseKitPayload = {
  name: 'Комплект',
  oneSetCoversGroup: false,
  oneDiscountedUnitPerSet: true,
  active: true,
  includeTargets: [{ itemId: 1, groupId: null }],
  discountTargets: [{ itemId: 2, groupId: null }],
};

describe('kit discountPercent validation', () => {
  it('принимает целые проценты 1 и 99', async () => {
    await expect(newKitValidation.serverValidator({
      ...baseKitPayload,
      discountPercent: 1,
    })).resolves.toBeDefined();

    await expect(newKitValidation.serverValidator({
      ...baseKitPayload,
      discountPercent: 99,
    })).resolves.toBeDefined();
  });

  it('отклоняет дробный процент', async () => {
    await expect(newKitValidation.serverValidator({
      ...baseKitPayload,
      discountPercent: 12.5,
    })).rejects.toThrow();
  });
});