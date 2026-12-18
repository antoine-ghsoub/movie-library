import { useCallback, useState } from 'react';

interface LiveRegionProps {
  /** Text to announce. Changing it makes screen readers read the new text. */
  message: string;
  /** "assertive" interrupts the user: keep it for errors that block them. */
  politeness?: 'polite' | 'assertive';
}

/**
 * A visually hidden live region. Render it once, before anything needs announcing (a live
 * region that appears together with its text is often not read), then change `message`.
 * Use with `useAnnouncer`:
 *
 *   const { message, announce } = useAnnouncer();
 *   announce(`${total} films found`);
 *   <LiveRegion message={message} />
 */
export function LiveRegion({ message, politeness = 'polite' }: LiveRegionProps) {
  return (
    <div
      role={politeness === 'assertive' ? 'alert' : 'status'}
      aria-live={politeness}
      aria-atomic="true"
      className="sr-only"
    >
      {message}
    </div>
  );
}

export function useAnnouncer() {
  const [message, setMessage] = useState('');

  const announce = useCallback((text: string) => {
    // Repeating identical text is not a change, so screen readers would stay silent. A
    // trailing no-break space makes the second announcement differ without being heard.
    setMessage((previous) => (previous === text ? `${text}\u00a0` : text));
  }, []);

  return { message, announce };
}
