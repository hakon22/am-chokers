import Image from 'next/image';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';

import { buildCatalogGroupHrefIfValid } from '@/utilities/getHref';
import styles from '@/themes/v2/components/catalog/V2KitOffer.module.scss';
import type { KitTargetInterface } from '@/types/kit/Kit';

const groupImageSize = 52;

/**
 * Строка группы в составе комплекта (без чекбокса — выбор из каталога группы)
 * @param target - группа из include-состава
 * @returns разметка строки с обложкой группы
 */
export const V2KitIncludeGroupRow = ({ target }: { target: KitTargetInterface; }) => {
  const { t } = useTranslation('translation', { keyPrefix: 'modules.cardItem' });
  const groupHref = buildCatalogGroupHrefIfValid(target.groupCode ?? '');
  const groupName = target.groupName ?? '';
  const itemCount = target.groupItemCount ?? 0;

  const imageNode = target.imageSrc ? (
    <Image
      className={styles.includeImage}
      src={target.imageSrc}
      alt={groupName}
      width={groupImageSize}
      height={groupImageSize}
      quality={100}
    />
  ) : (
    <span className={styles.includeImage} />
  );

  const titleNode = groupHref ? (
    <Link href={groupHref} className={styles.includeTitleLink}>
      {groupName}
    </Link>
  ) : (
    <span className={styles.includeTitle}>{groupName}</span>
  );

  return (
    <div className={styles.includeGroupRow}>
      <div className={styles.includeImageWrap}>
        {groupHref ? (
          <Link href={groupHref} className={styles.includeImageLink} tabIndex={-1}>
            {imageNode}
          </Link>
        ) : (
          imageNode
        )}
      </div>
      <div className={styles.includeCopy}>
        {titleNode}
        <span className={styles.includeGroupCount}>{t('kitGroupCount', { count: itemCount })}</span>
      </div>
    </div>
  );
};