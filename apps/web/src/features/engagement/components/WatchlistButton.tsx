import { Bookmark, BookmarkCheck } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { useSession } from '@/features/auth/session';
import { loginPath } from '@/lib/redirect';
import { cn } from '@/lib/utils';
import { useWatchlistState, useWatchlistToggle } from '../watchlist';

export interface WatchlistButtonProps {
  movieId: number;
  /**
   * Whether the film is on the signed-in user's watchlist. Null when unknown or the viewer is
   * anonymous: the button then invites them to sign in instead of toggling.
   */
  inWatchlist: boolean | null;
  /** "sm" for cards, "default" for the detail page. */
  size?: 'sm' | 'default';
  /** Called when the user toggles, before the server answers, with the state they chose. */
  onToggle?: (inWatchlist: boolean) => void;
}

/**
 * Adds a film to, or removes it from, the user's watchlist. The new state shows at once and the
 * saved state comes back, with a toast, if the server refuses. A toggle button: `aria-pressed`
 * reflects the state and the name stays "Watchlist". Anonymous visitors get a link to sign in
 * that brings them back here.
 */
export function WatchlistButton(props: WatchlistButtonProps) {
  const { user } = useSession();
  return user ? <WatchlistToggle {...props} /> : <SignInToSave size={props.size} />;
}

function WatchlistToggle({
  movieId,
  inWatchlist,
  size = 'default',
  onToggle,
}: WatchlistButtonProps) {
  const toggle = useWatchlistToggle(movieId);
  // Signed-in callers always get a boolean from the API; null only means "not known yet".
  const pressed = useWatchlistState(movieId, inWatchlist ?? false);
  const Icon = pressed ? BookmarkCheck : Bookmark;

  return (
    <Button
      variant={pressed ? 'secondary' : 'outline'}
      size={size}
      aria-pressed={pressed}
      onClick={() => {
        onToggle?.(!pressed);
        toggle.mutate(!pressed);
      }}
    >
      {/* Keyed on the state, so the icon pops each time the user changes it (motion-pop does
          nothing under reduced motion); not on first render. */}
      <Icon
        key={String(pressed)}
        aria-hidden
        className={cn(pressed && 'text-primary', toggle.status !== 'idle' && 'motion-pop')}
      />
      Watchlist
    </Button>
  );
}

function SignInToSave({ size = 'default' }: Pick<WatchlistButtonProps, 'size'>) {
  const location = useLocation();
  return (
    <Button asChild variant="outline" size={size}>
      <Link to={loginPath(location)}>
        <Bookmark aria-hidden />
        Watchlist
        <span className="sr-only">: sign in to save films</span>
      </Link>
    </Button>
  );
}
