import axe, { type Result } from 'axe-core';
import { expect } from 'vitest';

interface AxeOptions {
  /** Extra rule ids to skip, e.g. a known false positive. Say why in the test. */
  disableRules?: string[];
  /** Check landmark rules ("all content inside landmarks"); on for whole pages only. */
  checkLandmarks?: boolean;
}

function describeViolations(violations: Result[]): string {
  return violations
    .map((violation) => {
      const nodes = violation.nodes.map((node) => `    ${node.target.join(' ')}`).join('\n');
      return `${violation.id} (${violation.impact}): ${violation.help}\n${nodes}`;
    })
    .join('\n\n');
}

/**
 * Runs axe-core on `container` and fails with a readable list of violations.
 * Colour contrast is off because jsdom does not compute styles; it is checked in the browser
 * end-to-end tests, and the token pairs were verified when they were chosen. Landmark rules
 * are off unless `checkLandmarks` is set, since a component rendered alone has no page around.
 */
export async function expectNoAxeViolations(
  container: Element = document.body,
  { disableRules = [], checkLandmarks = false }: AxeOptions = {},
) {
  const off = ['color-contrast', ...(checkLandmarks ? [] : ['region']), ...disableRules];
  const results = await axe.run(container, {
    rules: Object.fromEntries(off.map((id) => [id, { enabled: false }])),
  });
  expect(results.violations, describeViolations(results.violations)).toEqual([]);
}
