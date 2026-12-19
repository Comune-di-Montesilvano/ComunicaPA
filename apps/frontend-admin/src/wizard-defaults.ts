// Default del passo 1 del wizard campagna (logica pura, testata in tests/wizard-defaults.spec.ts).

type MailConfigRef = { id: string; type: 'EMAIL' | 'PEC'; active: boolean; isDefault: boolean };

/**
 * Mittente da mostrare per il canale scelto. Con EMAIL/PEC, se il valore attuale è vuoto
 * o appartiene all'altro tipo (es. passaggio EMAIL → PEC), propone la configurazione attiva
 * predefinita del canale, altrimenti la prima attiva. Un valore dello stesso tipo resta
 * com'è (bozza riaperta, scelta dell'operatore). Elenco non ancora caricato → nessun cambio.
 * `remembered` (solo per una campagna nuova): ultimo mittente scelto dall'operatore per il
 * canale, proposto prima del predefinito se ancora configurato, attivo e dello stesso tipo.
 */
export function pickWizardMailConfigId(
  configs: readonly MailConfigRef[],
  channel: string,
  current: string,
  remembered?: string,
): string {
  if (channel !== 'EMAIL' && channel !== 'PEC') return current;
  if (configs.length === 0) return current;
  const cur = configs.find((c) => c.id === current);
  if (current && (!cur || cur.type === channel)) return current;
  const def =
    configs.find((c) => remembered && c.id === remembered && c.type === channel && c.active) ??
    configs.find((c) => c.type === channel && c.active && c.isDefault) ??
    configs.find((c) => c.type === channel && c.active);
  return def?.id ?? '';
}

/**
 * Co-consegna App IO senza alcun servizio configurato: non può essere attiva (il passo 1
 * resterebbe bloccato sul servizio obbligatorio) → "none". Prima che l'elenco servizi sia
 * caricato non si tocca nulla.
 */
export function coDeliveryModeWithServices<M extends string>(
  mode: M | 'none',
  servicesLoaded: boolean,
  servicesCount: number,
): M | 'none' {
  return servicesLoaded && servicesCount === 0 ? 'none' : mode;
}

/**
 * Servizio App IO ricordato (solo per una campagna nuova): proposto se il campo è vuoto e il
 * servizio è ancora configurato; altrimenti il campo resta com'è.
 */
export function pickRememberedIoServiceId(
  services: readonly { id: string }[],
  current: string,
  remembered: string | undefined,
): string {
  if (current || !remembered) return current;
  return services.some((s) => s.id === remembered) ? remembered : current;
}

/**
 * Fermo "una volta sola": in un wizard nuovo il valore ricordato per `key` si propone al
 * massimo una volta. `pick` riceve il ricordato (o undefined se già usato) e restituisce il
 * valore del campo; il fermo si chiude solo se il ricordato è stato davvero applicato, così
 * un elenco non ancora caricato non lo consuma. Un campo svuotato dopo la proposta non
 * ritorna al ricordato. `used` va svuotato a ogni wizard nuovo.
 */
export function pickRememberedOnce(
  used: Set<string>,
  key: string,
  remembered: string | undefined,
  pick: (remembered: string | undefined) => string,
): string {
  const offered = remembered && !used.has(key) ? remembered : undefined;
  const value = pick(offered);
  if (offered && value === offered) used.add(key);
  return value;
}
