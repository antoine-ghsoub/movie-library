import { useMediaQuery } from '@/lib/use-media-query';

/**
 * The one switch for route view transitions (the View Transitions API through React Router).
 * Set to false to turn every opted-in transition off at once.
 *
 * Opt a link in with the hook below, which also respects reduced motion:
 *
 *   const viewTransition = useViewTransition();
 *   <Link to={`/movies/${id}`} viewTransition={viewTransition}>...</Link>
 *
 * Browsers without the API simply navigate without a transition. For a shared element, give
 * both ends the same `view-transition-name` (unique on the page), e.g. through inline style.
 */
export const VIEW_TRANSITIONS_ENABLED = true;

/** True when the user asked the system to minimise motion. Updates live. */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)');
}

/** Value for a link's `viewTransition` prop. Call it once per list and pass it down. */
export function useViewTransition(): boolean {
  const reducedMotion = usePrefersReducedMotion();
  return VIEW_TRANSITIONS_ENABLED && !reducedMotion;
}
