/**
 * SQL: da quando una SEND è in consegna (DELIVERING) secondo lo storico PN.
 * Mai send_status_updated_at: un ri-sync la sposta. Senza storico ripiega
 * sulla data di invio. `na` = alias di notification_attempts.
 */
export function sendDeliveringSinceSql(na: string): string {
  return `COALESCE((
    SELECT max(NULLIF(h->>'activeFrom', '')::timestamptz)
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${na}.send_status_history) = 'array' THEN ${na}.send_status_history ELSE '[]'::jsonb END) h
    WHERE h->>'status' = 'DELIVERING'
  ), ${na}.sent_at, ${na}.created_at)`;
}
