import { act } from '@testing-library/react';

/**
 * IntersectionObserver for jsdom (which has none). Nothing intersects on its own; a test says
 * when an element scrolls into view:
 *
 *   await screen.findByRole('button', { name: 'Load more' });
 *   triggerIntersection();                 // every observed element is now visible
 *   triggerIntersection(element, false);   // one element leaves the viewport
 */
class MockIntersectionObserver {
  readonly root = null;
  readonly rootMargin: string;
  readonly thresholds: readonly number[];
  private readonly callback: IntersectionObserverCallback;
  readonly targets = new Set<Element>();

  constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
    this.callback = callback;
    this.rootMargin = options.rootMargin ?? '0px';
    const threshold = options.threshold ?? 0;
    this.thresholds = Array.isArray(threshold) ? threshold : [threshold];
    observers.add(this);
  }

  observe(target: Element) {
    this.targets.add(target);
  }

  unobserve(target: Element) {
    this.targets.delete(target);
  }

  disconnect() {
    this.targets.clear();
    observers.delete(this);
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  /** Calls the observer's callback as the browser would. */
  report(targets: Element[], isIntersecting: boolean) {
    const entries = targets.map((target) => {
      const rect = target.getBoundingClientRect();
      return {
        target,
        isIntersecting,
        intersectionRatio: isIntersecting ? 1 : 0,
        boundingClientRect: rect,
        intersectionRect: isIntersecting ? rect : new DOMRect(),
        rootBounds: null,
        time: performance.now(),
      } as IntersectionObserverEntry;
    });
    this.callback(entries, this as unknown as IntersectionObserver);
  }
}

const observers = new Set<MockIntersectionObserver>();

export function installIntersectionObserver() {
  window.IntersectionObserver =
    MockIntersectionObserver as unknown as typeof window.IntersectionObserver;
}

/** Reports `target` (or every observed element) as entering, or leaving, the viewport. */
export function triggerIntersection(target?: Element, isIntersecting = true) {
  act(() => {
    for (const observer of [...observers]) {
      const targets = target
        ? [...observer.targets].filter((observed) => observed === target)
        : [...observer.targets];
      if (targets.length > 0) observer.report(targets, isIntersecting);
    }
  });
}

/** Number of elements currently observed, e.g. to check a sentinel was cleaned up. */
export function observedElementCount(): number {
  let count = 0;
  for (const observer of observers) count += observer.targets.size;
  return count;
}

export function resetIntersectionObservers() {
  observers.clear();
}
