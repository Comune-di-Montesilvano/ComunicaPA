// Regole di navigazione del backoffice: funzione pura + adattatore History API.
import { ADMIN_ONLY_VIEWS, routeKey, type Route, type WizardMode } from './routes';

export type NavOrigin = 'click' | 'pop' | 'boot' | 'auto';
// redirect: rinvii d'errore/guardie e cambio tab — replace, nessun reset, nessuno scroll
export type NavIntent = 'new-wizard' | 'duplicate' | 'leave-wizard' | 'redirect' | undefined;
export type Tri = 'unknown' | 'yes' | 'no';

export interface NavContext {
  origin: NavOrigin;
  intent?: NavIntent;
  current: Route | null;
  role: string | null;
  sendIunLookup: Tri;
  wizardInMemory: { mode: WizardMode; campaignId: string | null } | null;
}

export interface NavDecision {
  route: Route;
  history: 'push' | 'replace' | 'none';
  resetWizard: boolean;
  resetViewState: boolean;
  scrollTop: boolean;
}

const DASHBOARD: Route = { view: 'dashboard' };

export function resolveNavigation(target: Route | null, ctx: NavContext): NavDecision {
  const fallback: NavDecision = { route: { ...DASHBOARD }, history: 'replace', resetWizard: false, resetViewState: false, scrollTop: false };
  if (!target) return fallback;
  // Guardie: sempre replace verso la dashboard.
  if (ADMIN_ONLY_VIEWS.has(target.view) && ctx.role !== 'admin') return fallback;
  if (target.view === 'ricerca-iun-send' && ctx.sendIunLookup === 'no') return fallback;

  const newWizard = ctx.intent === 'new-wizard';
  if (ctx.current && routeKey(ctx.current) === routeKey(target)) {
    return { route: target, history: 'none', resetWizard: newWizard, resetViewState: false, scrollTop: false };
  }
  if (ctx.intent === 'redirect') {
    return { route: target, history: 'replace', resetWizard: false, resetViewState: false, scrollTop: false };
  }

  const inWizard = ctx.current?.view === 'invio-massivo-wizard' && target.view === 'invio-massivo-wizard';
  let history: NavDecision['history'];
  if (ctx.origin === 'pop') history = 'none';
  else if (ctx.origin === 'boot' || ctx.intent === 'leave-wizard' || inWizard) history = 'replace';
  else history = 'push';

  let resetWizard = newWizard;
  if (ctx.origin === 'pop' && target.view === 'invio-massivo-wizard' && target.draftId === null && 'wizardMode' in target) {
    resetWizard = shouldResetWizardOnEntry(target.wizardMode, ctx.wizardInMemory);
  }

  const passive = ctx.origin === 'pop' || ctx.origin === 'boot' || (inWizard && ctx.origin !== 'click');
  return { route: target, history, resetWizard, resetViewState: !passive, scrollTop: !passive };
}

// Ingresso passivo (Indietro/Avanti, refresh) su /campagne/nuova[/singolo]:
// il wizard in memoria resta solo se mai salvato e della stessa modalità.
export function shouldResetWizardOnEntry(mode: WizardMode, mem: NavContext['wizardInMemory']): boolean {
  return !(mem && mem.campaignId === null && mem.mode === mode);
}

export interface HistoryPort {
  push(path: string): void;
  replace(path: string): void;
  current(): { pathname: string; hash: string };
  onPop(cb: () => void): () => void;
}

export function browserHistory(win: Pick<Window, 'history' | 'location' | 'addEventListener' | 'removeEventListener'> = window): HistoryPort {
  return {
    push: (path) => win.history.pushState(null, '', path),
    replace: (path) => win.history.replaceState(null, '', path),
    current: () => ({ pathname: win.location.pathname, hash: win.location.hash }),
    onPop: (cb) => {
      const handler = () => cb();
      win.addEventListener('popstate', handler);
      return () => win.removeEventListener('popstate', handler);
    },
  };
}
