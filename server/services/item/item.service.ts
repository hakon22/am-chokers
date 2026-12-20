import path from 'path';

import { Container, Singleton } from 'typescript-ioc';
import { Brackets, In, type SelectQueryBuilder } from 'typeorm';
import ExcelJS, { type Anchor } from 'exceljs';
import moment from 'moment';
import _ from 'lodash';

import { OrderPositionEntity } from '@server/db/entities/order.position.entity';
import { ItemEntity } from '@server/db/entities/item.entity';
import { TransactionStatusEnum } from '@server/types/acquiring/enums/transaction.status.enum';
import { OrderStatusEnum } from '@server/types/order/enums/order.status.enum';
import { ItemTranslateEntity } from '@server/db/entities/item.translate.entity';
import { DeferredPublicationEntity } from '@server/db/entities/deferred.publication.entity';
import { ItemGroupEntity } from '@server/db/entities/item.group.entity';
import { TranslationHelper } from '@server/utilities/translation.helper';
import { getMoscowDayStart, getMoscowTomorrowStart } from '@server/utilities/moscow-time';
import { UploadPathService } from '@server/services/storage/upload.path.service';
import { BullMQQueuesService } from '@microservices/sender/queues/bull-mq-queues.service';
import { DeferredPublicationService } from '@server/services/deferred-publication/deferred-publication.service';
import { ImageService } from '@server/services/storage/image.service';
import { GradeService } from '@server/services/rating/grade.service';
import { ItemGroupService } from '@server/services/item/item.group.service';
import { ImageEntity } from '@server/db/entities/image.entity';
import { catalogPath, routes } from '@/routes';
import { translate } from '@/utilities/translate';
import { adjustPriceByPercentAndMultiple, MIN_ITEM_PRICE_AFTER_ADJUST } from '@server/utilities/item-price-adjust';
import { buildTelegramPublishPayload } from '@server/utilities/build-telegram-publish-payload';
import { UploadPathEnum } from '@server/utilities/enums/upload.path.enum';
import { ItemSortEnum } from '@server/types/item/enums/item.sort.enum';
import { DateFormatEnum } from '@/utilities/enums/date.format.enum';
import { isRasterProductImageSrc } from '@server/utilities/is-raster-product-image-src';
import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import { RedisKeyEnum } from '@server/types/db/enums/redis-key.enum';
import type { SynchronizationCacheInterface } from '@server/types/db/synchronization-cache.interface';
import type { ItemQueryInterface } from '@server/types/item/item.query.interface';
import type { ItemOptionsInterface } from '@server/types/item/item.options.interface';
import type { ParamsIdInterface } from '@server/types/params.id.interface';
import type { PaginationQueryInterface } from '@server/types/pagination.query.interface';
import type { PublishTelegramInterface } from '@/slices/appSlice';
import type { CacheInfoInterface } from '@server/types/db/cache-info.interface';
import type { PassportRequestInterface } from '@server/types/user/user.request.interface';
import {
  ItemHistoryService,
  ITEM_HISTORY_FIELD_DELETED,
  ITEM_HISTORY_FIELD_OUT_STOCK,
  ITEM_HISTORY_FIELD_PRICE,
} from '@server/services/item/item.history.service';

@Singleton
export class ItemService extends TranslationHelper {
  private readonly imageService = Container.get(ImageService);

  private readonly gradeService = Container.get(GradeService);

  private readonly uploadPathService = Container.get(UploadPathService);

  private readonly bullMQQueuesService = Container.get(BullMQQueuesService);

  private readonly deferredPublicationService = Container.get(DeferredPublicationService);

  private readonly itemHistoryService = Container.get(ItemHistoryService);

  private readonly tryOnRasterImageNamePattern = '\\.(jpe?g|png|webp|gif)$';

  /** Размер чанка для пакетных запросов при массовых изменениях товаров (внутри одной транзакции) */
  private readonly itemBulkChunkSize = 20;

  /**
   * Ограничивает выборку товарами без фото примерки в группах, где AI-примерка включена
   * @param builder - TypeORM query builder товаров
   */
  private applyWithoutTryOnFilter = (builder: SelectQueryBuilder<ItemEntity>): void => {
    if (!this.sqlHelpersService.hasJoin(builder, 'group')) {
      builder.leftJoin('item.group', 'group');
    }
    if (!this.sqlHelpersService.hasJoin(builder, 'groupTryOn')) {
      builder.leftJoin('group.tryOn', 'groupTryOn');
    }
    builder
      .andWhere('"groupTryOn"."is_enabled" = TRUE')
      .andWhere('"groupTryOn"."vto_type" IS NOT NULL')
      .andWhere(`
        NOT EXISTS (
          SELECT 1
          FROM "chokers"."image" AS "tryOnImage"
          WHERE "tryOnImage"."item_id" = "item"."id"
            AND "tryOnImage"."deleted" IS NULL
            AND "tryOnImage"."try_on" = TRUE
            AND "tryOnImage"."name" ~* :tryOnRasterImageNamePattern
        )
      `)
      .setParameter('tryOnRasterImageNamePattern', this.tryOnRasterImageNamePattern);
  };

  /**
   * Фильтрует каталог по группам и отдельным товарам
   * @param builder - запрос товаров
   * @param query - groupIds и itemIds из query каталога
   */
  private applyGroupAndItemIdsFilter = (builder: SelectQueryBuilder<ItemEntity>, query?: ItemQueryInterface): void => {
    const { groupIds, itemIds } = query ?? {};

    const hasGroupIds = !_.isEmpty(groupIds);
    const hasItemIds = !_.isEmpty(itemIds);

    if (!hasGroupIds && !hasItemIds) {
      return;
    }

    if (hasGroupIds && hasItemIds) {
      if (!this.sqlHelpersService.hasJoin(builder, 'group')) {
        builder.leftJoin('item.group', 'group');
      }

      builder.andWhere(new Brackets((queryBuilder) => {
        queryBuilder
          .where('item.group IN (:...groupIds)', { groupIds })
          .orWhere('item.id IN (:...itemIds)', { itemIds });
      }));

      return;
    }

    if (hasGroupIds) {
      if (!this.sqlHelpersService.hasJoin(builder, 'group')) {
        builder.leftJoin('item.group', 'group');
      }

      builder.andWhere('item.group IN (:...groupIds)', { groupIds });

      return;
    }

    builder.andWhere('item.id IN (:...itemIds)', { itemIds });
  };

  private createQueryBuilder = (query?: ItemQueryInterface, options?: ItemOptionsInterface) => {
    const manager = options?.manager || this.databaseService.getManager();

    const builder = manager.createQueryBuilder(ItemEntity, 'item');

    if (options?.onlyIds) {
      builder
        .select('item.id')
        .distinct(true);

      if (query?.sort) {
        switch (query.sort) {
        case ItemSortEnum.BY_RATING:
          builder
            .leftJoin('item.rating', 'rating')
            .addSelect('rating.rating')
            .orderBy('rating.rating', 'DESC', 'NULLS LAST');
          break;
        case ItemSortEnum.BY_OVER_PRICE:
          builder
            .addSelect('(item.price - item.discountPrice)', 'diff_price')
            .orderBy('diff_price', 'DESC');
          break;
        case ItemSortEnum.BY_LOWER_PRICE:
          builder
            .addSelect('(item.price - item.discountPrice)', 'diff_price')
            .orderBy('diff_price', 'ASC');
          break;
        case ItemSortEnum.BY_PUBLICATION_DATE:
          builder
            .addSelect('item.publicationDate')
            .orderBy('item.publicationDate', 'ASC');
          break;
        }
      } else {
        builder.orderBy('item.id', 'DESC');
      }

      if (query?.collectionIds?.length) {
        builder.leftJoin('item.collection', 'collection');
      }
      if (query?.compositionIds?.length) {
        builder.leftJoin('item.compositions', 'compositions');
      }
      if (query?.colorIds?.length) {
        builder.leftJoin('item.colors', 'colors');
      }
      if (query?.groupIds?.length || query?.groupCode) {
        builder.leftJoin('item.group', 'group');
      }
      if (!_.isNil(query?.limit) && !_.isNil(query?.offset) && !options?.ids?.length) {
        builder
          .limit(query.limit)
          .offset(query.offset);
      }
      if (query?.search) {
        builder
          .setParameter('search', `%${query.search.trim()}%`)
          .leftJoin('item.translations', 'translations')
          .andWhere(new Brackets((qb) => {
            qb
              .orWhere('translations.name ILIKE :search')
              .orWhere('translations.description ILIKE :search');
          }));
      }
    } else {
      builder
        .select([
          'item.id',
          'item.created',
          'item.deleted',
          'item.outStock',
          'item.price',
          'item.discount',
          'item.discountPrice',
          'item.new',
          'item.bestseller',
          'item.order',
          'item.translateName',
          'item.publicationDate',
          'item.yookassaInvoiceId',
        ])
        .leftJoin('item.translations', 'translations')
        .addSelect([
          'translations.id',
          'translations.name',
          'translations.description',
          'translations.length',
          'translations.lang',
        ])
        .leftJoin('item.images', 'images', 'images.deleted IS NULL')
        .addSelect([
          'images.id',
          'images.name',
          'images.path',
          'images.order',
          'images.deleted',
          'images.tryOn',
        ])
        .leftJoin('item.rating', 'rating')
        .addSelect([
          'rating.rating',
        ])
        .leftJoin('item.message', 'message')
        .addSelect([
          'message.id',
          'message.created',
          'message.send',
        ])
        .leftJoinAndSelect('item.group', 'group')
        .leftJoin('group.translations', 'groupTranslations')
        .addSelect([
          'groupTranslations.name',
          'groupTranslations.description',
          'groupTranslations.lang',
        ])
        .leftJoin('group.tryOn', 'groupTryOn')
        .addSelect([
          'groupTryOn.id',
          'groupTryOn.isEnabled',
          'groupTryOn.vtoType',
          'groupTryOn.validationPromptType',
        ])
        .addOrderBy('item.deleted IS NOT NULL', 'ASC')
        .addOrderBy('images.order', 'ASC');
    }

    if (query?.sort) {
      switch (query.sort) {
      case ItemSortEnum.BY_RATING:
        builder.orderBy('rating.rating', 'DESC', 'NULLS LAST');
        break;
      case ItemSortEnum.BY_OVER_PRICE:
        builder.orderBy('(item.price - item.discountPrice)', 'DESC');
        break;
      case ItemSortEnum.BY_LOWER_PRICE:
        builder.orderBy('(item.price - item.discountPrice)', 'ASC');
        break;
      case ItemSortEnum.BY_PUBLICATION_DATE:
        builder.orderBy('item.publicationDate', 'ASC');
        break;
      }
    } else {
      builder.orderBy('item.id', 'DESC');
    }

    if (query?.withDeleted) {
      builder.andWhere(new Brackets((qb) => {
        qb
          .andWhere('item.deleted IS NOT NULL')
          .orWhere('item.deleted IS NULL');
      }));
    } else {
      builder.andWhere('item.deleted IS NULL');
    }
    if (query?.id) {
      builder.andWhere('item.id = :id', { id: query.id });
    }
    if (query?.names?.length) {
      builder.andWhere('translations.name IN(:...names)', { names: query.names });
    }
    if (query?.translateName) {
      builder.andWhere('item.translateName = :translateName', { translateName: query.translateName });
    }
    this.applyGroupAndItemIdsFilter(builder, query);
    if (query?.collectionIds?.length) {
      builder.andWhere('item.collection IN(:...collectionIds)', { collectionIds: query.collectionIds });
    }
    if (query?.compositionIds?.length) {
      if (!this.sqlHelpersService.hasJoin(builder, 'compositions')) {
        builder.leftJoin('item.compositions', 'compositions');
      }
      builder.andWhere('compositions.id IN(:...compositionIds)', { compositionIds: query.compositionIds });
    }
    if (query?.colorIds?.length) {
      if (!this.sqlHelpersService.hasJoin(builder, 'colors')) {
        builder.leftJoin('item.colors', 'colors');
      }
      builder.andWhere('colors.id IN(:...colorIds)', { colorIds: query.colorIds });
    }
    if (query?.from) {
      builder.andWhere('(item.price - item.discountPrice) >= :from', { from: query.from });
    }
    if (query?.to) {
      builder.andWhere('(item.price - item.discountPrice) <= :to', { to: query.to });
    }
    if (query?.new) {
      builder.andWhere('item.new');
    }
    if (query?.bestseller) {
      builder.andWhere('item.bestseller');
    }
    if (query?.inStock) {
      builder.andWhere('item.outStock IS NULL');
    }
    if (query?.outOfStock) {
      builder.andWhere('item.outStock IS NOT NULL');
    }
    if (query?.withoutTryOn) {
      this.applyWithoutTryOnFilter(builder);
    }
    if (query?.groupCode) {
      if (!this.sqlHelpersService.hasJoin(builder, 'group')) {
        builder.leftJoin('item.group', 'group');
      }
      builder.andWhere('group.code = :groupCode', { groupCode: query.groupCode });
    }
    if (query?.excludeIds?.length) {
      builder.andWhere('item.id NOT IN(:...excludeIds)', { excludeIds: query.excludeIds });
    }
    if (!query?.withNotPublished) {
      builder.andWhere('item.publicationDate IS NULL');
    }
    if (query?.onlyNotPublished) {
      builder.andWhere('item.publicationDate IS NOT NULL');
    }
    if (options?.ids?.length) {
      builder.andWhere('item.id IN(:...ids)', { ids: options.ids });
    }
    if (options?.withoutCache) {
      if (options?.withGrades) {
        builder
          .leftJoin('item.grades', 'grades', 'grades.checked = true')
          .addSelect('grades.id');
      }
      if (options?.fullItem) {
        if (!this.sqlHelpersService.hasJoin(builder, 'compositions')) {
          builder.leftJoin('item.compositions', 'compositions');
        }
        if (!this.sqlHelpersService.hasJoin(builder, 'colors')) {
          builder.leftJoin('item.colors', 'colors');
        }
        builder
          .leftJoinAndSelect('item.collection', 'collection')
          .leftJoin('collection.translations', 'collectionTranslations')
          .addSelect([
            'collectionTranslations.name',
            'collectionTranslations.lang',
          ])
          .addSelect([
            'compositions.id',
            'compositions.deleted',
          ])
          .leftJoin('compositions.translations', 'compositionsTranslations')
          .addSelect([
            'compositionsTranslations.name',
            'compositionsTranslations.lang',
          ])
          .addSelect([
            'colors.id',
            'colors.hex',
            'colors.deleted',
          ])
          .leftJoin('colors.translations', 'colorsTranslations')
          .addSelect([
            'colorsTranslations.name',
            'colorsTranslations.lang',
          ])
          .leftJoin('item.deferredPublication', 'deferredPublication')
          .addSelect([
            'deferredPublication.id',
            'deferredPublication.date',
            'deferredPublication.description',
            'deferredPublication.isPublished',
          ]);
      }
    }

    return builder;
  };

  public exist = async (query: ItemQueryInterface, options?: ItemOptionsInterface) => {
    const builder = this.createQueryBuilder({ ...query, withDeleted: true }, options);

    const isExist = await builder.getExists();

    return isExist;
  };

  public findOne = async (params: ParamsIdInterface, lang: UserLangEnum, query?: ItemQueryInterface, options?: ItemOptionsInterface) => {
    if (!options?.withoutCache) {
      if (!options) {
        options = {};
      }
      options.onlyIds = true;
    }

    const builder = this.createQueryBuilder({ ...query, id: params.id }, options);

    const item = await builder.getOne();

    if (!item) {
      throw new Error(lang === UserLangEnum.RU
        ? `Товара с номером #${params.id} не существует.`
        : `Item with number #${params.id} does not exist.`);
    }

    if (options?.withoutCache) {
      return item;
    }

    const redisItem = await this.redisService.getItemById<ItemEntity>(RedisKeyEnum.ITEM_BY_ID, item.id);

    if (!redisItem) {
      throw new Error(lang === UserLangEnum.RU
        ? `Товара с номером #${params.id} не существует в кэше.`
        : `Item with number #${params.id} does not exist in cache.`);
    }

    return redisItem;
  };

  public findMany = async (query?: ItemQueryInterface, options?: ItemOptionsInterface) => {
    if (!options?.withoutCache) {
      if (!options) {
        options = {};
      }
      options.onlyIds = true;
    }

    const builder = this.createQueryBuilder(query, options);

    const items = await builder.getMany();

    return options?.withoutCache
      ? items
      : this.redisService.getItemsByIds<ItemEntity>(RedisKeyEnum.ITEM_BY_ID, items.map(({ id }) => id));
  };

  public getList = async (query: ItemQueryInterface): Promise<[ItemEntity[], number]> => {
    const idsBuilder = this.createQueryBuilder(query, { ...query, onlyIds: true });

    const [ids, count] = await idsBuilder.getManyAndCount();

    const items = await this.findMany(query, { withGrades: true, ids: ids.map(({ id }) => id) });

    return [items, count];
  };

  public search = async (query: ItemQueryInterface, lang: UserLangEnum): Promise<{ name?: string; image: ImageEntity; }[]> => {
    const idsBuilder = this.createQueryBuilder(query, { ...query, onlyIds: true });

    const ids = await idsBuilder.getMany();

    const items = await this.findMany(query, { withGrades: true, ids: ids.map(({ id }) => id) });

    const shortItems = items.map((item) => ({ id: item.id, name: item.translations.find((translate) => translate.lang === lang)?.name, image: item.images[0] }));

    return shortItems;
  };

  public createOne = async (body: ItemEntity, images: ImageEntity[], user: PassportRequestInterface) => {
    const { lang } = user;
    const isExist = await this.exist({ names: body.translations.map((translation) => translation.name) });

    if (isExist) {
      return { code: 2 };
    }

    if (!_.isEmpty(body.deferredPublication)) {
      body.deferredPublication.description = body.deferredPublication.description || body.translations.find((translation) => translation.lang === UserLangEnum.RU)?.description as string;

      if (moment(body.deferredPublication.date).isBefore(moment())) {
        throw new Error(lang === UserLangEnum.RU
          ? 'Дата публикации в Telegram не должна быть в прошедшем времени'
          : 'The publication date in Telegram must not be in the past tense');
      }
    }

    if (body.publicationDate && moment(body.publicationDate).isBefore(moment())) {
      throw new Error(lang === UserLangEnum.RU
        ? 'Дата публикации товара на сайт не должна быть в прошедшем времени'
        : 'The item publication date in site must not be in the past tense');
    }

    if (body.deferredPublication && body.publicationDate) {
      if (moment(body.deferredPublication.date).isBefore(moment(body.publicationDate), 'minutes')) {
        throw new Error(lang === UserLangEnum.RU
          ? 'Дата публикации в Telegram не должна быть раньше даты публикации товара'
          : 'The publication date in Telegram should not be earlier than the product publication date');
      }
    }

    body.translateName = translate(body.translations.find((translation) => translation.lang === UserLangEnum.RU)?.name);

    const item = await this.databaseService.getManager().transaction(async (manager) => {
      const { deferredPublication, ...rest } = body;

      const created = await this.createEntityWithTranslations(ItemEntity, ItemTranslateEntity, rest, 'item', manager);

      this.uploadPathService.checkFolder(UploadPathEnum.ITEM, created.id);

      await this.imageService.processingImages(images, UploadPathEnum.ITEM, created.id, manager);

      if (!_.isEmpty(deferredPublication)) {
        deferredPublication.item = { id: created.id } as ItemEntity;
        await this.deferredPublicationService.createOne(deferredPublication, lang, { manager });
      }

      const createdItem = await this.findOne({ id: created.id }, lang, { withNotPublished: true, withDeleted: true }, { manager, withGrades: true, fullItem: true, withoutCache: true });
      await this.itemHistoryService.recordItemCreated(manager, createdItem.id, user, createdItem.created);
      return createdItem;
    });

    const url = this.getUrl(item);

    this.uploadPathService.createSitemap(url);

    await this.redisService.updateItemById(RedisKeyEnum.ITEM_BY_ID, item);

    return { code: 1, item, url };
  };

  public updateOne = async (params: ParamsIdInterface, body: ItemEntity, user: PassportRequestInterface) => {
    const { lang } = user;
    const beforeItem = await this.findOne(params, lang, { withDeleted: true, withNotPublished: true }, { withoutCache: true, fullItem: true, withGrades: true });
    const oldTranslations = beforeItem.translations;

    const isExist = await this.exist({ names: body.translations.map((translation) => translation.name), excludeIds: [beforeItem.id] });

    if (isExist) {
      return { code: 2 };
    }

    const updated = await this.databaseService.getManager().transaction(async (manager) => {
      const itemRepo = manager.getRepository(ItemEntity);
      const itemTranslateRepo = manager.getRepository(ItemTranslateEntity);

      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { grades, translations, ...rest } = body;

      const oldNameRu = oldTranslations.find((translation) => translation.lang === UserLangEnum.RU)?.name;
      const newNameRu = translations.find((translation) => translation.lang === UserLangEnum.RU)?.name;

      if (oldNameRu !== newNameRu) {
        rest.translateName = translate(newNameRu);
      }

      await this.syncTranslations(itemTranslateRepo, translations, oldTranslations, beforeItem, 'item');

      await itemRepo.save(rest);

      await this.imageService.processingImages(body.images, UploadPathEnum.ITEM, rest.id, manager);

      const nextItem = await this.findOne(params, lang, { withNotPublished: true, withDeleted: true }, { manager, withGrades: true, fullItem: true, withoutCache: true });
      const deltas = this.itemHistoryService.buildDeltasBetweenItems(beforeItem, nextItem);
      if (!_.isEmpty(deltas)) {
        await this.itemHistoryService.persistDeltas(manager, nextItem.id, user, deltas);
      }
      return nextItem;
    });

    const [grades] = await this.getGrades(params, { limit: 10, offset: 0 });
    updated.grades = grades;

    const url = this.getUrl(updated);

    if ((updated.group.code !== beforeItem.group.code) || (updated.translateName !== beforeItem.translateName)) {
      const oldUrl = this.getUrl(beforeItem);

      this.uploadPathService.updateSitemap(oldUrl, url);
    }

    await this.redisService.updateItemById(RedisKeyEnum.ITEM_BY_ID, updated);

    return { code: 1, item: updated, url };
  };

  public partialUpdateOne = async (params: ParamsIdInterface, body: ItemEntity, user: PassportRequestInterface) => {
    const { lang } = user;
    const beforeItem = await this.findOne(params, lang, { withDeleted: true, withNotPublished: true }, { withoutCache: true, fullItem: true, withGrades: true });
    const oldTranslations = beforeItem.translations;

    if (body.translations && body.translations.find((translation) => translation.lang === UserLangEnum.RU)?.name !== oldTranslations.find((translation) => translation.lang === UserLangEnum.RU)?.name) {
      const isExist = await this.exist({ names: body.translations.map((translation) => translation.name), excludeIds: [beforeItem.id] });

      if (isExist) {
        return { code: 2 };
      }
    }

    const updated = await this.databaseService.getManager().transaction(async (manager) => {
      const itemRepo = manager.getRepository(ItemEntity);
      const itemTranslateRepo = manager.getRepository(ItemTranslateEntity);
      const deferredPublicationRepo = manager.getRepository(DeferredPublicationEntity);

      if (body.translations?.length) {
        const oldNameRu = oldTranslations.find((translation) => translation.lang === UserLangEnum.RU)?.name;
        const newNameRu = body.translations.find((translation) => translation.lang === UserLangEnum.RU)?.name;

        if (oldNameRu !== newNameRu) {
          body.translateName = translate(newNameRu);
        }

        await this.syncTranslations(itemTranslateRepo, body.translations, oldTranslations, beforeItem, 'item');
      }

      if (body.message === null && beforeItem.deferredPublication) {
        await deferredPublicationRepo.softRemove(beforeItem.deferredPublication);
      }

      await itemRepo.update(params, body);

      await this.imageService.processingImages(body.images, UploadPathEnum.ITEM, beforeItem.id, manager);

      const nextItem = await this.findOne(params, lang, { withNotPublished: true, withDeleted: true }, { manager, withGrades: true, fullItem: true, withoutCache: true });
      const deltas = this.itemHistoryService.buildDeltasBetweenItems(beforeItem, nextItem);
      if (!_.isEmpty(deltas)) {
        await this.itemHistoryService.persistDeltas(manager, nextItem.id, user, deltas);
      }
      return nextItem;
    });

    const [grades] = await this.getGrades(params, { limit: 10, offset: 0 });
    updated.grades = grades;

    const url = this.getUrl(updated);

    if ((updated.group.code !== beforeItem.group.code) || (updated.translateName !== beforeItem.translateName)) {
      const oldUrl = this.getUrl(beforeItem);

      this.uploadPathService.updateSitemap(oldUrl, url);
    }

    await this.redisService.updateItemById(RedisKeyEnum.ITEM_BY_ID, updated);

    return { code: 1, item: updated, url };
  };

  public publishToTelegram = async (params: ParamsIdInterface, user: PassportRequestInterface, body?: PublishTelegramInterface) => {
    const { lang } = user;
    const isRu = lang === UserLangEnum.RU;

    if (!process.env.TELEGRAM_GROUP_ID) {
      throw new Error(isRu
        ? 'Не указана группа для отправки в Telegram'
        : 'No group specified for sending to Telegram');
    }

    const beforeItem = await this.findOne(params, lang, { withNotPublished: true });

    if (beforeItem.images.filter((image) => !image.tryOn).length < 2) {
      throw new Error(isRu
        ? 'Для публикации в группу Telegram товар должен иметь более одной фотографии'
        : 'To be published in a Telegram group, a item must have more than one photo');
    }

    if (beforeItem.message?.send) {
      throw new Error(isRu
        ? 'Товар уже опубликован!'
        : 'The item has already been published!');
    }

    if (body && body.date && body.description) {
      const deferredPublicationBody = {
        date: body.date,
        item: { id: beforeItem.id },
        description: body.description || beforeItem.translations.find((translation) => translation.lang === UserLangEnum.RU)?.description as string,
      } as DeferredPublicationEntity;

      if (moment(deferredPublicationBody.date).isBefore(moment())) {
        throw new Error(isRu
          ? 'Дата публикации не должна быть в прошедшем времени'
          : 'The publication date must not be in the past tense');
      }

      beforeItem.deferredPublication = await this.deferredPublicationService.createOne(deferredPublicationBody, lang);
      await this.redisService.updateItemById(RedisKeyEnum.ITEM_BY_ID, beforeItem);
    } else {
      if (!_.isNil(beforeItem.deferredPublication)) {
        await DeferredPublicationEntity.softRemove(beforeItem.deferredPublication);
        beforeItem.deferredPublication = null;
        await this.redisService.updateItemById(RedisKeyEnum.ITEM_BY_ID, beforeItem);
      }

      this.publishProcess(beforeItem, body?.description);
    }

    const afterItem = await this.findOne(params, lang, { withNotPublished: true });
    const manager = this.databaseService.getManager();
    const deltas = this.itemHistoryService.buildDeltasBetweenItems(beforeItem, afterItem);
    if (!_.isEmpty(deltas)) {
      await this.itemHistoryService.persistDeltas(manager, afterItem.id, user, deltas);
    }

    return afterItem;
  };

  public getLinks = async () => {
    const manager = this.databaseService.getManager();

    const itemBuilder = manager.createQueryBuilder(ItemEntity, 'item')
      .select('item.translateName');

    const itemGroupBuilder = manager.createQueryBuilder(ItemGroupEntity, 'itemGroup')
      .select('itemGroup.code');

    const [items, itemGroups] = await Promise.all([
      itemBuilder.getMany(),
      itemGroupBuilder.getMany(),
    ]);

    const links = new Set<string>();

    items.forEach(({ translateName }) => links.add(translateName));
    itemGroups.forEach(({ code }) => links.add(code));

    return [...links];
  };

  public getSpecials = async (isAdmin: boolean, isFull?: boolean) => {
    const builder = this.createQueryBuilder({}, { onlyIds: true })
      .andWhere(new Brackets(qb => {
        qb
          .orWhere('item.new')
          .orWhere(new Brackets(qb2 => {
            qb2.andWhere('item.bestseller');
            if (!isAdmin || (isAdmin && !isFull)) {
              qb2.andWhere('item.order IS NOT NULL');
            }
          }))
          .orWhere(new Brackets(qb3 => {
            qb3.andWhere('item.collection IS NOT NULL');
            if (!isAdmin || (isAdmin && !isFull)) {
              qb3.andWhere('item.order IS NOT NULL');
            }
          }));
      }));

    const ids = await builder.getMany();

    return this.redisService.getItemsByIds<ItemEntity>(RedisKeyEnum.ITEM_BY_ID, ids.map(({ id }) => id));
  };

  /**
   * Возвращает топ товаров по продажам среди оплаченных заказов с обязательным рейтингом
   * @param limit - максимальное число товаров (1–4)
   * @returns массив товаров из кэша Redis в порядке популярности
   */
  public getTopSalesHits = async (limit = 4): Promise<ItemEntity[]> => {
    const manager = this.databaseService.getManager();
    const normalizedLimit = Math.min(4, Math.max(1, limit));

    const rows = await manager.createQueryBuilder(OrderPositionEntity, 'position')
      .setParameters({
        paidStatus: TransactionStatusEnum.PAID,
        canceledStatus: OrderStatusEnum.CANCELED,
      })
      .innerJoin('position.item', 'item')
      .innerJoin('position.order', 'order')
      .innerJoin('order.transactions', 'transaction', 'transaction.status = :paidStatus')
      .innerJoin('item.rating', 'rating')
      .where('order.deleted IS NULL')
      .andWhere('order.status != :canceledStatus')
      .andWhere('item.deleted IS NULL')
      .andWhere('item.publicationDate IS NULL')
      .andWhere('position.deleted IS NULL')
      .select('item.id', 'itemId')
      .groupBy('item.id')
      .addGroupBy('rating.rating')
      .orderBy('SUM(position.count)', 'DESC')
      .addOrderBy('rating.rating', 'DESC')
      .limit(normalizedLimit)
      .getRawMany<{ itemId: number; }>();

    const itemIds = rows.map(({ itemId }) => itemId);

    if (_.isEmpty(itemIds)) {
      return [];
    }

    return this.redisService.getItemsByIds<ItemEntity>(RedisKeyEnum.ITEM_BY_ID, itemIds);
  };

  public getByName = async (query: ItemQueryInterface, lang: UserLangEnum) => {
    const builder = this.createQueryBuilder({ ...query, withDeleted: true, withNotPublished: true }, { onlyIds: true });

    const item = await builder.getOne();

    if (!item) {
      throw new Error(lang === UserLangEnum.RU
        ? `Товара с именем ${query.translateName} не существует.`
        : `There is no item named ${query.translateName}.`);
    }

    const redisItem = await this.redisService.getItemById<ItemEntity>(RedisKeyEnum.ITEM_BY_ID, item.id);

    if (!redisItem) {
      throw new Error(lang === UserLangEnum.RU
        ? `Товара с именем ${query.translateName} не существует в кэше.`
        : `There is no item named ${query.translateName} in cache.`);
    }

    return redisItem;
  };

  public deleteOne = async (params: ParamsIdInterface, user: PassportRequestInterface) => {
    const { lang } = user;
    const item = await this.findOne(params, lang, {}, { withGrades: true, fullItem: true });

    const deletedAt = new Date();
    await ItemEntity.update(item.id, { deleted: deletedAt });

    item.deleted = deletedAt;

    if (item.deferredPublication) {
      item.deferredPublication = null;
    }

    const [grades] = await this.getGrades(params, { limit: 10, offset: 0 });
    item.grades = grades;

    await this.redisService.updateItemById(RedisKeyEnum.ITEM_BY_ID, item);

    const manager = this.databaseService.getManager();
    await this.itemHistoryService.persistSingleDelta(manager, item.id, user, {
      field: ITEM_HISTORY_FIELD_DELETED,
      oldValue: null,
      newValue: moment(deletedAt).toISOString(),
    });

    return item;
  };

  public restoreOne = async (params: ParamsIdInterface, user: PassportRequestInterface) => {
    const { lang } = user;
    const deletedItem = await this.findOne(params, lang, { withDeleted: true }, { withGrades: true, fullItem: true });
    const previousDeletedAt = deletedItem.deleted;

    await ItemEntity.update(deletedItem.id, { deleted: null });

    deletedItem.deleted = null;

    const [grades] = await this.getGrades(params, { limit: 10, offset: 0 });
    deletedItem.grades = grades;

    await this.redisService.updateItemById(RedisKeyEnum.ITEM_BY_ID, deletedItem);

    const manager = this.databaseService.getManager();
    await this.itemHistoryService.persistSingleDelta(manager, deletedItem.id, user, {
      field: ITEM_HISTORY_FIELD_DELETED,
      oldValue: !_.isNil(previousDeletedAt) ? moment(previousDeletedAt).toISOString() : null,
      newValue: null,
    });

    return deletedItem;
  };

  public getListExcel = async (lang: UserLangEnum) => {
    const data = await this.findMany({ withDeleted: true }, { fullItem: true });

    const items = await Promise.all(data.map(async (item) => ({ ...item, image: item.images[0] ? await fetch(`${process.env.NEXT_PUBLIC_PRODUCTION_HOST}${item.images[0].src}`).then(res => res.arrayBuffer()) : null } as ItemEntity & { image: ArrayBuffer; })));

    const { deleted, notDeleted } = items.reduce((acc, item) => {
      if (item.deleted) {
        acc.deleted.push(item);
      } else {
        acc.notDeleted.push(item);
      }
      return acc;
    }, { deleted: [], notDeleted: [] } as { deleted: (ItemEntity & { image: ArrayBuffer; })[]; notDeleted: (ItemEntity & { image: ArrayBuffer; })[]; });

    const workbook = new ExcelJS.Workbook();

    const isRu = lang === UserLangEnum.RU;

    const yes = isRu ? 'Да' : 'Yes';
    const no = isRu ? 'Нет' : 'No';

    const worksheet = workbook.addWorksheet(isRu ? 'Актуальные' : 'Actual');
    const worksheet2 = workbook.addWorksheet(isRu ? 'Удалённые' : 'Deleted');

    [worksheet, worksheet2].forEach((ws) => {
      ws.columns = [
        { header: isRu ? 'Изображение' : 'Image', key: 'image', width: 20 },
        { header: isRu ? 'Номер' : 'Number', key: 'id', width: 10 },
        { header: isRu ? 'Название' : 'Name', key: 'name', width: 40 },
        { header: isRu ? 'Описание' : 'Description', key: 'description', width: 100 },
        { header: isRu ? 'Группа' : 'Group', key: 'group', width: 20 },
        { header: isRu ? 'Коллекция' : 'Collection', key: 'collection', width: 20 },
        { header: isRu ? 'Цена' : 'Price', key: 'price', width: 10 },
        { header: isRu ? 'Скидка' : 'Discount', key: 'discount', width: 10 },
        { header: isRu ? 'Длина' : 'Length', key: 'length', width: 50 },
        { header: isRu ? 'Новинка' : 'New', key: 'new', width: 15 },
        { header: isRu ? 'Бестселлер' : 'Bestseller', key: 'bestseller', width: 15 },
        { header: isRu ? 'В наличии' : 'In stock', key: 'isAbsent', width: 15 },
        { header: isRu ? 'Фото примерки' : 'Try-on photo', key: 'hasTryOnImage', width: 15 },
        { header: isRu ? 'Дата создания' : 'Created date', key: 'created', width: 20 },
      ];

      const headerRow = ws.getRow(1);
      headerRow.font = { bold: true };
    });

    const topPadding = 12700 * 5;  // 10 пикселей сверху
    const bottomPadding = 12700 * 5; // 10 пикселей снизу

    [notDeleted, deleted].forEach((values, i) => values.forEach((item, rowIndex) => {
      const rowNumber = rowIndex + 2; // +2, т.к. первая строка — заголовки
      const ws = i ? worksheet2 : worksheet;

      const translateItem = item.translations.find((translation) => translation.lang === lang);
  
      ws.addRow({
        id: item.id,
        name: translateItem?.name,
        description: translateItem?.description,
        group: item.group.translations.find((translation) => translation.lang === lang)?.name,
        collection: item.collection?.translations.find((translation) => translation.lang === lang)?.name,
        price: item.price - item.discountPrice,
        discount: item.discountPrice,
        length: translateItem?.length,
        new: item.new ? yes : no,
        bestseller: item.bestseller ? yes : no,
        isAbsent: !item.outStock ? yes : no,
        hasTryOnImage: item.images?.some(({ tryOn, src }) => tryOn && isRasterProductImageSrc(src)) ? yes : no,
        created: moment(item.created).format(DateFormatEnum.DD_MM_YYYY_HH_MM),
      });

      const imageColWidth = ws.getColumn(1).width ?? 20;
      ws.getRow(rowNumber).height = imageColWidth * 1.3 * 6;

      if (item.image) {
        const imageId = workbook.addImage({
          buffer: item.image,
          extension: 'jpeg',
        });

        ws.addImage(imageId, {
          tl: { 
            col: 0,
            row: rowNumber - 1,
            nativeCol: 0,         // Физическая колонка (0 = A)
            nativeRow: rowNumber - 1, // Физическая строка
            nativeColOff: 0,      // Смещение внутри колонки (0 = начало)
            nativeRowOff: topPadding,      // Смещение внутри строки (0 = начало)
          } as Anchor,
          br: { 
            col: 1,
            row: rowNumber,
            nativeCol: 1,         // Физическая колонка (1 = B)
            nativeRow: rowNumber, // Физическая строка
            nativeColOff: 0,      // Смещение внутри колонки (0 = конец)
            nativeRowOff: -bottomPadding,      // Смещение внутри строки (0 = конец)
          } as Anchor,
        });
      }
    }));
    
    [worksheet, worksheet2].forEach((ws) => {
      ws.eachRow((row) => {
        row.eachCell((cell) => {
          cell.alignment = {
            horizontal: 'center',
            vertical: 'middle',
            wrapText: true,
          };
        });
      });
    });

    return workbook.xlsx.writeBuffer();
  };

  public synchronizationCache = async (options?: SynchronizationCacheInterface) => {
    // Товары
    const items = await this.findMany({ withDeleted: true, withNotPublished: true }, { onlyIds: true, withoutCache: true });
    const cachedItems = await this.redisService.getItemsByIds<ItemEntity>(RedisKeyEnum.ITEM_BY_ID, items.map(({ id }) => id));
    if (!cachedItems?.length || items.length !== cachedItems.length || options?.forced) {
      if (items.length !== cachedItems.length && !options?.forced) {
        this.loggerService.info('ItemService', `Обнаружена рассинхронизация кэша товаров (PostgreSQL: ${items.length} / Redis: ${cachedItems.length}). Обновляю принудительно...`);
      } else if (options?.forced) {
        this.loggerService.info('ItemService', `Ручная синхронизация кэша товаров (PostgreSQL: ${items.length} / Redis: ${cachedItems.length})...`);
      }
      const allItems = await this.findMany({ withDeleted: true, withNotPublished: true }, { fullItem: true, withGrades: true, withoutCache: true });
      await this.redisService.setItems(RedisKeyEnum.ITEM_BY_ID, allItems);
      this.loggerService.info('ItemService', `В Redis было успешно добавлено ${allItems.length} товаров.`);
    }

    // Группы товаров
    const groups = await Container.get(ItemGroupService).findMany({ withDeleted: true }, { onlyIds: true });
    const cachedGroups = await this.redisService.getItemsByIds<ItemGroupEntity>(RedisKeyEnum.ITEM_GROUP_BY_ID, groups.map(({ id }) => id));
    if (!cachedGroups?.length || groups.length !== cachedGroups.length || options?.forced) {
      if (groups.length !== cachedGroups.length && !options?.forced) {
        this.loggerService.info('ItemGroupService', `Обнаружена рассинхронизация кэша групп товаров (PostgreSQL: ${groups.length} / Redis: ${cachedGroups.length}). Обновляю принудительно...`);
      } else if (options?.forced) {
        this.loggerService.info('ItemGroupService', `Ручная синхронизация кэша групп товаров (PostgreSQL: ${groups.length} / Redis: ${cachedGroups.length})...`);
      }
      const allGroups = await Container.get(ItemGroupService).findMany({ withDeleted: true }, { withoutCache: true });
      await this.redisService.setItems(RedisKeyEnum.ITEM_GROUP_BY_ID, allGroups);
      this.loggerService.info('ItemGroupService', `В Redis было успешно добавлено ${allGroups.length} групп товаров.`);
    }

    await this.gradeService.synchronizationCache(options);
  };

  public getCacheInfo = async (): Promise<CacheInfoInterface> => {
    // Товары, Группы товаров и Оценки товаров
    const [items, groups, { itemGrades }] = await Promise.all([
      this.findMany({ withDeleted: true }, { onlyIds: true, withoutCache: true }),
      Container.get(ItemGroupService).findMany({ withDeleted: true }, { onlyIds: true }),
      this.gradeService.getCacheInfo(),
    ]);

    const [cachedItems, cachedGroups] = await Promise.all([
      this.redisService.getItemsByIds<ItemEntity>(RedisKeyEnum.ITEM_BY_ID, items.map(({ id }) => id)),
      this.redisService.getItemsByIds<ItemGroupEntity>(RedisKeyEnum.ITEM_GROUP_BY_ID, groups.map(({ id }) => id)),
    ]);

    return {
      items: { postgreSql: items.length, redis: cachedItems.length },
      itemGroups: { postgreSql: groups.length, redis: cachedGroups.length },
      itemGrades,
    };
  };

  public getStatistics = async (query?: ItemQueryInterface) => {
    const builder = this.databaseService.getManager()
      .createQueryBuilder(ItemEntity, 'item')
      .leftJoin('item.group', 'group')
      .select([
        '"group"."id" AS "groupId"',
        'COUNT(DISTINCT "item"."id") AS "count"',
      ])
      .where('item.deleted IS NULL')
      .andWhere('item.publicationDate IS NULL')
      .groupBy('group.id');

    if (query?.collectionIds?.length) {
      builder.andWhere('item.collection IN(:...collectionIds)', { collectionIds: query.collectionIds });
    }
    if (query?.compositionIds?.length) {
      builder
        .leftJoin('item.compositions', 'compositions')
        .andWhere('compositions.id IN(:...compositionIds)', { compositionIds: query.compositionIds });
    }
    if (query?.colorIds?.length) {
      builder
        .leftJoin('item.colors', 'colors')
        .andWhere('colors.id IN(:...colorIds)', { colorIds: query.colorIds });
    }
    if (query?.from) {
      builder.andWhere('(item.price - item.discountPrice) >= :from', { from: query.from });
    }
    if (query?.to) {
      builder.andWhere('(item.price - item.discountPrice) <= :to', { to: query.to });
    }
    if (query?.new) {
      builder.andWhere('item.new');
    }
    if (query?.bestseller) {
      builder.andWhere('item.bestseller');
    }
    if (query?.inStock) {
      builder.andWhere('item.outStock IS NULL');
    }
    if (query?.outOfStock) {
      builder.andWhere('item.outStock IS NOT NULL');
    }

    const statistics = await builder.getRawMany<{ groupId: number; count: number; }>();

    return statistics.reduce((acc, { groupId, count }) => {
      acc[groupId] = count;
      return acc;
    }, {} as Record<number, number>);
  };

  private resolveBulkTargetIds = async (body: {
    all?: boolean;
    ids?: number[];
    withDeleted?: boolean;
    search?: string;
    outOfStock?: boolean;
    withoutTryOn?: boolean;
  }): Promise<number[]> => {
    if (body.all === true) {
      const query: ItemQueryInterface = {};
      if (body.withDeleted === true) {
        query.withDeleted = true;
      }
      if (body.search) {
        query.search = body.search;
      }
      if (body.outOfStock === true) {
        query.outOfStock = true;
      }
      if (body.withoutTryOn === true) {
        query.withoutTryOn = true;
      }
      const builder = this.createQueryBuilder(query, { onlyIds: true });
      builder.andWhere('item.deleted IS NULL');
      const rows = await builder.getMany();
      return rows.map(({ id }) => id);
    }
    const unique = [...new Set(body.ids ?? [])];
    if (!unique.length) {
      return [];
    }
    const manager = this.databaseService.getManager();
    const rows = await manager
      .createQueryBuilder(ItemEntity, 'item')
      .select('item.id', 'id')
      .where('item.deleted IS NULL')
      .andWhere('item.id IN (:...ids)', { ids: unique })
      .getRawMany<{ id: number; }>();
    return rows.map(({ id }) => Number(id));
  };

  private refreshRedisForItemIds = async (ids: number[]) => {
    const size = 500;
    for (let i = 0; i < ids.length; i += size) {
      const slice = ids.slice(i, i + size);
      const items = await this.findMany(
        { withDeleted: true, withNotPublished: true },
        { withoutCache: true, fullItem: true, withGrades: true, ids: slice },
      );
      await Promise.all(items.map((item) => this.redisService.updateItemById(RedisKeyEnum.ITEM_BY_ID, item)));
    }
  };

  /**
   * Перезаписывает JSON товара в Redis из БД после точечного изменения полей вне ItemService
   * @param itemId - идентификатор товара
   * @returns `Promise`, завершающийся после обновления кэша
   */
  public refreshCachedItemById = async (itemId: number): Promise<void> => {
    await this.refreshRedisForItemIds([itemId]);
  };

  /**
   * Снимает `outStock` у переданных товаров: UPDATE и история в одной транзакции, затем Redis
   * @param itemIds - идентификаторы товаров
   * @param user - автор изменения или `null` / `undefined` для системного действия (cron)
   * @returns `Promise`, завершающийся после записи в БД и обновления кэша
   */
  private clearOutStockForItemIds = async (itemIds: number[], user: PassportRequestInterface | null | undefined): Promise<void> => {
    if (_.isEmpty(itemIds)) {
      return;
    }
    const manager = this.databaseService.getManager();

    await manager.transaction(async (transactionManager) => {
      const itemRepo = transactionManager.getRepository(ItemEntity);

      for (const chunk of _.chunk(itemIds, this.itemBulkChunkSize)) {
        const previousRows = await itemRepo.find({
          where: { id: In(chunk) },
          select: ['id', 'outStock'],
        });

        await transactionManager
          .createQueryBuilder()
          .update(ItemEntity)
          .set({ outStock: null })
          .where('id IN (:...ids)', { ids: chunk })
          .execute();

        for (const row of previousRows) {
          if (!_.isNil(row.outStock)) {
            await this.itemHistoryService.persistSingleDelta(transactionManager, row.id, user, {
              field: ITEM_HISTORY_FIELD_OUT_STOCK,
              oldValue: moment(row.outStock).toISOString(),
              newValue: null,
            });
          }
        }
      }
    });

    await this.refreshRedisForItemIds(itemIds);
  };

  /**
   * Массово ставит дату «нет в наличии» выбранным товарам
   * @param body - фильтр выборки и дата `outStock`
   * @param user - администратор, выполняющий действие
   * @returns код ответа и число затронутых товаров
   */
  public bulkSetOutStock = async (
    body: { all?: boolean; ids?: number[]; withDeleted?: boolean; search?: string; outOfStock?: boolean; withoutTryOn?: boolean; outStock: unknown; },
    user: PassportRequestInterface,
  ) => {
    const { lang } = user;
    const ids = await this.resolveBulkTargetIds(body);
    if (_.isEmpty(ids)) {
      return { code: 1, affectedCount: 0 };
    }
    const minDay = getMoscowTomorrowStart();
    const chosen = getMoscowDayStart(body.outStock as string | Date);
    if (!chosen.isValid() || chosen.isBefore(minDay)) {
      throw new Error(lang === UserLangEnum.RU
        ? 'Дата «Нет в наличии» должна быть не раньше завтрашнего дня.'
        : 'The out-of-stock date must be no earlier than tomorrow.');
    }
    const outStock = chosen.toDate();
    const manager = this.databaseService.getManager();
    const newOutSerialized = moment(outStock).toISOString();

    await manager.transaction(async (transactionManager) => {
      const itemRepo = transactionManager.getRepository(ItemEntity);

      for (const chunk of _.chunk(ids, this.itemBulkChunkSize)) {
        const previousRows = await itemRepo.find({
          where: { id: In(chunk) },
          select: ['id', 'outStock'],
        });

        await transactionManager
          .createQueryBuilder()
          .update(ItemEntity)
          .set({ outStock })
          .where('id IN (:...ids)', { ids: chunk })
          .execute();

        for (const row of previousRows) {
          const oldSerialized = !_.isNil(row.outStock) ? moment(row.outStock).toISOString() : null;
          if (oldSerialized !== newOutSerialized) {
            await this.itemHistoryService.persistSingleDelta(transactionManager, row.id, user, {
              field: ITEM_HISTORY_FIELD_OUT_STOCK,
              oldValue: oldSerialized,
              newValue: newOutSerialized,
            });
          }
        }
      }
    });

    await this.refreshRedisForItemIds(ids);
    return { code: 1, affectedCount: ids.length };
  };

  /**
   * Массово снимает дату «нет в наличии» у выбранных товаров
   * @param body - фильтр выборки товаров
   * @param user - администратор, выполняющий действие
   * @returns код ответа и число затронутых товаров
   */
  public bulkClearOutStock = async (
    body: { all?: boolean; ids?: number[]; withDeleted?: boolean; search?: string; outOfStock?: boolean; withoutTryOn?: boolean; },
    user: PassportRequestInterface,
  ) => {
    const ids = await this.resolveBulkTargetIds(body);
    if (_.isEmpty(ids)) {
      return { code: 1 as const, affectedCount: 0 };
    }
    await this.clearOutStockForItemIds(ids, user);
    return { code: 1, affectedCount: ids.length };
  };

  /**
   * Снимает «нет в наличии» у товаров, которые с текущего календарного дня Москвы уже можно купить
   * @returns число обработанных товаров и их идентификаторы
   */
  public clearExpiredOutStock = async (): Promise<{ affectedCount: number; itemIds: number[]; }> => {
    const manager = this.databaseService.getManager();
    const expiredRows = await manager
      .createQueryBuilder(ItemEntity, 'item')
      .select('item.id')
      .where('item.outStock IS NOT NULL')
      .andWhere(`DATE("item"."out_stock") <= (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Moscow')::DATE`)
      .getMany();

    const itemIds = expiredRows.map(({ id }) => id);
    if (_.isEmpty(itemIds)) {
      return { affectedCount: 0, itemIds: [] };
    }

    await this.clearOutStockForItemIds(itemIds, null);
    return { affectedCount: itemIds.length, itemIds };
  };

  public bulkPriceAdjust = async (
    body: {
      all?: boolean;
      ids?: number[];
      withDeleted?: boolean;
      search?: string;
      outOfStock?: boolean;
      withoutTryOn?: boolean;
      percentage: number;
      multiple: number;
    },
    user: PassportRequestInterface,
  ) => {
    const ids = await this.resolveBulkTargetIds(body);
    if (_.isEmpty(ids)) {
      return { code: 1 as const, affectedCount: 0, skippedBelowMin: 0 };
    }
    const { percentage, multiple } = body;
    const manager = this.databaseService.getManager();
    const changedIds: number[] = [];
    let skippedBelowMin = 0;

    await manager.transaction(async (transactionManager) => {
      const itemRepo = transactionManager.getRepository(ItemEntity);

      for (const chunk of _.chunk(ids, this.itemBulkChunkSize)) {
        const rows = await itemRepo.find({
          where: { id: In(chunk) },
          select: ['id', 'price'],
        });
        const toSave: Pick<ItemEntity, 'id' | 'price'>[] = [];
        const priceChanges: { id: number; oldPrice: number; newPrice: number; }[] = [];

        for (const row of rows) {
          const newPrice = adjustPriceByPercentAndMultiple(row.price, percentage, multiple);
          if (newPrice < MIN_ITEM_PRICE_AFTER_ADJUST) {
            skippedBelowMin += 1;
            continue;
          }
          if (newPrice !== row.price) {
            toSave.push({ id: row.id, price: newPrice });
            priceChanges.push({ id: row.id, oldPrice: row.price, newPrice });
          }
        }

        if (_.isEmpty(toSave)) {
          continue;
        }

        await itemRepo.save(toSave);

        for (const { id, oldPrice, newPrice } of priceChanges) {
          await this.itemHistoryService.persistSingleDelta(transactionManager, id, user, {
            field: ITEM_HISTORY_FIELD_PRICE,
            oldValue: String(oldPrice),
            newValue: String(newPrice),
          });
        }

        changedIds.push(...priceChanges.map(({ id }) => id));
      }
    });

    if (!_.isEmpty(changedIds)) {
      await this.refreshRedisForItemIds(changedIds);
    }
    return { code: 1, affectedCount: changedIds.length, skippedBelowMin };
  };

  public getGrades = (params: ParamsIdInterface, query: PaginationQueryInterface) => this.gradeService.findManyByItem(params, query);

  private publishProcess = (item: ItemEntity, description?: string) => {
    if (!process.env.TELEGRAM_GROUP_ID) {
      return;
    }

    const { message, images } = buildTelegramPublishPayload(item, description);

    this.bullMQQueuesService.sendTelegramMessage({
      message,
      item,
      telegramId: process.env.TELEGRAM_GROUP_ID,
      images,
    });
  };

  private getUrl = (item: Pick<ItemEntity, 'group' | 'translateName'>) => path.join(routes.page.base.homePage, catalogPath.slice(1), item.group.code, item.translateName).replaceAll('\\', '/');
}
