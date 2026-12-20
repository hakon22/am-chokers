import { Singleton, Container } from 'typescript-ioc';
import { Brackets, type EntityManager } from 'typeorm';
import _ from 'lodash';

import { CartEntity } from '@server/db/entities/cart.entity';
import { BaseService } from '@server/services/app/base.service';
import { YandexMetrikaOfflineConversionService } from '@server/services/integration/yandex-metrika-offline-conversion.service';
import { UserRoleEnum } from '@server/types/user/enums/user.role.enum';
import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import { getMoscowDayEndIso, getMoscowDayStartIso } from '@server/utilities/moscow-time';
import type { NullableParamsIdInterface, ParamsIdStringInterface } from '@server/types/params.id.interface';
import type { CartQueryInterface } from '@server/types/cart/cart.query.interface';
import type { CartOptionsInterface } from '@server/types/cart/cart.options.interface';
import type { CartItemInterface } from '@/types/cart/Cart';
import type { UserEntity } from '@server/db/entities/user.entity';

@Singleton
export class CartService extends BaseService {

  private readonly yandexMetrikaOfflineConversionService = Container.get(YandexMetrikaOfflineConversionService);

  /**
   * Отправляет офлайн-конверсию cart_add без блокировки ответа API
   * @param yclid - идентификатор клика Яндекс Директа из cookie
   * @param itemId - id товара
   */
  private sendCartAddConversion = (yclid: string | undefined, itemId: number): void => {
    if (_.isNil(yclid)) {
      return;
    }

    void this.yandexMetrikaOfflineConversionService.uploadCartAdd(yclid, itemId);
  };

  private createQueryBuilder = (userId: number | null, query?: CartQueryInterface, options?: CartOptionsInterface) => {
    const manager = options?.manager || this.databaseService.getManager();

    const builder = manager.createQueryBuilder(CartEntity, 'cart')
      .setParameters({
        from: getMoscowDayStartIso(query?.from ?? new Date()),
        to: getMoscowDayEndIso(query?.to ?? new Date()),
      })
      .select([
        'cart.id',
        'cart.created',
        'cart.count',
      ]);

    if (!_.isNil(query?.limit) && !_.isNil(query?.offset)) {
      builder
        .limit(query.limit)
        .offset(query.offset);
    }

    if (!options?.withoutJoin) {
      builder
        .leftJoin('cart.item', 'item')
        .addSelect([
          'item.id',
          'item.price',
          'item.discount',
          'item.discountPrice',
          'item.deleted',
          'item.outStock',
          'item.translateName',
        ])
        .leftJoin('item.translations', 'translations')
        .addSelect([
          'translations.name',
          'translations.lang',
        ])
        .leftJoin('cart.user', 'user')
        .addSelect([
          'user.id',
          'user.name',
          'user.lang',
        ])
        .leftJoin('item.images', 'images', 'images.deleted IS NULL')
        .addSelect([
          'images.id',
          'images.name',
          'images.path',
          'images.order',
          'images.deleted',
        ])
        .leftJoin('item.group', 'group')
        .addSelect([
          'group.id',
          'group.code',
        ])
        .leftJoin('group.translations', 'groupTranslations')
        .addSelect([
          'groupTranslations.name',
          'groupTranslations.lang',
        ]);
    }

    if (userId) {
      builder.andWhere('cart.user = :userId', { userId });
    }
    if (query?.id) {
      builder.andWhere('cart.id = :id', { id: query.id });
    }
    if (query?.ids) {
      builder.andWhere('cart.id IN(:...ids)', { ids: query.ids });
    }
    if (query?.from && query?.to) {
      builder.andWhere('cart.created BETWEEN :from AND :to');
    } else if (query?.from) {
      builder.andWhere('cart.created >= :from');
    } else if (query?.to) {
      builder.andWhere('cart.created <= :to');
    }

    return builder;
  };

  public createOne = async (user: NullableParamsIdInterface | null, body: CartEntity, options?: { manager?: EntityManager; yclid?: string; }) => {
    const runCreate = async (manager: EntityManager) => {
      const itemId = body.item.id;

      await this.acquireCartItemSlotLocks(manager, user?.id, [itemId]);

      const cartRepo = manager.getRepository(CartEntity);

      if (user?.id) {
        body.user = { id: user.id } as UserEntity;

        const existingCartRow = await cartRepo
          .createQueryBuilder('cart')
          .setParameters({
            userId: user.id,
            itemId,
          })
          .where('cart.user = :userId')
          .andWhere('cart.item = :itemId')
          .getOne();

        if (existingCartRow) {
          await cartRepo.increment({ id: existingCartRow.id }, 'count', body.count);
          const mergedCartItem = await this.findOne(user, { id: existingCartRow.id }, { manager });

          this.sendCartAddConversion(options?.yclid, mergedCartItem.item.id);

          return { code: 1, cartItem: mergedCartItem };
        }
      }

      const created = await cartRepo.save(body);
      const cartItem = await this.findOne(user, { id: created.id }, { manager });

      this.sendCartAddConversion(options?.yclid, cartItem.item.id);

      return { code: 1, cartItem };
    };

    if (options?.manager) {
      return runCreate(options.manager);
    }

    return this.databaseService.getManager().transaction(runCreate);
  };

  public createMany = async (user: NullableParamsIdInterface, body: CartEntity[], options?: { manager?: EntityManager; }) => {
    const entityManager = options?.manager || this.databaseService.getManager();

    return entityManager.transaction(async (manager) => {
      const cartRepo = manager.getRepository(CartEntity);

      body.forEach((cartItem) => {
        cartItem.user = { id: user.id } as UserEntity;
      });

      await this.acquireCartItemSlotLocks(
        manager,
        user.id,
        body.map(({ item }) => item.id),
      );

      const oldCartItems = await this.findMany(user, undefined, undefined, { manager });

      const cart = await cartRepo.save(body);

      await this.saveCartItems(cart, oldCartItems, user, { manager });

      return this.findMany(user, undefined, undefined, { manager });
    });
  };

  private findOne = async (user: NullableParamsIdInterface | null, params: ParamsIdStringInterface, options?: { manager?: EntityManager; }) => {
    const builder = this.createQueryBuilder(user?.id || null, params, options);

    const cartItem = await builder.getOne();

    if (!cartItem) {
      throw new Error(user?.lang === UserLangEnum.RU
        ? `Позиции корзины с номером #${params.id} не существует.`
        : `Cart item with number #${params.id} does not exist.`);
    }

    return cartItem;
  };

  /**
   * Загружает строки корзины по id с блокировкой для оформления заказа
   * @param cartIds - выбранные id позиций корзины
   * @param manager - менеджер транзакции оформления
   * @returns заблокированные строки
   */
  public findManyLockedByIds = async (cartIds: string[], manager: EntityManager): Promise<CartItemInterface[]> => {
    if (_.isEmpty(cartIds)) {
      return [];
    }

    return this.createQueryBuilder(null, { ids: cartIds }, { manager })
      .setLock('pessimistic_write', undefined, ['cart'])
      .orderBy('cart.id', 'ASC')
      .getMany();
  };

  /**
   * Сериализует записи корзины по товару в стабильном порядке itemId
   * @param manager - менеджер текущей транзакции
   * @param userId - id пользователя или null для гостя
   * @param itemIds - id товаров для блокировки
   */
  private acquireCartItemSlotLocks = async (
    manager: EntityManager,
    userId: number | null | undefined,
    itemIds: number[],
  ): Promise<void> => {
    const uniqueSortedItemIds = [...new Set(itemIds)].sort((leftItemId, rightItemId) => leftItemId - rightItemId);

    for (const itemId of uniqueSortedItemIds) {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`cart-item:${userId ?? 'guest'}:${itemId}`]);
    }
  };

  public findMany = async (user: NullableParamsIdInterface | null, oldCart?: CartItemInterface[], query?: CartQueryInterface, options?: CartOptionsInterface) => {
    const builder = this.createQueryBuilder(user?.id || null, query, options);

    const cart = await builder.getMany();

    if (!oldCart?.length || !user?.id) {
      return cart;
    }

    return this.saveCartItems(cart, oldCart, user, options);    
  };

  public findManyCount = async (user: NullableParamsIdInterface | null, oldCart?: CartItemInterface[], query?: CartQueryInterface, options?: CartOptionsInterface) => {
    const builder = this.createQueryBuilder(user?.id || null, query, options);

    return builder.getCount();  
  };

  public updateOne = async (user: NullableParamsIdInterface | null, params: ParamsIdStringInterface, action: 'increment' | 'decrement', options?: { yclid?: string; }) => {
    const item = await this.findOne(user, params);

    const newItem = { ...item, count: action === 'increment' ? item.count + 1 : item.count - 1 } as CartEntity;
      
    await CartEntity.save(newItem);

    if (action === 'increment') {
      this.sendCartAddConversion(options?.yclid, newItem.item.id);
    }

    return newItem;
  };

  public updateMany = async (user: NullableParamsIdInterface | null, body: CartEntity[], manager: EntityManager) => {
    if (user?.id) {
      body.forEach((item) => {
        item.user = { id: user.id } as UserEntity;
      });
    }

    const cartRepo = manager.getRepository(CartEntity);
    const created = await cartRepo.save(body);

    const builder = this.createQueryBuilder(user?.id || null, { ids: created.map(({ id }) => id) }, { manager });

    return created.length ? builder.getMany() : [];
  };

  public deleteOne = async (user: NullableParamsIdInterface | null, params: ParamsIdStringInterface) => {
    const cartItem = await this.findOne(user, params);
  
    await CartEntity.delete(cartItem.id);

    return cartItem;
  };

  /**
   * Возвращает доли отменённого заказа в корзину и складывает количество одного товара
   * @param user - владелец корзины
   * @param returnedLines - штуки заказа по товарам, до суммирования долей
   * @param options - менеджер транзакции отмены
   * @returns корзина после сложения
   */
  public addReturnedItems = async (
    user: NullableParamsIdInterface,
    returnedLines: { itemId: number; count: number; }[],
    options?: { manager?: EntityManager; },
  ) => {
    const manager = options?.manager || this.databaseService.getManager();
    const existing = await this.findMany(user, undefined, undefined, { manager });
    const cartRepo = manager.getRepository(CartEntity);
    const returnedItemIds = new Set(returnedLines.map(({ itemId }) => itemId));
    const sortedReturnedLines = [...returnedLines].sort((leftLine, rightLine) => leftLine.itemId - rightLine.itemId);

    await this.acquireCartItemSlotLocks(manager, user?.id, sortedReturnedLines.map(({ itemId }) => itemId));

    for (const { itemId, count: returnedCount } of sortedReturnedLines) {
      const refreshedExisting = await this.findMany(user, undefined, undefined, { manager });
      const current = refreshedExisting.find(({ item }) => item.id === itemId);

      if (current) {
        await cartRepo.increment({ id: current.id }, 'count', returnedCount);
        continue;
      }

      await cartRepo.save({
        count: returnedCount,
        item: { id: itemId },
        user: user.id ? { id: user.id } : undefined,
      } as CartEntity);
    }

    this.loggerService.info('CartService', `В корзину возвращены товары: ${[...returnedItemIds].join(', ')}`);

    return this.findMany(user, undefined, undefined, { manager });
  };

  public deleteMany = async (user: NullableParamsIdInterface | null, ids?: string[], options?: CartOptionsInterface) => {
    const cart = await this.findMany(user, undefined, { ids }, options);

    if (!cart.length) {
      return;
    }

    const manager = options?.manager || this.databaseService.getManager();
    const cartRepo = manager.getRepository(CartEntity);

    await cartRepo.delete(cart.map(({ id }) => id));
  };

  private saveCartItems = async (cart: CartEntity[], oldCart: CartItemInterface[], user: NullableParamsIdInterface, options?: { manager?: EntityManager; }) => {
    const matchCartItemIds = oldCart.reduce((acc, oldCartItem) => {
      const matchCartItem = cart.find(({ item }) => item.id === oldCartItem.item.id);
      if (matchCartItem) {
        acc.push(matchCartItem.id);
      }
      return acc;
    }, [] as string[]);

    const updatedCartItems = await (options?.manager || this.databaseService.getManager()).transaction(async (manager) => {
      const cartRepo = manager.getRepository(CartEntity);

      if (matchCartItemIds.length) {
        await cartRepo.delete(matchCartItemIds);
      }

      return this.updateMany(user, oldCart as CartEntity[], manager);
    });

    return [...cart.filter(({ id }) => !matchCartItemIds.includes(id)), ...updatedCartItems];
  };

  public cartReport = async (query: CartQueryInterface): Promise<[CartEntity[], number]> => {
    const builder = this.createQueryBuilder(query?.userId || null, query, { withoutJoin: true })
      .orderBy('cart.created', 'DESC');

    if (!query?.userId) {
      builder
        .setParameter('adminRole', UserRoleEnum.ADMIN)
        .leftJoin('cart.user', 'user')
        .andWhere(new Brackets(qb => {
          qb
            .where('user.role != :adminRole')
            .orWhere('user.role IS NULL');
        }));
    }

    const [cartItems, count] = await builder.getManyAndCount();

    if (!count) {
      return [[], 0];
    }

    return [
      await this.createQueryBuilder(null, { ids: cartItems.map(({ id }) => id) })
        .orderBy('cart.created', 'DESC')
        .getMany(),
      count,
    ];
  };
}
