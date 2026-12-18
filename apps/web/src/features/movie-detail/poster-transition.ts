/**
 * `view-transition-name` of a film's poster. When the catalog card's poster and the detail
 * page's poster carry the same name, and the card's link opts into a view transition
 * (`useViewTransition()` from lib/motion), the browser morphs one into the other. Names must be
 * unique on a page, hence the id.
 */
export function posterTransitionName(movieId: number): string {
  return `poster-${movieId}`;
}
