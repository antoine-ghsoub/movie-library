import { zodResolver } from '@hookform/resolvers/zod';
import { CircleExclamationPoint } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { mapServerErrors } from '@/api/problem';
import { Alert, AlertTitle } from '@/components/ui/alert';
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
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { countReviewCharacters, MAX_REVIEW_LENGTH } from '../../review-text';

const numberFormat = new Intl.NumberFormat('en');

const reviewSchema = z.object({
  body: z
    .string()
    .refine((text) => countReviewCharacters(text) > 0, 'Write your review first.')
    .refine(
      (text) => countReviewCharacters(text) <= MAX_REVIEW_LENGTH,
      `Keep your review to ${numberFormat.format(MAX_REVIEW_LENGTH)} characters or fewer.`,
    ),
});

type ReviewValues = z.infer<typeof reviewSchema>;

interface ReviewFormProps {
  /** Label of the text field, e.g. "Write a review". */
  label: string;
  submitLabel: string;
  defaultBody?: string;
  /** Saves the text. A rejection is shown on the form: field errors, or a message above it. */
  onSubmit: (body: string) => Promise<unknown>;
  onCancel?: () => void;
  /** Focus the text field when the form appears: when the user asked to edit. */
  focusOnMount?: boolean;
}

/** The text of a review, with a live count against the API's limit. Used to write and to edit. */
export function ReviewForm({
  label,
  submitLabel,
  defaultBody = '',
  onSubmit,
  onCancel,
  focusOnMount = false,
}: ReviewFormProps) {
  const form = useForm<ReviewValues>({
    resolver: zodResolver(reviewSchema),
    defaultValues: { body: defaultBody },
  });
  const { setFocus } = form;
  useEffect(() => {
    if (focusOnMount) setFocus('body');
  }, [focusOnMount, setFocus]);
  const body = useWatch({ control: form.control, name: 'body' });
  const count = countReviewCharacters(body);
  const tooLong = count > MAX_REVIEW_LENGTH;
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const { isSubmitting } = form.formState;

  async function submit(values: ReviewValues) {
    setFormMessage(null);
    try {
      await onSubmit(values.body);
    } catch (error) {
      setFormMessage(mapServerErrors(error, form).formMessage);
    }
  }

  return (
    <Form {...form}>
      <form
        // A second submit while the first is on its way is ignored. The button is not disabled
        // instead: it has focus, and a disabled button drops it.
        onSubmit={isSubmitting ? (event) => event.preventDefault() : form.handleSubmit(submit)}
        noValidate
        className="grid gap-3"
      >
        {formMessage && (
          <Alert variant="destructive">
            <CircleExclamationPoint aria-hidden />
            <AlertTitle>{formMessage}</AlertTitle>
          </Alert>
        )}
        <FormField
          control={form.control}
          name="body"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{label}</FormLabel>
              <FormControl>
                <Textarea {...field} rows={5} />
              </FormControl>
              <FormDescription className={cn('tnum', tooLong && 'font-medium text-destructive')}>
                {numberFormat.format(count)} / {numberFormat.format(MAX_REVIEW_LENGTH)} characters
                {tooLong && ` (${numberFormat.format(count - MAX_REVIEW_LENGTH)} too many)`}
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" aria-disabled={isSubmitting || undefined}>
            {isSubmitting ? 'Saving…' : submitLabel}
          </Button>
          {onCancel && (
            <Button variant="ghost" onClick={onCancel} disabled={isSubmitting}>
              Cancel
            </Button>
          )}
        </div>
      </form>
    </Form>
  );
}
