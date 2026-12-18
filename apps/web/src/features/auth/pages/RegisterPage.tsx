import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm, useWatch, type UseFormReturn } from 'react-hook-form';
import { Link, useLocation } from 'react-router';
import { z } from 'zod';
import { api, isApiError, mapServerErrors, unwrap, type RegisterInput } from '@/api';
import { HttpNotice } from '@/components/feedback/HttpNotice';
import { PageHeading } from '@/components/layout/PageHeading';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useCompleteSignIn } from '@/features/auth/session';
import { usePageTitle } from '@/lib/page-title';
import { StatusPage } from '@/pages/StatusPage';
import {
  emailField,
  MAX_DISPLAY_NAME_LENGTH,
  NEW_PASSWORD_RULES,
  newPasswordField,
} from './shared/credential-rules';
import { ErrorSummary, errorsInOrder } from './shared/ErrorSummary';
import { FormAlert } from './shared/FormAlert';
import { PasswordInput } from './shared/PasswordInput';
import { PasswordLengthHint } from './shared/PasswordLengthHint';

const registerSchema = z.object({
  // RegisterDto.displayName: trimmed, then 1 to 50 characters.
  displayName: z
    .string()
    .trim()
    .min(1, 'Enter a display name.')
    .max(MAX_DISPLAY_NAME_LENGTH, `Use at most ${MAX_DISPLAY_NAME_LENGTH} characters.`),
  email: emailField,
  password: newPasswordField,
});
type RegisterValues = z.infer<typeof registerSchema>;
const FIELD_ORDER = ['displayName', 'email', 'password'] as const;

/**
 * Puts a failed sign-up on the form. Returns the message for above the form, if any. A 409 is
 * matched on its field path, not its wording: the address already has an account.
 */
function showRegisterError(error: unknown, form: UseFormReturn<RegisterValues>): string | null {
  if (isApiError(error) && error.status === 409) {
    if (error.fieldErrors.some(({ path }) => path === 'email')) {
      form.setError('email', {
        type: 'server',
        message: 'This e-mail address already has an account. Sign in, or use another address.',
      });
      return null;
    }
  }
  return mapServerErrors(error, form).formMessage;
}

/**
 * /register: creates a member account and signs it in; the guest guard then sends the user on.
 * The route only exists while GET /meta says sign-up is open (RequireRegistrationOpen); a 403
 * still comes back if the server closed it since, or reached its account limit.
 */
export function RegisterPage() {
  usePageTitle('Create an account');
  const completeSignIn = useCompleteSignIn();
  const location = useLocation();
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [closedDetail, setClosedDetail] = useState<string | null>(null);
  const [summaryFocus, setSummaryFocus] = useState(0);

  const form = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { displayName: '', email: '', password: '' },
    shouldFocusError: false,
  });

  const signUp = useMutation({
    mutationFn: (body: RegisterInput) => unwrap(api.POST('/api/v1/auth/register', { body })),
    onMutate: () => setFormMessage(null),
    onSuccess: ({ user }) => completeSignIn(user),
    onError: (error) => {
      if (isApiError(error) && error.status === 403) {
        setClosedDetail(error.problem?.detail ?? 'This server does not accept new accounts.');
        return;
      }
      setFormMessage(showRegisterError(error, form));
      setSummaryFocus((count) => count + 1);
    },
  });

  const password = useWatch({ control: form.control, name: 'password' });

  const onSubmit = form.handleSubmit(
    (values) => signUp.mutate(values),
    () => setSummaryFocus((count) => count + 1),
  );

  if (closedDetail) {
    return (
      <StatusPage
        eyebrow="Sign-up closed"
        title="New accounts are not accepted right now"
        pageTitle="Sign-up closed"
        actions={
          <Button asChild>
            <Link to={`/login${location.search}`}>Sign in instead</Link>
          </Button>
        }
      >
        <p>{closedDetail}</p>
        <p>You can still browse the catalog, or sign in with a demo account.</p>
      </StatusPage>
    );
  }

  return (
    <div className="mx-auto grid max-w-xl gap-8 py-4">
      <header className="grid gap-3">
        <PageHeading>Create an account</PageHeading>
        <p className="text-lg text-muted-foreground">
          A member account lets you keep a watchlist, rate and review films. Already have one?{' '}
          <Link
            to={`/login${location.search}`}
            className="font-medium text-primary underline underline-offset-4 hover:no-underline"
          >
            Sign in
          </Link>
          .
        </p>
      </header>

      <HttpNotice />

      <section
        aria-label="Sign-up form"
        className="grid gap-5 rounded-xl border border-border bg-card p-5 sm:p-6"
      >
        <FormAlert title="Could not create the account" message={formMessage} />
        <ErrorSummary
          form={form}
          errors={errorsInOrder(form.formState.errors, FIELD_ORDER)}
          focusRequest={summaryFocus}
        />
        <Form {...form}>
          <form onSubmit={onSubmit} noValidate className="grid gap-5">
            <FormField
              control={form.control}
              name="displayName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Display name</FormLabel>
                  <FormControl>
                    <Input autoComplete="nickname" {...field} />
                  </FormControl>
                  <FormDescription>
                    Shown with your reviews. Up to {MAX_DISPLAY_NAME_LENGTH} characters.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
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
                  <FormDescription>You sign in with it. Nobody else sees it.</FormDescription>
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
                    <PasswordInput autoComplete="new-password" {...field} />
                  </FormControl>
                  <FormDescription>
                    {NEW_PASSWORD_RULES}{' '}
                    <strong className="font-semibold text-foreground">
                      Choose a throwaway password: this connection is not encrypted.
                    </strong>
                  </FormDescription>
                  <PasswordLengthHint length={password.length} />
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" disabled={signUp.isPending} className="justify-self-start">
              {signUp.isPending ? 'Creating the account…' : 'Create account'}
            </Button>
          </form>
        </Form>
      </section>
    </div>
  );
}
