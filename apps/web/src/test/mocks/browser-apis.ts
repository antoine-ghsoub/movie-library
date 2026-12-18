/**
 * Browser APIs that jsdom lacks and Radix primitives call. Each stub does the least that lets
 * the component run; tests should not depend on their behaviour.
 */
export function installBrowserApiStubs() {
  // Radix measures elements (popper arrow, select) with ResizeObserver.
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  // Radix Select uses pointer capture and scrolls the selected option into view.
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};

  // ScrollRestoration scrolls the window on navigation.
  window.scrollTo = () => {};
}
