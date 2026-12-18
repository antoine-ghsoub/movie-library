import { createContext, useContext } from 'react';

/**
 * App-wide poster mode. When the server runs with POSTERS=generated, every PosterImage shows
 * its generated poster and no image is requested from Wikimedia. AppProviders sets the value
 * (from GET /meta once the API is wired); a test can wrap a component in
 * `<PosterModeContext value={{ forceGenerated: true }}>`.
 */
export const PosterModeContext = createContext<{ forceGenerated: boolean }>({
  forceGenerated: false,
});

export function usePosterMode() {
  return useContext(PosterModeContext);
}
