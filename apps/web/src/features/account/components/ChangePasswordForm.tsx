import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm, useWatch, type UseFormReturn } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { api, isApiError, mapServerErrors, unwrap, type ChangePasswordInput } from '@/api';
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
import {
  existingPasswordField,
  NEW_PASSWORD_RULES,
  newPasswordField,
} from '@/features/auth/pages/shared/credential-rules';
import { ErrorSummary, errorsInOrder } from '@/features/auth/pages/shared/ErrorSummary';
import { FormAlert } from '@/features/auth/pages/shared/FormAlert';
import { PasswordInput } from '@/features/auth/pages/shared/PasswordInput';
import { PasswordLengthHint } from '@/features/auth/pages/shared/PasswordLengthHint';

// ChangePasswordDto: currentPassword 1 to 128 characters, newPassword 10 to 128.
const changePasswordSchema = z
  .object({
    currentPassword: existingPasswordField('Enter your current password.'),
    newPassword: newPasswordField,
    confirmPassword: z.string().min(1, 'Enter the new password again.'),
  })
  .refine((values) => values.confirmPassword === values.newPassword, {
    path: ['confirmPassword'],
    message: 'The two new passwords are not the same.',
  });
type ChangePasswordValues = z.infer<typeof changePasswordSchema>;
const FIELD_ORDER = ['currentPassword', 'newPassword', 'confirmPassword'] as const;
const EMPTY: ChangePasswordValues = { currentPassword: '', newPassword: '', confirmPassword: '' };

/**
 * A wrong current password is a 400 with an error on `currentPassword` (matched on the path, not
 * the wording). Returns the message for above the form, if any.
 */
function showPasswordError(
  error: unknown,
  form: UseFormReturn<ChangePasswordValues>,
): string | null {
  if (isApiError(error) && error.fieldErrors.some(({ path }) => path === 'currentPassword')) {
    form.setError('currentPassword', {
      type: 'server',
      message: 'This is not your current password.',
    });
    return null;
  }
  return mapServerErrors(error, form).formMessage;
}

interface ChangePasswordFormProps {
  /** Lets password managers file the new password under the right account. */
  email: string;
  /** The server refused because the account is a shared demo account (403). */
  onRefused: (detail: string) => void;
}

/** PATCH /auth/password. The server keeps this session and ends every other one. */
export function ChangePasswordForm({ email, onRefused }: ChangePasswordFormProps) {
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [summaryFocus, setSummaryFocus] = useState(0);
  const form = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: EMPTY,
    shouldFocusError: false,
  });
  const newPassword = useWatch({ control: form.control, name: 'newPassword' });

  const changePassword = useMutation({
    mutationFn: (body: ChangePasswordInput) => unwrap(api.PATCH('/api/v1/auth/password', { body })),
    onMutate: () => setFormMessage(null),
    onSuccess: () => {
      form.reset(EMPTY);
      toast.success('Password changed', {
        description: 'Your other sessions were signed out. This one stays signed in.',
      });
    },
    onError: (error) => {
      if (isApiError(error) && error.status === 403) {
        onRefused(error.problem?.detail ?? 'This account cannot change its password.');
        return;
      }
      setFormMessage(showPasswordError(error, form));
      setSummaryFocus((count) => count + 1);
    },
  });

  // Only the two fields the API knows: it answers 400 to any other key.
  const onSubmit = form.handleSubmit(
    ({ currentPassword, newPassword: chosen }) =>
      changePassword.mutate({ currentPassword, newPassword: chosen }),
    () => setSummaryFocus((count) => count + 1),
  );

  return (
    <div className="grid gap-5">
      <FormAlert title="Could not change the password" message={formMessage} />
      <ErrorSummary
        form={form}
        errors={errorsInOrder(form.formState.errors, FIELD_ORDER)}
        focusRequest={summaryFocus}
      />
      <Form {...form}>
        <form onSubmit={onSubmit} noValidate className="grid gap-5">
          <input
            type="email"
            name="username"
            autoComplete="username"
            value={email}
            readOnly
            hidden
          />
          <FormField
            control={form.control}
            name="currentPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Current password</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete="current-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="newPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>New password</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete="new-password" {...field} />
                </FormControl>
                <FormDescription>
                  {NEW_PASSWORD_RULES}{' '}
                  <strong className="font-semibold text-foreground">
                    Choose a throwaway password: this connection is not encrypted.
                  </strong>
                </FormDescription>
                <PasswordLengthHint length={newPassword.length} />
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="confirmPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>New password again</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete="new-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" disabled={changePassword.isPending} className="justify-self-start">
            {changePassword.isPending ? 'Changing the password…' : 'Change password'}
          </Button>
        </form>
      </Form>
    </div>
  );
}
