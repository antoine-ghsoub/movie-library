import { useId, useState, type KeyboardEvent } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface RangeBounds {
  min: number;
  max: number;
}

interface RangeFilterProps {
  legend: string;
  /** Visible labels of the two fields, e.g. "From" and "To". */
  labels: [from: string, to: string];
  /** Completes each field's name for screen readers: "From" + " year". */
  srSuffix: string;
  from: number | undefined;
  to: number | undefined;
  /** What the API accepts; anything else shows an error instead of being applied. */
  bounds: RangeBounds;
  /** Hints from the catalog, e.g. its first and latest year. */
  placeholders?: [from: number | null | undefined, to: number | null | undefined];
  onChange: (from: number | undefined, to: number | undefined) => void;
}

type ParsedBound = { valid: true; value: number | undefined } | { valid: false };

/** An empty field means "no limit"; otherwise digits only, within the bounds. */
function parseBound(text: string, { min, max }: RangeBounds): ParsedBound {
  const trimmed = text.trim();
  if (trimmed === '') return { valid: true, value: undefined };
  if (!/^\d{1,4}$/.test(trimmed)) return { valid: false };
  const value = Number(trimmed);
  return value >= min && value <= max ? { valid: true, value } : { valid: false };
}

function asText(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}

/**
 * Two number fields for a range. A change applies when a field loses focus or on Enter, not on
 * every keystroke (each change is a history entry). A reversed range is swapped by the filter
 * rules, and the fields then show the swapped values.
 */
export function RangeFilter({
  legend,
  labels,
  srSuffix,
  from,
  to,
  bounds,
  placeholders = [undefined, undefined],
  onChange,
}: RangeFilterProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const [fromDraft, setFromDraft] = useState(asText(from));
  const [toDraft, setToDraft] = useState(asText(to));
  const [showError, setShowError] = useState(false);

  // Show the applied values again when the URL changes (Back, a removed chip, a swapped range).
  const [synced, setSynced] = useState({ from, to });
  if (synced.from !== from || synced.to !== to) {
    setSynced({ from, to });
    setFromDraft(asText(from));
    setToDraft(asText(to));
    setShowError(false);
  }

  const parsedFrom = parseBound(fromDraft, bounds);
  const parsedTo = parseBound(toDraft, bounds);
  const fields = [
    {
      key: 'from',
      label: labels[0],
      draft: fromDraft,
      setDraft: setFromDraft,
      valid: parsedFrom.valid,
      placeholder: placeholders[0],
    },
    {
      key: 'to',
      label: labels[1],
      draft: toDraft,
      setDraft: setToDraft,
      valid: parsedTo.valid,
      placeholder: placeholders[1],
    },
  ];

  function apply() {
    if (!parsedFrom.valid || !parsedTo.valid) {
      setShowError(true);
      return;
    }
    setShowError(false);
    if (parsedFrom.value !== from || parsedTo.value !== to) {
      onChange(parsedFrom.value, parsedTo.value);
    }
  }

  function applyOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    apply();
  }

  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-semibold">{legend}</legend>
      <div className="grid grid-cols-2 gap-3">
        {fields.map((field) => {
          const inputId = `${id}-${field.key}`;
          const invalid = showError && !field.valid;
          return (
            <div key={field.key} className="grid gap-1.5">
              <Label htmlFor={inputId} className="font-normal text-muted-foreground">
                {/* The space stays outside the span: names are trimmed per element. */}
                {field.label} <span className="sr-only">{srSuffix}</span>
              </Label>
              <Input
                id={inputId}
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                value={field.draft}
                placeholder={field.placeholder == null ? undefined : String(field.placeholder)}
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? errorId : undefined}
                onChange={(event) => field.setDraft(event.target.value)}
                onBlur={apply}
                onKeyDown={applyOnEnter}
                className="tnum"
              />
            </div>
          );
        })}
      </div>
      {showError && (
        <p id={errorId} className="text-sm text-destructive">
          Enter whole numbers from {bounds.min} to {bounds.max}, or leave the field empty.
        </p>
      )}
    </fieldset>
  );
}
