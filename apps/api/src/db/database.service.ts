import { join } from 'node:path';
import { Inject, Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import type Database from 'better-sqlite3';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import {
  closeDatabase,
  openDatabase,
  type AppDatabase,
  type AppTransaction,
  type OpenDatabase,
} from './connection.js';

export const DATABASE_FILE = 'app.db';

/**
 * Owns the single SQLite connection of the process.
 *
 * The file is opened, configured and migrated on first use or in `onModuleInit`, whichever comes
 * first, never in the constructor: the OpenAPI generator builds the app without initialising it
 * and must not create a database. It is closed after the HTTP server has stopped
 * (`onApplicationShutdown`).
 *
 * Only repositories should use `db` and `sqlite`; everything else goes through them.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  private connection: OpenDatabase | null = null;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  /** Absolute path of the database file. */
  get filePath(): string {
    return join(this.config.dataDir, DATABASE_FILE);
  }

  /** The Drizzle database. */
  get db(): AppDatabase {
    return this.open().db;
  }

  /** The raw better-sqlite3 connection, for SQL Drizzle cannot express (FTS5 MATCH, pragmas). */
  get sqlite(): Database.Database {
    return this.open().sqlite;
  }

  /**
   * Runs `work` in a transaction: commits when it returns, rolls back when it throws.
   * better-sqlite3 is synchronous, so `work` must not be async (it would commit before awaiting).
   */
  transaction<T>(work: (tx: AppTransaction) => T): T {
    return this.db.transaction(work);
  }

  onModuleInit(): void {
    this.open();
  }

  onApplicationShutdown(): void {
    if (this.connection) {
      closeDatabase(this.connection.sqlite);
      this.connection = null;
    }
  }

  private open(): OpenDatabase {
    this.connection ??= openDatabase(this.filePath);
    return this.connection;
  }
}
