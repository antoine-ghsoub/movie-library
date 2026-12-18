// STUB from the web foundation: the engagement feature replaces this component's body.
// The props below are a frozen contract: the catalog and detail pages already use them.
import { Bookmark, BookmarkCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface WatchlistButtonProps {
  movieId: number;
  /**
   * Whether the film is on the signed-in user's watchlist. Null when unknown or the viewer is
   * anonymous: the button then invites them to sign in instead of toggling.
   */
  inWatchlist: boolean | null;
  /** "sm" for cards, "default" for the detail page. */
  size?: 'sm' | 'default';
}

/**
 * Adds a film to, or removes it from, the user's watchlist (optimistic, with rollback).
 * A toggle button: `aria-pressed` reflects the state and the name stays "Watchlist".
 */
export function WatchlistButton({ inWatchlist, size = 'default' }: WatchlistButtonProps) {
  const Icon = inWatchlist ? BookmarkCheck : Bookmark;
  return (
    <Button variant="outline" size={size} aria-pressed={inWatchlist ?? false} disabled>
      <Icon aria-hidden />
      Watchlist
    </Button>
  );
}
