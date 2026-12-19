// Impostazioni: campi obbligatori ancora vuoti dei moduli Email/PEC, App IO e
// Postalizzazione, nell'ordine del modulo. Il messaggio va sotto il campo, al
// posto dell'avviso generico al salvataggio. Regole invariate: vuoto = mancante.

export interface FieldProblem<F extends string> { field: F; message: string }

function collect<F extends string>(checks: ReadonlyArray<[F, boolean, string]>): FieldProblem<F>[] {
  return checks.filter(([, bad]) => bad).map(([field, , message]) => ({ field, message }));
}

// Controllo di massima ("qualcosa@qualcosa"), più largo dell'<input type="email"> nativo:
// l'indirizzo vero lo valida il server al salvataggio.
const EMAIL_RE = /^[^\s@]+@[^\s@]+$/;

export type MailConfigField = 'name' | 'fromAddress' | 'host' | 'port' | 'batchSize' | 'batchIntervalSeconds';

const isIntInRange = (n: number | undefined, min: number, max = Number.MAX_SAFE_INTEGER): boolean =>
  typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;

export function missingMailConfigFields(c: {
  name?: string; fromAddress?: string; host?: string;
  port?: number; batchSize?: number; batchIntervalSeconds?: number;
}): FieldProblem<MailConfigField>[] {
  return collect<MailConfigField>([
    ['name', !c.name, 'Inserisci il nome della configurazione.'],
    ['fromAddress', !c.fromAddress, 'Inserisci l\'indirizzo del mittente.'],
    ['fromAddress', !!c.fromAddress && !EMAIL_RE.test(c.fromAddress), 'Indirizzo del mittente non valido (es. noreply@ente.it).'],
    ['host', !c.host, 'Inserisci l\'host del server.'],
    ['port', !isIntInRange(c.port, 1, 65535), 'Inserisci una porta tra 1 e 65535.'],
    ['batchSize', !isIntInRange(c.batchSize, 1), 'Inserisci almeno 1 messaggio per batch.'],
    ['batchIntervalSeconds', !isIntInRange(c.batchIntervalSeconds, 1), 'Inserisci almeno 1 secondo.'],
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
