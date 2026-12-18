// Keep the export name: src/app/router.tsx lazy-loads it.
import { toast } from 'sonner';
import { PageHeading } from '@/components/layout/PageHeading';
import { usePageTitle } from '@/lib/page-title';
import { useCreateMovie } from '../api';
import { MovieForm } from '../components/MovieForm';
import { EMPTY_MOVIE_FORM, toCreateInput, type MovieFields } from '../schema';

/** /movies/new (editors and admins): add a film, then show its page. */
export function MovieCreatePage() {
  usePageTitle('Add a film');
  const createMovie = useCreateMovie();

  async function save(fields: MovieFields) {
    const movie = await createMovie.mutateAsync(toCreateInput(fields));
    toast.success(`“${movie.title}” is now in the catalog.`);
    return `/movies/${movie.id}`;
  }

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <PageHeading>Add a film</PageHeading>
        <p className="text-muted-foreground">
          Fields marked optional can be left empty. You can change everything later.
        </p>
      </div>
      <MovieForm
        defaultValues={EMPTY_MOVIE_FORM}
        onSubmit={save}
        submitLabel="Add film"
        cancelTo="/"
      />
    </div>
  );
}
