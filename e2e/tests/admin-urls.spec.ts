import { expect, test } from '@playwright/test';
import { Api, runSuffix } from '../fixtures/api';
import { ADMIN_URL, DEFAULT_MAIL_CONFIG_NAME } from '../fixtures/env';
import { loginAdmin, sidebarLink } from '../fixtures/ui';

// Ogni vista del backoffice ha il suo indirizzo (History API): refresh, link diretti e Indietro.

test('refresh sul dettaglio campagna resta sul dettaglio', async ({ page }) => {
  const campaignName = `E2E Url ${runSuffix()}`;
  const api = await Api.login('operator', 'operator');
  const campaign = await api.post<{ id: string }>('/admin/campaigns', {
    name: campaignName,
    channelType: 'EMAIL',
  });

  await loginAdmin(page, 'operator', 'operator');
  await page.goto(`${ADMIN_URL}/campagne/${campaign.id}`);
  await expect(page.locator('h2.bo-topbar-title')).toContainText(campaignName);

  await page.reload();
  await expect(page.locator('h2.bo-topbar-title')).toContainText(campaignName);
  expect(new URL(page.url()).pathname).toBe(`/campagne/${campaign.id}`);
});

test('link diretto da sloggato: login poi vista richiesta', async ({ page }) => {
  await page.goto(`${ADMIN_URL}/statistiche`);
  await page.getByLabel('Utente (sAMAccountName)').fill('operator');
  await page.getByLabel('Password AD/LDAP').fill('operator');
  await page.getByRole('button', { name: 'Accedi con Active Directory' }).click();

  await expect(page.locator('nav.bo-nav')).toBeVisible();
  await expect(page.locator('h2.bo-topbar-title')).toContainText('Statistiche e Andamento');
  expect(new URL(page.url()).pathname).toBe('/statistiche');
});

test('Indietro dopo il lancio non riapre il wizard', async ({ page }) => {
  const suffix = runSuffix();
  const campaignName = `E2E Back ${suffix}`;
  const csv = ['codice_fiscale,full_name,email', `RSSMRA80A01H501U,ROSSI MARIO,rossi.${suffix}@e2e.test`].join('\n');

  await loginAdmin(page, 'operator', 'operator');
  await sidebarLink(page, 'Invio Massivo').click();

  await page.getByPlaceholder('Es: Avviso TARI 2026').fill(campaignName);
  await expect(page.locator('select').first()).toHaveValue('EMAIL');
  const sender = page.getByPlaceholder('-- Seleziona Configurazione Mittente --');
  await sender.click();
  await sender.fill(DEFAULT_MAIL_CONFIG_NAME);
  await sender.press('Enter');
  await expect(sender).toHaveValue(new RegExp(`^${DEFAULT_MAIL_CONFIG_NAME}`));
  await page.locator('select').filter({ has: page.locator('option[value="exclusive"]') }).selectOption('none');
  await page.getByRole('button', { name: 'Avanti', exact: true }).first().click();

  await page.locator('input[type=file]').setInputFiles({
    name: `destinatari-${suffix}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  });
  await expect(page.getByText('(1 righe rilevate)')).toBeVisible();
  await page.getByRole('button', { name: 'Avanti', exact: true }).first().click();

  await expect(page.getByText('Tutti i 1 record sono formalmente corretti')).toBeVisible();
  await page.getByRole('button', { name: 'Procedi a Template' }).first().click();

  await page.getByPlaceholder('Es: Avviso Scadenza TARI 2026 - %%nominativo%%').fill(`Avviso ${suffix} per %%nominativo%%`);
  await page.locator('.ProseMirror').click();
  await page.keyboard.type(`Gentile %%nominativo%%, comunicazione di prova ${suffix}.`);
  await page.getByRole('button', { name: 'Riepilogo' }).first().click();

  await expect(page.getByText('Passo 5: Upload Allegati', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Avanti', exact: true }).first().click();

  const dialog = page.waitForEvent('dialog');
  await page.getByRole('button', { name: 'Conferma ed Avvia Campagna' }).first().click();
  const alert = await dialog;
  expect(alert.message()).toContain('avviata con successo');
  await alert.accept();

  // Dopo il lancio il wizard esce con replace verso la Dashboard: la cronologia e' ['/', '/'].
  await expect(page).toHaveURL(`${ADMIN_URL}/`);
  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Dashboard');
  await page.goBack();
  await expect(page).toHaveURL(`${ADMIN_URL}/`);
  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Dashboard');
  const { pathname } = new URL(page.url());
  expect(pathname).not.toBe('/campagne/nuova');
  expect(pathname).not.toMatch(/\/bozza$/);
  await expect(page.getByPlaceholder('Es: Avviso TARI 2026')).toHaveCount(0);
});
