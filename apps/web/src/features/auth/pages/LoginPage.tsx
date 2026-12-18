import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation } from 'react-router';
import { z } from 'zod';
import {
  api,
  describeApiError,
  isApiError,
  unwrap,
  useMeta,
  type DemoAccount,
  type LoginInput,
} from '@/api';
import { HttpNotice } from '@/components/feedback/HttpNotice';
import { PageHeading } from '@/components/layout/PageHeading';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useCompleteSignIn } from '@/features/auth/session';
import { usePageTitle } from '@/lib/page-title';
import { ROLE_LABELS } from '@/lib/roles';
import { emailField, existingPasswordField } from './shared/credential-rules';
import { ErrorSummary, errorsInOrder } from './shared/ErrorSummary';
import { FormAlert } from './shared/FormAlert';
import { PasswordInput } from './shared/PasswordInput';
import { ROLE_DESCRIPTIONS } from './shared/role-descriptions';

const loginSchema = z.object({
  email: emailField,
  password: existingPasswordField('Enter your password.'),
});
type LoginValues = z.infer<typeof loginSchema>;
const FIELD_ORDER = ['email', 'password'] as const;

/**
 * The server answers 401 with one detail for an unknown address, a wrong password and a
 * disabled account alike, so the page cannot (and must not) say which it was.
 */
function signInFailure(error: unknown): string {
  if (isApiError(error) && error.status === 401) {
    return error.problem?.detail ?? 'Wrong e-mail address or password.';
  }
  return describeApiError(error);
}

/** Where a sign-in attempt came from, so its error shows next to what the user clicked. */
type Source = 'form' | 'demo';

/**
 * /login: e-mail and password, or one click on a demo account. After sign-in the guest guard
 * (RequireGuest) sends the user on to `?next=` or the catalog.
 */
export function LoginPage() {
  usePageTitle('Sign in');
  const { demoAccounts, registrationEnabled } = useMeta();
  const completeSignIn = useCompleteSignIn();
  const location = useLocation();
  const [failure, setFailure] = useState<{ source: Source; message: string } | null>(null);
  const [summaryFocus, setSummaryFocus] = useState(0);

  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
    // Focus goes to the error summary instead (see ErrorSummary).
    shouldFocusError: false,
  });

  const signIn = useMutation({
    mutationFn: ({ credentials }: { credentials: LoginInput; source: Source }) =>
      unwrap(api.POST('/api/v1/auth/login', { body: credentials })),
    onMutate: () => setFailure(null),
    onSuccess: ({ user }) => completeSignIn(user),
    onError: (error, { source }) => setFailure({ source, message: signInFailure(error) }),
  });
  const pendingSource = signIn.isPending ? signIn.variables.source : null;
  const pendingDemoEmail = pendingSource === 'demo' ? signIn.variables?.credentials.email : null;

  const onSubmit = form.handleSubmit(
    (values) => signIn.mutate({ credentials: values, source: 'form' }),
    () => setSummaryFocus((count) => count + 1),
  );

  function signInAsDemo(account: DemoAccount) {
    signIn.mutate({
      credentials: { email: account.email, password: account.password },
      source: 'demo',
    });
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-8 py-4">
      <header className="grid gap-3">
        <PageHeading>Sign in</PageHeading>
        <p className="text-lg text-muted-foreground">
          Sign in to keep a watchlist, rate and review films.
          {registrationEnabled && (
            <>
              {' '}
              New here?{' '}
              <Link
                to={`/register${location.search}`}
                className="font-medium text-primary underline underline-offset-4 hover:no-underline"
              >
                Create an account
              </Link>
              .
            </>
          )}
        </p>
      </header>

      <HttpNotice />

      <div className="grid items-start gap-8 lg:grid-cols-2">
        <section
          aria-labelledby="sign-in-form-heading"
          className="grid gap-5 rounded-xl border border-border bg-card p-5 sm:p-6"
        >
          <h2
            id="sign-in-form-heading"
            className="font-display text-2xl font-semibold tracking-tight"
          >
            With your e-mail address
          </h2>
          <FormAlert
            title="Could not sign you in"
            message={failure?.source === 'form' ? failure.message : null}
          />
          <ErrorSummary
            form={form}
            errors={errorsInOrder(form.formState.errors, FIELD_ORDER)}
            focusRequest={summaryFocus}
          />
          <Form {...form}>
            <form onSubmit={onSubmit} noValidate className="grid gap-5">
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>E-mail address</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Password</FormLabel>
                    <FormControl>
                      <PasswordInput autoComplete="current-password" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button type="submit" disabled={signIn.isPending} className="justify-self-start">
                {pendingSource === 'form' ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
          </Form>
        </section>

        {demoAccounts.length > 0 && (
          <section
            aria-labelledby="demo-accounts-heading"
            className="grid gap-5 rounded-xl border border-border bg-card p-5 sm:p-6"
          >
            <div className="grid gap-2">
              <h2
                id="demo-accounts-heading"
                className="font-display text-2xl font-semibold tracking-tight"
              >
                Try a demo account
              </h2>
              <p className="text-sm text-muted-foreground">
                One click signs you in. These accounts are shared with every visitor, so others can
                see and undo what you do there.
              </p>
            </div>
            <FormAlert
              title="Could not sign you in"
              message={failure?.source === 'demo' ? failure.message : null}
            />
            <ul className="grid gap-4">
              {demoAccounts.map((account) => {
                const descriptionId = `demo-${account.role}-description`;
                return (
                  <li
                    key={account.email}
                    className="grid gap-2 border-t border-border pt-4 first:border-t-0 first:pt-0"
                  >
                    <Button
                      variant="secondary"
                      className="justify-self-start"
                      aria-describedby={descriptionId}
                      disabled={signIn.isPending}
                      onClick={() => signInAsDemo(account)}
                    >
                      {pendingDemoEmail === account.email
                        ? 'Signing in…'
                        : `Sign in as Demo ${ROLE_LABELS[account.role]}`}
                    </Button>
                    <p id={descriptionId} className="text-sm">
                      {ROLE_DESCRIPTIONS[account.role]}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      E-mail <code className="font-mono">{account.email}</code>, password{' '}
                      <code className="font-mono">{account.password}</code>
                    </p>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
