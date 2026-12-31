// apps/backend/src/legal-attention/send-reminders.util.ts
/**
 * Solleciti all'assistenza SEND: notifiche ancora in consegna per PN ma con un
 * esito già noto da N giorni, comunicato dal recapitista senza che PN lo abbia
 * confermato (codici A/D, manca la ricevuta) oppure letto sul tracking di
 * Poste. PN perfeziona solo con la ricevuta scansionata.
 */
import { escapeCsvField } from '../campaigns/csv.util.js';
import { sendDeliveringSinceSql } from '../channels/send/send-delivering-since.util.js';

export const DEFAULT_REMINDER_DAYS = 15;
const MAX_REMINDER_DAYS = 365;
const DAY_MS = 86_400_000;

export interface SendReminderRow {
  iun: string;
  campaign_name: string;
  delivering_since: Date | null;
  last_event: string | null;
  last_event_at: Date | null;
  letter_code: string | null;
  pre_code: string | null;
  pre_at: Date | null;
  poste_status: 'delivered' | 'returned' | null;
  poste_at: Date | null;
}

/** Intero 1-365: il valore finisce nel testo SQL, mai input grezzo. */
export function normalizeReminderDays(raw: string | undefined): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_REMINDER_DAYS) : DEFAULT_REMINDER_DAYS;
}

/**
 * Esito senza conferma: codice A/D del recapitista non seguito da un
 * SEND_ANALOG_FEEDBACK. RECAG011A è "in giacenza", non un esito. Stessa regola
 * di pendingOutcomeOf (frontend-admin, send-timeline.ts).
 */
export function sendRemindersSql(days: number, extraWhere = ''): string {
  const limit = `now() - interval '${days} days'`;
  return `SELECT x.iun, x.campaign_name, x.delivering_since, x.last_event, x.last_event_at, x.letter_code, x.pre_code, x.pre_at,
      p.status AS poste_status, COALESCE(p.outcome_at, p.delivered_at, p.last_checked_at) AS poste_at
    FROM (
      SELECT na.id, na.iun, c.name AS campaign_name, ${sendDeliveringSinceSql('na')} AS delivering_since,
        ev.last_event, ev.last_event_at, ev.letter_code,
        CASE WHEN ev.feedback_at IS NULL OR ev.feedback_at < ev.pre_at THEN ev.pre_code END AS pre_code,
        CASE WHEN ev.feedback_at IS NULL OR ev.feedback_at < ev.pre_at THEN ev.pre_at END AS pre_at
      FROM notification_attempts na
      JOIN recipients r ON r.id = na.recipient_id
      JOIN campaigns c ON c.id = r.campaign_id
      CROSS JOIN LATERAL (
        SELECT
          (array_agg(COALESCE(e.code, e.category) ORDER BY e.at DESC))[1] AS last_event,
          max(e.at) AS last_event_at,
          (array_agg(e.letter ORDER BY e.at DESC) FILTER (WHERE e.letter <> ''))[1] AS letter_code,
          (array_agg(e.code ORDER BY e.at DESC) FILTER (WHERE e.pre))[1] AS pre_code,
          max(e.at) FILTER (WHERE e.pre) AS pre_at,
          max(e.at) FILTER (WHERE e.category = 'SEND_ANALOG_FEEDBACK') AS feedback_at
        FROM (
          SELECT t->>'code' AS code, t->>'category' AS category, NULLIF(t->>'at', '')::timestamptz AS at, t->>'registeredLetterCode' AS letter,
            (t->>'category' = 'SEND_ANALOG_PROGRESS' AND t->>'code' ~ '^REC[A-Z]+[0-9]{3}[AD]$' AND t->>'code' <> 'RECAG011A') AS pre
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(na.send_timeline) = 'array' THEN na.send_timeline ELSE '[]'::jsonb END) t
        ) e
        WHERE e.at IS NOT NULL
      ) ev
      WHERE na.channel_type = 'SEND' AND na.send_status = 'DELIVERING' AND na.iun IS NOT NULL
        AND c.is_test = false AND r.status NOT IN ('cancelled', 'skipped')
        AND NOT EXISTS (SELECT 1 FROM notification_attempts newer WHERE newer.recipient_id = na.recipient_id AND newer.attempt_number > na.attempt_number)
        ${extraWhere ? `AND ${extraWhere}` : ''}
    ) x
    LEFT JOIN postal_poste_tracking p ON p.attempt_id = x.id AND p.tracking_code = x.letter_code AND p.status IN ('delivered', 'returned')
    WHERE x.pre_at <= ${limit} OR COALESCE(p.outcome_at, p.delivered_at, p.last_checked_at) <= ${limit}
    ORDER BY x.delivering_since, x.iun`;
}

const HEADERS = ['IUN', 'Campagna', 'In consegna dal', 'Giorni in consegna', 'Raccomandata', 'Ultimo evento SEND', 'Data ultimo evento', 'Esito Poste', 'Data esito Poste', 'Motivo del sollecito'];

function day(d: Date | null): string {
  return d ? d.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
}

function reasonOf(r: SendReminderRow): string {
  if (!r.pre_code) return 'Esito presente su Poste, mai trasmesso a SEND';
  return `Esito comunicato dal recapitista (${r.pre_code})${r.poste_status ? ' e presente su Poste' : ''}, non confermato da SEND`;
}

/** Nessun dato personale del destinatario: il file va all'assistenza SEND. */
export function buildSendRemindersCsv(rows: SendReminderRow[], now: Date): string {
  const lines = rows.map((r) => [
    r.iun,
    r.campaign_name,
    day(r.delivering_since),
    r.delivering_since ? String(Math.floor((now.getTime() - r.delivering_since.getTime()) / DAY_MS)) : '',
    r.letter_code ?? '',
    r.last_event ?? '',
    day(r.last_event_at),
    r.poste_status === 'delivered' ? 'Consegnata' : r.poste_status === 'returned' ? 'Restituita al mittente' : '',
    day(r.poste_at),
    reasonOf(r),
  ]);
  return [HEADERS, ...lines].map((l) => l.map(escapeCsvField).join(';')).join('\n');
}
