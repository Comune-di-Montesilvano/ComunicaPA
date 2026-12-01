/**
 * Quando ComunicaPA permette di annullare una notifica SEND. PN accetta
 * l'annullamento anche dopo il perfezionamento, noi no: solo finché la
 * raccomandata non è partita, la PEC non è stata consegnata e nessuno ha
 * aperto la notifica (App IO, web SEND, punto di ritiro RADD — tutte e tre
 * danno NOTIFICATION_VIEWED).
 */

/** Consegna al domicilio digitale (PEC) riuscita, o perfezionamento già avvenuto. */
const DIGITAL_DELIVERED = ['DIGITAL_SUCCESS_WORKFLOW', 'REFINEMENT'];

/** Categorie timeline PN: raccomandata affidata al recapitista o successive. */
const ANALOG_DEPARTED = [
  'SEND_ANALOG_DOMICILE',
  'SEND_SIMPLE_REGISTERED_LETTER',
  'SEND_ANALOG_PROGRESS',
  'SEND_ANALOG_FEEDBACK',
  'ANALOG_SUCCESS_WORKFLOW',
  'ANALOG_FAILURE_WORKFLOW',
  'COMPLETELY_UNREACHABLE',
];

export const SEND_CANCEL_VIEWED_MESSAGE = 'Il destinatario ha già aperto la notifica (App IO, sito SEND o punto di ritiro): non si può più annullare.';
export const SEND_CANCEL_ANALOG_MESSAGE = 'La raccomandata è già partita: la notifica non si può più annullare.';
export const SEND_CANCEL_DIGITAL_MESSAGE = 'La notifica è già stata consegnata via PEC: non si può più annullare.';

/** Motivo per cui l'annullamento non è consentito, null se consentito. */
export function sendCancelBlockReason(categories: Array<string | null | undefined>, sendStatus?: string | null): string | null {
  if (sendStatus === 'VIEWED' || categories.includes('NOTIFICATION_VIEWED')) return SEND_CANCEL_VIEWED_MESSAGE;
  if (categories.some((c) => !!c && ANALOG_DEPARTED.includes(c))) return SEND_CANCEL_ANALOG_MESSAGE;
  if (sendStatus === 'EFFECTIVE_DATE' || categories.some((c) => !!c && DIGITAL_DELIVERED.includes(c))) return SEND_CANCEL_DIGITAL_MESSAGE;
  return null;
}
