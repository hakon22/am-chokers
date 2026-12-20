import { describe, expect, it } from 'vitest';

import { projectCheckoutPublicPromotional } from '@/utilities/promotional/projectCheckoutPublicPromotional';
import { makePromotional } from '@tests/order/getOrderPrice.fixtures';

describe('projectCheckoutPublicPromotional', () => {
  it('не отдаёт users и оставляет поля для расчёта', () => {
    const promotional = makePromotional({
      discountPercent: 10,
      items: [{ id: 10 }],
    });

    (promotional as { users: { id: number; name: string; phone: string; }[]; }).users = [
      { id: 1, name: 'Секрет', phone: '+79000000000' },
    ];

    const projected = projectCheckoutPublicPromotional(promotional);

    expect(projected).toMatchObject({
      id: promotional.id,
      name: promotional.name,
      discountPercent: 10,
      items: [{ id: 10 }],
    });
    expect(projected).not.toHaveProperty('users');
    expect(Object.keys(projected ?? {})).not.toContain('users');
  });
});