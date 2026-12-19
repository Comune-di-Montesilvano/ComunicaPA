// Memoria locale per operatore (localStorage, chiave con lo username): campagne
// aperte di recente in dashboard e ultimi valori scelti nel wizard. Solo id e
// nomi di campagne/configurazioni, mai dati dei destinatari. Storage pieno,
// disabilitato o JSON corrotto: nessuna eccezione, si riparte vuoti.

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export const RECENT_MAX = 5;

export interface RecentCampaign { id: string; name: string; openedAt: string }

export interface WizardDefaults {
  mailConfigByChannel?: Partial<Record<'EMAIL' | 'PEC', string>>;
  ioServiceId?: string;
}

const recentKey = (user: string) => `comunicapa:recent:${user}`;
const defaultsKey = (user: string) => `comunicapa:wizard-defaults:${user}`;

function readJson(st: StorageLike, key: string): unknown {
  try {
    const raw = st.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeJson(st: StorageLike, key: string, value: unknown): void {
  try {
    st.setItem(key, JSON.stringify(value));
  } catch {
    /* storage pieno o disabilitato: la memoria locale è solo una comodità */
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isRecent = (v: unknown): v is RecentCampaign =>
  isRecord(v) && typeof v.id === 'string' && typeof v.name === 'string' && typeof v.openedAt === 'string';

export function readRecent(st: StorageLike, user: string): RecentCampaign[] {
  const data = readJson(st, recentKey(user));
  if (!Array.isArray(data)) return [];
  return data.filter(isRecent).slice(0, RECENT_MAX);
}

/** Registra l'apertura: dedup per id, più recente in testa, al massimo RECENT_MAX. */
export function pushRecent(
  st: StorageLike,
  user: string,
  c: { id: string; name: string },
  now: Date,
): RecentCampaign[] {
  const next = [
    { id: c.id, name: c.name, openedAt: now.toISOString() },
    ...readRecent(st, user).filter((r) => r.id !== c.id),
  ].slice(0, RECENT_MAX);
  writeJson(st, recentKey(user), next);
  return next;
}

export function dropRecent(st: StorageLike, user: string, id: string): void {
  const current = readRecent(st, user);
  const next = current.filter((r) => r.id !== id);
  if (next.length !== current.length) writeJson(st, recentKey(user), next);
}

export function readWizardDefaults(st: StorageLike, user: string): WizardDefaults {
  const data = readJson(st, defaultsKey(user));
  if (!isRecord(data)) return {};
  const out: WizardDefaults = {};
  if (isRecord(data.mailConfigByChannel)) {
    const byChannel: Partial<Record<'EMAIL' | 'PEC', string>> = {};
    for (const ch of ['EMAIL', 'PEC'] as const) {
      const id = data.mailConfigByChannel[ch];
      if (typeof id === 'string' && id) byChannel[ch] = id;
    }
    if (Object.keys(byChannel).length > 0) out.mailConfigByChannel = byChannel;
  }
  if (typeof data.ioServiceId === 'string' && data.ioServiceId) out.ioServiceId = data.ioServiceId;
  return out;
}

export function saveWizardDefaults(st: StorageLike, user: string, d: WizardDefaults): void {
  writeJson(st, defaultsKey(user), d);
}

/** localStorage del browser, o null se non accessibile (es. bloccato dal browser). */
export function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
