import { expect, test, type Page } from '@playwright/test';
import { Api, runSuffix } from '../fixtures/api';
import { ADMIN_URL, DEFAULT_MAIL_CONFIG_NAME } from '../fixtures/env';
import { loginAdmin, sidebarLink } from '../fixtures/ui';

// Rete di sicurezza del backoffice: ogni vista si apre senza errori e i flussi che attraversano piu'
// viste (dettaglio notifica, Duplica, filtri e wizard dopo Indietro) restano invariati.

const SETTINGS_TABS = ['personalizzazione', 'smtp', 'pec', 'app-io', 'pdnd', 'send', 'inad', 'anpr', 'protocollo', 'postalizzazione', 'firma-remota', 'external-api', 'oidc', 'motori'];

interface ViewCase {
  path: string;
  /** Testo di h2.bo-topbar-title (esatto). */
  topbar?: string;
  /** Vista senza titolo nella topbar: intestazione nel corpo pagina. */
  heading?: string;
}

const VIEWS: ViewCase[] = [
  { path: '/', topbar: 'Dashboard' },
  { path: '/campagne', topbar: 'Lista Campagne' },
  { path: '/campagne/nuova', topbar: 'Wizard Nuova Campagna' },
  { path: '/campagne/nuova/singolo', topbar: 'Wizard Invio Singolo' },
  { path: '/statistiche', topbar: 'Statistiche e Andamento' },
  { path: '/notifiche', topbar: 'Ricerca Notifiche' },
  { path: '/domicili/verifica', heading: 'Verifica Domicili Digitali' },
  { path: '/domicili/cerca', heading: 'Verifica Anagrafica' },
  { path: '/arricchimento', topbar: 'Arricchimento Tracciati' },
  { path: '/template', topbar: 'Template' },
  { path: '/audit', topbar: 'Registro Attività' },
  { path: '/aiuto', topbar: 'Guida' },
];

/** Errori console noti e legittimi nello stack E2E (nessuno finora): messaggio esatto o regex, con motivo. */
const CONSOLE_ERROR_ALLOWLIST: RegExp[] = [];

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (CONSOLE_ERROR_ALLOWLIST.some((re) => re.test(text))) return;
    errors.push(`console.error: ${text} @ ${msg.location().url}`);
  });
  return errors;
}

async function expectView(page: Page, v: ViewCase): Promise<void> {
  await page.goto(`${ADMIN_URL}${v.path}`);
  if (v.topbar) {
    await expect(page.locator('h2.bo-topbar-title'), v.path).toHaveText(v.topbar);
  } else {
    await expect(page.getByRole('heading', { name: v.heading!, level: 3 }), v.path).toBeVisible();
  }
  expect(new URL(page.url()).pathname, v.path).toBe(v.path);
  // Lascia chiudere le richieste iniziali della vista prima di contare gli errori.
  await page.waitForLoadState('networkidle');
}

test('ogni vista si apre senza errori (operatore)', async ({ page }) => {
  const errors = collectErrors(page);
  await loginAdmin(page, 'operator', 'operator');
  for (const v of VIEWS) await expectView(page, v);
  expect(errors).toEqual([]);
});

test('ogni vista si apre senza errori (admin, con tutte le schede di Impostazioni)', async ({ page }) => {
  const errors = collectErrors(page);
  await loginAdmin(page, 'admin', 'admin');
  for (const v of VIEWS) await expectView(page, v);
  for (const tab of SETTINGS_TABS) {
    const path = tab === 'personalizzazione' ? '/impostazioni' : `/impostazioni/${tab}`;
    await expectView(page, { path, topbar: 'Impostazioni di Sistema' });
  }
  expect(errors).toEqual([]);
});

test('Ricerca IUN SEND senza apiKey PN di ricerca: torna alla Dashboard', async ({ page }) => {
  const errors = collectErrors(page);
  await loginAdmin(page, 'operator', 'operator');
  await expect(sidebarLink(page, 'Ricerca IUN SEND')).toHaveCount(0);
  await page.goto(`${ADMIN_URL}/send/iun`);
  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Dashboard');
  await expect(page).toHaveURL(`${ADMIN_URL}/`);
  expect(errors).toEqual([]);
});

/** Campagna EMAIL lanciata con un destinatario fittizio (come citizen-pf-pg): cercabile per nome. */
async function launchedCampaign(name: string, suffix: string): Promise<string> {
  const api = await Api.login('operator', 'operator');
  const mailConfig = (await api.mailConfigs()).find((c) => c.name === DEFAULT_MAIL_CONFIG_NAME);
  expect(mailConfig, 'mail-config predefinita del globalSetup').toBeDefined();
  const campaign = await api.post<{ id: string }>('/admin/campaigns', {
    name,
    channelType: 'EMAIL',
    channelConfig: {
      mailConfigId: mailConfig!.id,
      subject: `Avviso ${suffix} per %%nominativo%%`,
      body: `<p>Gentile %%nominativo%%, comunicazione di prova ${suffix}.</p>`,
    },
  });
  const csv = ['codice_fiscale,full_name,email', `RSSMRA80A01H501U,ROSSI MARIO,rossi.${suffix}@e2e.test`].join('\n');
  const form = new FormData();
  form.append('file', new Blob([csv], { type: 'text/csv' }), `destinatari-${suffix}.csv`);
  const upload = await api.post<{ imported: number; message?: string }>(`/admin/campaigns/${campaign.id}/recipients/upload`, form);
  expect(upload, upload.message).toMatchObject({ imported: 1 });
  const launch = await api.post<{ launched: number; blocked?: boolean; message?: string }>(`/admin/campaigns/${campaign.id}/launch`, {});
  expect(launch.blocked, launch.message).toBeFalsy();
  return campaign.id;
}

test('dettaglio notifica da Ricerca Notifiche', async ({ page }) => {
  const suffix = runSuffix();
  const name = `E2E Notifica ${suffix}`;
  await launchedCampaign(name, suffix);

  const errors = collectErrors(page);
  await loginAdmin(page, 'operator', 'operator');
  await sidebarLink(page, 'Ricerca Notifiche').click();
  await page.getByLabel('Campagna', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Cerca', exact: true }).click();

  const row = page.locator('tbody tr').filter({ hasText: name });
  await expect(row).toHaveCount(1);
  await row.locator('td').first().click();

  const overlay = page.locator('.modal.show');
  await expect(overlay).toBeVisible();
  await expect(overlay.locator('.nd-who')).toHaveText('ROSSI MARIO');
  await page.keyboard.press('Escape');
  await expect(overlay).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Duplica dalla Lista apre il wizard precompilato', async ({ page }) => {
  const name = `E2E Duplica ${runSuffix()}`;
  const api = await Api.login('operator', 'operator');
  await api.post('/admin/campaigns', { name, channelType: 'EMAIL' });

  await loginAdmin(page, 'operator', 'operator');
  await sidebarLink(page, 'Lista Campagne').click();
  await page.getByPlaceholder('Cerca per nome o ID…').fill(name);
  const row = page.locator('tr[data-campaign-id]').filter({ hasText: name });
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: 'Duplica' }).click();

  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Wizard Nuova Campagna');
  await expect(page.getByPlaceholder('Es: Avviso TARI 2026')).toHaveValue(`${name} (Copia)`);
  expect(new URL(page.url()).pathname).toBe('/campagne/nuova');
});

test('i filtri di Lista Campagne e Registro Attività sopravvivono a Indietro', async ({ page }) => {
  const name = `E2E Filtri ${runSuffix()}`;
  const api = await Api.login('operator', 'operator');
  const campaign = await api.post<{ id: string }>('/admin/campaigns', { name, channelType: 'EMAIL' });

  await loginAdmin(page, 'operator', 'operator');

  // Lista Campagne: ricerca -> dettaglio -> Indietro.
  await sidebarLink(page, 'Lista Campagne').click();
  const search = page.getByPlaceholder('Cerca per nome o ID…');
  await search.fill(name);
  const row = page.locator(`tr[data-campaign-id="${campaign.id}"]`);
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.locator('h2.bo-topbar-title')).toContainText(name);
  expect(new URL(page.url()).pathname).toBe(`/campagne/${campaign.id}`);
  await page.goBack();
  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Lista Campagne');
  await expect(search).toHaveValue(name);
  await expect(row).toBeVisible();

  // Registro Attività: ricerca -> link campagna -> Indietro.
  await sidebarLink(page, 'Registro Attività').click();
  const auditSearch = page.getByPlaceholder('Cerca per operatore o campagna...');
  await auditSearch.fill(name);
  const link = page.locator('tbody').getByRole('link', { name }).first();
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.locator('h2.bo-topbar-title')).toContainText(name);
  await page.goBack();
  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Registro Attività');
  await expect(auditSearch).toHaveValue(name);
  await expect(link).toBeVisible();
});

test('wizard non salvato dopo Indietro conserva il nome', async ({ page }) => {
  const name = `E2E Wizard ${runSuffix()}`;
  await loginAdmin(page, 'operator', 'operator');
  await sidebarLink(page, 'Invio Massivo').click();
  const field = page.getByPlaceholder('Es: Avviso TARI 2026');
  await field.fill(name);

  await sidebarLink(page, 'Statistiche').click();
  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Statistiche e Andamento');
  await page.goBack();

  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Wizard Nuova Campagna');
  await expect(field).toHaveValue(name);
});
