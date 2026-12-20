/** Как на карточке подписан прогноз цены комплекта после добавления штуки */
export enum ProductKitDisplayForecastKindEnum {
  /** Цена следующей добавляемой штуки */
  NEXT_UNIT = 'NEXT_UNIT',
  /** Полная скидочная разбивка после добавления одной штуки */
  FULL_AFTER_ADD = 'FULL_AFTER_ADD',
}