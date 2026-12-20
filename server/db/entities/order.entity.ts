import {
  Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn,
  BaseEntity,
  DeleteDateColumn,
  OneToMany,
  ManyToOne,
  JoinColumn,
  Index,
  AfterLoad,
} from 'typeorm';

import { OrderStatusEnum } from '@server/types/order/enums/order.status.enum';
import { TransactionStatusEnum } from '@server/types/acquiring/enums/transaction.status.enum';
import { UserEntity } from '@server/db/entities/user.entity';
import { OrderPositionEntity } from '@server/db/entities/order.position.entity';
import { PromotionalEntity } from '@server/db/entities/promotional.entity';
import { OrderDiscountSourceEnum } from '@server/types/order/enums/order.discount.source.enum';
import { DeliveryEntity } from '@server/db/entities/delivery.entity';
import { AcquiringTransactionEntity } from '@server/db/entities/acquiring.transaction.entity';
import type { OrderPromotionalSnapshotInterface } from '@shared/order/order-promotional-snapshot.interface';

/** Заказ */
@Entity({
  name: 'order',
})
export class OrderEntity extends BaseEntity {
  /** Уникальный `id` заказа */
  @PrimaryGeneratedColumn()
  public id: number;

  /** Дата создания заказа */
  @CreateDateColumn()
  public created: Date;

  /** Дата изменения заказа */
  @UpdateDateColumn()
  public updated: Date;

  /** Дата удаления заказа */
  @DeleteDateColumn()
  public deleted: Date;

  /** Статус заказа */
  @Column('enum', {
    enum: OrderStatusEnum,
    default: OrderStatusEnum.NOT_PAID,
  })
  public status: OrderStatusEnum;

  /** Покупатель */
  @Index()
  @ManyToOne(() => UserEntity, {
    onUpdate: 'CASCADE',
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'user_id',
  })
  public user: UserEntity;

  /** Стоимость доставки */
  @Column('float', {
    name: 'delivery_price',
  })
  public deliveryPrice: number;

  /** Котировка доставки из виджета до обнуления (промокод / порог 10000 ₽) */
  @Column('float', {
    name: 'quoted_delivery_price',
    nullable: true,
  })
  public quotedDeliveryPrice?: number | null;

  /** Промокод */
  @Index()
  @ManyToOne(() => PromotionalEntity, {
    onUpdate: 'CASCADE',
    onDelete: 'CASCADE',
    nullable: true,
  })
  @JoinColumn({
    name: 'promotional_id',
  })
  public promotional?: PromotionalEntity;

  /** Зафиксированные условия и суммы промокода на момент оформления */
  @Column('jsonb', {
    name: 'promotional_snapshot',
    nullable: true,
  })
  public promotionalSnapshot: OrderPromotionalSnapshotInterface | null;

  /** Источник скидки, которая действует в заказе */
  @Column({
    type: 'enum',
    enum: OrderDiscountSourceEnum,
    enumName: 'order_discount_source_enum',
    nullable: true,
    name: 'discount_source',
  })
  public discountSource: OrderDiscountSourceEnum | null;

  /** Доставка */
  @Index()
  @ManyToOne(() => DeliveryEntity, {
    onUpdate: 'CASCADE',
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'delivery_id',
  })
  public delivery: DeliveryEntity;

  /** Комментарий к заказу */
  @Column('character varying', {
    nullable: true,
  })
  public comment: string;

  /** `id` чека в налоговой */
  @Column('character varying', {
    nullable: true,
    name: 'receipt_id',
  })
  public receiptId: string;

  /** Дата отправки напоминания в Telegram об оценке товаров по завершённому заказу */
  @Column('timestamp with time zone', {
    nullable: true,
    name: 'telegram_order_rating_reminder_sent_at',
  })
  public telegramOrderRatingReminderSentAt: Date | null;

  /** yclid клика Яндекс Директа на момент создания заказа */
  @Column('character varying', {
    nullable: true,
  })
  public yclid: string | null;

  /** Дата успешной отправки офлайн-конверсии `order_paid` в Яндекс.Метрику */
  @Column('timestamp with time zone', {
    nullable: true,
    name: 'metrica_purchase_sent_at',
  })
  public metricaPurchaseSentAt: Date | null;

  /** Позиции */
  @OneToMany(() => OrderPositionEntity, orderPosition => orderPosition.order)
  public positions: OrderPositionEntity[];

  /** Транзакции */
  @OneToMany(() => AcquiringTransactionEntity, transaction => transaction.order)
  public transactions: AcquiringTransactionEntity[];

  /** Статус оплаты */
  public isPayment: boolean;

  /** Ссылка на чек */
  public receiptUrl: string;

  @AfterLoad()
  async afterLoad() {
    await this.checkPayment();
    this.setReceiptUrl();
  }

  async checkPayment() {
    if (this.transactions) {
      this.isPayment = !!this.transactions.find((transaction) => transaction.status === TransactionStatusEnum.PAID);
    } else {
      this.isPayment = !!(await AcquiringTransactionEntity.exists({ where: { order: { id: this.id }, status: TransactionStatusEnum.PAID } }));
    }
  }

  setReceiptUrl() {
    if (this.receiptId) {
      this.receiptUrl = `https://lknpd.nalog.ru/api/v1/receipt/${process.env.NEXT_PUBLIC_INN}/${this.receiptId}/print`;
    }
  }
}
