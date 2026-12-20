import { OrderStatusEnum } from '@server/types/order/enums/order.status.enum';
import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import type { InitialState } from '@/types/InitialState';
import type { OrderEntity } from '@server/db/entities/order.entity';
import type { OmitBase } from '@/types/OmitBase';
import type { PaginationQueryInterface } from '@server/types/pagination.query.interface';
import type { CartItemInterface } from '@/types/cart/Cart';
import type { CheckoutPublicPositionInterface } from '@/utilities/order/checkoutPublicPositions';
import type { CheckoutPublicPromotionalInterface } from '@/utilities/promotional/projectCheckoutPublicPromotional';
import type { PromotionalInterface } from '@/types/promotional/PromotionalInterface';
import type { CheckoutRecalculationReasonEnum } from '@server/types/order/enums/checkout.recalculation.reason.enum';
import type { OrderDiscountSourceEnum } from '@server/types/order/enums/order.discount.source.enum';
import type { CheckoutExpectedTotalsInterface } from '@/utilities/order/resolveCheckoutSettlement';
import type { UserInterface } from '@/types/user/User';
import type { RussianPostDeliveryDataInterface } from '@server/types/delivery/russian.post.delivery.interface';

export type OrderInterface = OmitBase<OrderEntity> & InitialState;

export interface FetchOrdersInterface extends PaginationQueryInterface {
  withDeleted?: boolean;
  statuses?: OrderStatusEnum[];
  userId?: number;
}

export interface CreateDeliveryInterface {
  price: number;
  address: string;
  type?: DeliveryTypeEnum;
  cdekType?: 'office' | 'door';
  index?: RussianPostDeliveryDataInterface['indexTo'];
  mailType?: RussianPostDeliveryDataInterface['mailType'];
  tariffName?: string;
  tariffDescription?: string;
  tariffCode?: number;
  countryCode?: string;
  deliveryFrom?: string;
  deliveryTo?: string;
  platformStationTo?: string;
  /** Дата и время самовывоза (ISO строка), обязательно при type === PICKUP */
  deliveryDateTime?: string;
  /** Имя пользователя в Telegram (для самовывоза) */
  telegramNickname?: string;
  /** Котировка доставки из виджета до обнуления (промокод / порог 10000 ₽) */
  quotedPrice?: number;
}

export interface CreateOrderInterface {
  cart: CartItemInterface[];
  promotional?: PromotionalInterface;
  delivery: CreateDeliveryInterface;
  user: Pick<UserInterface, 'name' | 'phone' | 'lang'>;
  comment?: string;
  discountSource?: OrderDiscountSourceEnum;
  expectedTotals?: CheckoutExpectedTotalsInterface;
}

export interface CheckoutRecalculationResponseInterface {
  code: 3;
  reason: CheckoutRecalculationReasonEnum;
  expectedTotals: CheckoutExpectedTotalsInterface;
  discountSource: OrderDiscountSourceEnum | null;
  /** Акция, по которой сервер посчитал суммы пересчёта */
  promotional?: CheckoutPublicPromotionalInterface | null;
  /** Разбивка выбранного варианта скидки для отображения в корзине */
  checkoutPositions?: CheckoutPublicPositionInterface[];
}