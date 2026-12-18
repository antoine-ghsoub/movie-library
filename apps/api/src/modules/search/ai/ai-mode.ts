import type { AppConfig } from '../../../config/app-config.js';

/**
 * How AI search runs on this server, decided once from the configuration:
 * - `live`: AI_API_URL and AI_API_KEY are set; the real endpoint is called;
 * - `fake`: not set, outside production; FakeAiClient answers with the rule-based interpreter,
 *   so the UI flow can be built and tested without the endpoint;
 * - `disabled`: not set in production; every answer is the rule-based fallback (`ai_disabled`).
 */
export type AiMode = 'live' | 'fake' | 'disabled';

export function aiMode(config: Pick<AppConfig, 'ai' | 'nodeEnv'>): AiMode {
  if (config.ai) {
    return 'live';
  }
  return config.nodeEnv === 'production' ? 'disabled' : 'fake';
}
