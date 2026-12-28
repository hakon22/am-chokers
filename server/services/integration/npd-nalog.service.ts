import { Container, Singleton } from 'typescript-ioc';
import lknpdNalogApi from 'lknpd-nalog-api';

import { BaseService } from '@server/services/app/base.service';
import { issueOrReuseNpdIncome } from '@/utilities/order/reissuePaidOrderNpdReceipt';
import { BullMQQueuesService } from '@microservices/sender/queues/bull-mq-queues.service';
import { OrderService } from '@server/services/order/order.service';
import { OrderEntity } from '@server/db/entities/order.entity';
import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import type { NpdNalogOrderInterface } from '@server/types/integration/npd-nalog/npd-nalog-order.interface';

@Singleton
export class NpdNalogService extends BaseService {
  private readonly TAG = 'NPD Nalog Service';

  private readonly bullMQQueuesService = Container.get(BullMQQueuesService);

  private readonly orderService = Container.get(OrderService);

  public getInstance = async () => {
    return new lknpdNalogApi.NalogApi({ inn: process.env.NEXT_PUBLIC_INN, password: process.env.LK_NALOG_PASSWORD });
  };

  /**
   * Выпускает или переиспользует НПД-чек и при необходимости ставит уведомление в очередь
   * @param payload - заказ и позиции чека
   * @param options - настройки отправки уведомления покупателю, по умолчанию оно включено
   * @returns `Promise`, завершающийся после обработки чека и постановки уведомления, если оно включено
   */
  public addIncome = async (
    payload: NpdNalogOrderInterface,
    options: { sendReceiptNotification?: boolean; } = {},
  ) => {
    if (process.env.NODE_ENV === 'development') {
      return;
    }

    const { order, items } = payload;
    const { sendReceiptNotification = true } = options;
    try {
      await issueOrReuseNpdIncome(order.receiptId, items, sendReceiptNotification, {
        createIncome: (incomeItems) => this.createNpdIncome(incomeItems),
        persistReceiptId: (receiptId) => this.persistOrderReceiptId(order.id, receiptId),
        notifyCustomer: () => this.notifyCustomerAboutReceipt(order.id),
      });
    } catch (e) {
      const messageRu = `Не удалось обработать НПД-чек по заказу №${order.id}: ${JSON.stringify(e)}`;
      this.bullMQQueuesService.sendTelegramAdminMessage({
        messageRu,
        messageEn: `Failed to process the NPD receipt for order #${order.id}: ${JSON.stringify(e)}`,
      }).catch((notificationError) => {
        this.loggerService.error(this.TAG, `Не удалось поставить уведомление администратору по заказу №${order.id}`, notificationError);
      });
      this.loggerService.error(this.TAG, messageRu, e);
      throw new Error(messageRu);
    }
  };

  /**
   * Создаёт чек в API ФНС
   * @param incomeItems - позиции чека
   * @returns идентификатор созданного чека
   */
  private createNpdIncome = async (incomeItems: NpdNalogOrderInterface['items']): Promise<string | undefined> => {
    const instance = await this.getInstance();
    return instance.addIncome(incomeItems);
  };

  /**
   * Сохраняет идентификатор чека в заказе
   * @param orderId - номер заказа
   * @param receiptId - идентификатор чека ФНС
   * @returns `Promise`, завершающийся после записи в БД
   */
  private persistOrderReceiptId = async (orderId: number, receiptId: string): Promise<void> => {
    await OrderEntity
      .createQueryBuilder('order')
      .update()
      .set({ receiptId })
      .where('"order"."id" = :orderId', { orderId })
      .execute();
  };

  /**
   * Ставит уведомление покупателю о чеке в очередь
   * @param orderId - номер заказа
   * @returns `Promise`, завершающийся после постановки SMS в очередь
   */
  private notifyCustomerAboutReceipt = async (orderId: number): Promise<void> => {
    const newOrder = await this.orderService.findOne({ id: orderId }, UserLangEnum.RU);

    await this.bullMQQueuesService.sendSMSReceipt({
      phone: newOrder.user.phone,
      lang: newOrder.user.lang,
      receipt: newOrder.receiptUrl,
    });
  };
}
