import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADMIN_URL } from '../fixtures/env';
import { loginAdmin, sidebarLink } from '../fixtures/ui';

// Tema del backoffice: scelta dalla topbar, applicata prima del primo paint al ricaricamento
// (public/theme-init.js), anteprime del cittadino sempre chiare, Automatico che segue il sistema.

const themeSwitch = (page: Page): Locator => page.getByRole('radiogroup', { name: 'Tema' });
const themeRadio = (page: Page, name: string): Locator => themeSwitch(page).getByRole('radio', { name, exact: true });
const html = (page: Page): Locator => page.locator('html');

test('Scuro dalla topbar: resta al ricaricamento senza lampo, anteprima del template chiara', async ({ page }) => {
  // Tema letto al DOMContentLoaded, prima che il bundle React lo possa applicare.
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      (window as unknown as { __themeAtDcl?: string }).__themeAtDcl = document.documentElement.dataset['theme'];
    });
  });
  await page.goto(ADMIN_URL);
  await expect(themeSwitch(page), 'selettore anche nella pagina di login').toBeVisible();

  await loginAdmin(page, 'operator', 'operator');
  await themeRadio(page, 'Scuro').click();
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  await expect(themeRadio(page, 'Scuro')).toHaveAttribute('aria-checked', 'true');

  await page.reload();
  await expect(page.locator('nav.bo-nav')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __themeAtDcl?: string }).__themeAtDcl)).toBe('dark');
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');

  // L'anteprima di ciò che riceve il cittadino resta su fondo bianco anche in scuro.
  await sidebarLink(page, 'Template').click();
  await page.getByRole('button', { name: 'Nuovo Template Mail/PEC' }).click();
  const preview = page.locator('.bo-citizen-preview').first();
  await expect(preview).toBeVisible();
  await expect(preview).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
});

test('Automatico segue il sistema mentre la pagina è aperta, Chiaro no', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await loginAdmin(page, 'operator', 'operator');
  await expect(themeRadio(page, 'Automatico (come il computer)')).toHaveAttribute('aria-checked', 'true');
  await expect(html(page)).toHaveAttribute('data-theme', 'light');

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html(page)).toHaveAttribute('data-theme', 'light');

  await themeRadio(page, 'Chiaro').click();
  await expect(themeRadio(page, 'Chiaro')).toHaveAttribute('aria-checked', 'true');
  await page.emulateMedia({ colorScheme: 'dark' });
  // Media già cambiata e due frame dopo l'evento di cambio: il tema forzato non si muove.
  expect(
    await page.evaluate(
      () =>
        new Promise<[boolean, string | undefined]>((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() =>
              resolve([window.matchMedia('(prefers-color-scheme: dark)').matches, document.documentElement.dataset['theme']]),
            ),
          ),
        ),
    ),
  ).toEqual([true, 'light']);

  // Di nuovo Automatico con il sistema scuro: passa subito a scuro.
  await themeRadio(page, 'Automatico (come il computer)').click();
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
});
