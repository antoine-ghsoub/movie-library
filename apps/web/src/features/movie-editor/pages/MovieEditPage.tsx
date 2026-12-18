// Keep the export name: src/app/router.tsx lazy-loads it.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import type { MovieDetail } from '@/api/types';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingRegion, SkeletonText } from '@/components/feedback/LoadingRegion';
import { PageHeading } from '@/components/layout/PageHeading';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { usePageTitle } from '@/lib/page-title';
import { httpStatusOf } from '@/lib/query-client';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { movieQueryOptions, useUpdateMovie } from '../api';
import { MovieForm } from '../components/MovieForm';
import { movieToFields, movieToFormValues, toUpdateInput, type MovieFields } from '../schema';

/** The `:id` of the URL as a movie id, or null when it cannot be one. */
function parseMovieId(raw: string | undefined): number | null {
  if (!raw || !/^\d{1,15}$/.test(raw)) return null;
  const id = Number(raw);
  return id >= 1 ? id : null;
}

/** /movies/:id/edit (editors and admins): change a film, then show its page. */
export function MovieEditPage() {
  const id = parseMovieId(useParams().id);
  if (id === null) return <NotFoundPage />;
  // Keyed by id: moving to another film's edit page starts a fresh form.
  return <MovieEditor key={id} id={id} />;
}

function MovieEditor({ id }: { id: number }) {
  const movie = useQuery(movieQueryOptions(id));
  usePageTitle(movie.data ? `Edit ${movie.data.title}` : 'Edit film');

  if (movie.isError && httpStatusOf(movie.error) === 404) return <NotFoundPage />;

  return (
    <div className="grid gap-6">
      <PageHeading>{movie.data ? `Edit “${movie.data.title}”` : 'Edit film'}</PageHeading>
      {movie.isPending ? (
        <LoadingRegion label="Loading the film…" className="grid max-w-3xl gap-6">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-2/3" />
          <SkeletonText lines={4} />
        </LoadingRegion>
      ) : movie.isError ? (
        <ErrorState
          title="The film could not load"
          onRetry={() => void movie.refetch()}
          isRetrying={movie.isFetching}
        />
      ) : movie.data.deletedAt ? (
        <Alert role="note" className="max-w-3xl">
          <AlertTitle>This film is deleted</AlertTitle>
          <AlertDescription>
            <p>Restore it from its page before you edit it.</p>
            <Button asChild variant="outline" size="sm" className="mt-2">
              <Link to={`/movies/${id}`}>Go to the film</Link>
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <EditMovieForm movie={movie.data} />
      )}
    </div>
  );
}

function EditMovieForm({ movie }: { movie: MovieDetail }) {
  const updateMovie = useUpdateMovie(movie.id);
  // The film as it was when editing started. A background refetch must not change what the
  // form shows, nor what counts as changed.
  const [defaultValues] = useState(() => movieToFormValues(movie));
  const [loaded] = useState(() => movieToFields(movie));
  const filmPath = `/movies/${movie.id}`;

  async function save(fields: MovieFields) {
    const changes = toUpdateInput(loaded, fields);
    if (Object.keys(changes).length === 0) {
      toast('Nothing to save: the film is unchanged.');
      return filmPath;
    }
    const updated = await updateMovie.mutateAsync(changes);
    toast.success(`Saved your changes to “${updated.title}”.`);
    return filmPath;
  }

  return (
    <MovieForm
      defaultValues={defaultValues}
      onSubmit={save}
      submitLabel="Save changes"
      cancelTo={filmPath}
    />
  );
}
