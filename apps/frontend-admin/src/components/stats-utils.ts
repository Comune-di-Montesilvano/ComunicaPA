// Costanti e formattatori condivisi tra Statistiche e Dashboard (senza componenti:
// stats-ui.tsx esporta solo componenti, per il Fast Refresh di Vite).

// ─── Palette grafici: fissa per entità, mai per posizione (validata dataviz) ───
// I colori del registro canali (loghi/badge) sono troppo vicini tra loro per
// un grafico (PEC e App IO sono due blu quasi identici): qui serve una
// palette categorica distinguibile anche con daltonismo.
// Le serie restano uguali nei due temi (≥3:1 anche sul fondo scuro #16212e);
// il rosso critico scende a 2.9:1 sul fondo scuro e passa per il ruolo del tema.
export const CHART = {
  blue: '#2a78d6', // theme-ok: serie validata, 3.7:1 sul fondo scuro
  orange: '#eb6834', // theme-ok: serie validata, 5.1:1 sul fondo scuro
  aqua: '#1baf7a', // theme-ok: serie validata, 5.8:1 sul fondo scuro
  yellow: '#eda100', // theme-ok: serie validata, 7.5:1 sul fondo scuro
  magenta: '#e87ba4', // theme-ok: serie validata, 6.0:1 sul fondo scuro
  green: '#008300', // theme-ok: serie validata, 3.3:1 sul fondo scuro
  grey: '#94a3b8', // theme-ok: serie validata, 6.3:1 sul fondo scuro
  /** Stato "critico" riservato ai fallimenti, mai usato come colore di serie. */
  critical: 'var(--bo-data-critical)',
};
/** Etichette degli assi recharts (in chiaro il #666 predefinito di recharts). */
export const AXIS_INK = 'var(--bo-chart-axis)';
const CHANNEL_ORDER = ['EMAIL', 'PEC', 'APP_IO', 'SEND', 'POSTAL', 'CITIZEN_PORTAL'];
const CHANNEL_COLOR: Record<string, string> = {
  EMAIL: CHART.blue,
  PEC: CHART.orange,
  APP_IO: CHART.aqua,
  SEND: CHART.yellow,
  POSTAL: CHART.magenta,
  CITIZEN_PORTAL: CHART.green,
};
export const channelColor = (c: string) => CHANNEL_COLOR[(c || '').toUpperCase()] ?? CHART.grey;
export const channelRank = (c: string) => {
  const i = CHANNEL_ORDER.indexOf((c || '').toUpperCase());
  return i === -1 ? CHANNEL_ORDER.length : i;
};

// ─── Formattazione ───
const MONTHS_IT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
/** "2026-09" → "set 26" */
export const formatMonth = (ym: string) => {
  const [y, m] = ym.split('-');
  return `${MONTHS_IT[Number(m) - 1] ?? m} ${y?.slice(2)}`;
};
/** "2026-09-24" → "24 set" */
export const formatDay = (ymd: string) => {
  const [, m, d] = ymd.split('-');
  return `${Number(d)} ${MONTHS_IT[Number(m) - 1] ?? m}`;
};
const nf = new Intl.NumberFormat('it-IT', { useGrouping: true });
export const fmt = (n: number) => nf.format(n);
export const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);
export const plural = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;
export const iso = (d: Date) => d.toISOString().slice(0, 10);
