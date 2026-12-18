import { useId } from 'react';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

/** Radix Select cannot hold an empty value, so "no filter" has a value of its own. */
const ANY = '__any__';

interface FilterSelectProps {
  label: string;
  /** The current value; undefined means no filter. */
  value: string | undefined;
  /** The "no filter" choice, e.g. "All roles". */
  anyLabel: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string | undefined) => void;
}

/** A labelled select for one list filter; picking a value applies it at once. */
export function FilterSelect({ label, value, anyLabel, options, onChange }: FilterSelectProps) {
  const id = useId();
  // A value from a hand-edited URL that is not in the list still shows as selected.
  const choices =
    value !== undefined && !options.some((option) => option.value === value)
      ? [...options, { value, label: value }]
      : options;

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={value ?? ANY}
        onValueChange={(next) => onChange(next === ANY ? undefined : next)}
      >
        <SelectTrigger id={id} className="w-full sm:w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>{anyLabel}</SelectItem>
          {choices.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
