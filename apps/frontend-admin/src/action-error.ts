// Errori delle azioni nate da un bottone (ActionButton/ConfirmButton): il bottone
// trema e mostra nell'angolo il messaggio dell'errore rifiutato.
import { ApiAuthError } from './api';

/** Errore con un testo già pronto per l'operatore: il catch dell'azione lo lascia passare così com'è. */
export class ActionError extends Error {}

/** Esito di un'azione rifiutata: sessione scaduta → silenzio (il login lo gestisce api.ts). */
export function classifyActionError(err: unknown): 'silent' | 'error' {
  return err instanceof ApiAuthError ? 'silent' : 'error';
}

/**
 * Nel catch di un'azione nata da un bottone: ActionError e sessione scaduta → rilanciati
 * così come sono (il bottone tace sulla sessione scaduta, il login lo gestisce api.ts),
 * altro (rete, JSON) → rifiuta col testo generico dell'azione.
 */
export function rethrowAction(err: unknown, generic: string): never {
  throw err instanceof ActionError || err instanceof ApiAuthError ? err : new ActionError(generic);
}
