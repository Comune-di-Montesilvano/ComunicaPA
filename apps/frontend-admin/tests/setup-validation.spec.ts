import { describe, expect, it } from 'vitest';
import { missingSetupFields, type SetupState } from '../src/views/wizard/setup-validation';
import {
  missingIoServiceFields, missingMailConfigFields, missingPostalProviderFields,
} from '../src/views/settings/settings-validation';

const complete: SetupState = {
  name: 'Avviso TARI 2026',
  channel: 'EMAIL',
  mailConfigId: 'm1',
  appIoMode: 'none',
  appIoServiceId: '',
  postalServiceType: '',
  taxonomyCode: '',
};
const fields = (s: Partial<SetupState>) => missingSetupFields({ ...complete, ...s }).map(m => m.field);

describe('missingSetupFields', () => {
  it('stato completo → nessun campo mancante', () => {
    expect(missingSetupFields(complete)).toEqual([]);
    expect(fields({ channel: 'SEND', mailConfigId: '', taxonomyCode: 'T1N' })).toEqual([]);
    expect(fields({ channel: 'POSTAL', mailConfigId: '', postalServiceType: 'Raccomandata' })).toEqual([]);
    expect(fields({ channel: 'APP_IO', mailConfigId: '', appIoServiceId: 's1' })).toEqual([]);
  });

  it('nome vuoto → name, con etichetta italiana', () => {
    expect(missingSetupFields({ ...complete, name: '' })).toEqual([{ field: 'name', label: 'nome campagna' }]);
  });

  it('EMAIL e PEC senza server di invio → mailConfig', () => {
    expect(fields({ mailConfigId: '' })).toEqual(['mailConfig']);
    expect(fields({ channel: 'PEC', mailConfigId: '' })).toEqual(['mailConfig']);
  });

  it('server di invio non richiesto per SEND, POSTAL, APP_IO', () => {
    expect(fields({ channel: 'SEND', mailConfigId: '', taxonomyCode: 'T1N' })).not.toContain('mailConfig');
    expect(fields({ channel: 'APP_IO', mailConfigId: '', appIoServiceId: 's1' })).not.toContain('mailConfig');
  });

  it('co-consegna App IO attiva senza servizio (EMAIL/PEC/POSTAL) → ioService', () => {
    expect(fields({ appIoMode: 'parallel' })).toEqual(['ioService']);
    expect(fields({ channel: 'PEC', appIoMode: 'exclusive' })).toEqual(['ioService']);
    expect(fields({ channel: 'POSTAL', mailConfigId: '', postalServiceType: 'Raccomandata', appIoMode: 'parallel' })).toEqual(['ioService']);
  });

  it('co-consegna ignorata su SEND (selettore non mostrato)', () => {
    expect(fields({ channel: 'SEND', taxonomyCode: 'T1N', appIoMode: 'parallel' })).toEqual([]);
  });

  it('canale APP_IO senza servizio → ioService', () => {
    expect(fields({ channel: 'APP_IO', mailConfigId: '' })).toEqual(['ioService']);
  });

  it('POSTAL senza tipo di spedizione → postalServiceType', () => {
    expect(missingSetupFields({ ...complete, channel: 'POSTAL', postalServiceType: '' }))
      .toEqual([{ field: 'postalServiceType', label: 'tipo di spedizione' }]);
  });

  it('SEND senza tassonomia → taxonomy', () => {
    expect(missingSetupFields({ ...complete, channel: 'SEND', taxonomyCode: '' }))
      .toEqual([{ field: 'taxonomy', label: 'tassonomia' }]);
  });

  it('ordine = ordine dei campi nella pagina', () => {
    expect(missingSetupFields({ ...complete, name: '', mailConfigId: '', appIoMode: 'parallel' }))
      .toEqual([
        { field: 'name', label: 'nome campagna' },
        { field: 'mailConfig', label: 'server di invio' },
        { field: 'ioService', label: 'servizio App IO' },
      ]);
    expect(fields({ name: '', channel: 'SEND', taxonomyCode: '' })).toEqual(['name', 'taxonomy']);
    expect(fields({ name: '', channel: 'POSTAL', postalServiceType: '', appIoMode: 'parallel' }))
      .toEqual(['name', 'postalServiceType', 'ioService']);
  });
});

describe('missingMailConfigFields', () => {
  const ok = { name: 'SMTP Istituzionale', fromAddress: 'noreply@ente.it', host: 'smtp.ente.it' };
  it('completo → []', () => expect(missingMailConfigFields(ok)).toEqual([]));
  it('campi vuoti → nell\'ordine del modulo', () => {
    expect(missingMailConfigFields({ name: '', fromAddress: '', host: '' }).map(m => m.field))
      .toEqual(['name', 'fromAddress', 'host']);
  });
  it('mittente non valido → fromAddress con messaggio dedicato', () => {
    const r = missingMailConfigFields({ ...ok, fromAddress: 'noreply' });
    expect(r.map(m => m.field)).toEqual(['fromAddress']);
    expect(r[0]?.message).toMatch(/non valido/);
  });
});

describe('missingIoServiceFields', () => {
  const ok = { nome: 'Servizio TARI', idService: '01ARZ3NDEKTSN4FFFSUQFW0C5', apiKeyPrimaria: 'k' };
  it('completo → []', () => expect(missingIoServiceFields(ok)).toEqual([]));
  it('ognuno dei tre obbligatori', () => {
    expect(missingIoServiceFields({ nome: '', idService: '', apiKeyPrimaria: '' }).map(m => m.field))
      .toEqual(['nome', 'idService', 'apiKeyPrimaria']);
  });
});

describe('missingPostalProviderFields', () => {
  const ok = { name: 'GlobalCom Ente', baseUrl: 'https://example.invalid/ws.asmx', username: 'u' };
  it('completo → []', () => expect(missingPostalProviderFields(ok)).toEqual([]));
  it('ognuno dei tre obbligatori, valori assenti inclusi', () => {
    expect(missingPostalProviderFields({}).map(m => m.field)).toEqual(['name', 'baseUrl', 'username']);
  });
});
