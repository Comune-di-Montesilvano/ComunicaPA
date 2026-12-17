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

/**
 * Campagne di reinvio che «occupano» il destinatario originale
 * `recipientIdExpr` (espressione SQL uuid): una nuova bozza di reinvio non
 * deve includerlo. Colonne: id, name, status (della campagna), sent (reinvio partito), created_at.
 * - riga con rif_reinvio in una campagna non di prova: partita (sent),
 *   oppure ancora da inviare in una campagna non annullata né fallita;
 * - riga di una verifica entrata in una bozza che esiste ancora
 *   (resend_scan_items.draft_campaign_id): copre la bozza prima che il
 *   wizard ne crei i destinatari.
 * Un reinvio fallito, annullato o una bozza eliminata liberano la riga.
 */
export const resendTrackingCampaignsSql = (recipientIdExpr: string): string => `
  SELECT ct.id, ct.name, ct.status, rt.status = 'sent' AS sent, ct.created_at
    FROM recipients rt JOIN campaigns ct ON ct.id = rt.campaign_id
   WHERE ${RESEND_REF_INDEX_PREDICATE('rt')} AND rt.extra_data->>'${RESEND_REF_KEY}' = (${recipientIdExpr})::text
     AND ct.is_test = false
     AND (rt.status = 'sent' OR (rt.status IN ('pending', 'queued', 'pending_review') AND ct.status NOT IN ('cancelled', 'failed')))
  UNION ALL
  SELECT cd.id, cd.name, cd.status, false AS sent, cd.created_at
    FROM resend_scan_items it JOIN campaigns cd ON cd.id = it.draft_campaign_id
   WHERE it.recipient_id = ${recipientIdExpr} AND cd.status = 'draft'`;

/** Condizione SQL «destinatario già in un reinvio» (vedi resendTrackingCampaignsSql). */
export const resendTrackedSql = (recipientIdExpr: string): string =>
  `EXISTS (${resendTrackingCampaignsSql(recipientIdExpr)})`;

/** JSON `{ id, name, status, sent }` della campagna di reinvio da mostrare (partita prima, poi la più recente), o NULL. */
export const resendTrackingCampaignJsonSql = (recipientIdExpr: string): string =>
  `(SELECT json_build_object('id', x.id, 'name', x.name, 'status', x.status, 'sent', x.sent)
      FROM (${resendTrackingCampaignsSql(recipientIdExpr)}) x
     ORDER BY x.sent DESC, x.created_at DESC LIMIT 1)`;
