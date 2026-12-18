import { Link, Outlet } from 'react-router';
import { useMeta } from '@/api/queries';
import { Button } from '@/components/ui/button';
import { StatusPage } from '@/pages/StatusPage';

/**
 * Layout route around /register: when the server has sign-up switched off (GET /meta), it says so
 * instead of showing a form the API would refuse. Links to /register should be hidden in that case
 * too: `useMeta().registrationEnabled`.
 */
export function RequireRegistrationOpen() {
  const { registrationEnabled } = useMeta();
  if (registrationEnabled) return <Outlet />;

  return (
    <StatusPage
      eyebrow="Sign-up closed"
      title="New accounts are switched off"
      pageTitle="Sign-up closed"
      actions={
        <Button asChild>
          <Link to="/login">Sign in instead</Link>
        </Button>
      }
    >
      <p>
        This server does not accept new accounts at the moment. You can still browse the catalog, or
        sign in with an existing account, including the demo accounts listed on the sign-in page.
      </p>
    </StatusPage>
  );
}
