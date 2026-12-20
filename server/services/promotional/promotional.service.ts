import { Singleton } from 'typescript-ioc';

import { PromotionalEntity } from '@server/db/entities/promotional.entity';
import { OrderEntity } from '@server/db/entities/order.entity';
import { BaseService } from '@server/services/app/base.service';
import { DateFormatEnum } from '@/utilities/enums/date.format.enum';
import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import { TransactionStatusEnum } from '@server/types/acquiring/enums/transaction.status.enum';
import { formatMoscowTime, getMoscowNow, isMoscowCalendarDayBetween } from '@server/utilities/moscow-time';
import type { PromotionalQueryInterface } from '@server/types/promotional/promotional.query.interface';
import type { PromotionalOptionsInterface } from '@server/types/promotional/promotional.options.interface';
import type { ParamsIdInterface } from '@server/types/params.id.interface';

@Singleton
export class PromotionalService extends BaseService {

  private createQueryBuilder = (query?: PromotionalQueryInterface, options?: PromotionalOptionsInterface) => {
    const manager = options?.manager ?? this.databaseService.getManager();

    const builder = manager.createQueryBuilder(PromotionalEntity, 'promotional')
      .select([
        'promotional.id',
        'promotional.name',
        'promotional.description',
        'promotional.discount',
        'promotional.discountPercent',
        'promotional.freeDelivery',
        'promotional.buyTwoGetOne',
        'promotional.singleUse',
        'promotional.start',
        'promotional.end',
        'promotional.active',
        'promotional.deleted',
      ])
      .leftJoin('promotional.items', 'items')
      .addSelect('items.id')
      .leftJoin('items.translations', 'translations')
      .addSelect([
        'translations.name',
        'translations.lang',
      ])
      .leftJoin('promotional.users', 'users')
      .addSelect([
        'users.id',
        'users.name',
        'users.phone',
      ])
      .orderBy('promotional.active', 'DESC')
      .addOrderBy('promotional.id', 'DESC')
      .addOrderBy('promotional.end', 'DESC');

    if (options?.withOrders) {
      builder
        .leftJoin('promotional.orders', 'orders')
        .addSelect([
          'orders.id',
        ]);
    }

    if (options?.considerWithExpired && !query?.withExpired) {
      builder.andWhere('promotional.end >= current_date');
    }
    if (query?.withDeleted) {
      builder.withDeleted();
    }
    if (query?.name) {
      builder.andWhere('promotional.name = :name', { name: query.name });
    }

    return builder;
  };

  public exist = async (query: PromotionalQueryInterface) => {
    const builder = this.createQueryBuilder(query).withDeleted();

    const isExist = await builder.getExists();

    return isExist;
  };

  public createOne = async (body: PromotionalEntity) => {
    const isExist = await this.exist({ name: body.name });

    if (isExist) {
      return { code: 2 };
    }

    const promotional = await PromotionalEntity.save(body);

    return { code: 1, promotional };
  };

  public findOne = async (params: ParamsIdInterface, lang: UserLangEnum, query?: PromotionalQueryInterface, options?: PromotionalOptionsInterface) => {
    const builder = this.createQueryBuilder(query, options)
      .andWhere('promotional.id = :id', { id: params.id });

    const promotional = await builder.getOne();

    if (!promotional) {
      throw new Error(lang === UserLangEnum.RU
        ? `Промокода с номером #${params.id} не существует.`
        : `Promo code with number #${params.id} does not exist.`);
    }

    return promotional;
  };

  /**
   * Находит промокод по id без ошибки, если запись удалена или отсутствует
   * @param params - id промокода
   * @param options - менеджер транзакции и связи
   * @returns сущность или null
   */
  public findOneOptional = async (
    params: ParamsIdInterface,
    options?: PromotionalOptionsInterface,
  ): Promise<PromotionalEntity | null> => {
    const builder = this.createQueryBuilder(undefined, options)
      .andWhere('promotional.id = :id', { id: params.id });

    return builder.getOne();
  };

  public findByName = async (query: PromotionalQueryInterface) => {
    const builder = this.createQueryBuilder(query);

    const promotional = await builder.getOne();

    return promotional;
  };

  public deactivated = async (params: ParamsIdInterface, lang: UserLangEnum, query?: PromotionalQueryInterface) => {
    const promotional = await this.findOne(params, lang, query);

    await PromotionalEntity.update(promotional.id, { active: false });

    promotional.active = false;

    return promotional;
  };

  public activated = async (params: ParamsIdInterface, lang: UserLangEnum, query?: PromotionalQueryInterface) => {
    const promotional = await this.findOne(params, lang, query);

    if (!isMoscowCalendarDayBetween(promotional.start, promotional.end)) {
      const currentDate = getMoscowNow().format(DateFormatEnum.DD_MM_YYYY);
      const endDate = formatMoscowTime(promotional.end, DateFormatEnum.DD_MM_YYYY);
      throw new Error(lang === UserLangEnum.RU
        ? `Промокод с №${promotional.id} нельзя активировать. Текущая дата: ${currentDate}, дата завершения промокода: ${endDate}`
        : `Promo code with №${promotional.id} cannot be activated. Current date: ${currentDate}, promo code expiration date: ${endDate}`);
    }

    await PromotionalEntity.update(promotional.id, { active: true });

    promotional.active = true;

    return promotional;
  };

  /**
   * Проверяет, есть ли у пользователя оплаченный заказ с данным промокодом
   * @param promotionalId - идентификатор промокода
   * @param userId - идентификатор пользователя
   * @param excludeOrderId - заказ, исключаемый из проверки
   * @returns true, если промокод уже использован в оплаченном заказе
   */
  public hasUserPaidOrderWithPromotional = async (promotionalId: number, userId: number, excludeOrderId?: number): Promise<boolean> => {
    const manager = this.databaseService.getManager();

    const builder = manager.createQueryBuilder(OrderEntity, 'order')
      .setParameters({
        promotionalId,
        userId,
        paidStatus: TransactionStatusEnum.PAID,
      })
      .innerJoin('order.transactions', 'transaction', 'transaction.status = :paidStatus')
      .where('order.promotional_id = :promotionalId')
      .andWhere('order.user_id = :userId');

    if (excludeOrderId !== undefined) {
      builder.andWhere('order.id != :excludeOrderId', { excludeOrderId });
    }

    const count = await builder.getCount();

    return count > 0;
  };

  /**
   * Проверяет доступность одноразового промокода для пользователя
   * @param promotional - промокод
   * @param userId - идентификатор пользователя
   * @param lang - язык для сообщения об ошибке
   * @param excludeOrderId - заказ, исключаемый из проверки
   */
  public assertSingleUsePromotionalAvailable = async (
    promotional: PromotionalEntity,
    userId: number | undefined,
    lang: UserLangEnum,
    excludeOrderId?: number,
  ): Promise<void> => {
    if (!promotional.singleUse) {
      return;
    }

    if (!userId) {
      throw new Error(lang === UserLangEnum.RU
        ? `Промокод "${promotional.name}" доступен только авторизованным пользователям`
        : `Promo code "${promotional.name}" is available only to authorized users`);
    }

    const isConsumed = await this.hasUserPaidOrderWithPromotional(promotional.id, userId, excludeOrderId);

    if (isConsumed) {
      throw new Error(lang === UserLangEnum.RU
        ? `Промокод "${promotional.name}" уже использован`
        : `Promo code "${promotional.name}" has already been used`);
    }
  };

  public findMany = async (query?: PromotionalQueryInterface) => {
    const builder = this.createQueryBuilder(query, { withOrders: true, considerWithExpired: true });

    const promotionals = await builder.getMany();

    return promotionals;
  };

  public updateOne = async (params: ParamsIdInterface, body: PromotionalEntity, lang: UserLangEnum) => {
    const promotional = await this.findOne(params, lang);

    const newPromotional = { ...promotional, ...body } as PromotionalEntity;
      
    await PromotionalEntity.save(newPromotional);

    return newPromotional;
  };

  public deleteOne = async (params: ParamsIdInterface, lang: UserLangEnum) => {
    const promotional = await this.findOne(params, lang, {}, { withOrders: true });

    if (promotional.orders.length) {
      throw new Error(`Нельзя удалить промокод ${promotional.name}. Имеются заказы в количестве: ${promotional.orders.length}`);
    }

    promotional.deleted = new Date();
    promotional.active = false;

    return promotional.save();
  };

  public restoreOne = async (params: ParamsIdInterface, lang: UserLangEnum) => {
    const deletedPromotional = await this.findOne(params, lang, { withDeleted: true }, { withOrders: true });

    await deletedPromotional.recover();

    return this.findOne(params, lang);
  };
}
