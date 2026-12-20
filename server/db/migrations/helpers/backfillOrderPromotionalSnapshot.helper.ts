import _ from 'lodash';
import type { QueryRunner } from 'typeorm';

import { OrderPositionEntity } from '@server/db/entities/order.position.entity';
import { PromotionalEntity } from '@server/db/entities/promotional.entity';
import { getOrderPrice } from '@/utilities/order/getOrderPrice';
import { buildOrderPromotionalSnapshot } from '@/utilities/order/buildOrderPromotionalSnapshot';
import { moneyToKopecks } from '@/utilities/order/resolveCheckoutSettlement';
import type { OrderInterface } from '@/types/order/Order';
import type { OrderPositionInterface } from '@/types/order/OrderPosition';
import type { PromotionalInterface } from '@/types/promotional/PromotionalInterface';
import type { OrderPromotionalSnapshotInterface } from '@shared/order/order-promotional-snapshot.interface';

const BACKFILL_BATCH_SIZE = 25;

type OrderBackfillRowInterface = {
  id: number;
  promotional_id: number;
  delivery_price: number;
};

/**
 * Приводит результат queryRunner.query к массиву строк выборки PostgreSQL
 * @param queryResult - ответ драйвера TypeORM
 * @returns массив строк
 */
const normalizePostgresSelectRows = <Row>(
  queryResult: unknown,
): Row[] => {
  if (Array.isArray(queryResult)) {
    return queryResult as Row[];
  }

  if (queryResult && typeof queryResult === 'object' && 'rows' in queryResult) {
    const { rows } = queryResult as { rows: unknown; };

    if (Array.isArray(rows)) {
      return rows as Row[];
    }
  }

  return [];
};

/**
 * Помечает заказ, для которого backfill не удался
 * @param queryRunner - runner миграции или скрипта
 * @param orderId - id заказа
 */
const markBackfillSkipped = async (queryRunner: QueryRunner, orderId: number): Promise<void> => {
  const skippedSnapshot: Pick<OrderPromotionalSnapshotInterface, 'backfillSkipped'> = {
    backfillSkipped: true,
  };

  await queryRunner.query(
    `UPDATE "chokers"."order" SET "promotional_snapshot" = $2::jsonb WHERE "id" = $1`,
    [orderId, JSON.stringify(skippedSnapshot)],
  );
};

/**
 * Сохраняет снимок промокода в заказ
 * @param queryRunner - runner миграции или скрипта
 * @param orderId - id заказа
 * @param snapshot - снимок для записи
 */
const persistOrderPromotionalSnapshot = async (
  queryRunner: QueryRunner,
  orderId: number,
  snapshot: OrderPromotionalSnapshotInterface,
): Promise<void> => {
  await queryRunner.query(
    `UPDATE "chokers"."order" SET "promotional_snapshot" = $2::jsonb WHERE "id" = $1`,
    [orderId, JSON.stringify(snapshot)],
  );
};

/**
 * Заполняет отсутствующие снимки промокода у сохранённых заказов
 * @param queryRunner - runner с активным соединением
 * @returns количество обработанных заказов
 */
export const backfillOrderPromotionalSnapshots = async (
  queryRunner: QueryRunner,
): Promise<number> => {
  const orderPositionRepository = queryRunner.manager.getRepository(OrderPositionEntity);
  const promotionalRepository = queryRunner.manager.getRepository(PromotionalEntity);
  let processedOrdersCount = 0;
  let lastOrderId = 0;

  while (true) {
    const orderRows = normalizePostgresSelectRows<OrderBackfillRowInterface>(
      await queryRunner.query(`
      SELECT "id", "promotional_id", "delivery_price"
      FROM "chokers"."order"
      WHERE "promotional_id" IS NOT NULL
        AND "promotional_snapshot" IS NULL
        AND "deleted" IS NULL
        AND "id" > $1
      ORDER BY "id" ASC
      LIMIT $2
    `, [lastOrderId, BACKFILL_BATCH_SIZE]),
    );

    if (!orderRows.length) {
      break;
    }

    for (const orderRow of orderRows) {
      lastOrderId = orderRow.id;
      processedOrdersCount += 1;
      console.info(`[OrderPromotionalSnapshotBackfill] Заказ #${orderRow.id}`);

      const promotional = await promotionalRepository.findOne({
        where: { id: orderRow.promotional_id },
        relations: ['items'],
        withDeleted: true,
      });
      const positions = await orderPositionRepository.find({
        where: { order: { id: orderRow.id } },
        relations: ['item'],
      });

      if (!promotional || _.isEmpty(positions)) {
        await markBackfillSkipped(queryRunner, orderRow.id);
        continue;
      }

      try {
        const promotionalInterface = promotional as PromotionalInterface;
        const orderPositions = positions as OrderPositionInterface[];
        const orderForCalculation = {
          positions: orderPositions,
          deliveryPrice: orderRow.delivery_price,
          promotional: promotionalInterface,
        } as Omit<OrderInterface, 'error' | 'loadingStatus'>;
        const expectedTotals = {
          goodsKopecks: moneyToKopecks(getOrderPrice({ ...orderForCalculation, deliveryPrice: 0 })),
          deliveryKopecks: moneyToKopecks(orderRow.delivery_price),
          payableKopecks: moneyToKopecks(getOrderPrice(orderForCalculation)),
        };
        const snapshot = buildOrderPromotionalSnapshot(
          promotionalInterface,
          orderPositions,
          orderRow.delivery_price,
          expectedTotals,
        );

        await persistOrderPromotionalSnapshot(queryRunner, orderRow.id, snapshot);
      } catch (error) {
        console.warn(`[OrderPromotionalSnapshotBackfill] Пропуск заказа #${orderRow.id}`, error);
        await markBackfillSkipped(queryRunner, orderRow.id);
      }
    }
  }

  console.info(`[OrderPromotionalSnapshotBackfill] Готово, обработано заказов: ${processedOrdersCount}`);
  return processedOrdersCount;
};