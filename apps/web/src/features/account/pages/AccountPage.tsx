import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { PageHeading } from '@/components/layout/PageHeading';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ChangePasswordForm } from '@/features/account/components/ChangePasswordForm';
import { ROLE_DESCRIPTIONS } from '@/features/auth/pages/shared/role-descriptions';
import { useSession } from '@/features/auth/session';
import { usePageTitle } from '@/lib/page-title';
import { ROLE_LABELS } from '@/lib/roles';

/** The server's own wording for the 403, so the notice reads the same before and after a try. */
const DEMO_PASSWORD_DETAIL = 'Demo accounts are shared, so their password cannot be changed.';

function DemoPasswordNotice({ detail }: { detail: string }) {
  return (
    <Alert role="note">
      <KeyRound aria-hidden />
      <AlertTitle>This password stays as it is</AlertTitle>
      <AlertDescription>
        <p>{detail}</p>
        <p>
          Everyone who tries the demo signs in with the same password, published on the sign-in
          page.
        </p>
      </AlertDescription>
    </Alert>
  );
}

/**
 * /account, for every signed-in user: who they are signed in as, and a password change. Demo
 * accounts see why they cannot change theirs instead of a form the server would refuse.
 */
export function AccountPage() {
  usePageTitle('Your account');
  const { user } = useSession();
  // Set when the server refuses although the client did not know the account was a demo one.
  const [refusal, setRefusal] = useState<string | null>(null);

  // The member guard around this route renders it only for a signed-in user.
  if (!user) return null;
  const passwordLocked = user.isDemo || refusal !== null;

  return (
    <div className="mx-auto grid max-w-2xl gap-10 py-4">
      <header>
        <PageHeading>Your account</PageHeading>
      </header>

      <section aria-labelledby="profile-heading" className="grid gap-4">
        <h2 id="profile-heading" className="font-display text-2xl font-semibold tracking-tight">
          Profile
        </h2>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[auto_1fr]">
          <dt className="text-sm text-muted-foreground">Display name</dt>
          <dd className="font-medium break-words">{user.displayName}</dd>
          <dt className="text-sm text-muted-foreground">E-mail address</dt>
          <dd className="break-all">{user.email}</dd>
          <dt className="text-sm text-muted-foreground">Role</dt>
          <dd className="grid justify-items-start gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <Badge variant="ticket">{ROLE_LABELS[user.role]}</Badge>
              {user.isDemo && <span className="text-sm text-muted-foreground">Demo account</span>}
            </span>
            <span className="text-sm text-muted-foreground">{ROLE_DESCRIPTIONS[user.role]}</span>
          </dd>
        </dl>
      </section>

      <section aria-labelledby="password-heading" className="grid gap-4">
        <h2 id="password-heading" className="font-display text-2xl font-semibold tracking-tight">
          Change password
        </h2>
        {passwordLocked ? (
          <DemoPasswordNotice detail={refusal ?? DEMO_PASSWORD_DETAIL} />
        ) : (
          <>
            <p className="text-muted-foreground">
              Changing it signs you out everywhere else. This browser stays signed in.
            </p>
            <ChangePasswordForm email={user.email} onRefused={setRefusal} />
          </>
        )}
      </section>
    </div>
  );
}
