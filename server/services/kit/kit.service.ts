import { Singleton } from 'typescript-ioc';
import _ from 'lodash';
import { Brackets, type EntityManager, type ObjectLiteral, type SelectQueryBuilder } from 'typeorm';

import { KitEntity } from '@server/db/entities/kit.entity';
import { KitTargetEntity } from '@server/db/entities/kit.target.entity';
import { ImageEntity } from '@server/db/entities/image.entity';
import { ItemEntity } from '@server/db/entities/item.entity';
import { ItemGroupEntity } from '@server/db/entities/item.group.entity';
import { CoverTypeEnum } from '@server/utilities/enums/cover.type.enum';
import { BaseService } from '@server/services/app/base.service';
import { KitTargetRoleEnum } from '@server/types/kit/enums/kit.target.role.enum';
import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import { mapKitCalculationTarget } from '@/utilities/order/mapKitCalculationTarget';
import type { KitRule, KitTargetReference } from '@/utilities/order/kitDiscount';
import type { KitFormInterface, KitInterface, KitTargetInterface, KitTreeNodeInterface } from '@/types/kit/Kit';
import type { ParamsIdInterface } from '@server/types/params.id.interface';

interface KitTargetInputInterface {
  itemId?: number | null;
  groupId?: number | null;
};

/** Короткий состав для карточки: несколько товаров и общее число */
interface KitOfferPreviewInterface {
  limit: number;
  excludeItemId: number;
  excludeItemGroupId: number | null;
};

/** Настройки поиска комплектов по товарам */
interface FindForItemsOptionsInterface {
  manager?: EntityManager;
  preview?: KitOfferPreviewInterface;
};

/** Что именно загрузить в дерево админки */
interface FindTreeOptionsInterface {
  groupId?: number;
  search?: string;
  itemIds?: number[];
};

@Singleton
export class KitService extends BaseService {
  private readonly TAG = 'KitService';

  /** Алиас товара в createQueryBuilder и loadOfferItems */
  private readonly itemJoinAlias = 'item';

  /**
   * Ищет комплекты, в которые входят переданные товары
   * @param itemIds - id товаров карточки или корзины
   * @param lang - язык
   * @param options - менеджер транзакции и короткий состав карточки
   * @returns активные комплекты
   */
  /**
   * Возвращает активные правила комплектов для расчёта корзины и заказа
   * @param itemIds - id товаров корзины или карточки
   * @param manager - менеджер текущей транзакции
   * @returns комплекты с полным списком целей без карточек и изображений
   */
  public findCalculationRulesForItemIds = async (itemIds: number[], manager?: EntityManager): Promise<KitRule[]> => {
    if (_.isEmpty(itemIds)) {
      return [];
    }

    const entityManager = manager ?? this.databaseService.getManager();
    const kits = await this.whereKitsMatchItems(this.createQueryBuilder(entityManager, false), itemIds).getMany();

    return kits.map((kit) => ({
      id: kit.id,
      name: kit.name,
      discountPercent: kit.discountPercent,
      oneSetCoversGroup: kit.oneSetCoversGroup,
      oneDiscountedUnitPerSet: kit.oneDiscountedUnitPerSet,
      includeTargets: this.mapCalculationTargets(kit.targets, KitTargetRoleEnum.INCLUDE),
      discountTargets: this.mapCalculationTargets(kit.targets, KitTargetRoleEnum.DISCOUNT),
    }));
  };

  public findForItems = async (itemIds: number[], lang: UserLangEnum, options?: FindForItemsOptionsInterface): Promise<KitInterface[]> => {
    if (_.isEmpty(itemIds)) {
      return [];
    }

    const { manager, preview } = options ?? {};
    const entityManager = manager ?? this.databaseService.getManager();
    const withItemDetails = _.isNil(preview);
    const builder = this.whereKitsMatchItems(this.createQueryBuilder(entityManager, withItemDetails), itemIds);

    if (withItemDetails) {
      builder.addOrderBy('image.order', 'ASC');
    }

    const kits = await builder.getMany();

    if (_.isNil(preview)) {
      return this.mapKits(kits, lang, entityManager, true);
    }

    return this.mapOfferKits(kits, lang, preview, entityManager);
  };

  /**
   * Возвращает комплекты для админки
   * @param lang - язык названий
   * @param withDeleted - включать мягко удалённые
   * @returns список комплектов
   */
  public findMany = async (lang: UserLangEnum, withDeleted = false): Promise<KitInterface[]> => {
    const manager = this.databaseService.getManager();
    const builder = this.createQueryBuilder(manager)
      .orderBy('kit.id', 'DESC');

    if (withDeleted) {
      builder.withDeleted();
    }

    const kits = await builder.getMany();

    return this.mapKits(kits, lang, manager);
  };

  /**
   * Возвращает один комплект
   * @param params - id комплекта
   * @param lang - язык сообщения и названий
   * @param withDeleted - искать среди удалённых
   * @returns комплект
   */
  public findOne = async (params: ParamsIdInterface, lang: UserLangEnum, withDeleted = false): Promise<KitInterface> => {
    const manager = this.databaseService.getManager();
    const builder = this.createQueryBuilder(manager)
      .andWhere('kit.id = :id', { id: params.id });

    if (withDeleted) {
      builder.withDeleted();
    }

    const kit = await builder.getOne();

    if (!kit) {
      throw new Error(lang === UserLangEnum.RU
        ? `Комплекта с номером #${params.id} не существует.`
        : `Kit with number #${params.id} does not exist.`);
    }

    const [mapped] = await this.mapKits([kit], lang, manager);

    return mapped;
  };

  /**
   * Создаёт комплект вместе со ссылками
   * @param body - поля формы
   * @param lang - язык ошибки
   * @returns код 1 и комплект либо код 2, если название занято
   */
  public createOne = async (body: KitFormInterface, lang: UserLangEnum): Promise<{ code: number; kit?: KitInterface; }> => {
    try {
      const kitId = await this.databaseService.getManager().transaction(async (manager) => {
        const nameIsTaken = await this.nameIsTaken(manager, body.name);

        if (nameIsTaken) {
          return null;
        }

        const kitRepo = manager.getRepository(KitEntity);
        const { discountTargets, includeTargets, ...kit } = body;

        const created = await kitRepo.save(kit);

        await this.replaceTargets(manager, created.id, discountTargets, includeTargets);
        this.loggerService.info(this.TAG, `Создан комплект #${created.id}`);

        return created.id;
      });

      if (_.isNil(kitId)) {
        return { code: 2 };
      }

      return { code: 1, kit: await this.findOne({ id: kitId }, lang) };
    } catch (error) {
      this.loggerService.error(this.TAG, error);
      throw error;
    }
  };

  /**
   * Обновляет комплект и заново записывает ссылки
   * @param params - id комплекта
   * @param body - поля формы
   * @param lang - язык ошибки
   * @returns код 1 и комплект либо код 2, если название занято
   */
  public updateOne = async (params: ParamsIdInterface, body: KitFormInterface, lang: UserLangEnum): Promise<{ code: number; kit?: KitInterface; }> => {
    try {
      const updated = await this.databaseService.getManager().transaction(async (manager) => {
        const kitRepo = manager.getRepository(KitEntity);

        const kit = await kitRepo.findOne({ select: ['id'], where: { id: params.id } });

        if (!kit) {
          throw new Error(lang === UserLangEnum.RU
            ? `Комплекта с номером #${params.id} не существует.`
            : `Kit with number #${params.id} does not exist.`);
        }

        const nameIsTaken = await this.nameIsTaken(manager, body.name, kit.id);

        if (nameIsTaken) {
          return false;
        }

        const { discountTargets, includeTargets, ...kitFields } = body;

        await kitRepo.update(kit.id, kitFields);
        await this.replaceTargets(manager, kit.id, discountTargets, includeTargets);
        this.loggerService.info(this.TAG, `Обновлён комплект #${kit.id}`);

        return true;
      });

      if (!updated) {
        return { code: 2 };
      }

      return { code: 1, kit: await this.findOne(params, lang) };
    } catch (error) {
      this.loggerService.error(this.TAG, error);
      throw error;
    }
  };

  /**
   * Мягко удаляет комплект
   * @param params - id комплекта
   * @param lang - язык ошибки
   * @returns удалённый комплект
   */
  public deleteOne = async (params: ParamsIdInterface, lang: UserLangEnum): Promise<KitInterface> => {
    const manager = this.databaseService.getManager();

    const kitRepo = manager.getRepository(KitEntity);

    const kit = await kitRepo.findOne({ select: ['id'], where: { id: params.id } });

    if (!kit) {
      throw new Error(lang === UserLangEnum.RU
        ? `Комплекта с номером #${params.id} не существует.`
        : `Kit with number #${params.id} does not exist.`);
    }

    await kitRepo.update(kit.id, { active: false, deleted: new Date() });
    this.loggerService.info(this.TAG, `Удалён комплект #${kit.id}`);

    return this.findOne(params, lang, true);
  };

  /**
   * Восстанавливает мягко удалённый комплект и снова включает его в расчёт
   * @param params - id комплекта
   * @param lang - язык ошибки
   * @returns восстановленный комплект
   */
  public restoreOne = async (params: ParamsIdInterface, lang: UserLangEnum): Promise<KitInterface> => {
    const manager = this.databaseService.getManager();

    const kitRepo = manager.getRepository(KitEntity);

    const kit = await kitRepo.findOne({ select: ['id'], where: { id: params.id }, withDeleted: true });

    if (!kit) {
      throw new Error(lang === UserLangEnum.RU
        ? `Комплекта с номером #${params.id} не существует.`
        : `Kit with number #${params.id} does not exist.`);
    }

    await kitRepo.update(kit.id, { active: true, deleted: null });
    this.loggerService.info(this.TAG, `Восстановлен комплект #${kit.id}`);

    return this.findOne(params, lang);
  };

  /**
   * Отдаёт узлы дерева: группы, товары группы или результат поиска
   * @param lang - язык названий
   * @param options - группа, строка поиска или номера товаров для подписей
   * @returns узлы TreeSelect
   */
  public findTree = async (lang: UserLangEnum, options?: FindTreeOptionsInterface): Promise<KitTreeNodeInterface[]> => {
    const { groupId, search, itemIds } = options ?? {};
    const manager = this.databaseService.getManager();

    if (groupId) {
      const items = await this.loadItems(manager, lang, { groupId });

      return items;
    }

    if (!_.isEmpty(itemIds)) {
      return this.loadItems(manager, lang, { itemIds });
    }

    if (search) {
      const [groups, items] = await Promise.all([
        this.loadGroups(manager, lang, search),
        this.loadItems(manager, lang, { search }),
      ]);

      return [...groups, ...items];
    }

    return this.loadGroups(manager, lang);
  };

  /**
   * Оставляет комплекты, в которые входят переданные товары
   * @param builder - запрос комплектов
   * @param itemIds - id товаров
   * @returns тот же запрос с условием
   */
  private whereKitsMatchItems = <Entity extends ObjectLiteral>(builder: SelectQueryBuilder<Entity>, itemIds: number[]) => builder.where(`kit.id IN (
    SELECT "kit_active_rule"."kit_id"
    FROM "chokers"."kit_active_rule" AS "kit_active_rule"
    WHERE "kit_active_rule"."item_id" IN (:...itemIds)
  )`, { itemIds });

  /**
   * Догружает карточки показанных товаров и собирает короткий состав
   * @param kits - комплекты со ссылками без карточек товаров
   * @param lang - язык названий
   * @param preview - лимит товаров и id текущего товара
   * @param manager - менеджер базы
   * @returns комплекты для карточки
   */
  private mapOfferKits = async (
    kits: KitEntity[],
    lang: UserLangEnum,
    preview: KitOfferPreviewInterface,
    manager: EntityManager,
  ): Promise<KitInterface[]> => {
    const groupIds = this.groupIds(kits);
    const groupItemCounts = await this.countGroupItems(manager, groupIds);
    const groupCoverSources = await this.loadGroupCoverSources(manager, groupIds);
    const kitsWithPreview = await Promise.all(kits.map(async (kit) => ({
      kit,
      includePreviewItemIds: await this.resolveIncludePreviewItemIds(kit, preview, manager),
      discountPreviewItemIds: await this.resolveDiscountPreviewItemIds(kit, preview, manager),
    })));
    const visibleItemIds = [...new Set(
      kitsWithPreview.flatMap(({ includePreviewItemIds, discountPreviewItemIds }) => (
        [...includePreviewItemIds, ...discountPreviewItemIds]
      )),
    )];
    const itemsById = await this.loadOfferItems(manager, visibleItemIds);

    return kitsWithPreview.map(({ kit, includePreviewItemIds, discountPreviewItemIds }) => (
      this.mapOfferKit(kit, lang, preview, itemsById, groupItemCounts, groupCoverSources, includePreviewItemIds, discountPreviewItemIds)
    ));
  };

  /**
   * Выбирает случайные id товаров в наличии из кандидатов
   * @param manager - менеджер базы
   * @param candidateItemIds - id товаров-кандидатов
   * @param excludeItemId - id открытой карточки
   * @param limit - сколько id вернуть
   * @returns id товаров для превью
   */
  private pickRandomInStockItemIds = async (
    manager: EntityManager,
    candidateItemIds: number[],
    excludeItemId: number,
    limit: number,
  ): Promise<number[]> => {
    const uniqueCandidateItemIds = [...new Set(candidateItemIds)]
      .filter((itemId) => itemId !== excludeItemId);

    if (_.isEmpty(uniqueCandidateItemIds) || limit < 1) {
      return [];
    }

    const rows = await manager.createQueryBuilder(ItemEntity, this.itemJoinAlias)
      .select(`${this.itemJoinAlias}.id`)
      .where(`${this.itemJoinAlias}.id IN (:...itemIds)`, { itemIds: uniqueCandidateItemIds })
      .andWhere(`${this.itemJoinAlias}.deleted IS NULL`)
      .andWhere(`${this.itemJoinAlias}.outStock IS NULL`)
      .orderBy('RANDOM()')
      .limit(limit)
      .getMany();

    return rows.map((row) => row.id);
  };

  /**
   * Берёт id товаров состава для превью на карточке
   * @param kit - комплект со ссылками
   * @param preview - лимит и текущий товар
   * @param manager - менеджер базы
   * @returns id товаров в наличии
   */
  private resolveIncludePreviewItemIds = async (
    kit: KitEntity,
    preview: KitOfferPreviewInterface,
    manager: EntityManager,
  ): Promise<number[]> => {
    const candidateItemIds = (kit.targets ?? [])
      .filter((kitTarget) => (
        kitTarget.role === KitTargetRoleEnum.INCLUDE
        && !_.isNil(kitTarget.item?.id)
        && kitTarget.item.id !== preview.excludeItemId
      ))
      .map((kitTarget) => kitTarget.item?.id)
      .filter((itemId) => !_.isNil(itemId));

    return this.pickRandomInStockItemIds(manager, candidateItemIds, preview.excludeItemId, preview.limit);
  };

  /**
   * Берёт id товаров для превью списка скидки (отдельные позиции и выборка из групп)
   * @param kit - комплект со ссылками
   * @param preview - лимит и текущий товар
   * @param manager - менеджер базы
   * @returns id товаров в наличии
   */
  private resolveDiscountPreviewItemIds = async (
    kit: KitEntity,
    preview: KitOfferPreviewInterface,
    manager: EntityManager,
  ): Promise<number[]> => {
    const discountTargets = (kit.targets ?? [])
      .filter((kitTarget) => kitTarget.role === KitTargetRoleEnum.DISCOUNT)
      .sort((left, right) => left.id - right.id);
    const candidateItemIds: number[] = [];

    for (const kitTarget of discountTargets) {
      const targetItemId = kitTarget.item?.id;

      if (!_.isNil(targetItemId) && targetItemId !== preview.excludeItemId) {
        candidateItemIds.push(targetItemId);
        continue;
      }

      const targetGroupId = kitTarget.group?.id;

      if (!_.isNil(targetGroupId) && _.isNil(targetItemId)) {
        const groupItems = await manager.createQueryBuilder(ItemEntity, this.itemJoinAlias)
          .select(`${this.itemJoinAlias}.id`)
          .innerJoin(`${this.itemJoinAlias}.group`, 'discountPreviewGroup')
          .where('discountPreviewGroup.id = :groupId', { groupId: targetGroupId })
          .andWhere(`${this.itemJoinAlias}.deleted IS NULL`)
          .andWhere(`${this.itemJoinAlias}.outStock IS NULL`)
          .andWhere(`${this.itemJoinAlias}.id != :excludeItemId`, { excludeItemId: preview.excludeItemId })
          .orderBy('RANDOM()')
          .limit(preview.limit)
          .getMany();

        groupItems.forEach((groupItem) => {
          candidateItemIds.push(groupItem.id);
        });
      }
    }

    return this.pickRandomInStockItemIds(manager, candidateItemIds, preview.excludeItemId, preview.limit);
  };

  /**
   * Считает, на сколько товаров действует скидка комплекта
   * @param targets - ссылки комплекта
   * @param groupItemCounts - размеры групп
   * @param preview - текущий товар карточки
   * @returns число подходящих товаров
   */
  private countDiscountEligible = (
    targets: KitTargetEntity[],
    groupItemCounts: Map<number, number>,
    preview: KitOfferPreviewInterface,
  ): number => targets
    .filter((kitTarget) => kitTarget.role === KitTargetRoleEnum.DISCOUNT)
    .reduce((sum, kitTarget) => {
      const targetItemId = kitTarget.item?.id;

      if (!_.isNil(targetItemId)) {
        if (targetItemId === preview.excludeItemId) {
          return sum;
        }

        return sum + 1;
      }

      const targetGroupId = kitTarget.group?.id;

      if (!_.isNil(targetGroupId)) {
        const groupCount = groupItemCounts.get(targetGroupId) ?? 0;

        if (preview.excludeItemGroupId === targetGroupId) {
          return sum + Math.max(groupCount - 1, 0);
        }

        return sum + groupCount;
      }

      return sum;
    }, 0);

  /**
   * Догружает карточки только тех товаров, которые показываем
   * @param manager - менеджер базы
   * @param itemIds - id товаров состава
   * @returns товары по id
   */
  private loadOfferItems = async (manager: EntityManager, itemIds: number[]): Promise<Map<number, ItemEntity>> => {
    const itemsById = new Map<number, ItemEntity>();

    if (_.isEmpty(itemIds)) {
      return itemsById;
    }

    const items = await this.joinItemDetails(
      manager.createQueryBuilder(ItemEntity, this.itemJoinAlias)
        .select(`${this.itemJoinAlias}.id`)
        .where(`${this.itemJoinAlias}.id IN (:...itemIds)`, { itemIds })
        .andWhere(`${this.itemJoinAlias}.deleted IS NULL`),
    ).getMany();

    items.forEach((item) => itemsById.set(item.id, item));

    return itemsById;
  };

  /**
   * Собирает комплект карточки из групп и короткого списка товаров
   * @param kit - комплект со ссылками без карточек товаров
   * @param lang - язык названий
   * @param preview - лимит и текущий товар
   * @param itemsById - догруженные товары
   * @param groupItemCounts - размеры групп
   * @returns комплект для карточки
   */
  private mapOfferKit = (
    kit: KitEntity,
    lang: UserLangEnum,
    preview: KitOfferPreviewInterface,
    itemsById: Map<number, ItemEntity>,
    groupItemCounts: Map<number, number>,
    groupCoverSources: Map<number, string>,
    includePreviewItemIds: number[],
    discountPreviewItemIds: number[],
  ): KitInterface => {
    const targets = [...(kit.targets ?? [])].sort((left, right) => left.id - right.id);
    const visibleItemIds = new Set(includePreviewItemIds);
    const includeItemTargets = targets.filter((kitTarget) => (
      kitTarget.role === KitTargetRoleEnum.INCLUDE
      && !_.isNil(kitTarget.item?.id)
      && kitTarget.item.id !== preview.excludeItemId
    ));
    const keepItemId = (itemId?: number | null): boolean => (
      itemId === preview.excludeItemId || (!_.isNil(itemId) && visibleItemIds.has(itemId))
    );
    const mapVisibleTarget = (kitTarget: KitTargetEntity): KitTargetInterface => {
      const detailedItem = itemsById.get(kitTarget.item?.id ?? 0);

      const source = detailedItem ? { ...kitTarget, item: detailedItem } as KitTargetEntity : kitTarget;

      return this.mapTarget(source, lang, groupItemCounts, groupCoverSources);
    };

    const discountCatalogTargets = this.targetsByRole(targets, KitTargetRoleEnum.DISCOUNT)
      .filter(this.isStorefrontVisibleTarget)
      .map(mapVisibleTarget);
    const discountPreviewTargets = discountPreviewItemIds
      .map((itemId, index) => {
        const detailedItem = itemsById.get(itemId);

        if (!detailedItem) {
          return null;
        }

        return this.mapTarget({
          id: -(index + 1),
          role: KitTargetRoleEnum.DISCOUNT,
          item: detailedItem,
        } as KitTargetEntity, lang, groupItemCounts, groupCoverSources);
      })
      .filter((target): target is KitTargetInterface => !_.isNil(target));

    return {
      ...this.kitFields(kit),
      includeItemCount: includeItemTargets.length,
      discountItemCount: targets.filter((kitTarget) => (
        kitTarget.role === KitTargetRoleEnum.DISCOUNT && !_.isNil(kitTarget.item?.id) && _.isNil(kitTarget.group?.id)
      )).length,
      discountEligibleCount: this.countDiscountEligible(targets, groupItemCounts, preview),
      discountCatalogTargets,
      includeTargets: this.targetsByRole(targets, KitTargetRoleEnum.INCLUDE)
        .filter((kitTarget) => {
          if (this.isHiddenDeletedItemTarget(kitTarget)) {
            return false;
          }

          return _.isNil(kitTarget.item?.id) || keepItemId(kitTarget.item?.id);
        })
        .map(mapVisibleTarget),
      discountTargets: discountPreviewTargets,
    };
  };

  /**
   * Добавляет к запросу цену, перевод, фото и группу товара
   * @param builder - запрос, в котором уже есть join или корень с алиасом `item`
   * @returns тот же запрос
   */
  private joinItemDetails = <Entity extends ObjectLiteral>(builder: SelectQueryBuilder<Entity>) => {
    const { itemJoinAlias } = this;

    return builder
    .addSelect([
      `${itemJoinAlias}.id`,
      `${itemJoinAlias}.price`,
      `${itemJoinAlias}.discountPrice`,
      `${itemJoinAlias}.translateName`,
    ])
    .leftJoin(`${itemJoinAlias}.translations`, 'itemTranslation')
    .addSelect([
      'itemTranslation.id',
      'itemTranslation.name',
      'itemTranslation.lang',
    ])
    .leftJoin(`${itemJoinAlias}.images`, 'image', 'image.deleted IS NULL')
    .addSelect([
      'image.id',
      'image.name',
      'image.path',
      'image.order',
    ])
    .leftJoin(`${itemJoinAlias}.group`, 'itemGroup')
    .addSelect([
      'itemGroup.id',
      'itemGroup.code',
    ])
    .leftJoin('itemGroup.translations', 'itemGroupTranslation')
    .addSelect([
      'itemGroupTranslation.id',
      'itemGroupTranslation.name',
      'itemGroupTranslation.lang',
    ]);
  };

  /**
   * Собирает запрос комплекта со ссылками
   * @param manager - менеджер базы
   * @param withItemDetails - подгружать карточки всех товаров состава; иначе только id и текущую группу
   * @returns построитель запроса
   */
  private createQueryBuilder = (manager: EntityManager, withItemDetails = true) => {
    const builder = manager.createQueryBuilder(KitEntity, 'kit')
      .select([
        'kit.id',
        'kit.name',
        'kit.discountPercent',
        'kit.oneSetCoversGroup',
        'kit.oneDiscountedUnitPerSet',
        'kit.active',
        'kit.deleted',
      ])
      .leftJoinAndSelect('kit.targets', 'target');

    if (withItemDetails) {
      builder
        .leftJoin('target.item', this.itemJoinAlias, `${this.itemJoinAlias}.deleted IS NULL`)
        .addSelect(`${this.itemJoinAlias}.id`);
      this.joinItemDetails(builder);
    } else {
      builder
        .leftJoin('target.item', this.itemJoinAlias)
        .addSelect(`${this.itemJoinAlias}.id`)
        .leftJoin(`${this.itemJoinAlias}.group`, 'itemGroup')
        .addSelect('itemGroup.id');
    }

    builder
      .leftJoin('target.group', 'group')
      .addSelect([
        'group.id',
        'group.code',
      ])
      .leftJoin('group.translations', 'groupTranslation')
      .addSelect([
        'groupTranslation.id',
        'groupTranslation.name',
        'groupTranslation.lang',
      ]);

    return builder;
  };

  /**
   * Проверяет, занято ли название
   * @param manager - менеджер базы
   * @param name - название комплекта
   * @param excludeKitId - комплект, который можно не учитывать
   * @returns true, если такое название уже есть
   */
  private nameIsTaken = async (manager: EntityManager, name: string, excludeKitId?: number): Promise<boolean> => {
    const builder = manager.createQueryBuilder(KitEntity, 'kit')
      .withDeleted()
      .where('kit.name = :name', { name });

    if (!_.isNil(excludeKitId)) {
      builder.andWhere('kit.id != :excludeKitId', { excludeKitId });
    }

    return builder.getExists();
  };

  /**
   * Заменяет ссылки комплекта
   * @param manager - менеджер транзакции
   * @param kitId - id комплекта
   * @param discountTargets - на что действует скидка
   * @param includeTargets - что входит в комплект
   */
  private replaceTargets = async (
    manager: EntityManager,
    kitId: number,
    discountTargets: KitTargetInputInterface[],
    includeTargets: KitTargetInputInterface[],
  ): Promise<void> => {
    const targetRepo = manager.getRepository(KitTargetEntity);

    await targetRepo.createQueryBuilder()
      .delete()
      .where('kit_id = :kitId', { kitId })
      .execute();

    const rows = [
      ...discountTargets.map((kitTarget) => this.toTargetRow(kitId, KitTargetRoleEnum.DISCOUNT, kitTarget)),
      ...includeTargets.map((kitTarget) => this.toTargetRow(kitId, KitTargetRoleEnum.INCLUDE, kitTarget)),
    ];

    await targetRepo.save(rows);
  };

  /**
   * Готовит строку ссылки
   * @param kitId - id комплекта
   * @param role - скидка или состав
   * @param kitTarget - выбранный товар или группа
   * @returns сущность для сохранения
   */
  private toTargetRow = (kitId: number, role: KitTargetRoleEnum, kitTarget: KitTargetInputInterface): KitTargetEntity => ({
    kit: { id: kitId },
    role,
    item: kitTarget.itemId ? { id: kitTarget.itemId } : null,
    group: kitTarget.groupId ? { id: kitTarget.groupId } : null,
  }) as KitTargetEntity;

  /**
   * Собирает ответ API и считает размеры групп
   * @param kits - загруженные комплекты
   * @param lang - язык названий
   * @param manager - менеджер базы
   * @param hideDeletedItemTargets - скрыть ссылки на товары, которые не попали в соединение показа
   * @returns комплекты для клиента
   */
  private mapKits = async (
    kits: KitEntity[],
    lang: UserLangEnum,
    manager: EntityManager,
    hideDeletedItemTargets = false,
  ): Promise<KitInterface[]> => {
    const groupIds = this.groupIds(kits, true);
    const groupItemCounts = await this.countGroupItems(manager, groupIds);
    const groupCoverSources = await this.loadGroupCoverSources(manager, groupIds);

    return kits.map((kit) => ({
      ...this.kitFields(kit),
      includeTargets: this.mapDisplayTargets(kit.targets, KitTargetRoleEnum.INCLUDE, lang, groupItemCounts, groupCoverSources, hideDeletedItemTargets),
      discountTargets: this.mapDisplayTargets(kit.targets, KitTargetRoleEnum.DISCOUNT, lang, groupItemCounts, groupCoverSources, hideDeletedItemTargets),
    }));
  };

  /**
   * Поля комплекта без состава
   * @param kit - комплект из базы
   * @returns общие поля ответа
   */
  private kitFields = (kit: KitEntity): Omit<KitInterface, 'includeTargets' | 'discountTargets'> => ({
    id: kit.id,
    name: kit.name,
    discountPercent: kit.discountPercent,
    oneSetCoversGroup: kit.oneSetCoversGroup,
    oneDiscountedUnitPerSet: kit.oneDiscountedUnitPerSet,
    active: kit.active,
    deleted: kit.deleted ? new Date(kit.deleted).toISOString() : null,
  });

  /**
   * Оставляет ссылки одной роли
   * @param targets - ссылки комплекта
   * @param role - скидка или состав
   * @returns ссылки этой роли
   */
  private targetsByRole = (targets: KitTargetEntity[] | undefined, role: KitTargetRoleEnum) => (
    (targets ?? []).filter((kitTarget) => kitTarget.role === role)
  );

  /**
   * Проверяет, что товарная ссылка не попала в соединение показа
   * @param kitTarget - ссылка комплекта
   * @returns true, если товар скрыт мягким удалением
   */
  private isHiddenDeletedItemTarget = (kitTarget: KitTargetEntity): boolean => (
    !_.isNil(kitTarget.referencedItemId) && _.isNil(kitTarget.item?.id)
  );

  /**
   * Проверяет, что ссылку можно показать на витрине
   * @param kitTarget - ссылка комплекта
   * @returns true для группы или живого товара
   */
  private isStorefrontVisibleTarget = (kitTarget: KitTargetEntity): boolean => (
    !this.isHiddenDeletedItemTarget(kitTarget)
  );

  /**
   * Собирает ссылки одной роли для ответа показа
   * @param targets - ссылки комплекта
   * @param role - скидка или состав
   * @param lang - язык названий
   * @param groupItemCounts - размеры групп
   * @param groupCoverSources - обложки групп для витрины
   * @param hideDeletedItemTargets - скрыть ссылки на удалённые товары
   * @returns ссылки для клиента
   */
  private mapDisplayTargets = (
    targets: KitTargetEntity[] | undefined,
    role: KitTargetRoleEnum,
    lang: UserLangEnum,
    groupItemCounts: Map<number, number>,
    groupCoverSources: Map<number, string>,
    hideDeletedItemTargets: boolean,
  ): KitTargetInterface[] => {
    const roleTargets = this.targetsByRole(targets, role);
    const visibleTargets = hideDeletedItemTargets
      ? roleTargets.filter(this.isStorefrontVisibleTarget)
      : roleTargets;

    return visibleTargets.map((kitTarget) => this.mapTarget(kitTarget, lang, groupItemCounts, groupCoverSources));
  };

  /**
   * Подписывает удалённый товар в админке
   * @param itemId - id скрытого товара
   * @param lang - язык подписи
   * @returns текст с признаком удаления и номером товара
   */
  private deletedItemTargetName = (itemId: number, lang: UserLangEnum): string => (
    lang === UserLangEnum.RU ? `Удалён #${itemId}` : `Deleted #${itemId}`
  );

  /**
   * Преобразует ссылки комплекта в формат расчёта без карточек товаров
   * @param targets - ссылки комплекта
   * @param role - скидка или состав
   * @returns ссылки для calculateKitDiscount
   */
  private mapCalculationTargets = (targets: KitTargetEntity[] | undefined, role: KitTargetRoleEnum): KitTargetReference[] => (
    this.targetsByRole(targets, role).map((kitTarget) => mapKitCalculationTarget({
      id: kitTarget.id,
      itemId: kitTarget.item?.id ?? null,
      referencedItemId: kitTarget.referencedItemId ?? null,
      groupId: kitTarget.group?.id ?? null,
      referencedGroupId: kitTarget.referencedGroupId ?? null,
      itemGroupId: kitTarget.item?.group?.id ?? null,
    }))
  );

  /**
   * Собирает id групп из ссылок
   * @param kits - комплекты
   * @param includeItemGroup - учитывать группу самого товара
   * @returns уникальные id групп
   */
  private groupIds = (kits: KitEntity[], includeItemGroup = false): number[] => [...new Set(kits.flatMap((kit) => (
    (kit.targets ?? []).flatMap((kitTarget) => {
      const ids = [kitTarget.group?.id, kitTarget.referencedGroupId];

      if (includeItemGroup) {
        ids.push(kitTarget.item?.group?.id);
      }

      return ids.filter((id) => !_.isNil(id));
    })
  )))];

  /**
   * Считает неудалённые товары групп
   * @param manager - менеджер базы
   * @param groupIds - id групп
   * @returns количество товаров по id группы
   */
  private countGroupItems = async (manager: EntityManager, groupIds: number[]): Promise<Map<number, number>> => {
    const counts = new Map<number, number>();

    if (_.isEmpty(groupIds)) {
      return counts;
    }

    const rows = await manager.createQueryBuilder(ItemEntity, 'item')
      .innerJoin('item.group', 'itemGroup')
      .select('itemGroup.id', 'groupId')
      .addSelect('COUNT(item.id)', 'itemCount')
      .where('itemGroup.id IN (:...groupIds)', { groupIds })
      .andWhere('item.deleted IS NULL')
      .groupBy('itemGroup.id')
      .getRawMany<{ groupId: string; itemCount: string; }>();

    rows.forEach((row) => {
      counts.set(Number(row.groupId), Number(row.itemCount));
    });

    return counts;
  };

  /**
   * Собирает одну ссылку для ответа
   * @param kitTarget - ссылка из базы
   * @param lang - язык названия
   * @param groupItemCounts - размеры групп
   * @param groupCoverSources - обложки групп для витрины
   * @returns ссылка для клиента
   */
  private mapTarget = (
    kitTarget: KitTargetEntity,
    lang: UserLangEnum,
    groupItemCounts: Map<number, number>,
    groupCoverSources: Map<number, string> = new Map(),
  ): KitTargetInterface => {
    const item = kitTarget.item;
    const group = kitTarget.group ?? item?.group;
    const groupId = kitTarget.group?.id ?? kitTarget.referencedGroupId ?? null;
    const image = item?.images?.slice().sort((left, right) => (left.order ?? 0) - (right.order ?? 0))[0];
    const groupCoverSrc = !_.isNil(groupId) ? groupCoverSources.get(groupId) : undefined;
    const deletedItemId = kitTarget.referencedItemId;
    const deletedItemName = this.isHiddenDeletedItemTarget(kitTarget) && !_.isNil(deletedItemId)
      ? this.deletedItemTargetName(deletedItemId, lang)
      : null;

    return {
      id: kitTarget.id,
      role: kitTarget.role,
      itemId: item?.id ?? kitTarget.referencedItemId ?? null,
      groupId,
      itemGroupId: item?.group?.id ?? null,
      name: item
        ? this.translationName(item.translations, lang)
        : deletedItemName ?? this.translationName(group?.translations, lang),
      price: item ? item.price : null,
      discountPrice: item ? item.discountPrice : null,
      imageSrc: image?.posterSrc ?? image?.src ?? groupCoverSrc ?? null,
      translateName: item?.translateName ?? null,
      groupCode: group?.code ?? null,
      groupName: this.translationName(group?.translations, lang),
      groupItemCount: _.isNil(groupId) ? null : groupItemCounts.get(groupId) ?? 0,
    };
  };

  /**
   * Берёт перевод нужного языка
   * @param translations - переводы сущности
   * @param lang - нужный язык
   * @returns название или null
   */
  private translationName = (translations: { lang: UserLangEnum; name: string; }[] | undefined, lang: UserLangEnum): string | null => {
    if (_.isEmpty(translations)) {
      return null;
    }

    return translations?.find((translation) => translation.lang === lang)?.name
      ?? translations?.[0]?.name
      ?? null;
  };

  /**
   * Загружает группы для дерева
   * @param manager - менеджер базы
   * @param lang - язык названия
   * @param search - часть названия
   * @returns узлы групп
   */
  private loadGroups = async (manager: EntityManager, lang: UserLangEnum, search?: string): Promise<KitTreeNodeInterface[]> => {
    const builder = manager.createQueryBuilder(ItemGroupEntity, 'itemGroup')
      .select([
        'itemGroup.id',
        'itemGroup.code',
      ])
      .leftJoin('itemGroup.translations', 'translation')
      .addSelect([
        'translation.id',
        'translation.name',
        'translation.lang',
      ])
      .orderBy('itemGroup.id', 'ASC');

    if (search) {
      builder.andWhere('translation.name ILIKE :search', { search: `%${search}%` });
    }

    const groups = await builder.getMany();
    const coverSources = await this.loadGroupCoverSources(manager, groups.map(({ id }) => id));

    return groups.map((group) => ({
      value: `group:${group.id}`,
      title: this.translationName(group.translations, lang) ?? group.code,
      isLeaf: false,
      itemId: null,
      groupId: group.id,
      price: null,
      imageSrc: coverSources.get(group.id) ?? null,
    }));
  };

  /**
   * Находит обложку группы: если их несколько, берёт обложку более новой версии сайта
   * @param manager - менеджер базы
   * @param groupIds - номера групп
   * @returns адрес обложки по номеру группы
   */
  private loadGroupCoverSources = async (manager: EntityManager, groupIds: number[]): Promise<Map<number, string>> => {
    if (_.isEmpty(groupIds)) {
      return new Map();
    }

    const covers = await manager.createQueryBuilder(ImageEntity, 'image')
      .setParameters({
        coverType: CoverTypeEnum.GROUP_IMAGE,
        groupIds,
      })
      .select([
        'image.id',
        'image.name',
        'image.path',
        'image.coverOrder',
        'image.siteVersion',
      ])
      .where('image.coverType = :coverType')
      .andWhere('image.coverOrder IN (:...groupIds)')
      .getMany();

    const coverByGroupId = new Map<number, ImageEntity>();
    covers.forEach((cover) => {
      if (_.isNil(cover.coverOrder)) {
        return;
      }

      const currentCover = coverByGroupId.get(cover.coverOrder);
      if (!currentCover || (cover.siteVersion ?? 0) > (currentCover.siteVersion ?? 0)) {
        coverByGroupId.set(cover.coverOrder, cover);
      }
    });

    return new Map([...coverByGroupId.entries()].map(([groupId, cover]) => [groupId, cover.posterSrc ?? cover.src]));
  };

  /**
   * Загружает товары для дерева
   * @param manager - менеджер базы
   * @param lang - язык названия
   * @param filter - группа, строка поиска или номера товаров
   * @returns узлы товаров
   */
  private loadItems = async (
    manager: EntityManager,
    lang: UserLangEnum,
    filter: { groupId?: number; search?: string; itemIds?: number[]; },
  ): Promise<KitTreeNodeInterface[]> => {
    const builder = manager.createQueryBuilder(ItemEntity, 'item')
      .select([
        'item.id',
        'item.price',
        'item.discountPrice',
      ])
      .leftJoin('item.translations', 'translation')
      .addSelect([
        'translation.id',
        'translation.name',
        'translation.lang',
      ])
      .leftJoin('item.images', 'image', 'image.deleted IS NULL AND image.tryOn = FALSE')
      .addSelect([
        'image.id',
        'image.name',
        'image.path',
        'image.order',
      ])
      .leftJoin('item.group', 'itemGroup')
      .addSelect([
        'itemGroup.id',
      ])
      .leftJoin('itemGroup.translations', 'groupTranslation')
      .addSelect([
        'groupTranslation.id',
        'groupTranslation.name',
        'groupTranslation.lang',
      ])
      .where('item.deleted IS NULL')
      .addOrderBy('image.order', 'ASC');

    if (filter.groupId) {
      builder.andWhere('itemGroup.id = :groupId', { groupId: filter.groupId });
    }

    if (!_.isEmpty(filter.itemIds)) {
      builder.andWhere('item.id IN (:...itemIds)', { itemIds: filter.itemIds });
    }

    if (filter.search) {
      builder
        .setParameter('search', `%${filter.search}%`)
        .andWhere(new Brackets((queryBuilder) => {
          queryBuilder
            .where('translation.name ILIKE :search')
            .orWhere('groupTranslation.name ILIKE :search')
            .orWhere('CAST(item.price AS TEXT) ILIKE :search');
        }));
    }

    const items = await builder.getMany();

    return items.map((item) => {
      const name = this.translationName(item.translations, lang) ?? '';
      const groupName = this.translationName(item.group?.translations, lang) ?? '';
      const showcasePrice = item.price - item.discountPrice;
      const image = item.images?.slice().sort((left, right) => (left.order ?? 0) - (right.order ?? 0))[0];

      return {
        value: `item:${item.id}`,
        title: [name, groupName, `${showcasePrice} ₽`].filter(Boolean).join(' · '),
        isLeaf: true,
        itemId: item.id,
        groupId: item.group?.id ?? null,
        price: showcasePrice,
        imageSrc: image?.posterSrc ?? image?.src ?? null,
      };
    });
  };
}
