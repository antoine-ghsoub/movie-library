import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { AI_CLIENT, type AiClient } from './ai/ai-client.js';
import { AiMetrics } from './ai/ai-metrics.js';
import { aiMode } from './ai/ai-mode.js';
import { FakeAiClient } from './ai/fake-ai-client.js';
import { HttpAiClient } from './ai/http-ai-client.js';
import { CatalogFacts } from './catalog-facts.js';
import { Clock } from './limits/clock.js';
import { SearchController } from './search.controller.js';
import { SearchRepository } from './search.repository.js';
import { SearchService } from './search.service.js';

/** FakeAiClient's delay outside tests, so the UI's loading state can be seen. */
const FAKE_DELAY_MS = 400;

/** The AI client for the mode aiMode() decides; null when AI search is disabled. */
function createAiClient(config: AppConfig, catalog: CatalogFacts, clock: Clock): AiClient | null {
  if (config.ai) {
    return new HttpAiClient({ url: config.ai.url, apiKey: config.ai.apiKey });
  }
  if (aiMode(config) === 'disabled') {
    return null;
  }
  return new FakeAiClient(() => catalog.get(clock.now()), {
    delayMs: config.nodeEnv === 'test' ? 0 : FAKE_DELAY_MS,
  });
}

@Module({
  controllers: [SearchController],
  providers: [
    SearchService,
    SearchRepository,
    CatalogFacts,
    AiMetrics,
    Clock,
    {
      provide: AI_CLIENT,
      inject: [APP_CONFIG, CatalogFacts, Clock],
      useFactory: createAiClient,
    },
  ],
  // SearchService for the admin module, which clears its caches after a demo reset.
  exports: [AiMetrics, SearchService],
})
export class SearchModule {}
