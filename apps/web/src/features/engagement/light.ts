// The part of the engagement feature's public surface that carries no form code (no
// react-hook-form or zod). Routes that only show reviews, such as /moderation, import from
// '@/features/engagement/light': importing '@/features/engagement' puts the review form in their
// module graph, and the bundler then loads the shared form chunk with the route.
export { AuthorScore, HiddenBadge, ReviewDates, ReviewText } from './components/reviews/ReviewText';
export {
  mapPagedItems,
  pagedItems,
  pagedTotal,
  removePagedItem,
  type PagedData,
} from './paged-cache';
export { useFocusAfterRemoval } from './use-focus-after-removal';
