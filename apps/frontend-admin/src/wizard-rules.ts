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
// Massivo senza allegati: il passo 5 (Upload Allegati) è nascosto, quindi
// "Anteprima e Invio" (6 interno) diventa il quinto della barra.
export function wizDisplayStep(internalStep: number, singleMode: boolean, skipsAttachmentsStep = false): number {
  if (!singleMode) return skipsAttachmentsStep && internalStep >= 6 ? internalStep - 1 : internalStep;
  if (internalStep <= 1) return 1;
  if (internalStep <= 4) return 2;
  return 3;
}

// Passo 5 (Upload Allegati) del massivo: senza allegati configurati al Passo 3
// non c'è nulla da caricare, si va dal 4 al 6 (e indietro dal 6 al 4).
// L'invio singolo non ha mai il passo 5 (allegati raccolti al Passo 1).
export function wizSkipsAttachmentsStep(singleMode: boolean, attachmentCount: number): boolean {
  return !singleMode && attachmentCount === 0;
}

export function wizStepAfterTemplate(singleMode: boolean, attachmentCount: number): number {
  return singleMode || attachmentCount === 0 ? 6 : 5;
}

export function wizStepBeforeSummary(singleMode: boolean, singleNeedsTemplateStep: boolean, attachmentCount: number): number {
  if (singleMode) return singleNeedsTemplateStep ? 4 : 1;
  return attachmentCount === 0 ? 4 : 5;
}

// Bozza salvata sul passo 5 ma senza allegati (passo nascosto): riprende dal 6.
export function wizResumeStep(savedStep: number, singleMode: boolean, attachmentCount: number): number {
  return savedStep === 5 && wizSkipsAttachmentsStep(singleMode, attachmentCount) ? 6 : savedStep;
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

// Regola opposta: un segnaposto allegati senza allegato corrispondente
// (%%elenco_allegati%% con 0 allegati, %%allegatoK%% con K > allegati) arriva
// al cittadino vuoto o letterale. Riconosce anche le varianti con maiuscole o
// spazi (%%Allegato2%%, %% elenco_allegati %%): processTemplate espande solo
// la forma minuscola esatta, le varianti arrivano comunque rotte (elenco
// vuoto, allegatoN letterale), quindi vanno segnalate anche loro.
// Copia speculare di findOrphanAttachmentPlaceholder in
// apps/backend/src/channels/template.helper.ts: tenerle allineate.
// Restituisce il primo segnaposto orfano così come scritto, o null.
export function findOrphanAttachmentPlaceholder(text: string, count: number): string | null {
  for (const m of text.matchAll(/%%([^%]+?)%%/g)) {
    const key = m[1].trim().toLowerCase();
    if (key === 'elenco_allegati') {
      if (count === 0) return m[0];
      continue;
    }
    const single = /^allegato(\d+)$/.exec(key);
    if (single) {
      const k = Number(single[1]);
      if (k < 1 || k > count) return m[0];
    }
  }
  return null;
}

// Righe allegato del Passo 3 senza colonna scelta: non sono allegati, non
// vengono salvate (bozza e lancio) e non prendono un numero %%allegatoK%%.
// Bug reale: una riga vuota in coda contava come allegato e il lancio chiedeva
// il segnaposto di un allegato inesistente.
export function persistedAttachments<T extends { key: string }>(rows: readonly T[]): T[] {
  return rows.filter(a => a.key);
}

// Allegati di una campagna salvata (ripresa bozza): righe con colonna, oppure
// la vecchia colonna unica allegatoKey (come resolveAttachmentsConfig nel backend).
export function configuredAttachmentCount(
  channelConfig: { attachments?: ReadonlyArray<{ key?: string }>; allegatoKey?: string } | undefined,
): number {
  const keyed = (channelConfig?.attachments ?? []).filter(a => a.key).length;
  if (keyed > 0) return keyed;
  return channelConfig?.allegatoKey ? 1 : 0;
}

export function orphanAttachmentPlaceholderMessage(
  placeholder: string,
  count: number,
  attachmentsStep: number,
  what = 'Il template',
): string {
  if (count === 0) {
    return `${what} contiene segnaposto degli allegati, ma la campagna non ne ha: toglili dal testo o aggiungi gli allegati al Passo ${attachmentsStep}.`;
  }
  const has = count === 1 ? 'ha solo 1 allegato' : `ha solo ${count} allegati`;
  return `${what} contiene ${placeholder}, ma la campagna ${has}: toglilo dal testo o aggiungi l'allegato al Passo ${attachmentsStep}.`;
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
