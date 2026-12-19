// Quando animare un cambio di route (View Transition tra le viste) e in che
// direzione scorrono gli step del wizard. Logica pura, testata in node.

import type { NavOrigin } from '../navigation';
import type { Route } from '../routes';

/**
 * Chiave di "pagina": cambia solo quando cambia ciò che l'operatore vede come
 * pagina (vista, campagna, bozza, modalità del wizard, scansione). Tab delle
 * Impostazioni e ancore della Guida restano la stessa pagina.
 */
function pageKey(route: Route): string {
  switch (route.view) {
    case 'campaign-detail': return `campaign-detail:${route.campaignId}`;
    // Nuovo massivo e bozza sono la stessa schermata (il primo salvataggio riscrive
    // solo l'indirizzo); l'invio manuale nuovo è un'altra voce di menu.
    case 'invio-massivo-wizard':
      return !route.draftId && 'wizardMode' in route && route.wizardMode === 'singolo' ? 'wizard:singolo' : 'wizard';
    case 'reinvio-esito': return `reinvio-esito:${route.resendJobId}`;
    default: return route.view;
  }
}

/**
 * Transizione di pagina: solo cambiando pagina, mai all'avvio/login/correzione
 * dell'indirizzo né con keepEpoch (indirizzo riscritto sulla stessa schermata,
 * es. la bozza appena salvata).
 */
export function shouldAnimateRoute(prev: Route, next: Route, origin: NavOrigin, opts: { keepEpoch?: boolean } = {}): boolean {
  if (origin === 'boot' || opts.keepEpoch) return false;
  return pageKey(prev) !== pageKey(next);
}

export function wizStepDirection(prev: number, next: number): 'forward' | 'back' | null {
  if (next === prev) return null;
  return next > prev ? 'forward' : 'back';
}
