import { describe, expect, it } from 'vitest';
import {
  configuredAttachmentCount,
  findOrphanAttachmentPlaceholder,
  persistedAttachments,
  orphanAttachmentPlaceholderMessage,
  wizDisplayStep,
  wizResumeStep,
  wizSkipsAttachmentsStep,
  wizStepAfterTemplate,
  wizStepBeforeSummary,
} from '../src/wizard-rules';

describe('findOrphanAttachmentPlaceholder', () => {
  it('nessun allegato: %%elenco_allegati%% è orfano', () => {
    expect(findOrphanAttachmentPlaceholder('<p>Gentile ROSSI MARIO</p><p>%%elenco_allegati%%</p>', 0)).toBe('%%elenco_allegati%%');
  });

  it('nessun allegato: %%allegato1%% è orfano', () => {
    expect(findOrphanAttachmentPlaceholder('Scarica: %%allegato1%%', 0)).toBe('%%allegato1%%');
  });

  it('con allegati: %%elenco_allegati%% e i link fino a N vanno bene', () => {
    expect(findOrphanAttachmentPlaceholder('%%elenco_allegati%% %%allegato1%% %%allegato2%%', 2)).toBeNull();
  });

  it('%%allegatoK%% con K > N è orfano', () => {
    expect(findOrphanAttachmentPlaceholder('%%allegato1%% e %%allegato3%%', 2)).toBe('%%allegato3%%');
  });

  it('%%allegato0%% non corrisponde mai a un allegato', () => {
    expect(findOrphanAttachmentPlaceholder('%%allegato0%%', 2)).toBe('%%allegato0%%');
  });

  it('riconosce anche le varianti di maiuscole e spazi (arrivano rotte al cittadino)', () => {
    expect(findOrphanAttachmentPlaceholder('%%ELENCO_ALLEGATI%%', 0)).toBe('%%ELENCO_ALLEGATI%%');
    expect(findOrphanAttachmentPlaceholder('%% Elenco_Allegati %%', 0)).toBe('%% Elenco_Allegati %%');
    expect(findOrphanAttachmentPlaceholder('%%Allegato2%%', 1)).toBe('%%Allegato2%%');
  });

  it('testo senza segnaposto allegati o altri segnaposto: nessun problema', () => {
    expect(findOrphanAttachmentPlaceholder('Gentile %%nominativo%%, il 60% per cento %%codice_fiscale%%', 0)).toBeNull();
    expect(findOrphanAttachmentPlaceholder('', 0)).toBeNull();
    expect(findOrphanAttachmentPlaceholder('%%elenco_allegati_extra%% %%allegato%%', 0)).toBeNull();
  });
});

describe('persistedAttachments', () => {
  it('le righe allegato senza colonna non vengono salvate (né in bozza né al lancio)', () => {
    expect(persistedAttachments([{ key: '', label: '' }])).toEqual([]);
    expect(persistedAttachments([{ key: '', label: 'Avviso' }, { key: 'file2', label: 'Ruolo' }])).toEqual([{ key: 'file2', label: 'Ruolo' }]);
  });
});

describe('configuredAttachmentCount (ripresa bozza)', () => {
  it('conta le righe con colonna e la vecchia colonna unica allegatoKey', () => {
    expect(configuredAttachmentCount({ attachments: [{ key: 'f1' }, { key: '' }] })).toBe(1);
    expect(configuredAttachmentCount({ allegatoKey: 'file' })).toBe(1);
    expect(configuredAttachmentCount({ attachments: [], allegatoKey: 'file' })).toBe(1);
    expect(configuredAttachmentCount({})).toBe(0);
    expect(configuredAttachmentCount(undefined)).toBe(0);
  });
});

describe('orphanAttachmentPlaceholderMessage', () => {
  it('nessun allegato: messaggio generico con il passo degli allegati', () => {
    expect(orphanAttachmentPlaceholderMessage('%%elenco_allegati%%', 0, 3)).toBe(
      'Il template contiene segnaposto degli allegati, ma la campagna non ne ha: toglili dal testo o aggiungi gli allegati al Passo 3.',
    );
  });

  it('K > N: nomina il segnaposto', () => {
    expect(orphanAttachmentPlaceholderMessage('%%allegato3%%', 2, 3)).toBe(
      'Il template contiene %%allegato3%%, ma la campagna ha solo 2 allegati: toglilo dal testo o aggiungi l\'allegato al Passo 3.',
    );
    expect(orphanAttachmentPlaceholderMessage('%%allegato2%%', 1, 1)).toContain('ha solo 1 allegato:');
  });

  it('soggetto personalizzabile (testo App IO)', () => {
    expect(orphanAttachmentPlaceholderMessage('%%elenco_allegati%%', 0, 3, 'Il testo App IO')).toMatch(/^Il testo App IO contiene segnaposto/);
  });
});

describe('passo 5 (Upload Allegati) saltato senza allegati', () => {
  it('massivo senza allegati: salta il passo 5', () => {
    expect(wizSkipsAttachmentsStep(false, 0)).toBe(true);
    expect(wizStepAfterTemplate(false, 0)).toBe(6);
    expect(wizStepBeforeSummary(false, false, 0)).toBe(4);
  });

  it('massivo con allegati: passo 5 invariato', () => {
    expect(wizSkipsAttachmentsStep(false, 1)).toBe(false);
    expect(wizStepAfterTemplate(false, 1)).toBe(5);
    expect(wizStepBeforeSummary(false, false, 1)).toBe(5);
  });

  it('invio singolo invariato', () => {
    expect(wizSkipsAttachmentsStep(true, 0)).toBe(false);
    expect(wizStepAfterTemplate(true, 0)).toBe(6);
    expect(wizStepBeforeSummary(true, true, 0)).toBe(4);
    expect(wizStepBeforeSummary(true, false, 2)).toBe(1);
  });

  it('bozza ripresa sul passo 5 senza allegati → passo 6', () => {
    expect(wizResumeStep(5, false, 0)).toBe(6);
    expect(wizResumeStep(5, false, 1)).toBe(5);
    expect(wizResumeStep(4, false, 0)).toBe(4);
    expect(wizResumeStep(5, true, 0)).toBe(5);
  });

  it('numero mostrato: Anteprima diventa il passo 5', () => {
    expect(wizDisplayStep(6, false, true)).toBe(5);
    expect(wizDisplayStep(4, false, true)).toBe(4);
    expect(wizDisplayStep(6, false)).toBe(6);
    expect(wizDisplayStep(6, true)).toBe(3);
  });
});
