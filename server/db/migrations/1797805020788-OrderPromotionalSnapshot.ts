import { MigrationInterface, QueryRunner } from 'typeorm';

import { backfillOrderPromotionalSnapshots } from '@server/db/migrations/helpers/backfillOrderPromotionalSnapshot.helper';

export class OrderPromotionalSnapshot1797805020788 implements MigrationInterface {
  public name = 'OrderPromotionalSnapshot1797805020788';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "chokers"."order"
      ADD COLUMN "promotional_snapshot" JSONB
    `);

    await backfillOrderPromotionalSnapshots(queryRunner);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "chokers"."order"
      DROP COLUMN "promotional_snapshot"
    `);
  }
}