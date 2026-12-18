import { setupServer } from 'msw/node';
import { handlers } from './handlers';

/**
 * The mock API for tests. Started, reset after each test and closed in setup.ts. Use
 * `server.use(...)` inside a test to change one answer for that test only.
 */
export const server = setupServer(...handlers);
