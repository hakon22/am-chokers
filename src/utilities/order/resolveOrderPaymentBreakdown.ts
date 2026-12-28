import _ from 'lodash';

import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import { getOrderPromotionalSnapshot } from '@/utilities/order/applyOrderPromotionalSnapshot';
import {
  getOrderDiscount,
  getOrderPrice,
  getOrderUnitAmounts,
} from '@/utilities/order/getOrderPrice';
import { moneyToKopecks } from '@/utilities/order/resolveCheckoutSettlement';
import { splitLineKopecksToUnitAmounts } from '@/utilities/order/distributeKopecksByLargestRemainder';
import type { OrderInterface } from '@/types/order/Order';
import type { OrderPositionInterface } from '@/types/order/OrderPosition';
import type { OrderPromotionalSnapshotInterface } from '@shared/order/order-promotional-snapshot.interface';

/** Позиция заказа с поштучными суммами оплаты */
export interface OrderPaymentBreakdownPositionInterface {
  orderPositionId: number;
  nameRu: string;
  quantity: number;
  lineAmountKopecks: number;
  unitAmountsKopecks: number[];
}

/** Оплачиваемая строка доставки */
export interface OrderPaymentBreakdownDeliveryInterface {
  nameRu: string;
  payableKopecks: number;
}

/** Единый расчёт сумм оплаты и чеков в копейках */
export interface OrderPaymentBreakdownInterface {
  goodsKopecks: number;
  deliveryKopecks: number;
  payableDeliveryKopecks: number;
  payableKopecks: number;
  discountKopecks: number;
  positions: OrderPaymentBreakdownPositionInterface[];
  delivery: OrderPaymentBreakdownDeliveryInterface | null;
}

/** Параметры сборки строк чека */
export interface ResolveOrderPaymentBreakdownOptionsInterface {
  /** Фактическая сумма оплаты в копейках, к которой нужно подогнать строки */
  payableKopecks?: number;
}

type OrderForPaymentBreakdown = Omit<OrderInterface, 'error' | 'loadingStatus'>;

const DELIVERY_LINE_NAME_RU = 'Доставка';

/**
 * Переводит копейки в рубли с двумя знаками
 * @param kopecks - сумма в копейках
 * @returns сумма в рублях
 */
export const kopecksToRubles = (kopecks: number): number => +(kopecks / 100).toFixed(2);

/**
 * Проверяет, является ли позиция служебной строкой доставки
 * @param position - позиция заказа
 * @returns true для фиктивной строки доставки
 */
const isSyntheticReceiptDeliveryPosition = (position: OrderPositionInterface): boolean => (
  position.id === 0 || (_.isNil(position.item?.id) && position.grade?.id === 0)
);

/**
 * Возвращает русское название позиции для чека
 * @param position - позиция заказа
 * @returns название на русском или пустая строка
 */
const getPositionNameRu = (position: OrderPositionInterface): string => (
  position.item?.translations?.find((translation) => translation.lang === UserLangEnum.RU)?.name ?? ''
);

/**
 * Собирает товарные позиции без служебной строки доставки
 * @param positions - позиции заказа
 * @returns позиции товаров с исходным индексом
 */
const getGoodsPositions = (
  positions: OrderPositionInterface[],
): { position: OrderPositionInterface; positionIndex: number; }[] => (
  positions
    .map((position, positionIndex) => ({ position, positionIndex }))
    .filter(({ position }) => !isSyntheticReceiptDeliveryPosition(position))
);

/**
 * Собирает позицию расчёта из суммы строки и поштучных сумм
 * @param position - позиция заказа
 * @param lineAmountKopecks - сумма строки в копейках
 * @param unitAmountsKopecks - суммы единиц в копейках
 * @returns позиция единого расчёта
 */
const buildBreakdownPosition = (
  position: OrderPositionInterface,
  lineAmountKopecks: number,
  unitAmountsKopecks: number[],
): OrderPaymentBreakdownPositionInterface => ({
  orderPositionId: position.id ?? 0,
  nameRu: getPositionNameRu(position),
  quantity: position.count,
  lineAmountKopecks,
  unitAmountsKopecks,
});

/**
 * Добавляет разницу копеек к последней единице, у которой хватает суммы
 * @param positions - товарные строки
 * @param deltaKopecks - сколько копеек добавить или снять
 * @returns строки после корректировки
 */
const applyKopeckDeltaToPositions = (
  positions: OrderPaymentBreakdownPositionInterface[],
  deltaKopecks: number,
): OrderPaymentBreakdownPositionInterface[] => {
  if (!deltaKopecks || _.isEmpty(positions)) {
    return positions;
  }

  const nextPositions = positions.map((position) => ({
    ...position,
    unitAmountsKopecks: [...position.unitAmountsKopecks],
  }));
  const stablePositionIndexes = nextPositions
    .map((position, positionIndex) => ({ orderPositionId: position.orderPositionId, positionIndex }))
    .sort((left, right) => left.orderPositionId - right.orderPositionId)
    .map(({ positionIndex }) => positionIndex);
  let remainingDeltaKopecks = deltaKopecks;

  for (
    let stableIndex = stablePositionIndexes.length - 1;
    stableIndex >= 0 && remainingDeltaKopecks !== 0;
    stableIndex -= 1
  ) {
    const position = nextPositions[stablePositionIndexes[stableIndex]];
    for (let unitIndex = position.unitAmountsKopecks.length - 1; unitIndex >= 0 && remainingDeltaKopecks !== 0; unitIndex -= 1) {
      const nextUnitAmountKopecks = position.unitAmountsKopecks[unitIndex] + remainingDeltaKopecks;
      if (nextUnitAmountKopecks < 0) {
        remainingDeltaKopecks = nextUnitAmountKopecks;
        position.unitAmountsKopecks[unitIndex] = 0;
      } else {
        position.unitAmountsKopecks[unitIndex] = nextUnitAmountKopecks;
        remainingDeltaKopecks = 0;
      }
    }
    position.lineAmountKopecks = position.unitAmountsKopecks.reduce(
      (accumulator, unitAmountKopecks) => accumulator + unitAmountKopecks,
      0,
    );
  }

  return nextPositions;
};

/**
 * Собирает расчёт из товарных строк, тарифа доставки и целевого итога
 * @param positions - товарные строки
 * @param deliveryKopecks - сохранённый тариф доставки в копейках
 * @param payableKopecks - согласованный итог к оплате в копейках
 * @param discountKopecks - скидка заказа в копейках
 * @param includeDeliveryLine - true, если доставка должна быть отдельной строкой
 * @returns расчёт, у которого строки равны итогу
 */
const buildBreakdownFromLines = (
  positions: OrderPaymentBreakdownPositionInterface[],
  deliveryKopecks: number,
  payableKopecks: number,
  discountKopecks: number,
  includeDeliveryLine: boolean,
): OrderPaymentBreakdownInterface => {
  if (!payableKopecks) {
    const zeroPositions = positions.map((position) => ({
      ...position,
      lineAmountKopecks: 0,
      unitAmountsKopecks: position.unitAmountsKopecks.map(() => 0),
    }));

    return {
      goodsKopecks: 0,
      deliveryKopecks,
      payableDeliveryKopecks: 0,
      payableKopecks: 0,
      discountKopecks,
      positions: zeroPositions,
      delivery: null,
    };
  }

  const sanitizedPositions = positions.map((position) => {
    const unitAmountsKopecks = position.unitAmountsKopecks.map((unitAmountKopecks) => (
      Math.max(0, unitAmountKopecks)
    ));

    return {
      ...position,
      unitAmountsKopecks,
      lineAmountKopecks: unitAmountsKopecks.reduce(
        (accumulator, unitAmountKopecks) => accumulator + unitAmountKopecks,
        0,
      ),
    };
  });
  const goodsKopecks = sanitizedPositions.reduce(
    (accumulator, position) => accumulator + position.lineAmountKopecks,
    0,
  );
  const deliveryDeltaKopecks = payableKopecks - goodsKopecks;

  if (includeDeliveryLine && deliveryDeltaKopecks >= 0) {
    return {
      goodsKopecks,
      deliveryKopecks,
      payableDeliveryKopecks: deliveryDeltaKopecks,
      payableKopecks,
      discountKopecks,
      positions: sanitizedPositions,
      delivery: deliveryDeltaKopecks
        ? { nameRu: DELIVERY_LINE_NAME_RU, payableKopecks: deliveryDeltaKopecks }
        : null,
    };
  }

  const alignedPositions = applyKopeckDeltaToPositions(sanitizedPositions, deliveryDeltaKopecks);
  const alignedGoodsKopecks = alignedPositions.reduce(
    (accumulator, position) => accumulator + position.lineAmountKopecks,
    0,
  );

  return {
    goodsKopecks: alignedGoodsKopecks,
    deliveryKopecks,
    payableDeliveryKopecks: 0,
    payableKopecks,
    discountKopecks,
    positions: alignedPositions,
    delivery: null,
  };
};

/**
 * Берёт поштучные суммы товаров из действующего расчёта заказа
 * @param order - заказ без служебной строки доставки
 * @param goodsPositions - товарные позиции
 * @param snapshot - снимок промокода, если он есть
 * @returns товарные строки в копейках
 */
const buildGoodsPositions = (
  order: OrderForPaymentBreakdown,
  goodsPositions: { position: OrderPositionInterface; positionIndex: number; }[],
  snapshot: OrderPromotionalSnapshotInterface | undefined,
): OrderPaymentBreakdownPositionInterface[] => {
  const unitAmounts = getOrderUnitAmounts(order);

  return goodsPositions.map(({ position, positionIndex }) => {
    const snapshotPosition = snapshot?.positionAmounts.find(
      (positionAmount) => positionAmount.orderPositionId === position.id,
    );
    const unitAmountsKopecks = snapshotPosition
      ? [...snapshotPosition.unitAmountsKopecks]
      : unitAmounts
        .filter((unitAmount) => unitAmount.positionIndex === positionIndex)
        .map((unitAmount) => moneyToKopecks(unitAmount.amount));
    const normalizedUnitAmountsKopecks = _.isEmpty(unitAmountsKopecks)
      ? splitLineKopecksToUnitAmounts(0, position.count)
      : unitAmountsKopecks;
    const lineAmountKopecks = normalizedUnitAmountsKopecks.reduce(
      (accumulator, unitAmountKopecks) => accumulator + unitAmountKopecks,
      0,
    );

    return buildBreakdownPosition(position, lineAmountKopecks, normalizedUnitAmountsKopecks);
  });
};

/**
 * Считает строки чека от согласованного итога заказа
 * @param order - сохранённые позиции, тариф доставки и промокод или его снимок
 * @param options - фактическая сумма оплаты, если чек нужно подогнать к ней
 * @returns расчёт для ЮKassa и НПД
 */
export const resolveOrderPaymentBreakdown = (
  order: OrderForPaymentBreakdown,
  options: ResolveOrderPaymentBreakdownOptionsInterface = {},
): OrderPaymentBreakdownInterface => {
  const promotionalSnapshot = getOrderPromotionalSnapshot(order);
  const goodsOrder = {
    ...order,
    positions: (order.positions ?? []).filter((position) => !isSyntheticReceiptDeliveryPosition(position)),
  };
  const goodsPositions = getGoodsPositions(goodsOrder.positions ?? []);
  const positions = buildGoodsPositions(goodsOrder, goodsPositions, promotionalSnapshot);
  const payableKopecks = !_.isNil(options.payableKopecks)
    ? options.payableKopecks
    : promotionalSnapshot?.payableKopecks ?? moneyToKopecks(getOrderPrice(goodsOrder));
  const deliveryKopecks = promotionalSnapshot?.deliveryKopecks
    ?? moneyToKopecks(order.deliveryPrice || 0);
  const discountKopecks = promotionalSnapshot?.discountKopecks
    ?? moneyToKopecks(getOrderDiscount(goodsOrder));
  const includeDeliveryLine = Boolean(order.deliveryPrice) || Boolean(promotionalSnapshot?.deliveryKopecks);

  return buildBreakdownFromLines(
    positions,
    deliveryKopecks,
    payableKopecks,
    discountKopecks,
    includeDeliveryLine,
  );
};

/**
 * Подгоняет уже собранные строки к фактической сумме оплаты
 * @param paymentBreakdown - исходный расчёт строк
 * @param payableKopecks - фактическая сумма оплаты в копейках
 * @returns расчёт с тем же составом строк и новым итогом
 */
export const alignOrderPaymentBreakdownToPayable = (
  paymentBreakdown: OrderPaymentBreakdownInterface,
  payableKopecks: number,
): OrderPaymentBreakdownInterface => buildBreakdownFromLines(
  paymentBreakdown.positions,
  paymentBreakdown.deliveryKopecks,
  payableKopecks,
  paymentBreakdown.discountKopecks,
  Boolean(paymentBreakdown.delivery) || Boolean(paymentBreakdown.deliveryKopecks),
);
