import { Injectable, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';

/**
 * Dev (`synchronize`, niente migration): crea le estensioni Postgres che in
 * produzione crea una migration, così il DB dev resta allineato senza passi
 * a mano. Oggi solo `unaccent` (migration EnableUnaccent). Con le migration
 * attive non fa nulla.
 */
@Injectable()
export class DevDatabaseExtensions implements OnModuleInit {
  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    if (!this.dataSource.options.synchronize) return;
    await this.dataSource.query('CREATE EXTENSION IF NOT EXISTS unaccent');
  }
}
