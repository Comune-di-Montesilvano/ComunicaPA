import { createHash } from 'crypto';
import { createReadStream } from 'fs';

/** Finestra in cui lo stesso documento allo stesso destinatario è un doppio invio. */
export const DUPLICATE_ATTACHMENT_WINDOW_DAYS = 30;

/** sha256 hex del file, in streaming (PDF anche grossi, mai tutto in memoria). */
export function hashFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

/** Hash degli allegati senza ripetizioni, ordinati (forma salvata su recipients.attachment_hashes). */
export function uniqueHashes(fileHashes: string[]): string[] {
  return [...new Set(fileHashes)].sort();
}

export interface HashedRecipient {
  codiceFiscale: string;
  hashes: string[];
}

export interface PreviousSend extends HashedRecipient {
  campaignId: string;
  campaignName: string;
  createdAt: Date;
}

export interface DuplicateSend {
  codiceFiscale: string;
  campaignId: string;
  campaignName: string;
  createdAt: Date;
}

const cfKey = (cf: string) => cf.trim().toUpperCase();

/**
 * Destinatari del lancio con stesso CF/P.IVA a cui almeno uno degli allegati
 * (stesso sha256) è già stato inviato. Basta un file in comune: rimandare
 * solo uno degli atti di un invio precedente è comunque un doppio invio (bug
 * reale: un solo allegato di un invio a due file non veniva bloccato).
 */
export function findDuplicateSends(current: HashedRecipient[], previous: PreviousSend[]): DuplicateSend[] {
  const byCf = new Map<string, PreviousSend[]>();
  for (const p of previous) {
    if (p.hashes.length === 0) continue;
    const list = byCf.get(cfKey(p.codiceFiscale)) ?? [];
    list.push(p);
    byCf.set(cfKey(p.codiceFiscale), list);
  }
  const out: DuplicateSend[] = [];
  const seen = new Set<string>();
  for (const c of current) {
    const cf = cfKey(c.codiceFiscale);
    if (c.hashes.length === 0 || seen.has(cf)) continue;
    const mine = new Set(c.hashes);
    let hit: PreviousSend | undefined;
    for (const p of byCf.get(cf) ?? []) {
      if (p.hashes.some((h) => mine.has(h)) && (!hit || p.createdAt > hit.createdAt)) hit = p;
    }
    if (!hit) continue;
    seen.add(cf);
    out.push({ codiceFiscale: cf, campaignId: hit.campaignId, campaignName: hit.campaignName, createdAt: hit.createdAt });
  }
  return out;
}

const MAX_LISTED = 5;

export function duplicateSendsMessage(duplicates: DuplicateSend[]): string {
  const fmt = (d: Date) => d.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' });
  const lines = duplicates
    .slice(0, MAX_LISTED)
    .map((d) => `- ${d.codiceFiscale}: già inviato con «${d.campaignName}» il ${fmt(d.createdAt)}`);
  const more = duplicates.length > MAX_LISTED ? `\n- … e altri ${duplicates.length - MAX_LISTED}` : '';
  const n = duplicates.length;
  return `Invio bloccato: ${n === 1 ? '1 destinatario ha' : `${n} destinatari hanno`} già ricevuto lo stesso documento negli ultimi ${DUPLICATE_ATTACHMENT_WINDOW_DAYS} giorni.\n${lines.join('\n')}${more}\nRimuovi ${n === 1 ? 'il destinatario' : 'questi destinatari'} o allega un documento diverso.`;
}
