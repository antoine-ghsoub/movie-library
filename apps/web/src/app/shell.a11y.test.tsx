import { screen } from '@testing-library/react';
import { describe, it } from 'vitest';
import { expectNoAxeViolations } from '@/test/axe';
import { testUsers } from '@/test/fixtures';
import { setMediaFeatures } from '@/test/mocks/match-media';
import { renderApp } from '@/test/render';

describe('app shell accessibility', () => {
  it.each([
    ['anonymous, desktop, dark', null, 1280, 'dark'],
    ['admin, desktop, light', testUsers.admin, 1280, 'light'],
    ['member, phone, dark', testUsers.member, 360, 'dark'],
  ] as const)('has no axe violations: %s', async (_case, user, width, colorScheme) => {
    setMediaFeatures({ width, colorScheme });
    renderApp({ route: '/about', user });
    await screen.findByRole('heading', { level: 1, name: 'About Movie Library' });

    await expectNoAxeViolations(document.body, { checkLandmarks: true });
  });

  it('has no axe violations on the 403 page', async () => {
    renderApp({ route: '/admin', user: testUsers.member });
    await screen.findByRole('heading', { level: 1, name: 'Staff only beyond this point' });

    await expectNoAxeViolations(document.body, { checkLandmarks: true });
  });

  it('has no axe violations with the account menu and the mobile menu open', async () => {
    const desktop = renderApp({ user: testUsers.editor });
    await desktop.userEvent.click(
      await screen.findByRole('button', { name: 'Eddie Editor, account menu' }),
    );
    await screen.findByRole('menu');
    await expectNoAxeViolations(document.body);
    desktop.unmount();

    setMediaFeatures({ width: 360 });
    const phone = renderApp({ user: testUsers.editor });
    await phone.userEvent.click(await screen.findByRole('button', { name: 'Menu' }));
    await screen.findByRole('dialog', { name: 'Menu' });
    await expectNoAxeViolations(document.body);
    // Two full renders of the catalog page and two axe runs over it: slow under parallel load.
  }, 15_000);
});
