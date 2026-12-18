import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from './credential-rules';

type LengthState = 'empty' | 'short' | 'ok' | 'long';

function lengthState(length: number): LengthState {
  if (length === 0) return 'empty';
  if (length < MIN_PASSWORD_LENGTH) return 'short';
  if (length > MAX_PASSWORD_LENGTH) return 'long';
  return 'ok';
}

const STATE_TEXT: Record<LengthState, string> = {
  empty: '',
  short: `Needs at least ${MIN_PASSWORD_LENGTH} characters.`,
  ok: 'Long enough.',
  long: `Too long: at most ${MAX_PASSWORD_LENGTH} characters.`,
};

/**
 * Counts the characters of a new password against the server's length rule. It says nothing
 * about strength: a length is all the server checks, and a meter would suggest otherwise.
 * Screen readers hear only the changes of state, not every keystroke.
 */
export function PasswordLengthHint({ length }: { length: number }) {
  const state = lengthState(length);
  const characters = length === 1 ? 'character' : 'characters';

  return (
    <>
      <p aria-hidden className="tnum text-sm text-muted-foreground" data-state={state}>
        {length} {characters}
        {state !== 'empty' && ` · ${STATE_TEXT[state]}`}
      </p>
      <span role="status" className="sr-only">
        {STATE_TEXT[state]}
      </span>
    </>
  );
}
