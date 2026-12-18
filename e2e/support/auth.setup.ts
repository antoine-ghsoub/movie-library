import { demoCredentials, type Role } from './api';
import { storageStatePath } from './env';
import { expect, test as setup } from './fixtures';

/**
 * Signs each demo role in once through the real sign-in form and saves the browser state (the
 * `sid` cookie) for the specs: `test.use({ storageState: storageStatePath('member') })`.
 *
 * Only read-only specs use these shared accounts; a spec that changes data signs a fresh member
 * in with the `memberPage` fixture instead.
 */
const ROLES: Record<Role, string> = {
  member: 'Demo Member',
  editor: 'Demo Editor',
  admin: 'Demo Admin',
};

for (const [role, displayName] of Object.entries(ROLES) as [Role, string][]) {
  setup(`sign in as ${role}`, async ({ page, request }) => {
    const credentials = await demoCredentials(request, role);
    await page.goto('/login?next=/about');
    const form = page.getByRole('region', { name: 'With your e-mail address' });
    await form.getByRole('textbox', { name: 'E-mail address' }).fill(credentials.email);
    await form.getByRole('textbox', { name: 'Password' }).fill(credentials.password);
    await form.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole('button', { name: `${displayName}, account menu` })).toBeVisible();
    await page.context().storageState({ path: storageStatePath(role) });
  });
}
