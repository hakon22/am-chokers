import {
  Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn,
  BaseEntity,
  DeleteDateColumn,
  ManyToOne,
  JoinColumn,
  OneToOne,
  Index,
} from 'typeorm';

import { ItemEntity } from '@server/db/entities/item.entity';
import { OrderEntity } from '@server/db/entities/order.entity';
import { GradeEntity } from '@server/db/entities/grade.entity';

/** Позиция заказа */
@Entity({
  name: 'order_position',
})
export class OrderPositionEntity extends BaseEntity {
  /** Уникальный `id` позиции заказа */
  @PrimaryGeneratedColumn()
  public id: number;

  /** Дата создания позиции */
  @CreateDateColumn()
  public created: Date;

  /** Дата изменения позиции */
  @UpdateDateColumn()
  public updated: Date;

  /** Дата удаления позиции */
  @DeleteDateColumn()
  public deleted: Date;

  /** Товар */
  @Index()
  @ManyToOne(() => ItemEntity, {
    onUpdate: 'CASCADE',
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'item_id',
  })
  public item: ItemEntity;

  /** Цена позиции заказа */
  @Column('numeric', {
    transformer: {
      from: (value) => +value,
      to: (value) => +value,
    },
  })
  public price: number;

  /** Скидка на позицию заказа (в `процентах`) */
  @Column('int', {
    default: 0,
  })
  public discount: number;

  /** Скидка на позицию заказа (в `рублях`) */
  @Column('int', {
    default: 0,
    name: 'discount_price',
  })
  public discountPrice: number;

  /** Название комплекта в снимке позиции */
  @Column('character varying', {
    nullable: true,
    name: 'kit_name',
  })
  public kitName: string | null;

  /** Процент скидки комплекта в снимке позиции */
  @Column('int', {
    nullable: true,
    name: 'kit_discount_percent',
  })
  public kitDiscountPercent: number | null;

  /** Количество */
  @Column('int')
  public count: number;

  /** Заказ */
  @Index()
  @ManyToOne(() => OrderEntity, {
    onUpdate: 'CASCADE',
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'order_id',
  })
  public order: OrderEntity;

  /** Оценка */
  @OneToOne(() => GradeEntity, grade => grade.position)
  public grade?: GradeEntity;
}
