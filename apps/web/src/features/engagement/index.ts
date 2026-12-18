// Public surface of the engagement feature for other features. Import from '@/features/engagement'.
export { WatchlistButton, type WatchlistButtonProps } from './components/WatchlistButton';
export { YourRating } from './components/YourRating';
export { MovieReviews } from './components/reviews/MovieReviews';
export { AuthorScore, HiddenBadge, ReviewDates, ReviewText } from './components/reviews/ReviewText';
export { useRatingPreview, withMyRating, type RatingState } from './rating';
export { countReviewCharacters, MAX_REVIEW_LENGTH } from './review-text';
export {
  mapPagedItems,
  pagedItems,
  pagedTotal,
  removePagedItem,
  type PagedData,
} from './paged-cache';
export { useFocusAfterRemoval } from './use-focus-after-removal';
