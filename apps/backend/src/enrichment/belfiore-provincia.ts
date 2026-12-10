import { BELFIORE_PROVINCIA_DATA } from './belfiore-provincia.data.js';

let cache: Map<string, string> | null = null;

function table(): Map<string, string> {
  if (!cache) {
    cache = new Map();
    for (const pair of BELFIORE_PROVINCIA_DATA.split(',')) {
      if (pair.length === 6) cache.set(pair.slice(0, 4), pair.slice(4));
    }
  }
  return cache;
}

/**
 * Sigla della provincia dal codice catastale (Belfiore) del comune, es.
 * "C316" → "TE". Stringa vuota se il codice è assente o sconosciuto (comune
 * soppresso, codice estero "Z…").
 */
export function provinciaDaCodiceCatastale(codice: string): string {
  return table().get(codice.trim().toUpperCase()) ?? '';
}
