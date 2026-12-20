import { useCallback, useContext, useEffect, useMemo, useState, useEffectEvent, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox, Form, Input, Modal, Spin, Tag } from 'antd';
import { CloseOutlined, DeleteOutlined, HeartFilled, HeartOutlined, PhoneOutlined, UserOutlined } from '@ant-design/icons';
import { Telegram } from 'react-bootstrap-icons';
import moment, { type Moment } from 'moment';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import cn from 'classnames';
import axios from 'axios';
import { isEmpty, isNil } from 'lodash';
import type { CheckboxProps } from 'antd/lib';

import { locale } from '@/locales/pickers.locale.ru';
import { Helmet } from '@/components/Helmet';
import { isDeliveryWidgetScriptReady, useDeliveryWidgetScripts } from '@/components/delivery/DeliveryWidgetScripts';
import { useAppDispatch, useAppSelector } from '@/hooks/reduxHooks';
import { useUserLang } from '@/hooks/useUserLang';
import { MobileContext, SubmitContext } from '@/components/Context';
import { ImageHover } from '@/components/ImageHover';
import { removeMany, removeCartItem, replaceCart } from '@/slices/cartSlice';
import { addFavorites, removeFavorites, fetchConfirmCode, restoreSession } from '@/slices/userSlice';
import { createOrder, type OrderResponseInterface } from '@/slices/orderSlice';
import { toast } from '@/utilities/toast';
import { getHref } from '@/utilities/getHref';
import { newOrderPositionValidation, signupValidation } from '@/validations/validations';
import { axiosErrorHandler } from '@/utilities/axiosErrorHandler';
import { PICKUP_DISABLED_HOURS } from '@/constants/pickupDelivery';
import {
  YANDEX_DELIVERY_SHIPMENT_TERM_DAYS,
  YANDEX_DELIVERY_WIDGET_POINT_FILTER,
  DELIVERY_WIDGET_HEIGHT_FALLBACK_DESKTOP_PX,
  DELIVERY_WIDGET_HEIGHT_FALLBACK_MOBILE_PX,
  formatYandexWidgetDeliveryPrice,
  getDeliveryWidgetHeightPx,
  getYandexWidgetPhysicalDimsParams,
  resolveYandexSourcePlatformStationId,
} from '@shared/delivery-config';
import { isCalendarDayBlockedByPickupRanges } from '@/utilities/pickup/isCalendarDayBlockedByPickupRanges';
import { getYandexWidgetQuotedDeliveryPrice } from '@/utilities/delivery/getYandexWidgetQuotedDeliveryPrice';
import { scheduleYandexDeliveryClusterZoomPatch } from '@/utilities/delivery/patchYandexDeliveryClusterZoom';
import { scheduleYandexWidgetPointDetailInfoHide } from '@/utilities/delivery/hideYandexWidgetPointDetailInfo';
import { resetYandexDeliveryWidgetState } from '@/utilities/delivery/resetYandexDeliveryWidgetState';
import { routes } from '@/routes';
import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import { NotFoundContent } from '@/components/NotFoundContent';
import { getOrderPrice, getOrderDiscount } from '@/utilities/order/getOrderPrice';
import { calculateKitDiscount, chooseCheckoutDiscountSource, type KitQuoteLine, type KitRule } from '@/utilities/order/kitDiscount';
import {
  buildConfirmedCheckoutQuote,
  buildConfirmedQuoteSelectionBindingSignature,
  type ConfirmedCheckoutQuoteInterface,
} from '@/utilities/order/checkoutQuoteSnapshot';
import {
  aggregateCheckoutPublicPositionsByItemId,
  buildKitCartLinesFromCheckoutPublicPositions,
  buildKitQuoteFromCheckoutPublicPositions,
  calculateCatalogGoodsTotalRubFromCheckoutPositions,
  mapCheckoutPublicPositionsToCatalogOrderPositions,
  mapCheckoutPublicPositionsToOrderPositions,
} from '@/utilities/order/checkoutPublicPositions';
import { applyAuthoritativeCountsToCartItems } from '@/utilities/cart/applyAuthoritativeCountsToCartItems';
import type { AuthoritativeCheckoutItemTotalsInterface } from '@/utilities/order/checkoutPublicPositions';
import type { CheckoutPublicPositionInterface } from '@/utilities/order/checkoutPublicPositions';
import type { CheckoutPublicPromotionalInterface } from '@/utilities/promotional/projectCheckoutPublicPromotional';
import { buildCartKitGroups, countKitQuoteLineRegularPriceUnits } from '@/utilities/order/kitDisplayGrouping';
import { mapCartItemsToKitCartLines, resolveVariantDeliveryPrice } from '@/utilities/order/kitCheckout';
import { hasCheckoutPromotionalRequest } from '@/utilities/order/requiresStrictPromotionalValidation';
import { resolveCheckoutSettlement } from '@/utilities/order/resolveCheckoutSettlement';
import { CheckoutRecalculationReasonEnum } from '@server/types/order/enums/checkout.recalculation.reason.enum';
import { OrderDiscountSourceEnum } from '@server/types/order/enums/order.discount.source.enum';
import { DateTimeSplitField } from '@/components/forms/DateTimeSplitField';
import { MaskedInput } from '@/components/forms/MaskedInput';
import { ConfirmPhone } from '@/components/ConfirmPhone';
import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import { useCartItem } from '@/hooks/useCartItem';
import { V2KitDiscountCaption } from '@/themes/v2/components/cart/V2KitDiscountCaption';
import styles from '@/themes/v2/components/cart/V2CartPage.module.scss';
import type { PromotionalInterface, PromotionalResponseInterface } from '@/types/promotional/PromotionalInterface';
import type { CartItemInterface } from '@/types/cart/Cart';
import type { DeliveryCredentialsEntity } from '@server/db/entities/delivery.credentials.entity';
import type { CreateOrderInterface, OrderInterface } from '@/types/order/Order';
import type { UserSignupInterface } from '@/types/user/User';
import type { YandexDeliveryDataInterface } from '@server/types/delivery/yandex/yandex.delivery.interface';
import type { RussianPostDeliveryDataInterface } from '@server/types/delivery/russian.post.delivery.interface';
import type { OrderPositionInterface } from '@/types/order/OrderPosition';
import type { CDEKDeliveryDataType } from '@server/types/delivery/cdek/cdek-delivery.interface';

const YANDEX_MAPS_API_KEY = process.env.NEXT_PUBLIC_YANDEX_MAPS_API_KEY as string;

// ── Qty stepper inside the item row ──────────────────────────────────────────
const ItemQtyControl = ({
  itemId,
  cartRowId,
  effectiveCount,
}: {
  itemId: number;
  cartRowId: string;
  effectiveCount?: number;
}) => {
  const { inCart, quantityForControls, handleIncrement, handleDecrement } = useCartItem(itemId, {
    cartRowId,
    effectiveCount,
  });
  if (!inCart) return null;

  return (
    <div className={styles.qty}>
      <button className={styles.qtyBtn} type="button" onClick={handleDecrement}>−</button>
      <span className={styles.qtyVal}>{quantityForControls}</span>
      <button className={styles.qtyBtn} type="button" onClick={handleIncrement}>+</button>
    </div>
  );
};

// ── Cart item row ─────────────────────────────────────────────────────────────
const CartItemRow = ({
  item,
  lang,
  width,
  height,
  setCartList,
  kitLine,
  authoritativeRowTotals,
  showKitPricing = true,
  inKitBlock = false,
  kitBlockKitId,
  kitBlockKitName,
}: {
  item: CartItemInterface;
  lang: string;
  width: number;
  height: number;
  setCartList: React.Dispatch<React.SetStateAction<CartItemInterface[]>>;
  kitLine?: KitQuoteLine;
  authoritativeRowTotals?: AuthoritativeCheckoutItemTotalsInterface;
  showKitPricing?: boolean;
  inKitBlock?: boolean;
  kitBlockKitId?: number;
  kitBlockKitName?: string;
}) => {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.cart' });
  const { t: tPrice } = useTranslation('translation', { keyPrefix: 'modules.cardItem' });
  const dispatch = useAppDispatch();
  const { setIsSubmit } = useContext(SubmitContext);
  const { isMobile } = useContext(MobileContext);

  const { id: userId, favorites } = useAppSelector((state) => state.user);
  const inFavorites = favorites?.find((fav) => fav.id === item.item.id);

  const isDisabled = !!(item.item.deleted || item.item.outStock);
  const name = item.item.translations.find((translation) => translation.lang === lang)?.name ?? '';
  const groupName = item.item.group?.translations?.find((translation) => translation.lang === lang)?.name ?? '';
  const displayCount = authoritativeRowTotals?.count ?? item.count;
  const unitPrice = authoritativeRowTotals?.unitCatalogPayPrice ?? (item.item.price - item.item.discountPrice);
  const catalogTotal = unitPrice * displayCount;
  const pricingKitLine = showKitPricing ? kitLine : undefined;
  const totalPrice = authoritativeRowTotals?.payAmount ?? pricingKitLine?.payAmount ?? catalogTotal;
  const fullTotal = authoritativeRowTotals?.fullAmount ?? pricingKitLine?.fullAmount ?? item.item.price * displayCount;
  const kitDiscountParts = (pricingKitLine?.parts.filter(
    (part) => part.kitName && part.kitDiscountAmount > 0,
  ) ?? []);
  const regularPriceUnitCount = countKitQuoteLineRegularPriceUnits(pricingKitLine?.parts);
  const showRegularPriceCaption = regularPriceUnitCount > 0 && !isEmpty(kitDiscountParts);
  const showKitIncludeCaption = inKitBlock && kitBlockKitName && isEmpty(kitDiscountParts);

  const remove = () => {
    dispatch(removeCartItem(item.id));
    setCartList((state) => state.filter(({ id }) => id !== item.id));
  };

  const toggleFavorite = async () => {
    setIsSubmit(true);
    await dispatch(inFavorites ? removeFavorites(inFavorites.id) : addFavorites(item.item.id));
    setIsSubmit(false);
  };

  const handleCardClick = (e: React.MouseEvent) => {
    if (isDisabled) return;
    if ((e.target as HTMLElement).closest('a, button')) return;
    setCartList((prev) =>
      prev.some(({ id }) => id === item.id)
        ? prev.filter(({ id }) => id !== item.id)
        : [...prev, item],
    );
  };

  return (
    <div
      className={cn(styles.item, {
        [styles.itemDisabled]: isDisabled,
        [styles.itemInKitBlock]: inKitBlock,
      })}
      onClick={handleCardClick}
    >

      {/* col 1 — checkbox (desktop) */}
      <div className={styles.itemCheckbox}>
        <Checkbox value={item} {...(isDisabled ? { checked: false, disabled: true } : {})} />
      </div>

      {/* col 2 — image + checkbox overlay (mobile) */}
      <div className={styles.itemImageWrap}>
        <Link href={getHref(item.item)} className={styles.itemImage} tabIndex={-1}>
          <ImageHover
            height={height}
            width={width}
            imageAlt={name}
            style={{ borderRadius: 10, display: 'block' }}
            images={item.item?.images ?? []}
          />
        </Link>
        <div className={styles.itemCheckboxMobile}>
          <Checkbox value={item} {...(isDisabled ? { checked: false, disabled: true } : {})} />
        </div>
      </div>

      {/* col 3 — name + meta + mobile controls */}
      <div className={styles.itemInfo}>
        <div className={styles.itemInfoTop}>
          {groupName && <span className={styles.itemEyebrow}>{groupName}</span>}
          <div className={styles.itemNameRow}>
            <Link
              href={getHref(item.item)}
              className={cn(styles.itemName, { [styles.disabled]: isDisabled })}
            >
              {name}
            </Link>
            {item.item.outStock && <span className={cn(styles.badge, styles.outStock)}>{t('isAbsent', { date: '' }).replace(/\s*до\s*$/, '').trim()}</span>}
            {item.item.deleted  && <span className={cn(styles.badge, styles.deleted)}>{t('deleted')}</span>}
          </div>
          <span className={styles.itemPriceMobile}>
            {!isEmpty(kitDiscountParts) ? <span className={styles.kitOld}>{tPrice('price', { price: fullTotal })}</span> : null}
            <span className={styles.itemPriceMobileAmount}>{tPrice('price', { price: totalPrice })}</span>
            {isMobile
              ? kitDiscountParts.map((part) => (
                <span key={part.kitId} className={cn(styles.kitPriceMobilePercent, styles.kitCaptionPercent)}>
                  −{part.kitDiscountPercent}%
                </span>
              ))
              : null}
          </span>
          {kitDiscountParts.map((part, partIndex) => (
            <V2KitDiscountCaption
              key={`${part.kitId}-${partIndex}`}
              unitCount={part.count}
              lineCount={displayCount}
              kitName={part.kitName ?? ''}
              kitDiscountPercent={part.kitDiscountPercent ?? 0}
            />
          ))}
          {showRegularPriceCaption ? (
            <span className={styles.kitCaption}>{t('kitPartRegular', { count: regularPriceUnitCount })}</span>
          ) : null}
          {showKitIncludeCaption && (
            <span className={styles.kitCaption}>{t('kitIncludeInSet', { name: kitBlockKitName })}</span>
          )}
        </div>
        <div className={styles.itemMobileRow}>
          {!isDisabled && (
            <ItemQtyControl
              itemId={item.item.id}
              cartRowId={item.id}
              effectiveCount={authoritativeRowTotals?.count}
            />
          )}
          <button className={cn(styles.iconBtn, styles.danger)} type="button" onClick={remove} title={t('delete')}>
            <DeleteOutlined />
          </button>
          {userId && (
            <button
              className={cn(styles.iconBtn, { [styles.favActive]: !!inFavorites })}
              type="button"
              onClick={toggleFavorite}
              title={t('favorites')}
            >
              {inFavorites ? <HeartFilled /> : <HeartOutlined />}
            </button>
          )}
        </div>
      </div>

      {/* col 4 — price zone (desktop only) */}
      <div className={styles.itemPriceZone}>
        {displayCount > 1 && (
          <span className={styles.itemPriceUnit}>
            {tPrice('price', { price: unitPrice })} × {displayCount}
          </span>
        )}
        {!isEmpty(kitDiscountParts) ? <span className={styles.kitOld}>{tPrice('price', { price: fullTotal })}</span> : null}
        <span className={styles.itemPriceTotal}>{tPrice('price', { price: totalPrice })}</span>
      </div>

      {/* col 5 — qty stepper (desktop only) */}
      <div className={styles.itemQty}>
        {!isDisabled && (
          <ItemQtyControl
            itemId={item.item.id}
            cartRowId={item.id}
            effectiveCount={authoritativeRowTotals?.count}
          />
        )}
      </div>

      {/* col 6 — actions (desktop only) */}
      <div className={styles.itemActions}>
        <button className={cn(styles.iconBtn, styles.danger)} type="button" onClick={remove} title={t('delete')}>
          <DeleteOutlined />
        </button>
        {userId && (
          <button
            className={cn(styles.iconBtn, { [styles.favActive]: !!inFavorites })}
            type="button"
            onClick={toggleFavorite}
            title={t('favorites')}
          >
            {inFavorites ? <HeartFilled /> : <HeartOutlined />}
          </button>
        )}
      </div>

    </div>
  );
};

// ── Main page ─────────────────────────────────────────────────────────────────
export const V2CartPage = () => {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.cart' });
  const { t: tToast } = useTranslation('translation', { keyPrefix: 'toast' });
  const { t: tPrice } = useTranslation('translation', { keyPrefix: 'modules.cardItem' });
  const { t: tValidation } = useTranslation('translation', { keyPrefix: 'validation' });

  const router = useRouter();
  const dispatch = useAppDispatch();

  const lang = useUserLang();

  const { name, phone, key, token, loadingStatus: userLoadingStatus } = useAppSelector((state) => state.user);
  const { cart, loadingStatus: cartLoadingStatus } = useAppSelector((state) => state.cart);
  const { siteSettings } = useAppSelector((state) => state.app);
  const { pickup: pickupSettings } = siteSettings;

  const { setIsSubmit, isSubmit } = useContext(SubmitContext);
  const { isMobile } = useContext(MobileContext);

  const cdekWidgetRef = useRef<{ app: { mount: () => void } }>(null);
  const lastYandexWidgetDeliveryPriceRef = useRef<number | null>(null);

  const defaultDelivery: CreateOrderInterface['delivery'] = { price: 0, address: '' };

  const filteredCart = useMemo(() => cart.filter(({ item }) => !(item.deleted || item.outStock)), [cart]);
  const isWaitingForSession = userLoadingStatus === 'idle' || (!token && userLoadingStatus === 'loading');
  const isWaitingForCartFetch = Boolean(token) && (cartLoadingStatus === 'idle' || cartLoadingStatus === 'loading') && isEmpty(cart);
  const isCartRequestPending = isWaitingForSession || isWaitingForCartFetch;

  const [cartList, setCartList] = useState<CartItemInterface[]>(filteredCart);
  const setCartListEffect = useEffectEvent(setCartList);
  const hasAppliedDefaultCartSelection = useRef(false);

  /**
   * После первой загрузки корзины выбираем все доступные позиции (как при заходе с уже заполненным Redux).
   * Дальше пересобираем выбор по id товара: Checkbox.Group сравнивает value по ссылке.
   */
  useEffect(() => {
    setCartListEffect((previousCartList) => {
      if (isEmpty(previousCartList)) {
        if (!hasAppliedDefaultCartSelection.current && !isEmpty(filteredCart)) {
          hasAppliedDefaultCartSelection.current = true;
          return filteredCart;
        }
        return previousCartList;
      }
      hasAppliedDefaultCartSelection.current = true;
      const selectedItemIds = new Set(previousCartList.map((cartItem) => cartItem.item.id));
      return filteredCart.filter((cartItem) => selectedItemIds.has(cartItem.item.id));
    });
  }, [filteredCart]);

  const [promotional, setPromotional] = useState<PromotionalInterface>();
  const [kitRules, setKitRules] = useState<KitRule[]>([]);
  const [manualDiscountSource, setManualDiscountSource] = useState<OrderDiscountSourceEnum | null>(null);
  const [confirmedCheckoutQuote, setConfirmedCheckoutQuote] = useState<ConfirmedCheckoutQuoteInterface | null>(null);
  const [kitRulesRefreshKey, setKitRulesRefreshKey] = useState(0);
  const [isDeliveryQuoteBlocked, setIsDeliveryQuoteBlocked] = useState(false);
  const checkoutRequestIdRef = useRef<symbol | null>(null);
  const confirmedQuoteCheckoutBindingRef = useRef<string | null>(null);
  const confirmedCheckoutQuoteRef = useRef(confirmedCheckoutQuote);
  confirmedCheckoutQuoteRef.current = confirmedCheckoutQuote;
  const kitRulesRequestControllerRef = useRef<AbortController | null>(null);
  const cartItemIds = cart.map(({ item }) => item.id).join(',');

  /**
   * Подгружает компактные правила комплектов для корзины.
   * Пересчёт количества и галочек дальше идёт в браузере без нового запроса.
   */
  useEffect(() => {
    kitRulesRequestControllerRef.current?.abort();
    if (!cartItemIds) {
      setKitRules([]);
      return;
    }

    const controller = new AbortController();
    kitRulesRequestControllerRef.current = controller;

    axios.get<{ code: number; rules: KitRule[]; }>(routes.kit.findCalculationRules, {
      params: { itemIds: cartItemIds },
      signal: controller.signal,
    })
      .then(({ data }) => {
        if (data.code === 1) {
          setKitRules(data.rules ?? []);
        }
      })
      .catch((error) => {
        if (!axios.isCancel(error)) {
          axiosErrorHandler(error, tToast);
        }
      });

    return () => {
      controller.abort();
    };
  }, [cartItemIds, kitRulesRefreshKey, tToast]);

  const [deliveryServices, setDeliveryServices] = useState<Pick<DeliveryCredentialsEntity, 'translations' | 'type' | 'password'>[]>([]);
  const [deliveryType, setDeliveryType] = useState<DeliveryTypeEnum>();
  const [savedDeliveryPrice, setSavedDeliveryPrice] = useState<number | undefined>(undefined);
  const [isOpenDeliveryWidget, setIsOpenDeliveryWidget] = useState(false);
  const [isDeliveryModalLaidOut, setIsDeliveryModalLaidOut] = useState(false);
  const [deliveryWidgetHeightPx, setDeliveryWidgetHeightPx] = useState(
    () => (isMobile ? DELIVERY_WIDGET_HEIGHT_FALLBACK_MOBILE_PX : DELIVERY_WIDGET_HEIGHT_FALLBACK_DESKTOP_PX),
  );
  const [delivery, setDelivery] = useState(defaultDelivery);
  const [user, setUser] = useState<Pick<UserSignupInterface, 'name' | 'phone' | 'lang'>>({ name: '', phone: '', lang: lang as UserLangEnum });
  const [tempUser, setTempUser] = useState<Pick<UserSignupInterface, 'name' | 'phone' | 'lang'>>({ name: '', phone: '', lang: lang as UserLangEnum });
  const [isProcessConfirmed, setIsProcessConfirmed] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [hasMounted, setHasMounted] = useState(false);

  const deliveryWidgetScripts = useDeliveryWidgetScripts();
  const isDeliveryWidgetLoading = isOpenDeliveryWidget
    && Boolean(deliveryType)
    && !isDeliveryWidgetScriptReady(deliveryType, deliveryWidgetScripts);

  const setUserEffect = useEffectEvent(setUser);
  const setDeliveryEffect = useEffectEvent(setDelivery);
  const setPromotionalEffect = useEffectEvent(setPromotional);
  const setIsProcessConfirmedEffect = useEffectEvent(setIsProcessConfirmed);

  const deliveryList = useMemo(
    () => deliveryServices.map((service) => ({
      label: service.translations.find((translation) => translation.lang === lang)?.name,
      value: service.type,
    })),
    [lang, deliveryServices],
  );
  const yandexSourceStationId = useMemo(
    () => resolveYandexSourcePlatformStationId(
      deliveryServices.find(({ type }) => type === DeliveryTypeEnum.YANDEX_DELIVERY)?.password,
    ),
    [deliveryServices],
  );

  const positions = cartList.map(({ id, item, count }) => ({ id, price: item.price, discountPrice: item.discountPrice, count, item })) as unknown as OrderPositionInterface[];
  const getPreparedOrder = (items: OrderPositionInterface[], deliveryPrice: number, promo?: PromotionalInterface) => ({ positions: items, deliveryPrice, promotional: promo }) as OrderInterface;
  const kitQuote = useMemo(
    () => calculateKitDiscount(mapCartItemsToKitCartLines(cartList), kitRules),
    [cartList, kitRules],
  );
  const kitPositions = kitQuote.lines.flatMap((line) => line.parts.map((part, partIndex) => ({
    id: line.itemId * 100 + partIndex,
    price: part.price,
    discountPrice: part.discountPrice,
    count: part.count,
    item: { id: line.itemId },
  }))) as unknown as OrderPositionInterface[];

  const countCart = cart.reduce((acc, ci) => acc + ci.count, 0);
  const priceForFreeDelivery = 10000;
  const catalogGoodsTotal = getOrderPrice(getPreparedOrder(positions, 0));
  const kitGoodsTotal = getOrderPrice(getPreparedOrder(kitPositions, 0));
  const promotionalGoodsTotal = getOrderPrice(getPreparedOrder(positions, 0, promotional));
  const quotedDeliveryPriceForVariants = savedDeliveryPrice ?? 0;
  const kitDeliveryPrice = resolveVariantDeliveryPrice(kitGoodsTotal, deliveryType, quotedDeliveryPriceForVariants, false, priceForFreeDelivery);
  const promotionalDeliveryPrice = resolveVariantDeliveryPrice(promotionalGoodsTotal, deliveryType, quotedDeliveryPriceForVariants, !!promotional?.freeDelivery, priceForFreeDelivery);
  const catalogDeliveryPrice = resolveVariantDeliveryPrice(catalogGoodsTotal, deliveryType, quotedDeliveryPriceForVariants, false, priceForFreeDelivery);
  const catalogPayable = getOrderPrice(getPreparedOrder(positions, catalogDeliveryPrice));
  const kitPayable = kitQuote.discounts.length ? getOrderPrice(getPreparedOrder(kitPositions, kitDeliveryPrice)) : null;
  const promotionalPayable = promotional ? getOrderPrice(getPreparedOrder(positions, promotionalDeliveryPrice, promotional)) : null;
  const localDiscountSource = chooseCheckoutDiscountSource(kitPayable, promotionalPayable, manualDiscountSource);
  const hasConfirmedCheckoutQuote = confirmedCheckoutQuote !== null;
  const checkoutDiscountSource = hasConfirmedCheckoutQuote
    ? confirmedCheckoutQuote.discountSource
    : localDiscountSource;
  const selectedCheckoutPositions = checkoutDiscountSource === OrderDiscountSourceEnum.KIT && kitPayable !== null
    ? kitPositions
    : positions;
  const selectedCheckoutPromotional = hasConfirmedCheckoutQuote
    ? confirmedCheckoutQuote.promotional ?? undefined
    : checkoutDiscountSource === OrderDiscountSourceEnum.KIT
      ? undefined
      : promotional;
  const localCheckoutSettlement = useMemo(() => resolveCheckoutSettlement({
    positions: selectedCheckoutPositions,
    deliveryType,
    quotedDeliveryPrice: deliveryType === DeliveryTypeEnum.PICKUP ? undefined : savedDeliveryPrice,
    promotional: selectedCheckoutPromotional as PromotionalInterface | undefined,
  }), [selectedCheckoutPositions, deliveryType, savedDeliveryPrice, selectedCheckoutPromotional]);
  const checkoutSettlement = hasConfirmedCheckoutQuote
    ? {
      ...confirmedCheckoutQuote.expectedTotals,
      deliveryPriceRub: confirmedCheckoutQuote.expectedTotals.deliveryKopecks / 100,
      quoteRequired: false,
    }
    : localCheckoutSettlement;
  const checkoutPayable = checkoutSettlement.payableKopecks / 100;
  const authoritativeOrderPositions = useMemo(() => {
    if (!confirmedCheckoutQuote?.checkoutPositions?.length) {
      return null;
    }

    return mapCheckoutPublicPositionsToOrderPositions(confirmedCheckoutQuote.checkoutPositions);
  }, [confirmedCheckoutQuote]);
  const authoritativeItemTotals = useMemo(() => {
    if (!confirmedCheckoutQuote?.checkoutPositions?.length) {
      return null;
    }

    return aggregateCheckoutPublicPositionsByItemId(confirmedCheckoutQuote.checkoutPositions);
  }, [confirmedCheckoutQuote]);
  const effectiveKitQuote = useMemo(() => {
    if (
      confirmedCheckoutQuote?.checkoutPositions?.length
      && confirmedCheckoutQuote.discountSource === OrderDiscountSourceEnum.KIT
    ) {
      return buildKitQuoteFromCheckoutPublicPositions(confirmedCheckoutQuote.checkoutPositions);
    }

    return kitQuote;
  }, [confirmedCheckoutQuote, kitQuote]);
  const promotionalDiscountAmount = useMemo(() => {
    const orderPositions = authoritativeOrderPositions ?? positions;
    const deliveryPriceForPromotionalDiscount = hasConfirmedCheckoutQuote
      ? checkoutSettlement.deliveryPriceRub
      : promotionalDeliveryPrice;
    const waivedDeliveryRub = promotional?.freeDelivery
      ? (savedDeliveryPrice ?? deliveryPriceForPromotionalDiscount)
      : 0;

    if (promotional?.freeDelivery && promotional.buyTwoGetOne) {
      return waivedDeliveryRub + getOrderDiscount(getPreparedOrder(orderPositions, deliveryPriceForPromotionalDiscount, promotional));
    }

    if (promotional?.freeDelivery) {
      return waivedDeliveryRub;
    }

    return getOrderDiscount(getPreparedOrder(orderPositions, deliveryPriceForPromotionalDiscount, promotional));
  }, [
    authoritativeOrderPositions,
    checkoutSettlement.deliveryPriceRub,
    hasConfirmedCheckoutQuote,
    positions,
    promotional,
    promotionalDeliveryPrice,
    savedDeliveryPrice,
  ]);
  const cartKitLayout = useMemo(() => {
    if (isEmpty(effectiveKitQuote.discounts)) {
      return { groups: [], rest: cart };
    }

    return buildCartKitGroups(cart, cartList, effectiveKitQuote, kitRules);
  }, [cart, cartList, effectiveKitQuote, kitRules]);
  const showKitPricing = hasConfirmedCheckoutQuote
    ? confirmedCheckoutQuote.discountSource === OrderDiscountSourceEnum.KIT
    : checkoutDiscountSource === OrderDiscountSourceEnum.KIT;
  const selectedDeliveryPrice = hasConfirmedCheckoutQuote
    ? checkoutSettlement.deliveryPriceRub
    : checkoutDiscountSource === OrderDiscountSourceEnum.KIT
      ? kitDeliveryPrice
      : checkoutDiscountSource === OrderDiscountSourceEnum.PROMOTIONAL
        ? promotionalDeliveryPrice
        : resolveVariantDeliveryPrice(promotionalGoodsTotal, deliveryType, quotedDeliveryPriceForVariants, !!promotional?.freeDelivery, priceForFreeDelivery);
  const selectedVariantGoodsTotal = hasConfirmedCheckoutQuote
    ? checkoutSettlement.goodsKopecks / 100
    : checkoutDiscountSource === OrderDiscountSourceEnum.KIT
      ? kitGoodsTotal
      : checkoutDiscountSource === OrderDiscountSourceEnum.PROMOTIONAL
        ? promotionalGoodsTotal
        : catalogGoodsTotal;
  const isSelectedVariantFreeDelivery = Boolean(selectedCheckoutPromotional?.freeDelivery)
    || selectedVariantGoodsTotal >= priceForFreeDelivery;
  const price = hasConfirmedCheckoutQuote && confirmedCheckoutQuote.checkoutPositions?.length
    ? calculateCatalogGoodsTotalRubFromCheckoutPositions(confirmedCheckoutQuote.checkoutPositions)
    : catalogGoodsTotal;
  const count = confirmedCheckoutQuote?.checkoutPositions?.length
    ? cartList.reduce((acc, cartItem) => (
      acc + (authoritativeItemTotals?.get(cartItem.item.id)?.count ?? cartItem.count)
    ), 0)
    : cartList.reduce((acc, cartItem) => acc + cartItem.count, 0);
  const comparableDiscountOptionPayables = useMemo(() => {
    const quotedDeliveryPriceForCompare = deliveryType === DeliveryTypeEnum.PICKUP
      ? undefined
      : savedDeliveryPrice;

    if (!hasConfirmedCheckoutQuote || !confirmedCheckoutQuote.checkoutPositions?.length) {
      const localCatalogSettlement = resolveCheckoutSettlement({
        positions,
        deliveryType,
        quotedDeliveryPrice: quotedDeliveryPriceForCompare,
        priceForFreeDeliveryRub: priceForFreeDelivery,
      });
      const localKitSettlement = resolveCheckoutSettlement({
        positions: kitPositions,
        deliveryType,
        quotedDeliveryPrice: quotedDeliveryPriceForCompare,
        priceForFreeDeliveryRub: priceForFreeDelivery,
      });
      const localPromotionalSettlement = resolveCheckoutSettlement({
        positions,
        deliveryType,
        quotedDeliveryPrice: quotedDeliveryPriceForCompare,
        promotional,
        priceForFreeDeliveryRub: priceForFreeDelivery,
      });
      const hasKitDiscounts = !isEmpty(kitQuote.discounts);
      const catalogComparePayableRub = localCatalogSettlement.quoteRequired
        ? null
        : localCatalogSettlement.payableKopecks / 100;
      const kitOptionPayableRub = !hasKitDiscounts || localKitSettlement.quoteRequired
        ? null
        : localKitSettlement.payableKopecks / 100;
      const promotionalOptionPayableRub = !promotional || localPromotionalSettlement.quoteRequired
        ? null
        : localPromotionalSettlement.payableKopecks / 100;

      return {
        kitOptionPayable: kitOptionPayableRub,
        kitOptionDiscountAmount: catalogComparePayableRub !== null && kitOptionPayableRub !== null
          ? Math.max(0, catalogComparePayableRub - kitOptionPayableRub)
          : null,
        kitOptionQuoteRequired: hasKitDiscounts && localKitSettlement.quoteRequired,
        promotionalOptionPayable: promotionalOptionPayableRub,
        promotionalOptionDiscountAmount: catalogComparePayableRub !== null && promotionalOptionPayableRub !== null
          ? Math.max(0, catalogComparePayableRub - promotionalOptionPayableRub)
          : null,
        promotionalOptionQuoteRequired: Boolean(promotional) && localPromotionalSettlement.quoteRequired,
      };
    }

    const catalogPositions = mapCheckoutPublicPositionsToCatalogOrderPositions(
      confirmedCheckoutQuote.checkoutPositions,
    );
    const compareKitCartLines = buildKitCartLinesFromCheckoutPublicPositions(
      confirmedCheckoutQuote.checkoutPositions,
      cart,
    );
    const compareKitQuote = calculateKitDiscount(compareKitCartLines, kitRules);
    const compareKitPositions = compareKitQuote.lines.flatMap((line) => line.parts.map((part, partIndex) => ({
      id: line.itemId * 100 + partIndex,
      price: part.price,
      discountPrice: part.discountPrice,
      count: part.count,
      item: { id: line.itemId },
    }))) as unknown as OrderPositionInterface[];
    const compareCatalogSettlement = resolveCheckoutSettlement({
      positions: catalogPositions,
      deliveryType,
      quotedDeliveryPrice: quotedDeliveryPriceForCompare,
      priceForFreeDeliveryRub: priceForFreeDelivery,
    });
    const compareKitSettlement = resolveCheckoutSettlement({
      positions: compareKitPositions,
      deliveryType,
      quotedDeliveryPrice: quotedDeliveryPriceForCompare,
      priceForFreeDeliveryRub: priceForFreeDelivery,
    });
    const hasCompareKitDiscounts = !isEmpty(compareKitQuote.discounts);
    const catalogComparePayableRub = compareCatalogSettlement.quoteRequired
      ? null
      : compareCatalogSettlement.payableKopecks / 100;
    const compareKitPayable = !hasCompareKitDiscounts || compareKitSettlement.quoteRequired
      ? null
      : compareKitSettlement.payableKopecks / 100;
    const comparePromotionalSettlement = resolveCheckoutSettlement({
      positions: catalogPositions,
      deliveryType,
      quotedDeliveryPrice: quotedDeliveryPriceForCompare,
      promotional,
      priceForFreeDeliveryRub: priceForFreeDelivery,
    });
    const comparePromotionalPayable = !promotional || comparePromotionalSettlement.quoteRequired
      ? null
      : comparePromotionalSettlement.payableKopecks / 100;
    const confirmedDiscountSource = confirmedCheckoutQuote.discountSource;
    const isConfirmedKit = confirmedDiscountSource === OrderDiscountSourceEnum.KIT;
    const isConfirmedPromotional = confirmedDiscountSource === OrderDiscountSourceEnum.PROMOTIONAL;

    const kitOptionPayableRub = isConfirmedKit
      ? checkoutPayable
      : compareKitPayable;
    const promotionalOptionPayableRub = isConfirmedPromotional
      ? checkoutPayable
      : comparePromotionalPayable;

    return {
      kitOptionPayable: kitOptionPayableRub,
      kitOptionDiscountAmount: catalogComparePayableRub !== null && kitOptionPayableRub !== null
        ? Math.max(0, catalogComparePayableRub - kitOptionPayableRub)
        : null,
      kitOptionQuoteRequired: isConfirmedKit
        ? false
        : hasCompareKitDiscounts && compareKitSettlement.quoteRequired,
      promotionalOptionPayable: promotionalOptionPayableRub,
      promotionalOptionDiscountAmount: catalogComparePayableRub !== null && promotionalOptionPayableRub !== null
        ? Math.max(0, catalogComparePayableRub - promotionalOptionPayableRub)
        : null,
      promotionalOptionQuoteRequired: isConfirmedPromotional
        ? false
        : Boolean(promotional) && comparePromotionalSettlement.quoteRequired,
    };
  }, [
    cart,
    checkoutPayable,
    confirmedCheckoutQuote,
    deliveryType,
    hasConfirmedCheckoutQuote,
    kitPositions,
    kitQuote.discounts,
    kitRules,
    positions,
    priceForFreeDelivery,
    promotional,
    savedDeliveryPrice,
  ]);
  const {
    kitOptionPayable,
    kitOptionDiscountAmount,
    kitOptionQuoteRequired,
    promotionalOptionPayable,
    promotionalOptionDiscountAmount,
    promotionalOptionQuoteRequired,
  } = comparableDiscountOptionPayables;
  const canCompareKitOption = kitOptionPayable !== null && !kitOptionQuoteRequired;
  const canComparePromotionalOption = promotionalOptionPayable !== null && !promotionalOptionQuoteRequired;

  const width = isMobile ? 80 : 100;
  const height = Math.round(width * 1.3);
  const isFull = cartList.length === filteredCart.length;
  const indeterminate = cartList.length > 0 && cartList.length < filteredCart.length;

  const deliveryWidgetHeightStyle = `${deliveryWidgetHeightPx}px`;

  /**
   * После открытия модалки фиксируем высоту в px (DOM и createWidget должны совпадать)
   * @param open - модалка открыта после transition
   */
  const handleDeliveryModalAfterOpenChange = (open: boolean) => {
    if (open) {
      setDeliveryWidgetHeightPx(getDeliveryWidgetHeightPx(Boolean(isMobile)));
      setIsDeliveryModalLaidOut(true);
      return;
    }
    setIsDeliveryModalLaidOut(false);
  };

  const [form] = Form.useForm();

  const onCheckAllChange: CheckboxProps['onChange'] = ({ target }) => {
    setCartList(target.checked ? filteredCart : []);
  };

  const onPromotional = async () => {
    try {
      const value = form.getFieldValue('promotional');
      if (!value) return;
      setIsSubmit(true);
      const { data } = await axios.get<PromotionalResponseInterface>(routes.promotional.findOneByName, { params: { name: value, cartIds: cartList.map(({ id }) => id) } });
      if (data.code === 1) {
        setConfirmedCheckoutQuote(null);
        setPromotional(data.promotional);
        if (data.promotional.freeDelivery) {
          setDelivery((state) => ({ ...state, price: 0 }));
        }
        toast(tToast('addPromotionalSuccess', { name: data.promotional.name }), 'success');
      } else if ([2, 3, 4, 5, 6].includes(data.code)) {
        const map: Record<number, string> = {
          2: 'promotionalNotExist',
          3: 'promotionalExpired',
          4: 'promotionalConditionsNotMet',
          5: 'promotionalUsersNotMet',
          6: 'promotionalAlreadyUsed',
        };
        form.setFields([{ name: 'promotional', errors: [tValidation(map[data.code])] }]);
      }
      setIsSubmit(false);
    } catch (e) {
      axiosErrorHandler(e, tToast, setIsSubmit);
    }
  };

  const openYandexDeliveryWidget = (items: CartItemInterface[], widgetHeightPx: number) => {
    lastYandexWidgetDeliveryPriceRef.current = null;
    resetYandexDeliveryWidgetState();
    window.YaDelivery.createWidget({
      containerId: 'delivery-widget',
      params: {
        city: 'Москва',
        size: { height: `${widgetHeightPx}px`, width: '100%' },
        source_platform_station: yandexSourceStationId,
        ...getYandexWidgetPhysicalDimsParams(items),
        delivery_price: (price: number) => {
          if (price > 0) {
            lastYandexWidgetDeliveryPriceRef.current = price;
          }
          return formatYandexWidgetDeliveryPrice(price);
        },
        delivery_term: YANDEX_DELIVERY_SHIPMENT_TERM_DAYS,
        show_select_button: true,
        filter: YANDEX_DELIVERY_WIDGET_POINT_FILTER,
      },
    });
    scheduleYandexDeliveryClusterZoomPatch();
    scheduleYandexWidgetPointDetailInfoHide();
  };

  const openRussianPostDeliveryWidget = (items: CartItemInterface[]) => {
    window.ecomStartWidget({
      id: 55091,
      weight: items.length * 200,
      sumoc: selectedVariantGoodsTotal,
      callbackFunction: (result: RussianPostDeliveryDataInterface) => {
        setSavedDeliveryPrice(result.cashOfDelivery / 100);
        setDelivery({
          price: isSelectedVariantFreeDelivery ? 0 : result.cashOfDelivery / 100,
          address: `${result.cityTo}, ${result.addressTo}`,
          type: deliveryType,
          index: result.indexTo,
          mailType: result.mailType,
        });
        setIsOpenDeliveryWidget(false);
      },
      containerId: 'ecom-widget',
    });
  };

  const openCDEKDeliveryWidget = (items: CartItemInterface[]) => {
    if (cdekWidgetRef?.current) {
      cdekWidgetRef.current.app.mount();
    } else {
      cdekWidgetRef.current = new window.CDEKWidget({
        from: 'Москва',
        apiKey: YANDEX_MAPS_API_KEY,
        canChoose: true,
        servicePath: routes.integration.cdek.root,
        hideFilters: { have_cashless: true, have_cash: true, is_dressing_room: true, type: false },
        goods: items.map(() => ({ width: 20, height: 20, length: 20, weight: 50 })),
        debug: false,
        defaultLocation: 'Москва',
        currency: 'RUB',
        lang: lang === UserLangEnum.EN ? 'eng' : 'rus',
        hideDeliveryOptions: { office: false, door: true },
        tariffs: { office: [136, 234, 291, 510, 368, 378, 185, 498, 2485], pickup: [136, 234, 291, 510, 368, 378, 185, 498, 2485] },
        popup: false,
        onChoose: (...params: CDEKDeliveryDataType) => {
          const [type, rate, address] = params;
          let compoundAddress = '';
          let code: string | undefined;

          if (type === 'office') {
            compoundAddress = [address.city, address.address].filter(Boolean).join(', ').trim();
            code = address.code;
          } else {
            compoundAddress = address.formatted;
          }

          setSavedDeliveryPrice(rate.delivery_sum);
          setDelivery({
            price: isSelectedVariantFreeDelivery ? 0 : rate.delivery_sum,
            address: compoundAddress,
            type: deliveryType,
            cdekType: type,
            tariffName: rate.tariff_name,
            tariffDescription: rate.tariff_description,
            tariffCode: rate.tariff_code,
            deliveryFrom: rate.delivery_date_range?.min,
            deliveryTo: rate.delivery_date_range?.max,
            countryCode: address.country_code,
            platformStationTo: code,
            index: address.postal_code,
          });
          setIsOpenDeliveryWidget(false);
        },
      });
    }
  };

  const resetPVZ = () => {
    setDelivery(defaultDelivery);
    setSavedDeliveryPrice(undefined);
    setDeliveryType(undefined);
    form.setFieldsValue({ deliveryDateTime: undefined, telegramNickname: '' });
  };

  useEffect(() => {
    const activeConfirmedCheckoutQuote = confirmedCheckoutQuoteRef.current;
    const deliveryBinding = {
      deliveryType,
      savedDeliveryPrice,
      deliveryAddress: delivery.address,
    };
    const currentCheckoutBinding = buildConfirmedQuoteSelectionBindingSignature(cartList, deliveryBinding);

    if (
      activeConfirmedCheckoutQuote
      && confirmedQuoteCheckoutBindingRef.current
      && currentCheckoutBinding === confirmedQuoteCheckoutBindingRef.current
    ) {
      return;
    }

    if (activeConfirmedCheckoutQuote) {
      confirmedQuoteCheckoutBindingRef.current = null;
      setConfirmedCheckoutQuote(null);
      setIsDeliveryQuoteBlocked(false);
    }

    checkoutRequestIdRef.current = null;
  }, [cartList, delivery.address, deliveryType, savedDeliveryPrice]);

  useEffect(() => {
    checkoutRequestIdRef.current = null;
  }, [manualDiscountSource, promotional]);

  useEffect(() => {
    if (savedDeliveryPrice !== undefined) {
      setIsDeliveryQuoteBlocked(false);
    }
  }, [savedDeliveryPrice]);

  const onFinish = async (values: Pick<UserSignupInterface, 'name' | 'phone' | 'lang'> & { comment: string; telegramNickname?: string; delivery?: { deliveryDateTime?: Moment }; }) => {
    setIsSubmit(true);
    if (!delivery.address) {
      toast(tValidation('notSelectedPVZ'), 'error');
      setIsSubmit(false);
      return;
    }
    const deliveryPayload: CreateOrderInterface['delivery'] = {
      ...(deliveryType === DeliveryTypeEnum.PICKUP
        ? {
          ...delivery,
          telegramNickname: values.telegramNickname ?? '',
          deliveryDateTime: values.delivery?.deliveryDateTime?.toISOString?.(),
        }
        : delivery),
      ...(deliveryType !== DeliveryTypeEnum.PICKUP && savedDeliveryPrice !== undefined
        ? { quotedPrice: savedDeliveryPrice }
        : {}),
    };

    if (!name && !user.phone) {
      const { payload: { code } } = await dispatch(fetchConfirmCode({
        phone: values.phone,
        key,
        forGuestOrderPhoneVerification: true,
      })) as { payload: { code: number; } };
      if (code === 1) {
        setIsProcessConfirmed(true);
        setTempUser({ name: values.name, phone: values.phone, lang: lang as UserLangEnum });
      }
      if (code === 4) {
        toast(tToast('timeNotOverForSms'), 'error');
      }
    } else {
      const checkoutRequestId = Symbol();
      checkoutRequestIdRef.current = checkoutRequestId;
      const previousPayable = checkoutPayable;
      const orderDiscountSource = hasConfirmedCheckoutQuote
        ? confirmedCheckoutQuote.discountSource
        : localDiscountSource;
      const orderExpectedTotals = hasConfirmedCheckoutQuote
        ? confirmedCheckoutQuote.expectedTotals
        : {
          payableKopecks: localCheckoutSettlement.payableKopecks,
          goodsKopecks: localCheckoutSettlement.goodsKopecks,
          deliveryKopecks: localCheckoutSettlement.deliveryKopecks,
        };
      const orderPromotional = hasConfirmedCheckoutQuote
        ? (confirmedCheckoutQuote.promotional ?? promotional)
        : promotional;
      const promotionalForRequest = hasCheckoutPromotionalRequest(orderPromotional)
        ? (orderPromotional as PromotionalInterface)
        : undefined;
      const { payload } = await dispatch(createOrder({
        cart: cartList,
        promotional: promotionalForRequest,
        discountSource: orderDiscountSource === null
          ? undefined
          : orderDiscountSource ?? undefined,
        delivery: deliveryPayload,
        comment: values.comment,
        user: { name: name || values.name, phone: phone || values.phone, lang: lang || values.lang },
        expectedTotals: orderExpectedTotals,
      })) as { payload: OrderResponseInterface & {
        url?: string;
        reason?: string;
        expectedTotals?: typeof orderExpectedTotals;
        discountSource?: OrderDiscountSourceEnum | null;
        promotional?: CheckoutPublicPromotionalInterface | null;
        checkoutPositions?: CheckoutPublicPositionInterface[];
      }; };

      const { code, url } = payload;
      const isStaleCheckoutRequest = checkoutRequestIdRef.current !== checkoutRequestId;

      if (isStaleCheckoutRequest && !(code === 1 && url)) {
        setIsSubmit(false);
        return;
      }

      if (code === 3 && payload.expectedTotals) {
        if (payload.reason === CheckoutRecalculationReasonEnum.DELIVERY_QUOTE_REQUIRED) {
          toast(t('deliveryQuoteRequired'), 'error');
          setIsDeliveryQuoteBlocked(true);
          setSavedDeliveryPrice(undefined);
          setIsSubmit(false);
          return;
        }

        if (!isStaleCheckoutRequest) {
          const payable = payload.expectedTotals.payableKopecks / 100;
          toast(t('checkoutTotalsChanged', {
            payable: tPrice('price', { price: payable }),
            previous: tPrice('price', { price: previousPayable }),
          }), 'error');
          const authoritativeTotalsByItemId = payload.checkoutPositions?.length
            ? aggregateCheckoutPublicPositionsByItemId(payload.checkoutPositions)
            : null;
          const hasAuthoritativeCountDrift = Boolean(authoritativeTotalsByItemId)
            && cartList.some((cartItem) => {
              const authoritativeTotals = authoritativeTotalsByItemId?.get(cartItem.item.id);

              return authoritativeTotals && authoritativeTotals.count !== cartItem.count;
            });

          const nextCartList = hasAuthoritativeCountDrift && authoritativeTotalsByItemId
            ? cartList.map((cartItem) => {
              const authoritativeTotals = authoritativeTotalsByItemId.get(cartItem.item.id);

              if (!authoritativeTotals || authoritativeTotals.count === cartItem.count) {
                return cartItem;
              }

              return {
                ...cartItem,
                count: authoritativeTotals.count,
              };
            })
            : cartList;

          if (authoritativeTotalsByItemId && hasAuthoritativeCountDrift) {
            const syncedCart = applyAuthoritativeCountsToCartItems(cart, cartList, authoritativeTotalsByItemId);

            dispatch(replaceCart(syncedCart));
            const cartStorageKey = process.env.NEXT_PUBLIC_CART_STORAGE_KEY ?? '';

            if (cartStorageKey && syncedCart.some((cartItem) => isNil(cartItem.user?.id))) {
              window.localStorage.setItem(cartStorageKey, JSON.stringify(syncedCart));
            }

            setCartList(nextCartList);
          }

          const deliveryBinding = {
            deliveryType,
            savedDeliveryPrice,
            deliveryAddress: delivery.address,
          };

          confirmedQuoteCheckoutBindingRef.current = buildConfirmedQuoteSelectionBindingSignature(
            nextCartList,
            deliveryBinding,
          );

          setConfirmedCheckoutQuote(buildConfirmedCheckoutQuote(
            payload.discountSource ?? null,
            payload.expectedTotals,
            payload.promotional,
            payload.checkoutPositions,
          ));
          setKitRulesRefreshKey((previousKey) => previousKey + 1);
          setManualDiscountSource(payload.discountSource ?? null);
          setIsDeliveryQuoteBlocked(false);

          if (payload.discountSource === OrderDiscountSourceEnum.PROMOTIONAL && payload.promotional) {
            setPromotional(payload.promotional as PromotionalInterface);
            form.setFieldValue('promotional', payload.promotional.name);
          }

          if (!payload.discountSource && !payload.promotional) {
            setPromotional(undefined);
            form.setFieldValue('promotional', undefined);
          }
        }

        setIsSubmit(false);
        return;
      }

      setConfirmedCheckoutQuote(null);

      if (code === 1 && url) {
        const ids = cartList.map(({ id }) => id);
        setPromotional(undefined);
        form.setFieldValue('promotional', undefined);
        resetPVZ();
        form.resetFields();
        dispatch(removeMany(ids));
        setCartList(cartList.filter(({ id }) => !ids.includes(id)));
        await dispatch(restoreSession());
        router.push(url);
        toast(tToast('orderCreateSuccess'), 'success');
      }
    }
    setIsSubmit(false);
  };

  const pickupAddressLine = useMemo(
    () => (isEmpty(pickupSettings.locationLabel?.trim())
      ? t('pickupAddress')
      : pickupSettings.locationLabel.trim()),
    [pickupSettings.locationLabel, t],
  );

  const pickupCalendarDisabledDate = useCallback((current: Moment | null) => {
    if (!current) {
      return false;
    }
    if (current.isBefore(moment().startOf('day'), 'day')) {
      return true;
    }
    return isCalendarDayBlockedByPickupRanges(current, pickupSettings.blockedDateRanges);
  }, [pickupSettings.blockedDateRanges]);

  const onDeliveryTypeChange = (value: DeliveryTypeEnum) => {
    resetPVZ();
    setDeliveryType(value);
    if (value === DeliveryTypeEnum.PICKUP) {
      setDelivery({ type: DeliveryTypeEnum.PICKUP, price: 0, address: pickupAddressLine });
    }
  };

  const promotionalValue = Form.useWatch('promotional', form);
  const deliveryDateTimeValue = Form.useWatch(['delivery', 'deliveryDateTime'], form);
  const isPersonalDataConsent = Form.useWatch('personalDataConsent', form);
  const selectPromotionField = !!promotionalValue;

  const checkoutGoodsTotalRub = checkoutSettlement.goodsKopecks / 100;
  const isDeliveryQuoteMissing = deliveryType !== DeliveryTypeEnum.PICKUP
    && deliveryType !== undefined
    && (isDeliveryQuoteBlocked || checkoutSettlement.quoteRequired);
  const isDeliveryFree = !isDeliveryQuoteMissing && selectedDeliveryPrice === 0 && (
    deliveryType === DeliveryTypeEnum.PICKUP
    || checkoutGoodsTotalRub >= priceForFreeDelivery
    || !!selectedCheckoutPromotional?.freeDelivery
  );
  const deliveryPriceLabel = isDeliveryQuoteMissing
    ? t('deliveryPriceUnknown')
    : (isDeliveryFree ? t('free') : tPrice('price', { price: selectedDeliveryPrice }));
  const totalPrice = checkoutPayable;
  const isDeliveryQuoteBlockedForCheckout = isDeliveryQuoteBlocked && checkoutSettlement.quoteRequired;
  const isSubmitDisabled = !filteredCart.length
    || !delivery.address
    || !isPersonalDataConsent
    || !count
    || isSubmit
    || isDeliveryQuoteMissing
    || isDeliveryQuoteBlockedForCheckout
    || (deliveryType === DeliveryTypeEnum.PICKUP && !deliveryDateTimeValue);
  const isPromotionalInputDisabled = !hasMounted
    || !filteredCart.length
    || !delivery.address
    || (deliveryType === DeliveryTypeEnum.PICKUP && !deliveryDateTimeValue);

  useEffect(() => {
    setHasMounted(true);
  }, []);

  useEffect(() => {
    if (!checkoutSettlement.quoteRequired) {
      setIsDeliveryQuoteBlocked(false);
    }
  }, [checkoutSettlement.quoteRequired]);

  useEffect(() => {
    axios.get<{ code: number; deliveryList: DeliveryCredentialsEntity[] }>(routes.delivery.findMany)
      .then(({ data }) => setDeliveryServices(data.deliveryList))
      .catch((e) => axiosErrorHandler(e, tToast));
  }, []);

  useEffect(() => {
    const handlePointSelected = (data: Event) => {
      onYandexPointSelected(data as CustomEvent<YandexDeliveryDataInterface>);
    };
    document.addEventListener('YaNddWidgetPointSelected', handlePointSelected);
    return () => document.removeEventListener('YaNddWidgetPointSelected', handlePointSelected);
  }, []);

  const onYandexPointSelected = useEffectEvent((data: CustomEvent<YandexDeliveryDataInterface>) => {
    const { detail } = data;
    const quotedDeliveryPrice = getYandexWidgetQuotedDeliveryPrice(
      detail.id,
      lastYandexWidgetDeliveryPriceRef.current,
    );
    const isSelectedDeliveryFree = isSelectedVariantFreeDelivery;
    setSavedDeliveryPrice(quotedDeliveryPrice);
    setDelivery({
      price: isSelectedDeliveryFree ? 0 : quotedDeliveryPrice,
      address: `${detail.address.locality}, ${detail.address.street}, ${detail.address.house}`,
      type: deliveryType,
    });
    setIsOpenDeliveryWidget(false);
  });

  useEffect(() => {
    if (!isOpenDeliveryWidget || !isDeliveryModalLaidOut || !deliveryType) {
      return;
    }

    if (isDeliveryWidgetLoading) {
      return;
    }

    if (!isDeliveryWidgetScriptReady(deliveryType, deliveryWidgetScripts)) {
      return;
    }

    switch (deliveryType) {
    case DeliveryTypeEnum.YANDEX_DELIVERY:
      openYandexDeliveryWidget(cartList, deliveryWidgetHeightPx);
      break;
    case DeliveryTypeEnum.RUSSIAN_POST:
      openRussianPostDeliveryWidget(cartList);
      break;
    case DeliveryTypeEnum.CDEK:
      openCDEKDeliveryWidget(cartList);
      break;
    }
  }, [isOpenDeliveryWidget, isDeliveryModalLaidOut, deliveryType, deliveryWidgetScripts, deliveryWidgetHeightPx, isDeliveryWidgetLoading]);

  useEffect(() => {
    if (isConfirmed && tempUser.phone) {
      setUserEffect(tempUser);
      setIsProcessConfirmedEffect(false);
    }
  }, [isConfirmed, tempUser.phone]);

  useEffect(() => {
    if (promotional?.items?.length) {
      const cartItemIds = cartList.map(({ item }) => item.id);
      if (!promotional.items.some(({ id }) => cartItemIds.includes(id))) {
        if (promotional?.freeDelivery) setDeliveryEffect((state) => ({ ...state, price: savedDeliveryPrice ?? 0 }));
        setPromotionalEffect(undefined);
        form.setFieldValue('promotional', undefined);
      }
    }
    setDeliveryEffect((state) => (state.price === selectedDeliveryPrice ? state : { ...state, price: selectedDeliveryPrice }));
  }, [count, promotional, savedDeliveryPrice, selectedDeliveryPrice]);

  return (
    <div className={styles.page}>
      <Helmet title={t('title', { count: countCart })} description={t('description')} />

      {isProcessConfirmed && (
        <Modal centered zIndex={10000} open footer={null} onCancel={() => setIsProcessConfirmed(false)}>
          <ConfirmPhone setState={setIsConfirmed} variant="v2" guestOrderPhoneVerification />
        </Modal>
      )}

      <Modal
        width="100%"
        centered
        zIndex={10000}
        open={isOpenDeliveryWidget}
        footer={null}
        wrapClassName="delivery-widget-modal"
        afterOpenChange={handleDeliveryModalAfterOpenChange}
        onCancel={() => setIsOpenDeliveryWidget(false)}
      >
        {isDeliveryWidgetLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: deliveryWidgetHeightStyle }}>
            <Spin size="large" />
          </div>
        ) : (
          <>
            <div id="delivery-widget" style={{ height: deliveryWidgetHeightStyle, width: '100%', ...(deliveryType !== DeliveryTypeEnum.YANDEX_DELIVERY ? { display: 'none' } : {}) }} />
            <div id="ecom-widget" style={{ height: deliveryWidgetHeightStyle, ...(deliveryType !== DeliveryTypeEnum.RUSSIAN_POST ? { display: 'none' } : {}) }} />
            <div id="cdek-map" style={{ height: deliveryWidgetHeightStyle, ...(deliveryType !== DeliveryTypeEnum.CDEK ? { display: 'none' } : {}) }} />
          </>
        )}
      </Modal>

      <h1 className={styles.title}>{t('title', { count: countCart })}</h1>

      <Form
        name="cart"
        className={styles.layout}
        onFinish={onFinish}
        form={form}
        initialValues={{ ...user, comment: '', deliveryDateTime: undefined, telegramNickname: '', personalDataConsent: false }}
      >
        {/* ── "Выбрать всё" — spans both columns (grid-area: header) ── */}
        <div className={styles.selectAllRow}>
          <Checkbox indeterminate={indeterminate} onChange={onCheckAllChange} checked={isFull}>
            {t('checkAll')}
          </Checkbox>
          {cartList.length > 0 && (
            <span className={styles.selectAllCount}>
              {cartList.length} / {filteredCart.length}
            </span>
          )}
        </div>

        {/* ── Items column ─────────────────────────────── */}
        <div className={styles.itemsCol}>
          {isCartRequestPending ? (
            <div className={styles.itemsLoading} role="status" aria-live="polite">
              <Spin size="large" />
              <span className={styles.itemsLoadingText}>{t('loading')}</span>
            </div>
          ) : (
            <Checkbox.Group value={cartList} onChange={setCartList as any}>
              {isEmpty(cart) && (
                <div className={styles.empty}>
                  <NotFoundContent text={t('notFoundContent')} />
                </div>
              )}
              {cartKitLayout.groups.map((group) => (
                <div key={group.kitId} className={styles.kitBlock}>
                  <div className={styles.kitBlockHead}>
                    <div className={styles.kitBlockHeadMain}>
                      <span className={styles.kitBlockBenefit}>{tPrice('kitOfferBenefit')}</span>
                      <span className={styles.kitBlockName}>{group.kitName}</span>
                    </div>
                  </div>
                  {group.items.map((item) => (
                    <CartItemRow
                      key={item.id}
                      item={item}
                      lang={lang}
                      width={width}
                      height={height}
                      setCartList={setCartList}
                      showKitPricing={showKitPricing}
                      inKitBlock
                      kitBlockKitId={group.kitId}
                      kitBlockKitName={group.kitName}
                      kitLine={effectiveKitQuote.lines.find((line) => line.itemId === item.item.id)}
                      authoritativeRowTotals={authoritativeItemTotals?.get(item.item.id)}
                    />
                  ))}
                </div>
              ))}
              {cartKitLayout.rest.map((item) => (
                <CartItemRow
                  key={item.id}
                  item={item}
                  lang={lang}
                  width={width}
                  height={height}
                  setCartList={setCartList}
                  showKitPricing={showKitPricing}
                  kitLine={cartList.some((selectedItem) => selectedItem.id === item.id)
                    ? effectiveKitQuote.lines.find((line) => line.itemId === item.item.id)
                    : undefined}
                  authoritativeRowTotals={authoritativeItemTotals?.get(item.item.id)}
                />
              ))}
            </Checkbox.Group>
          )}
        </div>

        {/* ── Summary panel ────────────────────────────── */}
        <div className={styles.summary}>
          <div className={styles.summaryTitle}>{t('deliveryType')}</div>

          {/* Delivery type options */}
          <div className={styles.deliverySection}>
            <div className={styles.deliveryOptions}>
              {deliveryList.map(({ label, value }) => (
                <div
                  key={value}
                  className={cn(styles.deliveryOption, {
                    [styles.selected]: deliveryType === value,
                    [styles.disabled]: !cartList.length,
                  })}
                  onClick={() => cartList.length && onDeliveryTypeChange(value)}
                >
                  <div className={styles.deliveryRadio} />
                  {label}
                </div>
              ))}
            </div>
          </div>

          {/* PVZ selector / reset */}
          {deliveryType && deliveryType !== DeliveryTypeEnum.PICKUP && (
            delivery.address
              ? <button className={styles.pvzBtn} type="button" onClick={resetPVZ}>{t('resetPVZ')}</button>
              : <button className={styles.pvzBtn} type="button" onClick={() => setIsOpenDeliveryWidget(true)}>{t('selectPVZ')}</button>
          )}

          {/* Selected PVZ info */}
          {delivery.address && deliveryType !== DeliveryTypeEnum.PICKUP && (
            <div className={styles.pvzInfo}>
              <strong>{t(delivery.cdekType === 'door' ? 'selectedPVZ.cdekDoorTitle' : 'selectedPVZ.title')}</strong>
              {t('selectedPVZ.address', { address: delivery.address })}
            </div>
          )}

          {/* Pickup: date/time + telegram */}
          {deliveryType === DeliveryTypeEnum.PICKUP && delivery.address && (
            <div className={styles.pickupFields}>
              <p className={styles.pickupNote}>{pickupAddressLine}</p>
              <p className={styles.pickupNote}>{t('pickupContactNote')}</p>
              <Form.Item
                name={['delivery', 'deliveryDateTime']}
                label={t('deliveryDateTime')}
                rules={[newOrderPositionValidation]}
                required
                layout="vertical"
                style={{ marginBottom: 12 }}
              >
                <DateTimeSplitField
                  datePickerSize="middle"
                  step={10}
                  datePlaceholder={t('pickupDatePlaceholder')}
                  disabledDate={pickupCalendarDisabledDate}
                  disabledHours={PICKUP_DISABLED_HOURS}
                  locale={lang === UserLangEnum.RU ? locale : undefined}
                  labels={{
                    selectTime: t('pickupSelectTime'),
                    changeDate: t('pickupChangeDate'),
                    edit: t('pickupEditDateTime'),
                  }}
                />
              </Form.Item>
              <Form.Item name="telegramNickname" label={t('telegramUsername')} layout="vertical" style={{ marginBottom: 8 }}>
                <Input size="middle" prefix={<Telegram style={{ color: '#0088cc' }} />} placeholder={t('telegramPlaceholder')} />
              </Form.Item>
            </div>
          )}

          {/* Guest user fields */}
          {!name && (
            <>
              <Form.Item<UserSignupInterface> name="name" rules={[signupValidation]} style={{ marginBottom: 12 }}>
                <Input size="large" prefix={<UserOutlined />} placeholder={t('name')} disabled={!!user?.name} />
              </Form.Item>
              <Form.Item<UserSignupInterface> name="phone" rules={[signupValidation]} style={{ marginBottom: 12 }}>
                <MaskedInput size="large" mask="+7 (000) 000-00-00" prefix={<PhoneOutlined rotate={90} />} placeholder={t('phone')} disabled={!!user?.phone} />
              </Form.Item>
            </>
          )}

          {/* Comment */}
          <Form.Item<CreateOrderInterface['comment']> name="comment" rules={[newOrderPositionValidation]} style={{ marginBottom: 16 }}>
            <Input.TextArea rows={3} placeholder={t('comment')} />
          </Form.Item>

          <hr className={styles.sep} />

          {/* Totals */}
          <div className={styles.totalsRow}>
            <span>{t('itemCount', { count })}</span>
            <span>{tPrice('price', { price })}</span>
          </div>
          <div className={styles.totalsRow}>
            <span>{t('delivery')}</span>
            <span>{deliveryPriceLabel}</span>
          </div>
          {!isEmpty(effectiveKitQuote.discounts) ? (
            <div
              className={styles.totalsKitDiscounts}
              aria-hidden={!showKitPricing}
            >
              {effectiveKitQuote.discounts.map((discount) => (
                <div key={discount.kitId} className={cn(styles.totalsRow, styles.totalsDiscount)}>
                  <span>{discount.kitName}</span>
                  <span>−{tPrice('price', { price: discount.amount })}</span>
                </div>
              ))}
            </div>
          ) : null}
          {kitPayable !== null && promotionalPayable !== null && (
            <div className={styles.kitSwitchPanel}>
              <p className={styles.kitSwitchTitle}>{t('kitSwitch')}</p>
              <p className={styles.kitSwitchHint}>{t('kitSwitchHint')}</p>
              <div className={styles.kitSwitchOptions}>
                <button
                  type="button"
                  className={cn(styles.kitOption, { [styles.kitOptionSelected]: checkoutDiscountSource === OrderDiscountSourceEnum.KIT })}
                  onClick={() => {
                    const isConfirmedKitSelection = hasConfirmedCheckoutQuote
                      && confirmedCheckoutQuote.discountSource === OrderDiscountSourceEnum.KIT
                      && checkoutDiscountSource === OrderDiscountSourceEnum.KIT;

                    if (isConfirmedKitSelection) {
                      return;
                    }

                    checkoutRequestIdRef.current = null;
                    setConfirmedCheckoutQuote(null);
                    setManualDiscountSource(OrderDiscountSourceEnum.KIT);
                    setIsDeliveryQuoteBlocked(false);
                  }}
                >
                  <span className={styles.kitOptionLabel}>
                    <span className={styles.kitOptionRadio} aria-hidden />
                    <span>
                      {t('kitOption')}
                      {' '}
                      <span className={styles.kitOptionSaving}>
                        {kitOptionQuoteRequired
                          ? t('deliveryTariffPending')
                          : t('kitOptionDiscount', { price: tPrice('price', { price: kitOptionDiscountAmount ?? 0 }) })}
                      </span>
                    </span>
                  </span>
                  {canCompareKitOption && canComparePromotionalOption && (kitOptionPayable ?? 0) <= (promotionalOptionPayable ?? 0)
                    ? <span className={styles.better}>{t('better')}</span>
                    : null}
                </button>
                <button
                  type="button"
                  className={cn(styles.kitOption, { [styles.kitOptionSelected]: checkoutDiscountSource === OrderDiscountSourceEnum.PROMOTIONAL })}
                  onClick={() => {
                    const isConfirmedPromotionalSelection = hasConfirmedCheckoutQuote
                      && confirmedCheckoutQuote.discountSource === OrderDiscountSourceEnum.PROMOTIONAL
                      && checkoutDiscountSource === OrderDiscountSourceEnum.PROMOTIONAL;

                    if (isConfirmedPromotionalSelection) {
                      return;
                    }

                    checkoutRequestIdRef.current = null;
                    setConfirmedCheckoutQuote(null);
                    setManualDiscountSource(OrderDiscountSourceEnum.PROMOTIONAL);
                    setIsDeliveryQuoteBlocked(false);
                  }}
                >
                  <span className={styles.kitOptionLabel}>
                    <span className={styles.kitOptionRadio} aria-hidden />
                    <span>
                      {t('promotionalOption')}
                      {' '}
                      <span className={styles.kitOptionSaving}>
                        {promotionalOptionQuoteRequired
                          ? t('deliveryTariffPending')
                          : t('kitOptionDiscount', { price: tPrice('price', { price: promotionalOptionDiscountAmount ?? 0 }) })}
                      </span>
                    </span>
                  </span>
                  {canCompareKitOption && canComparePromotionalOption && (promotionalOptionPayable ?? 0) < (kitOptionPayable ?? 0)
                    ? <span className={styles.better}>{t('better')}</span>
                    : null}
                </button>
              </div>
            </div>
          )}

          {/* Promo */}
          <div className={styles.promoRow}>
            <span className={styles.promoLabel}>{t('promotional')}</span>
            {promotional
              ? (
                <div className={styles.promoTag}>
                  <Tag
                    color="success"
                    variant="outlined"
                    closeIcon={<CloseOutlined style={{ fontSize: 10 }} />}
                    onClose={() => {
                      checkoutRequestIdRef.current = null;
                      setConfirmedCheckoutQuote(null);
                      setPromotional(undefined);
                    }}
                    style={{ margin: 0 }}
                  >
                    {t('promotionalName', { name: promotional.name })}
                  </Tag>
                  <div
                    className={styles.promoDiscountSlot}
                    aria-hidden={checkoutDiscountSource !== OrderDiscountSourceEnum.PROMOTIONAL}
                  >
                    <span className={styles.promoDiscount}>
                      {t('promotionalDiscount', { discount: promotionalDiscountAmount })}
                    </span>
                  </div>
                </div>
              )
              : (
                <Form.Item name="promotional" style={{ marginBottom: 0, flex: 1, maxWidth: 160 }}>
                  <Input
                    size="middle"
                    placeholder={t('promotional')}
                    disabled={isPromotionalInputDisabled}
                  />
                </Form.Item>
              )}
          </div>

          <hr className={styles.sep} />

          {/* Total */}
          <div className={styles.totalsMain}>
            <span>{t('total')}</span>
            <span>{tPrice('price', { price: totalPrice })}</span>
          </div>

          {/* Consent */}
          <Form.Item
            name="personalDataConsent"
            valuePropName="checked"
            rules={[{ validator: (_, value) => (value ? Promise.resolve() : Promise.reject(new Error(tValidation('personalDataConsentRequired')))) }]}
            style={{ marginBottom: 12 }}
          >
            <Checkbox>
              <span className={styles.consent}>
                {t('personalDataConsent')}
                <Link href={routes.page.base.privacyPolicy} title={t('policy')}> {t('policy')}</Link>
              </span>
            </Checkbox>
          </Form.Item>

          {/* Submit */}
          {selectPromotionField
            ? (
              <button
                className={styles.btnSubmit}
                type="button"
                disabled={isSubmitDisabled}
                onClick={onPromotional}
              >
                {t('acceptPromotional')}
              </button>
            )
            : (
              <button
                className={styles.btnSubmit}
                type="submit"
                disabled={isSubmitDisabled}
              >
                {t(!name && !user.phone ? 'confirmPhone' : 'submitPay')}
              </button>
            )}
        </div>
      </Form>
    </div>
  );
};
