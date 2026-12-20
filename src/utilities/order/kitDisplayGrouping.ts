import { isEmpty, isNil } from 'lodash';

import { itemMatchesKitInclude, type KitAllocationPart, type KitQuote, type KitRule } from '@/utilities/order/kitDiscount';

import type { CartItemInterface } from '@/types/cart/Cart';
import type { OrderPositionInterface } from '@/types/order/OrderPosition';

/** Группа отмеченных строк корзины, входящих в один комплект */
export interface CartKitGroupInterface {
  kitId: number;
  kitName: string;
  discountPercent: number;
  discountAmount: number;
  items: CartItemInterface[];
}

/**
 * Считает штуки строки расчёта комплекта без скидки комплекта
 * @param parts - доли строки расчёта kit quote
 * @returns количество штук по обычной цене
 */
export const countKitQuoteLineRegularPriceUnits = (
  parts: KitAllocationPart[] | undefined,
): number => (
  parts?.reduce((sum, part) => (part.kitDiscountAmount > 0 ? sum : sum + part.count), 0) ?? 0
);

/** Секция списка заказа: позиции одного комплекта */
export interface OrderKitKitSectionInterface {
  kind: 'kit';
  kitName: string;
  positionGroups: OrderPositionInterface[][];
}

/** Секция списка заказа: позиции без комплекта */
export interface OrderKitStandaloneSectionInterface {
  kind: 'standalone';
  positionGroups: OrderPositionInterface[][];
}

/** Секция списка товаров в заказе: комплект или обычные позиции */
export type OrderKitSection = OrderKitKitSectionInterface | OrderKitStandaloneSectionInterface;

/** Подпись скидки комплекта с количеством долей */
export interface OrderKitDiscountCaptionInterface {
  kitName: string;
  kitDiscountPercent: number;
  count: number;
}

/**
 * Суммирует доли одного товара с одинаковым снимком скидки комплекта
 * @param positions - доли одного товара в заказе
 * @returns подписи только для частей с положительной скидкой
 */
export const summarizePositionKitDiscountCaptions = (
  positions: OrderPositionInterface[],
): OrderKitDiscountCaptionInterface[] => {
  const captions = new Map<string, OrderKitDiscountCaptionInterface>();

  positions.forEach((position) => {
    const { kitName, kitDiscountPercent, count, discountPrice } = position;

    if (!kitName || !kitDiscountPercent || !discountPrice) {
      return;
    }

    const captionKey = `${kitName}:${kitDiscountPercent}`;
    const existingCaption = captions.get(captionKey);

    if (existingCaption) {
      existingCaption.count += count;
      return;
    }

    captions.set(captionKey, { kitName, kitDiscountPercent, count });
  });

  return [...captions.values()];
};

/**
 * Складывает доли одного товара в одну строку карточки заказа
 * @param positions - сохранённые позиции заказа
 * @returns группы позиций с одним товаром
 */
export const groupOrderPositionsByItem = (positions: OrderPositionInterface[]): OrderPositionInterface[][] => {
  const groups = new Map<number, OrderPositionInterface[]>();

  positions.forEach((position) => {
    const { item } = position;
    const current = groups.get(item.id) ?? [];
    current.push(position);
    groups.set(item.id, current);
  });

  return [...groups.values()];
};

/**
 * Проверяет, что строка корзины относится к сработавшему комплекту
 * @param cartItem - строка корзины
 * @param kitId - id комплекта со скидкой
 * @param kit - правило комплекта
 * @param kitQuote - расчёт скидок
 * @returns true, если товар со скидкой комплекта или входит в его состав
 */
const cartItemBelongsToKitGroup = (
  cartItem: CartItemInterface,
  kitId: number,
  kit: KitRule,
  kitQuote: KitQuote,
): boolean => {
  const quoteLine = kitQuote.lines.find((line) => line.itemId === cartItem.item.id);
  const receivesKitDiscount = quoteLine?.parts.some((part) => part.kitId === kitId);

  if (receivesKitDiscount) {
    return true;
  }

  const { item } = cartItem;

  return itemMatchesKitInclude(item.id, item.group?.id ?? null, kit);
};

/**
 * Делит корзину на блоки по сработавшим комплектам и остальные строки
 * @param cart - все строки корзины в порядке отображения
 * @param cartList - отмеченные к оформлению строки
 * @param kitQuote - расчёт скидок комплектов по отмеченным строкам
 * @param kits - правила комплектов для состава include
 * @returns группы комплектов и строки вне комплектов
 */
export const buildCartKitGroups = (
  cart: CartItemInterface[],
  cartList: CartItemInterface[],
  kitQuote: KitQuote,
  kits: KitRule[],
): { groups: CartKitGroupInterface[]; rest: CartItemInterface[] } => {
  const selectedCartRowIds = new Set(cartList.map(({ id }) => id));
  const assignedCartRowIds = new Set<string>();
  const kitsById = new Map(kits.map((kit) => [kit.id, kit]));

  const groups = kitQuote.discounts
    .map(({ kitId, kitName, discountPercent, amount }) => {
      const kit = kitsById.get(kitId);

      if (!kit) {
        return null;
      }

      const items = cart.filter((cartItem) => {
        if (!selectedCartRowIds.has(cartItem.id) || assignedCartRowIds.has(cartItem.id)) {
          return false;
        }

        const belongsToKit = cartItemBelongsToKitGroup(cartItem, kitId, kit, kitQuote);

        if (belongsToKit) {
          assignedCartRowIds.add(cartItem.id);
        }

        return belongsToKit;
      });

      return {
        kitId,
        kitName,
        discountPercent,
        discountAmount: amount,
        items,
      };
    })
    .filter((group): group is CartKitGroupInterface => !isEmpty(group?.items) && group !== null);

  const rest = cart.filter(({ id }) => !assignedCartRowIds.has(id));

  return { groups, rest };
};

/**
 * Формирует секции заказа: сначала комплекты (по первому появлению в позициях), затем остальное
 * @param positions - позиции заказа
 * @returns секции для отображения
 */
export const buildOrderKitSections = (positions: OrderPositionInterface[]): OrderKitSection[] => {
  const kitNamesInOrder: string[] = [];
  const kitPositionsByName = new Map<string, OrderPositionInterface[]>();
  const standalonePositions: OrderPositionInterface[] = [];

  positions.forEach((position) => {
    const { kitName } = position;

    if (kitName) {
      if (!kitPositionsByName.has(kitName)) {
        kitNamesInOrder.push(kitName);
        kitPositionsByName.set(kitName, []);
      }

      kitPositionsByName.get(kitName)?.push(position);
      return;
    }

    standalonePositions.push(position);
  });

  const sections: OrderKitSection[] = kitNamesInOrder.map((kitName): OrderKitKitSectionInterface => {
    const kitPositions = kitPositionsByName.get(kitName) ?? [];

    return {
      kind: 'kit',
      kitName,
      positionGroups: groupOrderPositionsByItem(kitPositions),
    };
  });

  if (!isEmpty(standalonePositions)) {
    sections.push({
      kind: 'standalone',
      positionGroups: groupOrderPositionsByItem(standalonePositions),
    } satisfies OrderKitStandaloneSectionInterface);
  }

  return sections;
};

/**
 * Берёт процент скидки комплекта для шапки блока заказа
 * @param positionGroups - группы позиций одного комплекта
 * @returns процент скидки или null, если в блоке нет скидочных позиций
 */
export const resolveOrderKitSectionDiscountPercent = (
  positionGroups: OrderPositionInterface[][],
): number | null => {
  const kitDiscountPercent = positionGroups
    .flat()
    .map((position) => position.kitDiscountPercent)
    .find((percent) => !isNil(percent) && percent > 0);

  return kitDiscountPercent ?? null;
};