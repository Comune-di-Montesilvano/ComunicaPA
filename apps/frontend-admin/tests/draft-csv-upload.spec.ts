import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { uploadDraftCsv } from '../src/draft-csv-upload';

// Proxy di produzione: body oltre ~1 MB rifiutato. Ogni richiesta del CSV
// della bozza deve restare sotto questa soglia.
const PROXY_LIMIT = 1024 * 1024;

interface SentRequest { url: string; size: number }

let xhrSent: SentRequest[];
let fetchCalls: Array<{ url: string; body: unknown }>;
let completeBody: Record<string, unknown>;

class FakeXhr {
  status = 200;
  upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private url = '';
  open(_method: string, url: string) { this.url = url; }
  setRequestHeader() {}
  send(fd: FormData) {
    const chunk = fd.get('chunk') as Blob;
    xhrSent.push({ url: this.url, size: chunk.size });
    queueMicrotask(() => this.onload?.());
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => {
  xhrSent = [];
  fetchCalls = [];
  completeBody = { ok: true };
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    fetchCalls.push({ url, body: init?.body });
    if (url.endsWith('/init')) return jsonResponse({ uploadId: 'u-1' });
    return jsonResponse(completeBody);
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ~2,5 MB come il tracciato reale da 2404 righe.
const bigCsv = () => new Blob(['codice_fiscale;email\n' + 'RSSMRA80A01H501U;rossi.mario@example.org\n'.repeat(60_000)], { type: 'text/csv' });

describe('uploadDraftCsv', () => {
  it('spezza il CSV in chunk sotto il limite del proxy, verso le route draft-csv/upload', async () => {
    const file = bigCsv();
    expect(file.size).toBeGreaterThan(2 * PROXY_LIMIT);
    await uploadDraftCsv('/api/admin', 'tok', 'camp-1', file, 'tracciato.csv', () => {});
    expect(fetchCalls[0].url).toBe('/api/admin/campaigns/camp-1/recipients/draft-csv/upload/init');
    expect(JSON.parse(fetchCalls[0].body as string)).toEqual({ filename: 'tracciato.csv', totalChunks: xhrSent.length });
    expect(xhrSent.length).toBeGreaterThan(2);
    xhrSent.forEach((r, i) => {
      expect(r.url).toBe(`/api/admin/campaigns/camp-1/recipients/draft-csv/upload/chunk/u-1/${i}`);
      expect(r.size).toBeLessThan(PROXY_LIMIT);
    });
    expect(xhrSent.reduce((n, r) => n + r.size, 0)).toBe(file.size);
    expect(fetchCalls[1].url).toBe('/api/admin/campaigns/camp-1/recipients/draft-csv/upload/complete/u-1');
  });

  it('riporta l\u2019avanzamento fino alla dimensione del file', async () => {
    const file = bigCsv();
    const progress: number[] = [];
    await uploadDraftCsv('/api/admin', 'tok', 'camp-1', file, 'tracciato.csv', (n) => progress.push(n));
    expect(progress[progress.length - 1]).toBe(file.size);
  });

  it('esito bloccato dal server: errore con il messaggio del server', async () => {
    completeBody = { ok: false, blocked: true, message: 'Campagna non in bozza' };
    await expect(uploadDraftCsv('/api/admin', 'tok', 'camp-1', bigCsv(), 'tracciato.csv', () => {}))
      .rejects.toThrow('Campagna non in bozza');
  });

  it('esito bloccato senza messaggio: errore generico', async () => {
    completeBody = { ok: false, blocked: true };
    await expect(uploadDraftCsv('/api/admin', 'tok', 'camp-1', bigCsv(), 'tracciato.csv', () => {}))
      .rejects.toThrow('Errore durante il caricamento del file CSV in bozza');
  });
});
