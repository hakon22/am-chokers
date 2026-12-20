import Image from 'next/image';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';

import { buildCatalogGroupHrefIfValid, buildCatalogItemHrefIfValid } from '@/utilities/getHref';
import styles from '@/themes/v2/components/catalog/V2KitOffer.module.scss';
import type { KitTargetInterface } from '@/types/kit/Kit';

const previewImageSize = 52;

/**
 * Строка превью товара из списка скидки комплекта (без добавления в корзину)
 * @param target - товар со скидки комплекта
 * @returns разметка строки превью
 */
export const V2KitDiscountPreviewRow = ({ target }: { target: KitTargetInterface; }) => {
  const { t } = useTranslation('translation', { keyPrefix: 'modules.cardItem' });
  const showcasePrice = (target.price ?? 0) - (target.discountPrice ?? 0);
  const itemHref = buildCatalogItemHrefIfValid(target.groupCode ?? '', target.translateName ?? '');
  const groupHref = buildCatalogGroupHrefIfValid(target.groupCode ?? '');
  const groupName = target.groupName ?? '';
  const itemName = target.name ?? '';

  const imageNode = target.imageSrc ? (
    <Image
      className={styles.includeImage}
      src={target.imageSrc}
      alt={itemName}
      width={previewImageSize}
      height={previewImageSize}
      quality={100}
    />
  ) : (
    <span className={styles.includeImage} />
  );

  return (
    <div className={styles.includeRowPreview}>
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
        {t('price', { price: showcasePrice })}
      </span>
    </div>
  );
};