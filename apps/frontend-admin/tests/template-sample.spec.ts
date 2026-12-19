import { describe, expect, it } from 'vitest';
import { fillSample, SAMPLE_VALUES, UNRESOLVED_TITLE } from '../src/lib/template-sample';

const unresolved = (token: string) => `<mark class="tpl-unresolved" title="${UNRESOLVED_TITLE}">${token}</mark>`;

describe('fillSample', () => {
  it('sostituisce i segnaposto noti', () => {
    expect(fillSample('Gentile %%nominativo%%, CF %%Codice_Fiscale%%')).toBe(
      `Gentile ${SAMPLE_VALUES['nominativo']}, CF ${SAMPLE_VALUES['codice_fiscale']}`,
    );
    expect(fillSample('{{ nome }}')).toBe('ROSSI MARIO');
  });

  it('segnaposto senza valore di esempio: evidenziati come non risolti, percentuali invariate', () => {
    expect(fillSample('%%colonna_x%% e 60% del tributo {{ Altro }}')).toBe(
      `${unresolved('%%colonna_x%%')} e 60% del tributo ${unresolved('{{ Altro }}')}`,
    );
  });

  it('segnaposto "spezzato" da tag o con caratteri strani: lasciato com\'è (niente mark che attraversa i tag)', () => {
    expect(fillSample('<p>%%a</p><p>b%%</p>')).toBe('<p>%%a</p><p>b%%</p>');
    expect(fillSample('%%a&amp;b%%')).toBe('%%a&amp;b%%');
  });

  it('esegue l\'escape HTML dei valori', () => {
    expect(fillSample('%%nominativo%%', { nominativo: '<b>x</b> & "y"' })).toBe(
      '&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;',
    );
  });

  it('non risolve chiavi del prototipo', () => {
    expect(fillSample('%%constructor%%')).toBe(unresolved('%%constructor%%'));
  });
});
