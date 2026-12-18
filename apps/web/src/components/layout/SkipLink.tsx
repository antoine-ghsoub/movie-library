/** First focusable element on every page: jumps past the header to the main content. */
export function SkipLink() {
  return (
    <a
      href="#main"
      className="fixed top-2 left-2 z-[60] -translate-y-[200%] rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-overlay focus:translate-y-0"
    >
      Skip to main content
    </a>
  );
}
