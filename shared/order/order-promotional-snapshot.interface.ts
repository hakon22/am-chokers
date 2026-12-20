/** Поштучные и построчные суммы позиции заказа в копейках */
export interface OrderPromotionalSnapshotPositionAmountInterface {
  orderPositionId: number;
  lineAmountKopecks: number;
  unitAmountsKopecks: number[];
}

/** Снимок условий и результата применения промокода на момент оформления */
export interface OrderPromotionalSnapshotInterface {
  promotionalId: number;
  name: string;
  description: string;
  discount: number | null;
  discountPercent: number | null;
  freeDelivery: boolean;
  buyTwoGetOne: boolean;
  singleUse: boolean;
  items: { id: number; }[];
  discountKopecks: number;
  goodsKopecks: number;
  deliveryKopecks: number;
  payableKopecks: number;
  positionAmounts: OrderPromotionalSnapshotPositionAmountInterface[];
  /** Служебный признак: миграция не смогла восстановить снимок, расчёт по текущему промокоду */
  backfillSkipped?: boolean;
}