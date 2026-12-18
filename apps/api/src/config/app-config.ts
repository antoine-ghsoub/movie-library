import { z } from 'zod';

/** Environment variables the API reads, with their defaults. */
const envSchema = z.object({
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4100),
  APP_VERSION: z.string().min(1).default('0.0.0-dev'),
  GIT_SHA: z.string().min(1).default('unknown'),
});

export interface AppConfig {
  host: string;
  port: number;
  version: string;
  gitSha: string;
}

/** Injection token for the validated configuration: `@Inject(APP_CONFIG) config: AppConfig`. */
export const APP_CONFIG = Symbol('APP_CONFIG');

/**
 * Validates the environment once at startup and fails fast.
 * The error lists variable names only, never values, because values may be secrets.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
    throw new Error(`Invalid environment variables: ${names.join(', ')}`);
  }

  return {
    host: result.data.HOST,
    port: result.data.PORT,
    version: result.data.APP_VERSION,
    gitSha: result.data.GIT_SHA,
  };
}
