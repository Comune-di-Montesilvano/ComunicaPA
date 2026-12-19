// Wizard nuova campagna / bozza (/campagne/nuova[/singolo], /campagne/:id/bozza):
// tutto lo stato del wizard vive qui, creato una volta in App, così un wizard
// non salvato sopravvive all'uscita (Indietro/Avanti, menu) e Duplica dalla
// Lista lo precompila prima che la vista sia montata. Le funzioni che lo
// scrivono da fuori (azzeramento, precompilazione, caricamento bozza, id
// assegnato dal server, rilascio dopo il lancio) sono qui; navigazione ed
// epoca arrivano come dipendenze esplicite. Gestori, effetti e valori
// derivati del wizard sono in wizard-flows.ts, composti qui sotto.

import { useEffect, useRef, useState } from 'react';
import { ApiAuthError, type ApiFetch } from '../api';
import type { NavigateOpts } from '../app-context';
import type { SignatureJobStatus } from '../components/signature/types';
import { isChannelAlwaysLegalValue } from '../format';
import { wizStepDirection } from '../lib/page-transition';
import { wizResumeStep } from '../wizard-rules';
import { withViewTransition } from '../lib/view-transition';
import { notify } from '../notify';
import type { Route } from '../routes';
import { useWizardFlows, type WizardFlowDeps } from './wizard-flows';
import {
  CAMPAIGN_NOT_ACCESSIBLE_MESSAGE,
  type AppIoCoDeliveryMode, type CampaignChannelConfig, type PhysicalAddressConfigColumns, type WizMapping,
} from './campaigns';

export interface ManualRow {
  id: string;
  channel: 'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL';
  cf: string;
  surname: string;
  firstName: string;
  email: string;
  pec: string;
  address: string;
  municipality: string;
  zip: string;
  province: string;
  country: string;
  paymentIuv: string;
  paymentImporto: string;
  paymentScadenza: string;
  // Snapshot del risultato Verifica Anagrafica al momento dell'Aggiungi,
  // per mostrare il badge dirottamento nella tabella senza dover rifare
  // la query quando si sfoglia la lista.
  inadForced: boolean;
  inadAddress: string;
  registroImpreseNoPec: boolean;
  appIoActive: boolean;
  // key = id dello slot in wizSingleAttachmentSlots, value = file diverso
  // dal default per questa riga.
  attachmentOverrides: Record<string, File>;
}

export interface ManualChannelConfig {
  mailConfigId: string;
  taxonomyCode: string;
  physicalCommunicationType: 'AR_REGISTERED_LETTER' | 'REGISTERED_LETTER_890';
  postalServiceType: string;
  postalReturnReceipt: boolean;
  postalColorPrint: boolean;
  postalDuplex: boolean;
  postalAgolTipoNotificante: 'NonUtilizzato' | 'UfficialeGiudiziario' | 'Procuratore' | 'ParteIstante';
  postalAgolSecondoTentativo: 'NonRichiedere' | 'Concordato' | 'Automatico';
  postalAgolNomeNotificante: string;
  postalAgolNumeroCronologico: string;
  postalCodiceContratto: string;
  ioServiceId: string;
}

export interface WizardStoreDeps {
  apiFetch: ApiFetch;
  navigate(target: Route | null, opts?: NavigateOpts): void;
  /** Epoca di navigazione (sola lettura): i flussi asincroni la confrontano. */
  navEpoch: { readonly current: number };
  /** Ultima route impostata (anche dopo un await). */
  currentRoute(): Route;
  fetchCampaigns(): Promise<void>;
}

function useWizardCore(deps: WizardStoreDeps) {
  const { apiFetch, navigate, navEpoch, currentRoute, fetchCampaigns } = deps;

  // Form destinatario per invio singolo (step 2 fuso del wizard, wizSingleMode)
  const [singleCf, setSingleCf] = useState('');
  const [singleSurname, setSingleSurname] = useState('');
  const [singleFirstName, setSingleFirstName] = useState('');
  const [singleEmail, setSingleEmail] = useState('');
  const [singlePec, setSinglePec] = useState('');
  const [singleAddress, setSingleAddress] = useState('');
  const [singleMunicipality, setSingleMunicipality] = useState('');
  const [singleZip, setSingleZip] = useState('');
  const [singleProvince, setSingleProvince] = useState('');
  const [singleCountry, setSingleCountry] = useState('Italia');
  const [singlePaymentIuv, setSinglePaymentIuv] = useState('');
  const [singlePaymentImporto, setSinglePaymentImporto] = useState('');
  const [singlePaymentScadenza, setSinglePaymentScadenza] = useState('');
  const [wizSingleAttachmentSlots, setWizSingleAttachmentSlots] = useState<
    Array<{ id: string; label: string; file: File | null }>
  >([]);
  const [singleAnprCheckedCf, setSingleAnprCheckedCf] = useState<string | null>(null);
  const [singleInadForced, setSingleInadForced] = useState(false);
  const [singleInadAddress, setSingleInadAddress] = useState('');
  const [singleRegistroImpreseNoPec, setSingleRegistroImpreseNoPec] = useState(false);
  const [singleAppIoActive, setSingleAppIoActive] = useState(false);
  const [wizManualRows, setWizManualRows] = useState<ManualRow[]>([]);
  // null = form sta componendo una riga NUOVA; altrimenti id della riga in
  // wizManualRows che si sta ri-editando (rimossa dalla lista finché non si
  // preme di nuovo "Aggiungi destinatario").
  const [wizManualEditingId, setWizManualEditingId] = useState<string | null>(null);
  const [wizManualChannelConfigs, setWizManualChannelConfigs] = useState<
    Partial<Record<'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL', ManualChannelConfig>>
  >({});
  const [wizGroupChannels, setWizGroupChannels] = useState<ManualRow['channel'][]>([]);
  const [wizGroupIndex, setWizGroupIndex] = useState(0);
  const [wizGroupId, setWizGroupId] = useState<string | null>(null);

  // Wizard States
  const [wizStep, setWizStepState] = useState(1);
  // Passo corrente letto dai flussi asincroni (closure vecchie): aggiornato a ogni scrittura.
  const wizStepRef = useRef(1);
  // Senza animazione: azzeramento e caricamento bozza.
  const setWizStepNow = (n: number): void => {
    wizStepRef.current = n;
    setWizStepState(n);
  };
  // Cambio di passo dell'operatore: il corpo dello step scorre avanti/indietro (View Transition).
  const setWizStep = (n: number): void => {
    const dir = wizStepDirection(wizStepRef.current, n);
    if (!dir) return;
    wizStepRef.current = n;
    // Superato da un altro cambio di passo prima del frame della transizione: non si applica.
    withViewTransition(() => { if (wizStepRef.current === n) setWizStepState(n); }, { rootClass: dir === 'forward' ? 'vt-wiz-forward' : 'vt-wiz-back' });
  };
  const [wizSingleMode, setWizSingleMode] = useState(false);
  const [wizName, setWizName] = useState('');
  const [wizDesc, setWizDesc] = useState('');
  const [wizChannel, setWizChannel] = useState<'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL'>('EMAIL');

  const [wizAppIoServiceId, setWizAppIoServiceId] = useState('');
  const [wizCsvFile, setWizCsvFile] = useState<File | null>(null);
  // Riferimento all'ultimo File già persistito con successo su
  // draft-csv (per campagna) — evita di ri-caricare byte-per-byte lo
  // stesso file identico ad ogni "avanti" del wizard. Bug reale: una
  // bozza ripresa da arricchimento (CSV multi-MB, migliaia di righe)
  // veniva ri-postata INTERAMENTE (non a chunk, a differenza
  // dell'upload destinatari) ad ogni transizione di step, 413 dal
  // reverse proxy esterno (~1MB) ripetuto in loop — il file su disco
  // era già quello corretto (scritto direttamente da
  // ConvertCampaignProcessor), il ri-upload era puro spreco anche
  // quando riusciva. Confronto per REFERENZA dell'oggetto File (non
  // dimensione/nome, per evitare falsi positivi): resta lo stesso solo
  // se nessuno ha rifatto setWizCsvFile (nuova selezione manuale).
  const wizCsvFileSyncedRef = useRef<{ campaignId: string; file: File } | null>(null);
  const [wizCsvHeaders, setWizCsvHeaders] = useState<string[]>([]);
  const [wizCsvRows, setWizCsvRows] = useState<Record<string, string>[]>([]);
  const [wizCsvHasHeaders, setWizCsvHasHeaders] = useState(true);
  const [wizPdfFiles, setWizPdfFiles] = useState<File[]>([]);
  const [wizMapping, setWizMapping] = useState<WizMapping>({
    codice_fiscale: '',
    full_name: '',
    full_name_2: '',
    email: '',
    pec: '',
    subject: '',
    externalId: '',
  });
  const [wizAttachments, setWizAttachments] = useState<Array<{ key: string; label: string; labelColumn?: string }>>([]);
  const [wizSignatureJobStatus, setWizSignatureJobStatus] = useState<SignatureJobStatus | null>(null);

  const [wizValidationErrors, setWizValidationErrors] = useState<Array<{ row: number; field: string; val: string; err: string }>>([]);
  const [wizValidationWarnings, setWizValidationWarnings] = useState<Array<{ row: number; field: string; val: string; warn: string }>>([]);
  const [wizValidRows, setWizValidRows] = useState<Record<string, string>[]>([]);
  const [wizSubject, setWizSubject] = useState('');
  const [wizProtocolla, setWizProtocolla] = useState(false);
  const [wizIsLegalValue, setWizIsLegalValue] = useState(false);
  const [wizTaxonomyCode, setWizTaxonomyCode] = useState('');
  const [wizPhysicalCommunicationType, setWizPhysicalCommunicationType] = useState<'AR_REGISTERED_LETTER' | 'REGISTERED_LETTER_890'>('AR_REGISTERED_LETTER');
  const [wizPostalServiceType, setWizPostalServiceType] = useState('');
  const [wizPostalReturnReceipt, setWizPostalReturnReceipt] = useState(true);
  const [wizPostalColorPrint, setWizPostalColorPrint] = useState(false);
  const [wizPostalDuplex, setWizPostalDuplex] = useState(true);
  const [wizPostalCodiceContratto, setWizPostalCodiceContratto] = useState('');
  // Atto Giudiziario (DatiAgol/OpzioniAgol nel WSDL GlobalCom) — senza questi
  // campi il server risponde con un NullReferenceException generico
  // ("Riferimento a un oggetto non impostato su un'istanza di oggetto") per
  // Servizio AgolBusiness/AgolMarket: il loro codice li dereferenzia
  // incondizionatamente per questo tipo di servizio, vanno sempre inviati
  // (coi default "non utilizzato"/"non richiesto"), mai omessi.
  const [wizPostalAgolTipoNotificante, setWizPostalAgolTipoNotificante] = useState<'NonUtilizzato' | 'UfficialeGiudiziario' | 'Procuratore' | 'ParteIstante'>('NonUtilizzato');
  const [wizPostalAgolSecondoTentativo, setWizPostalAgolSecondoTentativo] = useState<'NonRichiedere' | 'Concordato' | 'Automatico'>('NonRichiedere');
  const [wizPostalAgolNomeNotificante, setWizPostalAgolNomeNotificante] = useState('');
  const [wizPostalAgolNumeroCronologico, setWizPostalAgolNumeroCronologico] = useState('');
  const [wizPostalIdCoverPage, setWizPostalIdCoverPage] = useState('');
  const [wizPostalAddressColumn, setWizPostalAddressColumn] = useState('');
  const [wizPostalMunicipalityColumn, setWizPostalMunicipalityColumn] = useState('');
  const [wizPostalZipColumn, setWizPostalZipColumn] = useState('');
  const [wizPostalProvinceColumn, setWizPostalProvinceColumn] = useState('');
  const [wizPostalCountryColumn, setWizPostalCountryColumn] = useState('');
  const [wizPostalUserDataColumn, setWizPostalUserDataColumn] = useState('');
  const [wizBody, setWizBody] = useState('');

  const [wizLastFocusedField, setWizLastFocusedField] = useState<'subject' | 'body'>('body');

  const [wizPreviewIndex, setWizPreviewIndex] = useState(0);
  const [wizPreviewResult, setWizPreviewResult] = useState<{ subject: string; bodyHtml?: string; bodyMarkdown?: string } | null>(null);
  const [wizPreviewLoading, setWizPreviewLoading] = useState(false);
  const [wizPreviewChannelTab, setWizPreviewChannelTab] = useState<'MAIN' | 'PEC' | 'APP_IO'>('MAIN');
  const [wizSending, setWizSending] = useState(false);
  const [wizUploadProgress, setWizUploadProgress] = useState<{ label: string; loaded: number; total: number } | null>(null);
  // Elenco file effettivamente presenti sul server dopo l'upload allegati (step5),
  // usato per capire se "Avvia Test" (SEND/POSTAL) può procedere — vedi Task 7.
  const [wizUploadedAttachmentFiles, setWizUploadedAttachmentFiles] = useState<string[] | null>(null);
  const [wizMailConfigId, setWizMailConfigId] = useState('');
  const [wizPecReserveMailConfigId, setWizPecReserveMailConfigId] = useState('');
  const [wizAppIoMode, setWizAppIoMode] = useState<AppIoCoDeliveryMode>('parallel');
  const [wizAppIoDifferentiate, setWizAppIoDifferentiate] = useState(false);
  const [wizAppIoSubjectOverride, setWizAppIoSubjectOverride] = useState('');
  const [wizAppIoBodyOverride, setWizAppIoBodyOverride] = useState('');
  const [wizCampaignId, setWizCampaignId] = useState<string | null>(null);
  // Id della bozza in caricamento da /campagne/:id/bozza: segnaposto al posto
  // del wizard solo se la route è ancora quella bozza (un caricamento lento
  // abbandonato non copre il wizard nuovo aperto dal menu o con Indietro).
  const [wizLoadingDraft, setWizLoadingDraft] = useState<string | null>(null);
  const [wizDraftSaving, setWizDraftSaving] = useState(false);
  const [wizMaxReachedStep, setWizMaxReachedStep] = useState(1);
  const [wizLastSyncedHeaders, setWizLastSyncedHeaders] = useState<string[] | null>(null);
  const [wizLastSyncedMapping, setWizLastSyncedMapping] = useState<typeof wizMapping | null>(null);
  const [wizRecipientsSyncFingerprint, setWizRecipientsSyncFingerprint] = useState<string | null>(null);
  const [wizAttachmentProgress, setWizAttachmentProgress] = useState<{ expected: number; present: number } | null>(null);
  const [wizAttachmentSearch, setWizAttachmentSearch] = useState('');
  const [wizAttachmentFilter, setWizAttachmentFilter] = useState<'all' | 'present' | 'missing'>('all');

  // Step 7 — invio di prova
  const [wizTestForm, setWizTestForm] = useState<{
    codiceFiscale: string;
    email: string;
    pec: string;
  }>({ codiceFiscale: '', email: '', pec: '' });
  const [wizTestHistory, setWizTestHistory] = useState<Array<{ attemptId: string; codiceFiscale: string; sentAt: string }>>([]);
  const [wizTestSubmitting, setWizTestSubmitting] = useState(false);
  const [wizTestError, setWizTestError] = useState<string | null>(null);
  // Campagna di prova (isTest, riusata invariata da launchTestSend tra invii
  // successivi): wizTestHistory è solo lo storico client-side della sessione
  // corrente, non riflette invii di prova fatti in sessioni precedenti — il
  // bottone verso il dettaglio reale compare appena conosciamo l'id.
  const [wizTestCampaignId, setWizTestCampaignId] = useState<string | null>(null);

  const [wizPaymentEnabled, setWizPaymentEnabled] = useState(false);
  const [wizPaymentAmountCol, setWizPaymentAmountCol] = useState('');
  const [wizPaymentAmountType, setWizPaymentAmountType] = useState<'cents' | 'euro'>('euro');
  const [wizPaymentNoticeCol, setWizPaymentNoticeCol] = useState('');
  const [wizPaymentDueDateCol, setWizPaymentDueDateCol] = useState('');
  const [wizPaymentPayeeType, setWizPaymentPayeeType] = useState<'static' | 'column'>('static');
  const [wizPaymentPayeeStatic, setWizPaymentPayeeStatic] = useState('');
  const [wizPaymentPayeeCol, setWizPaymentPayeeCol] = useState('');

  // Applica al wizard il testo di un CSV (intestazioni, righe, mappature
  // indovinate o salvate). Sincrona: loadDraft la chiama solo dopo aver
  // ricontrollato l'epoca, senza await in mezzo alle scritture di stato.
  const applyCsvText = (
    text: string,
    hasHeaders: boolean,
    pendingMappingOverride?: typeof wizMapping | null,
    pendingAttachmentsOverride?: Array<{ key: string; label: string }> | null,
    pendingPhysicalAddressOverride?: PhysicalAddressConfigColumns | null
  ): string[] => {
    if (!text) return [];

    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0);
    if (lines.length === 0) return [];

    const parseCsvLine = (line: string) => {
      const result: string[] = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if ((char === ',' || char === ';') && !inQuotes) {
          result.push(current.trim());
          current = '';
        } else {
          current += char;
        }
      }
      result.push(current.trim());
      return result.map(col => col.replace(/^"(.*)"$/, '$1'));
    };

    let headers: string[] = [];
    let parsedRows: Record<string, string>[];

    if (hasHeaders) {
      headers = parseCsvLine(lines[0]);
      parsedRows = lines.slice(1).map(line => {
        const cols = parseCsvLine(line);
        const obj: Record<string, string> = {};
        headers.forEach((h, idx) => {
          obj[h] = cols[idx] || '';
        });
        if (cols.length !== headers.length) {
          obj.__colMismatch = `Numero di colonne non corrisponde all'intestazione (attese ${headers.length}, trovate ${cols.length}): probabile virgola non quotata in un campo (es. nominativo/ragione sociale) — verificare il file sorgente`;
        }
        return obj;
      });
    } else {
      const firstLineCols = parseCsvLine(lines[0]);
      headers = firstLineCols.map((_, idx) => `Colonna ${idx + 1}`);
      parsedRows = lines.map(line => {
        const cols = parseCsvLine(line);
        const obj: Record<string, string> = {};
        headers.forEach((h, idx) => {
          obj[h] = cols[idx] || '';
        });
        return obj;
      });
    }

    setWizCsvHeaders(headers);
    setWizCsvRows(parsedRows);

    // Guess mapping
    const newMapping = {
      codice_fiscale: '',
      full_name: '',
      full_name_2: '',
      email: '',
      pec: '',
      subject: '',
      externalId: '',
    };
    headers.forEach(h => {
      const hLower = h.toLowerCase().replace(/[\s_-]/g, '');
      if (hLower === 'cf' || hLower === 'codicefiscale') newMapping.codice_fiscale = h;
      else if (hLower === 'cognome' || hLower === 'nominativo' || hLower === 'fullname' || hLower === 'nomecompleto' || hLower === 'nome') {
        if (!newMapping.full_name) {
          newMapping.full_name = h;
        } else {
          newMapping.full_name_2 = h;
        }
      }
      else if (hLower === 'email' || hLower === 'mail') newMapping.email = h;
      else if (hLower === 'pec') newMapping.pec = h;
      else if (hLower === 'externalid') newMapping.externalId = h;
    });

    // Guess colonne indirizzo postale (Arricchimento Tracciati produce sempre
    // queste intestazioni fisse: indirizzo/cap/comune/provincia/stato_estero/allegato)
    // e allegato, con lo stesso matching case/separatore-insensibile di sopra.
    const newPhysicalAddress: PhysicalAddressConfigColumns = {
      addressColumn: '',
      municipalityColumn: '',
      zipColumn: '',
      provinceColumn: '',
      countryColumn: '',
    };
    const guessedAttachments: Array<{ key: string; label: string }> = [];
    headers.forEach(h => {
      const hLower = h.toLowerCase().replace(/[\s_-]/g, '');
      if (!newPhysicalAddress.addressColumn && (hLower === 'indirizzo' || hLower === 'indirizzo1' || hLower === 'via')) {
        newPhysicalAddress.addressColumn = h;
      } else if (!newPhysicalAddress.municipalityColumn && (hLower === 'comune' || hLower === 'citta' || hLower === 'città')) {
        newPhysicalAddress.municipalityColumn = h;
      } else if (!newPhysicalAddress.zipColumn && hLower === 'cap') {
        newPhysicalAddress.zipColumn = h;
      } else if (!newPhysicalAddress.provinceColumn && (hLower === 'provincia' || hLower === 'prov')) {
        newPhysicalAddress.provinceColumn = h;
      } else if (!newPhysicalAddress.countryColumn && (hLower === 'statoestero' || hLower === 'paese' || hLower === 'stato')) {
        newPhysicalAddress.countryColumn = h;
      } else if (guessedAttachments.length === 0 && hLower === 'allegato') {
        guessedAttachments.push({ key: h, label: 'Documento' });
      }
    });

    // Se stiamo duplicando/riprendendo una campagna e il CSV ricaricato ha le
    // stesse colonne, riapplica la mappatura salvata invece dell'euristica
    // generica (che potrebbe indovinare male o non indovinare affatto colonne
    // con nomi non standard). Applicazione CAMPO PER CAMPO, non tutto-o-niente:
    // se anche una sola colonna referenziata manca nel nuovo CSV, solo quel
    // campo resta all'euristica/vuoto — gli altri campi già validi (es. email/pec
    // mappate correttamente) non vanno persi solo perché una colonna diversa
    // (es. un allegato) è stata rinominata o rimossa.
    const effectivePendingMapping = pendingMappingOverride;
    if (effectivePendingMapping) {
      (Object.keys(effectivePendingMapping) as Array<keyof typeof effectivePendingMapping>).forEach((field) => {
        const col = effectivePendingMapping[field];
        if (col && headers.includes(col)) {
          newMapping[field] = col;
        }
      });
    }
    setWizMapping(newMapping);

    const effectivePendingAttachments = pendingAttachmentsOverride;
    if (effectivePendingAttachments) {
      setWizAttachments(effectivePendingAttachments.filter(a => headers.includes(a.key)));
    } else {
      // Nessuna mappatura salvata da riapplicare: usa l'euristica (vuota se
      // nessuna colonna "allegato" trovata, valorizzata per bozze Arricchimento).
      setWizAttachments(guessedAttachments);
    }

    // Stessa logica campo-per-campo di wizMapping sopra, applicata alle colonne
    // indirizzo postale: la mappatura salvata vince SOLO per i campi la cui
    // colonna esiste ancora nel nuovo CSV, gli altri restano all'euristica.
    const effectivePendingPhysicalAddress = pendingPhysicalAddressOverride;
    if (effectivePendingPhysicalAddress) {
      (Object.keys(effectivePendingPhysicalAddress) as Array<keyof PhysicalAddressConfigColumns>).forEach((field) => {
        const col = effectivePendingPhysicalAddress[field];
        if (col && headers.includes(col)) {
          newPhysicalAddress[field] = col;
        }
      });
    }
    setWizPostalAddressColumn(newPhysicalAddress.addressColumn || '');
    setWizPostalMunicipalityColumn(newPhysicalAddress.municipalityColumn || '');
    setWizPostalZipColumn(newPhysicalAddress.zipColumn || '');
    setWizPostalProvinceColumn(newPhysicalAddress.provinceColumn || '');
    setWizPostalCountryColumn(newPhysicalAddress.countryColumn || '');

    return headers;
  };

  // Dati di accesso della bozza SEND per il pannello firma (step 6):
  // canReadAttachments e firmatario arrivano dal dettaglio campagna.
  const [wizCampaignAccess, setWizCampaignAccess] = useState<{ campaignId: string; createdBy: string; canReadAttachments: boolean; signerUsername: string | null; signerDisplayName: string | null } | null>(null);
  const [wizCampaignAccessReload, setWizCampaignAccessReload] = useState(0);

  // Generazione del wizard in memoria: cresce a ogni azzeramento o
  // precompilazione. Un flusso asincrono (lancio) sa così se il wizard in
  // memoria è ancora il suo.
  const wizGenerationRef = useRef(0);
  // Campagna nuova (azzerata, non bozza ripresa né duplicata): solo qui il
  // wizard propone gli ultimi valori scelti dall'operatore (wizard-flows.ts).
  const wizFreshRef = useRef(true);
  // Valori ricordati già proposti in questo wizard nuovo (pickRememberedOnce): una volta sola.
  const wizRememberedUsedRef = useRef(new Set<string>());
  // keepLoadingDraft: azzeramento chiesto da un flusso vecchio mentre si sta
  // caricando un'altra bozza: il segnaposto di quel caricamento resta.
  const resetWizard = (opts: { keepLoadingDraft?: boolean } = {}) => {
    wizGenerationRef.current++;
    wizFreshRef.current = true;
    wizRememberedUsedRef.current = new Set();
    wizSavedAfterLeavingRef.current = null;
    setWizCampaignId(null);
    if (!opts.keepLoadingDraft) setWizLoadingDraft(null);
    setWizStepNow(1);
    setWizSingleMode(false);
    setWizName('');
    setWizDesc('');
    setWizSubject('');
    setWizProtocolla(false);
    setWizIsLegalValue(false);
    setWizTaxonomyCode('');
    setWizPhysicalCommunicationType('AR_REGISTERED_LETTER');
    setWizPostalColorPrint(false);
    setWizPostalDuplex(true);
    setWizPostalAgolTipoNotificante('NonUtilizzato');
    setWizPostalAgolSecondoTentativo('NonRichiedere');
    setWizPostalAgolNomeNotificante('');
    setWizPostalAgolNumeroCronologico('');
    setWizPostalIdCoverPage('');
    setWizBody('');
    setWizCsvFile(null);
    setWizCsvHeaders([]);
    setWizCsvRows([]);
    setWizPdfFiles([]);
    setWizUploadedAttachmentFiles(null);
    setWizCsvHasHeaders(true);
    setWizMapping({
      codice_fiscale: '',
      full_name: '',
      full_name_2: '',
      email: '',
      pec: '',
      subject: '',
      externalId: '',
    });
    setWizAttachments([]);
    setWizSignatureJobStatus(null);
    setWizValidationErrors([]);
    setWizValidationWarnings([]);
    setWizValidRows([]);
    setWizMailConfigId('');
    setWizPecReserveMailConfigId('');
    setWizAppIoMode('parallel');
    setWizAppIoDifferentiate(false);
    setWizAppIoSubjectOverride('');
    setWizAppIoBodyOverride('');
    setWizMaxReachedStep(1);
    setWizLastSyncedHeaders(null);
    setWizLastSyncedMapping(null);
    setWizRecipientsSyncFingerprint(null);
    setWizAttachmentProgress(null);
    setWizAttachmentSearch('');
    setWizAttachmentFilter('all');

    // Clear payment states
    setWizPaymentEnabled(false);
    setWizPaymentAmountCol('');
    setWizPaymentAmountType('euro');
    setWizPaymentNoticeCol('');
    setWizPaymentDueDateCol('');
    setWizPaymentPayeeType('static');
    setWizPaymentPayeeStatic('');
    setWizPaymentPayeeCol('');

    // Storico invii di prova legato alla sessione wizard corrente: azzerato
    // per non far trapelare invii di prova di una campagna sulla successiva.
    setWizTestForm({ codiceFiscale: '', email: '', pec: '' });
    setWizTestHistory([]);
    setWizTestError(null);
    setWizTestCampaignId(null);

    // Stato destinatario invio singolo (Task 1): azzerato per non far
    // trapelare i dati di un destinatario su una campagna successiva.
    setSingleCf('');
    setSingleSurname('');
    setSingleFirstName('');
    setSingleEmail('');
    setSinglePec('');
    setSingleAddress('');
    setSingleMunicipality('');
    setSingleZip('');
    setSingleProvince('');
    setSingleCountry('Italia');
    setSinglePaymentIuv('');
    setSinglePaymentImporto('');
    setSinglePaymentScadenza('');
    setWizSingleAttachmentSlots([]);
    setSingleAnprCheckedCf(null);
    setSingleInadForced(false);
    setSingleInadAddress('');
    setSingleAppIoActive(false);
    setWizManualRows([]);
    setWizManualEditingId(null);
    setWizManualChannelConfigs({});
    setWizGroupChannels([]);
    setWizGroupIndex(0);
    setWizGroupId(null);
  };

  // Sincrona: chi riprende una bozza scarica prima il CSV (loadDraft) e passa
  // qui il testo già letto, così tutte le scritture del wizard avvengono in un
  // solo blocco dopo l'ultimo controllo d'epoca (nessuno stato a metà).
  const prefillWizardFrom = (source: {
    name: string;
    description: string | null;
    channelType: 'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL';
    channelConfig: CampaignChannelConfig;
    isLegalValue?: boolean;
  }, opts: { isDuplicate: boolean; campaignId?: string; csv?: { file: File; text: string } | null }) => {
    wizGenerationRef.current++;
    wizFreshRef.current = false;
    setWizCampaignId(opts.isDuplicate ? null : (opts.campaignId || null));
    setWizSingleMode(opts.isDuplicate ? false : Boolean(source.channelConfig?.wizSingleMode));
    setWizName(opts.isDuplicate ? `${source.name} (Copia)` : source.name);
    setWizDesc(source.description || '');
    setWizChannel(source.channelType);
    setWizSubject(source.channelConfig?.subject || '');
    const prefillPostalServiceType = source.channelConfig?.postalServiceType || '';
    setWizProtocolla(
      isChannelAlwaysLegalValue(source.channelType, prefillPostalServiceType)
        ? true
        : Boolean(source.channelConfig?.protocolla),
    );
    // Duplicare una campagna non trascina il valore legale (scelta fresca
    // dell'operatore); riprendere una bozza lo ripristina fedelmente.
    setWizIsLegalValue(opts.isDuplicate ? false : Boolean(source.isLegalValue));
    setWizTaxonomyCode(source.channelConfig?.taxonomyCode || '');
    setWizPhysicalCommunicationType(source.channelConfig?.physicalCommunicationType || 'AR_REGISTERED_LETTER');
    setWizPostalServiceType(prefillPostalServiceType);
    setWizPostalReturnReceipt(source.channelConfig?.postalReturnReceipt !== undefined ? Boolean(source.channelConfig.postalReturnReceipt) : true);
    setWizPostalColorPrint(Boolean(source.channelConfig?.postalColorPrint));
    setWizPostalDuplex(source.channelConfig?.postalDuplex !== undefined ? Boolean(source.channelConfig.postalDuplex) : true);
    setWizPostalAgolTipoNotificante(source.channelConfig?.postalAgolTipoNotificante || 'NonUtilizzato');
    setWizPostalAgolSecondoTentativo(source.channelConfig?.postalAgolSecondoTentativo || 'NonRichiedere');
    setWizPostalAgolNomeNotificante(source.channelConfig?.postalAgolNomeNotificante || '');
    setWizPostalAgolNumeroCronologico(source.channelConfig?.postalAgolNumeroCronologico || '');
    setWizPostalIdCoverPage(source.channelConfig?.postalIdCoverPage || '');
    setWizPostalCodiceContratto(source.channelConfig?.postalCodiceContratto || '');
    setWizPostalAddressColumn(source.channelConfig?.physicalAddressConfig?.addressColumn || '');
    setWizPostalMunicipalityColumn(source.channelConfig?.physicalAddressConfig?.municipalityColumn || '');
    setWizPostalZipColumn(source.channelConfig?.physicalAddressConfig?.zipColumn || '');
    setWizPostalProvinceColumn(source.channelConfig?.physicalAddressConfig?.provinceColumn || '');
    setWizPostalCountryColumn(source.channelConfig?.physicalAddressConfig?.countryColumn || '');
    setWizPostalUserDataColumn(source.channelConfig?.userDataColumn || '');
    setWizBody(source.channelConfig?.body || '');
    setWizMailConfigId(source.channelConfig?.mailConfigId || '');
    setWizPecReserveMailConfigId(source.channelConfig?.pecReserveMailConfigId || '');

    const paymentConfig = source.channelConfig?.paymentConfig;
    setWizPaymentEnabled(!!paymentConfig?.enabled);
    setWizPaymentAmountCol(paymentConfig?.amountColumn || '');
    setWizPaymentAmountType(paymentConfig?.amountType || 'euro');
    setWizPaymentNoticeCol(paymentConfig?.noticeNumberColumn || '');
    setWizPaymentDueDateCol(paymentConfig?.dueDateColumn || '');
    setWizPaymentPayeeType(paymentConfig?.payeeFiscalCodeType || 'static');
    setWizPaymentPayeeStatic(paymentConfig?.payeeFiscalCodeStatic || '');
    setWizPaymentPayeeCol(paymentConfig?.payeeFiscalCodeColumn || '');
    const secondaryAppIo = (source.channelConfig?.secondaryChannels || []).find(
      (sc) => sc?.channel === 'APP_IO'
    );
    setWizAppIoServiceId(
      secondaryAppIo?.ioServiceId ||
      source.channelConfig?.appIo?.ioServiceId ||
      source.channelConfig?.serviceId ||
      source.channelConfig?.ioServiceId ||
      ''
    );
    setWizAppIoMode(
      secondaryAppIo?.mode ||
      source.channelConfig?.appIo?.mode ||
      (source.channelConfig?.appIo ? 'parallel' : 'none')
    );
    setWizAppIoDifferentiate(!!secondaryAppIo?.subjectOverride || !!secondaryAppIo?.bodyOverride);
    setWizAppIoSubjectOverride(secondaryAppIo?.subjectOverride || '');
    setWizAppIoBodyOverride(secondaryAppIo?.bodyOverride || '');
    // Non sappiamo quali allegati siano già sul server per una bozza ripresa/duplicata
    // (nessuna chiamata di verifica lato server, vedi Task 7) — reset conservativo:
    // "Avvia Test" resta disabilitato per SEND/POSTAL finché non si ripassa dallo step5.
    setWizUploadedAttachmentFiles(null);
    setWizRecipientsSyncFingerprint(null);
    setWizAttachmentProgress(null);
    setWizAttachmentSearch('');
    setWizAttachmentFilter('all');

    // Bozza salvata sul passo 5 senza allegati: il passo è nascosto, si riprende dal 6.
    const resumeAttachmentCount = ((source.channelConfig?.attachments || []) as Array<{ key?: string }>).filter(a => a.key).length;
    const initialStep = opts.isDuplicate
      ? 1
      : wizResumeStep(source.channelConfig?.wizStep || 1, !!source.channelConfig?.wizSingleMode, resumeAttachmentCount);
    setWizMaxReachedStep(initialStep);

    // Il CSV (già scaricato da loadDraft) viene riapplicato se stiamo
    // riprendendo una bozza con un file salvato. La mappatura/allegati salvati
    // vanno passati come argomenti espliciti (non tramite stato): lo stato
    // impostato in questo stesso tick non sarebbe visibile alla closure di
    // applyCsvText.
    const csv = !opts.isDuplicate && opts.campaignId && source.channelConfig?.wizCsvFilename ? opts.csv ?? null : null;
    if (csv && opts.campaignId) {
      const file = csv.file;
      setWizCsvFile(file);
      // Appena fetchato dallo stesso endpoint su cui verrebbe ri-postato:
      // già identico su disco, marcarlo "sincronizzato" evita un
      // ri-upload byte-per-byte inutile (e potenzialmente 413 su CSV
      // multi-MB da arricchimento) al primo "avanti" dopo la ripresa.
      wizCsvFileSyncedRef.current = { campaignId: opts.campaignId, file };
      const parsedHeaders = applyCsvText(
        csv.text,
        !!source.channelConfig.wizCsvHasHeaders,
        source.channelConfig?.csvMapping || null,
        source.channelConfig?.attachments || null,
        source.channelConfig?.physicalAddressConfig || null
      );
      if (source.channelConfig?.csvMapping) {
        setWizLastSyncedHeaders(parsedHeaders);
        setWizLastSyncedMapping(source.channelConfig.csvMapping);
      } else {
        setWizLastSyncedHeaders(null);
        setWizLastSyncedMapping(null);
      }

      if (source.channelConfig?.wizSingleMode) {
        // wizCsvRows non è ancora aggiornato in questo punto della stessa closure
        // (setState non è visibile nel render corrente) — rileggiamo tutte le righe
        // direttamente dal CSV appena fetchato via un secondo parse locale, sola lettura.
        const lines = csv.text.split(/\r?\n/).filter(l => l.trim().length > 0);
        if (lines.length >= 2) {
          const parseLine = (line: string) => {
            const result: string[] = [];
            let current = '';
            let inQuotes = false;
            for (let i = 0; i < line.length; i++) {
              const ch = line[i];
              if (ch === '"') inQuotes = !inQuotes;
              else if (ch === ',' && !inQuotes) { result.push(current); current = ''; }
              else current += ch;
            }
            result.push(current);
            return result.map(v => v.replace(/^"(.*)"$/, '$1').replace(/""/g, '"'));
          };
          const headerCols = parseLine(lines[0]);
          const attachmentEntries = (source.channelConfig?.attachments || []) as Array<{ key: string; label: string }>;
          const restoredRows: ManualRow[] = lines.slice(1).map((line, idx) => {
            const rowVals = parseLine(line);
            const row: Record<string, string> = {};
            headerCols.forEach((h, i) => { row[h] = rowVals[i] || ''; });
            return {
              id: `row-resume-${idx}`,
              channel: source.channelType,
              cf: row['codice_fiscale'] || '',
              // full_name è la sola colonna disponibile (handleWizManualSubmit
              // unisce cognome+nome con un solo spazio, nessuna colonna
              // separata) — non è possibile invertire lo split in modo
              // affidabile. Ripristino conservativo: l'intero valore va in
              // surname, firstName resta vuoto.
              surname: row['full_name'] || '',
              firstName: '',
              email: row['email'] || '',
              pec: row['pec'] || '',
              address: row['sd_indirizzo'] || '',
              municipality: row['sd_comune'] || '',
              zip: row['sd_cap'] || '',
              province: row['sd_provincia'] || '',
              country: row['sd_paese'] || 'Italia',
              paymentIuv: row['sd_iuv'] || '',
              paymentImporto: row['sd_importo'] || '',
              paymentScadenza: row['sd_scadenza'] || '',
              inadForced: false,
              inadAddress: '',
              registroImpreseNoPec: false,
              appIoActive: false,
              // File non ricostruibili da un percorso server (limite già
              // esistente per il caso singolo pre-refactor): l'operatore
              // ri-carica solo se vuole SOSTITUIRE l'allegato già presente
              // sul server per questa campagna.
              attachmentOverrides: {},
            };
          });
          setWizManualRows(restoredRows);
          setWizManualEditingId(null);
          setSingleCf('');
          setSingleSurname('');
          setSingleFirstName('');
          setSingleEmail('');
          setSinglePec('');
          setSingleAddress('');
          setSingleMunicipality('');
          setSingleZip('');
          setSingleProvince('');
          setSingleCountry('Italia');
          setSinglePaymentIuv('');
          setSinglePaymentImporto('');
          setSinglePaymentScadenza('');
          setWizSingleAttachmentSlots(
            attachmentEntries.map((a, i) => ({ id: `slot-resume-${i}`, label: a.label || `Allegato ${i + 1}`, file: null })),
          );
        }
      }
    } else {
      setWizCsvFile(null);
      setWizCsvHeaders([]);
      setWizCsvRows([]);
      setWizValidRows([]);
      setWizLastSyncedHeaders(null);
      setWizLastSyncedMapping(null);
    }

    // Nello stesso blocco del parse (o dell'assenza del CSV): evita di montare
    // uno step6 con wizValidRows ancora vuoto.
    setWizStepNow(initialStep);
  };

  // Caricatore della bozza (/campagne/:id/bozza), chiamato dall'effetto della
  // route. Tutti gli await (sorgente, download e lettura del CSV) avvengono
  // prima di qualunque scrittura del wizard, ognuno seguito dal controllo
  // d'epoca: se l'operatore è andato altrove (Indietro, menu) non scrive e non
  // naviga. Solo bozze: altro stato → dettaglio campagna.
  const draftLoadEpochRef = useRef<number | null>(null);
  const loadDraft = async (id: string, epoch: number): Promise<void> => {
    // Epoca cambiata ma route ancora su questa bozza (Indietro+Avanti raccolti
    // in un solo render: l'effetto d'ingresso non riparte) e nessun altro
    // caricamento partito nel frattempo: si ricarica con l'epoca nuova,
    // altrimenti il wizard resterebbe vuoto.
    let restarted = false;
    const stale = () => {
      if (navEpoch.current === epoch) return false;
      const cur = currentRoute();
      if (!restarted && cur.view === 'invio-massivo-wizard' && cur.draftId === id && draftLoadEpochRef.current === epoch) {
        restarted = true;
        void loadDraft(id, navEpoch.current);
      }
      return true;
    };
    draftLoadEpochRef.current = epoch;
    setWizLoadingDraft(id);
    try {
      const res = await apiFetch(`/campaigns/${id}/duplicate-source`);
      if (stale()) return;
      if (res.status === 404) {
        notify.error(CAMPAIGN_NOT_ACCESSIBLE_MESSAGE);
        navigate({ view: 'invio-massivo' }, { origin: 'auto', intent: 'redirect' });
        void fetchCampaigns();
        return;
      }
      if (!res.ok) throw new Error('duplicate-source');
      const source = await res.json();
      if (stale()) return;
      // Stato assente = non bozza (mai aprire nel wizard una campagna già lanciata).
      if (source.status !== 'draft') {
        navigate({ view: 'campaign-detail', campaignId: id }, { origin: 'auto', intent: 'redirect' });
        return;
      }
      let csv: { file: File; text: string } | null = null;
      if (source.channelConfig?.wizCsvFilename) {
        try {
          const csvRes = await apiFetch(`/campaigns/${id}/recipients/draft-csv`);
          if (stale()) return;
          if (csvRes.ok) {
            const blob = await csvRes.blob();
            if (stale()) return;
            const file = new File([blob], source.channelConfig.wizCsvFilename, { type: 'text/csv' });
            const text = await file.text();
            if (stale()) return;
            csv = { file, text };
          }
        } catch (err) {
          if (err instanceof ApiAuthError) return;
          // CSV non leggibile: la bozza si apre senza (come prima).
        }
        if (stale()) return;
      }
      prefillWizardFrom(source, { isDuplicate: false, campaignId: id, csv });
    } catch (err) {
      if (err instanceof ApiAuthError || stale()) return;
      // Da link diretto non c'è una vista precedente: si torna alla Lista Campagne.
      notify.error('Impossibile leggere i dati della bozza.');
      navigate({ view: 'invio-massivo' }, { origin: 'auto', intent: 'redirect' });
    } finally {
      // Il segnaposto si spegne anche se l'operatore è andato altrove, a meno
      // che nel frattempo sia partito il caricamento di un'altra bozza.
      if (draftLoadEpochRef.current === epoch) setWizLoadingDraft((cur) => (cur === id ? null : cur));
    }
  };

  // Il server ha assegnato un id alla bozza del wizard (primo salvataggio,
  // canale successivo di un gruppo): l'indirizzo segue /campagne/:id/bozza
  // (replace dentro il wizard). Mai da un effetto: lo chiama il flusso di
  // salvataggio, con l'epoca letta al suo inizio. Se nel frattempo
  // l'operatore è entrato in un altro wizard (menu, altra bozza) l'id non
  // appartiene più al wizard in memoria e non si scrive; se è solo uscito
  // dal wizard, l'id si registra (niente doppia bozza al rientro) ma non si
  // naviga.
  const wizSavedAfterLeavingRef = useRef<string | null>(null);
  const assignWizCampaignId = (id: string, epoch: number) => {
    const current = currentRoute();
    if (navEpoch.current !== epoch) {
      if (current.view !== 'invio-massivo-wizard') {
        setWizCampaignId(id);
        // Avanti verso /campagne/nuova riporterà su questa bozza.
        wizSavedAfterLeavingRef.current = id;
      }
      return;
    }
    setWizCampaignId(id);
    if (current.view === 'invio-massivo-wizard' && current.draftId !== id) {
      navigate({ view: 'invio-massivo-wizard', draftId: id }, { origin: 'auto', keepEpoch: true });
    }
  };

  // Lancio concluso dopo che l'operatore ha cambiato route (epoca diversa):
  // la campagna lanciata non resta mai come bozza modificabile in memoria.
  // Fuori dal wizard o con quella campagna ancora in memoria → reset; se è
  // tornato su /campagne/<lanciata>/bozza (Indietro/Avanti) → dettaglio.
  // Un altro wizard (menu, altra bozza) non viene toccato.
  const releaseLaunchedDraft = (launchedId: string) => {
    const current = currentRoute();
    const onLaunchedDraft = current.view === 'invio-massivo-wizard' && current.draftId === launchedId;
    const inMemory = wizCampaignIdRef.current === launchedId;
    // Il segnaposto di un'altra bozza in caricamento (es. Y aperta mentre X si
    // lanciava) non va spento: Y comparirebbe vuota fino all'arrivo dei dati.
    const loadingOther = current.view === 'invio-massivo-wizard' && current.draftId !== null && current.draftId !== launchedId;
    if (current.view !== 'invio-massivo-wizard' || onLaunchedDraft || inMemory) resetWizard({ keepLoadingDraft: loadingOther });
    if (onLaunchedDraft) navigate({ view: 'campaign-detail', campaignId: launchedId }, { origin: 'auto', intent: 'redirect' });
  };

  // wizCampaignId dell'ultimo render (aggiornato in un effetto, come il
  // contesto di navigate): releaseLaunchedDraft lo legge dopo un await.
  const wizCampaignIdRef = useRef(wizCampaignId);
  useEffect(() => {
    wizCampaignIdRef.current = wizCampaignId;
  });

  return {
    singleCf, setSingleCf, singleSurname, setSingleSurname, singleFirstName, setSingleFirstName, singleEmail,
    setSingleEmail, singlePec, setSinglePec, singleAddress, setSingleAddress, singleMunicipality,
    setSingleMunicipality, singleZip, setSingleZip, singleProvince, setSingleProvince, singleCountry,
    setSingleCountry, singlePaymentIuv, setSinglePaymentIuv, singlePaymentImporto, setSinglePaymentImporto,
    singlePaymentScadenza, setSinglePaymentScadenza, wizSingleAttachmentSlots, setWizSingleAttachmentSlots,
    singleAnprCheckedCf, setSingleAnprCheckedCf, singleInadForced,
    setSingleInadForced, singleInadAddress, setSingleInadAddress, singleRegistroImpreseNoPec,
    setSingleRegistroImpreseNoPec, singleAppIoActive, setSingleAppIoActive, wizManualRows, setWizManualRows,
    wizManualEditingId, setWizManualEditingId, wizManualChannelConfigs, setWizManualChannelConfigs,
    wizGroupChannels, setWizGroupChannels, wizGroupIndex, setWizGroupIndex, wizGroupId, setWizGroupId,
    wizStep, setWizStep, wizSingleMode, setWizSingleMode, wizName, setWizName, wizDesc, setWizDesc,
    wizChannel, setWizChannel, wizAppIoServiceId, setWizAppIoServiceId, wizCsvFile, setWizCsvFile,
    wizCsvFileSyncedRef, wizCsvHeaders, setWizCsvHeaders, wizCsvRows, setWizCsvRows, wizCsvHasHeaders,
    setWizCsvHasHeaders, wizPdfFiles, setWizPdfFiles, wizMapping, setWizMapping, wizAttachments,
    setWizAttachments, wizSignatureJobStatus, setWizSignatureJobStatus, wizValidationErrors,
    setWizValidationErrors, wizValidationWarnings, setWizValidationWarnings, wizValidRows, setWizValidRows,
    wizSubject, setWizSubject, wizProtocolla, setWizProtocolla, wizIsLegalValue, setWizIsLegalValue,
    wizTaxonomyCode, setWizTaxonomyCode, wizPhysicalCommunicationType, setWizPhysicalCommunicationType,
    wizPostalServiceType, setWizPostalServiceType, wizPostalReturnReceipt, setWizPostalReturnReceipt,
    wizPostalColorPrint, setWizPostalColorPrint, wizPostalDuplex, setWizPostalDuplex,
    wizPostalCodiceContratto, setWizPostalCodiceContratto, wizPostalAgolTipoNotificante,
    setWizPostalAgolTipoNotificante, wizPostalAgolSecondoTentativo, setWizPostalAgolSecondoTentativo,
    wizPostalAgolNomeNotificante, setWizPostalAgolNomeNotificante, wizPostalAgolNumeroCronologico,
    setWizPostalAgolNumeroCronologico, wizPostalIdCoverPage, setWizPostalIdCoverPage, wizPostalAddressColumn,
    setWizPostalAddressColumn, wizPostalMunicipalityColumn, setWizPostalMunicipalityColumn,
    wizPostalZipColumn, setWizPostalZipColumn, wizPostalProvinceColumn, setWizPostalProvinceColumn,
    wizPostalCountryColumn, setWizPostalCountryColumn, wizPostalUserDataColumn, setWizPostalUserDataColumn,
    wizBody, setWizBody, wizLastFocusedField, setWizLastFocusedField, wizPreviewIndex, setWizPreviewIndex,
    wizPreviewResult, setWizPreviewResult, wizPreviewLoading, setWizPreviewLoading, wizPreviewChannelTab,
    setWizPreviewChannelTab, wizSending, setWizSending, wizUploadProgress, setWizUploadProgress,
    wizUploadedAttachmentFiles, setWizUploadedAttachmentFiles, wizMailConfigId, setWizMailConfigId,
    wizPecReserveMailConfigId, setWizPecReserveMailConfigId, wizAppIoMode, setWizAppIoMode,
    wizAppIoDifferentiate, setWizAppIoDifferentiate, wizAppIoSubjectOverride, setWizAppIoSubjectOverride,
    wizAppIoBodyOverride, setWizAppIoBodyOverride, wizCampaignId, setWizCampaignId, wizLoadingDraft,
    setWizLoadingDraft, wizDraftSaving, setWizDraftSaving, wizMaxReachedStep, setWizMaxReachedStep,
    wizLastSyncedHeaders, setWizLastSyncedHeaders, wizLastSyncedMapping, setWizLastSyncedMapping,
    wizRecipientsSyncFingerprint, setWizRecipientsSyncFingerprint, wizAttachmentProgress,
    setWizAttachmentProgress, wizAttachmentSearch, setWizAttachmentSearch, wizAttachmentFilter,
    setWizAttachmentFilter, wizTestForm, setWizTestForm, wizTestHistory, setWizTestHistory,
    wizTestSubmitting, setWizTestSubmitting, wizTestError, setWizTestError, wizTestCampaignId,
    setWizTestCampaignId, wizPaymentEnabled, setWizPaymentEnabled, wizPaymentAmountCol,
    setWizPaymentAmountCol, wizPaymentAmountType, setWizPaymentAmountType, wizPaymentNoticeCol,
    setWizPaymentNoticeCol, wizPaymentDueDateCol, setWizPaymentDueDateCol, wizPaymentPayeeType,
    setWizPaymentPayeeType, wizPaymentPayeeStatic, setWizPaymentPayeeStatic, wizPaymentPayeeCol,
    setWizPaymentPayeeCol, wizCampaignAccess,
    setWizCampaignAccess, wizCampaignAccessReload, setWizCampaignAccessReload, wizGenerationRef,
    wizSavedAfterLeavingRef, wizFreshRef, wizRememberedUsedRef, applyCsvText, resetWizard, prefillWizardFrom, loadDraft,
    assignWizCampaignId, releaseLaunchedDraft,
  };
}

export type WizardCore = ReturnType<typeof useWizardCore>;

export function useWizardStore(deps: WizardFlowDeps) {
  const core = useWizardCore(deps);
  return { ...core, ...useWizardFlows(core, deps) };
}

export type WizardStore = ReturnType<typeof useWizardStore>;
