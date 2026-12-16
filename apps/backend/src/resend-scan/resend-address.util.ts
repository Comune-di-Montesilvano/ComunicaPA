import type { AnprResidenza } from '../channels/anpr/anpr.types.js';
import type { RegistroImpreseIndirizzo } from '../channels/registro-imprese/registro-imprese.service.js';
import type { PhysicalAddressConfig } from '../channels/payment-config.util.js';

/** Indirizzo fisico confrontabile tra tracciato d'origine, ANPR e Registro Imprese. */
export interface ResendAddress {
  address: string;
  zip: string;
  municipality: string;
  province: string;
  /** Vuoto = Italia. */
  country: string;
  presso?: string;
}

const join = (...parts: Array<string | undefined>): string =>
  parts.map((p) => (p ?? '').trim()).filter(Boolean).join(' ');

/** Residenza C002: voce con tipoIndirizzo "1" (residenza) se presente, altrimenti la prima. */
export function addressFromAnpr(res: AnprResidenza[] | undefined): ResendAddress | null {
  if (!res || res.length === 0) return null;
  const r = res.find((x) => x.tipoIndirizzo === '1') ?? res[0]!;
  const presso = r.presso?.trim() ? { presso: r.presso.trim() } : {};
  if (r.indirizzo) {
    const i = r.indirizzo;
    const civico = i.numeroCivico?.numero ? join(i.numeroCivico.numero) + (i.numeroCivico.lettera ? `/${i.numeroCivico.lettera.trim()}` : '') : '';
    const address = join(i.toponimo?.specie, i.toponimo?.denominazioneToponimo, civico);
    const municipality = (i.comune?.nomeComune ?? '').trim();
    if (!address && !municipality) return null;
    return { address, zip: (i.cap ?? '').trim(), municipality, province: (i.comune?.siglaProvinciaIstat ?? '').trim(), country: '', ...presso };
  }
  const e = r.localitaEstera?.indirizzoEstero;
  if (e) {
    const address = join(e.toponimo?.denominazione, e.toponimo?.numeroCivico);
    return {
      address,
      zip: (e.cap ?? '').trim(),
      municipality: (e.localita?.descrizioneLocalita ?? '').trim(),
      province: '',
      country: (e.localita?.descrizioneStato ?? '').trim(),
      ...presso,
    };
  }
  return null;
}

/** Sede impresa dal dettaglio Registro Imprese. */
export function addressFromRegistro(ind: RegistroImpreseIndirizzo | undefined): ResendAddress | null {
  if (!ind) return null;
  const address = join(ind.toponimo, ind.via, ind.nCivico);
  const municipality = (ind.comune ?? '').trim();
  if (!address && !municipality) return null;
  return { address, zip: (ind.cap ?? '').trim(), municipality, province: (ind.provincia ?? '').trim(), country: '' };
}

/** Indirizzo del destinatario d'origine dalle colonne di physicalAddressConfig. */
export function addressFromRecipient(extraData: Record<string, unknown>, cfg: PhysicalAddressConfig | undefined): ResendAddress | null {
  if (!cfg?.addressColumn) return null;
  const col = (c: string | undefined): string => (c && extraData[c] != null ? String(extraData[c]).trim() : '');
  return {
    address: col(cfg.addressColumn),
    zip: col(cfg.zipColumn),
    municipality: col(cfg.municipalityColumn),
    province: col(cfg.provinceColumn),
    country: col(cfg.countryColumn),
  };
}

const ABBREVIATIONS: Record<string, string> = {
  V: 'VIA',
  VLE: 'VIALE',
  PZA: 'PIAZZA',
  PZZA: 'PIAZZA',
  CSO: 'CORSO',
  LGO: 'LARGO',
  LOC: 'LOCALITA',
};

function normalize(s: string): string {
  const tokens = s
    .toUpperCase()
    // forme puntate interne (V.LE, P.ZZA, C.SO) unite prima di spezzare
    .replace(/([A-Z])\.(?=[A-Z])/g, '$1')
    .replace(/[.,;/\-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length > 0 && ABBREVIATIONS[tokens[0]!]) tokens[0] = ABBREVIATIONS[tokens[0]!]!;
  return tokens.join(' ');
}

/** Stesso indirizzo: via, CAP e comune normalizzati (provincia e paese esclusi). */
export function sameAddress(a: ResendAddress, b: ResendAddress): boolean {
  return normalize(a.address) === normalize(b.address)
    && normalize(a.zip) === normalize(b.zip)
    && normalize(a.municipality) === normalize(b.municipality);
}
