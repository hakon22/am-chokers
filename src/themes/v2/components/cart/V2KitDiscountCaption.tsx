import { useTranslation } from 'react-i18next';

import styles from '@/themes/v2/components/cart/V2CartPage.module.scss';

/**
 * Подпись скидки комплекта под названием товара в корзине или заказе
 * @param unitCount - число единиц со скидкой комплекта в строке
 * @param lineCount - общее число единиц позиции
 * @param kitName - название комплекта
 * @param kitDiscountPercent - процент скидки комплекта
 * @param translationKeyPrefix - префикс ключей modules.cartItem
 * @returns разметка подписи с зелёным процентом
 */
export const V2KitDiscountCaption = ({
  unitCount,
  lineCount,
  kitName,
  kitDiscountPercent,
  translationKeyPrefix = 'pages.cart',
}: {
  unitCount: number;
  lineCount: number;
  kitName: string;
  kitDiscountPercent: number;
  translationKeyPrefix?: string;
}) => {
  const { t } = useTranslation('translation', { keyPrefix: translationKeyPrefix });
  const labelKey = unitCount < lineCount ? 'kitPartQuantity' : 'kitPart';

  return (
    <span className={styles.kitCaption}>
      {t(labelKey, { count: unitCount, name: kitName })}
      {' · '}
      <span className={styles.kitCaptionPercent}>−{kitDiscountPercent}%</span>
    </span>
  );
};