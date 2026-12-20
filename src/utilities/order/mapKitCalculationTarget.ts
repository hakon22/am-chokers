import _ from 'lodash';

import type { KitTargetReference } from '@/utilities/order/kitDiscount';

/** Поля ссылки комплекта, достаточные для сборки правила расчёта */
export type KitCalculationTargetSourceInterface = {
  id: number;
  itemId: number | null;
  referencedItemId: number | null;
  groupId: number | null;
  referencedGroupId: number | null;
  itemGroupId: number | null;
};

/**
 * Собирает ссылку расчёта и сохраняет id даже у скрытого или удалённого товара
 * @param source - id ссылки, товара, группы и текущей группы товара
 * @returns ссылка для calculateKitDiscount
 */
export const mapKitCalculationTarget = (source: KitCalculationTargetSourceInterface): KitTargetReference => {
  const {
    id,
    itemId,
    referencedItemId,
    groupId,
    referencedGroupId,
    itemGroupId,
  } = source;

  return {
    id,
    itemId: !_.isNil(itemId) ? itemId : referencedItemId,
    groupId: !_.isNil(groupId) ? groupId : referencedGroupId,
    itemGroupId,
  };
};
