// Impostazioni: campi obbligatori ancora vuoti dei moduli Email/PEC, App IO e
// Postalizzazione, nell'ordine del modulo. Il messaggio va sotto il campo, al
// posto dell'avviso generico al salvataggio. Regole invariate: vuoto = mancante.

export interface FieldProblem<F extends string> { field: F; message: string }

function collect<F extends string>(checks: ReadonlyArray<[F, boolean, string]>): FieldProblem<F>[] {
  return checks.filter(([, bad]) => bad).map(([field, , message]) => ({ field, message }));
}

// Stesso controllo di massima dell'<input type="email"> che il modulo usava prima
const EMAIL_RE = /^[^\s@]+@[^\s@]+$/;

export type MailConfigField = 'name' | 'fromAddress' | 'host';

export function missingMailConfigFields(c: { name?: string; fromAddress?: string; host?: string }): FieldProblem<MailConfigField>[] {
  return collect<MailConfigField>([
    ['name', !c.name, 'Inserisci il nome della configurazione.'],
    ['fromAddress', !c.fromAddress, 'Inserisci l\'indirizzo del mittente.'],
    ['fromAddress', !!c.fromAddress && !EMAIL_RE.test(c.fromAddress), 'Indirizzo del mittente non valido (es. noreply@ente.it).'],
    ['host', !c.host, 'Inserisci l\'host del server.'],
  ]);
}

export type IoServiceField = 'nome' | 'idService' | 'apiKeyPrimaria';

export function missingIoServiceFields(s: { nome?: string; idService?: string; apiKeyPrimaria?: string }): FieldProblem<IoServiceField>[] {
  return collect<IoServiceField>([
    ['nome', !s.nome, 'Inserisci il nome del servizio.'],
    ['idService', !s.idService, 'Inserisci l\'ID del servizio App IO.'],
    ['apiKeyPrimaria', !s.apiKeyPrimaria, 'Inserisci l\'API Key primaria.'],
  ]);
}

export type PostalProviderField = 'name' | 'baseUrl' | 'username';

export function missingPostalProviderFields(p: { name?: string; baseUrl?: string; username?: string }): FieldProblem<PostalProviderField>[] {
  return collect<PostalProviderField>([
    ['name', !p.name, 'Inserisci il nome della configurazione.'],
    ['baseUrl', !p.baseUrl, 'Inserisci l\'URL del web service.'],
    ['username', !p.username, 'Inserisci l\'utente.'],
  ]);
}

/** Messaggio del campo, se ha un problema. */
export function problemOf<F extends string>(problems: FieldProblem<F>[], field: F): string | undefined {
  return problems.find(p => p.field === field)?.message;
}
