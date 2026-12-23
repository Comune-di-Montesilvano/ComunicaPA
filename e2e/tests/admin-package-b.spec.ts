import { expect, test } from '../fixtures/test';
import { Api, runSuffix } from '../fixtures/api';
import { ADMIN_URL } from '../fixtures/env';
import { loginAdmin, sidebarLink } from '../fixtures/ui';

// Pacchetto B del backoffice: riepilogo "Cosa succede al lancio" con la stima del costo e
// ricerca che ignora gli accenti. Dati solo fittizi.

test('riepilogo al lancio: bozza POSTAL senza storico -> "Stima non disponibile"', async ({ page }) => {
  const suffix = runSuffix();
  const name = `E2E Stima ${suffix}`;
  // POSTAL: lo sceglie sempre l'admin (l'operatore solo con il permesso posta).
  const api = await Api.login('admin', 'admin');

  // Stack E2E vuoto: nessun invio costato negli ultimi 6 mesi, quindi meno di 20 campioni.
  const estimate = await api.get<{ estimate: unknown; reason?: string }>(
    '/admin/campaigns/estimates/cost?channel=POSTAL&product=Raccomandata&domestic=1&foreign=0',
  );
  expect(estimate).toEqual({ estimate: null, reason: 'few-samples' });

  // Bozza POSTAL salvata al passo 6 con il suo CSV, come la lascia il wizard.
  const csvName = `destinatari-${suffix}.csv`;
  const campaign = await api.post<{ id: string }>('/admin/campaigns', {
    name,
    channelType: 'POSTAL',
    channelConfig: {
      postalServiceType: 'Raccomandata',
      wizStep: 6,
      wizCsvFilename: csvName,
      wizCsvHasHeaders: true,
      csvMapping: { codice_fiscale: 'codice_fiscale', full_name: 'full_name', full_name_2: '', email: '', pec: '', subject: '', externalId: '' },
      physicalAddressConfig: {
        enabled: true,
        addressColumn: 'indirizzo',
        municipalityColumn: 'comune',
        zipColumn: 'cap',
        provinceColumn: 'provincia',
        countryColumn: '',
      },
    },
  });
  const csv = ['codice_fiscale,full_name,indirizzo,comune,cap,provincia', 'RSSMRA80A01H501U,ROSSI MARIO,VIA ROMA 1,ROMA,00100,RM'].join('\n');
  const form = new FormData();
  form.append('file', new Blob([csv], { type: 'text/csv' }), csvName);
  await api.post(`/admin/campaigns/${campaign.id}/recipients/draft-csv`, form);

  await loginAdmin(page, 'admin', 'admin');
  await page.goto(`${ADMIN_URL}/campagne/${campaign.id}/bozza`);
  const card = page.getByRole('region', { name: 'Cosa succede al lancio' });
  await expect(card).toBeVisible();
  await expect(card.getByText('Destinatari validi', { exact: true }).locator('xpath=following-sibling::div[1]')).toHaveText('1');
  await expect(card).toContainText('Stima non disponibile: pochi invii simili negli ultimi 6 mesi');
  // La stima non blocca il lancio: il bottone resta disponibile.
  await expect(page.getByRole('button', { name: 'Conferma ed Avvia Campagna' })).toBeEnabled();
});

test('ricerca senza accenti trova destinatario e campagna con accento', async ({ page }) => {
  const suffix = runSuffix();
  const name = `E2E Perché ${suffix}`;
  const api = await Api.login('operator', 'operator');
  const campaign = await api.post<{ id: string }>('/admin/campaigns', { name, channelType: 'EMAIL' });
  const csv = ['codice_fiscale,full_name,email', `RSSMRA80A01H501U,NICOLÒ ROSSI,nicolo.${suffix}@e2e.test`].join('\n');
  const form = new FormData();
  form.append('file', new Blob([csv], { type: 'text/csv' }), `destinatari-${suffix}.csv`);
  const upload = await api.post<{ imported: number; message?: string }>(`/admin/campaigns/${campaign.id}/recipients/upload`, form);
  expect(upload, upload.message).toMatchObject({ imported: 1 });

  await loginAdmin(page, 'operator', 'operator');
  await sidebarLink(page, 'Ricerca Notifiche').click();
  // Ne' "Nicolo" ne' "Perche" contengono l'accento della parola salvata.
  await page.getByLabel('Ricerca', { exact: true }).fill('nicolo rossi');
  await page.getByLabel('Campagna', { exact: true }).fill(`perche ${suffix}`);
  await page.getByRole('button', { name: 'Cerca', exact: true }).click();

  const row = page.locator('tbody tr').filter({ hasText: name });
  await expect(row).toHaveCount(1);
  await expect(row.getByText('NICOLÒ ROSSI', { exact: true })).toBeVisible();
});
