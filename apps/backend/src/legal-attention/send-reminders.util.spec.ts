import { describe, it, expect } from 'vitest';
import { buildSendRemindersCsv, normalizeReminderDays, type SendReminderRow } from './send-reminders.util.js';

const NOW = new Date('2026-12-24T12:00:00Z');
const row = (over: Partial<SendReminderRow> = {}): SendReminderRow => ({
  iun: 'AAAA-BBBB-CCCC-202611-X-1', campaign_name: 'TARI 2026', delivering_since: new Date('2026-11-09T10:00:00Z'),
  last_event: 'RECRN005A', last_event_at: new Date('2026-12-01T10:00:00Z'), letter_code: '698100000001',
  pre_code: 'RECRN005A', pre_at: new Date('2026-12-01T10:00:00Z'), poste_status: null, poste_at: null, ...over,
});

describe('normalizeReminderDays', () => {
  it('intero tra 1 e 365, altrimenti 15 (finisce nel testo SQL)', () => {
    expect(normalizeReminderDays('30')).toBe(30);
    expect(normalizeReminderDays(undefined)).toBe(15);
    expect(normalizeReminderDays('0')).toBe(15);
    expect(normalizeReminderDays("1' OR 1=1")).toBe(15);
    expect(normalizeReminderDays('9999')).toBe(365);
    expect(normalizeReminderDays('20.7')).toBe(20);
  });
});

describe('buildSendRemindersCsv', () => {
  it('esito senza ricevuta: motivo, date e giorni', () => {
    const [head, line] = buildSendRemindersCsv([row()], NOW).split('\n');
    expect(head).toBe('"IUN";"Campagna";"In consegna dal";"Giorni in consegna";"Raccomandata";"Ultimo evento SEND";"Data ultimo evento";"Esito Poste";"Data esito Poste";"Motivo del sollecito"');
    expect(line).toBe('"AAAA-BBBB-CCCC-202611-X-1";"TARI 2026";"09/11/2026";"45";"698100000001";"RECRN005A";"01/12/2026";"";"";"Esito comunicato dal recapitista (RECRN005A), non confermato da SEND"');
  });

  it('solo Poste ha un esito', () => {
    const line = buildSendRemindersCsv([row({ pre_code: null, pre_at: null, last_event: 'RECRN010', poste_status: 'delivered', poste_at: new Date('2026-11-12T10:00:00Z') })], NOW).split('\n')[1]!;
    expect(line).toContain('"Consegnata";"12/11/2026";"Esito presente su Poste, mai trasmesso a SEND"');
  });

  it('entrambi, date mancanti e nome campagna che inizia con =', () => {
    const line = buildSendRemindersCsv([row({ campaign_name: '=1+1', delivering_since: null, poste_status: 'returned', poste_at: null })], NOW).split('\n')[1]!;
    expect(line).toContain(`"'=1+1";"";"";`);
    expect(line).toContain('"Restituita al mittente";"";"Esito comunicato dal recapitista (RECRN005A) e presente su Poste, non confermato da SEND"');
  });
});
