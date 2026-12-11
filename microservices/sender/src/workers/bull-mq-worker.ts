import { Worker, type Job } from 'bullmq';
import { Container } from 'typescript-ioc';
import _ from 'lodash';

import { LoggerService } from '@server/services/app/logger.service';
import { TelegramService } from '@server/services/integration/telegram.service';
import { MailService } from '@server/services/integration/mail.service';
import { CDEKService } from '@server/services/delivery/cdek.service';
import { NpdNalogService } from '@server/services/integration/npd-nalog.service';
import { SmsService, type SmsCodeParameterInterface, type SmsPasswordParameterInterface, type SmsReceiptParameterInterface } from '@server/services/integration/sms.service';
import { SmsTransactionalJobMethodEnum } from '@server/types/integration/enums/sms-transactional-job-method.enum';
import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import { UserEntity } from '@server/db/entities/user.entity';
import { redisConfig } from '@server/db/database.service';
import { RedisService } from '@server/db/redis.service';
import { BullMQQueuesEnum } from '@microservices/sender/enums/bull-mq-queues.enum';
import type { TelegramJobInterface, TelegramAdminJobInterface } from '@microservices/sender/types/telegram-job.interface';
import type { OrderEntity } from '@server/db/entities/order.entity';
import type { NpdNalogOrderInterface } from '@server/types/integration/npd-nalog/npd-nalog-order.interface';

type JobInterface = TelegramJobInterface &
  TelegramAdminJobInterface &
  SmsCodeParameterInterface &
  SmsPasswordParameterInterface &
  SmsReceiptParameterInterface &
  OrderEntity &
  NpdNalogOrderInterface;

interface WorkerConfigInterface {
  queue: BullMQQueuesEnum;
  processor: (job: Job<JobInterface, any, string>) => Promise<void>;
  name: string;
}

export class BullMQWorker {
  private TAG = 'BullMQWorker';

  private readonly loggerService = Container.get(LoggerService);

  private readonly telegramChannelDownNoticeKey = 'telegram-channel-down-notice';

  private readonly telegramChannelDownNoticeTtlSeconds = 30 * 60;

  private readonly telegramService = Container.get(TelegramService);

  private readonly mailService = Container.get(MailService);

  private readonly redisService = Container.get(RedisService);

  private readonly smsService = Container.get(SmsService);

  private readonly CDEKService = Container.get(CDEKService);

  private readonly npdNalogService = Container.get(NpdNalogService);

  private workers: Map<BullMQQueuesEnum, Worker> = new Map();

  public init = () => {
    const options = { connection: redisConfig, concurrency: 1 };

    const workerConfigs: WorkerConfigInterface[] = [
      { queue: BullMQQueuesEnum.SMS_CODE_QUEUE, processor: this.processSMSCodeJob, name: 'SMS code' },
      { queue: BullMQQueuesEnum.SMS_PASSWORD_QUEUE, processor: this.processSMSPasswordJob, name: 'SMS password' },
      { queue: BullMQQueuesEnum.SMS_RECEIPT_QUEUE, processor: this.processSMSReceiptJob, name: 'SMS receipt' },
      { queue: BullMQQueuesEnum.TELEGRAM_QUEUE, processor: this.processTelegramJob, name: 'Telegram' },
      { queue: BullMQQueuesEnum.TELEGRAM_ADMIN_QUEUE, processor: this.processTelegramAdminJob, name: 'Telegram admin' },
      { queue: BullMQQueuesEnum.CDEK_DELIVERY_QUEUE, processor: this.processCDEKDeliveryJob, name: 'CDEK delivery' },
      { queue: BullMQQueuesEnum.NPD_NALOG_QUEUE, processor: this.processNPDNalogCreateOrderJob, name: 'NPD Nalog' },
    ];

    workerConfigs.forEach((config) => {
      const worker = new Worker(config.queue, config.processor, options);
      this.workers.set(config.queue, worker);
      this.setupEventHandlers(worker, config.name);
    });
  };

  public close = async () => {
    this.loggerService.info(this.TAG, 'Завершение работы воркеров...');
    
    await Promise.all([...this.workers.values()].map(worker => worker.close()));
    
    this.loggerService.info(this.TAG, 'Все воркеры остановлены');
  };

  private processSMSCodeJob = async (job: Job<SmsCodeParameterInterface>) => (
    this.processSMSJob(job, SmsTransactionalJobMethodEnum.SEND_CODE)
  );

  private processSMSPasswordJob = async (job: Job<SmsPasswordParameterInterface>) => (
    this.processSMSJob(job, SmsTransactionalJobMethodEnum.SEND_PASS)
  );

  private processSMSReceiptJob = async (job: Job<SmsReceiptParameterInterface>) => (
    this.processSMSJob(job, SmsTransactionalJobMethodEnum.SEND_RECEIPT)
  );

  /**
   * Определяет chat id Telegram для transactional-сообщения: из задачи или по телефону в БД
   * @param data - payload SMS-задачи BullMQ
   * @returns telegramId или undefined
   */
  private resolveEffectiveTelegramIdFromSmsJob = async (
    data: SmsCodeParameterInterface | SmsPasswordParameterInterface | SmsReceiptParameterInterface,
  ): Promise<string | undefined> => {
    if (data.forceSmsDelivery === true) {
      return undefined;
    }

    if (!_.isEmpty(data.telegramId)) {
      return data.telegramId;
    }

    const { phone } = data;
    const user = await UserEntity.findOne({
      select: ['telegramId'],
      where: { phone },
    });

    if (user && !_.isEmpty(user.telegramId)) {
      return user.telegramId ?? undefined;
    }

    return undefined;
  };

  /**
   * Отправляет код / пароль / чек в Telegram; при успехе возвращает true (есть message_id)
   * @param job - задача BullMQ
   * @param method - вид сообщения
   * @param telegramId - id чата Telegram
   * @returns true если Bot API вернул message_id
   */
  private trySendTransactionalUserTelegramFromSmsJob = async (
    job: Job<SmsCodeParameterInterface | SmsPasswordParameterInterface | SmsReceiptParameterInterface>,
    method: SmsTransactionalJobMethodEnum,
    telegramId: string,
  ): Promise<boolean> => {
    let messageText: string;

    if (method === SmsTransactionalJobMethodEnum.SEND_CODE) {
      const { code } = job.data as SmsCodeParameterInterface;
      messageText = this.smsService.buildPhoneVerificationCodeMessageText(code);
    } else if (method === SmsTransactionalJobMethodEnum.SEND_PASS) {
      const { password } = job.data as SmsPasswordParameterInterface;
      messageText = this.smsService.buildLoginPasswordMessageText(password);
    } else {
      const { receipt } = job.data as SmsReceiptParameterInterface;
      messageText = this.smsService.buildReceiptMessageText(receipt);
    }

    try {
      const result = await this.telegramService.sendMessage(messageText, telegramId);

      if (result && typeof result.message_id === 'number') {
        return true;
      }
    } catch (error) {
      this.loggerService.error(this.TAG, `Transactional Telegram не отправлено (задача #${job.id}):`, error);
    }

    return false;
  };

  /**
   * Обрабатывает SMS-задачу: при привязанном Telegram сначала Telegram, иначе или при сбое — SMS (резерв).
   * Если оператор не принял SMS на последней попытке, пишет админу на почту.
   * @param job - задача BullMQ
   * @param method - метод SmsService
   */
  private processSMSJob = async (
    job: Job<SmsCodeParameterInterface | SmsPasswordParameterInterface | SmsReceiptParameterInterface>,
    method: SmsTransactionalJobMethodEnum,
  ) => {
    const name = 'SMS';
    try {
      this.loggerService.info(this.TAG, `Обработка ${name} задачи #${job.id}`, job.data);

      const { phone, lang } = job.data;
      const effectiveTelegramId = await this.resolveEffectiveTelegramIdFromSmsJob(job.data);

      if (!_.isEmpty(effectiveTelegramId)) {
        const telegramDelivered = await this.trySendTransactionalUserTelegramFromSmsJob(job, method, effectiveTelegramId as string);

        if (telegramDelivered) {
          return;
        }

        this.loggerService.warn(this.TAG, `Резерв SMS после неуспеха Telegram (задача #${job.id}, phone=${phone})`);
      }

      if (method === SmsTransactionalJobMethodEnum.SEND_CODE) {
        const { code } = job.data as SmsCodeParameterInterface;
        await this.smsService.sendCode(phone, code, lang);
      } else if (method === SmsTransactionalJobMethodEnum.SEND_PASS) {
        const { password } = job.data as SmsPasswordParameterInterface;
        await this.smsService.sendPass(phone, password, lang);
      } else {
        const { receipt } = job.data as SmsReceiptParameterInterface;
        await this.smsService.sendReceipt(phone, receipt, lang);
      }
    } catch (error) {
      this.loggerService.error(this.TAG, `Ошибка при обработке ${name} задачи #${job.id}:`, error);
      await this.notifyAdminWhenSmsWasNotAccepted(job, method, error);
    }
  };

  /**
   * Отправляет сообщение клиенту или публикацию. На последней неудаче пишет, что Telegram не отвечает.
   * @param job - задача очереди Telegram
   */
  private processTelegramJob = async (job: Job<TelegramJobInterface>) => {
    const name = 'Telegram';
    const isLastDeliveryAttempt = this.isLastDeliveryAttempt(job);

    try {
      this.loggerService.info(`Обработка ${name} задачи #${job.id}`, job.data);

      const { message, telegramId, images, options, item } = job.data;

      if (images) {
        await this.telegramService.sendMessageWithPhotos(message, images, telegramId, item, options, isLastDeliveryAttempt);
      } else {
        await this.telegramService.sendMessage(message, telegramId, options);
      }
      this.loggerService.info(this.TAG, `${name} сообщение отправлено успешно: #${job.id}`);
    } catch (error) {
      this.loggerService.error(this.TAG, `Ошибка при обработке ${name} задачи #${job.id}:`, error);

      if (!isLastDeliveryAttempt) {
        throw error;
      }

      await this.sendTelegramChannelDownNotice(this.buildTelegramFailureContext(job));
    }
  };

  /**
   * Отправляет админское уведомление. На последней неудаче шлёт письмо о новом заказе или о молчании Telegram.
   * @param job - задача админской очереди
   */
  private processTelegramAdminJob = async (job: Job<TelegramAdminJobInterface>) => {
    const name = 'Telegram';

    try {
      this.loggerService.info(`Обработка ${name} задачи #${job.id}`, job.data);

      const { messageRu, messageEn, options } = job.data;
      const { deliveredCount } = await this.telegramService.sendAdminMessages(messageRu, messageEn, options);

      if (deliveredCount > 0) {
        this.loggerService.info(this.TAG, `${name} сообщение отправлено успешно: #${job.id}`);
        return;
      }

      throw new Error('Telegram admin: ни одному получателю не доставлено');
    } catch (error) {
      this.loggerService.error(this.TAG, `Ошибка при обработке ${name} задачи #${job.id}:`, error);

      if (!this.isLastDeliveryAttempt(job)) {
        throw error;
      }

      const { messageRu, isNewOrderAlert } = job.data;

      if (isNewOrderAlert) {
        await this.mailService.sendNewOrderAlert(messageRu);
        this.loggerService.warn(this.TAG, `Telegram не доставлен за 3 попытки, ушло письмо о заказе #${job.id}`);
        return;
      }

      await this.sendTelegramChannelDownNotice(this.readFirstPlainLine(messageRu));
    }
  };

  private processCDEKDeliveryJob = async (job: Job<OrderEntity>) => {
    const name = 'CDEK';
    try {
      this.loggerService.info(`Обработка ${name} задачи #${job.id}`, job.data);

      await this.CDEKService.createOrder(job.data);

      this.loggerService.info(this.TAG, `${name} задача завершена успешно: #${job.id}`);
    } catch (error) {
      this.loggerService.error(this.TAG, `Ошибка при обработке ${name} задачи #${job.id}:`, error);
      throw error;
    }
  };

  private processNPDNalogCreateOrderJob = async (job: Job<NpdNalogOrderInterface>) => {
    const name = 'NPD Nalog';
    try {
      this.loggerService.info(`Обработка ${name} задачи #${job.id}`, job.data);

      await this.npdNalogService.addIncome(job.data);

      this.loggerService.info(this.TAG, `${name} задача завершена успешно: #${job.id}`);
    } catch (error) {
      this.loggerService.error(this.TAG, `Ошибка при обработке ${name} задачи #${job.id}:`, error);
      throw error;
    }
  };

  /**
   * Проверяет, что текущий заход BullMQ — последний
   * @param job - задача очереди
   * @returns true на последней попытке
   */
  private isLastDeliveryAttempt = (job: Job): boolean => {
    const maximumAttempts = job.opts.attempts ?? 1;

    return job.attemptsMade + 1 >= maximumAttempts;
  };

  /**
   * Пишет админу, что оператор не принял SMS, и завершает задачу, если письмо ушло
   * @param job - задача SMS
   * @param method - вид сообщения
   * @param error - ошибка доставки, которую нужно пробросить, если письмо не отправлено
   */
  private notifyAdminWhenSmsWasNotAccepted = async (
    job: Job<SmsCodeParameterInterface | SmsPasswordParameterInterface | SmsReceiptParameterInterface>,
    method: SmsTransactionalJobMethodEnum,
    error: unknown,
  ): Promise<void> => {
    if (!this.isLastDeliveryAttempt(job)) {
      throw error;
    }

    const { phone } = job.data;

    try {
      await this.mailService.sendSmsNotDeliveredAlert(phone, this.resolveSmsMessageKindLabel(method));
      this.loggerService.warn(this.TAG, `SMS не принята за 3 попытки, ушло письмо (задача #${job.id}, phone=${phone})`);
    } catch (mailError) {
      this.loggerService.error(this.TAG, `Не удалось отправить письмо о непринятой SMS (задача #${job.id})`, mailError);
      throw error;
    }
  };

  /**
   * Возвращает подпись вида SMS без текста кода, пароля и чека
   * @param method - вид сообщения
   * @returns короткая подпись для письма
   */
  private resolveSmsMessageKindLabel = (method: SmsTransactionalJobMethodEnum): string => {
    if (method === SmsTransactionalJobMethodEnum.SEND_CODE) {
      return 'код подтверждения';
    }

    if (method === SmsTransactionalJobMethodEnum.SEND_PASS) {
      return 'пароль';
    }

    return 'чек';
  };

  /**
   * Отправляет одно сервисное письмо о молчании Telegram на 30 минут
   * @param contextLine - что именно не ушло
   */
  private sendTelegramChannelDownNotice = async (contextLine: string): Promise<void> => {
    const isNoticeClaimed = await this.redisService.setIfAbsent(
      this.telegramChannelDownNoticeKey,
      { sentAt: new Date().toISOString() },
      this.telegramChannelDownNoticeTtlSeconds,
    );

    if (!isNoticeClaimed) {
      this.loggerService.warn(this.TAG, 'Уведомление о недоступности Telegram уже отправлено за последние 30 минут');
      return;
    }

    try {
      await this.mailService.sendTelegramChannelDownAlert(contextLine);
      this.loggerService.warn(this.TAG, `Telegram не доставлен за 3 попытки, ушло сервисное письмо: ${contextLine}`);
    } catch (error) {
      await this.redisService.delete(this.telegramChannelDownNoticeKey);
      throw error;
    }
  };

  /**
   * Собирает строку контекста для сбоя клиентского Telegram или публикации
   * @param job - задача Telegram
   * @returns короткая строка без полного текста сообщения
   */
  private buildTelegramFailureContext = (job: Job<TelegramJobInterface>): string => {
    const { item } = job.data;

    if (_.isNil(item)) {
      return 'Сообщение клиенту не доставлено';
    }

    const itemName = item.translations?.find(({ lang }) => lang === UserLangEnum.RU)?.name ?? item.translateName;

    if (_.isEmpty(itemName)) {
      return `Не опубликовался товар ${item.id}`;
    }

    return `Не опубликовался товар: ${itemName}`;
  };

  /**
   * Возвращает первую непустую строку админского сообщения без HTML
   * @param message - текст уведомления
   * @returns строка контекста
   */
  private readFirstPlainLine = (message: string | string[]): string => {
    const lines = Array.isArray(message) ? message : message.split('\n');
    const firstLine = lines
      .map((line) => line.replace(/<[^>]*>/g, '').trim())
      .find((line) => !_.isEmpty(line));

    return firstLine ?? 'Сообщение не доставлено';
  };

  private setupEventHandlers = (worker: Worker, workerName: string) => {
    worker.on('completed', (job: Job) => {
      this.loggerService.info(this.TAG, `${workerName} задача #${job.id} завершена`);
    });
    worker.on('failed', (job: Job | undefined, error: Error) => {
      this.loggerService.error(this.TAG, `${workerName} задача #${job?.id} завершилась ошибкой:`, error);
    });
    worker.on('error', (error: Error) => {
      this.loggerService.error(this.TAG, `Ошибка в ${workerName} worker:`, error);
    });
  };
}
