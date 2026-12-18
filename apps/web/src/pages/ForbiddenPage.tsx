import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { useSession } from '@/features/auth/session';
import { describeRolesAllowed, ROLE_LABELS, type Role } from '@/lib/roles';
import { StatusPage } from '@/pages/StatusPage';

/**
 * 403: the user is signed in but their role is not enough. RequireRole renders it in place of
 * the page (the URL stays), and a page can render it too when the API answers 403.
 */
export function ForbiddenPage({ requiredRole }: { requiredRole: Role }) {
  const { user } = useSession();

  return (
    <StatusPage
      eyebrow="403 Forbidden"
      title="Staff only beyond this point"
      pageTitle="Access denied"
      actions={
        <Button asChild>
          <Link to="/">Back to the catalog</Link>
        </Button>
      }
    >
      <p>
        This page is for{' '}
        <strong className="text-foreground">{describeRolesAllowed(requiredRole)}</strong>.
      </p>
      {user && (
        <p>
          You are signed in as {user.displayName}, who has the{' '}
          {ROLE_LABELS[user.role].toLowerCase()} role.
        </p>
      )}
    </StatusPage>
  );
}
