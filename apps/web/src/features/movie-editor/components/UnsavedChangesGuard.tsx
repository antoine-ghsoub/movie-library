import { useEffect, type RefObject } from 'react';
import { useBlocker } from 'react-router';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { buttonVariants } from '@/components/ui/button';

interface UnsavedChangesGuardProps {
  /** The form has changes that are not saved. */
  isDirty: boolean;
  /**
   * Set to true just before navigating away after a successful save. A ref, because the router
   * checks the blocker during that navigation, before React has re-rendered with the saved state.
   */
  allowLeavingRef: RefObject<boolean>;
}

/**
 * Asks before leaving a form with unsaved changes: a dialog for links and Back inside the app
 * (React Router's useBlocker), and the browser's own prompt for reloading or closing the tab.
 */
export function UnsavedChangesGuard({ isDirty, allowLeavingRef }: UnsavedChangesGuardProps) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty &&
      !allowLeavingRef.current &&
      // Only leaving the page loses the form; a changed hash or query does not.
      currentLocation.pathname !== nextLocation.pathname,
  );

  useEffect(() => {
    if (!isDirty) return;
    function warn(event: BeforeUnloadEvent) {
      // Browsers show their own wording; preventDefault asks for it, returnValue is the same
      // request for older browsers.
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty]);

  const isBlocked = blocker.state === 'blocked';

  return (
    <AlertDialog
      open={isBlocked}
      onOpenChange={(open) => {
        if (!open && blocker.state === 'blocked') blocker.reset();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>
            Your changes to this film have not been saved. If you leave now, they are lost.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep editing</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: 'destructive' })}
            onClick={(event) => {
              // Not the dialog's own close, which would reset the blocker: proceeding closes it.
              event.preventDefault();
              if (blocker.state === 'blocked') blocker.proceed();
            }}
          >
            Leave without saving
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
