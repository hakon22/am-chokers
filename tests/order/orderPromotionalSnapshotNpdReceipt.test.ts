import { describe, expect, it } from 'vitest';

import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import { buildOrderPromotionalSnapshot } from '@/utilities/order/buildOrderPromotionalSnapshot';
import { buildAcquiringReceiptItems } from '@/utilities/order/buildAcquiringReceiptItems';
import { getOrderPrice, getOrderUnitAmounts } from '@/utilities/order/getOrderPrice';
import { moneyToKopecks } from '@/utilities/order/resolveCheckoutSettlement';
import { makeOrder, makePosition, makePromotional } from '@tests/order/getOrderPrice.fixtures';
import type { OrderPositionInterface } from '@/types/order/OrderPosition';

describe('orderPromotionalSnapshot NPD receipt', () => {
  it('включает сумму доставки в строки чека при платной доставке и скидке', () => {
    const positions = [
      makePosition({ id: 1, itemId: 10, price: 1000, count: 1 }),
    ];
    const promotional = makePromotional({ discountPercent: 10 });
    const deliveryPrice = 300;
    const orderForSnapshot = makeOrder({
      positions,
      deliveryPrice,
      promotional,
    });
    const expectedTotals = {
      goodsKopecks: moneyToKopecks(getOrderPrice({ ...orderForSnapshot, deliveryPrice: 0 })),
      deliveryKopecks: moneyToKopecks(deliveryPrice),
      payableKopecks: moneyToKopecks(getOrderPrice(orderForSnapshot)),
    };
    const promotionalSnapshot = buildOrderPromotionalSnapshot(
      promotional,
      positions,
      deliveryPrice,
      expectedTotals,
    );
    const deliveryPosition = {
      id: 0,
      count: 1,
      price: deliveryPrice,
      discountPrice: 0,
      discount: 0,
      grade: { id: 0, grade: 0 },
      item: {
        translations: [
          { lang: UserLangEnum.RU, name: 'Доставка' },
          { lang: UserLangEnum.EN, name: 'Delivery' },
        ],
      },
    } as OrderPositionInterface;

    const orderWithReceiptPositions = makeOrder({
      positions: [...positions, deliveryPosition],
      deliveryPrice: 0,
      promotional,
      promotionalSnapshot,
    });

    const unitAmounts = getOrderUnitAmounts(orderWithReceiptPositions);
    const receiptTotalKopecks = unitAmounts.reduce(
      (accumulator, unitAmount) => accumulator + moneyToKopecks(unitAmount.amount),
      0,
    );

    expect(getOrderPrice(orderWithReceiptPositions)).toBe(1170);
    expect(receiptTotalKopecks).toBe(moneyToKopecks(1170));
    expect(buildAcquiringReceiptItems({
      ...orderWithReceiptPositions,
      deliveryPrice,
    }).amount).toBe(1170);
  });
});