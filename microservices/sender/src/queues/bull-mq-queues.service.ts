import { Queue, type JobsOptions } from 'bullmq';
import { Singleton } from 'typescript-ioc';

import { redisConfig } from '@server/db/database.service';
import { BullMQQueuesEnum } from '@microservices/sender/enums/bull-mq-queues.enum';
import type { SmsCodeParameterInterface, SmsPasswordParameterInterface, SmsReceiptParameterInterface } from '@server/services/integration/sms.service';
import type { TelegramJobInterface, TelegramAdminJobInterface } from '@microservices/sender/types/telegram-job.interface';
import type { OrderEntity } from '@server/db/entities/order.entity';
import type { NpdNalogOrderInterface } from '@server/types/integration/npd-nalog/npd-nalog-order.interface';

@Singleton
export class BullMQQueuesService {
  private readonly repeatedDeliveryJobOptions: JobsOptions = {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 20000,
    },
  };

  /**
   * Создаёт очередь BullMQ
   * @param queue - имя очереди
   * @param defaultJobOptions - повторы и пауза для задач этой очереди
   * @returns очередь
   */
  private readonly createQueue = (queue: BullMQQueuesEnum, defaultJobOptions?: JobsOptions) => new Queue(queue, {
    connection: redisConfig,
    defaultJobOptions,
  });

  private readonly queues: Record<BullMQQueuesEnum, Queue> = {
    [BullMQQueuesEnum.SMS_CODE_QUEUE]: this.createQueue(BullMQQueuesEnum.SMS_CODE_QUEUE, this.repeatedDeliveryJobOptions),
    [BullMQQueuesEnum.SMS_PASSWORD_QUEUE]: this.createQueue(BullMQQueuesEnum.SMS_PASSWORD_QUEUE, this.repeatedDeliveryJobOptions),
    [BullMQQueuesEnum.SMS_RECEIPT_QUEUE]: this.createQueue(BullMQQueuesEnum.SMS_RECEIPT_QUEUE, this.repeatedDeliveryJobOptions),
    [BullMQQueuesEnum.TELEGRAM_QUEUE]: this.createQueue(BullMQQueuesEnum.TELEGRAM_QUEUE, this.repeatedDeliveryJobOptions),
    [BullMQQueuesEnum.TELEGRAM_ADMIN_QUEUE]: this.createQueue(BullMQQueuesEnum.TELEGRAM_ADMIN_QUEUE, this.repeatedDeliveryJobOptions),
    [BullMQQueuesEnum.CDEK_DELIVERY_QUEUE]: this.createQueue(BullMQQueuesEnum.CDEK_DELIVERY_QUEUE),
    [BullMQQueuesEnum.NPD_NALOG_QUEUE]: this.createQueue(BullMQQueuesEnum.NPD_NALOG_QUEUE),
  };

  public sendSMSCode = (data: SmsCodeParameterInterface) => this.queues[BullMQQueuesEnum.SMS_CODE_QUEUE].add(BullMQQueuesEnum.SMS_CODE_QUEUE, data);

  public sendSMSPassword = (data: SmsPasswordParameterInterface) => this.queues[BullMQQueuesEnum.SMS_PASSWORD_QUEUE].add(BullMQQueuesEnum.SMS_PASSWORD_QUEUE, data);

  public sendSMSReceipt = (data: SmsReceiptParameterInterface) => this.queues[BullMQQueuesEnum.SMS_RECEIPT_QUEUE].add(BullMQQueuesEnum.SMS_RECEIPT_QUEUE, data);

  public sendTelegramMessage = (data: TelegramJobInterface) => this.queues[BullMQQueuesEnum.TELEGRAM_QUEUE].add(BullMQQueuesEnum.TELEGRAM_QUEUE, data);

  public sendTelegramAdminMessage = (data: TelegramAdminJobInterface) => this.queues[BullMQQueuesEnum.TELEGRAM_ADMIN_QUEUE].add(BullMQQueuesEnum.TELEGRAM_ADMIN_QUEUE, data);

  public CDEKCreateDeliveryOrder = (data: OrderEntity) => this.queues[BullMQQueuesEnum.CDEK_DELIVERY_QUEUE].add(BullMQQueuesEnum.CDEK_DELIVERY_QUEUE, data);

  public NPDNalogCreateOrder = (data: NpdNalogOrderInterface) => this.queues[BullMQQueuesEnum.NPD_NALOG_QUEUE].add(BullMQQueuesEnum.NPD_NALOG_QUEUE, data);
}
