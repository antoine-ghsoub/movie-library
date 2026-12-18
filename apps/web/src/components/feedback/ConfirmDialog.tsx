import { useState, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { buttonVariants } from '@/components/ui/button';

interface ConfirmDialogProps {
  /** The button that opens the dialog. Focus returns to it when the dialog closes. */
  trigger: ReactElement;
  title: string;
  description: ReactNode;
  /** Name the action ("Delete film"), not "OK". */
  confirmLabel: string;
  cancelLabel?: string;
  /** Styles the confirm button as destructive. */
  destructive?: boolean;
  /**
   * Runs on confirm. If it returns a promise the dialog stays open, with its buttons disabled,
   * until the promise settles; it closes on success and stays open on failure (show the error
   * with a toast from the caller).
   */
  onConfirm: () => void | Promise<unknown>;
}

/**
 * Asks before an action that is hard to undo. Built on the alert dialog, so focus moves into
 * the dialog (to Cancel, the safe choice) and back to the trigger afterwards. If the action
 * removes the trigger from the page (deleting the item), move focus somewhere sensible yourself.
 */
export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
}: ConfirmDialogProps) {
  const [open, setOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);

  async function handleConfirm(event: MouseEvent<HTMLButtonElement>) {
    // Keep the dialog open until the action has finished.
    event.preventDefault();
    setIsPending(true);
    try {
      await onConfirm();
      setOpen(false);
    } catch {
      // The caller reports the failure; leave the dialog open so the user can retry or cancel.
    } finally {
      setIsPending(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            className={destructive ? buttonVariants({ variant: 'destructive' }) : undefined}
            disabled={isPending}
            onClick={handleConfirm}
          >
            {isPending ? 'Working…' : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
