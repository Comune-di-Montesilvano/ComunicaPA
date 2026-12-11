import type AdmZip from 'adm-zip';
import { provinciaDaCodiceCatastale } from './belfiore-provincia.js';
import { cleanFullName } from '../common/full-name.util.js';

/** Porting TS di reader.py + parse_localita di sendcsv (formato ZIP Maggioli). */

export interface ParsedAddress {
  indirizzo: string;
  cap: string;
  comune: string;
  provincia: string;
  statoEstero: string;
}

export interface MaggioliRecord {
  codiceFiscale: string;
  nominativo: string;
  tipo: 'PF' | 'PG';
  pec: string;
  numeroProvvedimento: string;
  dataEmissione: string;
  oggetto: string;
  pdfFilename: string;
  csvAddress: ParsedAddress | null;
  csvNumeroAvviso: string;
  csvNumeroAvvisoAlt: string;
  ocrNotifica: string;
}

const RE_LOCALITA = /^(\d{5})\s+(.+?)\s+([A-Z]{2})$/;

export function parseLocalita(localita: string): { cap: string; comune: string; provincia: string } {
  const s = localita.trim();
  const m = RE_LOCALITA.exec(s);
  if (m) return { cap: m[1], comune: m[2], provincia: m[3] };
  const parts = s.split(/\s+/);
  return { cap: parts[0] ?? '', comune: parts.slice(1).join(' '), provincia: '' };
}

function tipoFromCf(cf: string): 'PF' | 'PG' {
  return cf.trim().length === 16 ? 'PF' : 'PG';
}

/**
 * Una PIVA italiana valida è SEMPRE 11 cifre numeriche; un CF persona
 * fisica è SEMPRE 16 alfanumerici — non esiste un identificativo valido di
 * esattamente 10 cifre numeriche in questo dominio. Un valore CSV a 10
 * cifre numeriche è quindi un caso non ambiguo di zero iniziale perso a
 * monte (stesso ragionamento già in uso per il CAP, vedi _pad_cap in
 * pdf_extractor.py) — zero-pad silenzioso, nessun warning: il pattern è
 * altrettanto non ambiguo.
 */
function normalizeCodiceFiscale(value: string): string {
  const v = value.trim();
  return /^\d{10}$/.test(v) ? v.padStart(11, '0') : v;
}

export function parseRubricaPec(text: string): MaggioliRecord[] {
  const records: MaggioliRecord[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const fields = line.split(';');
    // I ';' vuoti in coda non contano per riconoscere la variante: bug reale,
    // export Maggioli nel formato standard a 14 campi con 9 ';' vuoti in
    // fondo (23 campi) finiva nel ramo TARI saldo (>= 18) — pec/cf/filename
    // letti da posizioni sbagliate, "PDF non trovato" su ogni riga. Le
    // varianti 16/18 campi hanno sempre il filename nell'ultimo campo, quindi
    // restano invariate.
    while (fields.length > 0 && fields[fields.length - 1].trim() === '') fields.pop();
    // Variante "TARI saldo": 18 campi, id;tributo;flag;pec;flag2;nome;cognome;cf;;nominativo;
    // numProvv;giorno;mese;anno;oggetto;;;filename — vs il formato standard a 14 campi sotto.
    if (fields.length >= 18) {
      records.push({
        pec: fields[3].trim(),
        codiceFiscale: normalizeCodiceFiscale(fields[7]),
        tipo: tipoFromCf(normalizeCodiceFiscale(fields[7])),
        nominativo: cleanFullName(fields[9]),
        numeroProvvedimento: fields[10].trim(),
        dataEmissione: [fields[11], fields[12], fields[13]].map((f) => f.trim()).join('/'),
        oggetto: fields[14].trim(),
        pdfFilename: fields[17].trim(),
        csvAddress: null,
        csvNumeroAvviso: '',
        csvNumeroAvvisoAlt: '',
        ocrNotifica: '',
      });
      continue;
    }
    // Stessa variante "TARI saldo", canale email (16 campi): stesso layout di
    // sopra ma con la data già un unico campo dd/mm/aaaa invece di
    // giorno;mese;anno separati — oggetto/filename scalano di 2 posizioni
    // (index 14→12, 17→15). Bug reale: senza questo branch la riga cadeva
    // nel ramo a 14 campi sotto, leggendo pdfFilename da un indice vuoto —
    // "allegato non trovato" per ogni riga del tracciato.
    if (fields.length === 16) {
      records.push({
        pec: fields[3].trim(),
        codiceFiscale: normalizeCodiceFiscale(fields[7]),
        tipo: tipoFromCf(normalizeCodiceFiscale(fields[7])),
        nominativo: cleanFullName(fields[9]),
        numeroProvvedimento: fields[10].trim(),
        dataEmissione: fields[11].trim(),
        oggetto: fields[12].trim(),
        pdfFilename: fields[15].trim(),
        csvAddress: null,
        csvNumeroAvviso: '',
        csvNumeroAvvisoAlt: '',
        ocrNotifica: '',
      });
      continue;
    }
    while (fields.length < 14) fields.push('');
    records.push({
      pec: fields[1].trim(),
      codiceFiscale: normalizeCodiceFiscale(fields[5]),
      tipo: tipoFromCf(normalizeCodiceFiscale(fields[5])),
      nominativo: cleanFullName(fields[7]),
      numeroProvvedimento: fields[8].trim(),
      dataEmissione: fields[9].trim(),
      oggetto: fields[10].trim(),
      pdfFilename: fields[13].trim(),
      csvAddress: null,
      csvNumeroAvviso: '',
      csvNumeroAvvisoAlt: '',
      ocrNotifica: '',
    });
  }
  return records;
}

/**
 * Il formato analogico prefissa OGNI cella con un apostrofo (idempotente da
 * strippare). Export più recenti quotano invece ogni cella come formula Excel
 * `="valore"` o tra semplici virgolette `"valore"` — bug reale: header letto
 * come `="nome file"`, nessuna colonna riconosciuta, "PDF non trovato" su
 * ogni riga. Nessun valore reale contiene ';', lo split resta valido.
 */
function stripApice(s: string): string {
  const quoted = /^\s*=?"(.*)"\s*$/.exec(s);
  // Virgolette interne raddoppiate come da CSV/Excel ("" → ").
  return quoted ? quoted[1].replace(/""/g, '"') : s.replace(/^'+/, '');
}

/**
 * Split di una riga CSV su `sep` fuori dalle virgolette: nei solleciti
 * esportati con la virgola (verificato dal vivo, ~2,5% delle righe) i
 * valori quotati ="…" contengono a loro volta virgole (indirizzi,
 * nominativi). Le virgolette restano nel campo: le toglie stripApice.
 */
function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    if (ch === sep && !quoted) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/** Separatore dall'header: ';' (storico) oppure ',' (export solleciti 2026). */
function detectSeparator(headerLine: string): ';' | ',' {
  return splitCsvLine(headerLine, ',').length > splitCsvLine(headerLine, ';').length ? ',' : ';';
}

/** Primo valore non vuoto tra le colonne alternative (avvisi vs solleciti). */
function pick(row: Record<string, string>, ...columns: string[]): string {
  for (const c of columns) {
    const v = (row[c] ?? '').trim();
    if (v) return v;
  }
  return '';
}

export function parsePagIndice(text: string): MaggioliRecord[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) return [];
  const sep = detectSeparator(lines[0]);
  const header = splitCsvLine(lines[0], sep).map((f) => stripApice(f).trim());

  const records: MaggioliRecord[] = [];
  for (const line of lines.slice(1)) {
    const fields = splitCsvLine(line, sep).map(stripApice);
    const row: Record<string, string> = {};
    header.forEach((h, idx) => { row[h] = fields[idx] ?? ''; });

    const ind1 = (row['indirizzo'] ?? '').trim();
    const ind2 = (row['indirizzo parte 2'] ?? '').trim();
    const localita = (row['localita'] ?? '').trim();
    const loc = parseLocalita(localita);
    const comuneColonna = (row['comune'] ?? '').trim();
    // "localita" ha lunghezza fissa: con i comuni lunghi esce troncata e
    // senza provincia ("CAP CASTIGLIONE MESSER MARINO C"), mentre la colonna
    // "comune" ha il nome intero. La provincia si ricava dal codice catastale
    // (colonna "cod. cat. comune" dei solleciti, tabella ISTAT); senza codice
    // resta vuota e la segnala validateRowContentWarnings ("Provincia mancante").
    const localitaCompleta = RE_LOCALITA.test(localita);
    const comune = localitaCompleta ? loc.comune : comuneColonna || loc.comune;
    const provincia = loc.provincia || provinciaDaCodiceCatastale(row['cod. cat. comune'] ?? '');

    records.push({
      pec: '',
      codiceFiscale: normalizeCodiceFiscale(row['cod. fisc. dest'] ?? ''),
      tipo: tipoFromCf(normalizeCodiceFiscale(row['cod. fisc. dest'] ?? '')),
      nominativo: cleanFullName(row['destinatario']),
      // Solleciti: "Num. sollecito"/"Data sollecito" al posto delle colonne
      // degli avvisi. La loro colonna "Ocr" NON è il numero avviso pagoPA
      // (diverso dal QR su tutti i PDF verificati): non mappata.
      numeroProvvedimento: pick(row, 'Num. provv', 'Num. sollecito'),
      dataEmissione: pick(row, 'Data emissione', 'Data sollecito'),
      oggetto: '',
      pdfFilename: (row['nome file'] ?? '').trim(),
      csvAddress: {
        indirizzo: ind2 ? `${ind1} ${ind2}`.trim() : ind1,
        cap: loc.cap,
        comune,
        provincia,
        statoEstero: (row['stato estero'] ?? '').trim(),
      },
      csvNumeroAvviso: (row['Ocr int'] ?? '').trim(),
      csvNumeroAvvisoAlt: (row['Ocr rid'] ?? '').trim(),
      ocrNotifica: (row['ocr notifica'] ?? '').trim(),
    });
  }
  return records;
}

export function decodeCsvBuffer(buf: Buffer): string {
  const utf8 = buf.toString('utf-8');
  // Il replacement char indica byte non validi UTF-8: rubrica Maggioli a volte è latin-1
  return utf8.includes('�') ? buf.toString('latin1') : utf8;
}

export function parseMaggioliZip(zip: AdmZip): { records: MaggioliRecord[] } {
  const pagIndice = zip.getEntry('pag_indice.csv');
  if (pagIndice) {
    return { records: parsePagIndice(decodeCsvBuffer(pagIndice.getData())) };
  }
  const rubrica = zip.getEntry('rubrica.csv');
  if (rubrica) {
    return { records: parseRubricaPec(decodeCsvBuffer(rubrica.getData())) };
  }
  throw new Error('ZIP non riconosciuto: manca rubrica.csv o pag_indice.csv alla radice');
}
