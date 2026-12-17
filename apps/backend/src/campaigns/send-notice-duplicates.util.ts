/**
 * SEND rifiuta con 409 PN_GENERIC_INVALIDPARAMETER_DUPLICATED una notifica
 * il cui avviso pagoPA (creditorTaxId + noticeCode) è già usato da un'altra
 * notifica (bug reale: lo stesso IUV in due campagne diverse, errore
 * dell'operatore scoperto solo dalla risposta di SEND). Abbiamo il dato
 * prima dell'invio: lancio e "Rimetti in coda" bloccano qui.
 */

export interface NoticeRow {
  id: string;
  codiceFiscale: string;
  creditorTaxId: string;
  noticeCode: string;
}

export interface PreviousNotice {
  creditorTaxId: string;
  noticeCode: string;
  campaignName: string;
}

export interface NoticeDuplicate {
  codiceFiscale: string;
  noticeCode: string;
  /** Campagna precedente che usa già l'avviso, o null = altra riga della stessa campagna. */
  campaignName: string | null;
}

export const noticeKey = (creditorTaxId: string, noticeCode: string): string =>
  `${creditorTaxId.trim().toUpperCase()}##${noticeCode.replace(/\s+/g, '')}`;

/**
 * Righe da bloccare: avviso già usato da una notifica precedente, oppure
 * ripetuto su più righe di quelle da inviare (segnalate dalla seconda in poi).
 */
export function findNoticeDuplicates(current: NoticeRow[], previous: PreviousNotice[]): NoticeDuplicate[] {
  const prevByKey = new Map<string, PreviousNotice>();
  for (const p of previous) prevByKey.set(noticeKey(p.creditorTaxId, p.noticeCode), p);
  const seen = new Set<string>();
  const out: NoticeDuplicate[] = [];
  for (const c of current) {
    const key = noticeKey(c.creditorTaxId, c.noticeCode);
    const prev = prevByKey.get(key);
    if (prev) out.push({ codiceFiscale: c.codiceFiscale, noticeCode: c.noticeCode, campaignName: prev.campaignName });
    else if (seen.has(key)) out.push({ codiceFiscale: c.codiceFiscale, noticeCode: c.noticeCode, campaignName: null });
    seen.add(key);
  }
  return out;
}

const MAX_LISTED = 5;

export function noticeDuplicatesMessage(duplicates: NoticeDuplicate[]): string {
  const lines = duplicates.slice(0, MAX_LISTED).map((d) => d.campaignName
    ? `- ${d.codiceFiscale}: codice avviso ${d.noticeCode} già usato in «${d.campaignName}»`
    : `- ${d.codiceFiscale}: codice avviso ${d.noticeCode} ripetuto su più righe di questa campagna`);
  const more = duplicates.length > MAX_LISTED ? `\n- … e altri ${duplicates.length - MAX_LISTED}` : '';
  const n = duplicates.length;
  return `Invio bloccato: ${n === 1 ? '1 destinatario ha' : `${n} destinatari hanno`} un codice avviso pagoPA già usato da un'altra notifica SEND: SEND la rifiuterebbe come duplicata.\n${lines.join('\n')}${more}\nCorreggi il codice avviso nel file o rimuovi ${n === 1 ? 'il destinatario' : 'questi destinatari'}.`;
}
