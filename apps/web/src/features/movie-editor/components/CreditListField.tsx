import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { flushSync } from 'react-dom';
import { useFieldArray, useFormContext, useFormState } from 'react-hook-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  addCreditButtonId,
  creditButtonId,
  fieldId,
  listErrorMessage,
  rowErrorMessage,
} from '../form-errors';
import type { CreditListName, MovieFormValues } from '../schema';
import { PeoplePicker } from './PeoplePicker';

interface CreditListFieldProps {
  name: CreditListName;
  /** Plural, for the legend: "Directors". */
  legend: string;
  /** Singular, for buttons and messages: "director". */
  singular: string;
  description: string;
  max: number;
  /** Reports a change to screen-reader users (the form's live region). */
  announce: (message: string) => void;
}

/**
 * An ordered list of people (directors or cast, in billing order). People are added with the
 * people picker, and moved or removed with buttons, so the order never depends on dragging.
 * After a move or removal, focus stays on the matching button and the change is announced.
 */
export function CreditListField({
  name,
  legend,
  singular,
  description,
  max,
  announce,
}: CreditListFieldProps) {
  const { control } = useFormContext<MovieFormValues>();
  const { fields, append, move, remove } = useFieldArray({ control, name });
  const { errors } = useFormState({ control, name });
  const listError = listErrorMessage(errors[name]);
  const descriptionId = `${fieldId(name)}-description`;
  const errorId = `${fieldId(name)}-error`;
  const countId = `${fieldId(name)}-count`;
  const isFull = fields.length >= max;

  function focus(id: string) {
    document.getElementById(id)?.focus();
  }

  function moveCredit(from: number, to: number) {
    const person = fields[from];
    if (!person) return;
    // Render the new order now, so the moved row's buttons can take focus straight away.
    flushSync(() => move(from, to));
    // Keep pressing the same button to keep moving; at either end, the other one is left.
    const direction = to < from ? 'up' : 'down';
    const atEnd = direction === 'up' ? to === 0 : to === fields.length - 1;
    focus(creditButtonId(name, to, atEnd ? (direction === 'up' ? 'down' : 'up') : direction));
    announce(`${person.name} moved to position ${to + 1} of ${fields.length}.`);
  }

  function removeCredit(index: number) {
    const person = fields[index];
    if (!person) return;
    flushSync(() => remove(index));
    const remaining = fields.length - 1;
    if (remaining === 0) focus(addCreditButtonId(name));
    else focus(creditButtonId(name, Math.min(index, remaining - 1), 'remove'));
    announce(`${person.name} removed from ${legend.toLowerCase()}.`);
  }

  return (
    <fieldset
      id={fieldId(name)}
      // Focusable from the error summary only.
      tabIndex={-1}
      aria-describedby={listError ? `${descriptionId} ${errorId}` : descriptionId}
      className="grid gap-3"
    >
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <p id={descriptionId} className="-mt-1 text-sm text-muted-foreground">
        {description}
      </p>

      {fields.length > 0 && (
        <ol className="grid gap-2">
          {fields.map((credit, index) => {
            const rowError = rowErrorMessage(errors[name], index);
            const rowErrorId = `${fieldId(name)}-${index}-error`;
            const describedBy = rowError ? rowErrorId : undefined;
            return (
              <li
                key={credit.id}
                className="grid gap-1 rounded-md border border-border bg-card px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <span className="w-5 text-sm text-muted-foreground tabular-nums" aria-hidden>
                    {index + 1}.
                  </span>
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <span className="break-words">{credit.name}</span>
                    {credit.personId === null && <Badge variant="outline">New person</Badge>}
                  </span>
                  <Button
                    id={creditButtonId(name, index, 'up')}
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Move ${credit.name} up`}
                    aria-describedby={describedBy}
                    disabled={index === 0}
                    onClick={() => moveCredit(index, index - 1)}
                  >
                    <ArrowUp aria-hidden />
                  </Button>
                  <Button
                    id={creditButtonId(name, index, 'down')}
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Move ${credit.name} down`}
                    aria-describedby={describedBy}
                    disabled={index === fields.length - 1}
                    onClick={() => moveCredit(index, index + 1)}
                  >
                    <ArrowDown aria-hidden />
                  </Button>
                  <Button
                    id={creditButtonId(name, index, 'remove')}
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${credit.name}`}
                    aria-describedby={describedBy}
                    onClick={() => removeCredit(index)}
                  >
                    <X aria-hidden />
                  </Button>
                </div>
                {rowError && (
                  <p id={rowErrorId} className="text-sm font-medium text-destructive">
                    {rowError}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <PeoplePicker
          triggerId={addCreditButtonId(name)}
          triggerLabel={`Add a ${singular}`}
          searchLabel={`Search for a ${singular} by name`}
          chosen={fields}
          disabled={isFull}
          describedBy={isFull ? countId : undefined}
          onPick={(credit) => {
            append(credit);
            announce(`${credit.name} added to ${legend.toLowerCase()}.`);
          }}
        />
        {isFull && (
          <span id={countId} className="text-sm text-muted-foreground">
            {max} of {max} {legend.toLowerCase()}: remove one to add another.
          </span>
        )}
      </div>

      {listError && (
        <p id={errorId} className="text-sm font-medium text-destructive">
          {listError}
        </p>
      )}
    </fieldset>
  );
}
