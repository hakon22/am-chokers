import { isEmpty, isNil } from 'lodash';

import { routes } from '@/routes';
import type { KitTargetInterface } from '@/types/kit/Kit';

/**
 * Собирает groupIds и itemIds из списка скидки комплекта
 * @param discountTargets - цели скидки комплекта
 * @returns id для query каталога
 */
export const kitDiscountCatalogFilterIds = (discountTargets: KitTargetInterface[]): {
  groupIds: number[];
  itemIds: number[];
} => {
  const groupIds: number[] = [];
  const itemIds: number[] = [];

  discountTargets.forEach((target) => {
    const { itemId, groupId } = target;

    if (!isNil(groupId) && isNil(itemId)) {
      groupIds.push(groupId);
      return;
    }

    if (!isNil(itemId)) {
      itemIds.push(itemId);
    }
  });

  return { groupIds, itemIds };
};

/**
 * Собирает ссылку на каталог с фильтрами по товарам и группам из списка скидки
 * @param discountTargets - цели скидки комплекта
 * @returns href каталога или undefined, если фильтр собрать нельзя
 */
export const buildKitDiscountCatalogHref = (discountTargets: KitTargetInterface[]): string | undefined => {
  const { groupIds, itemIds } = kitDiscountCatalogFilterIds(discountTargets);

  if (isEmpty(groupIds) && isEmpty(itemIds)) {
    return undefined;
  }

  const searchParams = new URLSearchParams();

  groupIds.forEach((groupId) => {
    searchParams.append('groupIds', String(groupId));
  });
  itemIds.forEach((itemId) => {
    searchParams.append('itemIds', String(itemId));
  });

  const queryString = searchParams.toString();

  return `${routes.page.base.catalog}${queryString ? `?${queryString}` : ''}`;
};