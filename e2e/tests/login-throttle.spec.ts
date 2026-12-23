import { expect, test } from '../fixtures/test';
import { Api, ApiError, runSuffix } from '../fixtures/api';
import { ADMIN_URL } from '../fixtures/env';
import { loginAdmin } from '../fixtures/ui';

test('dieci login falliti bloccano quell\'utente e solo quello', async ({ page }) => {
  // Utente casuale: il contatore dura 15 minuti e non deve toccare admin/operator.
  const username = `blocco-${runSuffix()}`;
  for (let i = 0; i < 10; i++) {
    const err = await Api.login(username, 'errata').catch((e: unknown) => e);
    expect((err as ApiError).status).toBe(401);
  }

  await page.goto(ADMIN_URL);
  await page.getByLabel('Utente (sAMAccountName)').fill(username);
  await page.getByLabel('Password AD/LDAP').fill('errata');
  const response = page.waitForResponse((r) => r.url().endsWith('/admin/auth/login'));
  await page.getByRole('button', { name: 'Accedi con Active Directory' }).click();
  const res = await response;
  expect(res.status()).toBe(429);
  expect(Number(res.headers()['retry-after'])).toBeGreaterThan(0);
  await expect(page.getByText(/Troppi tentativi falliti\. Riprova tra \d+ minut[oi]\./)).toBeVisible();

  await loginAdmin(page, 'admin', 'admin');
});
