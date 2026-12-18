import { describe, expect, it } from 'vitest';
import { aiModeOf } from './health.service.js';

describe('aiModeOf', () => {
  const ai = { url: 'http://ai.test:8080', apiKey: 'test-key' };

  it('is live whenever the AI endpoint is configured', () => {
    expect(aiModeOf({ ai, nodeEnv: 'production' })).toBe('live');
    expect(aiModeOf({ ai, nodeEnv: 'development' })).toBe('live');
    expect(aiModeOf({ ai, nodeEnv: 'test' })).toBe('live');
  });

  it('falls back to the fake adapter outside production', () => {
    expect(aiModeOf({ ai: null, nodeEnv: 'development' })).toBe('fake');
    expect(aiModeOf({ ai: null, nodeEnv: 'test' })).toBe('fake');
  });

  it('is disabled in production without an endpoint', () => {
    expect(aiModeOf({ ai: null, nodeEnv: 'production' })).toBe('disabled');
  });
});
