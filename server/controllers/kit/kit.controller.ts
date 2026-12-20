import type { Request, Response } from 'express';
import { Container, Singleton } from 'typescript-ioc';

import { BaseService } from '@server/services/app/base.service';
import { KitService } from '@server/services/kit/kit.service';
import { newKitValidation } from '@/validations/validations';
import { kitItemsQuerySchema, kitTreeQuerySchema, paramsIdSchema, queryOptionalSchema } from '@server/utilities/convertation.params';
import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import type { KitFormInterface } from '@/types/kit/Kit';

@Singleton
export class KitController extends BaseService {
  private readonly kitService = Container.get(KitService);

  /**
   * Отдаёт полные комплекты для товаров карточки или корзины
   * @param req - запрос с itemIds
   * @param res - ответ со списком комплектов
   */
  public findForItems = async (req: Request, res: Response) => {
    try {
      const user = this.getCurrentUser(req);
      const { itemIds } = await kitItemsQuerySchema.validate(req.query);
      const kits = await this.kitService.findForItems(itemIds, user?.lang ?? UserLangEnum.RU);

      res.json({ code: 1, kits });
    } catch (error) {
      this.errorHandler(error, res);
    }
  };

  /**
   * Отдаёт компактные правила комплектов для расчёта корзины и карточки
   * @param req - запрос с itemIds
   * @param res - ответ со списком правил
   */
  public findCalculationRules = async (req: Request, res: Response) => {
    try {
      const { itemIds } = await kitItemsQuerySchema.validate(req.query);
      const rules = await this.kitService.findCalculationRulesForItemIds(itemIds);

      res.json({ code: 1, rules });
    } catch (error) {
      this.errorHandler(error, res);
    }
  };

  /**
   * Отдаёт узлы дерева для админки
   * @param req - запрос с groupId, search или itemIds
   * @param res - ответ с узлами
   */
  public findTree = async (req: Request, res: Response) => {
    try {
      const user = this.getCurrentUser(req);
      const { groupId, search, itemIds } = await kitTreeQuerySchema.validate(req.query);
      const nodes = await this.kitService.findTree(user.lang, { groupId, search, itemIds });

      res.json({ code: 1, nodes });
    } catch (error) {
      this.errorHandler(error, res);
    }
  };

  /**
   * Отдаёт список комплектов
   * @param req - запрос администратора
   * @param res - ответ со списком
   */
  public findMany = async (req: Request, res: Response) => {
    try {
      const user = this.getCurrentUser(req);
      const { withDeleted } = await queryOptionalSchema.validate(req.query);
      const kits = await this.kitService.findMany(user.lang, withDeleted);

      res.json({ code: 1, kits });
    } catch (error) {
      this.errorHandler(error, res);
    }
  };

  /**
   * Отдаёт один комплект
   * @param req - запрос с id
   * @param res - ответ с комплектом
   */
  public findOne = async (req: Request, res: Response) => {
    try {
      const user = this.getCurrentUser(req);
      const params = await paramsIdSchema.validate(req.params);
      const { withDeleted } = await queryOptionalSchema.validate(req.query);
      const kit = await this.kitService.findOne(params, user.lang, withDeleted);

      res.json({ code: 1, kit });
    } catch (error) {
      this.errorHandler(error, res);
    }
  };

  /**
   * Создаёт комплект
   * @param req - тело формы
   * @param res - ответ с кодом и комплектом
   */
  public createOne = async (req: Request, res: Response) => {
    try {
      const user = this.getCurrentUser(req);
      const body = await newKitValidation.serverValidator(req.body) as KitFormInterface;
      const result = await this.kitService.createOne(body, user.lang);

      res.json(result);
    } catch (error) {
      this.errorHandler(error, res);
    }
  };

  /**
   * Обновляет комплект
   * @param req - id и тело формы
   * @param res - ответ с кодом и комплектом
   */
  public updateOne = async (req: Request, res: Response) => {
    try {
      const user = this.getCurrentUser(req);
      const params = await paramsIdSchema.validate(req.params);
      const body = await newKitValidation.serverValidator(req.body) as KitFormInterface;
      const result = await this.kitService.updateOne(params, body, user.lang);

      res.json(result);
    } catch (error) {
      this.errorHandler(error, res);
    }
  };

  /**
   * Мягко удаляет комплект
   * @param req - id комплекта
   * @param res - ответ с комплектом
   */
  public deleteOne = async (req: Request, res: Response) => {
    try {
      const user = this.getCurrentUser(req);
      const params = await paramsIdSchema.validate(req.params);
      const kit = await this.kitService.deleteOne(params, user.lang);

      res.json({ code: 1, kit });
    } catch (error) {
      this.errorHandler(error, res);
    }
  };

  /**
   * Восстанавливает комплект
   * @param req - id комплекта
   * @param res - ответ с комплектом
   */
  public restoreOne = async (req: Request, res: Response) => {
    try {
      const user = this.getCurrentUser(req);
      const params = await paramsIdSchema.validate(req.params);
      const kit = await this.kitService.restoreOne(params, user.lang);

      res.json({ code: 1, kit });
    } catch (error) {
      this.errorHandler(error, res);
    }
  };
}
