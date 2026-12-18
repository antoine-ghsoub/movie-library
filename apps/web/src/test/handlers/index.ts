import { adminHandlers } from './admin';
import { aiSearchHandlers } from './ai-search';
import { authHandlers } from './auth';
import { catalogHandlers } from './catalog';
import { engagementHandlers } from './engagement';
import { metaHandlers } from './meta';
import { moderationHandlers } from './moderation';
import { movieDetailHandlers } from './movie-detail';
import { movieEditorHandlers } from './movie-editor';

/**
 * Every feature's default handlers, installed on the MSW server for all tests. Each feature
 * adds to its own file only, so features never edit the same file. Any request without a
 * handler fails the test (`onUnhandledFrame: 'error'` in setup.ts).
 */
export const handlers = [
  ...metaHandlers,
  ...authHandlers,
  ...catalogHandlers,
  ...movieDetailHandlers,
  ...engagementHandlers,
  ...moderationHandlers,
  ...movieEditorHandlers,
  ...aiSearchHandlers,
  ...adminHandlers,
];
