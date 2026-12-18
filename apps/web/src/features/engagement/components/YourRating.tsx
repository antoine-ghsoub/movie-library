import { useId, useRef } from 'react';
import { Link, useLocation } from 'react-router';
import type { MovieDetail } from '@/api/types';
import { Button } from '@/components/ui/button';
import { useSession } from '@/features/auth/session';
import { loginPath } from '@/lib/redirect';
import { cn } from '@/lib/utils';
import { RATING_SCORES, useRateMovie, useRatingPreview } from '../rating';

type RatedMovie = Pick<MovieDetail, 'id' | 'title' | 'ratingAvg' | 'ratingCount' | 'myRating'>;

const headingClasses = 'font-display text-xl font-semibold tracking-tight';

/**
 * The caller's own 1-10 score of a movie. Members and above get a radio group: arrow keys move
 * through the scores and each choice is saved at once; anonymous visitors get a sign-in link
 * that brings them back to this page.
 */
export function YourRating({ movie }: { movie: RatedMovie }) {
  const { user } = useSession();
  return user ? <RatingControl movie={movie} /> : <SignInToRate />;
}

function SignInToRate() {
  const location = useLocation();
  const headingId = useId();
  return (
    <section className="grid gap-2" aria-labelledby={headingId}>
      <h2 id={headingId} className={headingClasses}>
        Your rating
      </h2>
      <p>
        <Link
          to={loginPath(location)}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          Sign in to rate
        </Link>
      </p>
    </section>
  );
}

function RatingControl({ movie }: { movie: RatedMovie }) {
  const rateMovie = useRateMovie(movie.id);
  const { myRating } = useRatingPreview(movie);
  const groupName = useId();
  const statusRef = useRef<HTMLParagraphElement>(null);

  return (
    <fieldset className="grid gap-3">
      {/* A legend may hold a heading: the group is named "Your rating" and the page outline
          still lists it. */}
      <legend className="mb-1">
        <h2 className={headingClasses}>Your rating</h2>
      </legend>
      <div className="grid w-fit grid-cols-5 gap-1.5 sm:grid-cols-10">
        {RATING_SCORES.map((score) => (
          <label
            key={score}
            className={cn(
              'tnum relative grid size-10 cursor-pointer place-items-center rounded-md border border-input text-sm font-semibold motion-colors select-none',
              'hover:bg-accent hover:text-accent-foreground',
              'has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground',
              // The radio itself is visually hidden; its focus ring is drawn on the label.
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
            )}
          >
            <input
              type="radio"
              name={groupName}
              value={score}
              checked={myRating === score}
              onChange={() => rateMovie.mutate(score)}
              aria-label={`${score} out of 10`}
              className="sr-only"
            />
            {score}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p
          ref={statusRef}
          // Receives focus after "Remove my rating", whose button then disappears.
          tabIndex={-1}
          className="text-sm text-muted-foreground focus:outline-none"
        >
          {myRating === null ? (
            'You have not rated this film.'
          ) : (
            <>
              You rated it <strong className="tnum text-foreground">{myRating}</strong> out of 10.
            </>
          )}
        </p>
        {myRating !== null && (
          <Button
            variant="link"
            size="sm"
            className="h-auto px-0"
            onClick={() => {
              rateMovie.mutate(null);
              statusRef.current?.focus();
            }}
          >
            Remove my rating
          </Button>
        )}
      </div>
    </fieldset>
  );
}
