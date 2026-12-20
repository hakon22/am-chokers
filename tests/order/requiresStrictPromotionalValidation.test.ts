import { describe, expect, it } from 'vitest';

import { OrderDiscountSourceEnum } from '@server/types/order/enums/order.discount.source.enum';
import { hasCheckoutPromotionalRequest, requiresStrictPromotionalValidation } from '@/utilities/order/requiresStrictPromotionalValidation';

describe('hasCheckoutPromotionalRequest', () => {
  it('принимает только объект с id', () => {
    expect(hasCheckoutPromotionalRequest({ id: 1 })).toBe(true);
    expect(hasCheckoutPromotionalRequest(undefined)).toBe(false);
    expect(hasCheckoutPromotionalRequest(null)).toBe(false);
    expect(hasCheckoutPromotionalRequest({})).toBe(false);
    expect(hasCheckoutPromotionalRequest({ name: 'CODE' })).toBe(false);
  });
});

describe('requiresStrictPromotionalValidation', () => {
  it('требует проверку для явного промокода', () => {
    expect(requiresStrictPromotionalValidation(OrderDiscountSourceEnum.PROMOTIONAL, true)).toBe(true);
  });

  it('не требует проверку для резерва при оформлении комплектом', () => {
    expect(requiresStrictPromotionalValidation(OrderDiscountSourceEnum.KIT, true)).toBe(false);
  });

  it('требует проверку при промокоде без источника комплекта', () => {
    expect(requiresStrictPromotionalValidation(null, true)).toBe(true);
    expect(requiresStrictPromotionalValidation(undefined, true)).toBe(true);
  });

  it('не требует проверку без промокода', () => {
    expect(requiresStrictPromotionalValidation(OrderDiscountSourceEnum.KIT, false)).toBe(false);
    expect(requiresStrictPromotionalValidation(null, false)).toBe(false);
  });
});