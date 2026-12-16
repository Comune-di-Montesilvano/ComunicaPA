/**
 * Collegamento reinvio → destinatario originale. La bozza di reinvio
 * (resend-draft-csv.util.ts) scrive l'id del destinatario originale nella
 * colonna `rif_reinvio`; il wizard la conserva come colonna non mappata e
 * finisce in recipients.extra_data. Indice: idx_recipients_rif_reinvio.
 */
export const RESEND_REF_KEY = 'rif_reinvio';

/**
 * Reinvii che contano come «Rimandato»: riga partita davvero (status sent)
 * in una campagna non di prova. Una bozza mai lanciata, un invio fallito o
 * ancora in coda non cambiano lo stato dell'originale.
 */
/** Il predicato `?` ripete quello dell'indice parziale: senza, Postgres non lo usa. */
export const RESEND_REF_INDEX_PREDICATE = (alias: string): string => `${alias}.extra_data ? '${RESEND_REF_KEY}'`;

export const RESENT_JOIN_SQL = `FROM recipients rr JOIN campaigns rc ON rc.id = rr.campaign_id
  WHERE ${RESEND_REF_INDEX_PREDICATE('rr')} AND rr.extra_data->>'${RESEND_REF_KEY}' = r.id::text AND rr.status = 'sent' AND rc.is_test = false`;

/** Condizione SQL «r è stato rimandato» (alias r = recipients della campagna originale). */
export const RESENT_EXISTS_SQL = `EXISTS (SELECT 1 ${RESENT_JOIN_SQL})`;
