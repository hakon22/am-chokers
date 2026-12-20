import {
  Entity, Column, PrimaryGeneratedColumn, BaseEntity,
  DeleteDateColumn,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';

import { KitTargetEntity } from '@server/db/entities/kit.target.entity';

/** Комплект товаров */
@Entity({
  name: 'kit',
})
export class KitEntity extends BaseEntity {
  /** Уникальный id комплекта */
  @PrimaryGeneratedColumn()
  public id: number;

  /** Дата создания комплекта */
  @CreateDateColumn()
  public created: Date;

  /** Дата изменения комплекта */
  @UpdateDateColumn()
  public updated: Date;

  /** Дата удаления комплекта */
  @DeleteDateColumn()
  public deleted: Date | null;

  /** Название комплекта */
  @Column('character varying')
  public name: string;

  /** Процент скидки комплекта */
  @Column('int', {
    name: 'discount_percent',
  })
  public discountPercent: number;

  /** Один собранный набор даёт скидку на все подходящие штуки */
  @Column('boolean', {
    default: false,
    name: 'one_set_covers_group',
  })
  public oneSetCoversGroup: boolean;

  /** Один собранный набор даёт скидку ровно на одну штуку из целей скидки */
  @Column('boolean', {
    default: false,
    name: 'one_discounted_unit_per_set',
  })
  public oneDiscountedUnitPerSet: boolean;

  /** Комплект участвует в расчёте */
  @Column('boolean', {
    default: true,
  })
  public active: boolean;

  /** Ссылки на товары и группы */
  @OneToMany(() => KitTargetEntity, (target) => target.kit)
  public targets: KitTargetEntity[];
}
