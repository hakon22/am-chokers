import { describe, expect, it } from 'vitest';

import { buildAcquiringReceiptItems } from '@/utilities/order/buildAcquiringReceiptItems';
import { getOrderPrice } from '@/utilities/order/getOrderPrice';
import {
  calculateKitDiscount,
  chooseCheckoutDiscountSource,
  getKitDiscountAmount,
  resolveStoredDiscountSource,
  type KitCartLine,
  type KitRule,
  type KitTargetReference,
} from '@/utilities/order/kitDiscount';
import {
  countOriginalCartLines,
  getYandexUnitPriceKopecks,
  mergeReturnedItemCounts,
  resolveVariantDeliveryPrice,
} from '@/utilities/order/kitCheckout';
import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import { OrderDiscountSourceEnum } from '@server/types/order/enums/order.discount.source.enum';
import { PRICE_FOR_FREE_DELIVERY_RUB } from '@shared/delivery-config';

import { makeOrder, makePosition, makePromotional } from '@tests/order/getOrderPrice.fixtures';

const target = (id: number, itemId: number | null, groupId: number | null, itemGroupId: number | null = null): KitTargetReference => ({
  id,
  itemId,
  groupId,
  itemGroupId,
});

const line = (itemId: number, groupId: number | null, price: number, count: number, discountPrice = 0): KitCartLine => ({
  itemId,
  groupId,
  price,
  discountPrice,
  count,
});

const kit = (rule: Partial<KitRule> & Pick<KitRule, 'id' | 'name' | 'includeTargets' | 'discountTargets'>): KitRule => ({
  discountPercent: 10,
  oneSetCoversGroup: false,
  oneDiscountedUnitPerSet: false,
  ...rule,
});

const payOf = (quote: ReturnType<typeof calculateKitDiscount>, itemId: number) => quote.lines.find((quoteLine) => quoteLine.itemId === itemId)?.payAmount;

describe('calculateKitDiscount', () => {
  const jewelry = 1;
  const packaging = 2;
  const rings = 3;
  const chokers = 4;
  const pendants = 5;
  const earringsId = 1;
  const braceletId = 2;
  const ballId = 3;
  const ringId = 4;
  const chokerId = 5;
  const pendantId = 6;

  const ballKit = (oneSetCoversGroup: boolean, percent = 10): KitRule => kit({
    id: 1,
    name: 'Ёлочный шар',
    discountPercent: percent,
    oneSetCoversGroup,
    includeTargets: [target(11, ballId, null, packaging)],
    discountTargets: [target(12, null, jewelry)],
  });

  it('даёт процент на украшения и не удваивает его вторым шаром', () => {
    const withBall = calculateKitDiscount([
      line(earringsId, jewelry, 2600, 1),
      line(ballId, packaging, 1500, 1),
    ], [ballKit(true)]);

    expect(payOf(withBall, earringsId)).toBe(2340);
    expect(payOf(withBall, ballId)).toBe(1500);
    expect(withBall.discounts).toEqual([{ kitId: 1, kitName: 'Ёлочный шар', discountPercent: 10, amount: 260 }]);

    const twoJewelry = calculateKitDiscount([
      line(earringsId, jewelry, 2600, 1),
      line(braceletId, jewelry, 2400, 1),
      line(ballId, packaging, 1500, 1),
    ], [ballKit(true)]);

    expect(payOf(twoJewelry, braceletId)).toBe(2160);
    expect(twoJewelry.discounts[0].amount).toBe(500);

    const twoBalls = calculateKitDiscount([
      line(earringsId, jewelry, 2600, 2),
      line(ballId, packaging, 1500, 2),
    ], [ballKit(true)]);

    expect(twoBalls.discounts[0].amount).toBe(520);
    expect(payOf(twoBalls, ballId)).toBe(3000);
  });

  it('без галочки покрывает самые дешёвые штуки и при равной цене меньший id', () => {
    const limited = calculateKitDiscount([
      line(earringsId, jewelry, 2600, 2),
      line(ballId, packaging, 1500, 1),
    ], [ballKit(false)]);

    expect(payOf(limited, earringsId)).toBe(2340 + 2600);

    const samePrice = calculateKitDiscount([
      line(20, jewelry, 2400, 1),
      line(10, jewelry, 2400, 1),
      line(ballId, packaging, 1500, 1),
    ], [ballKit(false)]);
    const discounted = samePrice.lines.find((quoteLine) => quoteLine.itemId === 10)?.parts.find((part) => part.kitId === 1);

    expect(discounted?.count).toBe(1);
    expect(samePrice.lines.find((quoteLine) => quoteLine.itemId === 20)?.parts.every((part) => part.kitId === null)).toBe(true);
  });

  it('при одной штуке за набор даёт скидку одному украшению, а за два шара — двум', () => {
    const packagingKit = kit({
      id: 1,
      name: 'Упаковка',
      discountPercent: 10,
      oneSetCoversGroup: false,
      oneDiscountedUnitPerSet: true,
      includeTargets: [target(11, ballId, null, packaging)],
      discountTargets: [target(12, null, jewelry)],
    });

    const oneBallTwoJewelry = calculateKitDiscount([
      line(earringsId, jewelry, 2600, 1),
      line(braceletId, jewelry, 2400, 1),
      line(ballId, packaging, 1500, 1),
    ], [packagingKit]);

    expect(payOf(oneBallTwoJewelry, braceletId)).toBe(2160);
    expect(payOf(oneBallTwoJewelry, earringsId)).toBe(2600);
    expect(oneBallTwoJewelry.discounts[0]?.amount).toBe(240);

    const twoBallsTwoJewelry = calculateKitDiscount([
      line(earringsId, jewelry, 2600, 1),
      line(braceletId, jewelry, 2400, 1),
      line(ballId, packaging, 1500, 2),
    ], [packagingKit]);

    expect(payOf(twoBallsTwoJewelry, braceletId)).toBe(2160);
    expect(payOf(twoBallsTwoJewelry, earringsId)).toBe(2340);
    expect(twoBallsTwoJewelry.discounts[0]?.amount).toBe(500);
  });

  it('собирает набор из трёх и при включённой галочке покрывает все подходящие штуки', () => {
    const trio = kit({
      id: 2,
      name: 'Набор',
      discountPercent: 15,
      oneSetCoversGroup: false,
      includeTargets: [target(21, ringId, null, rings), target(22, chokerId, null, chokers), target(23, pendantId, null, pendants)],
      discountTargets: [target(24, ringId, null, rings), target(25, chokerId, null, chokers), target(26, pendantId, null, pendants)],
    });
    const partial = calculateKitDiscount([
      line(ringId, rings, 3200, 1),
      line(chokerId, chokers, 2800, 1),
    ], [trio]);

    expect(partial.discounts).toHaveLength(0);

    const extraRing = calculateKitDiscount([
      line(ringId, rings, 3200, 2),
      line(chokerId, chokers, 2800, 1),
      line(pendantId, pendants, 2100, 1),
    ], [trio]);

    expect(payOf(extraRing, ringId)).toBe(2720 + 3200);
    expect(payOf(extraRing, chokerId)).toBe(2380);
    expect(payOf(extraRing, pendantId)).toBe(1785);

    const covered = calculateKitDiscount([
      line(ringId, rings, 3200, 2),
      line(chokerId, chokers, 2800, 1),
      line(pendantId, pendants, 2100, 1),
    ], [{ ...trio, oneSetCoversGroup: true }]);

    expect(payOf(covered, ringId)).toBe(2720 + 2720);
  });

  it('отдаёт штуку комплекту с большей скидкой, а шар остаётся условием нескольких', () => {
    const expensive = kit({
      id: 1,
      name: 'А',
      discountPercent: 20,
      includeTargets: [target(1, ballId, null, packaging)],
      discountTargets: [target(2, null, jewelry)],
    });
    const cheap = kit({
      id: 2,
      name: 'Б',
      discountPercent: 10,
      includeTargets: [target(3, ballId, null, packaging)],
      discountTargets: [target(4, null, jewelry)],
    });
    const quote = calculateKitDiscount([
      line(braceletId, jewelry, 2400, 1),
      line(ballId, packaging, 1500, 1),
    ], [cheap, expensive]);
    const braceletPart = quote.lines.find((quoteLine) => quoteLine.itemId === braceletId)?.parts[0];

    expect(braceletPart?.kitId).toBe(1);
    expect(payOf(quote, ballId)).toBe(1500);

    const tied = calculateKitDiscount([
      line(braceletId, jewelry, 2400, 1),
      line(ballId, packaging, 1500, 1),
    ], [
      { ...cheap, id: 8, discountPercent: 10 },
      { ...expensive, id: 3, discountPercent: 10 },
    ]);

    expect(tied.lines.find((quoteLine) => quoteLine.itemId === braceletId)?.parts[0].kitId).toBe(3);
  });

  it('после потери самой дешёвой штуки переносит скидку на свободную, а если состав распался — отдаёт её другому комплекту', () => {
    const kitA = kit({
      id: 1,
      name: 'А',
      discountPercent: 20,
      includeTargets: [target(1, ballId, null, packaging)],
      discountTargets: [target(2, null, jewelry)],
    });
    const kitB = kit({
      id: 2,
      name: 'Б',
      discountPercent: 10,
      includeTargets: [target(3, ballId, null, packaging)],
      discountTargets: [target(4, null, jewelry)],
    });
    const moved = calculateKitDiscount([
      line(braceletId, jewelry, 2400, 1),
      line(earringsId, jewelry, 2600, 1),
      line(ballId, packaging, 1500, 1),
    ], [kitA, kitB]);

    expect(moved.lines.find((quoteLine) => quoteLine.itemId === braceletId)?.parts[0].kitId).toBe(1);
    expect(moved.lines.find((quoteLine) => quoteLine.itemId === earringsId)?.parts[0].kitId).toBe(2);

    const kitThatBreaks = kit({
      id: 2,
      name: 'Б',
      discountPercent: 10,
      includeTargets: [target(3, braceletId, null, jewelry)],
      discountTargets: [target(4, earringsId, null, jewelry)],
    });
    const kitC = kit({
      id: 3,
      name: 'В',
      discountPercent: 15,
      includeTargets: [target(5, ballId, null, packaging)],
      discountTargets: [target(6, earringsId, null, jewelry)],
    });
    const dissolved = calculateKitDiscount([
      line(braceletId, jewelry, 2400, 1),
      line(earringsId, jewelry, 2600, 1),
      line(ballId, packaging, 1500, 1),
    ], [
      kit({
        id: 1,
        name: 'А',
        discountPercent: 30,
        includeTargets: [target(1, ballId, null, packaging)],
        discountTargets: [target(2, braceletId, null, jewelry)],
      }),
      kitThatBreaks,
      kitC,
    ]);

    expect(dissolved.lines.find((quoteLine) => quoteLine.itemId === braceletId)?.parts[0].kitId).toBe(1);
    expect(dissolved.lines.find((quoteLine) => quoteLine.itemId === earringsId)?.parts[0].kitId).toBe(3);
    expect(dissolved.discounts.find((discount) => discount.kitId === 2)).toBeUndefined();
  });

  it('без шара в списке не даёт скидку, а нулевая обязательная ссылка выключает комплект', () => {
    const checked = calculateKitDiscount([
      line(earringsId, jewelry, 2600, 1),
    ], [ballKit(true)]);

    expect(checked.discounts).toHaveLength(0);

    const missingPendant = calculateKitDiscount([
      line(ringId, rings, 3200, 1),
      line(chokerId, chokers, 2800, 1),
    ], [kit({
      id: 4,
      name: 'Набор',
      includeTargets: [target(1, ringId, null, rings), target(2, chokerId, null, chokers), target(3, pendantId, null, pendants)],
      discountTargets: [target(4, ringId, null, rings)],
    })]);

    expect(missingPendant.discounts).toHaveLength(0);
  });

  it('исключает только участника цикла и сохраняет независимые комплекты', () => {
    const itemOne = 101;
    const itemTwo = 102;
    const itemThree = 103;
    const kitAlpha = kit({
      id: 1,
      name: 'А',
      discountPercent: 20,
      includeTargets: [target(1, itemTwo, null, jewelry)],
      discountTargets: [target(2, itemOne, null, jewelry)],
    });
    const kitBeta = kit({
      id: 2,
      name: 'Б',
      discountPercent: 10,
      includeTargets: [target(3, itemOne, null, jewelry)],
      discountTargets: [target(4, itemTwo, null, jewelry)],
    });
    const kitGamma = kit({
      id: 3,
      name: 'В',
      discountPercent: 5,
      includeTargets: [target(5, itemThree, null, jewelry)],
      discountTargets: [target(6, itemThree, null, jewelry)],
    });

    const quote = calculateKitDiscount([
      line(itemOne, jewelry, 1000, 1),
      line(itemTwo, jewelry, 1000, 1),
      line(itemThree, jewelry, 1000, 1),
    ], [kitAlpha, kitBeta, kitGamma]);

    expect(quote.discounts.map((discount) => discount.kitId).sort()).toEqual([1, 3]);
    expect(quote.discounts.reduce((sum, discount) => sum + discount.amount, 0)).toBe(250);
    expect(quote.discounts.find((discount) => discount.kitId === 2)).toBeUndefined();
  });

  it('выводит из цикла комплект с меньшей собственной скидкой и при равенстве с большим id', () => {
    const first = kit({
      id: 1,
      name: 'А',
      discountPercent: 10,
      includeTargets: [target(1, earringsId, null, jewelry)],
      discountTargets: [target(2, braceletId, null, jewelry)],
    });
    const second = kit({
      id: 2,
      name: 'Б',
      discountPercent: 10,
      includeTargets: [target(3, braceletId, null, jewelry)],
      discountTargets: [target(4, earringsId, null, jewelry)],
    });
    const quote = calculateKitDiscount([
      line(earringsId, jewelry, 2600, 1),
      line(braceletId, jewelry, 2400, 1),
    ], [first, second]);

    expect(quote.discounts.map((discount) => discount.kitId)).toEqual([2]);

    const equalPercent = calculateKitDiscount([
      line(earringsId, jewelry, 2000, 1),
      line(braceletId, jewelry, 2000, 1),
    ], [first, second]);

    expect(equalPercent.discounts.map((discount) => discount.kitId)).toEqual([1]);
  });

  it('расширяет скидку только явно выбранной группой и не дублирует товар внутри группы', () => {
    const explicitGroup = calculateKitDiscount([
      line(99, jewelry, 1000, 1),
      line(ballId, packaging, 1500, 1),
    ], [ballKit(false)]);

    expect(explicitGroup.lines.find((quoteLine) => quoteLine.itemId === 99)?.parts[0].kitId).toBe(1);

    const manualItems = calculateKitDiscount([
      line(earringsId, jewelry, 2600, 1),
      line(99, jewelry, 1000, 1),
      line(ballId, packaging, 1500, 1),
    ], [kit({
      id: 1,
      name: 'Список',
      includeTargets: [target(1, ballId, null, packaging)],
      discountTargets: [target(2, earringsId, null, jewelry)],
    })]);

    expect(manualItems.lines.find((quoteLine) => quoteLine.itemId === 99)?.parts[0].kitId).toBeNull();

    const separateBracelet = calculateKitDiscount([
      line(earringsId, jewelry, 2600, 1),
      line(braceletId, packaging, 2400, 1),
      line(ballId, packaging, 1500, 1),
    ], [kit({
      id: 1,
      name: 'Ёлочный шар',
      includeTargets: [target(1, ballId, null, packaging)],
      discountTargets: [target(2, null, jewelry), target(3, braceletId, null, packaging)],
    })]);

    expect(separateBracelet.lines.find((quoteLine) => quoteLine.itemId === earringsId)?.parts[0].kitDiscountAmount).toBe(260);
    expect(separateBracelet.lines.find((quoteLine) => quoteLine.itemId === braceletId)?.parts[0].kitDiscountAmount).toBe(240);

    const movedBracelet = calculateKitDiscount([
      line(braceletId, jewelry, 2400, 2),
      line(ballId, packaging, 1500, 1),
    ], [kit({
      id: 1,
      name: 'Ёлочный шар',
      includeTargets: [target(1, ballId, null, packaging)],
      discountTargets: [target(2, null, jewelry), target(3, braceletId, null, jewelry)],
    })]);
    const braceletParts = movedBracelet.lines.find((quoteLine) => quoteLine.itemId === braceletId)?.parts ?? [];

    expect(braceletParts.find((part) => part.kitId === 1)?.count).toBe(1);
    expect(braceletParts.find((part) => part.kitId === null)?.count).toBe(1);

    const braceletRequired = calculateKitDiscount([
      line(earringsId, jewelry, 2600, 1),
      line(ballId, packaging, 1500, 1),
    ], [kit({
      id: 1,
      name: 'Ёлочный шар',
      oneSetCoversGroup: true,
      includeTargets: [target(1, braceletId, null, jewelry)],
      discountTargets: [target(2, null, jewelry)],
    })]);

    expect(braceletRequired.discounts).toHaveLength(0);

    const groupAndBraceletWithoutBracelet = calculateKitDiscount([
      line(earringsId, jewelry, 2600, 1),
    ], [kit({
      id: 1,
      name: 'Ёлочный шар',
      oneSetCoversGroup: true,
      includeTargets: [target(1, null, jewelry), target(2, braceletId, null, jewelry)],
      discountTargets: [target(3, null, jewelry)],
    })]);

    expect(groupAndBraceletWithoutBracelet.discounts).toEqual([{
      kitId: 1,
      kitName: 'Ёлочный шар',
      discountPercent: 10,
      amount: 260,
    }]);

    const movedBraceletStillRequired = calculateKitDiscount([
      line(earringsId, jewelry, 2600, 1),
    ], [kit({
      id: 1,
      name: 'Ёлочный шар',
      oneSetCoversGroup: true,
      includeTargets: [target(1, null, jewelry), target(2, braceletId, null, packaging)],
      discountTargets: [target(3, null, jewelry)],
    })]);

    expect(movedBraceletStillRequired.discounts).toHaveLength(0);

    const deletedRequiredItem = calculateKitDiscount([
      line(chokerId, chokers, 2800, 1),
      line(pendantId, pendants, 2200, 1),
    ], [kit({
      id: 4,
      name: 'Набор',
      includeTargets: [
        target(1, ringId, null, rings),
        target(2, chokerId, null, chokers),
        target(3, pendantId, null, pendants),
      ],
      discountTargets: [
        target(4, ringId, null, rings),
        target(5, chokerId, null, chokers),
        target(6, pendantId, null, pendants),
      ],
    })]);

    expect(deletedRequiredItem.discounts).toHaveLength(0);
  });

  it('прибавляет округлённые рубли к каталожной скидке и не поднимает итог выше цены', () => {
    const quote = calculateKitDiscount([
      line(earringsId, jewelry, 1000, 1, 100),
      line(ballId, packaging, 1500, 1),
    ], [ballKit(true)]);
    const part = quote.lines.find((quoteLine) => quoteLine.itemId === earringsId)?.parts[0];

    expect(getKitDiscountAmount(900, 10)).toBe(90);
    expect(part?.discountPrice).toBe(190);
    expect(part?.kitDiscountAmount).toBe(90);
    expect(getKitDiscountAmount(0, 50)).toBe(0);
  });
});

describe('kit checkout', () => {
  it('сравнивает суммы через getOrderPrice и сохраняет скидку промокода на доставку', () => {
    const positions = [makePosition({ id: 1, itemId: 10, price: 5000, count: 1 })];
    const kitPositions = [makePosition({ id: 1, itemId: 10, price: 5000, discountPrice: 500, count: 1 })];
    const promotional = makePromotional({ discountPercent: 10, freeDelivery: false });
    const kitGoods = getOrderPrice(makeOrder({ positions: kitPositions, deliveryPrice: 0 }));
    const promotionalGoods = getOrderPrice(makeOrder({ positions, deliveryPrice: 0, promotional }));
    const kitDelivery = resolveVariantDeliveryPrice(kitGoods, DeliveryTypeEnum.CDEK, 300, false, PRICE_FOR_FREE_DELIVERY_RUB);
    const promotionalDelivery = resolveVariantDeliveryPrice(promotionalGoods, DeliveryTypeEnum.CDEK, 300, false, PRICE_FOR_FREE_DELIVERY_RUB);
    const kitPayable = getOrderPrice(makeOrder({ positions: kitPositions, deliveryPrice: kitDelivery }));
    const promotionalPayable = getOrderPrice(makeOrder({ positions, deliveryPrice: promotionalDelivery, promotional }));

    expect(kitDelivery).toBe(300);
    expect(promotionalDelivery).toBe(300);
    expect(promotionalPayable).toBeLessThan(getOrderPrice(makeOrder({ positions, deliveryPrice: 300, promotional: undefined })));
    expect(chooseCheckoutDiscountSource(kitPayable, promotionalPayable, null)).toBe(
      promotionalPayable < kitPayable ? OrderDiscountSourceEnum.PROMOTIONAL : OrderDiscountSourceEnum.KIT,
    );
    expect(chooseCheckoutDiscountSource(4800, 4800, null)).toBe(OrderDiscountSourceEnum.KIT);
    expect(chooseCheckoutDiscountSource(4800, 4700, OrderDiscountSourceEnum.KIT)).toBe(OrderDiscountSourceEnum.KIT);
    expect(chooseCheckoutDiscountSource(null, 4700, null)).toBe(OrderDiscountSourceEnum.PROMOTIONAL);
    expect(chooseCheckoutDiscountSource(4800, null, null)).toBe(OrderDiscountSourceEnum.KIT);
    expect(chooseCheckoutDiscountSource(null, null, null)).toBeNull();
    expect(resolveVariantDeliveryPrice(10000, DeliveryTypeEnum.CDEK, 300, false, PRICE_FOR_FREE_DELIVERY_RUB)).toBe(0);
    expect(resolveVariantDeliveryPrice(1000, DeliveryTypeEnum.PICKUP, 300, false, PRICE_FOR_FREE_DELIVERY_RUB)).toBe(0);
    expect(resolveVariantDeliveryPrice(1000, DeliveryTypeEnum.CDEK, 300, true, PRICE_FOR_FREE_DELIVERY_RUB)).toBe(0);
  });

  it('пишет в заказ фактический источник и не применяет комплекты без KIT', () => {
    expect(resolveStoredDiscountSource(undefined, false, true)).toBe(OrderDiscountSourceEnum.PROMOTIONAL);
    expect(resolveStoredDiscountSource(OrderDiscountSourceEnum.KIT, true, false)).toBe(OrderDiscountSourceEnum.KIT);
    expect(resolveStoredDiscountSource(OrderDiscountSourceEnum.KIT, false, true)).toBe(OrderDiscountSourceEnum.PROMOTIONAL);
    expect(resolveStoredDiscountSource(OrderDiscountSourceEnum.PROMOTIONAL, true, true)).toBe(OrderDiscountSourceEnum.PROMOTIONAL);
    expect(resolveStoredDiscountSource(undefined, false, false)).toBeNull();
  });

  it('делит позицию на доли и сверяет чек с оплачиваемой суммой', () => {
    const quote = calculateKitDiscount([
      line(10, 1, 2400, 3),
    ], [
      kit({
        id: 1,
        name: 'А',
        discountPercent: 10,
        includeTargets: [target(1, 3, null, 2)],
        discountTargets: [target(2, 10, null, 1)],
      }),
      kit({
        id: 2,
        name: 'Б',
        discountPercent: 15,
        includeTargets: [target(3, 4, null, 2)],
        discountTargets: [target(4, 10, null, 1)],
      }),
    ].map((rule, index) => ({
      ...rule,
      includeTargets: index === 0
        ? [target(1, 30, null, 2)]
        : [target(3, 40, null, 2)],
    })));
    const withKeys = calculateKitDiscount([
      line(10, 1, 2400, 1),
      line(30, 2, 100, 1),
      line(11, 1, 2400, 1),
      line(40, 2, 100, 1),
      line(12, 1, 2400, 1),
    ], [
      kit({
        id: 1,
        name: 'А',
        discountPercent: 10,
        includeTargets: [target(1, 30, null, 2)],
        discountTargets: [target(2, 10, null, 1)],
      }),
      kit({
        id: 2,
        name: 'Б',
        discountPercent: 15,
        includeTargets: [target(3, 40, null, 2)],
        discountTargets: [target(4, 11, null, 1)],
      }),
    ]);
    const shares = withKeys.lines.filter((quoteLine) => [10, 11, 12].includes(quoteLine.itemId)).flatMap((quoteLine) => quoteLine.parts);

    expect(shares).toHaveLength(3);
    expect(withKeys.discounts.find((discount) => discount.kitId === 1)).toBeTruthy();
    expect(withKeys.discounts.find((discount) => discount.kitId === 2)).toBeTruthy();
    expect(withKeys.lines.find((quoteLine) => quoteLine.itemId === 12)?.parts[0].kitId).toBeNull();

    const positions = shares.map((part, index) => makePosition({
      id: index + 1,
      itemId: part.itemId,
      price: part.price,
      discountPrice: part.discountPrice,
      count: part.count,
    }));
    const order = makeOrder({ positions, deliveryPrice: 300 });
    const receipt = buildAcquiringReceiptItems(order);

    expect(receipt.amount).toBe(getOrderPrice(order));
    expect(countOriginalCartLines([10, 11, 12])).toBe(3);
    expect(countOriginalCartLines([10, 10, 10])).toBe(1);
  });

  it('не тратит лимит комплекта на штуку с нулевой скидкой после округления', () => {
    const cheapPiece = line(1, 1, 40, 1);
    const expensivePiece = line(2, 1, 1000, 1);
    const includePiece = line(3, 2, 100, 1);
    const limitedKit = kit({
      id: 9,
      name: 'Лимит 1%',
      discountPercent: 1,
      includeTargets: [target(1, 3, null, 2)],
      discountTargets: [target(2, null, 1)],
    });

    const quote = calculateKitDiscount([cheapPiece, expensivePiece, includePiece], [limitedKit]);

    expect(payOf(quote, 2)).toBe(990);
  });

  it('не отбирает штуку у другого комплекта из-за нулевой скидки', () => {
    const item1 = line(1, 1, 40, 1);
    const item2 = line(2, 1, 1000, 1);
    const item3 = line(3, 2, 100, 1);
    const kitA = kit({
      id: 1,
      name: 'A',
      discountPercent: 1,
      includeTargets: [target(1, 3, null, 2)],
      discountTargets: [target(2, 1, null, 1)],
    });
    const kitB = kit({
      id: 2,
      name: 'B',
      discountPercent: 10,
      includeTargets: [target(3, 1, null, 1)],
      discountTargets: [target(4, 2, null, 1)],
    });

    const quote = calculateKitDiscount([item1, item2, item3], [kitA, kitB]);

    expect(payOf(quote, 2)).toBe(900);
    expect(quote.discounts.some((discount) => discount.kitId === 2)).toBe(true);
  });

  it('передаёт Яндексу цену одной штуки и складывает возврат в одну строку', () => {
    expect(getYandexUnitPriceKopecks(2160, 0)).toBe(216000);
    expect(mergeReturnedItemCounts([{ itemId: 10, count: 1 }], [{ itemId: 10, count: 1 }, { itemId: 10, count: 1 }])).toEqual([
      { itemId: 10, count: 3 },
    ]);
  });
});
