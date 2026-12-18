/* global window, document */
// Applies the saved theme, or the system one, before the first paint so the page never flashes
// the wrong colours. index.html loads this as a blocking classic script in <head>; it is a file
// rather than inline code so a strict Content-Security-Policy (script-src 'self') allows it.
// Keep the storage key and class in sync with src/lib/theme.ts.
(function () {
  var dark;
  try {
    var saved = window.localStorage.getItem('movielib-theme');
    dark =
      saved === 'dark' ||
      (saved !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  } catch {
    // Storage can be blocked by privacy settings: fall back to the dark-first default.
    dark = true;
  }
  var root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
})();
