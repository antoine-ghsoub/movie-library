import { act, fireEvent, screen } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InterpretResult } from '@/api/types';
import { expectNoAxeViolations } from '@/test/axe';
import { testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import { describeAiNotice } from '../interpret';
import { AskAiPanel } from './AskAiPanel';

function renderPanel() {
  const onFilters = vi.fn();
  const onFallback = vi.fn();
  const result = renderWithProviders(<AskAiPanel onFilters={onFilters} onFallback={onFallback} />, {
    user: testUsers.member,
  });
  return { ...result, onFilters, onFallback };
}

/** Answers every interpret request with `answer`, and records the bodies sent. */
function answerWith(
  answer: () => InterpretResult | Response | Promise<InterpretResult | Response>,
) {
  const bodies: unknown[] = [];
  server.use(
    mockApi.post('/api/v1/search/interpret', async ({ body }) => {
      bodies.push(body);
      return answer();
    }),
  );
  return bodies;
}

/** A request that stays open until `release()`, as a slow model call does. */
function answerSlowly() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const state = { aborted: false };
  const bodies: unknown[] = [];
  server.use(
    mockApi.post('/api/v1/search/interpret', async ({ body, request }) => {
      bodies.push(body);
      await gate;
      state.aborted = request.signal.aborted;
      return aiAnswer;
    }),
  );
  return { bodies, state, release };
}

const aiAnswer: InterpretResult = {
  source: 'ai',
  notice: null,
  explanation: 'Science fiction from 1990 to 1999, at most 120 minutes.',
  filters: { genre: ['science-fiction'], yearFrom: 1990, yearTo: 1999, runtimeMax: 120 },
};

const input = () =>
  screen.getByRole('textbox', { name: 'Describe the film you are in the mood for' });
const askButton = () => screen.getByRole('button', { name: 'Ask AI' });
/** The panel's polite live region, without the no-break space that marks a repeat. */
const announced = () =>
  (document.querySelector('[role="status"][aria-live="polite"]')?.textContent ?? '').replace(
    /\u00a0$/,
    '',
  );

afterEach(() => {
  vi.useRealTimers();
});

describe('AskAiPanel outcomes', () => {
  it('applies the AI filters with the explanation', async () => {
    const bodies = answerWith(() => aiAnswer);
    const { userEvent: user, onFilters, onFallback } = renderPanel();

    await user.type(input(), '  90s sci-fi, under two hours ');
    await user.click(askButton());

    await vi.waitFor(() => expect(onFilters).toHaveBeenCalledTimes(1));
    expect(onFilters).toHaveBeenCalledWith(
      { q: '', genre: ['science-fiction'], yearFrom: 1990, yearTo: 1999, runtimeMax: 120 },
      'Science fiction from 1990 to 1999, at most 120 minutes.',
    );
    expect(bodies).toEqual([{ query: '90s sci-fi, under two hours' }]);
    expect(onFallback).not.toHaveBeenCalled();
    expect(announced()).toBe(
      'Filters applied: Science fiction from 1990 to 1999, at most 120 minutes.',
    );
  });

  it('applies rule-based filters from a fallback and says why in the panel', async () => {
    answerWith(() => ({
      source: 'fallback',
      notice: 'ai_busy',
      explanation: 'War, Drama.',
      filters: { genre: ['war', 'drama'] },
    }));
    const { userEvent: user, onFilters, onFallback } = renderPanel();

    await user.type(input(), 'war dramas');
    await user.click(askButton());

    const note = describeAiNotice('ai_busy', 'filters');
    expect(await screen.findByText(note, { selector: 'p' })).toBeInTheDocument();
    expect(note).toBe(
      'The AI service is busy right now, so these filters come from a simpler, rule-based reading of your sentence.',
    );
    expect(onFilters).toHaveBeenCalledWith({ q: '', genre: ['drama', 'war'] }, 'War, Drama.');
    expect(onFallback).not.toHaveBeenCalled();
    expect(announced()).toBe(note);
  });

  it('hands over to a text search when the fallback found no filters', async () => {
    answerWith(() => ({
      source: 'fallback',
      notice: 'ai_timeout',
      explanation: 'Searching for “something moody”.',
      filters: { q: 'something moody' },
    }));
    const { userEvent: user, onFilters, onFallback } = renderPanel();

    await user.type(input(), 'something moody');
    await user.click(askButton());

    await vi.waitFor(() => expect(onFallback).toHaveBeenCalledTimes(1));
    expect(onFallback.mock.calls[0]).toEqual(['something moody', 'ai_timeout']);
    expect(onFilters).not.toHaveBeenCalled();
    expect(announced()).toBe(describeAiNotice('ai_timeout'));
  });

  it.each([
    ['the network fails', () => HttpResponse.error()],
    ['the server fails', () => problem(503)],
    ['the server errors', () => problem(500)],
  ])('reports the AI as unavailable when %s', async (_label, failure) => {
    answerWith(failure);
    const { userEvent: user, onFilters, onFallback } = renderPanel();

    await user.type(input(), 'heist films');
    await user.click(askButton());

    await vi.waitFor(() => expect(onFallback).toHaveBeenCalledTimes(1));
    expect(onFallback.mock.calls[0]).toEqual(['heist films', 'ai_unavailable']);
    expect(onFilters).not.toHaveBeenCalled();
  });

  it('shows other errors in the panel and applies nothing', async () => {
    answerWith(() => problem(403, { detail: 'You do not have access to this.' }));
    const { userEvent: user, onFilters, onFallback } = renderPanel();

    await user.type(input(), 'heist films');
    await user.click(askButton());

    expect(
      await screen.findByText('You do not have access to this.', { selector: 'p' }),
    ).toBeInTheDocument();
    expect(onFilters).not.toHaveBeenCalled();
    expect(onFallback).not.toHaveBeenCalled();
    expect(askButton()).not.toHaveAttribute('aria-disabled');
  });

  it('waits out a rate limit with a countdown, then allows asking again', async () => {
    // Fake timers for this test only: the countdown runs on setTimeout. user-event and findBy*
    // wait on a setTimeout(0) that a non-Jest fake clock never fires, so this test uses
    // fireEvent, and vi.waitFor (which polls on real timers) inside act.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const bodies = answerWith(() => problem(429, { retryAfter: 30 }));
    const { onFilters, onFallback } = renderPanel();
    const countdown = () => screen.queryByText(/You can ask the AI again in/, { selector: 'p' });

    fireEvent.change(input(), { target: { value: 'space westerns' } });
    fireEvent.click(askButton());
    await act(() => vi.waitFor(() => expect(onFallback).toHaveBeenCalledTimes(1)));

    expect(onFallback).toHaveBeenCalledWith('space westerns', 'rate_limited', 30);
    expect(onFilters).not.toHaveBeenCalled();
    expect(countdown()).toHaveTextContent(
      'You have asked several times in a short while. You can ask the AI again in 30 seconds.',
    );
    expect(askButton()).toHaveAttribute('aria-disabled', 'true');

    // Pressing during the wait sends nothing and says how long is left.
    fireEvent.click(askButton());
    fireEvent.click(screen.getByRole('button', { name: 'Highly rated war dramas' }));
    expect(bodies).toHaveLength(1);
    expect(announced()).toBe('You can ask the AI again in 30 seconds.');
    expect(input()).toHaveValue('space westerns');

    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(countdown()).toHaveTextContent('29 seconds');

    // Each second re-renders and arms the next timeout, so advance one second per act().
    for (let second = 28; second >= 0; second -= 1) {
      await act(() => vi.advanceTimersByTimeAsync(1000));
    }
    expect(countdown()).not.toBeInTheDocument();
    expect(announced()).toBe('You can ask the AI again.');
    expect(askButton()).not.toHaveAttribute('aria-disabled');

    fireEvent.click(askButton());
    await act(() => vi.waitFor(() => expect(bodies).toHaveLength(2)));
  });

  it('waits a minute after a rate limit without Retry-After', async () => {
    answerWith(() => problem(429));
    const { userEvent: user, onFallback } = renderPanel();

    await user.type(input(), 'space westerns');
    await user.click(askButton());

    expect(await screen.findByText('1 minute')).toBeInTheDocument();
    expect(onFallback.mock.calls[0]).toEqual(['space westerns', 'rate_limited']);
  });
});

describe('AskAiPanel while a request runs', () => {
  it('never sends a second request while one is running', async () => {
    const slow = answerSlowly();
    const { userEvent: user, onFilters } = renderPanel();

    await user.type(input(), 'heist films');
    await user.click(askButton());
    await vi.waitFor(() => expect(slow.bodies).toHaveLength(1));
    expect(askButton()).toHaveAttribute('aria-disabled', 'true');

    await user.click(askButton());
    await user.type(input(), '{Enter}');
    await user.click(screen.getByRole('button', { name: 'Highly rated war dramas' }));
    expect(input()).toHaveValue('heist films');

    slow.release();
    await vi.waitFor(() => expect(onFilters).toHaveBeenCalledTimes(1));
    expect(slow.bodies).toEqual([{ query: 'heist films' }]);
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });

  it('cancels with the Cancel button or Escape, and applies nothing', async () => {
    const slow = answerSlowly();
    const { userEvent: user, onFilters, onFallback } = renderPanel();

    await user.type(input(), 'heist films');
    await user.click(askButton());
    expect(screen.getByText('Asking the AI…', { selector: 'p' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(input()).toHaveFocus();
    expect(announced()).toBe('Cancelled. Nothing was changed.');
    expect(askButton()).not.toHaveAttribute('aria-disabled');

    // A new request can start at once; Escape cancels it too.
    await user.keyboard('{Enter}');
    await vi.waitFor(() => expect(slow.bodies).toHaveLength(2));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();

    slow.release();
    await vi.waitFor(() => expect(slow.state.aborted).toBe(true));
    expect(onFilters).not.toHaveBeenCalled();
    expect(onFallback).not.toHaveBeenCalled();
  });

  it('says that the answer can take a while after a few seconds', async () => {
    // Fake timers for this test only; see the rate-limit test for why it uses fireEvent.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const slow = answerSlowly();
    renderPanel();

    fireEvent.change(input(), { target: { value: 'heist films' } });
    fireEvent.click(askButton());
    expect(screen.getByText('Asking the AI…', { selector: 'p' })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(3000));

    expect(
      screen.getByText('Still thinking… this can take up to a minute. 3 seconds so far.'),
    ).toBeInTheDocument();
    expect(announced()).toBe('Still thinking. This can take up to a minute.');

    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByText(/5 seconds so far/)).toBeInTheDocument();
    slow.release();
  });
});

describe('AskAiPanel input', () => {
  it('asks for a sentence when the field is empty', async () => {
    const bodies = answerWith(() => aiAnswer);
    const { userEvent: user } = renderPanel();

    await user.type(input(), '   ');
    await user.click(askButton());

    expect(input()).toHaveFocus();
    expect(input()).toHaveAttribute('aria-invalid', 'true');
    expect(input()).toHaveAccessibleDescription(
      'Try an example: Describe the kind of film you are looking for.',
    );
    expect(bodies).toEqual([]);
  });

  it('asks with an example prompt in one click', async () => {
    const bodies = answerWith(() => aiAnswer);
    const { userEvent: user, onFilters } = renderPanel();

    await user.click(screen.getByRole('button', { name: '90s science fiction under two hours' }));

    expect(input()).toHaveValue('90s science fiction under two hours');
    await vi.waitFor(() => expect(onFilters).toHaveBeenCalledTimes(1));
    expect(bodies).toEqual([{ query: '90s science fiction under two hours' }]);
  });

  it('accepts at most 300 characters, the API limit', () => {
    renderPanel();
    expect(input()).toHaveAttribute('maxLength', '300');
  });

  it('has no axe violations, idle, running and with an error', async () => {
    const slow = answerSlowly();
    const { userEvent: user } = renderPanel();
    await expectNoAxeViolations();

    await user.click(askButton());
    await expectNoAxeViolations();

    await user.type(input(), 'heist films');
    await user.click(askButton());
    await screen.findByRole('button', { name: 'Cancel' });
    await expectNoAxeViolations();
    slow.release();
  });
});
