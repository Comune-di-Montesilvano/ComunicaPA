// Errori delle azioni nate da un bottone (ActionButton/ConfirmButton): il bottone
// trema e mostra nell'angolo il messaggio dell'errore rifiutato.
import { ApiAuthError } from './api';
import { errorMessage } from './error-message';

/** Errore con un testo già pronto per l'operatore: il catch dell'azione lo lascia passare così com'è. */
export class ActionError extends Error {}

/** L'operatore ha annullato l'azione (es. chiude un dialogo): il bottone torna fermo, senza spunta né avviso. */
export class ActionCancelled extends Error {
  constructor() {
    super('Azione annullata');
  }
}

/** Esito di un'azione rifiutata: sessione scaduta o annullo → silenzio (il login lo gestisce api.ts). */
export function classifyActionError(err: unknown): 'silent' | 'error' {
  return err instanceof ApiAuthError || err instanceof ActionCancelled ? 'silent' : 'error';
}

/**
 * Nel catch di un'azione nata da un bottone: ActionError e sessione scaduta → rilanciati
 * così come sono (il bottone tace sulla sessione scaduta, il login lo gestisce api.ts),
 * altro (rete, JSON) → rifiuta col testo generico dell'azione.
 */
export function rethrowAction(err: unknown, generic: string): never {
  throw err instanceof ActionError || err instanceof ApiAuthError || err instanceof ActionCancelled ? err : new ActionError(generic);
}

/**
 * Nel catch di un'azione che mostra già un messaggio in linea: fa fallire comunque il bottone
 * (scossa + avviso, mai spunta). Sessione scaduta e annullo passano così come sono.
 */
export function failAction(err: unknown, fallback: string): never {
  if (err instanceof ApiAuthError || err instanceof ActionError || err instanceof ActionCancelled) throw err;
  throw new ActionError(errorMessage(err, fallback));
}
