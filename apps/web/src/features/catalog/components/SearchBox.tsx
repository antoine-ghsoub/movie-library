import { Search, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** Pause after the last keystroke before the search runs. */
export const SEARCH_DEBOUNCE_MS = 300;
/** The API's limit for `q`. */
const MAX_QUERY_LENGTH = 200;

interface SearchBoxProps {
  /** The search in the URL. */
  value: string;
  /** Runs the search; called after a pause in typing, on Enter and on clear. */
  onSearch: (q: string) => void;
}

/** The catalog's text search: title, original title, overview, directors and cast. */
export function SearchBox({ value, onSearch }: SearchBoxProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value);
  // The search this box last asked for (trimmed, as the URL stores it).
  const [sent, setSent] = useState(value);

  // Follow the URL when it changes from elsewhere (Back, a removed filter, Ask AI). When it
  // merely catches up with our own request, leave the field alone: the user may have typed on
  // in the meantime, and "alien " must keep its trailing space.
  const [syncedValue, setSyncedValue] = useState(value);
  if (value !== syncedValue) {
    setSyncedValue(value);
    if (value !== sent) {
      setDraft(value);
      setSent(value);
    }
  }

  const search = useCallback(
    (text: string) => {
      setSent(text.trim());
      onSearch(text);
    },
    [onSearch],
  );

  useEffect(() => {
    if (draft.trim() === sent) return;
    const timer = window.setTimeout(() => search(draft), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, sent, search]);

  function clear() {
    setDraft('');
    search('');
    inputRef.current?.focus();
  }

  return (
    <form
      role="search"
      aria-label="Catalog"
      className="relative"
      onSubmit={(event) => {
        event.preventDefault();
        search(draft);
      }}
    >
      <label htmlFor={inputId} className="sr-only">
        Search films
      </label>
      <Search
        className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <Input
        ref={inputRef}
        id={inputId}
        type="search"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder="Title, director or cast"
        maxLength={MAX_QUERY_LENGTH}
        autoComplete="off"
        enterKeyHint="search"
        // The browser's own clear button would duplicate ours.
        className="h-11 pr-12 pl-10 [&::-webkit-search-cancel-button]:appearance-none"
      />
      {draft && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="absolute top-1/2 right-1.5 -translate-y-1/2"
          aria-label="Clear search"
          onClick={clear}
        >
          <X aria-hidden />
        </Button>
      )}
    </form>
  );
}
