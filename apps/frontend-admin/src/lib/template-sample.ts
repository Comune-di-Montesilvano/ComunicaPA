// Dati di esempio per l'anteprima dei template: solo valori fittizi.
// Chiavi = quelle risolte dal backend (template.helper.ts getVal), minuscole.
const NOME = 'ROSSI MARIO';
const CF = 'RSSMRA80A01H501U';
const PROTOCOLLO = '0012345/2026';
const EMAIL = 'mario.rossi@example.org';
const PEC = 'mario.rossi@pec.example.org';

export const SAMPLE_VALUES: Record<string, string> = {
  nominativo: NOME,
  nome: NOME,
  full_name: NOME,
  fullname: NOME,
  codice_fiscale: CF,
  codicefiscale: CF,
  cf: CF,
  numero_protocollo: PROTOCOLLO,
  numeroprotocollo: PROTOCOLLO,
  protocollo: PROTOCOLLO,
  protocol_number: PROTOCOLLO,
  email: EMAIL,
  pec: PEC,
  importo: '123,45',
  scadenza: '31/12/2026',
  indirizzo: 'VIA ROMA 1, 00100 ROMA (RM)',
  ragione_sociale: 'ACME SRL',
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Fumetto dei segnaposto senza valore di esempio (testo semplice, niente virgolette doppie). */
export const UNRESOLVED_TITLE = "Nessun valore di esempio: nell'invio reale prende il dato del destinatario, o resta vuoto";

// Chiave "pulita": un %%...%% che attraversa tag o entità HTML non si evidenzia (il mark
// spezzerebbe l'HTML), resta com'è.
const PLAIN_KEY = /^[\p{L}\p{N}_ .-]+$/u;

/**
 * Sostituisce %%chiave%% e {{chiave}} noti con valori di esempio (escapati); quelli senza
 * valore di esempio restano visibili, evidenziati come non risolti (mark.tpl-unresolved).
 */
export function fillSample(html: string, values: Record<string, string> = SAMPLE_VALUES): string {
  const lookup = (full: string, key: string): string => {
    const k = key.toLowerCase().trim();
    if (Object.prototype.hasOwnProperty.call(values, k)) return escapeHtml(values[k]);
    if (!PLAIN_KEY.test(key)) return full;
    return `<mark class="tpl-unresolved" title="${UNRESOLVED_TITLE}">${escapeHtml(full)}</mark>`;
  };
  return html
    .replace(/%%([^%]+?)%%/g, (m, key: string) => lookup(m, key))
    .replace(/\{\{([^}]+)\}\}/g, (m, key: string) => lookup(m, key));
}
