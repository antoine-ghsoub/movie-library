import { LockOpen } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

/**
 * Permanent warning for the sign-in and registration pages: the demo server has no HTTPS, so
 * passwords travel in clear text. It cannot be dismissed. role="note" rather than "alert": it is
 * part of the page, not news, and is read in order with the form.
 */
export function HttpNotice({ className }: { className?: string }) {
  return (
    <Alert role="note" className={className}>
      <LockOpen aria-hidden />
      <AlertTitle>Unencrypted connection</AlertTitle>
      <AlertDescription>
        <p>
          This demo runs over plain HTTP. Use the demo passwords or a throwaway one, never a real
          password.
        </p>
      </AlertDescription>
    </Alert>
  );
}
