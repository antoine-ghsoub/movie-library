// The props below are a frozen contract: the catalog page already uses them.
import { LoaderCircle, Sparkles } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { LiveRegion, useAnnouncer } from '@/components/feedback/LiveRegion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { CatalogFilters } from '@/features/catalog/filters';
import { cn } from '@/lib/utils';
import {
  CLIENT_TIMEOUT_MS,
  DEFAULT_RETRY_AFTER_SECONDS,
  describeAiNotice,
  errorToOutcome,
  formatSeconds,
  interpretQuery,
  QUERY_MAX_LENGTH,
  toOutcome,
  type AskAiNotice,
  type InterpretOutcome,
} from '../interpret';

export type { AskAiNotice } from '../interpret';

export interface AskAiPanelProps {
  /**
   * The AI turned the sentence into filters (already validated: build them with
   * `fromMovieFilters(result.filters)`). The catalog writes them to the URL, so a shared link
   * never calls the AI again, and shows `explanation`, e.g. "Science fiction from the 1990s,
   * under two hours".
   */
  onFilters: (filters: CatalogFilters, explanation: string) => void;
  /**
   * The AI could not help. The catalog runs a plain text search for `query` and shows a short
   * message for `notice`. `retryAfterSeconds` comes with `rate_limited` (the Retry-After header).
   */
  onFallback: (query: string, notice: AskAiNotice, retryAfterSeconds?: number) => void;
}

export const EXAMPLE_PROMPTS = [
  '90s science fiction under two hours',
  'A funny animated film for the whole family',
  'Highly rated war dramas',
] as const;

/** After this long, say that the answer can take a while (a model call often takes 10 s). */
const SLOW_AFTER_SECONDS = 3;

interface Feedback {
  tone: 'note' | 'error';
  text: string;
}

/**
 * "Ask AI": a sentence in, catalog filters out. Render it only for signed-in users and when
 * `useMeta().aiEnabled` is true.
 *
 * Only one request runs at a time (the server queues AI calls, and each user may ask 3 times a
 * minute): the button ignores presses while a request runs or a rate-limit wait is counting
 * down. A running request shows how long it has taken and can be cancelled. Every status
 * change is also announced through a polite live region.
 */
export function AskAiPanel({ onFilters, onFallback }: AskAiPanelProps) {
  const inputId = useId();
  const errorId = useId();
  const examplesId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  /** Seconds the running request has taken so far. */
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  /** Seconds left before asking is allowed again after a 429; 0 when there is no wait. */
  const [waitSeconds, setWaitSeconds] = useState(0);
  const { message, announce } = useAnnouncer();
  // The running request: set and cleared in the same event as the request itself.
  const requestRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isRunning) return;
    const tick = setInterval(() => setElapsedSeconds((seconds) => seconds + 1), 1000);
    const slow = setTimeout(
      () => announce('Still thinking. This can take up to a minute.'),
      SLOW_AFTER_SECONDS * 1000,
    );
    return () => {
      clearInterval(tick);
      clearTimeout(slow);
    };
  }, [isRunning, announce]);

  useEffect(() => {
    if (waitSeconds === 0) return;
    const tick = setTimeout(() => {
      setWaitSeconds(waitSeconds - 1);
      if (waitSeconds === 1) announce('You can ask the AI again.');
    }, 1000);
    return () => clearTimeout(tick);
  }, [waitSeconds, announce]);

  // Leaving the page ends the request; its answer would have nowhere to go.
  useEffect(() => () => requestRef.current?.abort(), []);

  const isWaiting = waitSeconds > 0;

  function apply(outcome: InterpretOutcome, sentence: string) {
    switch (outcome.kind) {
      case 'filters': {
        onFilters(outcome.filters, outcome.explanation);
        if (outcome.notice) {
          const text = describeAiNotice(outcome.notice, 'filters');
          setFeedback({ tone: 'note', text });
          announce(text);
        } else {
          announce(`Filters applied: ${outcome.explanation}`);
        }
        return;
      }
      case 'fallback': {
        if (outcome.notice === 'rate_limited') {
          const seconds = Math.max(1, outcome.retryAfterSeconds ?? DEFAULT_RETRY_AFTER_SECONDS);
          setWaitSeconds(seconds);
          announce(
            `${describeAiNotice('rate_limited')} You can ask the AI again in ${formatSeconds(seconds)}.`,
          );
        } else {
          announce(describeAiNotice(outcome.notice));
        }
        if (outcome.retryAfterSeconds === undefined) onFallback(sentence, outcome.notice);
        else onFallback(sentence, outcome.notice, outcome.retryAfterSeconds);
        return;
      }
      case 'error':
        setFeedback({ tone: 'error', text: outcome.message });
        announce(outcome.message);
        return;
    }
  }

  async function ask(text: string) {
    if (requestRef.current) return;
    if (isWaiting) {
      announce(`You can ask the AI again in ${formatSeconds(waitSeconds)}.`);
      return;
    }
    const sentence = text.trim();
    if (sentence === '') {
      setInputError('Describe the kind of film you are looking for.');
      inputRef.current?.focus();
      return;
    }

    setInputError(null);
    setFeedback(null);
    const controller = new AbortController();
    requestRef.current = controller;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, CLIENT_TIMEOUT_MS);
    setElapsedSeconds(0);
    setIsRunning(true);
    announce('Asking the AI…');

    let outcome: InterpretOutcome;
    try {
      outcome = toOutcome(await interpretQuery(sentence, controller.signal));
    } catch (error) {
      // Cancelled by the user (cancel() has already reset the panel) or by leaving the page.
      if (controller.signal.aborted && !timedOut) return;
      outcome = timedOut ? { kind: 'fallback', notice: 'ai_timeout' } : errorToOutcome(error);
    } finally {
      clearTimeout(timeout);
    }
    requestRef.current = null;
    setIsRunning(false);
    apply(outcome, sentence);
  }

  function cancel() {
    requestRef.current?.abort();
    requestRef.current = null;
    setIsRunning(false);
    announce('Cancelled. Nothing was changed.');
    inputRef.current?.focus();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void ask(query);
  }

  const isBusy = isRunning || isWaiting;
  const describedBy = [examplesId, inputError ? errorId : null].filter(Boolean).join(' ');

  return (
    <form
      role="search"
      aria-label="Ask AI"
      noValidate
      onSubmit={handleSubmit}
      className="grid gap-3 rounded-lg border border-border bg-card p-4"
    >
      <Label htmlFor={inputId}>Describe the film you are in the mood for</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          ref={inputRef}
          id={inputId}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && isRunning) cancel();
          }}
          maxLength={QUERY_MAX_LENGTH}
          placeholder="For example: 90s science fiction under two hours"
          autoComplete="off"
          enterKeyHint="search"
          aria-invalid={inputError ? true : undefined}
          aria-describedby={describedBy}
          className="sm:flex-1"
        />
        <div className="flex gap-2">
          {/* aria-disabled keeps the button focusable while it waits; ask() ignores presses. */}
          <Button
            type="submit"
            aria-disabled={isBusy || undefined}
            className="flex-1 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 sm:flex-none"
          >
            <Sparkles aria-hidden />
            Ask AI
          </Button>
          {isRunning && (
            <Button type="button" variant="outline" onClick={cancel}>
              Cancel
            </Button>
          )}
        </div>
      </div>

      {inputError && (
        <p id={errorId} className="text-sm font-medium text-destructive">
          {inputError}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span id={examplesId} className="text-muted-foreground">
          Try an example:
        </span>
        <ul aria-labelledby={examplesId} className="flex flex-wrap gap-2">
          {EXAMPLE_PROMPTS.map((example) => (
            <li key={example}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-disabled={isBusy || undefined}
                className="h-auto min-h-8 py-1 whitespace-normal aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
                onClick={() => {
                  if (!isBusy) setQuery(example);
                  void ask(example);
                }}
              >
                {example}
              </Button>
            </li>
          ))}
        </ul>
      </div>

      {isRunning && (
        <p className="flex items-center gap-2 text-sm">
          <LoaderCircle className="size-4 text-primary motion-safe:animate-spin" aria-hidden />
          {elapsedSeconds < SLOW_AFTER_SECONDS
            ? 'Asking the AI…'
            : `Still thinking… this can take up to a minute. ${formatSeconds(elapsedSeconds)} so far.`}
        </p>
      )}

      {isWaiting && (
        <p className="text-sm">
          You have asked several times in a short while. You can ask the AI again in{' '}
          <span className="font-medium tabular-nums">{formatSeconds(waitSeconds)}</span>.
        </p>
      )}

      {feedback && (
        <p
          className={cn(
            'rounded-md border-l-4 bg-muted px-3 py-2 text-sm',
            feedback.tone === 'error' ? 'border-l-destructive' : 'border-l-primary',
          )}
        >
          {feedback.text}
        </p>
      )}

      <LiveRegion message={message} />
    </form>
  );
}
