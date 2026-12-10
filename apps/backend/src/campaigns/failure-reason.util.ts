/** Etichetta usata quando un tentativo fallito non ha nessun messaggio. */
export const UNKNOWN_FAILURE_REASON = 'Errore sconosciuto';

const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const ISO_TIMESTAMP_RE = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b/g;
const TRACE_ID_RE = /"traceId"\s*:\s*"[^"]*"/g;
const TIMESTAMP_FIELD_RE = /"timestamp"\s*:\s*"[^"]*"/g;

/** Dettagli degli errori nel corpo JSON di una risposta (formato Problem di PN/SEND). */
function extractProblemDetails(message: string): string | null {
  const start = message.indexOf('{');
  if (start < 0) return null;
  let body: unknown;
  try {
    body = JSON.parse(message.slice(start));
  } catch {
    return null;
  }
  if (!body || typeof body !== 'object') return null;
  const errors = (body as { errors?: unknown }).errors;
  if (!Array.isArray(errors) || errors.length === 0) return null;
  const parts = errors
    .map((e) => {
      if (!e || typeof e !== 'object') return '';
      const { code, detail } = e as { code?: unknown; detail?: unknown };
      const c = typeof code === 'string' ? code : '';
      const d = typeof detail === 'string' ? detail : '';
      return c && d ? `${c}: ${d}` : c || d;
    })
    .filter((p) => p.length > 0);
  if (parts.length === 0) return null;
  const prefix = message.slice(0, start).replace(/[\s—-]+$/u, '').trim();
  return `${prefix ? `${prefix} — ` : ''}${Array.from(new Set(parts)).join('; ')}`;
}

/**
 * Motivo di errore normalizzato per raggruppare i destinatari falliti: lo
 * stesso errore restituito da un servizio esterno cambia a ogni chiamata
 * per traceId, timestamp o identificativi (es. SEND/PN), e raggruppato così
 * com'è produceva un gruppo da 1 per ogni invio. Si tiene il motivo
 * (codice e dettaglio dell'errore), si tolgono i valori che cambiano.
 */
export function failureReasonKey(errorMessage: string | null | undefined): string {
  const raw = (errorMessage ?? '').trim();
  if (!raw) return UNKNOWN_FAILURE_REASON;
  const problem = extractProblemDetails(raw);
  if (problem) return problem;
  return raw
    .replace(TRACE_ID_RE, '"traceId":"…"')
    .replace(TIMESTAMP_FIELD_RE, '"timestamp":"…"')
    .replace(ISO_TIMESTAMP_RE, '…')
    .replace(UUID_RE, '…');
}
