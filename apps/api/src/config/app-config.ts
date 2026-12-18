import { z } from 'zod';
import { fromPackageRoot } from './package-root.js';

/**
 * Strict boolean: only "true", "false", "1" or "0" (any case) are accepted; anything else is an
 * error. `z.coerce.boolean()` is not used on purpose: it turns the string "false" into `true`.
 */
const booleanFlag = (defaultValue: boolean) =>
  z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(['true', 'false', '1', '0']))
    .transform((value) => value === 'true' || value === '1')
    .default(defaultValue);

/** Environment variables the API reads, with their defaults. Every variable is optional. */
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    HOST: z.string().min(1).default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4100),
    // Relative paths are resolved against the API package root, not the working directory.
    DATA_DIR: z.string().min(1).default('./data'),
    WEB_DIST: z.string().min(1).optional(),
    COOKIE_SECURE: booleanFlag(false),
    TRUST_PROXY: booleanFlag(false),
    // Plain http:// with an IP address and a port is the expected production value.
    AI_API_URL: z.url({ protocol: /^https?$/ }).optional(),
    AI_API_KEY: z.string().min(1).optional(),
    ADMIN_PASSWORD: z.string().min(12).max(128).optional(),
    // Local review only: lets GET /meta show the admin password next to the other demo accounts.
    ADMIN_PASSWORD_PUBLIC: booleanFlag(false),
    REGISTRATION_ENABLED: booleanFlag(true),
    POSTERS: z.enum(['remote', 'generated']).default('remote'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    RATE_LIMIT_DISABLED: booleanFlag(false),
    // Tests switch this off and create their own rows through factories.
    SEED_ON_START: booleanFlag(true),
    APP_VERSION: z.string().min(1).default('0.0.0-dev'),
    GIT_SHA: z.string().min(1).default('unknown'),
    BUILD_TIME: z.string().min(1).optional(),
  })
  .superRefine((env, ctx) => {
    // The AI client needs both values; one without the other is a configuration mistake.
    if (env.AI_API_URL && !env.AI_API_KEY) {
      ctx.addIssue({ code: 'custom', path: ['AI_API_KEY'], message: 'Required with AI_API_URL' });
    }
    if (env.AI_API_KEY && !env.AI_API_URL) {
      ctx.addIssue({ code: 'custom', path: ['AI_API_URL'], message: 'Required with AI_API_KEY' });
    }
  });

export type NodeEnv = 'development' | 'production' | 'test';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
export type PosterMode = 'remote' | 'generated';

export interface AppConfig {
  nodeEnv: NodeEnv;
  host: string;
  port: number;
  /** Absolute directory holding app.db. */
  dataDir: string;
  /** Absolute directory of the built SPA, or null when the API runs without it. */
  webDist: string | null;
  /** Adds `Secure` to the session cookie and renames it `__Host-sid`. */
  cookieSecure: boolean;
  /** True when one reverse proxy sits in front of the app (trust its X-Forwarded-* headers). */
  trustProxy: boolean;
  /** Null means the fake AI adapter is used. */
  ai: { url: string; apiKey: string } | null;
  adminPassword: string | null;
  /** True only where the admin password is deliberately public (local compose file). */
  adminPasswordPublic: boolean;
  registrationEnabled: boolean;
  posters: PosterMode;
  logLevel: LogLevel;
  /** Switches the HTTP rate limiter off. For load tests only. */
  rateLimitDisabled: boolean;
  /** Seed the movie snapshot and demo accounts when the app starts. */
  seedOnStart: boolean;
  version: string;
  gitSha: string;
  buildTime: string | null;
}

/** Injection token for the validated configuration: `@Inject(APP_CONFIG) config: AppConfig`. */
export const APP_CONFIG = Symbol('APP_CONFIG');

/**
 * Validates the environment once at startup and fails fast.
 * The error lists variable names only, never values, because values may be secrets.
 *
 * Empty strings count as "not set", so `VAR=` in a compose file falls back to the default.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const definedEnv = Object.fromEntries(
    Object.entries(env).filter(([, value]) => value !== undefined && value !== ''),
  );
  const result = envSchema.safeParse(definedEnv);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
    throw new Error(`Invalid environment variables: ${names.join(', ')}`);
  }
  const values = result.data;

  return {
    nodeEnv: values.NODE_ENV,
    host: values.HOST,
    port: values.PORT,
    dataDir: fromPackageRoot(values.DATA_DIR),
    webDist: values.WEB_DIST ? fromPackageRoot(values.WEB_DIST) : null,
    cookieSecure: values.COOKIE_SECURE,
    trustProxy: values.TRUST_PROXY,
    ai:
      values.AI_API_URL && values.AI_API_KEY
        ? { url: values.AI_API_URL, apiKey: values.AI_API_KEY }
        : null,
    adminPassword: values.ADMIN_PASSWORD ?? null,
    adminPasswordPublic: values.ADMIN_PASSWORD_PUBLIC,
    registrationEnabled: values.REGISTRATION_ENABLED,
    posters: values.POSTERS,
    logLevel: values.LOG_LEVEL,
    rateLimitDisabled: values.RATE_LIMIT_DISABLED,
    seedOnStart: values.SEED_ON_START,
    version: values.APP_VERSION,
    gitSha: values.GIT_SHA,
    // Local image builds pass the placeholder "unknown"; report that as no build time.
    buildTime: values.BUILD_TIME && values.BUILD_TIME !== 'unknown' ? values.BUILD_TIME : null,
  };
}
