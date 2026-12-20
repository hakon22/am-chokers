import type { KitTargetRoleEnum } from '@server/types/kit/enums/kit.target.role.enum';

/** Ссылка комплекта в ответе API */
export interface KitTargetInterface {
  id: number;
  role: KitTargetRoleEnum;
  itemId: number | null;
  groupId: number | null;
  itemGroupId: number | null;
  name: string | null;
  price: number | null;
  discountPrice: number | null;
  imageSrc: string | null;
  translateName: string | null;
  groupCode: string | null;
  groupName: string | null;
  groupItemCount: number | null;
}

/** Комплект для витрины, корзины и админки */
export interface KitInterface {
  id: number;
  name: string;
  discountPercent: number;
  oneSetCoversGroup: boolean;
  oneDiscountedUnitPerSet: boolean;
  active: boolean;
  deleted: string | null;
  includeTargets: KitTargetInterface[];
  discountTargets: KitTargetInterface[];
  /** Число отдельных товаров в составе, без текущего товара карточки */
  includeItemCount?: number;
  /** Число отдельных товаров в списке скидки, без групп */
  discountItemCount?: number;
  /** Сколько товаров всего попадают под скидку комплекта (группы и отдельные позиции) */
  discountEligibleCount?: number;
  /** Полный список скидки для ссылки в каталог; на карточке в discountTargets — только превью */
  discountCatalogTargets?: KitTargetInterface[];
}

/** Тело создания и правки комплекта */
export interface KitFormInterface {
  name: string;
  discountPercent: number;
  oneSetCoversGroup: boolean;
  oneDiscountedUnitPerSet: boolean;
  active: boolean;
  includeTargets: { itemId?: number | null; groupId?: number | null; }[];
  discountTargets: { itemId?: number | null; groupId?: number | null; }[];
}

/** Узел дерева выбора товара или группы */
export interface KitTreeNodeInterface {
  value: string;
  title: string;
  isLeaf: boolean;
  itemId: number | null;
  groupId: number | null;
  price: number | null;
  imageSrc: string | null;
}
