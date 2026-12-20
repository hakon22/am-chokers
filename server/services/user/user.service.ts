import crypto from 'crypto';

import bcrypt from 'bcryptjs';
import { Container, Singleton } from 'typescript-ioc';
import moment from 'moment';
import _ from 'lodash';
import { v4 as uuidv4 } from 'uuid';
import type { Request, Response } from 'express';
import { Brackets, type EntityManager, type SelectQueryBuilder } from 'typeorm';

import { UserEntity } from '@server/db/entities/user.entity';
import { UserRefreshTokenEntity } from '@server/db/entities/user.refresh.token.entity';
import { phoneTransform } from '@server/utilities/phone.transform';
import { confirmCodeValidation, phoneValidation, signupValidation, loginValidation, profileServerSchema, telegramWebAppAuthValidation } from '@/validations/validations';
import { upperCase } from '@server/utilities/text.transform';
import { BullMQQueuesService } from '@microservices/sender/queues/bull-mq-queues.service';
import { BaseService } from '@server/services/app/base.service';
import { ItemService } from '@server/services/item/item.service';
import { GradeService } from '@server/services/rating/grade.service';
import { MessageService } from '@server/services/message/message.service';
import { CartService } from '@server/services/cart/cart.service';
import { AuthCookieService } from '@server/services/user/auth-cookie.service';
import { getOrderPrice } from '@/utilities/order/getOrderPrice';
import { verifyTelegramWebAppInitDataAndGetTelegramUserId } from '@server/utilities/telegram-web-app-init-data';
import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import { MessageTypeEnum } from '@server/types/message/enums/message.type.enum';
import { codeGen } from '@server/utilities/code-generator';
import { passwordGen } from '@server/utilities/password-generator';
import { paramsIdSchema, queryLanguageParams, queryPaginationWithParams, queryUsersListParams } from '@server/utilities/convertation.params';
import { UserListSortFieldEnum } from '@server/types/user/enums/user-list-sort-field.enum';
import type { UserListQueryInterface } from '@server/types/user/user-list-query.interface';
import type { UserQueryInterface } from '@server/types/user/user.query.interface';
import type { UserOptionsInterface } from '@server/types/user/user.options.interface';
import type { UserFormInterface, UserProfileType, UserCardInterface } from '@/types/user/User';
import type { OrderInterface } from '@/types/order/Order';
import type { FetchGradeInterface } from '@/types/app/grades/FetchGradeInterface';

@Singleton
export class UserService extends BaseService {
  private readonly bullMQQueuesService = Container.get(BullMQQueuesService);

  private readonly itemService = Container.get(ItemService);

  private readonly gradeService = Container.get(GradeService);

  private readonly messageService = Container.get(MessageService);

  private readonly cartService = Container.get(CartService);

  private readonly authCookieService = Container.get(AuthCookieService);

  public findOne = async (query: UserQueryInterface, options?: UserOptionsInterface) => {
    const manager = this.databaseService.getManager();

    const builder = manager.createQueryBuilder(UserEntity, 'user')
      .select([
        'user.id',
        'user.name',
        'user.phone',
        'user.telegramId',
        'user.telegramUsername',
        'user.role',
        'user.deleted',
        'user.created',
        'user.updated',
        'user.lang',
      ])
      .leftJoin('user.favorites', 'favorites')
      .addSelect([
        'favorites.id',
        'favorites.price',
        'favorites.discountPrice',
        'favorites.deleted',
        'favorites.translateName',
      ])
      .leftJoin('favorites.translations', 'favoritesTranslations')
      .addSelect([
        'favoritesTranslations.name',
        'favoritesTranslations.lang',
      ])
      .leftJoin('favorites.images', 'images', 'images.deleted IS NULL')
      .addSelect([
        'images.id',
        'images.name',
        'images.path',
        'images.order',
        'images.deleted',
      ])
      .leftJoin('favorites.group', 'group')
      .addSelect([
        'group.code',
      ]);

    if (query?.id) {
      builder.andWhere('user.id = :id', { id: query.id });
    }
    if (query?.phone) {
      builder.andWhere('user.phone = :phone', { phone: query.phone });
    }
    if (query?.telegramId) {
      builder.andWhere('user.telegramId = :telegramId', { telegramId: query.telegramId });
    }
    if (options?.withPassword) {
      builder.addSelect('user.password');
    }
    if (options?.withTokens) {
      builder
        .leftJoin('user.refreshTokens', 'refreshTokens')
        .addSelect([
          'refreshTokens.created',
          'refreshTokens.refreshToken',
        ]);
    }
    if (options?.withOrders) {
      builder
        .leftJoin('user.orders', 'orders')
        .addSelect([
          'orders.id',
          'orders.created',
          'orders.status',
          'orders.deliveryPrice',
          'orders.promotionalSnapshot',
        ])
        .leftJoin('orders.transactions', 'transactions')
        .addSelect([
          'transactions.id',
          'transactions.status',
        ])
        .leftJoin('orders.promotional', 'promotional')
        .addSelect([
          'promotional.id',
          'promotional.name',
          'promotional.discount',
          'promotional.discountPercent',
          'promotional.freeDelivery',
        ])
        .leftJoinAndSelect('orders.delivery', 'delivery')
        .leftJoin('orders.positions', 'positions')
        .addSelect([
          'positions.id',
          'positions.price',
          'positions.discount',
          'positions.discountPrice',
          'positions.count',
        ])
        .leftJoin('positions.item', 'item')
        .addSelect([
          'item.id',
          'item.translateName',
        ])
        .leftJoin('item.translations', 'itemTranslations')
        .addSelect([
          'itemTranslations.name',
          'itemTranslations.lang',
        ])
        .leftJoin('item.group', 'orderItemGroup')
        .addSelect([
          'orderItemGroup.code',
        ])
        .leftJoin('item.images', 'orderItemImages', 'orderItemImages.deleted IS NULL')
        .addSelect([
          'orderItemImages.id',
          'orderItemImages.name',
          'orderItemImages.path',
          'orderItemImages.order',
        ]);
    }
    if (options?.withDeleted) {
      builder.withDeleted();
    }

    return builder.getOne();
  };

  public login = async (req: Request, res: Response) => {
    try {
      const body = await loginValidation.serverValidator(req.body) as { phone: string, password: string };
      body.phone = phoneTransform(body.phone);

      const user = await this.findOne({ phone: body.phone }, { withPassword: true });
      if (!user) {
        res.json({ code: 3 });
        return;
      }

      const { password, ...rest } = user;

      const isValidPassword = bcrypt.compareSync(body.password, password);
      if (!isValidPassword) {
        res.json({ code: 2 });
        return;
      }

      const token = this.tokenService.generateAccessToken(user.id, user.phone);
      const refreshToken = this.tokenService.generateRefreshToken(user.id, user.phone);

      await UserRefreshTokenEntity.insert({ refreshToken, user });

      this.authCookieService.setRefreshTokenCookie(res, refreshToken);

      res.json({
        code: 1,
        user: { ...rest, token },
      });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  public signup = async (req: Request, res: Response) => {
    try {
      const body = await signupValidation.serverValidator(req.body) as UserFormInterface;

      const candidate = await this.findOne({ phone: body.phone }, { withDeleted: true });

      if (candidate) {
        res.json({ code: 2 });
        return;
      }

      const { code, user, token, refreshToken } = await this.databaseService
        .getManager()
        .transaction(async (manager) => this.createOne(body.name, body.phone, body.lang, manager, body.password));

      if (code === 2) {
        res.json({ code: 2 });
        return;
      } else if (code === 1 && user) {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { password, ...rest } = user;

        this.authCookieService.setRefreshTokenCookie(res, refreshToken);

        res.json({ code: 1, user: { ...rest, token } });
      }
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  public confirmPhone = async (req: Request, res: Response) => {
    try {
      req.body.phone = phoneTransform(req.body.phone);
      const body = await phoneValidation.serverValidator(req.body) as {
        phone: string;
        lang?: UserLangEnum;
        key?: string;
        code?: string;
        forProfilePhoneChange?: boolean;
        forGuestOrderPhoneVerification?: boolean;
      };
      const {
        phone,
        key,
        code: userCode,
        forGuestOrderPhoneVerification,
      } = body;
      const forGuestOrderVerification = forGuestOrderPhoneVerification === true;
      const lang = body.lang ?? UserLangEnum.RU;

      const candidate = await this.findOne({ phone }, { withDeleted: true });
      if (candidate && !forGuestOrderVerification) {
        res.json({ code: 5 });
        return;
      }

      if (key) {
        const data = await this.redisService.get<{ phone: string, code: string; }>(key);

        if (key && userCode) {
          await confirmCodeValidation.serverValidator({ code: userCode });
          if (data && data.phone === phone && data.code === userCode) {
            if (forGuestOrderVerification) {
              const sessionUser = await this.findOne({ phone });
              if (!_.isNil(sessionUser)) {
                const accessToken = this.tokenService.generateAccessToken(sessionUser.id, sessionUser.phone);
                const newRefreshToken = this.tokenService.generateRefreshToken(sessionUser.id, sessionUser.phone);
                await UserRefreshTokenEntity.insert({ refreshToken: newRefreshToken, user: sessionUser });
                const rest = _.omit(sessionUser, ['password']);
                this.loggerService.info(
                  'UserService',
                  `guest order phone verification: session issued for userId=${sessionUser.id}`,
                );
                this.authCookieService.setRefreshTokenCookie(res, newRefreshToken);
                res.json({
                  code: 2,
                  key,
                  user: { ...rest, token: accessToken },
                });
                return;
              }
            }
            res.json({ code: 2, key });
            return;
          }
          res.json({ code: 3 }); // код подтверждения не совпадает
          return;
        }
      }
      if (await this.redisService.exists(phone)) {
        res.json({ code: 4 });
        return;
      }

      const code = codeGen();
      const uuid = uuidv4();

      const deliveryChannel: MessageTypeEnum = MessageTypeEnum.SMS;

      this.bullMQQueuesService.sendSMSCode({
        phone,
        code,
        lang,
        forceSmsDelivery: true,
      });
      await this.redisService.setEx(uuid, { phone, code }, 3600);
      await this.redisService.setEx(phone, { phone }, 59);

      res.json({ code: 1, key: uuid, phone, deliveryChannel });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  public updateTokens = async (req: Request, res: Response) => {
    try {
      const { token, refreshToken, ...user } = this.getCurrentUser(req);
      const oldRefreshToken = this.authCookieService.getRefreshTokenFromRequest(req);

      if (!oldRefreshToken) {
        throw new Error(user.lang === UserLangEnum.RU
          ? 'Пожалуйста, авторизуйтесь!'
          : 'Please log in!');
      }

      const userRefreshTokens = user.refreshTokens.map(({ refreshToken: refresh }) => refresh);

      const hasRefresh = userRefreshTokens.includes(oldRefreshToken);

      if (hasRefresh) {
        await UserRefreshTokenEntity.insert({ refreshToken, user });
      } else {
        this.loggerService.error(`Токен не найден: ${oldRefreshToken}, UserTokens: ${userRefreshTokens.join(', ')}`);
        throw new Error(user.lang === UserLangEnum.RU
          ? 'Ошибка аутентификации. Войдите заново!'
          : 'Authentication error. Please log in again!');
      }

      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { refreshTokens, ...rest } = user;

      this.authCookieService.setRefreshTokenCookie(res, refreshToken);

      res.json({
        code: 1,
        user: { ...rest, token },
      });
    } catch (e) {
      this.errorHandler(e, res, 401);
    }
  };

  public logout = async (req: Request, res: Response) => {
    try {
      const user = this.getCurrentUser(req);
      const refreshToken = this.authCookieService.getRefreshTokenFromRequest(req);

      if (!refreshToken) {
        throw new Error(user.lang === UserLangEnum.RU
          ? 'Токена не существует!'
          : 'Token does not exist!');
      }

      const userToken = await UserRefreshTokenEntity.findOne({ where: { refreshToken, user: { id: user.id } } });

      if (!userToken) {
        throw new Error(user.lang === UserLangEnum.RU
          ? 'Токена не существует!'
          : 'Token does not exist!');
      }

      await UserRefreshTokenEntity.delete(userToken.id);

      this.authCookieService.clearRefreshTokenCookie(res);

      res.json({ code: 1 });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  public recoveryPassword = async (req: Request, res: Response) => {
    try {
      const body = await phoneValidation.serverValidator(req.body) as { phone: string };
      const phone = phoneTransform(body.phone);

      const user = await this.findOne({ phone });
      if (!user) {
        res.json({ code: 2 });
        return;
      }

      const password = passwordGen();

      const deliveryChannel: MessageTypeEnum = !_.isEmpty(user.telegramId)
        ? MessageTypeEnum.TELEGRAM
        : MessageTypeEnum.SMS;

      this.bullMQQueuesService.sendSMSPassword({ phone, password, lang: user.lang });

      const hashPassword = bcrypt.hashSync(password, 10);

      await UserEntity.update(user.id, { password: hashPassword });
      res.json({ code: 1, deliveryChannel });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  public changeUserProfile = async (req: Request, res: Response) => {
    try {
      const { id, phone, lang } = this.getCurrentUser(req);
      const { confirmPassword, oldPassword, key, ...values } = await profileServerSchema.validate(req.body) as UserProfileType;

      if (values.password) {
        const fetchUser = await this.findOne({ phone }, { withPassword: true });
        if (oldPassword && fetchUser && confirmPassword === values.password) {
          const isValidPassword = bcrypt.compareSync(oldPassword, fetchUser.password);
          if (!isValidPassword) {
            res.json({ code: 2 });
            return;
          }
          const hashPassword = bcrypt.hashSync(values.password, 10);
          values.password = hashPassword;
        } else {
          throw new Error(lang === UserLangEnum.RU
            ? 'Пароль не совпадает или не введён старый пароль'
            : 'The password does not match or the old password is not entered');
        }
      }
      if (values?.name) {
        values.name = upperCase(values.name);
      }
      if (values.phone) {
        values.phone = phoneTransform(values.phone);
        if (key) {
          const data = await this.redisService.get<{ phone: string, code: string, result?: 'done' }>(key);
          if (data && data.result === 'done' && data.phone === values.phone) {
            await this.redisService.delete(data.phone);
          }
        } else {
          throw new Error(lang === UserLangEnum.RU
            ? 'Телефон не подтверждён'
            : 'Phone not verified');
        }
      }
      await UserEntity.update(id, values);

      res.json({ code: 1 });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  public unlinkTelegram = async (req: Request, res: Response) => {
    try {
      const { id, telegramId, lang } = this.getCurrentUser(req);

      if (!telegramId) {
        throw new Error(lang === UserLangEnum.RU
          ? 'Телеграм-аккаунт не найден'
          : 'Telegram account not found');
      }

      await UserEntity.update(id, { telegramId: null, telegramUsername: null });

      res.json({ code: 1 });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  public getMyGrades = async (req: Request, res: Response) => {
    try {
      const { id: userId } = this.getCurrentUser(req);

      const query = await queryPaginationWithParams.validate(req.query);
      
      const [items, count] = await this.gradeService.getMyGrades(query, userId);
      
      const paginationParams = {
        count,
        limit: query.limit,
        offset: query.offset,
      };
      
      res.json({ code: 1, items, paginationParams });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  public addFavorites = async (req: Request, res: Response) => {
    try {
      const user = this.getCurrentUser(req);
      const params = await paramsIdSchema.validate(req.params);

      const item = await this.itemService.findOne(params, user.lang, { withDeleted: true });

      await UserEntity.save({ ...user, favorites: [...user.favorites, item] });

      res.json({ code: 1, item });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  public removeFavorites = async (req: Request, res: Response) => {
    try {
      const user = this.getCurrentUser(req);
      const params = await paramsIdSchema.validate(req.params);

      const item = user.favorites.find((value) => value.id === params.id);

      if (!item) {
        throw new Error(user.lang === UserLangEnum.RU
          ? `Товар №${params.id} отсутствует в избранном`
          : `Item №${params.id} is not in favorites`);
      }

      await UserEntity.save({ ...user, favorites: user.favorites.filter((value) => value.id !== item.id) });

      res.json({ code: 1, item });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  public createOne = async (name: string, phone: string, lang: UserLangEnum, manager: EntityManager, password?: string) => {
    const user = {
      name: upperCase(name),
      phone: phoneTransform(phone),
      lang,
    };

    const candidate = await this.findOne({ phone: user.phone }, { withDeleted: true });

    if (candidate && password) {
      return { code: 2 };
    }
    if (candidate && !password) {
      const userRefreshTokenRepo = manager.getRepository(UserRefreshTokenEntity);
      const createdToken = this.tokenService.generateAccessToken(candidate.id, candidate.phone);
      const createdRefreshToken = this.tokenService.generateRefreshToken(candidate.id, candidate.phone);
      await userRefreshTokenRepo.insert({
        refreshToken: createdRefreshToken,
        user: { id: candidate.id } as UserEntity,
      });
      return { code: 1, user: candidate, token: createdToken, refreshToken: createdRefreshToken };
    }

    const userRepo = manager.getRepository(UserEntity);
    const userRefreshTokenRepo = manager.getRepository(UserRefreshTokenEntity);

    const newPassword = passwordGen();

    if (!password) {
      this.bullMQQueuesService.sendSMSPassword({ phone: user.phone, password: newPassword, lang: user.lang });
    }

    const userPassword = password || newPassword;

    const createdUser = await userRepo.save({
      ...user,
      password: bcrypt.hashSync(userPassword, 10),
    });

    const createdToken = this.tokenService.generateAccessToken(createdUser.id, createdUser.phone);
    const createdRefreshToken = this.tokenService.generateRefreshToken(createdUser.id, createdUser.phone);

    await userRefreshTokenRepo.insert({ refreshToken: createdRefreshToken, user: createdUser });

    return { code: 1, user: createdUser, token: createdToken, refreshToken: createdRefreshToken };
  };

  public getUserCard = async (req: Request, res: Response) => {
    try {
      const currentUser = this.getCurrentUser(req);
      const params = await paramsIdSchema.validate(req.params);

      const [user, gradeCount, messageCount, cartCount] = await Promise.all([
        this.findOne(params, { withDeleted: true, withOrders: true }),
        this.gradeService.getMyGradesCount({} as FetchGradeInterface, params.id),
        this.messageService.messageReportCount({}, { userId: params.id }),
        this.cartService.findManyCount({ ...params, lang: currentUser.lang }, undefined, undefined, { withoutJoin: true }),
      ]);

      if (!user) {
        throw new Error(currentUser.lang === UserLangEnum.RU
          ? `Пользователь с номером #${params.id} не существует`
          : `User with number #${params.id} does not exist`);
      }

      user.refreshTokens = await UserRefreshTokenEntity.find({ where: { user: { id: user.id } } });

      user.updated = user.refreshTokens.length ? moment.max(user.refreshTokens.map(({ created }) => moment(created))).toDate() : user.created;
      user.refreshTokens = [];

      const result: UserCardInterface = {
        ...user,
        amount: user.orders.filter(({ isPayment }) => isPayment).reduce((acc, order) => acc + getOrderPrice(order as unknown as OrderInterface), 0),
        gradeCount,
        messageCount,
        cartCount,
      };

      res.json({ code: 1, user: result });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  public getList = async (req: Request, res: Response) => {
    try {
      const query = await queryUsersListParams.validate(req.query) as UserListQueryInterface;

      const idsBuilder = UserEntity.createQueryBuilder('user')
        .select('user.id');

      this.applyUserListSortOrder(idsBuilder, query.sortField, query.sortOrder);

      if (!_.isNil(query?.limit) && !_.isNil(query?.offset)) {
        idsBuilder
          .limit(query.limit)
          .offset(query.offset);
      }

      if (query.withDeleted) {
        idsBuilder.withDeleted();
      }

      if (query.search) {
        idsBuilder
          .setParameter('search', `%${query.search}%`)
          .andWhere(new Brackets(qb => {
            qb
              .orWhere('user.name ILIKE :search')
              .orWhere('user.phone ILIKE :search');
          }));
      }

      const [ids, count] = await idsBuilder.getManyAndCount();

      let items: UserEntity[] = [];

      if (ids.length) {
        const idList = ids.map(({ id }) => id);

        const itemsBuilder = UserEntity.createQueryBuilder('user')
          .setParameter('ids', idList)
          .select([
            'user.id',
            'user.name',
            'user.phone',
            'user.created',
            'user.updated',
          ])
          .leftJoin('user.refreshTokens', 'refreshTokens')
          .addSelect([
            'refreshTokens.created',
          ])
          .where('user.id IN(:...ids)');

        this.applyUserListSortOrder(itemsBuilder, query.sortField, query.sortOrder);

        items = await itemsBuilder.getMany();
      }

      items.forEach((user) => {
        user.updated = user.refreshTokens.length ? moment.max(user.refreshTokens.map(({ created }) => moment(created))).toDate() : user.created;
        user.refreshTokens = [];
      });

      const paginationParams = {
        count,
        limit: query.limit,
        offset: query.offset,
      };

      res.json({ code: 1, items, paginationParams });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  public changeLang = async (req: Request, res: Response) => {
    try {
      const user = this.getCurrentUser(req);
      const query = await queryLanguageParams.validate(req.query);

      if (user.lang !== query.lang) {
        await UserEntity.update(user.id, { lang: query.lang });
      }

      res.json({ code: 1 });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  /**
   * Выдаёт пару JWT по валидной строке initData Telegram Web App для пользователя с привязанным telegramId
   * @param req - HTTP-запрос, тело JSON `{ initData: string }`
   * @param res - JSON: `code` 1 и `user` с `token` и `refreshToken`; `code` 2 при неверной подписи или сроке; `code` 3 если пользователь с таким Telegram не найден
   * @returns Promise после отправки ответа
   */
  public telegramWebAppAuth = async (req: Request, res: Response) => {
    try {
      const { initData } = await telegramWebAppAuthValidation.serverValidator(req.body) as { initData: string; };

      this.loggerService.info('UserService', `telegramWebAppAuth: request received, initDataLength=${initData.length}`);

      const botToken = process.env.TELEGRAM_TOKEN ?? '';

      if (_.isNil(botToken) || botToken === '') {
        this.loggerService.warn('UserService', 'TELEGRAM_TOKEN is not set, telegramWebAppAuth rejected');
        res.json({ code: 2 });
        return;
      }

      const telegramUserId = verifyTelegramWebAppInitDataAndGetTelegramUserId(initData, botToken);

      if (_.isNil(telegramUserId)) {
        this.loggerService.info('UserService', 'telegramWebAppAuth: invalid initData');
        res.json({ code: 2 });
        return;
      }

      const user = await this.findOne({ telegramId: telegramUserId });

      if (_.isNil(user)) {
        this.loggerService.info('UserService', `telegramWebAppAuth: no user for telegramId ${telegramUserId}`);
        res.json({ code: 3 });
        return;
      }

      const token = this.tokenService.generateAccessToken(user.id, user.phone);
      const refreshToken = this.tokenService.generateRefreshToken(user.id, user.phone);

      await UserRefreshTokenEntity.insert({ refreshToken, user });

      this.loggerService.info(
        'UserService',
        `telegramWebAppAuth: success, userId=${user.id}, telegramUserId=${telegramUserId}`,
      );

      this.authCookieService.setRefreshTokenCookie(res, refreshToken);

      res.json({
        code: 1,
        user: { ...user, token },
      });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  /**
   * Создаёт одноразовый токен привязки Telegram в Redis и URL deep link `https://t.me/...?start=...`
   * @param req - HTTP-запрос с JWT пользователя без привязанного Telegram
   * @param res - JSON: `code` 1 и поле `url`; `code` 2 при отсутствии имени бота в конфигурации; `code` 4 если Telegram уже привязан; `code` 5 при превышении лимита запросов
   * @returns Promise после отправки ответа
   */
  public createTelegramLinkToken = async (req: Request, res: Response) => {
    try {
      const currentUser = this.getCurrentUser(req);

      if (!_.isEmpty(currentUser.telegramId)) {
        res.json({ code: 4 });
        return;
      }

      const rateLimitKey = `TELEGRAM_LINK_RL:${currentUser.id}`;
      const rateLimitWindowSeconds = Number.parseInt(process.env.TELEGRAM_LINK_RATE_LIMIT_WINDOW_SEC ?? '60', 10);
      const rateLimitMaxRequests = Number.parseInt(process.env.TELEGRAM_LINK_RATE_LIMIT_MAX ?? '10', 10);
      const requestCount = await this.redisService.incrementWithWindowTtl(rateLimitKey, rateLimitWindowSeconds);

      if (requestCount > rateLimitMaxRequests) {
        this.loggerService.info('UserService', `createTelegramLinkToken: rate limit userId=${currentUser.id}`);
        res.json({ code: 5 });
        return;
      }

      const tokenBytesLength = 16;
      const linkToken = crypto.randomBytes(tokenBytesLength).toString('hex');
      const ttlSeconds = Number.parseInt(process.env.TELEGRAM_LINK_TOKEN_TTL_SEC ?? '900', 10);
      const redisKey = `TELEGRAM_LINK_TOKEN:${linkToken}`;

      await this.redisService.setEx(redisKey, { userId: currentUser.id }, ttlSeconds);

      const botUsername = (process.env.TELEGRAM_BOT_USERNAME ?? '').replace(/^@/, '');

      if (botUsername === '') {
        this.loggerService.error('UserService', 'TELEGRAM_BOT_USERNAME is not set, cannot build telegram link');
        await this.redisService.delete(redisKey);
        res.json({ code: 2 });
        return;
      }

      const url = `https://t.me/${botUsername}?start=${linkToken}`;

      res.json({ code: 1, url });
    } catch (e) {
      this.errorHandler(e, res);
    }
  };

  /**
   * Применяет ORDER BY для запроса реестра пользователей
   * @param builder - query builder выборки пользователей
   * @param sortField - поле сортировки из query
   * @param sortOrder - направление сортировки из query
   */
  private applyUserListSortOrder = (
    builder: SelectQueryBuilder<UserEntity>,
    sortField?: UserListSortFieldEnum,
    sortOrder?: UserListQueryInterface['sortOrder'],
  ): void => {
    if (sortField === UserListSortFieldEnum.CREATED && !_.isNil(sortOrder)) {
      const direction = this.sqlHelpersService.getSqlSortDirection(sortOrder);
      builder
        .orderBy('user.created', direction)
        .addOrderBy('user.id', 'DESC');
      return;
    }

    if (sortField === UserListSortFieldEnum.LAST_ACTIVITY && !_.isNil(sortOrder)) {
      const direction = this.sqlHelpersService.getSqlSortDirection(sortOrder);
      const lastActivitySubQuery = builder
        .subQuery()
        .select('MAX(refreshTokenForSort.created)')
        .from(UserRefreshTokenEntity, 'refreshTokenForSort')
        .where('"refreshTokenForSort"."user_id" = "user"."id"')
        .getQuery();

      builder
        .orderBy(`COALESCE(${lastActivitySubQuery}, user.created)`, direction)
        .addOrderBy('user.id', 'DESC');
      return;
    }

    builder.orderBy('user.id', 'DESC');
  };
}
