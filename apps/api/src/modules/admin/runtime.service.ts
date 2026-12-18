import { statSync } from 'node:fs';
import { monitorEventLoopDelay, type IntervalHistogram } from 'node:perf_hooks';
import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { DatabaseService } from '../../db/database.service.js';
import { readCgroupMemory } from './cgroup-memory.js';
import type { AdminRuntimeDto, AiCountersDto } from './dto/admin.dto.js';

/** Size of a file in bytes; 0 when it does not exist (no WAL file between checkpoints). */
function fileSize(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

/** The histogram records nanoseconds. */
function toMilliseconds(nanoseconds: number): number {
  return Math.round(nanoseconds / 10_000) / 100;
}

/** Process, container and database figures for GET /admin/runtime. */
@Injectable()
export class RuntimeService implements OnApplicationBootstrap, OnModuleDestroy {
  // Samples the event loop's delay from start-up on; reports percentiles over the whole uptime.
  private readonly eventLoopDelay: IntervalHistogram = monitorEventLoopDelay();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly database: DatabaseService,
  ) {}

  onApplicationBootstrap(): void {
    this.eventLoopDelay.enable();
  }

  onModuleDestroy(): void {
    this.eventLoopDelay.disable();
  }

  snapshot(): AdminRuntimeDto {
    const memory = process.memoryUsage();
    const databaseFile = this.database.filePath;
    return {
      version: this.config.version,
      gitSha: this.config.gitSha,
      uptimeSeconds: Math.round(process.uptime()),
      nodeVersion: process.version,
      eventLoopDelay: {
        p50Ms: toMilliseconds(this.eventLoopDelay.percentile(50)),
        p99Ms: toMilliseconds(this.eventLoopDelay.percentile(99)),
      },
      memory: {
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        heapTotalBytes: memory.heapTotal,
        externalBytes: memory.external,
      },
      cgroup: readCgroupMemory(),
      database: {
        fileBytes: fileSize(databaseFile),
        walBytes: fileSize(`${databaseFile}-wal`),
      },
      ai: this.readAiCounters(),
    };
  }

  private readAiCounters(): AiCountersDto {
    // Wired to the search module's AiMetrics by the integrator.
    return {
      mode: this.config.ai ? 'live' : 'fake',
      calls: 0,
      failures: 0,
      cacheHits: 0,
      queued: 0,
    };
  }
}
