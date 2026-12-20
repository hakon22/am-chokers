import type { OrderPositionInterface } from '@/types/order/OrderPosition';
import type { CartItemInterface } from '@/types/cart/Cart';
import type { KitAllocationPart, KitCartLine, KitQuote, KitQuoteLine } from '@/utilities/order/kitDiscount';

/** Одна строка расчёта оформления в публичном ответе */
export interface CheckoutPublicPositionInterface {
  itemId: number;
  count: number;
  price: number;
  /** Суммарная скидка на единицу (каталог + комплект), как в позиции заказа */
  discountPrice: number;
  /** Каталожная скидка на единицу */
  catalogDiscountPrice: number;
  /** Скидка комплекта на единицу */
  kitDiscountAmount: number;
  kitId: number | null;
  kitName: string | null;
  kitDiscountPercent: number | null;
}

/** Вход для сборки публичных позиций с сервера */
export interface CheckoutPreparedPositionInputInterface {
  count: number;
  price: number;
  discountPrice: number;
  catalogDiscountPrice?: number;
  kitDiscountAmount?: number;
  kitId?: number | null;
  kitName?: string | null;
  kitDiscountPercent?: number | null;
  item: { id: number; };
}

/**
 * Формирует публичные позиции из подготовленных строк заказа
 * @param preparedPositions - позиции выбранного варианта скидки
 * @returns строки без лишних связей сущностей
 */
export const buildCheckoutPublicPositions = (
  preparedPositions: CheckoutPreparedPositionInputInterface[],
): CheckoutPublicPositionInterface[] => (
  preparedPositions.map((position) => {
    const catalogDiscountPrice = position.catalogDiscountPrice ?? position.discountPrice;
    const kitDiscountAmount = position.kitDiscountAmount ?? 0;

    return {
      itemId: position.item.id,
      count: position.count,
      price: position.price,
      discountPrice: position.discountPrice,
      catalogDiscountPrice,
      kitDiscountAmount,
      kitId: position.kitId ?? null,
      kitName: position.kitName ?? null,
      kitDiscountPercent: position.kitDiscountPercent ?? null,
    };
  })
);

/** Сводные суммы по товару из подтверждённого расчёта */
export interface AuthoritativeCheckoutItemTotalsInterface {
  count: number;
  payAmount: number;
  fullAmount: number;
  /** Сумма после каталожных скидок до скидки комплекта или промокода */
  catalogGoodsAmount: number;
  /** Средняя цена единицы после каталожной скидки */
  unitCatalogPayPrice: number;
}

/**
 * Считает товарную сумму после каталожных скидок без скидки выбранного варианта
 * @param checkoutPositions - строки подтверждённого расчёта
 * @returns сумма в рублях
 */
export const calculateCatalogGoodsTotalRubFromCheckoutPositions = (
  checkoutPositions: CheckoutPublicPositionInterface[],
): number => (
  checkoutPositions.reduce(
    (sum, position) => sum + ((position.price - position.catalogDiscountPrice) * position.count),
    0,
  )
);

/**
 * Агрегирует оплату по товару из публичных позиций оформления
 * @param checkoutPositions - строки подтверждённого расчёта
 * @returns суммы, количество и каталожную базу по itemId
 */
export const aggregateCheckoutPublicPositionsByItemId = (
  checkoutPositions: CheckoutPublicPositionInterface[],
): Map<number, AuthoritativeCheckoutItemTotalsInterface> => {
  const totalsByItemId = new Map<number, AuthoritativeCheckoutItemTotalsInterface>();

  checkoutPositions.forEach((position) => {
    const unitPayPrice = position.price - position.discountPrice;
    const unitCatalogPayPrice = position.price - position.catalogDiscountPrice;
    const linePayAmount = unitPayPrice * position.count;
    const lineFullAmount = position.price * position.count;
    const lineCatalogGoodsAmount = unitCatalogPayPrice * position.count;
    const existingTotals = totalsByItemId.get(position.itemId);

    if (existingTotals) {
      existingTotals.count += position.count;
      existingTotals.payAmount += linePayAmount;
      existingTotals.fullAmount += lineFullAmount;
      existingTotals.catalogGoodsAmount += lineCatalogGoodsAmount;
      existingTotals.unitCatalogPayPrice = existingTotals.catalogGoodsAmount / existingTotals.count;
      return;
    }

    totalsByItemId.set(position.itemId, {
      count: position.count,
      payAmount: linePayAmount,
      fullAmount: lineFullAmount,
      catalogGoodsAmount: lineCatalogGoodsAmount,
      unitCatalogPayPrice,
    });
  });

  return totalsByItemId;
};

/**
 * Собирает KitQuote из серверной разбивки оформления
 * @param checkoutPositions - публичные позиции из ответа пересчёта
 * @returns структура, совместимая с отображением корзины
 */
export const buildKitQuoteFromCheckoutPublicPositions = (
  checkoutPositions: CheckoutPublicPositionInterface[],
): KitQuote => {
  const linesByItemId = new Map<number, KitQuoteLine>();
  const discountTotalsByKitId = new Map<number, { kitId: number; kitName: string; discountPercent: number; amount: number; }>();

  checkoutPositions.forEach((position) => {
    const unitPayPrice = position.price - position.discountPrice;
    const allocationPart: KitAllocationPart = {
      itemId: position.itemId,
      count: position.count,
      price: position.price,
      catalogDiscountPrice: position.catalogDiscountPrice,
      discountPrice: position.catalogDiscountPrice + position.kitDiscountAmount,
      kitId: position.kitId,
      kitName: position.kitName,
      kitDiscountPercent: position.kitDiscountPercent,
      kitDiscountAmount: position.kitDiscountAmount,
    };

    if (position.kitId && position.kitDiscountAmount > 0) {
      const existingDiscount = discountTotalsByKitId.get(position.kitId);
      const lineDiscountAmount = position.kitDiscountAmount * position.count;

      if (existingDiscount) {
        existingDiscount.amount += lineDiscountAmount;
      } else {
        discountTotalsByKitId.set(position.kitId, {
        kitId: position.kitId,
        kitName: position.kitName ?? '',
        discountPercent: position.kitDiscountPercent ?? 0,
        amount: lineDiscountAmount,
      });
      }
    }

    const existingLine = linesByItemId.get(position.itemId);

    if (existingLine) {
      existingLine.count += position.count;
      existingLine.payAmount += unitPayPrice * position.count;
      existingLine.fullAmount += position.price * position.count;
      existingLine.parts.push(allocationPart);
      return;
    }

    linesByItemId.set(position.itemId, {
      itemId: position.itemId,
      count: position.count,
      price: position.price,
      fullAmount: position.price * position.count,
      payAmount: unitPayPrice * position.count,
      parts: [allocationPart],
    });
  });

  return {
    lines: [...linesByItemId.values()],
    discounts: [...discountTotalsByKitId.values()].sort((left, right) => left.kitId - right.kitId),
  };
};

/**
 * Превращает публичные позиции оформления в позиции заказа для локального расчёта
 * @param checkoutPositions - строки из ответа сервера
 * @returns позиции заказа
 */
export const mapCheckoutPublicPositionsToOrderPositions = (
  checkoutPositions: CheckoutPublicPositionInterface[],
): OrderPositionInterface[] => (
  checkoutPositions.map((position, positionIndex) => ({
    id: positionIndex + 1,
    count: position.count,
    price: position.price,
    discountPrice: position.discountPrice,
    item: { id: position.itemId },
  })) as OrderPositionInterface[]
);

/**
 * Агрегирует подтверждённые позиции до каталожной скидки для сравнения вариантов оформления
 * @param checkoutPositions - строки подтверждённого расчёта
 * @returns позиции заказа только с каталожной скидкой
 */
export const mapCheckoutPublicPositionsToCatalogOrderPositions = (
  checkoutPositions: CheckoutPublicPositionInterface[],
): OrderPositionInterface[] => {
  const catalogLinesByItemId = new Map<number, { count: number; price: number; catalogDiscountPrice: number; }>();

  checkoutPositions.forEach((position) => {
    const existingLine = catalogLinesByItemId.get(position.itemId);

    if (existingLine) {
      existingLine.count += position.count;
      return;
    }

    catalogLinesByItemId.set(position.itemId, {
      count: position.count,
      price: position.price,
      catalogDiscountPrice: position.catalogDiscountPrice,
    });
  });

  return [...catalogLinesByItemId.entries()].map(([itemId, line], lineIndex) => ({
    id: lineIndex + 1,
    count: line.count,
    price: line.price,
    discountPrice: line.catalogDiscountPrice,
    item: { id: itemId },
  })) as OrderPositionInterface[];
};

/**
 * Собирает строки для calculateKitDiscount из подтверждённых цен и количества
 * @param checkoutPositions - позиции подтверждённого расчёта
 * @param cartItems - корзина для groupId товаров
 * @returns строки комплекта на актуальной базе
 */
export const buildKitCartLinesFromCheckoutPublicPositions = (
  checkoutPositions: CheckoutPublicPositionInterface[],
  cartItems: CartItemInterface[],
): KitCartLine[] => {
  const groupIdByItemId = new Map(
    cartItems.map((cartItem) => [cartItem.item.id, cartItem.item.group?.id ?? null]),
  );
  const catalogLinesByItemId = new Map<number, { count: number; price: number; catalogDiscountPrice: number; }>();

  checkoutPositions.forEach((position) => {
    const existingLine = catalogLinesByItemId.get(position.itemId);

    if (existingLine) {
      existingLine.count += position.count;
      return;
    }

    catalogLinesByItemId.set(position.itemId, {
      count: position.count,
      price: position.price,
      catalogDiscountPrice: position.catalogDiscountPrice,
    });
  });

  return [...catalogLinesByItemId.entries()].map(([itemId, line]) => ({
    itemId,
    groupId: groupIdByItemId.get(itemId) ?? null,
    price: line.price,
    discountPrice: line.catalogDiscountPrice,
    count: line.count,
  }));
};