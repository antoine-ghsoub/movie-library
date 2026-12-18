// The props below are a frozen contract: the detail page already uses them.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { describeApiError } from '@/api/problem';
import { queryKeys } from '@/api/queries';
import type { MovieDetail } from '@/api/types';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { useSession } from '@/features/auth/session';
import { invalidateCatalog, movieQueryOptions, useDeleteMovie, useRestoreMovie } from '../api';

export interface MovieAdminActionsProps {
  movieId: number;
  /** Used in labels and the delete confirmation ("Delete Alien?"). */
  title: string;
}

/**
 * Editor tools for one film on its detail page: Edit, and Delete with confirmation.
 * Renders nothing for users below the editor role, so callers can always include it.
 *
 * Deleting is a soft delete, and only admins may restore (POST /movies/{id}/restore). So:
 * - an editor goes back to the catalog after deleting (the film is now a 404 for them), with a
 *   toast saying that an admin can restore it;
 * - an admin stays on the page, which then shows the film as deleted with a Restore button, and
 *   the toast offers Undo. The Restore button is the lasting way back; the toast is a shortcut.
 */
export function MovieAdminActions({ movieId, title }: MovieAdminActionsProps) {
  const { hasRole } = useSession();
  const isEditor = hasRole('editor');
  const isAdmin = hasRole('admin');
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const deleteMovie = useDeleteMovie(movieId);
  const restoreMovie = useRestoreMovie(movieId);
  // Only admins can see a deleted film, so only they need to know whether this one is.
  const deletedAt = useQuery({
    ...movieQueryOptions(movieId),
    select: (movie) => movie.deletedAt,
    enabled: isAdmin,
  }).data;
  // Deleting swaps the buttons for Restore and restoring swaps them back, so the control that
  // had focus disappears: this names the one to focus when it appears (see focusIfRequested).
  const focusNextRef = useRef<'restore' | 'edit' | null>(null);

  if (!isEditor) return null;

  /** Ref callback: focuses the element when it appears, if the last action asked for it. */
  function focusIfRequested(target: 'restore' | 'edit') {
    return (element: HTMLElement | null) => {
      if (element && focusNextRef.current === target) {
        focusNextRef.current = null;
        element.focus();
      }
    };
  }

  async function restore() {
    // The Restore button (or the toast) goes away once the film is back; Edit takes focus.
    focusNextRef.current = 'edit';
    try {
      await restoreMovie.mutateAsync();
    } catch (error) {
      focusNextRef.current = null;
      toast.error(`“${title}” could not be restored.`, { description: describeApiError(error) });
      return;
    }
    toast.success(`“${title}” is back in the catalog.`);
  }

  async function confirmDelete() {
    try {
      await deleteMovie.mutateAsync();
    } catch (error) {
      toast.error(`“${title}” could not be deleted.`, { description: describeApiError(error) });
      // Keeps the confirmation open, so the user can try again or cancel.
      throw error;
    }

    if (!isAdmin) {
      // Leave first: refreshing the page's data now would answer 404 while it is still shown.
      await navigate('/');
      invalidateCatalog(queryClient);
      toast(`“${title}” was deleted.`, { description: 'An admin can restore it.' });
      return;
    }

    focusNextRef.current = 'restore';
    queryClient.setQueryData<MovieDetail>(
      queryKeys.movies.detail(movieId),
      (movie) => movie && { ...movie, deletedAt: new Date().toISOString() },
    );
    invalidateCatalog(queryClient);
    toast(`“${title}” was deleted.`, {
      description: 'It is hidden from the catalog.',
      action: { label: 'Undo', onClick: () => void restore() },
    });
  }

  if (deletedAt) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-muted-foreground">Deleted: hidden from the catalog.</p>
        <Button
          ref={focusIfRequested('restore')}
          variant="outline"
          size="sm"
          aria-label={`Restore ${title}`}
          aria-disabled={restoreMovie.isPending || undefined}
          onClick={() => {
            if (!restoreMovie.isPending) void restore();
          }}
        >
          <RotateCcw aria-hidden />
          {restoreMovie.isPending ? 'Restoring…' : 'Restore'}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button asChild variant="outline" size="sm">
        <Link
          ref={focusIfRequested('edit')}
          to={`/movies/${movieId}/edit`}
          aria-label={`Edit ${title}`}
        >
          <Pencil aria-hidden />
          Edit
        </Link>
      </Button>
      <ConfirmDialog
        trigger={
          <Button variant="outline" size="sm" aria-label={`Delete ${title}`}>
            <Trash2 aria-hidden />
            Delete
          </Button>
        }
        title={`Delete ${title}?`}
        description={
          isAdmin
            ? 'It disappears from the catalog at once. You can restore it afterwards.'
            : 'It disappears from the catalog at once. Only an admin can restore it.'
        }
        confirmLabel="Delete film"
        destructive
        onConfirm={confirmDelete}
      />
    </div>
  );
}
