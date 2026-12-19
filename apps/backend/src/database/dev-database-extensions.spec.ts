import { describe, it, expect, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import { DevDatabaseExtensions } from './dev-database-extensions.js';

const dataSource = (synchronize: boolean) =>
  ({ options: { synchronize }, query: vi.fn().mockResolvedValue([]) }) as unknown as DataSource & { query: ReturnType<typeof vi.fn> };

describe('DevDatabaseExtensions', () => {
  it('con synchronize crea unaccent (idempotente)', async () => {
    const ds = dataSource(true);
    await new DevDatabaseExtensions(ds).onModuleInit();
    expect(ds.query).toHaveBeenCalledWith('CREATE EXTENSION IF NOT EXISTS unaccent');
  });

  it('con le migration non tocca il DB', async () => {
    const ds = dataSource(false);
    await new DevDatabaseExtensions(ds).onModuleInit();
    expect(ds.query).not.toHaveBeenCalled();
  });
});
