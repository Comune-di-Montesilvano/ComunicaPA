/**
 * Lettura di una riga CSV dei destinatari. Il separatore si deduce UNA volta
 * dall'intestazione (`,` o `;` contati fuori virgolette, come il backend in
 * io-services/csv.util.ts) e vale per tutto il file: trattarli entrambi come
 * separatori spezzava gli importi italiani non quotati di Excel ("187,72" in
 * un file a `;`) e spostava tutte le colonne successive della riga.
 */

const BOM = '\uFEFF';

export function detectCsvDelimiter(headerLine: string): ',' | ';' {
  let inQuotes = false;
  let commas = 0;
  let semicolons = 0;
  for (const char of headerLine.replace(BOM, '')) {
    if (char === '"') inQuotes = !inQuotes;
    else if (!inQuotes && char === ',') commas++;
    else if (!inQuotes && char === ';') semicolons++;
  }
  return semicolons > commas ? ';' : ',';
}

/** Campi della riga, senza spazi ai bordi; tra virgolette `""` vale `"`. */
export function parseCsvLine(line: string, delimiter: string): string[] {
  const text = line.startsWith(BOM) ? line.slice(1) : line;
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  let fieldStart = true;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"' && fieldStart && cur.trim() === '') {
      quoted = true;
      cur = '';
    } else if (c === delimiter) {
      out.push(cur.trim());
      cur = '';
      fieldStart = true;
      continue;
    } else {
      cur += c;
    }
    if (c !== ' ' && c !== '\t') fieldStart = false;
  }
  out.push(cur.trim());
  return out;
}
