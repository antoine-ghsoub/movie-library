import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { PEOPLE_QUERY_MAX, peopleSearchQueryOptions } from '../api';
import { MOVIE_LIMITS, type CreditFormValue } from '../schema';
import { useDebouncedValue } from '../use-debounced-value';

/** Wait this long after the last keystroke before searching. */
const SEARCH_DELAY_MS = 250;

interface PeoplePickerProps {
  /** Id of the button that opens the picker (the form links list errors to it). */
  triggerId: string;
  /** Button text, e.g. "Add a director". */
  triggerLabel: string;
  /** Accessible name of the search box, e.g. "Search for a director". */
  searchLabel: string;
  /** People already in the list: they are not offered again. */
  chosen: readonly CreditFormValue[];
  disabled?: boolean;
  /** Ids of text that describes the button, such as "3 of 3 directors". */
  describedBy?: string;
  onPick: (credit: CreditFormValue) => void;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Finds a person for a credit list: a button that opens a search box (a cmdk combobox in a
 * popover) listing people from GET /people?q=. When nobody matches, the typed name can be added
 * as a new person; the API reuses a person with exactly that name or creates one.
 *
 * Keyboard: the search box has focus when the picker opens; Up and Down move through the
 * suggestions, Enter picks one, Escape closes the picker and returns focus to the button.
 */
export function PeoplePicker({
  triggerId,
  triggerLabel,
  searchLabel,
  chosen,
  disabled = false,
  describedBy,
  onPick,
}: PeoplePickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const name = search.trim();
  const query = useDebouncedValue(name.slice(0, PEOPLE_QUERY_MAX), SEARCH_DELAY_MS);

  const people = useQuery({
    ...peopleSearchQueryOptions(query),
    enabled: open && query !== '',
    // Keep the last answer on screen while the next one loads, instead of an empty list.
    placeholderData: keepPreviousData,
  });

  const chosenIds = new Set(chosen.map((credit) => credit.personId));
  const results = query === '' ? [] : (people.data?.items ?? []);
  const suggestions = results.filter((person) => !chosenIds.has(person.id));
  const isWaiting = name !== '' && (name.slice(0, PEOPLE_QUERY_MAX) !== query || people.isFetching);
  const alreadyChosen = chosen.find((credit) => sameName(credit.name, name));
  const canAddNew =
    name !== '' &&
    name.length <= MOVIE_LIMITS.personNameMax &&
    !alreadyChosen &&
    !results.some((person) => sameName(person.name, name));

  function pick(credit: CreditFormValue) {
    onPick(credit);
    setOpen(false);
    setSearch('');
  }

  let status: string;
  if (name === '') status = 'Type a name to search the catalog.';
  else if (alreadyChosen) status = `${alreadyChosen.name} is already in this list.`;
  else if (name.length > MOVIE_LIMITS.personNameMax)
    status = `A name can have at most ${MOVIE_LIMITS.personNameMax} characters.`;
  else if (isWaiting) status = 'Searching…';
  else if (people.isError) status = 'The search failed. You can still add the name as typed.';
  else if (suggestions.length === 0) status = 'Nobody in the catalog matches.';
  else
    status = suggestions.length === 1 ? '1 person found.' : `${suggestions.length} people found.`;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch('');
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={triggerId}
          variant="outline"
          size="sm"
          disabled={disabled}
          aria-describedby={describedBy}
        >
          <Plus aria-hidden />
          {triggerLabel}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={triggerLabel}
        className="w-[min(22rem,calc(100vw-2rem))] p-0"
      >
        <Command shouldFilter={false} label={searchLabel}>
          <CommandInput
            value={search}
            onValueChange={setSearch}
            placeholder="Type a name…"
            maxLength={MOVIE_LIMITS.personNameMax}
          />
          <p role="status" className="px-3 pt-2 text-xs text-muted-foreground">
            {status}
          </p>
          <CommandList label="Suggestions" aria-busy={isWaiting || undefined}>
            {suggestions.length > 0 && (
              <CommandGroup heading="In the catalog">
                {suggestions.map((person) => (
                  <CommandItem
                    key={person.id}
                    value={`person-${person.id}`}
                    onSelect={() => pick({ personId: person.id, name: person.name })}
                  >
                    {person.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {canAddNew && (
              <CommandGroup heading="Not in the catalog yet?">
                <CommandItem value={`new:${name}`} onSelect={() => pick({ personId: null, name })}>
                  <UserPlus aria-hidden />
                  Add “{name}” as a new person
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
