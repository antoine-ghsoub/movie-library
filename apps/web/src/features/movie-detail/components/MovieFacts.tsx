import { Archive } from 'lucide-react';
import { Link } from 'react-router';
import type { MovieDetail, PersonRef } from '@/api/types';
import { GenreBadge } from '@/components/chips/GenreBadge';
import { RatingStars } from '@/components/media/RatingStars';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { usePosterMode } from '@/components/media/poster-mode';
import { catalogFilterPath, formatRuntime } from '../movie';

const numberFormat = new Intl.NumberFormat('en');
const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'long' });

const linkClasses =
  'rounded-sm underline decoration-primary/50 underline-offset-4 hover:decoration-primary';

/** Year, runtime, language and country, each labelled. Missing values are left out. */
export function MovieFactList({ movie }: { movie: MovieDetail }) {
  const facts: [label: string, value: string][] = [['Year', String(movie.year)]];
  if (movie.runtimeMinutes !== null) facts.push(['Runtime', formatRuntime(movie.runtimeMinutes)]);
  if (movie.language) facts.push(['Language', movie.language]);
  if (movie.country) facts.push(['Country', movie.country]);

  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-3">
      {facts.map(([label, value]) => (
        <div key={label} className="grid gap-0.5">
          <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {label}
          </dt>
          <dd className="tnum">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Genre stubs, each a link to the catalog filtered by that genre. */
export function GenreLinks({ genres }: { genres: MovieDetail['genres'] }) {
  if (genres.length === 0) return null;
  return (
    <ul aria-label="Genres" className="flex flex-wrap gap-2">
      {genres.map((genre) => (
        <li key={genre.slug}>
          <GenreBadge name={genre.name} to={catalogFilterPath('genre', genre.slug)} />
        </li>
      ))}
    </ul>
  );
}

/** The average, one decimal, with the number of ratings; "No ratings yet" before the first. */
export function AggregateRating({
  ratingAvg,
  ratingCount,
}: {
  ratingAvg: number;
  ratingCount: number;
}) {
  if (ratingCount === 0) return <p className="text-muted-foreground">No ratings yet</p>;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <RatingStars value={ratingAvg} count={ratingCount} size="md" showValue={false} />
      {/* The stars' accessible name already says all of this. */}
      <span aria-hidden className="tnum text-sm text-muted-foreground">
        <span className="text-lg font-semibold text-foreground">{ratingAvg.toFixed(1)}</span> / 10
        {' · '}
        {numberFormat.format(ratingCount)} {ratingCount === 1 ? 'rating' : 'ratings'}
      </span>
    </p>
  );
}

function PeopleLinks({ people }: { people: PersonRef[] }) {
  return (
    <ul className="flex flex-wrap gap-x-1.5 gap-y-1">
      {people.map((person) => (
        <li key={person.id} className="after:content-[','] last:after:content-none">
          <Link to={catalogFilterPath('person', person.id)} className={linkClasses}>
            {person.name}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Directors and cast, each a link to the catalog filtered by that person. */
export function MovieCredits({ movie }: { movie: MovieDetail }) {
  const groups: [label: string, people: PersonRef[]][] = [
    [movie.directors.length === 1 ? 'Director' : 'Directors', movie.directors],
    ['Cast', movie.cast],
  ];
  const shown = groups.filter(([, people]) => people.length > 0);
  if (shown.length === 0) return null;

  return (
    <dl className="grid gap-4">
      {shown.map(([label, people]) => (
        <div key={label} className="grid gap-1">
          <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {label}
          </dt>
          <dd>
            <PeopleLinks people={people} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

const POSTER_CREDITS: Record<NonNullable<MovieDetail['posterLicense']>, string> = {
  free: 'Poster: freely licensed image from Wikimedia Commons.',
  'non-free': 'Poster: non-free image, shown under fair use to identify the film.',
};

/** Licence of the poster image, when one is shown (not for generated posters). */
export function PosterCredit({ movie }: { movie: MovieDetail }) {
  const { forceGenerated } = usePosterMode();
  if (!movie.posterUrl || forceGenerated) return null;
  return (
    <p className="text-xs text-muted-foreground">
      {movie.posterLicense ? POSTER_CREDITS[movie.posterLicense] : 'Poster: from Wikipedia.'}
    </p>
  );
}

/** The summary's source. Wikipedia text is CC BY-SA 4.0, which requires this attribution. */
export function SummarySource({ wikipediaUrl }: { wikipediaUrl: string | null }) {
  if (!wikipediaUrl) return null;
  return (
    <p className="text-xs text-muted-foreground">
      <a href={wikipediaUrl} rel="noreferrer" className={linkClasses}>
        Source: Wikipedia
      </a>
      {'. Text available under '}
      <a
        href="https://creativecommons.org/licenses/by-sa/4.0/"
        rel="license noreferrer"
        className={linkClasses}
      >
        CC BY-SA 4.0
      </a>
      .
    </p>
  );
}

/** For admins, who can still open a soft-deleted film. */
export function DeletedBanner({ deletedAt }: { deletedAt: string }) {
  return (
    <Alert variant="destructive" role="note">
      <Archive aria-hidden />
      <AlertTitle>This film is deleted</AlertTitle>
      <AlertDescription>
        <p>
          It was removed from the catalog on {dateFormat.format(new Date(deletedAt))}. Only admins
          can see it, and ratings, reviews and watchlists are closed until it is restored.
        </p>
      </AlertDescription>
    </Alert>
  );
}
