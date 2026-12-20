import { describe, expect, it } from 'vitest';

import { getSnapshotDeliveryReceiptKopecks } from '@/utilities/order/applyOrderPromotionalSnapshot';
import type { OrderPromotionalSnapshotInterface } from '@shared/order/order-promotional-snapshot.interface';

describe('getSnapshotDeliveryReceiptKopecks', () => {
  it('возвращает разницу между итогом и суммой товарных строк', () => {
    const snapshot = {
      payableKopecks: 117_000,
      positionAmounts: [{ orderPositionId: 1, lineAmountKopecks: 90_000, unitAmountsKopecks: [90_000] }],
    } as OrderPromotionalSnapshotInterface;

    expect(getSnapshotDeliveryReceiptKopecks(snapshot)).toBe(27_000);
  });
});