import { Download, RotateCcw } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { describeApiError } from '@/api';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatTime } from '@/features/admin/format';
import { useDownloadExport, useResetDemo } from '@/features/admin/queries';

/** What the reset does, from the server's SeedService.resetDemoData. */
const RESET_EFFECTS = {
  restored: 'The film catalog, people and genres, and the demo ratings, reviews and watchlists.',
  removed:
    'Every rating, review and watchlist entry made since, every account that is neither an admin nor a demo account, and every session but yours.',
  kept: 'Admin accounts, the demo accounts and their passwords, and the audit log.',
} as const;

export const RESET_CONFIRMATION = 'RESET';

function ResetEffects() {
  return (
    <dl className="grid gap-2 text-sm">
      <div>
        <dt className="font-medium">Deleted</dt>
        <dd className="text-muted-foreground">{RESET_EFFECTS.removed}</dd>
      </div>
      <div>
        <dt className="font-medium">Restored from the seed data</dt>
        <dd className="text-muted-foreground">{RESET_EFFECTS.restored}</dd>
      </div>
      <div>
        <dt className="font-medium">Kept</dt>
        <dd className="text-muted-foreground">{RESET_EFFECTS.kept}</dd>
      </div>
    </dl>
  );
}

function ExportCard() {
  const download = useDownloadExport();

  return (
    <section
      aria-labelledby="export-heading"
      className="grid content-start gap-3 rounded-xl border border-border bg-card p-4"
    >
      <h4 id="export-heading" className="font-semibold">
        Export the catalog
      </h4>
      <p className="text-sm text-muted-foreground">
        One JSON file with films, people, genres, ratings, reviews and watchlists. E-mail addresses,
        password hashes, sessions and the audit log are left out.
      </p>
      <div>
        <Button
          variant="outline"
          aria-disabled={download.isPending}
          onClick={() => {
            if (download.isPending) return;
            download.mutate(undefined, {
              onSuccess: (fileName) =>
                toast.success('Export ready', { description: `Saved as ${fileName}.` }),
              onError: (error) =>
                toast.error('The export did not download', {
                  description: describeApiError(error),
                }),
            });
          }}
        >
          <Download aria-hidden />
          {download.isPending ? 'Preparing the export…' : 'Download export'}
        </Button>
      </div>
    </section>
  );
}

function ResetDialog({ onDone }: { onDone: (at: number) => void }) {
  const reset = useResetDemo();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;

  function changeOpen(next: boolean) {
    if (reset.isPending) return;
    setOpen(next);
    if (!next) {
      setTyped('');
      setMismatch(false);
      reset.reset();
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (reset.isPending) return;
    // Exactly the word, in capitals: a deliberate act, not a reflex.
    if (typed.trim() !== RESET_CONFIRMATION) {
      setMismatch(true);
      inputRef.current?.focus();
      return;
    }
    setMismatch(false);
    reset.mutate(undefined, {
      onSuccess: () => {
        setOpen(false);
        setTyped('');
        onDone(Date.now());
        toast.success('Demo data reset', {
          description: 'The catalog and demo activity are back to their starting point.',
        });
      },
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={changeOpen}>
      <AlertDialogTrigger asChild>
        <Button variant="destructive">
          <RotateCcw aria-hidden />
          Reset demo data
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <AlertDialogHeader>
            <AlertDialogTitle>Reset the demo data?</AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone. Download an export first if you want to keep anything.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ResetEffects />
          <div className="grid gap-2">
            <Label htmlFor={inputId}>Type {RESET_CONFIRMATION} to confirm</Label>
            <Input
              ref={inputRef}
              id={inputId}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-invalid={mismatch}
              aria-describedby={mismatch ? `${hintId} ${errorId}` : hintId}
            />
            <p id={hintId} className="text-sm text-muted-foreground">
              In capital letters.
            </p>
            {mismatch && (
              <p id={errorId} className="text-sm font-medium text-destructive">
                Type {RESET_CONFIRMATION} exactly to reset the demo data.
              </p>
            )}
          </div>
          {reset.isError && (
            <Alert variant="destructive">
              <AlertTitle>The demo data was not reset</AlertTitle>
              <AlertDescription>{describeApiError(reset.error)}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel type="button" disabled={reset.isPending}>
              Cancel
            </AlertDialogCancel>
            <Button type="submit" variant="destructive" aria-disabled={reset.isPending}>
              {reset.isPending ? 'Resetting…' : 'Reset demo data'}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ResetCard() {
  const [resetAt, setResetAt] = useState<number | null>(null);

  return (
    <section
      aria-labelledby="reset-heading"
      className="grid content-start gap-3 rounded-xl border border-border bg-card p-4"
    >
      <h4 id="reset-heading" className="font-semibold">
        Reset the demo data
      </h4>
      <p className="text-sm text-muted-foreground">
        Puts the catalog and the demo accounts&rsquo; activity back to how they started, for the
        next visitor.
      </p>
      <div>
        <ResetDialog onDone={setResetAt} />
      </div>
      {/* Mounted empty, so the summary is announced when it appears. */}
      <div role="status">
        {resetAt !== null && (
          <Alert role="none">
            <AlertTitle>Demo data reset at {formatTime(resetAt)}</AlertTitle>
            <AlertDescription>
              <ResetEffects />
              <p className="mt-2 text-sm">The stats on this page now show the restored data.</p>
            </AlertDescription>
          </Alert>
        )}
      </div>
    </section>
  );
}

/** Admin maintenance: the JSON export and the demo data reset. */
export function MaintenancePanel() {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <ExportCard />
      <ResetCard />
    </div>
  );
}
