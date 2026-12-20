import { Container, Singleton } from 'typescript-ioc';
import type { Router } from 'express';

import { BaseRouter } from '@server/routes/base.route';
import { KitController } from '@server/controllers/kit/kit.controller';

@Singleton
export class KitRoute extends BaseRouter {
  private readonly kitController = Container.get(KitController);

  /**
   * Регистрирует маршруты комплектов
   * @param router - общий роутер приложения
   */
  public set = (router: Router) => {
    router.get(this.routes.kit.findForItems, this.middlewareService.optionalJwtAuth, this.kitController.findForItems);
    router.get(this.routes.kit.findCalculationRules, this.middlewareService.optionalJwtAuth, this.kitController.findCalculationRules);
    router.get(this.routes.kit.findTree, this.middlewareService.jwtToken, this.middlewareService.checkAdminAccess, this.kitController.findTree);
    router.get(this.routes.kit.findMany, this.middlewareService.jwtToken, this.middlewareService.checkAdminAccess, this.kitController.findMany);
    router.get(this.routes.kit.findOne(), this.middlewareService.jwtToken, this.middlewareService.checkAdminAccess, this.kitController.findOne);
    router.post(this.routes.kit.createOne, this.middlewareService.jwtToken, this.middlewareService.checkAdminAccess, this.kitController.createOne);
    router.put(this.routes.kit.updateOne(), this.middlewareService.jwtToken, this.middlewareService.checkAdminAccess, this.kitController.updateOne);
    router.delete(this.routes.kit.deleteOne(), this.middlewareService.jwtToken, this.middlewareService.checkAdminAccess, this.kitController.deleteOne);
    router.patch(this.routes.kit.restoreOne(), this.middlewareService.jwtToken, this.middlewareService.checkAdminAccess, this.kitController.restoreOne);
  };
}
