import {
  Entity, Column, PrimaryGeneratedColumn, BaseEntity,
  ManyToOne,
  JoinColumn,
  Index,
  RelationId,
} from 'typeorm';

import { KitEntity } from '@server/db/entities/kit.entity';
import { ItemEntity } from '@server/db/entities/item.entity';
import { ItemGroupEntity } from '@server/db/entities/item.group.entity';
import { KitTargetRoleEnum } from '@server/types/kit/enums/kit.target.role.enum';

/** Ссылка комплекта на товар или группу */
@Entity({
  name: 'kit_target',
})
export class KitTargetEntity extends BaseEntity {
  /** Уникальный id ссылки */
  @PrimaryGeneratedColumn()
  public id: number;

  /** Комплект */
  @Index('kit_target_kit_id_index')
  @ManyToOne(() => KitEntity, (kit) => kit.targets, {
    onUpdate: 'CASCADE',
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'kit_id',
  })
  public kit: KitEntity;

  /** Роль ссылки: скидка или состав */
  @Column({
    type: 'enum',
    enum: KitTargetRoleEnum,
    enumName: 'kit_target_role_enum',
  })
  public role: KitTargetRoleEnum;

  /** Товар, если ссылка ведёт на товар */
  @Index('kit_target_item_id_index')
  @ManyToOne(() => ItemEntity, {
    nullable: true,
    onUpdate: 'CASCADE',
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'item_id',
  })
  public item?: ItemEntity | null;

  /** Id товара из связи, если сама запись товара в соединение не попала */
  @RelationId((kitTarget: KitTargetEntity) => kitTarget.item)
  public referencedItemId: number | null;

  /** Группа, если ссылка ведёт на группу */
  @Index('kit_target_group_id_index')
  @ManyToOne(() => ItemGroupEntity, {
    nullable: true,
    onUpdate: 'CASCADE',
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'group_id',
  })
  public group?: ItemGroupEntity | null;

  /** Id группы из связи, если группа скрыта мягким удалением */
  @RelationId((kitTarget: KitTargetEntity) => kitTarget.group)
  public referencedGroupId: number | null;
}
