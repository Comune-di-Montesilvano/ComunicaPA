// Errori delle azioni nate da un bottone (ActionButton/ConfirmButton): il bottone
// trema e mostra nell'angolo il messaggio dell'errore rifiutato.
import { ApiAuthError } from './api';

/** Errore con un testo già pronto per l'operatore: il catch dell'azione lo lascia passare così com'è. */
export class ActionError extends Error {}

/**
 * Nel catch di un'azione nata da un bottone: sessione scaduta → nessun avviso (il login
 * lo gestisce api.ts), ActionError → rilanciato col suo testo, altro (rete, JSON) →
 * rifiuta col testo generico dell'azione.
 */
export function rethrowAction(err: unknown, generic: string): void {
  if (err instanceof ApiAuthError) return;
  throw err instanceof ActionError ? err : new ActionError(generic);
}
