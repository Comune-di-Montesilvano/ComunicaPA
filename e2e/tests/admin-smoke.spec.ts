import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixtures/test';
import { Api, ApiError, runSuffix } from '../fixtures/api';
import { ADMIN_URL, DEFAULT_MAIL_CONFIG_NAME } from '../fixtures/env';
import { loginAdmin, sidebarLink } from '../fixtures/ui';

// Rete di sicurezza del backoffice: ogni vista si apre senza errori e i flussi che attraversano piu'
// viste (dettaglio notifica, Duplica, filtri e wizard dopo Indietro) restano invariati.

const SETTINGS_TABS: Array<[string, string]> = [
  ['personalizzazione', "Personalizzazione dell'Ente"],
  ['smtp', 'Mail Server (SMTP) - Configurazione'],
  ['pec', 'PEC Server - Configurazione'],
  ['app-io', 'Configurazione Servizi App IO'],
  ['pdnd', 'Client PDND (Piattaforma Digitale Nazionale Dati)'],
  ['send', 'Integrazione SEND (Digital Delivery)'],
  ['inad', 'Integrazione INAD (Indice Nazionale Domicili Digitali)'],
  ['anpr', 'Integrazione ANPR (C002 - Comunicazione, C019 - Esistenza in Vita)'],
  ['protocollo', 'Connettore Protocollo Informatico'],
  ['postalizzazione', 'Postalizzazione Cartacea Istituzionale'],
  ['firma-remota', 'Firma remota Aruba - Firma allegati SEND'],
  ['external-api', 'API Esterne — Caricamento Puntuale'],
  ['oidc', 'SPID / CIE (OIDC) - Autenticazione Cittadini'],
  ['motori', 'Motori di Invio — Stato Code BullMQ'],
];

interface ViewCase {
  path: string;
  /** Testo di h2.bo-topbar-title (esatto); assente nelle viste senza titolo in topbar. */
  topbar?: string;
  /** Elemento del corpo vista, visibile solo se la vista e' stata disegnata davvero. */
  body: (page: Page) => Locator;
}

const heading = (name: string | RegExp, level?: number) => (page: Page): Locator =>
  page.getByRole('heading', { name, ...(level ? { level } : {}) });

const VIEWS: ViewCase[] = [
  { path: '/', topbar: 'Dashboard', body: heading('Campagne recenti', 3) },
  { path: '/campagne', topbar: 'Lista Campagne', body: heading('Lista Campagne', 3) },
  { path: '/campagne/nuova', topbar: 'Wizard Nuova Campagna', body: heading(/^Passo 1: Dettagli della Campagna/, 4) },
  { path: '/campagne/nuova/singolo', topbar: 'Wizard Invio Singolo', body: heading(/^Passo 1: Dettagli & Destinatario/, 4) },
  { path: '/statistiche', topbar: 'Statistiche e Andamento', body: heading('Invii e download per mese', 3) },
  { path: '/notifiche', topbar: 'Ricerca Notifiche', body: heading('Ricerca Notifiche', 3) },
  { path: '/domicili/verifica', body: heading('Verifica Domicili Digitali', 3) },
  { path: '/domicili/cerca', body: heading('Verifica Anagrafica', 3) },
  { path: '/arricchimento', topbar: 'Arricchimento Tracciati', body: heading('Nuovo arricchimento', 3) },
  { path: '/template', topbar: 'Template', body: heading('Template', 3) },
  { path: '/audit', topbar: 'Registro Attività', body: heading('Registro Attività', 3) },
  { path: '/aiuto', topbar: 'Guida', body: heading(/Cos.è e chi lo usa/) },
];

/**
 * Errori console noti e legittimi (regex sul testo "<messaggio> @ <url>"), con motivo.
 * Il dettaglio di una campagna non nata da un arricchimento Maggioli riceve 400 da
 * maggioli-export-summary: comportamento attuale del prodotto, il frontend lo ignora.
 */
const CONSOLE_ERROR_ALLOWLIST: RegExp[] = [/status of 400 .* @ \S+\/campaigns\/[0-9a-f-]{36}\/maggioli-export-summary$/];

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = `${msg.text()} @ ${msg.location().url}`;
    if (CONSOLE_ERROR_ALLOWLIST.some((re) => re.test(text))) return;
    errors.push(`console.error: ${text}`);
  });
  return errors;
}

/** Vista aperta davvero: titolo, indirizzo, elemento del corpo e nessun fallback dell'ErrorBoundary. */
async function expectView(page: Page, v: ViewCase): Promise<void> {
  await page.goto(`${ADMIN_URL}${v.path}`);
  if (v.topbar) await expect(page.locator('h2.bo-topbar-title'), v.path).toHaveText(v.topbar);
  await expect(v.body(page), `corpo di ${v.path}`).toBeVisible();
  await expect(page.getByText('Si è verificato un errore. Ricarica la pagina.'), v.path).toHaveCount(0);
  expect(new URL(page.url()).pathname, v.path).toBe(v.path);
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
  for (const [tab, title] of SETTINGS_TABS) {
    const path = tab === 'personalizzazione' ? '/impostazioni' : `/impostazioni/${tab}`;
    await expectView(page, { path, topbar: 'Impostazioni di Sistema', body: heading(title, 3) });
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
  await row.getByText('ROSSI MARIO', { exact: true }).click();

  // Finestra ModalShell (role=dialog): si chiude con Esc dopo l'uscita animata
  const overlay = page.getByRole('dialog');
  await expect(overlay).toBeVisible();
  await expect(overlay.locator('.nd-who')).toContainText('ROSSI MARIO');
  await page.keyboard.press('Escape');
  await expect(overlay).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Duplica dalla Lista apre il wizard precompilato', async ({ page }) => {
  const errors = collectErrors(page);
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
  expect(errors).toEqual([]);
});

test('Elimina: il doppio clic arma soltanto, il clic dopo la pausa conferma', async ({ page }) => {
  const errors = collectErrors(page);
  const name = `E2E Conferma ${runSuffix()}`;
  const api = await Api.login('operator', 'operator');
  const campaign = await api.post<{ id: string }>('/admin/campaigns', { name, channelType: 'EMAIL' });

  await loginAdmin(page, 'operator', 'operator');
  await sidebarLink(page, 'Lista Campagne').click();
  await page.getByPlaceholder('Cerca per nome o ID…').fill(name);
  const row = page.locator(`tr[data-campaign-id="${campaign.id}"]`);
  await expect(row).toBeVisible();

  // Doppio clic veloce: il primo arma, il secondo cade nella pausa e viene ignorato
  await row.getByRole('button', { name: 'Elimina', exact: true }).dblclick();
  const armed = row.getByRole('button', { name: "Confermi l'eliminazione?" });
  await expect(armed).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: `Eliminare definitivamente la campagna "${name}"` })).toBeVisible();
  expect(await api.campaignStatus(campaign.id)).toBe('draft');

  // Dopo la pausa (600 ms) il clic sullo stesso bottone conferma
  await page.waitForTimeout(700);
  await expect(armed).toBeVisible();
  expect(await api.campaignStatus(campaign.id)).toBe('draft');
  await armed.click();
  await expect(row).toHaveCount(0);
  // Eliminata = 404 esplicito; qualunque altro errore (rete, 5xx, 401) resta visibile nel messaggio.
  await expect
    .poll(() =>
      api.campaignStatus(campaign.id).then(
        (status) => `presente (${status})`,
        (err: unknown) => (err instanceof ApiError && err.status === 404 ? 'eliminata' : `errore: ${String(err)}`),
      ),
    )
    .toBe('eliminata');
  expect(errors).toEqual([]);
});

test('i filtri di Lista Campagne e Registro Attività sopravvivono a Indietro', async ({ page }) => {
  const errors = collectErrors(page);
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
  const link = page.locator('tbody').getByRole('link', { name });
  await expect(link).toHaveCount(1);
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.locator('h2.bo-topbar-title')).toContainText(name);
  await page.goBack();
  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Registro Attività');
  await expect(auditSearch).toHaveValue(name);
  await expect(link).toBeVisible();
  expect(errors).toEqual([]);
});

test('wizard non salvato dopo Indietro conserva il nome', async ({ page }) => {
  const errors = collectErrors(page);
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
  expect(errors).toEqual([]);
});

test('Verifica Anagrafica: il codice fiscale sopravvive a Indietro e si azzera entrando dal menu', async ({ page }) => {
  const errors = collectErrors(page);
  await loginAdmin(page, 'operator', 'operator');
  await sidebarLink(page, 'Verifica Anagrafica').click();
  const cf = page.getByPlaceholder('CF persona fisica o CF persona giuridica');
  await cf.fill('RSSMRA80A01H501U');

  await sidebarLink(page, 'Statistiche').click();
  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Statistiche e Andamento');
  await page.goBack();
  await expect(cf).toHaveValue('RSSMRA80A01H501U');

  // Entrando con un clic sul menu (azione, non Indietro) il modulo riparte vuoto.
  await sidebarLink(page, 'Statistiche').click();
  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Statistiche e Andamento');
  await sidebarLink(page, 'Verifica Anagrafica').click();
  await expect(cf).toHaveValue('');
  expect(errors).toEqual([]);
});

test('Ricerca Notifiche: i filtri sopravvivono a Indietro e al ritorno dal menu', async ({ page }) => {
  const errors = collectErrors(page);
  const suffix = runSuffix();
  await loginAdmin(page, 'operator', 'operator');
  await sidebarLink(page, 'Ricerca Notifiche').click();
  const query = page.getByLabel('Ricerca', { exact: true });
  const campaign = page.getByLabel('Campagna', { exact: true });
  await query.fill(`CF-${suffix}`);
  await campaign.fill(`Camp-${suffix}`);

  await sidebarLink(page, 'Statistiche').click();
  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Statistiche e Andamento');
  await page.goBack();
  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Ricerca Notifiche');
  await expect(query).toHaveValue(`CF-${suffix}`);
  await expect(campaign).toHaveValue(`Camp-${suffix}`);

  // Oggi anche rientrando dal menu i filtri restano (navigate non li azzera).
  await sidebarLink(page, 'Statistiche').click();
  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Statistiche e Andamento');
  await sidebarLink(page, 'Ricerca Notifiche').click();
  await expect(query).toHaveValue(`CF-${suffix}`);
  await expect(campaign).toHaveValue(`Camp-${suffix}`);
  expect(errors).toEqual([]);
});

test('i filtri di Lista Campagne e Registro Attività restano anche rientrando dal menu', async ({ page }) => {
  const errors = collectErrors(page);
  const suffix = runSuffix();
  await loginAdmin(page, 'operator', 'operator');

  await sidebarLink(page, 'Lista Campagne').click();
  const search = page.getByPlaceholder('Cerca per nome o ID…');
  await search.fill(`Lista-${suffix}`);
  await sidebarLink(page, 'Registro Attività').click();
  const auditSearch = page.getByPlaceholder('Cerca per operatore o campagna...');
  await auditSearch.fill(`Audit-${suffix}`);

  // navigate azzera solo pagina del registro e modulo Verifica Anagrafica, non le ricerche.
  await sidebarLink(page, 'Lista Campagne').click();
  await expect(search).toHaveValue(`Lista-${suffix}`);
  await sidebarLink(page, 'Registro Attività').click();
  await expect(auditSearch).toHaveValue(`Audit-${suffix}`);
  expect(errors).toEqual([]);
});

test('modifica non salvata di Impostazioni non cambia la sidebar', async ({ page }) => {
  const errors = collectErrors(page);
  const api = await Api.login('admin', 'admin');
  const { settings } = await api.get<{ settings: Record<string, unknown> }>('/admin/settings');
  const saved = String(settings['brand.name'] ?? '');
  const draft = `E2E Ente non salvato ${runSuffix()}`;

  // Impostazioni caricate dal login: un fill prima della risposta verrebbe sovrascritto.
  const settingsLoaded = page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname.endsWith('/admin/settings'));
  await loginAdmin(page, 'admin', 'admin');
  await settingsLoaded;
  const brandTitle = page.locator('.bo-sidebar-brand-title');
  await expect(brandTitle).toHaveText(saved);

  await sidebarLink(page, 'Impostazioni').click();
  await expect(page.getByRole('heading', { name: "Personalizzazione dell'Ente", level: 3 })).toBeVisible();
  const entityName = page.getByLabel("Nome dell'Amministrazione Pubblica");
  await expect(entityName).toHaveValue(saved);
  await entityName.fill(draft);
  await expect(brandTitle).toHaveText(saved);

  // Niente Salva: lo stack E2E e' condiviso tra gli scenari.
  await sidebarLink(page, 'Statistiche').click();
  await expect(page.locator('h2.bo-topbar-title')).toHaveText('Statistiche e Andamento');
  await expect(brandTitle).toHaveText(saved);
  expect(errors).toEqual([]);
});
