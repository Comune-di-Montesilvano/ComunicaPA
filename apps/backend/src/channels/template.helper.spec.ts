import { processTemplate, processSubjectTemplate, wrapInHtmlLayout, hasValidAttachmentPlaceholders, attachmentSlotCount, findOrphanAttachmentPlaceholder, orphanAttachmentPlaceholderMessage, buildParallelChannelNotice, appendAppIoPortalFooter, formatAppIoMarkdown } from './template.helper.js';
import type { Recipient } from '../entities/recipient.entity.js';

const baseRecipient = {
  id: 'r-123',
  codiceFiscale: 'RSSMRA85M01H501Z',
  fullName: 'Mario Rossi',
  email: 'mario@example.com',
  pec: null,
  extraData: {},
} as Recipient;

describe('processTemplate — link firmato con indice allegato', () => {
  const secret = 'test-secret';
  const exp = 1893456000;

  it('sostituisce %%allegato1%% con un link all\'indice 0 quando c\'è un allegato configurato', () => {
    const result = processTemplate('Scarica qui: %%allegato1%%', baseRecipient, 'http://api.test', secret, exp, ['Tassa']);
    expect(result).toContain(`http://api.test/public/download/${baseRecipient.id}/0?exp=${exp}&sig=`);
  });

  it('sostituisce %%allegato1%% e %%allegato2%% con link a indici distinti', () => {
    const result = processTemplate('%%allegato1%% e %%allegato2%%', baseRecipient, 'http://api.test', secret, exp, ['Tassa', 'Ruolo']);
    expect(result).toContain(`/public/download/${baseRecipient.id}/0?exp=${exp}&sig=`);
    expect(result).toContain(`/public/download/${baseRecipient.id}/1?exp=${exp}&sig=`);
  });

  it('senza attachmentLabels, %%allegato1%% NON viene sostituito (nessun allegato configurato)', () => {
    const result = processTemplate('Link: %%allegato1%%', baseRecipient, 'http://api.test', secret, exp);
    expect(result).toBe('Link: %%allegato1%%');
  });

  it('continua a sostituire %%nominativo%% come prima', () => {
    const result = processTemplate('Gentile %%nominativo%%', baseRecipient, 'http://api.test', secret, exp);
    expect(result).toBe('Gentile Mario Rossi');
  });

  it('aggiunge &ch=EMAIL al link quando sourceChannel è passato', () => {
    const result = processTemplate('Scarica: %%allegato1%%', baseRecipient, 'http://api.test', secret, exp, ['Tassa'], 'html', 'EMAIL');
    expect(result).toContain('&ch=EMAIL');
  });

  it('senza sourceChannel il link non contiene &ch= (retrocompatibile)', () => {
    const result = processTemplate('Scarica: %%allegato1%%', baseRecipient, 'http://api.test', secret, exp, ['Tassa']);
    expect(result).not.toContain('&ch=');
  });
});

describe('processTemplate — escaping XSS su valori sostituiti (bug reale corretto)', () => {
  const secret = 'test-secret';
  const exp = 1893456000;

  it('escapa markup HTML in %%nominativo%% (extraData/campo fisso non fidato)', () => {
    const recipient = {
      ...baseRecipient,
      fullName: '<script>alert(1)</script>',
    } as Recipient;
    const result = processTemplate('Gentile %%nominativo%%', recipient, 'http://api.test', secret, exp);
    expect(result).toBe('Gentile &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(result).not.toContain('<script>');
  });

  it('escapa markup HTML in un placeholder da colonna extraData', () => {
    const recipient = {
      ...baseRecipient,
      extraData: { comune: '<img src=x onerror=alert(1)>' },
    } as Recipient;
    const result = processTemplate('Comune: %%comune%%', recipient, 'http://api.test', secret, exp);
    expect(result).toBe('Comune: &lt;img src=x onerror=alert(1)&gt;');
  });

  it('escapa markup HTML nella sintassi {{chiave}}', () => {
    const recipient = { ...baseRecipient, fullName: '<b>x</b>' } as Recipient;
    const result = processTemplate('Ciao {{nome}}', recipient, 'http://api.test', secret, exp);
    expect(result).toBe('Ciao &lt;b&gt;x&lt;/b&gt;');
  });

  it('NON escapa il markup del template stesso (solo i valori sostituiti)', () => {
    const result = processTemplate('<p>Gentile <strong>%%nominativo%%</strong></p>', baseRecipient, 'http://api.test', secret, exp);
    expect(result).toBe('<p>Gentile <strong>Mario Rossi</strong></p>');
  });

  it('escapa l\'etichetta allegato quando viene da una colonna CSV (resolveAttachmentLabel)', () => {
    const result = processTemplate('%%elenco_allegati%%', baseRecipient, 'http://api.test', secret, exp, ['<img src=x onerror=alert(1)>']);
    expect(result).not.toContain('<img src=x onerror=alert(1)>');
    expect(result).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});

describe('processTemplate — macro %%elenco_allegati%%', () => {
  const secret = 'test-secret';
  const exp = 1893456000;

  it('formato html: genera un blocco per ogni allegato con etichetta e bottone di download evidente', () => {
    const result = processTemplate('%%elenco_allegati%%', baseRecipient, 'http://api.test', secret, exp, ['Tassa', 'Ruolo'], 'html');
    expect(result).toContain('<table');
    expect(result).toContain('Tassa');
    expect(result).toContain('Ruolo');
    expect(result).toContain(`/public/download/${baseRecipient.id}/0?exp=${exp}&sig=`);
    expect(result).toContain(`/public/download/${baseRecipient.id}/1?exp=${exp}&sig=`);
    // Il link di download deve essere un bottone prominente (colore brand), non un semplice testo sottolineato
    expect(result).toContain('background-color:#0066cc');
    expect(result).toContain('border-radius');
    // Un blocco/card distinto per ogni allegato (non una singola tabella con righe multiple)
    expect((result.match(/<table/g) || []).length).toBe(2);
  });

  it('formato markdown: genera un elenco puntato senza tag HTML (nessuna riga vuota residua se e l\'unico contenuto)', () => {
    const result = processTemplate('%%elenco_allegati%%', baseRecipient, 'http://api.test', secret, exp, ['Tassa'], 'markdown');
    expect(result).toBe(`- **Tassa**: [Scarica](http://api.test/public/download/${baseRecipient.id}/0?exp=${exp}&sig=${result.match(/sig=([a-f0-9]+)/)?.[1]})`);
    expect(result).not.toContain('<table');
    expect(result).not.toContain('<td');
  });

  it('formato markdown: anche senza riga vuota nel template sorgente, resta garantita una separazione dal testo successivo (bug App IO)', () => {
    const result = processTemplate('%%elenco_allegati%%\nTesto successivo.', baseRecipient, 'http://api.test', secret, exp, ['Tassa'], 'markdown');
    expect(result).toContain('Scarica](');
    expect(result).toMatch(/\)\n\n+Testo successivo\.$/);
  });

  it('nessun allegato configurato: la macro si espande in stringa vuota', () => {
    const result = processTemplate('Prima %%elenco_allegati%% Dopo', baseRecipient, 'http://api.test', secret, exp, []);
    expect(result).toBe('Prima  Dopo');
  });
});

describe('processTemplate — carattere % letterale nel testo', () => {
  const secret = 'test-secret';
  const exp = 1893456000;

  it('un "%" singolo (percentuale) non viene mai scambiato per placeholder', () => {
    const result = processTemplate(
      "Corrisponde al 60% per cento del tributo dovuto per l'anno in corso, contro l'80% dell'anno precedente.",
      baseRecipient,
      'http://api.test',
      secret,
      exp,
    );
    expect(result).toBe("Corrisponde al 60% per cento del tributo dovuto per l'anno in corso, contro l'80% dell'anno precedente.");
  });

  it('un vero placeholder %%nominativo%% tra due "%" letterali continua a funzionare', () => {
    const result = processTemplate('60% per %%nominativo%%, 80% totale', baseRecipient, 'http://api.test', secret, exp);
    expect(result).toBe('60% per Mario Rossi, 80% totale');
  });

  it('chiave con spazi e due punti (colonna CSV "Pagamento: importo notifica") viene risolta', () => {
    const recipient = { ...baseRecipient, extraData: { 'Pagamento: importo notifica': '67,00' } } as Recipient;
    const result = processTemplate('Importo: %%Pagamento: importo notifica%%', recipient, 'http://api.test', secret, exp);
    expect(result).toBe('Importo: 67,00');
  });

  it('colonna "importo"/"rataN_importo": aggiunge il separatore delle migliaia (bug reale, mai formattato)', () => {
    const recipient = { ...baseRecipient, extraData: { importo: '1386,00', rata1_importo: '380,50' } } as Recipient;
    const result = processTemplate('Totale %%importo%%, rata %%rata1_importo%%', recipient, 'http://api.test', secret, exp);
    expect(result).toBe('Totale 1.386,00, rata 380,50');
  });

  it('colonna che finisce per "importo" ma valore non numerico resta invariato (fail-safe)', () => {
    const recipient = { ...baseRecipient, extraData: { importo: 'N/D' } } as Recipient;
    const result = processTemplate('%%importo%%', recipient, 'http://api.test', secret, exp);
    expect(result).toBe('N/D');
  });

  it('colonna che finisce per "importo" con {{key}} viene formattata allo stesso modo', () => {
    const recipient = { ...baseRecipient, extraData: { rata2_importo: '190250,25' } } as Recipient;
    const result = processTemplate('{{rata2_importo}}', recipient, 'http://api.test', secret, exp);
    expect(result).toBe('190.250,25');
  });

  it('risolve il token %%numero_protocollo%% se attaccato temporaneamente all\'oggetto recipient', () => {
    const recipient = { ...baseRecipient } as any;
    recipient.protocolNumber = '5566/2026';
    const result = processTemplate('Protocollo: %%numero_protocollo%%', recipient, 'http://api.test', secret, exp);
    expect(result).toBe('Protocollo: 5566/2026');
  });
});

describe('wrapInHtmlLayout con logo e portale', () => {
  it('inserisce il logo quando logoUrl è valorizzato', () => {
    const html = wrapInHtmlLayout('ciao', 'Comune Test', { logoUrl: 'https://ente.it/api/branding/logo' });
    expect(html).toContain('<img src="https://ente.it/api/branding/logo"');
    expect(html).toContain('alt="Comune Test"');
  });

  it('non inserisce img senza logoUrl', () => {
    const html = wrapInHtmlLayout('ciao', 'Comune Test');
    expect(html).not.toContain('<img');
  });

  it('inserisce il link al portale nel footer quando portalUrl è valorizzato', () => {
    const html = wrapInHtmlLayout('ciao', 'Comune Test', { portalUrl: 'https://portale.ente.it' });
    expect(html).toContain('href="https://portale.ente.it"');
    expect(html).toContain('Portale ComunicaPA');
  });

  it('senza portalUrl il footer resta quello standard', () => {
    const html = wrapInHtmlLayout('ciao', 'Comune Test');
    expect(html).not.toContain('Portale ComunicaPA');
  });
});

describe('buildParallelChannelNotice', () => {
  it('PEC: frase di cortesia con indirizzo PEC del destinatario', () => {
    const recipient = { ...baseRecipient, pec: 'mario.rossi@pec.it' } as any;
    const notice = buildParallelChannelNotice(recipient, 'PEC');
    expect(notice).toBe("Questo messaggio vale come notifica di cortesia per la comunicazione spedita mediante PEC all'indirizzo mario.rossi@pec.it.");
  });

  it('EMAIL: frase di cortesia con indirizzo email del destinatario', () => {
    const recipient = { ...baseRecipient, email: 'mario.rossi@example.it' } as any;
    const notice = buildParallelChannelNotice(recipient, 'EMAIL');
    expect(notice).toBe("Questo messaggio vale come notifica di cortesia per la comunicazione spedita mediante Email all'indirizzo mario.rossi@example.it.");
  });

  it('POSTAL: frase di cortesia con indirizzo completo (via, cap, città, provincia)', () => {
    const recipient = {
      ...baseRecipient,
      extraData: { via: 'Via Roma 1', cap: '65100', citta: 'Pescara', prov: 'PE' },
    } as any;
    const notice = buildParallelChannelNotice(recipient, 'POSTAL', {
      enabled: true, addressColumn: 'via', zipColumn: 'cap', municipalityColumn: 'citta', provinceColumn: 'prov',
    });
    expect(notice).toBe("Questo messaggio vale come notifica di cortesia per la comunicazione spedita mediante Raccomandata AR all'indirizzo Via Roma 1, 65100 Pescara (PE).");
  });

  it('POSTAL estero: usa lo stato estero al posto della provincia', () => {
    const recipient = {
      ...baseRecipient,
      extraData: { via: 'Rue de Test 1', cap: '75000', citta: 'Parigi', paese: 'Francia' },
    } as any;
    const notice = buildParallelChannelNotice(recipient, 'POSTAL', {
      enabled: true, addressColumn: 'via', zipColumn: 'cap', municipalityColumn: 'citta', countryColumn: 'paese',
    });
    expect(notice).toContain('Parigi (Francia)');
  });

  it('nessun indirizzo risolvibile: stringa vuota', () => {
    const recipient = { ...baseRecipient, pec: undefined, email: undefined } as any;
    expect(buildParallelChannelNotice(recipient, 'PEC')).toBe('');
    expect(buildParallelChannelNotice(recipient, 'EMAIL')).toBe('');
  });
});

describe('appendAppIoPortalFooter / formatAppIoMarkdown', () => {
  const DISCLAIMER = "_Il presente messaggio ha carattere informativo e non costituisce notificazione ai sensi di legge. L'apertura degli allegati viene registrata dall'ente._";
  const PORTAL = 'La comunicazione ufficiale ed i relativi atti/allegati sono disponibili ed accessibili con SPID/CIE sul [Portale ComunicaPA](https://portale.ente.it).';

  it('footer: dicitura "non costituisce notificazione" sempre, link Portale solo se portalUrl è valorizzato', () => {
    expect(appendAppIoPortalFooter('corpo', 'https://portale.ente.it')).toBe(`corpo

---
${DISCLAIMER}

${PORTAL}`);
    expect(appendAppIoPortalFooter('corpo', null)).toBe(`corpo

---
${DISCLAIMER}`);
  });

  it("formatAppIoMarkdown combina cortesia + footer nell'ordine corretto", () => {
    const result = formatAppIoMarkdown('corpo', { parallelNotice: 'cortesia', portalUrl: 'https://portale.ente.it' });
    expect(result).toBe(`corpo

cortesia

---
${DISCLAIMER}

${PORTAL}`);
  });

  it('formatAppIoMarkdown senza cortesia (esclusiva/App IO primario): dicitura sempre presente', () => {
    const result = formatAppIoMarkdown('corpo', { portalUrl: 'https://portale.ente.it' });
    expect(result).toBe(`corpo

---
${DISCLAIMER}

${PORTAL}`);
  });
});

describe('processTemplate — html to markdown conversion', () => {
  it('formato markdown: converte i tag HTML del WYSIWYG editor in markdown pulito', () => {
    const htmlBody = '<p>Gentile <strong>%%nominativo%%</strong>,</p><p>ecco il link:</p><p><a href="http://link">clicca qui</a></p><ul><li>item 1</li><li>item 2</li></ul>';
    const result = processTemplate(htmlBody, baseRecipient, 'http://api.test', 'secret', 1893456000, [], 'markdown');
    expect(result).toBe('Gentile **Mario Rossi**,\n\necco il link:\n\n[clicca qui](http://link)\n\n- item 1\n- item 2');
  });

  it('formato markdown: preserva markdown pre-esistente se non ci sono tag HTML', () => {
    const markdownBody = 'Gentile **%%nominativo%%**,\n\n- item 1\n- item 2';
    const result = processTemplate(markdownBody, baseRecipient, 'http://api.test', 'secret', 1893456000, [], 'markdown');
    expect(result).toBe('Gentile **Mario Rossi**,\n\n- item 1\n- item 2');
  });

  it('formato markdown: rimuove eventuali altri tag HTML non supportati', () => {
    const htmlBody = '<p>Gentile %%nominativo%%</p><div>test</div><span>altro</span>';
    const result = processTemplate(htmlBody, baseRecipient, 'http://api.test', 'secret', 1893456000, [], 'markdown');
    expect(result).toBe('Gentile Mario Rossi\n\ntestaltro');
  });
});

describe('hasValidAttachmentPlaceholders', () => {
  it('è sempre valido se non ci sono allegati (count 0)', () => {
    expect(hasValidAttachmentPlaceholders('Nessun placeholder qui', 0)).toBe(true);
    expect(hasValidAttachmentPlaceholders('', 0)).toBe(true);
  });

  it('è valido se il body contiene %%elenco_allegati%%', () => {
    expect(hasValidAttachmentPlaceholders('Vedi %%elenco_allegati%% in fondo', 2)).toBe(true);
  });

  it('è valido se il body contiene TUTTI i singoli %%allegatoN%% richiesti', () => {
    expect(hasValidAttachmentPlaceholders('%%allegato1%% e %%allegato2%%', 2)).toBe(true);
  });

  it('non è valido se manca anche un solo %%allegatoN%% (singoli parziali)', () => {
    expect(hasValidAttachmentPlaceholders('Solo %%allegato1%%', 2)).toBe(false);
  });

  it('non è valido se il body non contiene né elenco né singoli', () => {
    expect(hasValidAttachmentPlaceholders('Gentile %%nominativo%%, saluti.', 1)).toBe(false);
  });
});

// Copia speculare di apps/frontend-admin/tests/wizard-attachments.spec.ts:
// stessi casi, stesse attese (regola duplicata front/back).
describe('findOrphanAttachmentPlaceholder', () => {
  it('nessun allegato: %%elenco_allegati%% e %%allegato1%% sono orfani', () => {
    expect(findOrphanAttachmentPlaceholder('<p>Gentile ROSSI MARIO</p><p>%%elenco_allegati%%</p>', 0)).toBe('%%elenco_allegati%%');
    expect(findOrphanAttachmentPlaceholder('Scarica: %%allegato1%%', 0)).toBe('%%allegato1%%');
  });

  it('con allegati: elenco e link fino a N vanno bene', () => {
    expect(findOrphanAttachmentPlaceholder('%%elenco_allegati%% %%allegato1%% %%allegato2%%', 2)).toBeNull();
  });

  it('%%allegatoK%% con K > N (o K = 0) è orfano', () => {
    expect(findOrphanAttachmentPlaceholder('%%allegato1%% e %%allegato3%%', 2)).toBe('%%allegato3%%');
    expect(findOrphanAttachmentPlaceholder('%%allegato0%%', 2)).toBe('%%allegato0%%');
  });

  it('riconosce anche le varianti di maiuscole e spazi (arrivano rotte al cittadino)', () => {
    expect(findOrphanAttachmentPlaceholder('%%ELENCO_ALLEGATI%%', 0)).toBe('%%ELENCO_ALLEGATI%%');
    expect(findOrphanAttachmentPlaceholder('%% Elenco_Allegati %%', 0)).toBe('%% Elenco_Allegati %%');
    expect(findOrphanAttachmentPlaceholder('%%Allegato2%%', 1)).toBe('%%Allegato2%%');
  });

  it('altri segnaposto e percentuali non contano', () => {
    expect(findOrphanAttachmentPlaceholder('Gentile %%nominativo%%, il 60% per cento %%codice_fiscale%%', 0)).toBeNull();
    expect(findOrphanAttachmentPlaceholder('', 0)).toBeNull();
    expect(findOrphanAttachmentPlaceholder('%%elenco_allegati_extra%% %%allegato%%', 0)).toBeNull();
  });
});

describe('attachmentSlotCount', () => {
  it('conta fino all\'ultima riga con colonna (righe vuote in coda escluse)', () => {
    expect(attachmentSlotCount([])).toBe(0);
    expect(attachmentSlotCount([{ key: '' }])).toBe(0);
    expect(attachmentSlotCount([{ key: 'file1' }, { key: '' }])).toBe(1);
    expect(attachmentSlotCount([{ key: '' }, { key: 'file2' }])).toBe(2);
  });
});

describe('orphanAttachmentPlaceholderMessage', () => {
  it('nessun allegato: messaggio generico', () => {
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
});

describe('processSubjectTemplate — oggetto senza link agli allegati', () => {
  it('toglie %%elenco_allegati%% dall\'oggetto invece di espanderlo in link (bug reale: HTTP 400 App IO, oggetto > 120 caratteri)', () => {
    const result = processSubjectTemplate('Comunicazione importante %%elenco_allegati%%', baseRecipient, 'markdown');
    expect(result).toBe('Comunicazione importante');
  });

  it('toglie anche i singoli %%allegatoN%% e non lascia spazi doppi', () => {
    const result = processSubjectTemplate('Avviso %%allegato1%% TARI %%Allegato2%%', baseRecipient, 'html');
    expect(result).toBe('Avviso TARI');
  });

  it('continua a sostituire gli altri segnaposto', () => {
    const result = processSubjectTemplate('Avviso per %%nominativo%% %%elenco_allegati%%', baseRecipient, 'html');
    expect(result).toBe('Avviso per Mario Rossi');
  });

  it('nessun link di download anche con allegato legacy in extraData', () => {
    const recipient = { ...baseRecipient, extraData: { file: 'doc.pdf' } } as unknown as Recipient;
    const result = processSubjectTemplate('Avviso %%allegato1%%', recipient, 'markdown');
    expect(result).toBe('Avviso');
  });
});
