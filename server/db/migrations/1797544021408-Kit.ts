import { MigrationInterface, QueryRunner } from 'typeorm';

export class Kit1797544021408 implements MigrationInterface {
  public name = 'Kit1797544021408';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE TYPE "chokers"."kit_target_role_enum" AS ENUM (\'DISCOUNT\', \'INCLUDE\')');
    await queryRunner.query('CREATE TYPE "chokers"."order_discount_source_enum" AS ENUM (\'KIT\', \'PROMOTIONAL\')');
    await queryRunner.query(`
      CREATE TABLE "chokers"."kit"(
        "id" SERIAL PRIMARY KEY,
        "created" TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
        "updated" TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
        "deleted" TIMESTAMP WITHOUT TIME ZONE,
        "name" CHARACTER VARYING NOT NULL,
        "discount_percent" INTEGER NOT NULL,
        "one_set_covers_group" BOOLEAN NOT NULL DEFAULT FALSE,
        "one_discounted_unit_per_set" BOOLEAN NOT NULL DEFAULT FALSE,
        "active" BOOLEAN NOT NULL DEFAULT TRUE
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "chokers"."kit_target"(
        "id" SERIAL PRIMARY KEY,
        "kit_id" INTEGER NOT NULL,
        "role" "chokers"."kit_target_role_enum" NOT NULL,
        "item_id" INTEGER,
        "group_id" INTEGER,
      CONSTRAINT "kit_target_kit_id__fk"
        FOREIGN KEY ("kit_id")
        REFERENCES "chokers"."kit"("id")
          ON UPDATE CASCADE
          ON DELETE CASCADE,
      CONSTRAINT "kit_target_item_id__fk"
        FOREIGN KEY ("item_id")
        REFERENCES "chokers"."item"("id")
          ON UPDATE CASCADE
          ON DELETE CASCADE,
      CONSTRAINT "kit_target_group_id__fk"
        FOREIGN KEY ("group_id")
        REFERENCES "chokers"."item_group"("id")
          ON UPDATE CASCADE
          ON DELETE CASCADE,
      CONSTRAINT "kit_target_one_reference_check"
        CHECK (
          ("item_id" IS NOT NULL AND "group_id" IS NULL)
          OR ("item_id" IS NULL AND "group_id" IS NOT NULL)
        )
      )
    `);
    await queryRunner.query('CREATE INDEX "kit_target__kit_idx" ON "chokers"."kit_target" ("kit_id")');
    await queryRunner.query('CREATE INDEX "kit_target__item_idx" ON "chokers"."kit_target" ("item_id")');
    await queryRunner.query('CREATE INDEX "kit_target__group_idx" ON "chokers"."kit_target" ("group_id")');
    await queryRunner.query('CREATE UNIQUE INDEX "kit_target__item_unique" ON "chokers"."kit_target" ("kit_id", "role", "item_id") WHERE "item_id" IS NOT NULL');
    await queryRunner.query('CREATE UNIQUE INDEX "kit_target__group_unique" ON "chokers"."kit_target" ("kit_id", "role", "group_id") WHERE "group_id" IS NOT NULL');
    await queryRunner.query(`
      CREATE VIEW "chokers"."kit_active_rule" AS
      SELECT
        "kit"."id" AS "kit_id",
        "kit"."name" AS "kit_name",
        "kit"."discount_percent" AS "discount_percent",
        "kit"."one_set_covers_group" AS "one_set_covers_group",
        "kit"."one_discounted_unit_per_set" AS "one_discounted_unit_per_set",
        "kit_target"."id" AS "kit_target_id",
        "kit_target"."role" AS "role",
        "kit_target"."item_id" AS "target_item_id",
        "kit_target"."group_id" AS "target_group_id",
        "item"."id" AS "item_id",
        "item"."group_id" AS "item_group_id"
      FROM "chokers"."kit" AS "kit"
      INNER JOIN "chokers"."kit_target" AS "kit_target"
        ON "kit_target"."kit_id" = "kit"."id"
      INNER JOIN "chokers"."item" AS "item"
        ON "item"."deleted" IS NULL
        AND (
          "item"."id" = "kit_target"."item_id"
          OR "item"."group_id" = "kit_target"."group_id"
        )
      WHERE "kit"."deleted" IS NULL
        AND "kit"."active" = TRUE
    `);
    await queryRunner.query('ALTER TABLE "chokers"."order" ADD COLUMN "discount_source" "chokers"."order_discount_source_enum"');
    await queryRunner.query('ALTER TABLE "chokers"."order_position" ADD COLUMN "kit_name" CHARACTER VARYING');
    await queryRunner.query('ALTER TABLE "chokers"."order_position" ADD COLUMN "kit_discount_percent" INTEGER');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "chokers"."order_position" DROP COLUMN "kit_discount_percent"');
    await queryRunner.query('ALTER TABLE "chokers"."order_position" DROP COLUMN "kit_name"');
    await queryRunner.query('ALTER TABLE "chokers"."order" DROP COLUMN "discount_source"');
    await queryRunner.query('DROP VIEW "chokers"."kit_active_rule"');
    await queryRunner.query('DROP TABLE "chokers"."kit_target"');
    await queryRunner.query('DROP TABLE "chokers"."kit"');
    await queryRunner.query('DROP TYPE "chokers"."order_discount_source_enum"');
    await queryRunner.query('DROP TYPE "chokers"."kit_target_role_enum"');
  }
}
