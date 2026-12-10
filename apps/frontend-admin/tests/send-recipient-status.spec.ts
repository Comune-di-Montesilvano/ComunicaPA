import { describe, it, expect } from 'vitest';
import { SEND_RECIPIENT_STATUS_META, sendRecipientDisplayStatus } from '../src/send-recipient-status';

describe('sendRecipientDisplayStatus', () => {
  it('inviato senza IUN = richiesta inviata, non ancora notificata', () => {
    expect(sendRecipientDisplayStatus({ status: 'sent', iun: null, protocolNumber: 84638 })).toBe('send_requested');
    expect(sendRecipientDisplayStatus({ status: 'sent' })).toBe('send_requested');
  });

  it('inviato con IUN = depositata su SEND', () => {
    expect(sendRecipientDisplayStatus({ status: 'sent', iun: 'ABCD-EFGH-IJKL-202612-M-1' })).toBe('send_deposited');
  });

  it('in coda con protocollo = protocollata; senza protocollo resta in coda', () => {
    expect(sendRecipientDisplayStatus({ status: 'queued', protocolNumber: 84638 })).toBe('send_protocolled');
    expect(sendRecipientDisplayStatus({ status: 'queued', protocolNumber: null })).toBe('queued');
  });

  it('altri stati invariati', () => {
    for (const s of ['pending', 'processing', 'failed', 'cancelled']) {
      expect(sendRecipientDisplayStatus({ status: s, protocolNumber: 1 })).toBe(s);
    }
  });

  it('ogni stato derivato ha etichetta', () => {
    for (const s of ['send_protocolled', 'send_requested', 'send_deposited']) {
      expect(SEND_RECIPIENT_STATUS_META[s]?.label).toBeTruthy();
    }
  });
});
