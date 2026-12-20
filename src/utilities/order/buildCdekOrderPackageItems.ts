import { countOriginalCartLines } from '@/utilities/order/kitCheckout';
import { getOrderUnitAmounts } from '@/utilities/order/getOrderPrice';
import type { OrderInterface } from '@/types/order/Order';

/** Вес одной товарной единицы в граммах для строки СДЭК */
const CDEK_UNIT_WEIGHT_GRAMS = 50;

export interface CdekOrderPackageItemRowInterface {
  /** Индекс исходной позиции заказа */
  positionIndex: number;
  /** Количество единиц с одинаковой ценой в этой строке */
  amount: number;
  /** Цена одной единицы в рублях */
  cost: number;
  /** Идентификатор товара (артикул) */
  itemId: number;
  /** Вес одной единицы в граммах */
  weight: number;
  /** Вес брутто одной единицы в граммах */
  weightGross: number;
}

export interface BuildCdekOrderPackageItemsResultInterface {
  items: CdekOrderPackageItemRowInterface[];
  originalLineCount: number;
  packageWeightGrams: number;
  packageDimensionUnits: number;
}

/**
 * Группирует поштучные суммы позиций для тела запроса СДЭК
 * @param order - заказ с позициями, доставкой и промокодом
 * @returns строки товаров и параметры упаковки по числу уникальных артикулов
 */
export const buildCdekOrderPackageItems = (
  order: Omit<OrderInterface, 'error' | 'loadingStatus'>,
): BuildCdekOrderPackageItemsResultInterface => {
  const unitAmounts = getOrderUnitAmounts(order);
  const groupedRows = new Map<string, CdekOrderPackageItemRowInterface>();

  unitAmounts.forEach(({ positionIndex, amount }) => {
    const costKopecks = Math.round(amount * 100);
    const groupKey = `${positionIndex}:${costKopecks}`;
    const position = order.positions[positionIndex];
    const itemId = position.item.id;
    const existingRow = groupedRows.get(groupKey);

    if (existingRow) {
      existingRow.amount += 1;
      return;
    }

    groupedRows.set(groupKey, {
      positionIndex,
      amount: 1,
      cost: amount,
      itemId,
      weight: CDEK_UNIT_WEIGHT_GRAMS,
      weightGross: CDEK_UNIT_WEIGHT_GRAMS,
    });
  });

  const items = [...groupedRows.values()].sort((left, right) => {
    if (left.positionIndex !== right.positionIndex) {
      return left.positionIndex - right.positionIndex;
    }

    return left.cost - right.cost;
  });
  const originalLineCount = countOriginalCartLines(order.positions.map(({ item }) => item.id));

  return {
    items,
    originalLineCount,
    packageWeightGrams: originalLineCount * CDEK_UNIT_WEIGHT_GRAMS,
    packageDimensionUnits: originalLineCount,
  };
};