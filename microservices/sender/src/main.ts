import { Container } from 'typescript-ioc';

import { LoggerService } from '@server/services/app/logger.service';
import { BullMQWorker } from '@microservices/sender/workers/bull-mq-worker';
import { DatabaseService } from '@server/db/database.service';
import { RedisService } from '@server/db/redis.service';
import { OrderService } from '@server/services/order/order.service';
import { CDEKService } from '@server/services/delivery/cdek.service';
import { TelegramBotService } from '@server/services/integration/telegram-bot.service';
import { MailService } from '@server/services/integration/mail.service';

class Sender {
  private readonly bullMQWorker = Container.get(BullMQWorker);

  private readonly loggerService = Container.get(LoggerService);

  private readonly databaseService = Container.get(DatabaseService);

  private readonly redisService = Container.get(RedisService);

  private readonly orderService = Container.get(OrderService);

  private readonly CDEKService = Container.get(CDEKService);

  private readonly telegramBotService = Container.get(TelegramBotService);

  private readonly mailService = Container.get(MailService);

  public init = async () => {
    try {
      await this.databaseService.init();
      await this.redisService.init();
      await this.orderService.subscribe();

      try {
        await this.CDEKService.init();
      } catch (error) {
        this.loggerService.error('Sender', 'СДЭК не инициализирован, запуск продолжается', error);
      }

      await this.telegramBotService.init({ mode: 'outboundOnly' });
      await this.mailService.init();
      this.bullMQWorker.init();
      this.loggerService.info('Сервис BullMQ Worker успешно запущен');

      this.setupGracefulShutdown();
    } catch (error) {
      this.loggerService.error('Failed to start BullMQ Worker:', error);
      process.exit(1);
    }
  };

  private setupGracefulShutdown = () => {
    process.on('SIGTERM', this.gracefulShutdown);
    process.on('SIGINT', this.gracefulShutdown);
  };

  private gracefulShutdown = async (signal: string) => {
    this.loggerService.info(`${signal} received, shutting down gracefully`);

    try {
      this.telegramBotService.stopBot(signal);
      await this.bullMQWorker.close();
      this.loggerService.info('BullMQ Worker stopped gracefully');
      process.exit(0);
    } catch (error) {
      this.loggerService.error('Error during shutdown:', error);
      process.exit(1);
    }
  };
}

const start = new Sender();

start.init();
