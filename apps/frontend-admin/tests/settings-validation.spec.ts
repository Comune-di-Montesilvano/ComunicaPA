import { describe, expect, it } from 'vitest';
import {
  missingIoServiceFields, missingMailConfigFields, missingPostalProviderFields, problemOf,
} from '../src/views/settings/settings-validation';

describe('missingMailConfigFields', () => {
  const ok = {
    name: 'SMTP Istituzionale', fromAddress: 'noreply@ente.it', host: 'smtp.ente.it',
    port: 587, batchSize: 100, batchIntervalSeconds: 60,
  };
  const fields = (c: Partial<typeof ok>) => missingMailConfigFields({ ...ok, ...c }).map(m => m.field);

  it('completo → []', () => expect(missingMailConfigFields(ok)).toEqual([]));

  it('campi vuoti → nell\'ordine del modulo', () => {
    expect(fields({ name: '', fromAddress: '', host: '', port: 0, batchSize: 0, batchIntervalSeconds: 0 }))
      .toEqual(['name', 'fromAddress', 'host', 'port', 'batchSize', 'batchIntervalSeconds']);
  });

  it('mittente non valido → fromAddress con messaggio dedicato', () => {
    const r = missingMailConfigFields({ ...ok, fromAddress: 'noreply' });
    expect(r.map(m => m.field)).toEqual(['fromAddress']);
    expect(problemOf(r, 'fromAddress')).toMatch(/non valido/);
  });

  it('porta: 1–65535 intera', () => {
    expect(fields({ port: 1 })).toEqual([]);
    expect(fields({ port: 65535 })).toEqual([]);
    expect(fields({ port: 0 })).toEqual(['port']);
    expect(fields({ port: 65536 })).toEqual(['port']);
    expect(fields({ port: 25.5 })).toEqual(['port']);
    expect(fields({ port: Number.NaN })).toEqual(['port']);
    expect(problemOf(missingMailConfigFields({ ...ok, port: 0 }), 'port')).toBe('Inserisci una porta tra 1 e 65535.');
  });

  it('batch e finestra: almeno 1', () => {
    expect(fields({ batchSize: 1, batchIntervalSeconds: 1 })).toEqual([]);
    expect(fields({ batchSize: 0 })).toEqual(['batchSize']);
    expect(fields({ batchSize: -3 })).toEqual(['batchSize']);
    expect(fields({ batchIntervalSeconds: 0 })).toEqual(['batchIntervalSeconds']);
  });
});

describe('missingIoServiceFields', () => {
  const ok = { nome: 'Servizio TARI', idService: '01ARZ3NDEKTSN4FFFSUQFW0C5', apiKeyPrimaria: 'k' };
  it('completo → []', () => expect(missingIoServiceFields(ok)).toEqual([]));
  it.each(['nome', 'idService', 'apiKeyPrimaria'] as const)('solo %s vuoto → solo quel campo', f => {
    expect(missingIoServiceFields({ ...ok, [f]: '' }).map(m => m.field)).toEqual([f]);
  });
  it('tutti vuoti → nell\'ordine del modulo', () => {
    expect(missingIoServiceFields({ nome: '', idService: '', apiKeyPrimaria: '' }).map(m => m.field))
      .toEqual(['nome', 'idService', 'apiKeyPrimaria']);
  });
});

describe('missingPostalProviderFields', () => {
  const ok = { name: 'GlobalCom Ente', baseUrl: 'https://example.invalid/ws.asmx', username: 'u' };
  it('completo → []', () => expect(missingPostalProviderFields(ok)).toEqual([]));
  it.each(['name', 'baseUrl', 'username'] as const)('solo %s vuoto → solo quel campo', f => {
    expect(missingPostalProviderFields({ ...ok, [f]: '' }).map(m => m.field)).toEqual([f]);
  });
  it('valori assenti → tutti e tre, nell\'ordine del modulo', () => {
    expect(missingPostalProviderFields({}).map(m => m.field)).toEqual(['name', 'baseUrl', 'username']);
  });
});
