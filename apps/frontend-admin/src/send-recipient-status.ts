/**
 * Stato del destinatario di una campagna SEND come lo vede l'operatore.
 *
 * Per SEND lo stato interno "sent" scatta quando PN accetta la richiesta di
 * notifica, prima della validazione: lo IUN arriva solo dopo, e finché non
 * c'è la notifica non esiste ancora. Mostrare "Inviato" in quel momento è
 * fuorviante. Gli stati derivati seguono le fasi reali:
 *   queued + protocollo → protocollata, in attesa dell'invio a SEND
 *   sent senza IUN      → richiesta inviata, SEND la sta validando
 *   sent con IUN        → notifica depositata su SEND (lo stato di consegna
 *                         è nella colonna "Stato SEND")
 * Gli altri stati restano quelli interni.
 */
export type SendRecipientRow = {
  status: string;
  iun?: string | null;
  protocolNumber?: number | null;
};

export const SEND_RECIPIENT_STATUS_META: Record<string, { label: string; badge: string; title: string }> = {
  send_protocolled: {
    label: 'Protocollata',
    badge: 'bg-info',
    title: 'Protocollo assegnato, in attesa dell\'invio a SEND',
  },
  send_requested: {
    label: 'Richiesta inviata a SEND',
    badge: 'bg-info',
    title: 'SEND ha ricevuto la richiesta e la sta validando: lo IUN arriva dopo l\'accettazione',
  },
  send_deposited: {
    label: 'Depositata su SEND',
    badge: 'bg-success',
    title: 'Notifica accettata da SEND, IUN assegnato: lo stato di consegna è nella colonna Stato SEND',
  },
};

export function sendRecipientDisplayStatus(row: SendRecipientRow): string {
  if (row.status === 'sent') return row.iun ? 'send_deposited' : 'send_requested';
  if (row.status === 'queued' && row.protocolNumber != null) return 'send_protocolled';
  return row.status;
}
