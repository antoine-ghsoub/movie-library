import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from 'react';
import { useForm, useFormContext, useWatch } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { mapServerErrors } from '@/api/problem';
import { LiveRegion, useAnnouncer } from '@/components/feedback/LiveRegion';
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
import { Textarea } from '@/components/ui/textarea';
import { facetsQueryOptions } from '../api';
import { collectErrorSummary, fieldId } from '../form-errors';
import {
  maxMovieYear,
  MOVIE_LIMITS,
  movieFormSchema,
  POSTER_HOSTS,
  type MovieFields,
  type MovieFormValues,
} from '../schema';
import { CreditListField } from './CreditListField';
import { ErrorSummary } from './ErrorSummary';
import { GenreField } from './GenreField';
import { PosterPreview } from './PosterPreview';
import { UnsavedChangesGuard } from './UnsavedChangesGuard';

type TextFieldName =
  | 'title'
  | 'originalTitle'
  | 'year'
  | 'runtimeMinutes'
  | 'overview'
  | 'language'
  | 'country'
  | 'posterUrl';

interface TextFieldProps {
  name: TextFieldName;
  label: string;
  /** Marks the label "(optional)". */
  optional?: boolean;
  description?: ReactNode;
  multiline?: boolean;
  inputProps?: ComponentProps<'input'>;
}

/**
 * A labelled text field. The id is fixed (see fieldId) so the error summary can link to it;
 * FormControl links the description and the error message with aria-describedby.
 */
function TextField({
  name,
  label,
  optional = false,
  description,
  multiline = false,
  inputProps,
}: TextFieldProps) {
  const { control } = useFormContext<MovieFormValues>();
  const id = fieldId(name);
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel htmlFor={id}>
            {label}
            {optional && (
              <>
                {/* Keeps "(optional)" a separate word in the accessible name. */}{' '}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </>
            )}
          </FormLabel>
          <FormControl id={id}>
            {multiline ? (
              <Textarea {...field} aria-required={optional ? undefined : true} />
            ) : (
              <Input {...field} aria-required={optional ? undefined : true} {...inputProps} />
            )}
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** "123 of 5,000 characters" under the summary. Not announced on every keystroke. */
function OverviewLength() {
  const { control } = useFormContext<MovieFormValues>();
  const overview = useWatch({ control, name: 'overview' });
  return (
    <>
      {overview.trim().length.toLocaleString('en')} of{' '}
      {MOVIE_LIMITS.overviewMax.toLocaleString('en')} characters.
    </>
  );
}

/** Spoken languages already in the catalog, offered as suggestions so filters stay consistent. */
function LanguageSuggestions({ id }: { id: string }) {
  const facets = useQuery(facetsQueryOptions);
  return (
    <datalist id={id}>
      {facets.data?.languages.map((language) => (
        <option key={language.value} value={language.value} />
      ))}
    </datalist>
  );
}

function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-5 border-t border-border pt-6">
      <h2 className="font-display text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

export interface MovieFormProps {
  defaultValues: MovieFormValues;
  /**
   * Saves the film and resolves to the path to show next. Throw the ApiError on failure: field
   * errors then appear on their fields and anything else above the form.
   */
  onSubmit: (fields: MovieFields) => Promise<string>;
  submitLabel: string;
  /** Where Cancel leads (it asks first when there are unsaved changes). */
  cancelTo: string;
}

/**
 * The film form for both adding and editing. Fields are checked when they lose focus, and
 * again on every change after the first submit. A failed submit puts a summary of the problems
 * at the top and moves focus there.
 */
export function MovieForm({ defaultValues, onSubmit, submitLabel, cancelTo }: MovieFormProps) {
  const form = useForm<MovieFormValues, unknown, MovieFields>({
    resolver: zodResolver(movieFormSchema),
    defaultValues,
    mode: 'onBlur',
    reValidateMode: 'onChange',
    // The error summary takes focus instead of the first invalid field.
    shouldFocusError: false,
  });
  const { errors, isDirty, isSubmitting, submitCount } = form.formState;
  const navigate = useNavigate();
  const { message, announce } = useAnnouncer();
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [summaryFocusRequest, setSummaryFocusRequest] = useState(0);
  // Refs, not state: both are read during the same event that sets them.
  const isSavingRef = useRef(false);
  const allowLeavingRef = useRef(false);

  async function save(fields: MovieFields) {
    setFormMessage(null);
    try {
      const nextPath = await onSubmit(fields);
      allowLeavingRef.current = true;
      await navigate(nextPath);
    } catch (error) {
      setFormMessage(mapServerErrors(error, form).formMessage);
      setSummaryFocusRequest((count) => count + 1);
    }
  }

  function showProblems() {
    setFormMessage(null);
    setSummaryFocusRequest((count) => count + 1);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // One save at a time: a second click or Enter while saving does nothing.
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    void form
      .handleSubmit(
        save,
        showProblems,
      )(event)
      .finally(() => {
        isSavingRef.current = false;
      });
  }

  const summaryItems = submitCount > 0 ? collectErrorSummary(errors, form.getValues()) : [];

  return (
    <Form {...form}>
      <form noValidate onSubmit={handleSubmit} className="grid max-w-3xl gap-8">
        <ErrorSummary
          items={summaryItems}
          formMessage={formMessage}
          focusRequest={summaryFocusRequest}
        />

        <FormSection title="The film">
          <TextField name="title" label="Title" inputProps={{ autoComplete: 'off' }} />
          <TextField
            name="originalTitle"
            label="Original title"
            optional
            description="The title in its original language, if it is different."
            inputProps={{ autoComplete: 'off' }}
          />
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              name="year"
              label="Release year"
              description={`From ${MOVIE_LIMITS.yearMin} to ${maxMovieYear()}.`}
              inputProps={{ inputMode: 'numeric', autoComplete: 'off', className: 'sm:max-w-40' }}
            />
            <TextField
              name="runtimeMinutes"
              label="Runtime in minutes"
              optional
              inputProps={{ inputMode: 'numeric', autoComplete: 'off', className: 'sm:max-w-40' }}
            />
          </div>
          <TextField name="overview" label="Summary" multiline description={<OverviewLength />} />
          <GenreField />
        </FormSection>

        <FormSection title="People">
          <CreditListField
            name="directors"
            legend="Directors"
            singular="director"
            description={`In credit order, ${MOVIE_LIMITS.directorsMin} to ${MOVIE_LIMITS.directorsMax}.`}
            max={MOVIE_LIMITS.directorsMax}
            announce={announce}
          />
          <CreditListField
            name="cast"
            legend="Cast"
            singular="cast member"
            description={`In billing order, up to ${MOVIE_LIMITS.castMax}. Can be left empty.`}
            max={MOVIE_LIMITS.castMax}
            announce={announce}
          />
        </FormSection>

        <FormSection title="Origin">
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              name="language"
              label="Original language"
              optional
              description="For example English. Matching an existing language keeps the filter tidy."
              inputProps={{ list: 'movie-language-suggestions', autoComplete: 'off' }}
            />
            <TextField
              name="country"
              label="Country"
              optional
              description="For example United States."
              inputProps={{ autoComplete: 'off' }}
            />
          </div>
          <LanguageSuggestions id="movie-language-suggestions" />
        </FormSection>

        <FormSection title="Poster">
          <div className="grid gap-5 sm:grid-cols-[1fr_12rem]">
            <TextField
              name="posterUrl"
              label="Poster image address"
              optional
              description={
                <>
                  A link to the image starting with https://, such as a Wikimedia file.{' '}
                  <span className="block">Accepted hosts: {POSTER_HOSTS.join(' and ')}.</span>
                </>
              }
              inputProps={{ type: 'url', inputMode: 'url', autoComplete: 'off' }}
            />
            <PosterPreview />
          </div>
        </FormSection>

        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-6">
          {/* aria-disabled rather than disabled, so the button keeps focus while saving;
              handleSubmit ignores presses until the save has finished. */}
          <Button
            type="submit"
            aria-disabled={isSubmitting || undefined}
            className="aria-disabled:cursor-progress aria-disabled:opacity-70"
          >
            {isSubmitting ? 'Saving…' : submitLabel}
          </Button>
          <Button asChild variant="outline">
            <Link to={cancelTo}>Cancel</Link>
          </Button>
        </div>

        <LiveRegion message={message} />
      </form>
      <UnsavedChangesGuard isDirty={isDirty} allowLeavingRef={allowLeavingRef} />
    </Form>
  );
}
