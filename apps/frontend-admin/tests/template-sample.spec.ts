import { describe, expect, it } from 'vitest';
import { fillSample, SAMPLE_VALUES } from '../src/lib/template-sample';

describe('fillSample', () => {
  it('sostituisce i segnaposto noti', () => {
    expect(fillSample('Gentile %%nominativo%%, CF %%Codice_Fiscale%%')).toBe(
      `Gentile ${SAMPLE_VALUES['nominativo']}, CF ${SAMPLE_VALUES['codice_fiscale']}`,
    );
    expect(fillSample('{{ nome }}')).toBe('ROSSI MARIO');
  });

  it('lascia invariati i segnaposto sconosciuti e le percentuali', () => {
    expect(fillSample('%%colonna_x%% e 60% del tributo %%elenco_allegati%%')).toBe(
      '%%colonna_x%% e 60% del tributo %%elenco_allegati%%',
    );
  });

  it('esegue l\'escape HTML dei valori', () => {
    expect(fillSample('%%nominativo%%', { nominativo: '<b>x</b> & "y"' })).toBe(
      '&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;',
    );
  });

  it('non risolve chiavi del prototipo', () => {
    expect(fillSample('%%constructor%%')).toBe('%%constructor%%');
  });
});
