import { isEmpty, isNil } from 'lodash';

import {
  calculateKitDiscount,
  type KitCartLine,
  type KitRule,
} from '@/utilities/order/kitDiscount';
import { ProductKitDisplayForecastKindEnum } from '@/utilities/enums/product.kit.display.forecast.kind.enum';
import type { ItemInterface } from '@/types/item/Item';

/** Одна ценовая часть на карточке */
export interface ProductKitDisplayPricePartInterface {
  count: number;
  unitPayPrice: number;
  kitName: string | null;
  kitDiscountPercent: number | null;
  isForecast: boolean;
  hasKitDiscount: boolean;
  forecastKind?: ProductKitDisplayForecastKindEnum;
}

/** Цена на карточке с учётом скидки комплекта */
export interface ProductKitDisplayPriceInterface {
  showcaseUnitPrice: number;
  listUnitPrice: number;
  parts: ProductKitDisplayPricePartInterface[];
}

/** Единая комплектная цена, которую можно показать как основную */
export interface PromotedKitUnitPriceInterface {
  unitPayPrice: number;
  kitDiscountPercent: number | null;
}

/**
 * Строит ключ ценовой части для сравнения текущего и прогнозного расчёта
 * @param part - часть цены на карточке
 * @returns стабильный ключ
 */
const buildDisplayPartKey = (part: Pick<ProductKitDisplayPricePartInterface, 'kitName' | 'kitDiscountPercent' | 'unitPayPrice'>): string => (
  `${part.kitName ?? ''}|${part.kitDiscountPercent ?? ''}|${part.unitPayPrice}`
);

/**
 * Собирает все части строки расчёта для отображения на карточке
 * @param quoteLine - строка расчёта открытого товара
 * @param isForecast - true для прогноза после добавления штуки
 * @returns части с витринной и комплектной ценой
 */
const buildAllDisplayPartsFromQuoteLine = (
  quoteLine: ReturnType<typeof calculateKitDiscount>['lines'][number] | undefined,
  isForecast: boolean,
): ProductKitDisplayPricePartInterface[] => (
  quoteLine?.parts.map((part) => ({
    count: part.count,
    unitPayPrice: part.price - part.discountPrice,
    kitName: part.kitName ?? null,
    kitDiscountPercent: part.kitDiscountPercent ?? null,
    isForecast,
    hasKitDiscount: part.kitDiscountAmount > 0,
  })) ?? []
);

/**
 * Строит прогноз корзины с ещё одной штукой открытого товара
 * @param item - открытый товар
 * @param cartLines - текущие строки корзины
 * @returns строки для прогноза скидки
 */
const buildCartLinesWithAddedUnit = (item: ItemInterface, cartLines: KitCartLine[]): KitCartLine[] => {
  const existingLine = cartLines.find((cartLine) => cartLine.itemId === item.id);

  if (existingLine) {
    return cartLines.map((cartLine) => (
      cartLine.itemId === item.id
        ? { ...cartLine, count: cartLine.count + 1 }
        : cartLine
    ));
  }

  return [
    ...cartLines,
    {
      itemId: item.id,
      groupId: item.group?.id ?? null,
      price: item.price,
      discountPrice: item.discountPrice,
      count: 1,
    },
  ];
};

/**
 * Считает количество скидочных штук товара в расчёте комплекта
 * @param quoteLine - строка расчёта открытого товара
 * @returns число штук с положительной скидкой комплекта
 */
const countDiscountedUnits = (quoteLine: ReturnType<typeof calculateKitDiscount>['lines'][number] | undefined): number => (
  quoteLine?.parts.reduce((sum, part) => (
    part.kitDiscountAmount > 0 ? sum + part.count : sum
  ), 0) ?? 0
);

/**
 * Проверяет, есть ли на карточке хотя бы одна комплектная скидка
 * @param parts - части цены
 * @returns true, если есть скидка комплекта
 */
const hasKitDiscountParts = (parts: ProductKitDisplayPricePartInterface[]): boolean => (
  parts.some((part) => part.hasKitDiscount)
);

/**
 * Добавляет прогнозные части комплекта при добавлении ещё одной штуки
 * @param item - открытый товар
 * @param cartLines - текущие строки корзины
 * @param kitRules - правила комплектов
 * @param currentParts - части текущего расчёта
 * @param currentQuoteLine - строка текущего расчёта
 * @returns части текущего расчёта и прогноза
 */
const mergeForecastPartsForAddedUnit = (
  item: ItemInterface,
  cartLines: KitCartLine[],
  kitRules: KitRule[],
  currentParts: ProductKitDisplayPricePartInterface[],
  currentQuoteLine: ReturnType<typeof calculateKitDiscount>['lines'][number] | undefined,
): ProductKitDisplayPricePartInterface[] => {
  const forecastLines = buildCartLinesWithAddedUnit(item, cartLines);
  const forecastQuote = calculateKitDiscount(forecastLines, kitRules);
  const forecastQuoteLine = forecastQuote.lines.find((line) => line.itemId === item.id);
  const currentDiscountedCount = countDiscountedUnits(currentQuoteLine);
  const forecastDiscountedCount = countDiscountedUnits(forecastQuoteLine);

  if (forecastDiscountedCount <= currentDiscountedCount) {
    return currentParts;
  }

  const currentDiscountedParts = currentParts.filter((part) => part.hasKitDiscount);
  const forecastDiscountedParts = buildAllDisplayPartsFromQuoteLine(forecastQuoteLine, true)
    .filter((part) => part.hasKitDiscount);

  const hasOverlappingPriceChange = currentDiscountedParts.some((currentPart) => {
    const forecastPart = forecastDiscountedParts.find(
      (part) => buildDisplayPartKey(part) === buildDisplayPartKey(currentPart),
    );

    return forecastPart && forecastPart.count !== currentPart.count && forecastPart.unitPayPrice === currentPart.unitPayPrice;
  }) && forecastDiscountedParts.length > currentDiscountedParts.length;

  const addedDiscountedParts = forecastDiscountedParts.flatMap((forecastPart) => {
    const matchingCurrentPart = currentDiscountedParts.find(
      (currentPart) => buildDisplayPartKey(currentPart) === buildDisplayPartKey(forecastPart),
    );
    const addedCount = forecastPart.count - (matchingCurrentPart?.count ?? 0);

    if (addedCount <= 0) {
      return [];
    }

    return [{ ...forecastPart, count: addedCount }];
  });

  const isSingleAddedDiscountedUnit = addedDiscountedParts.length === 1
    && addedDiscountedParts[0].count === 1
    && !hasOverlappingPriceChange
    && !currentDiscountedParts.some((currentPart) => {
      const forecastPart = forecastDiscountedParts.find(
        (part) => buildDisplayPartKey(part) === buildDisplayPartKey(currentPart),
      );

      return forecastPart && forecastPart.unitPayPrice !== currentPart.unitPayPrice;
    });

  if (isSingleAddedDiscountedUnit) {
    return [
      ...currentParts,
      {
        ...addedDiscountedParts[0],
        isForecast: true,
        forecastKind: ProductKitDisplayForecastKindEnum.NEXT_UNIT,
      },
    ];
  }

  return [
    ...currentParts,
    ...forecastDiscountedParts.map((forecastPart) => ({
      ...forecastPart,
      isForecast: true,
      forecastKind: ProductKitDisplayForecastKindEnum.FULL_AFTER_ADD,
    })),
  ];
};

/**
 * Возвращает комплектную цену для основной строки, если все видимые части дают одну скидку
 * @param parts - видимые части цены на карточке
 * @param showcaseUnitPrice - витринная цена одной штуки
 * @returns комплектная цена и процент либо null, если основной должна остаться витринная цена
 */
export const resolvePromotedKitUnitPrice = (
  parts: ProductKitDisplayPricePartInterface[],
  showcaseUnitPrice: number,
): PromotedKitUnitPriceInterface | null => {
  if (isEmpty(parts) || parts.some((part) => !part.hasKitDiscount)) {
    return null;
  }

  const kitPayPrices = [...new Set(parts.map((part) => part.unitPayPrice))];

  if (kitPayPrices.length !== 1) {
    return null;
  }

  const [unitPayPrice] = kitPayPrices;

  if (unitPayPrice === showcaseUnitPrice) {
    return null;
  }

  const kitDiscountPercents = [...new Set(
    parts
      .map((part) => part.kitDiscountPercent)
      .filter((kitDiscountPercent) => !isNil(kitDiscountPercent)),
  )];

  return {
    unitPayPrice,
    kitDiscountPercent: kitDiscountPercents.length === 1 ? kitDiscountPercents[0] : null,
  };
};

/**
 * Цена и части комплекта на карточке (в корзине или прогноз при добавлении)
 * @param item - открытый товар
 * @param kitRules - правила комплектов для расчёта
 * @param cartLines - строки корзины
 * @returns витринная цена, каталожная база и части или null
 */
export const resolveProductKitDisplayPrice = (
  item: ItemInterface,
  kitRules: KitRule[],
  cartLines: KitCartLine[],
): ProductKitDisplayPriceInterface | null => {
  if (isEmpty(kitRules)) {
    return null;
  }

  const itemInCart = cartLines.some((cartLine) => cartLine.itemId === item.id);
  const showcaseUnitPrice = item.price - item.discountPrice;

  const currentQuote = calculateKitDiscount(cartLines, kitRules);
  const currentQuoteLine = currentQuote.lines.find((line) => line.itemId === item.id);
  const currentParts = buildAllDisplayPartsFromQuoteLine(currentQuoteLine, false);

  if (itemInCart) {
    const parts = mergeForecastPartsForAddedUnit(item, cartLines, kitRules, currentParts, currentQuoteLine);

    if (!hasKitDiscountParts(parts)) {
      return null;
    }

    return {
      showcaseUnitPrice,
      listUnitPrice: item.price,
      parts,
    };
  }

  const forecastLines = buildCartLinesWithAddedUnit(item, cartLines);
  const forecastQuote = calculateKitDiscount(forecastLines, kitRules);
  const forecastQuoteLine = forecastQuote.lines.find((line) => line.itemId === item.id);
  const forecastParts = buildAllDisplayPartsFromQuoteLine(forecastQuoteLine, true);

  if (!hasKitDiscountParts(forecastParts)) {
    return null;
  }

  return {
    showcaseUnitPrice,
    listUnitPrice: item.price,
    parts: forecastParts,
  };
};