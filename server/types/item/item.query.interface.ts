import type { ItemSortEnum } from '@server/types/item/enums/item.sort.enum';
import type { PaginationQueryInterface } from '@server/types/pagination.query.interface';

export interface ItemQueryInterface extends Partial<PaginationQueryInterface> {
  /** `id` товара */
  id?: number;
  /** "Имена" товара */
  names?: string[];
  /** "Транслейтное" имя товара */
  translateName?: string;
  /** С удалёнными */
  withDeleted?: boolean;
  /** Строка поиска */
  search?: string;
  /** Код группы товара */
  groupCode?: string;
  /** `id` групп */
  groupIds?: number[];
  /** `id` товаров */
  itemIds?: number[];
  /** `id` коллекций */
  collectionIds?: number[],
  /** `id` компонетов */
  compositionIds?: number[],
  /** `id` цветов */
  colorIds?: number[],
  /** Цена, от */
  from?: number,
  /** Цена, до */
  to?: number,
  /** Новинки */
  new?: boolean;
  /** Бестселлеры */
  bestseller?: boolean;
  /** Сортировка */
  sort?: ItemSortEnum;
  /** Исключить `ids` */
  excludeIds?: number[];
  /** Включить неопубликованные */
  withNotPublished?: boolean;
  /** Только неопубликованные */
  onlyNotPublished?: boolean;
  /** В наличии */
  inStock?: boolean;
  /** Не в наличии (задана дата outStock) */
  outOfStock?: boolean;
  /** Без фото примерки в группах, где AI-примерка включена */
  withoutTryOn?: boolean;
}
