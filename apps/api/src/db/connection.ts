import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { fromPackageRoot } from '../config/package-root.js';
import * as schema from './schema.js';

export type AppSchema = typeof schema;

/** The Drizzle database. Queries are synchronous (better-sqlite3). */
export type AppDatabase = BetterSQLite3Database<AppSchema>;

/** The `tx` argument of a transaction callback. */
export type AppTransaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

/** Anything that can run a query: the database itself or an open transaction. */
export type DbExecutor = AppDatabase | AppTransaction;

/** Where the checked-in SQL migrations live, in the source tree and in the container alike. */
export const MIGRATIONS_DIR = fromPackageRoot('migrations');

/**
 * Connection settings. WAL lets readers run while one writer commits; NORMAL sync is safe with
 * WAL (a power cut may lose the last commits, never corrupt the file); the WAL file is truncated
 * back to 16 MB after checkpoints so it cannot fill the small disk.
 */
const PRAGMAS = [
  'journal_mode = WAL',
  'synchronous = NORMAL',
  'foreign_keys = ON',
  'busy_timeout = 5000',
  'cache_size = -8000', // 8 MB page cache (negative means KiB)
  'temp_store = MEMORY',
  'journal_size_limit = 16777216',
];

export interface OpenDatabase {
  sqlite: Database.Database;
  db: AppDatabase;
}

/** Opens (creating if needed) the database file, applies the pragmas and runs pending migrations. */
export function openDatabase(filePath: string): OpenDatabase {
  mkdirSync(dirname(filePath), { recursive: true });
  const sqlite = new Database(filePath);
  try {
    for (const pragma of PRAGMAS) {
      sqlite.pragma(pragma);
    }
    const db = drizzle(sqlite, { schema });
    migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    return { sqlite, db };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}

/** Lets SQLite refresh its query planner statistics, folds the WAL back into the file and closes. */
export function closeDatabase(sqlite: Database.Database): void {
  sqlite.pragma('optimize');
  sqlite.pragma('wal_checkpoint(TRUNCATE)');
  sqlite.close();
}
