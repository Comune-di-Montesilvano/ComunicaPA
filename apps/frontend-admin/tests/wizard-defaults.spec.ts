import { describe, it, expect } from 'vitest';
import { pickWizardMailConfigId, coDeliveryModeWithServices, pickRememberedIoServiceId, pickRememberedOnce } from '../src/wizard-defaults';

const cfg = (id: string, type: 'EMAIL' | 'PEC', active = true, isDefault = false) => ({ id, type, active, isDefault });

describe('pickWizardMailConfigId', () => {
  const configs = [
    cfg('e1', 'EMAIL'),
    cfg('e2', 'EMAIL', true, true),
    cfg('e3', 'EMAIL', false, true),
    cfg('p1', 'PEC'),
  ];

  it('vuoto con EMAIL già selezionata all\'apertura → predefinita attiva', () => {
    expect(pickWizardMailConfigId(configs, 'EMAIL', '')).toBe('e2');
  });

  it('predefinita non attiva ignorata, senza predefinita attiva → prima attiva', () => {
    expect(pickWizardMailConfigId([cfg('e3', 'EMAIL', false, true), cfg('e1', 'EMAIL')], 'EMAIL', '')).toBe('e1');
  });

  it('passaggio EMAIL → PEC: il mittente EMAIL non resta sulla PEC', () => {
    expect(pickWizardMailConfigId(configs, 'PEC', 'e2')).toBe('p1');
  });

  it('nessuna configurazione attiva del canale → vuoto', () => {
    expect(pickWizardMailConfigId([cfg('e1', 'EMAIL')], 'PEC', 'e1')).toBe('');
  });

  it('scelta dello stesso tipo conservata (anche non predefinita)', () => {
    expect(pickWizardMailConfigId(configs, 'EMAIL', 'e1')).toBe('e1');
  });

  it('id sconosciuto (bozza con configurazione eliminata) non sostituito in silenzio', () => {
    expect(pickWizardMailConfigId(configs, 'EMAIL', 'gone')).toBe('gone');
  });

  it('elenco non ancora caricato o canale senza mittente → nessun cambio', () => {
    expect(pickWizardMailConfigId([], 'EMAIL', '')).toBe('');
    expect(pickWizardMailConfigId([], 'EMAIL', 'e1')).toBe('e1');
    expect(pickWizardMailConfigId(configs, 'SEND', 'e1')).toBe('e1');
    expect(pickWizardMailConfigId(configs, 'APP_IO', '')).toBe('');
  });
});

describe('coDeliveryModeWithServices', () => {
  it('nessun servizio App IO configurato → disabilitata', () => {
    expect(coDeliveryModeWithServices('parallel', true, 0)).toBe('none');
    expect(coDeliveryModeWithServices('exclusive', true, 0)).toBe('none');
  });

  it('servizi presenti → modalità invariata', () => {
    expect(coDeliveryModeWithServices('parallel', true, 2)).toBe('parallel');
  });

  it('elenco non ancora caricato → modalità invariata', () => {
    expect(coDeliveryModeWithServices('parallel', false, 0)).toBe('parallel');
  });
});

describe('pickWizardMailConfigId con il mittente ricordato', () => {
  const configs = [
    cfg('e1', 'EMAIL'),
    cfg('e2', 'EMAIL', true, true),
    cfg('e3', 'EMAIL', false),
    cfg('p1', 'PEC'),
  ];

  it('nuova campagna: propone il mittente ricordato invece del predefinito', () => {
    expect(pickWizardMailConfigId(configs, 'EMAIL', '', 'e1')).toBe('e1');
  });

  it('ricordato eliminato, disattivato o dell\'altro tipo → predefinito', () => {
    expect(pickWizardMailConfigId(configs, 'EMAIL', '', 'gone')).toBe('e2');
    expect(pickWizardMailConfigId(configs, 'EMAIL', '', 'e3')).toBe('e2');
    expect(pickWizardMailConfigId(configs, 'EMAIL', '', 'p1')).toBe('e2');
  });

  it('passaggio EMAIL → PEC: propone il ricordato della PEC', () => {
    expect(pickWizardMailConfigId([...configs, cfg('p2', 'PEC')], 'PEC', 'e2', 'p2')).toBe('p2');
  });

  it('scelta già fatta dello stesso tipo non sostituita', () => {
    expect(pickWizardMailConfigId(configs, 'EMAIL', 'e2', 'e1')).toBe('e2');
  });
});

describe('pickRememberedIoServiceId', () => {
  const services = [{ id: 's1' }, { id: 's2' }];

  it('campo vuoto e servizio ricordato ancora configurato → proposto', () => {
    expect(pickRememberedIoServiceId(services, '', 's2')).toBe('s2');
  });

  it('servizio ricordato non più configurato o nessun ricordo → campo invariato', () => {
    expect(pickRememberedIoServiceId(services, '', 'gone')).toBe('');
    expect(pickRememberedIoServiceId(services, '', undefined)).toBe('');
  });

  it('scelta già fatta non sostituita', () => {
    expect(pickRememberedIoServiceId(services, 's1', 's2')).toBe('s1');
  });
});

describe('pickRememberedOnce: valore ricordato al massimo una volta per wizard nuovo', () => {
  const services = [{ id: 's1' }, { id: 's2' }];
  const pick = (current: string) => (r?: string) => pickRememberedIoServiceId(services, current, r);

  it('prima volta: propone il ricordato e chiude il fermo per quella chiave', () => {
    const used = new Set<string>();
    expect(pickRememberedOnce(used, 'io', 's2', pick(''))).toBe('s2');
    expect(used.has('io')).toBe(true);
  });

  it('campo svuotato dopo la proposta: il ricordato non torna', () => {
    const used = new Set<string>(['io']);
    expect(pickRememberedOnce(used, 'io', 's2', pick(''))).toBe('');
  });

  it('non applicato (elenco non ancora caricato, valore già scelto): il fermo resta aperto', () => {
    const used = new Set<string>();
    expect(pickRememberedOnce(used, 'io', 's2', (r) => pickRememberedIoServiceId([], '', r))).toBe('');
    expect(pickRememberedOnce(used, 'io', 's2', pick('s1'))).toBe('s1');
    expect(used.size).toBe(0);
  });

  it('chiavi indipendenti (mittente EMAIL e PEC)', () => {
    const configs = [cfg('e1', 'EMAIL'), cfg('e2', 'EMAIL'), cfg('p1', 'PEC'), cfg('p2', 'PEC')];
    const used = new Set<string>();
    expect(pickRememberedOnce(used, 'mail:EMAIL', 'e2', (r) => pickWizardMailConfigId(configs, 'EMAIL', '', r))).toBe('e2');
    expect(pickRememberedOnce(used, 'mail:PEC', 'p2', (r) => pickWizardMailConfigId(configs, 'PEC', 'e2', r))).toBe('p2');
    expect(pickRememberedOnce(used, 'mail:EMAIL', 'e2', (r) => pickWizardMailConfigId(configs, 'EMAIL', '', r))).toBe('e1');
  });
});
