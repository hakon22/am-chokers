import { useContext, useMemo } from 'react';
import { Badge } from 'antd';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import { isEmpty, isNil } from 'lodash';

import { MobileContext } from '@/components/Context';

import { buildKitDiscountCatalogHref } from '@/utilities/buildKitDiscountCatalogHref';
import { V2KitDiscountPreviewRow } from '@/themes/v2/components/catalog/V2KitDiscountPreviewRow';
import { V2KitIncludeGroupRow } from '@/themes/v2/components/catalog/V2KitIncludeGroupRow';
import { V2KitIncludeOfferRow } from '@/themes/v2/components/catalog/V2KitIncludeOfferRow';
import styles from '@/themes/v2/components/catalog/V2KitOffer.module.scss';
import type { ItemInterface } from '@/types/item/Item';
import type { KitInterface } from '@/types/kit/Kit';

/**
 * Полный список скидки комплекта (на карточке в discountTargets только превью)
 * @param kit - комплект с карточки
 * @returns цели скидки для проверки применимости
 */
const kitDiscountScopeTargets = (kit: KitInterface): KitInterface['discountTargets'] => (
  kit.discountCatalogTargets ?? kit.discountTargets
);

/**
 * Товар попадает в список скидки комплекта
 * @param kit - комплект
 * @param item - открытая карточка
 * @returns true, если скидка может действовать на этот товар
 */
const itemReceivesKitDiscount = (kit: KitInterface, item: ItemInterface): boolean => (
  kitDiscountScopeTargets(kit).some((target) => (
    target.itemId === item.id || (!isNil(target.groupId) && target.groupId === item.group?.id)
  ))
);

/**
 * Товар входит в состав комплекта
 * @param kit - комплект
 * @param item - открытая карточка
 * @returns true, если товар нужен, чтобы комплект собрался
 */
const itemIsIncluded = (kit: KitInterface, item: ItemInterface): boolean => kit.includeTargets.some((target) => (
  target.itemId === item.id || (!isNil(target.groupId) && target.groupId === item.group?.id)
));

/**
 * Считает, на сколько товаров распространяется список скидки
 * @param kit - комплект
 * @returns число неудалённых товаров
 */
const countDiscountTargets = (kit: KitInterface): number => {
  if (!isNil(kit.discountEligibleCount)) {
    return kit.discountEligibleCount;
  }

  const discountTargets = kitDiscountScopeTargets(kit);
  const groupCount = discountTargets.reduce((sum, target) => {
    if (!isNil(target.groupId) && isNil(target.itemId)) {
      return sum + (target.groupItemCount ?? 0);
    }

    return sum;
  }, 0);

  if (!isNil(kit.discountItemCount)) {
    return groupCount + kit.discountItemCount;
  }

  return discountTargets.reduce((sum, target) => {
    if (!isNil(target.groupId)) {
      return sum + (target.groupItemCount ?? 0);
    }

    if (target.name) {
      return sum + 1;
    }

    return sum;
  }, 0);
};

/**
 * Одна карточка комплекта с отслеживанием выбранного состава
 * @param kit - комплект
 * @param item - открытый товар
 * @param itemRows - товары состава с чекбоксом
 * @returns карточка комплекта
 */
const V2KitOfferCard = ({
  kit,
  item,
  receivesDiscount,
  groupRows,
  itemRows,
  hiddenItemCount,
  discountPreviewRows,
  hiddenDiscountCount,
  discountCatalogHref,
  discountCatalogLabel,
}: {
  kit: KitInterface;
  item: ItemInterface;
  receivesDiscount: boolean;
  groupRows: KitInterface['includeTargets'];
  itemRows: KitInterface['includeTargets'];
  hiddenItemCount: number;
  discountPreviewRows: KitInterface['discountTargets'];
  hiddenDiscountCount: number;
  discountCatalogHref: string | undefined;
  discountCatalogLabel: string;
}) => {
  const { t } = useTranslation('translation', { keyPrefix: 'modules.cardItem' });
  const { isMobile } = useContext(MobileContext);

  const desktopRibbonText = receivesDiscount
    ? t('kitOfferPercentOnJewelry', { percent: kit.discountPercent })
    : `−${kit.discountPercent}%`;
  const mobileBadgeText = `−${kit.discountPercent}%`;

  const cardContent = (
      <div className={styles.card}>
      <div className={styles.head}>
        <span className={styles.benefit}>{t('kitOfferBenefit')}</span>
      </div>
      <div className={styles.kitName}>{kit.name}</div>
      {!receivesDiscount && isEmpty(discountPreviewRows) ? (
        discountCatalogHref
          ? <Link href={discountCatalogHref} className={`${styles.counter} ${styles.counterLink}`}>{discountCatalogLabel}</Link>
          : <span className={styles.counter}>{discountCatalogLabel}</span>
      ) : null}
      {!receivesDiscount && !isEmpty(discountPreviewRows) ? (
        <p className={styles.includeLead}>{t('kitOfferDiscountLead')}</p>
      ) : null}
      {!receivesDiscount ? discountPreviewRows.map((target) => (
        <V2KitDiscountPreviewRow key={target.id} target={target} />
      )) : null}
      {!receivesDiscount && hiddenDiscountCount ? (
        <div className={styles.moreFooter}>
          {discountCatalogHref
            ? (
              <Link href={discountCatalogHref} className={styles.moreLink}>
                {t('kitOfferMore', { count: hiddenDiscountCount })}
              </Link>
            )
            : <span className={styles.moreMuted}>{t('kitOfferMore', { count: hiddenDiscountCount })}</span>}
        </div>
      ) : null}
      {receivesDiscount && !isEmpty(groupRows) ? (
        groupRows.map((target) => (
          <V2KitIncludeGroupRow key={target.id} target={target} />
        ))
      ) : null}
      {receivesDiscount && !isEmpty(itemRows) ? (
        <p className={styles.includeLead}>{t('kitOfferIncludeLead')}</p>
      ) : null}
      {receivesDiscount ? itemRows.map((target) => (
        <V2KitIncludeOfferRow
          key={target.id}
          target={target}
          pageItemId={item.id}
        />
      )) : null}
      {receivesDiscount && hiddenItemCount ? (
        <div className={styles.moreFooter}>
          <span className={styles.moreMuted}>{t('kitOfferMore', { count: hiddenItemCount })}</span>
        </div>
      ) : null}
      </div>
  );

  if (isMobile) {
    return (
      <div className={styles.kitCardShell}>
        <span className={styles.kitDiscountBadge}>{mobileBadgeText}</span>
        {cardContent}
      </div>
    );
  }

  return (
    <Badge.Ribbon
      text={desktopRibbonText}
      color="#3B5382"
      rootClassName={styles.kitRibbonWrap}
      className={styles.kitRibbon}
      placement="end"
    >
      {cardContent}
    </Badge.Ribbon>
  );
};

/**
 * Предложение комплекта на карточке товара v2
 * @param kits - комплекты, в которые входит товар
 * @param item - открытый товар
 * @returns карточки состава
 */
export const V2KitOffer = ({
  kits,
  item,
}: {
  kits: KitInterface[];
  item: ItemInterface;
}) => {
  const { t } = useTranslation('translation', { keyPrefix: 'modules.cardItem' });
  const visibleKits = kits.filter((kit) => itemReceivesKitDiscount(kit, item) || itemIsIncluded(kit, item));

  if (isEmpty(visibleKits)) {
    return null;
  }

  return (
    <div className={styles.offer}>
      {visibleKits.map((kit) => {
        const receivesDiscount = itemReceivesKitDiscount(kit, item);
        const rows = receivesDiscount
          ? kit.includeTargets.filter((target) => target.itemId !== item.id && (target.name || target.groupName))
          : [];
        const groupRows = rows.filter((target) => !isNil(target.groupId) && isNil(target.itemId));
        const itemRows = rows.filter((target) => !isNil(target.itemId));
        const hiddenItemCount = isNil(kit.includeItemCount)
          ? 0
          : Math.max(kit.includeItemCount - itemRows.length, 0);
        const discountCatalogTargets = kit.discountCatalogTargets ?? kit.discountTargets;
        const discountCatalogHref = buildKitDiscountCatalogHref(discountCatalogTargets);
        const discountCatalogLabel = t('kitOfferCount', { count: countDiscountTargets(kit) });
        const discountPreviewRows = receivesDiscount
          ? []
          : kit.discountTargets.filter((target) => !isNil(target.itemId));
        const discountEligibleTotal = kit.discountEligibleCount ?? countDiscountTargets(kit);
        const hiddenDiscountCount = receivesDiscount
          ? 0
          : Math.max(discountEligibleTotal - discountPreviewRows.length, 0);

        return (
          <V2KitOfferCard
            key={kit.id}
            kit={kit}
            item={item}
            receivesDiscount={receivesDiscount}
            groupRows={groupRows}
            itemRows={itemRows}
            hiddenItemCount={hiddenItemCount}
            discountPreviewRows={discountPreviewRows}
            hiddenDiscountCount={hiddenDiscountCount}
            discountCatalogHref={discountCatalogHref}
            discountCatalogLabel={discountCatalogLabel}
          />
        );
      })}
      <p className={styles.offerDisclaimer}>{t('kitOfferDiscountDisclaimer')}</p>
    </div>
  );
};
