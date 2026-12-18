// STUB from the web foundation: the movie-editor feature replaces this component's body.
// The props below are a frozen contract: the detail page already uses them.
import { Pencil } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { useSession } from '@/features/auth/session';

export interface MovieAdminActionsProps {
  movieId: number;
  /** Used in labels and the delete confirmation ("Delete Alien?"). */
  title: string;
}

/**
 * Editor tools for one film on its detail page: Edit, and Delete with confirmation.
 * Renders nothing for users below the editor role, so callers can always include it.
 */
export function MovieAdminActions({ movieId, title }: MovieAdminActionsProps) {
  const { hasRole } = useSession();
  if (!hasRole('editor')) return null;

  return (
    <Button asChild variant="outline" size="sm">
      <Link to={`/movies/${movieId}/edit`} aria-label={`Edit ${title}`}>
        <Pencil aria-hidden />
        Edit
      </Link>
    </Button>
  );
}
