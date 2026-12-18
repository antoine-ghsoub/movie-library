// Captures what the Nest Logger prints (every `new Logger(...)` writes through the static
// logger), so tests can check what was logged, and what never was.
import { Logger, type LoggerService } from '@nestjs/common';

export interface CapturedLogs {
  /** One entry per call: `<level> <message> <params...>`. */
  lines: string[];
  /** Everything logged, as one string, for "never contains" checks. */
  text(): string;
  /** Stops capturing; logging stays off afterwards, as in createTestApp. */
  stop(): void;
}

export function captureLogs(): CapturedLogs {
  const lines: string[] = [];
  const record =
    (level: string) =>
    (...parts: unknown[]) => {
      const text = parts.map((part) => (typeof part === 'string' ? part : JSON.stringify(part)));
      lines.push([level, ...text].join(' '));
    };
  const logger: LoggerService = {
    log: record('log'),
    error: record('error'),
    warn: record('warn'),
    debug: record('debug'),
    verbose: record('verbose'),
    fatal: record('fatal'),
  };
  Logger.overrideLogger(logger);

  return {
    lines,
    text: () => lines.join('\n'),
    stop: () => Logger.overrideLogger(false),
  };
}
