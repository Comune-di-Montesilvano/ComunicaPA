// Regole e limiti del wizard (App IO, SEND, segnaposto allegati, invio manuale):
// funzioni pure condivise tra lo store del wizard e la vista.

import type { ManualRow } from './stores/wizard';
import { stripHtmlTags } from './html-text';

// Tiptap's editor.getHTML() always returns a non-empty shell (e.g. '<p></p>')
// even when the user has deleted all content, so a plain truthiness check on
// the HTML string is not enough to detect an "empty" body.
export function isWizBodyEmpty(html: string): boolean {
  const text = stripHtmlTags(html).replace(/&nbsp;/gi, ' ').trim();
  return text.length === 0;
}

// La step-bar mostra solo 3 tab in modalità singola ([1,4,6] internamente,
// vedi "Steps Progress Header"), ma le intestazioni "Passo N" dentro il
// contenuto di ogni step usavano il numero di step INTERNO (4, 5, 6) invece
// che quello mostrato nella tab-bar (1, 2, 3) — l'operatore vedeva "Passo 6"
// sotto la tab "3. Anteprima e Invio". Questa funzione converte lo step
// interno nel numero da mostrare, coerente con la tab-bar.
export function wizDisplayStep(internalStep: number, singleMode: boolean): number {
  if (!singleMode) return internalStep;
  if (internalStep <= 1) return 1;
  if (internalStep <= 4) return 2;
  return 3;
}

// Valido se il body contiene %%elenco_allegati%% OPPURE TUTTI gli %%allegatoN%%
// da 1 a count (un sottoinsieme di singoli non basta) — altrimenti il
// destinatario non ha modo di scaricare uno o più allegati della campagna.
// count === 0 (nessun allegato configurato) è sempre valido.
export function hasValidAttachmentPlaceholders(body: string, count: number): boolean {
  if (count === 0) return true;
  if (body.includes('%%elenco_allegati%%')) return true;
  for (let i = 1; i <= count; i++) {
    if (!body.includes(`%%allegato${i}%%`)) return false;
  }
  return true;
}

// Testo puro (senza tag HTML) del corpo, per validare il vincolo App IO su
// PagoPA: il campo content.markdown deve avere lunghezza >= 80 e < 10001
// caratteri, altrimenti l'invio fallisce con HTTP 400 ("Invalid message
// structure"). Il conteggio sui tag HTML grezzi darebbe un falso positivo
// (es. "<p>ttr</p>" sembra >= 10 caratteri ma il testo visibile è "ttr").
export function wizPlainTextLength(html: string): number {
  return stripHtmlTags(html).replace(/&nbsp;/gi, ' ').trim().length;
}

export const APP_IO_MARKDOWN_MIN = 80;
export const APP_IO_MARKDOWN_MAX = 10000;
export const APP_IO_SUBJECT_MIN = 10;
export const APP_IO_SUBJECT_MAX = 120;
export const SUBJECT_ATTACHMENT_PLACEHOLDER_RE = /%%(?:elenco_allegati|allegato\d+)%%/i;
// Limite PN su subject (HTTP 400 PN_INVALID_BODY "maximum allowed: 134").
export const SEND_SUBJECT_MAX = 134;
// Nome proposto dal wizard per un solo destinatario: con 2+ destinatari va
// scelto a mano.
export const isAutoSingleName = (name: string): boolean => /^Invio singolo a /i.test(name.trim());



// NOTA: la sanificazione XSS dei valori sostituiti nei placeholder (colonne
// CSV, extraData) è stata spostata a monte, nel backend
// (apps/backend/src/channels/template.helper.ts, funzione escapeHtml lì
// definita) — è l'unico punto che compone il bodyHtml, sia per l'invio
// reale sia per l'anteprima admin (wizPreviewResult/notifDetail.preview/
// campaign.channelConfig['body'], i 3 usi di dangerouslySetInnerHTML in
// questo file). Un escapeHtml lato frontend qui sarebbe stato un secondo
// livello ridondante su dati già sanificati, non una difesa aggiuntiva
// reale — rimosso invece di lasciarlo come dead code (audit ESLint
// 2026-09-06, bug corretto nel backend).

// Canale effettivo di una riga dell'Invio Manuale: un dirottamento INAD manda
// la riga sul bucket PEC, TRANNE se l'operatore ha scelto SEND — PN risolve da
// sé il domicilio digitale, e la select canale ammette esplicitamente SEND
// anche con INAD trovato. Bug reale: una riga INAD scelta SEND finiva in un
// bucket PEC separato mai lanciato (gruppo SEND+PEC non voluto, 1 destinatario
// rimasto in bozza).
export const manualRowEffectiveChannel = (row: ManualRow): ManualRow['channel'] =>
  row.inadForced && row.channel !== 'SEND' ? 'PEC' : row.channel;
