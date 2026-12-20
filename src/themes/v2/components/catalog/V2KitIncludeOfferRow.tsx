import { useContext } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Checkbox } from 'antd';
import { useTranslation } from 'react-i18next';
import type { CheckboxChangeEvent } from 'antd/es/checkbox';

import { useAppDispatch } from '@/hooks/reduxHooks';
import { useCartItem } from '@/hooks/useCartItem';
import { SubmitContext } from '@/components/Context';
import { removeCartItem } from '@/slices/cartSlice';
import { buildCatalogGroupHrefIfValid, buildCatalogItemHrefIfValid } from '@/utilities/getHref';
import styles from '@/themes/v2/components/catalog/V2KitOffer.module.scss';
import type { KitTargetInterface } from '@/types/kit/Kit';

const includeImageSize = 52;

/**
 * Строка «добавить состав комплекта» с чекбоксом на карточке товара
 * @param target - товар из include-состава
 * @param pageItemId - id открытого товара (украшение со скидкой)
 * @returns разметка строки с добавлением в корзину
 */
export const V2KitIncludeOfferRow = ({
  target,
  pageItemId: _pageItemId,
}: {
  target: KitTargetInterface;
  pageItemId: number;
}) => {
  const { t } = useTranslation('translation', { keyPrefix: 'modules.cardItem' });
  const dispatch = useAppDispatch();
  const { setIsSubmit } = useContext(SubmitContext);
  const includeItemId = target.itemId as number;

  const { inCart: includeInCart, handleAdd } = useCartItem(includeItemId);

  const showcasePrice = (target.price ?? 0) - (target.discountPrice ?? 0);
  const itemHref = buildCatalogItemHrefIfValid(target.groupCode ?? '', target.translateName ?? '');
  const groupHref = buildCatalogGroupHrefIfValid(target.groupCode ?? '');
  const groupName = target.groupName ?? '';
  const itemName = target.name ?? '';
  const checked = Boolean(includeInCart);

  /**
   * Переключает позицию состава комплекта в корзине
   * @param event - событие чекбокса
   */
  const onCheckboxChange = async (event: CheckboxChangeEvent) => {
    const { checked: nextChecked } = event.target;

    if (nextChecked) {
      if (includeInCart) {
        return;
      }

      setIsSubmit(true);
      await handleAdd(1);
      setIsSubmit(false);

      return;
    }

    if (!includeInCart) {
      return;
    }

    setIsSubmit(true);
    await dispatch(removeCartItem(includeInCart.id));
    setIsSubmit(false);
  };

  const imageNode = target.imageSrc ? (
    <Image
      className={styles.includeImage}
      src={target.imageSrc}
      alt={itemName}
      width={includeImageSize}
      height={includeImageSize}
      quality={100}
    />
  ) : (
    <span className={styles.includeImage} />
  );

  return (
    <div
      className={styles.includeRow}
      onClick={(event) => event.stopPropagation()}
    >
      <Checkbox
        className={styles.includeCheckbox}
        checked={checked}
        onChange={onCheckboxChange}
      />
      <div className={styles.includeImageWrap}>
        {itemHref ? (
          <Link href={itemHref} className={styles.includeImageLink} tabIndex={-1}>
            {imageNode}
          </Link>
        ) : (
          imageNode
        )}
      </div>
      <div className={styles.includeCopy}>
        {groupName
          ? (groupHref
            ? <Link href={groupHref} className={styles.includeEyebrowLink}>{groupName}</Link>
            : <span className={styles.includeEyebrow}>{groupName}</span>)
          : null}
        {itemHref ? (
          <Link href={itemHref} className={styles.includeTitleLink}>
            {itemName}
          </Link>
        ) : (
          <span className={styles.includeTitle}>{itemName}</span>
        )}
      </div>
      <span className={styles.includePrice}>
        {t('kitOfferAddPrice', { price: showcasePrice })}
      </span>
    </div>
  );
};