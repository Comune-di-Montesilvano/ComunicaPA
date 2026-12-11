import { MigrationInterface, QueryRunner } from "typeorm";

export class AddSendLastCheckedAt1791600000000 implements MigrationInterface {
    name = 'AddSendLastCheckedAt1791600000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "notification_attempts" ADD "send_last_checked_at" TIMESTAMP WITH TIME ZONE`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "notification_attempts" DROP COLUMN "send_last_checked_at"`);
    }
}
