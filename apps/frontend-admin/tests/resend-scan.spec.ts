import { describe, it, expect } from 'vitest';
import resendViewSource from '../src/components/resend-scan/ResendScanView.tsx?raw';
import {
  RESEND_OUTCOME_META,
  RESEND_OUTCOMES,
  buildResendFilters,
  formatResendAddress,
  isResendDecisionAllowed,
  resendDecisionsEditable,
  resendItemsVisible,
  createLatestGate,
  splitResendJobs,
  resendExportCsvPath,
  resendOutcomeBadgeClass,
  RESEND_JOB_STATUS_LABELS,
  type ResendScanJobView,
} from '../src/resend-scan';

describe('buildResendFilters', () => {
  it('omette i campi vuoti e fa il trim della ricerca', () => {
    expect(
      buildResendFilters({ search: '  rossi ', status: '', deliveryStatus: 'NonConsegnato', postalDeliveryStatus: '', tags: [], hasDownload: '', downloadChannels: '', resent: '' }),
    ).toEqual({ search: 'rossi', deliveryStatus: 'NonConsegnato' });
  });

  it('tiene i tag non vuoti', () => {
    expect(
      buildResendFilters({ search: '', status: 'failed', deliveryStatus: '', postalDeliveryStatus: 'X', tags: ['posteChecked', ''], hasDownload: 'no', downloadChannels: 'PEC', resent: 'no' }),
    ).toEqual({ status: 'failed', postalDeliveryStatus: 'X', tags: ['posteChecked'], hasDownload: 'no', downloadChannels: 'PEC', resent: 'no' });
  });
});

describe('RESEND_OUTCOME_META', () => {
  it('copre tutti gli 8 esiti con etichetta', () => {
    expect(RESEND_OUTCOMES).toHaveLength(8);
    for (const o of RESEND_OUTCOMES) expect(RESEND_OUTCOME_META[o].label.length, o).toBeGreaterThan(0);
    expect(RESEND_OUTCOME_META.missing_document.label).toBe('Documento mancante');
    expect(RESEND_OUTCOME_META.changed.label).toBe('Indirizzo cambiato');
  });
});

describe('isResendDecisionAllowed', () => {
  it('stesse regole del backend', () => {
    expect(isResendDecisionAllowed('missing_document', 'old')).toBe(false);
    expect(isResendDecisionAllowed('missing_document', 'exclude')).toBe(true);
    expect(isResendDecisionAllowed('not_found', 'new')).toBe(false);
    expect(isResendDecisionAllowed('changed', 'new')).toBe(true);
    expect(isResendDecisionAllowed(null, 'old')).toBe(false);
  });
});

describe('formatResendAddress', () => {
  it('una riga leggibile, estero con stato', () => {
    expect(formatResendAddress({ address: 'VIA ROMA 1', zip: '65015', municipality: 'MONTESILVANO', province: 'PE', country: '' })).toBe('VIA ROMA 1, 65015 MONTESILVANO (PE)');
    expect(formatResendAddress({ address: 'RUE X 5', zip: '1000', municipality: 'BRUXELLES', province: '', country: 'BELGIO', presso: 'BIANCHI' })).toBe('c/o BIANCHI, RUE X 5, 1000 BRUXELLES, BELGIO');
    expect(formatResendAddress(null)).toBe('');
  });
});

describe('righe della verifica per stato', () => {
  it('visibili a verifica conclusa, annullata o fallita; mai mentre è in corso', () => {
    expect(resendItemsVisible('done')).toBe(true);
    expect(resendItemsVisible('cancelled')).toBe(true);
    expect(resendItemsVisible('failed')).toBe(true);
    expect(resendItemsVisible('processing')).toBe(false);
  });

  it('scelte modificabili solo a verifica conclusa', () => {
    expect(resendDecisionsEditable('done')).toBe(true);
    expect(resendDecisionsEditable('cancelled')).toBe(false);
    expect(resendDecisionsEditable('failed')).toBe(false);
  });
});

describe('createLatestGate', () => {
  it('solo l\'ultima richiesta partita è valida (risposte tardive scartate)', () => {
    const gate = createLatestGate();
    const page2 = gate.next();
    const page3 = gate.next();
    expect(gate.isLatest(page2)).toBe(false);
    expect(gate.isLatest(page3)).toBe(true);
  });
});

describe('splitResendJobs', () => {
  const job = (id: string, status: ResendScanJobView['status'], createdCampaignIds: string[] = []) =>
    ({ id, status, createdCampaignIds } as unknown as ResendScanJobView);

  it('avviso = ultima verifica non annullata; le altre (anche annullate) nello storico', () => {
    const jobs = [job('j3', 'cancelled'), job('j2', 'done', ['c1']), job('j1', 'done', ['c0'])];
    const { banner, history } = splitResendJobs(jobs);
    expect(banner?.id).toBe('j2');
    expect(history.map((j) => j.id)).toEqual(['j3', 'j1']);
  });

  it('etichette di stato per lo storico', () => {
    expect(RESEND_JOB_STATUS_LABELS).toEqual({ processing: 'in corso', done: 'conclusa', failed: 'non riuscita', cancelled: 'annullata' });
  });

  it('nessuna verifica → niente avviso né storico', () => {
    expect(splitResendJobs([])).toEqual({ banner: null, history: [] });
  });
});

describe('classi CSS della vista reinvio', () => {
  it('le classi colore usate esistono nel CSS dell\'admin (niente Bootstrap)', async () => {
    // Gli import .css sono svuotati da vitest: lettura diretta (tsconfig dei test senza tipi Node).
    const fs = (await import('node:fs' as string)) as { readFileSync(p: URL, enc: 'utf8'): string; readdirSync(p: URL): string[] };
    const cssDir = new URL('../src/assets/css/', import.meta.url);
    const css = fs.readdirSync(cssDir).filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(new URL(f, cssDir), 'utf8')).join('\n');
    const src = resendViewSource;
    const used = new Set(src.match(/\b(?:alert-[a-z]+|[a-z]+-[a-z]+-(?:subtle|emphasis)|rounded(?:-[a-z0-9]+)?)\b/g) ?? []);
    const missing = [...used].filter((c) => !new RegExp(`\\.${c}\\b`).test(css));
    expect(missing).toEqual([]);
  });
});

describe('export CSV e badge esito', () => {
  it('percorso export: filtro esito come la vista, nessuno = tutte', () => {
    expect(resendExportCsvPath('job-1', '')).toBe('/resend-scan/jobs/job-1/items.csv');
    expect(resendExportCsvPath('job-1', 'deceased')).toBe('/resend-scan/jobs/job-1/items.csv?outcome=deceased');
    expect(resendExportCsvPath('job-1', '', true)).toBe('/resend-scan/jobs/job-1/items.csv?inResend=yes');
    expect(resendExportCsvPath('job-1', 'same', true)).toBe('/resend-scan/jobs/job-1/items.csv?outcome=same&inResend=yes');
  });

  it('badge su fondo scuro → testo bianco; giallo/azzurro → testo scuro', () => {
    expect(resendOutcomeBadgeClass('deceased')).toBe('badge bg-dark text-white');
    expect(resendOutcomeBadgeClass('ceased')).toBe('badge bg-dark text-white');
    expect(resendOutcomeBadgeClass('not_found')).toBe('badge bg-warning text-dark');
    expect(resendOutcomeBadgeClass('not_checked')).toBe('badge bg-info text-dark');
    expect(resendOutcomeBadgeClass('changed')).toBe('badge bg-success');
  });
});
