/**
 * window.matchMedia for jsdom (which has none), driven by a small set of media features that a
 * test can change: viewport width, colour scheme and reduced motion. Lists with listeners are
 * notified when a change flips their result, like in a browser.
 *
 *   setMediaFeatures({ width: 360 });            // phone layout
 *   setMediaFeatures({ colorScheme: 'light' });  // system switches to light
 */
export interface MediaFeatures {
  /** Viewport width in CSS pixels. */
  width: number;
  colorScheme: 'light' | 'dark';
  reducedMotion: boolean;
}

const DEFAULT_FEATURES: MediaFeatures = { width: 1280, colorScheme: 'dark', reducedMotion: false };

let features: MediaFeatures = { ...DEFAULT_FEATURES };

function toPixels(value: string): number {
  const number = Number.parseFloat(value);
  return value.endsWith('em') ? number * 16 : number;
}

function matchesFeature(expression: string): boolean {
  const match = /^\(\s*([a-z-]+)\s*:\s*([^)]+?)\s*\)$/.exec(expression.trim());
  if (!match) return false;
  const [, name, value = ''] = match;
  switch (name) {
    case 'min-width':
      return features.width >= toPixels(value);
    case 'max-width':
      return features.width <= toPixels(value);
    case 'prefers-color-scheme':
      return value === features.colorScheme;
    case 'prefers-reduced-motion':
      return (value === 'reduce') === features.reducedMotion;
    default:
      return false;
  }
}

/** Supports comma-separated alternatives of `(feature: value) and (feature: value)`. */
function evaluate(query: string): boolean {
  return query
    .split(',')
    .some((alternative) => alternative.split(/\s+and\s+/).every(matchesFeature));
}

type ChangeListener = (event: MediaQueryListEvent) => void;

class MockMediaQueryList extends EventTarget {
  readonly media: string;
  onchange: ChangeListener | null = null;
  private lastMatches: boolean;

  constructor(media: string) {
    super();
    this.media = media;
    this.lastMatches = evaluate(media);
  }

  get matches() {
    return evaluate(this.media);
  }

  // Deprecated aliases that some libraries still call.
  addListener(listener: ChangeListener) {
    this.addEventListener('change', listener as EventListener);
  }

  removeListener(listener: ChangeListener) {
    this.removeEventListener('change', listener as EventListener);
  }

  override addEventListener(...args: Parameters<EventTarget['addEventListener']>) {
    liveLists.add(this);
    super.addEventListener(...args);
  }

  /** Fires "change" if the result flipped since the last check. */
  notifyIfChanged() {
    const matches = this.matches;
    if (matches === this.lastMatches) return;
    this.lastMatches = matches;
    const event = Object.assign(new Event('change'), { matches, media: this.media });
    this.onchange?.(event as MediaQueryListEvent);
    this.dispatchEvent(event);
  }
}

const liveLists = new Set<MockMediaQueryList>();

export function installMatchMedia() {
  window.matchMedia = (query: string) => new MockMediaQueryList(query) as unknown as MediaQueryList;
}

export function setMediaFeatures(changes: Partial<MediaFeatures>) {
  features = { ...features, ...changes };
  for (const list of liveLists) list.notifyIfChanged();
}

export function resetMediaFeatures() {
  features = { ...DEFAULT_FEATURES };
  liveLists.clear();
}
