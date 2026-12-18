// Mappa indirizzi <-> viste del backoffice (History API, niente router esterno).

export type View = 'dashboard' | 'invio-massivo' | 'invio-massivo-wizard' | 'statistiche' | 'notifiche-ricerca' | 'cerca-domicilio' | 'verifica-domicili' | 'template-dashboard' | 'impostazioni' | 'campaign-detail' | 'audit-logs' | 'arricchimento' | 'guida' | 'ricerca-iun-send' | 'reinvio-esito';

export type SettingsTab = 'personalizzazione' | 'smtp' | 'pec' | 'app-io' | 'pdnd' | 'send' | 'inad' | 'anpr' | 'protocollo' | 'postalizzazione' | 'firma-remota' | 'external-api' | 'oidc' | 'motori';

export const SETTINGS_TABS: readonly SettingsTab[] = ['personalizzazione', 'smtp', 'pec', 'app-io', 'pdnd', 'send', 'inad', 'anpr', 'protocollo', 'postalizzazione', 'firma-remota', 'external-api', 'oidc', 'motori'];

export type WizardMode = 'massivo' | 'singolo';

export type Route =
  | { view: Exclude<View, 'campaign-detail' | 'invio-massivo-wizard' | 'impostazioni' | 'guida' | 'reinvio-esito'> }
  | { view: 'campaign-detail'; campaignId: string }
  | { view: 'invio-massivo-wizard'; draftId: null; wizardMode: WizardMode }
  | { view: 'invio-massivo-wizard'; draftId: string }
  | { view: 'impostazioni'; settingsTab: SettingsTab | null } // null = personalizzazione (canonico)
  | { view: 'guida'; guidaAnchor: string | null }
  | { view: 'reinvio-esito'; resendJobId: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SIMPLE_PATHS: Record<string, Route> = {
  '/': { view: 'dashboard' },
  '/campagne': { view: 'invio-massivo' },
  '/statistiche': { view: 'statistiche' },
  '/notifiche': { view: 'notifiche-ricerca' },
  '/domicili/cerca': { view: 'cerca-domicilio' },
  '/domicili/verifica': { view: 'verifica-domicili' },
  '/template': { view: 'template-dashboard' },
  '/audit': { view: 'audit-logs' },
  '/arricchimento': { view: 'arricchimento' },
  '/send/iun': { view: 'ricerca-iun-send' },
};

export function routeToPath(route: Route): string {
  switch (route.view) {
    case 'dashboard': return '/';
    case 'invio-massivo': return '/campagne';
    case 'campaign-detail': return `/campagne/${encodeURIComponent(route.campaignId)}`;
    case 'invio-massivo-wizard':
      if (route.draftId) return `/campagne/${encodeURIComponent(route.draftId)}/bozza`;
      return 'wizardMode' in route && route.wizardMode === 'singolo' ? '/campagne/nuova/singolo' : '/campagne/nuova';
    case 'statistiche': return '/statistiche';
    case 'notifiche-ricerca': return '/notifiche';
    case 'cerca-domicilio': return '/domicili/cerca';
    case 'verifica-domicili': return '/domicili/verifica';
    case 'template-dashboard': return '/template';
    case 'audit-logs': return '/audit';
    case 'arricchimento': return '/arricchimento';
    case 'ricerca-iun-send': return '/send/iun';
    case 'impostazioni':
      return route.settingsTab && route.settingsTab !== 'personalizzazione' ? `/impostazioni/${route.settingsTab}` : '/impostazioni';
    case 'guida': return route.guidaAnchor ? `/aiuto#${encodeURIComponent(route.guidaAnchor)}` : '/aiuto';
    case 'reinvio-esito': return `/reinvio/${encodeURIComponent(route.resendJobId)}`;
  }
}

export function pathToRoute(pathname: string, hash = ''): Route | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const simple = SIMPLE_PATHS[path];
  if (simple) return { ...simple };
  const seg = path.split('/').filter(Boolean);
  if (seg[0] === 'campagne') {
    if (seg.length === 2 && seg[1] === 'nuova') return { view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' };
    if (seg.length === 3 && seg[1] === 'nuova' && seg[2] === 'singolo') return { view: 'invio-massivo-wizard', draftId: null, wizardMode: 'singolo' };
    if (seg.length === 2 && UUID_RE.test(seg[1])) return { view: 'campaign-detail', campaignId: seg[1] };
    if (seg.length === 3 && seg[2] === 'bozza' && UUID_RE.test(seg[1])) return { view: 'invio-massivo-wizard', draftId: seg[1] };
    return null;
  }
  if (seg[0] === 'impostazioni' && seg.length <= 2) {
    const tab = seg[1] as SettingsTab | undefined;
    const valid = tab && tab !== 'personalizzazione' && SETTINGS_TABS.includes(tab);
    return { view: 'impostazioni', settingsTab: valid ? tab : null };
  }
  if (seg.length === 1 && seg[0] === 'aiuto') {
    let anchor: string | null = null;
    if (hash.length > 1) {
      try { anchor = decodeURIComponent(hash.slice(1)); } catch { anchor = hash.slice(1); }
    }
    return { view: 'guida', guidaAnchor: anchor };
  }
  if (seg.length === 2 && seg[0] === 'reinvio' && UUID_RE.test(seg[1])) return { view: 'reinvio-esito', resendJobId: seg[1] };
  return null;
}

// L'indirizzo è già nella forma che routeToPath produrrebbe (niente slash
// finale, tab di Impostazioni valido, percorso noto). La Guida resta com'è:
// l'ancora arriva dai link del Markdown e non va riscritta.
export function isCanonicalPath(pathname: string, hash: string): boolean {
  const route = pathToRoute(pathname, hash);
  if (!route) return false;
  if (route.view === 'guida') return true;
  return routeToPath(route) === pathname + hash;
}

export function routeKey(route: Route): string {
  return routeToPath(route);
}

/** Tab delle Impostazioni aperto dall'indirizzo (/impostazioni/:tab); fuori dalle Impostazioni o senza tab: personalizzazione. */
export function settingsTabOf(route: Route): SettingsTab {
  return route.view === 'impostazioni' ? (route.settingsTab ?? 'personalizzazione') : 'personalizzazione';
}

export const ADMIN_ONLY_VIEWS: ReadonlySet<View> = new Set<View>(['impostazioni']);

export const VIEW_TITLES: Record<View, string> = {
  dashboard: 'Dashboard',
  'invio-massivo': 'Lista Campagne',
  'invio-massivo-wizard': 'Nuovo invio',
  statistiche: 'Statistiche',
  'notifiche-ricerca': 'Ricerca Notifiche',
  'cerca-domicilio': 'Verifica Anagrafica',
  'verifica-domicili': 'Verifica Domicili Digitali',
  'template-dashboard': 'Template',
  impostazioni: 'Impostazioni',
  'campaign-detail': 'Dettaglio campagna',
  'audit-logs': 'Registro Attività',
  arricchimento: 'Arricchimento Tracciati',
  guida: 'Guida',
  'ricerca-iun-send': 'Ricerca IUN SEND',
  'reinvio-esito': 'Esito reinvio',
};

// Titolo della scheda: "<vista> — <ente> — ComunicaPA Admin"; nel dettaglio
// campagna il titolo di vista è il nome della campagna. Ente assente → omesso.
export function documentTitle(view: View, opts: { ente?: string | null; campaignName?: string | null }): string {
  const viewTitle = (view === 'campaign-detail' && opts.campaignName?.trim()) || VIEW_TITLES[view];
  const ente = opts.ente?.trim();
  return [viewTitle, ente, 'ComunicaPA Admin'].filter(Boolean).join(' — ');
}

export function isPlainClick(e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean }): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.defaultPrevented;
}
