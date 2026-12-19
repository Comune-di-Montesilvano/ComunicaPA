// Logica del wizard (/campagne/nuova[/singolo], /campagne/:id/bozza): gestori,
// effetti e valori derivati che prima vivevano in App. Composto in
// useWizardStore, quindi creato una volta in App e vivo anche a vista smontata:
// salvataggi, upload, lancio (e preparazione del canale successivo di un gruppo),
// verifica firme, caricamento bozza e ingresso nel wizard proseguono anche se
// l'operatore esce dalla vista, come prima dello split.

import type React from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { abbreviateLongMunicipality, isValidCap, matchCountry } from '@comunicapa/shared-types';
import { ADMIN_API_BASE, ApiAuthError } from '../api';
import { uploadFileInChunks } from '../chunked-upload';
import { uploadDraftCsv } from '../draft-csv-upload';
import type { UnsignedDecision } from '../components/signature/UnsignedDecisionModal';
import { invalidFilesPlainText, invalidRecipientsText } from '../components/signature/invalidSignature';
import type { SignatureJobStatus } from '../components/signature/types';
import { ActionCancelled, ActionError } from '../action-error';
import { errorMessage } from '../error-message';
import { notify } from '../notify';
import { isChannelAlwaysLegalValue, isValidCfOrPiva, isValidEmailFormat, resolvePostalContract } from '../format';
import { newWizardEntry } from '../navigation';
import type { PhysicalAddressConfigColumns } from './campaigns';
import type { ManualRow } from './wizard';
import { coDeliveryModeWithServices, pickRememberedIoServiceId, pickRememberedOnce, pickWizardMailConfigId } from '../wizard-defaults';
import { browserStorage, readWizardDefaults, saveWizardDefaults, type WizardDefaults } from '../lib/local-memory';
import type { Route } from '../routes';
import type { AppConfig } from './app-config';
import { APP_IO_MARKDOWN_MAX, APP_IO_MARKDOWN_MIN, APP_IO_SUBJECT_MAX, APP_IO_SUBJECT_MIN, SEND_SUBJECT_MAX, SUBJECT_ATTACHMENT_PLACEHOLDER_RE, findOrphanAttachmentPlaceholder, persistedAttachments, hasValidAttachmentPlaceholders, isAutoSingleName, wizStepAfterTemplate, manualRowEffectiveChannel, wizPlainTextLength } from '../wizard-rules';
import type { WizardCore, WizardStoreDeps } from './wizard';
import { DRAFT_NAME_REQUIRED } from '../views/wizard/setup-validation';

export interface WizardFlowDeps extends WizardStoreDeps {
  token: string | null;
  /** Operatore connesso: chiave della memoria locale (ultimi valori scelti). */
  username: string | null;
  route: Route;
  /** Configurazione salvata (mittenti, servizi App IO, fornitori postali, INAD). */
  config: AppConfig;
}

function rememberedDefaultsOf(username: string | null): WizardDefaults {
  const st = browserStorage();
  return st && username ? readWizardDefaults(st, username) : {};
}

export function useWizardFlows(w: WizardCore, deps: WizardFlowDeps) {
  const { apiFetch, token, username, route, navigate, navEpoch, currentRoute, fetchCampaigns, config } = deps;
  const { ioServices, ioServicesLoaded, mailConfigs, postalProviders } = config;
  const draftRouteId = route.view === 'invio-massivo-wizard' && route.draftId ? route.draftId : null;
  const newWizardRouteMode = route.view === 'invio-massivo-wizard' && 'wizardMode' in route ? route.wizardMode : null;
  const {
    applyCsvText, assignWizCampaignId, loadDraft, releaseLaunchedDraft, resetWizard,
    setSingleAddress, setSingleAnprCheckedCf, setSingleAppIoActive,
    setSingleCf, setSingleCountry, setSingleEmail, setSingleFirstName, setSingleInadAddress,
    setSingleInadForced, setSingleMunicipality, setSinglePaymentImporto, setSinglePaymentIuv,
    setSinglePaymentScadenza, setSinglePec, setSingleProvince, setSingleRegistroImpreseNoPec,
    setSingleSurname, setSingleZip, setWizAppIoDifferentiate, setWizAppIoMode,
    setWizAppIoServiceId, setWizAttachmentProgress, setWizAttachments, setWizBody,
    setWizCampaignAccess, setWizChannel, setWizCsvFile, setWizDraftSaving, setWizGroupChannels,
    setWizGroupId, setWizGroupIndex, setWizLastSyncedHeaders, setWizLastSyncedMapping,
    setWizMailConfigId, setWizManualChannelConfigs, setWizManualEditingId, setWizManualRows,
    setWizMapping, setWizMaxReachedStep, setWizName, setWizPaymentAmountCol,
    setWizPaymentAmountType, setWizPaymentDueDateCol, setWizPaymentEnabled, setWizPaymentNoticeCol,
    setWizPdfFiles, setWizPhysicalCommunicationType, setWizPostalAddressColumn,
    setWizPostalAgolNomeNotificante, setWizPostalAgolNumeroCronologico,
    setWizPostalAgolSecondoTentativo, setWizPostalAgolTipoNotificante, setWizPostalCodiceContratto,
    setWizPostalColorPrint, setWizPostalCountryColumn, setWizPostalDuplex,
    setWizPostalMunicipalityColumn, setWizPostalProvinceColumn, setWizPostalReturnReceipt,
    setWizPostalServiceType, setWizPostalZipColumn, setWizPreviewIndex, setWizPreviewLoading,
    setWizPreviewResult, setWizRecipientsSyncFingerprint, setWizSending, setWizSignatureJobStatus,
    setWizSingleAttachmentSlots, setWizSingleMode, setWizStep, setWizSubject, setWizTaxonomyCode,
    setWizTestCampaignId, setWizTestError, setWizTestForm, setWizTestHistory, setWizTestSubmitting,
    setWizUploadProgress, setWizUploadedAttachmentFiles, setWizValidRows, setWizValidationErrors,
    setWizValidationWarnings, singleAddress, singleAppIoActive, singleCf, singleCountry,
    singleEmail, singleFirstName, singleInadAddress, singleInadForced, singleMunicipality,
    singlePaymentImporto, singlePaymentIuv, singlePaymentScadenza, singlePec, singleProvince,
    singleRegistroImpreseNoPec, singleSurname, singleZip, wizAppIoBodyOverride,
    wizAppIoDifferentiate, wizAppIoMode, wizAppIoServiceId, wizAppIoSubjectOverride,
    wizAttachments, wizBody, wizCampaignAccess, wizCampaignAccessReload, wizCampaignId, wizChannel,
    wizCsvFile, wizCsvFileSyncedRef, wizCsvHasHeaders, wizCsvHeaders, wizCsvRows, wizDesc,
    wizFreshRef, wizRememberedUsedRef, wizGenerationRef, wizGroupChannels, wizGroupId, wizGroupIndex, wizIsLegalValue,
    wizMailConfigId, wizManualChannelConfigs, wizManualEditingId, wizManualRows, wizMapping,
    wizName, wizPaymentAmountCol, wizPaymentAmountType, wizPaymentDueDateCol, wizPaymentEnabled,
    wizPaymentNoticeCol, wizPaymentPayeeCol, wizPaymentPayeeStatic, wizPaymentPayeeType,
    wizPdfFiles, wizPecReserveMailConfigId, wizPhysicalCommunicationType, wizPostalAddressColumn,
    wizPostalAgolNomeNotificante, wizPostalAgolNumeroCronologico, wizPostalAgolSecondoTentativo,
    wizPostalAgolTipoNotificante, wizPostalCodiceContratto, wizPostalColorPrint,
    wizPostalCountryColumn, wizPostalDuplex, wizPostalIdCoverPage, wizPostalMunicipalityColumn,
    wizPostalProvinceColumn, wizPostalReturnReceipt, wizPostalServiceType, wizPostalUserDataColumn,
    wizPostalZipColumn, wizPreviewChannelTab, wizPreviewIndex, wizProtocolla,
    wizRecipientsSyncFingerprint, wizSavedAfterLeavingRef, wizSignatureJobStatus,
    wizSingleAttachmentSlots, wizSingleMode, wizStep, wizSubject, wizTaxonomyCode, wizTestForm,
    wizUploadedAttachmentFiles, wizValidRows, wizValidationErrors,
  } = w;

  // Wizard singolo: SEND ha solo Oggetto (nessun body reale, contenuto = allegato)
  // e POSTAL non mostra mai template in singolo (INAD mai automatico, vedi
  // gate settInadCheckEnabled && !wizSingleMode) — per questi due canali lo
  // step "Template" viene saltato del tutto nella step-bar, l'Oggetto si
  // inserisce direttamente nello step finale "Anteprima e Invio".
  const wizSingleNeedsTemplateStep = wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'APP_IO';

  // Invio Manuale SEND: decisione dell'operatore su allegati non firmati,
  // risolta da UnsignedDecisionModal (firma Aruba / invia comunque / annulla).
  const [unsignedDecision, setUnsignedDecision] = useState<{
    campaignId: string;
    status: SignatureJobStatus;
    arubaEnabled: boolean;
    signatureRequired: boolean;
    resolve: (d: UnsignedDecision) => void;
  } | null>(null);

  const getWizRowFullName = useCallback((row: Record<string, string>) => {
    if (!row) return '';
    const fn1 = row[wizMapping.full_name] || '';
    const fn2 = wizMapping.full_name_2 ? (row[wizMapping.full_name_2] || '') : '';
    return [fn1, fn2].filter(Boolean).join(' ');
  }, [wizMapping.full_name, wizMapping.full_name_2]);

  // Con CSV senza header le colonne sono "Colonna N": senza un'anteprima del
  // valore reale l'operatore non ha modo di sapere quale colonna scegliere.
  const wizColumnOptionLabel = (h: string): string => {
    const sample = wizCsvRows[0]?.[h];
    if (!sample) return h;
    const truncated = sample.length > 30 ? `${sample.slice(0, 30)}…` : sample;
    return `${h} — ${truncated}`;
  };

  // Anteprima Step 4: chiama l'endpoint reale di rendering (stesso motore
  // usato per l'invio) invece di ricostruire il template a mano nel JSX.
  useEffect(() => {
    if ((wizStep !== 4 && wizStep !== 6) || !wizValidRows[wizPreviewIndex]) {
      return;
    }
    const row = wizValidRows[wizPreviewIndex];
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setWizPreviewLoading(true);
      apiFetch(`/campaigns/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          campaignId: wizCampaignId || undefined,
          channelType: wizPreviewChannelTab === 'APP_IO' ? 'APP_IO' : (wizPreviewChannelTab === 'PEC' ? 'PEC' : wizChannel),
          subject: wizPreviewChannelTab === 'APP_IO'
            ? (wizAppIoDifferentiate ? wizAppIoSubjectOverride : wizSubject)
            : ((wizMapping.subject && row[wizMapping.subject]?.trim()) || wizSubject || 'Oggetto della comunicazione'),
          body: wizPreviewChannelTab === 'APP_IO'
            ? (wizAppIoDifferentiate ? wizAppIoBodyOverride : wizBody)
            : (wizBody || ''),
          attachments: persistedAttachments(wizAttachments || [])
            .map((a, i) => ({
              key: a.key || `key_${i + 1}`,
              label: a.label || a.key || (a.labelColumn ? `Da colonna ${a.labelColumn}` : `Allegato ${i + 1}`),
              labelColumn: a.labelColumn,
            })),
          recipient: {
            codiceFiscale: (wizMapping.codice_fiscale && row[wizMapping.codice_fiscale]) || 'TSTMRA80A01H501U',
            fullName: getWizRowFullName(row) || 'Destinatario di prova',
            email: (wizMapping.email && row[wizMapping.email]) || undefined,
            pec: (wizMapping.pec && row[wizMapping.pec]) || undefined,
            extraData: row || {},
            protocolNumber: wizProtocolla ? '[N. Protocollo]' : undefined,
          },
          // Cortesia canale primario nell'anteprima App IO: solo se la co-consegna
          // è parallela (in esclusiva il canale primario non parte, nessuna cortesia).
          ...(wizPreviewChannelTab === 'APP_IO' && wizAppIoMode === 'parallel' ? {
            appIoParallelPrimaryChannel: wizChannel,
            ...(wizChannel === 'POSTAL' ? {
              physicalAddressConfig: {
                enabled: true,
                addressColumn: wizPostalAddressColumn,
                municipalityColumn: wizPostalMunicipalityColumn,
                zipColumn: wizPostalZipColumn,
                provinceColumn: wizPostalProvinceColumn,
                countryColumn: wizPostalCountryColumn,
              },
            } : {}),
          } : {}),
        }),
      })
        .then(async (res) => {
          if (!res.ok) {
            const errBody = await res.text();
            throw new Error(`preview failed ${res.status} - ${errBody}`);
          }
          return res.json();
        })
        .then((data) => setWizPreviewResult(data))
        .catch((err) => {
          if (err.name !== 'AbortError' && !(err instanceof ApiAuthError)) {
            console.error('Preview fetch error:', err);
            setWizPreviewResult(null);
          }
        })
        .finally(() => setWizPreviewLoading(false));
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- apiFetch non memoizzata: il trigger è token
  }, [wizStep, wizPreviewIndex, wizSubject, wizBody, wizChannel, wizAttachments, wizValidRows, wizMapping, token, wizPreviewChannelTab, wizAppIoDifferentiate, wizAppIoSubjectOverride, wizAppIoBodyOverride, wizProtocolla, getWizRowFullName, wizAppIoMode, wizCampaignId, wizPostalAddressColumn, wizPostalCountryColumn, wizPostalMunicipalityColumn, wizPostalProvinceColumn, wizPostalZipColumn]);

  // Step 7: precompila il form di test dal primo record CSV valido, usando
  // la stessa mappatura colonne del canale corrente (CF/email/pec).
  // Solo all'ingresso nello step, non a ogni digitazione del form.
  useEffect(() => {
    if (wizStep !== 7 || wizValidRows.length === 0) return;
    const first = wizValidRows[0];
    setWizTestForm((prev) => ({
      ...prev,
      codiceFiscale: first[wizMapping.codice_fiscale] ?? '',
      email: first[wizMapping.email] ?? '',
      pec: first[wizMapping.pec] ?? '',
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wizStep]);

  // App IO impone al campo content.markdown una lunghezza >= 80 e < 10001
  // caratteri (altrimenti PagoPA rifiuta con HTTP 400 "Invalid message
  // [Moved down below settInadCheckEnabled]

  const wizAppIoInvolved = wizChannel === 'APP_IO' || wizAppIoMode !== 'none';
  const wizAppIoBodyText = wizChannel === 'APP_IO'
    ? wizBody
    : (wizAppIoDifferentiate ? wizAppIoBodyOverride : wizBody);
  const wizAppIoBodyLen = wizAppIoInvolved ? wizPlainTextLength(wizAppIoBodyText) : 0;
  const wizAppIoBodyLenInvalid = wizAppIoInvolved
    && (wizAppIoBodyLen < APP_IO_MARKDOWN_MIN || wizAppIoBodyLen > APP_IO_MARKDOWN_MAX);

  // Stesso vincolo di PagoPA su content.subject (>= 10 e < 121 caratteri) —
  // errore reale riscontrato: HTTP 400 "value ... at root.content.subject is
  // not a valid [string of length >= 10 and < 121]". Nessun check bloccante
  // esisteva finché l'invio non falliva lato provider.
  const wizAppIoSubjectText = wizChannel === 'APP_IO'
    ? wizSubject
    : (wizAppIoDifferentiate ? wizAppIoSubjectOverride : wizSubject);
  const wizAppIoSubjectLen = wizAppIoInvolved ? wizAppIoSubjectText.length : 0;
  const wizAppIoSubjectLenInvalid = wizAppIoInvolved
    && (wizAppIoSubjectLen < APP_IO_SUBJECT_MIN || wizAppIoSubjectLen > APP_IO_SUBJECT_MAX);

  // I segnaposto allegati valgono solo nel testo: nell'oggetto il backend li
  // toglie (processSubjectTemplate). Bug reale: "Comunicazione importante
  // %%elenco_allegati%%" → oggetto espanso oltre 120 caratteri → HTTP 400 App IO.
  const wizSubjectHasAttachmentPlaceholder =
    SUBJECT_ATTACHMENT_PLACEHOLDER_RE.test(wizSubject) ||
    (wizAppIoMode !== 'none' && wizAppIoDifferentiate && SUBJECT_ATTACHMENT_PLACEHOLDER_RE.test(wizAppIoSubjectOverride));

  // SEND: oggetto max 134 caratteri, sia il template unico sia la colonna
  // CSV per destinatario (righe vuote ripiegano sul template).
  const wizSendSubjectLenInvalid = wizChannel === 'SEND' && wizSubject.length > SEND_SUBJECT_MAX;
  const wizSendSubjectColumnTooLong = wizChannel === 'SEND' && wizMapping.subject
    ? wizCsvRows.filter(r => (r[wizMapping.subject] ?? '').trim().length > SEND_SUBJECT_MAX).length
    : 0;

  // Se ci sono allegati configurati, il template deve poterli referenziare
  // (elenco o tutti i link singoli) — altrimenti il destinatario non ha modo
  // di scaricarli. POSTAL/SEND esclusi: per loro il body non è mai il
  // contenuto reale (vedi gotcha CLAUDE.md).
  const wizAttachmentCount = wizAttachments.filter(a => a.key).length;
  const wizPrimaryBodyMissingAttachmentPlaceholder =
    (wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'APP_IO') &&
    !hasValidAttachmentPlaceholders(wizBody, wizAttachmentCount);
  const wizAppIoBodyMissingAttachmentPlaceholder =
    wizAppIoMode !== 'none' && wizAppIoDifferentiate &&
    !hasValidAttachmentPlaceholders(wizAppIoBodyOverride, wizAttachmentCount);
  // Regola opposta: segnaposto allegati senza allegato corrispondente
  // (%%elenco_allegati%% senza allegati, %%allegatoK%% oltre il numero
  // configurato) — il cittadino riceverebbe un punto vuoto. Stessi canali e
  // stesso testo App IO dei controlli sopra; il server ripete il blocco al lancio.
  const wizPrimaryBodyOrphanPlaceholder =
    (wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'APP_IO')
      ? findOrphanAttachmentPlaceholder(wizBody, wizAttachmentCount)
      : null;
  const wizAppIoBodyOrphanPlaceholder =
    wizAppIoMode !== 'none' && wizAppIoDifferentiate
      ? findOrphanAttachmentPlaceholder(wizAppIoBodyOverride, wizAttachmentCount)
      : null;

  // Passo 1 wizard: mittente predefinito anche quando EMAIL/PEC è già il canale
  // all'apertura (non solo al cambio canale) e mai un mittente dell'altro tipo
  // dopo un passaggio EMAIL ↔ PEC.
  // In una campagna nuova propone prima l'ultimo mittente scelto dall'operatore
  // per il canale, se ancora configurato e attivo.
  // Il ricordato si propone una volta sola per wizard nuovo: un campo svuotato non torna lì.
  useEffect(() => {
    const remembered = wizFreshRef.current && (wizChannel === 'EMAIL' || wizChannel === 'PEC')
      ? rememberedDefaultsOf(username).mailConfigByChannel?.[wizChannel]
      : undefined;
    const next = pickRememberedOnce(wizRememberedUsedRef.current, `mail:${wizChannel}`, remembered,
      (r) => pickWizardMailConfigId(mailConfigs, wizChannel, wizMailConfigId, r));
    if (next !== wizMailConfigId) setWizMailConfigId(next);
  }, [mailConfigs, wizChannel, wizMailConfigId, setWizMailConfigId, username, wizFreshRef, wizRememberedUsedRef]);

  // Campagna nuova: ultimo servizio App IO scelto dall'operatore, se ancora
  // configurato (bozza ripresa o duplicata: valore della campagna).
  useEffect(() => {
    if (!wizFreshRef.current) return;
    const remembered = rememberedDefaultsOf(username).ioServiceId;
    const next = pickRememberedOnce(wizRememberedUsedRef.current, 'io', remembered,
      (r) => pickRememberedIoServiceId(ioServices, wizAppIoServiceId, r));
    if (next !== wizAppIoServiceId) setWizAppIoServiceId(next);
  }, [ioServices, wizChannel, wizAppIoServiceId, setWizAppIoServiceId, username, wizFreshRef, wizRememberedUsedRef]);

  // Dopo un salvataggio bozza o un lancio riusciti: mittente del canale e
  // servizio App IO usati diventano la proposta per la prossima campagna nuova.
  const rememberWizardChoices = () => {
    const st = browserStorage();
    if (!st || !username) return;
    const prev = readWizardDefaults(st, username);
    const next: WizardDefaults = { ...prev };
    if ((wizChannel === 'EMAIL' || wizChannel === 'PEC') && wizMailConfigId) {
      next.mailConfigByChannel = { ...prev.mailConfigByChannel, [wizChannel]: wizMailConfigId };
    }
    const usesIo = wizChannel === 'APP_IO' ||
      ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none');
    if (usesIo && wizAppIoServiceId) next.ioServiceId = wizAppIoServiceId;
    saveWizardDefaults(st, username, next);
  };

  // Co-consegna App IO senza servizi configurati: disabilitata, altrimenti il
  // passo 1 resta bloccato sul servizio obbligatorio senza alcun messaggio.
  useEffect(() => {
    setWizAppIoMode(prev => coDeliveryModeWithServices(prev, ioServicesLoaded, ioServices.length));
  }, [ioServicesLoaded, ioServices.length, wizAppIoMode, setWizAppIoMode]);

  // Invio di prova solo dove c'è un testo da controllare e nessun costo per
  // notifica (stesse regole di launchTestSend nel backend): Email, PEC, App IO;
  // Postalizzazione solo con App IO o controllo INAD attivi, e la prova arriva
  // solo da lì (la raccomandata non parte mai). Mai SEND.
  const wizPostalTestAppIo = wizChannel === 'POSTAL' && wizAppIoMode !== 'none' && !!wizAppIoServiceId;
  const wizPostalTestInad = wizChannel === 'POSTAL' && config.inadCheckEnabled && !wizSingleMode;
  const wizTestSendAllowed = wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'APP_IO' || wizPostalTestAppIo || wizPostalTestInad;

  // App IO impone al campo content.markdown una lunghezza >= 80 e < 10001
  // caratteri (altrimenti PagoPA rifiuta con HTTP 400 "Invalid message
  // structure"). Vale sia per il canale App IO diretto sia per il testo
  // (eventualmente differenziato) usato in co-consegna con EMAIL/PEC.
  // POSTAL non ha un body "riusabile" per App IO (è html da stampa, non testo
  // per notifica push): niente fallback silenzioso al corpo della lettera,
  // il campo differenziato è sempre attivo per questo canale (checkbox nascosta).
  useEffect(() => {
    if (wizChannel === 'POSTAL' && wizAppIoMode !== 'none' && !wizAppIoDifferentiate) {
      // Se INAD è disattivo (né globalmente né per la campagna via PEC di riserva),
      // o se è un invio singolo, la POSTAL non ha un template PEC da riusare.
      const hasInad = config.inadCheckEnabled || !!wizPecReserveMailConfigId;
      if (!hasInad || wizSingleMode) {
        setWizAppIoDifferentiate(true);
      }
    }
  }, [wizChannel, wizAppIoMode, wizAppIoDifferentiate, config.inadCheckEnabled, wizSingleMode, wizPecReserveMailConfigId, setWizAppIoDifferentiate]);

  const parseCsvFile = (
    file: File,
    hasHeaders: boolean,
    pendingMappingOverride?: typeof wizMapping | null,
    pendingAttachmentsOverride?: Array<{ key: string; label: string }> | null,
    pendingPhysicalAddressOverride?: PhysicalAddressConfigColumns | null
  ): Promise<string[]> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        resolve(applyCsvText(
          event.target?.result as string,
          hasHeaders,
          pendingMappingOverride,
          pendingAttachmentsOverride,
          pendingPhysicalAddressOverride,
        ));
      };
      reader.onerror = () => resolve([]);
      reader.readAsText(file);
    });
  };

  const handleWizCsvChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setWizCsvFile(file);
    parseCsvFile(file, wizCsvHasHeaders);
  };

  const handleWizMappingChange = (field: string, value: string) => {
    setWizMapping(prev => ({ ...prev, [field]: value }));
  };

  const runWizAnprCheck = async () => {
    if (!isValidCfOrPiva(singleCf)) {
      throw new ActionError('Codice Fiscale/P.IVA non valido: 16 caratteri alfanumerici o 11 cifre.');
    }
    try {
      const res = await apiFetch('/domicilio/cerca', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codiceFiscale: singleCf }),
      });
      const data = await res.json();
      setSingleAnprCheckedCf(singleCf);

      // Partita IVA: risposta con `registroImprese` invece di `anpr`/`inad`/`appIo`
      // (vedi DomicilioService.cercaDomicilio) — persona giuridica, ramo separato.
      if (data?.registroImprese) {
        const ri = data.registroImprese;
        if (ri.success && ri.found) {
          if (ri.denominazione) {
            setSingleSurname(ri.denominazione);
            if (wizManualRows.length === 0) setWizName(`Invio singolo a ${ri.denominazione}`);
          }
          const sedeIndirizzo = ri.data?.sede?.indirizzo;
          if (sedeIndirizzo) {
            const via = [sedeIndirizzo.toponimo, sedeIndirizzo.via].filter(Boolean).join(' ');
            setSingleAddress([via, sedeIndirizzo.nCivico].filter(Boolean).join(', '));
            setSingleMunicipality(sedeIndirizzo.comune || '');
            setSingleZip(sedeIndirizzo.cap || '');
            setSingleProvince(sedeIndirizzo.provincia || '');
            setSingleCountry('Italia');
          }
          const pecFound = Boolean(ri.pec);
          setSingleInadForced(pecFound);
          setSingleInadAddress(pecFound ? ri.pec : '');
          setSingleRegistroImpreseNoPec(!pecFound);
          if (pecFound) {
            setWizChannel('PEC');
            setSinglePec(ri.pec);
            setWizPaymentEnabled(false);
          }
        } else {
          setSingleRegistroImpreseNoPec(false);
        }
        // App IO non si applica a una Partita IVA (n/a, vedi matrice canali).
        setSingleAppIoActive(false);
        setWizAppIoMode('none');
        return;
      }

      const g = data?.anpr?.generalita;
      if (data?.anpr?.success && data?.anpr?.found && g) {
        if (g.cognome) setSingleSurname(g.cognome);
        if (g.nome) setSingleFirstName(g.nome);
        const nomeCompleto = [g.cognome, g.nome].filter(Boolean).join(' ');
        if (nomeCompleto && wizManualRows.length === 0) setWizName(`Invio singolo a ${nomeCompleto}`);
      }

      const residenza = data?.anpr?.residenza?.[0];
      if (data?.anpr?.success && data?.anpr?.found && residenza?.indirizzo) {
        const ind = residenza.indirizzo;
        const via = [ind.toponimo?.specie, ind.toponimo?.denominazioneToponimo].filter(Boolean).join(' ');
        const civico = [ind.numeroCivico?.numero, ind.numeroCivico?.lettera].filter(Boolean).join('');
        setSingleAddress([via, civico].filter(Boolean).join(', '));
        setSingleMunicipality(ind.comune?.nomeComune || '');
        setSingleZip(ind.cap || '');
        setSingleProvince(ind.comune?.siglaProvinciaIstat || '');
        setSingleCountry('Italia');
      } else if (data?.anpr?.success && data?.anpr?.found && residenza?.localitaEstera?.indirizzoEstero) {
        const ind = residenza.localitaEstera.indirizzoEstero;
        const via = [ind.toponimo?.denominazione, ind.toponimo?.numeroCivico].filter(Boolean).join(' ');
        const paeseRaw = ind.localita?.descrizioneStato || '';
        const matched = paeseRaw ? matchCountry(paeseRaw) : null;
        setSingleAddress(via);
        setSingleMunicipality(ind.localita?.descrizioneLocalita || '');
        setSingleZip(ind.cap || '');
        setSingleProvince('');
        setSingleCountry(matched || paeseRaw || 'Italia');
      } else {
        // Nessun indirizzo (domestico o AIRE) trovato per questo CF: azzera
        // singleCountry, altrimenti resta al valore di un CF precedente
        // controllato nella stessa sessione del form, facendo scattare
        // falsamente il badge "Compilato da AIRE" (singleAnprCheckedCf
        // viene comunque aggiornato al CF corrente sopra).
        setSingleCountry('Italia');
      }

      const inadFound = Boolean(data?.inad?.success && data?.inad?.found && (data?.inad?.digitalAddress?.length ?? 0) > 0);
      const appIoActiveNow = Boolean(data?.appIo?.success && data?.appIo?.active);
      setSingleInadForced(inadFound);
      setSingleInadAddress(inadFound ? data.inad.digitalAddress[0].digitalAddress : '');
      if (inadFound) {
        setWizChannel('PEC');
        setSinglePec(data.inad.digitalAddress[0].digitalAddress);
        // PEC non è mai SEND/APP_IO: replica la stessa condizione di eleggibilità
        // pagamenti usata altrove (select canale, card Opzioni di Invio), che qui
        // bypassiamo forzando il canale direttamente (vedi finding 2 review finale).
        if (!(wizAppIoMode === 'parallel' && appIoActiveNow)) {
          setWizPaymentEnabled(false);
        }
      }

      setSingleAppIoActive(appIoActiveNow);
      // Default: se App IO risulta attivo per il destinatario, la co-consegna
      // parte già in modalità parallela (combinato) — l'operatore può comunque
      // passare a esclusiva o disabilitarla dal select. Se non attivo, azzera.
      setWizAppIoMode(appIoActiveNow ? 'parallel' : 'none');
    } catch (err) {
      // Rifiuta: il bottone trema (sessione scaduta: silenzio)
      if (err instanceof ApiAuthError) throw err;
      throw new ActionError(errorMessage(err, 'Errore di connessione durante la verifica ANPR.'));
    }
  };

  const needsWizSinglePhysicalAddress = wizChannel === 'POSTAL' || wizChannel === 'SEND';

  const buildManualRowFromForm = (id: string): ManualRow => ({
    id,
    channel: wizChannel,
    cf: singleCf.toUpperCase(),
    surname: singleSurname.trim(),
    firstName: singleFirstName.trim(),
    email: singleEmail,
    pec: singlePec,
    address: singleAddress,
    // Uno dei 5 comuni italiani noti oltre 30 caratteri (vedi
    // abbreviateLongMunicipality, @comunicapa/shared-types) → forma
    // abbreviata applicata qui in modo trasparente, mai un blocco.
    municipality: abbreviateLongMunicipality(singleMunicipality),
    zip: singleZip,
    province: singleProvince,
    country: singleCountry,
    paymentIuv: singlePaymentIuv,
    paymentImporto: singlePaymentImporto,
    paymentScadenza: singlePaymentScadenza,
    inadForced: singleInadForced,
    inadAddress: singleInadAddress,
    registroImpreseNoPec: singleRegistroImpreseNoPec,
    appIoActive: singleAppIoActive,
    attachmentOverrides: {},
  });

  const clearManualRowForm = () => {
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
    setSingleAnprCheckedCf(null);
    setSingleInadForced(false);
    setSingleInadAddress('');
    setSingleRegistroImpreseNoPec(false);
    setSingleAppIoActive(false);
    setWizManualEditingId(null);
  };

  const isManualCfDuplicate = (cf: string, excludeId: string | null): boolean =>
    wizManualRows.some(r => r.id !== excludeId && r.cf === cf.toUpperCase());

  const groupForcesLegalValue = (): boolean =>
    wizManualRows.some(r => isChannelAlwaysLegalValue(r.channel, wizManualChannelConfigs[r.channel]?.postalServiceType));

  const groupForcesProtocol = (): boolean =>
    wizManualRows.some(r => r.channel === 'SEND');

  const isFirstRowOfChannel = (channel: ManualRow['channel']): boolean =>
    !wizManualChannelConfigs[channel];

  const captureManualChannelConfig = (channel: ManualRow['channel']) => {
    setWizManualChannelConfigs(prev => ({
      ...prev,
      [channel]: {
        mailConfigId: wizMailConfigId,
        taxonomyCode: wizTaxonomyCode,
        physicalCommunicationType: wizPhysicalCommunicationType,
        postalServiceType: wizPostalServiceType,
        postalReturnReceipt: wizPostalReturnReceipt,
        postalColorPrint: wizPostalColorPrint,
        postalDuplex: wizPostalDuplex,
        postalAgolTipoNotificante: wizPostalAgolTipoNotificante,
        postalAgolSecondoTentativo: wizPostalAgolSecondoTentativo,
        postalAgolNomeNotificante: wizPostalAgolNomeNotificante,
        postalAgolNumeroCronologico: wizPostalAgolNumeroCronologico,
        postalCodiceContratto: wizPostalCodiceContratto,
        ioServiceId: wizAppIoServiceId,
      },
    }));
  };

  const applyManualChannelConfig = (channel: ManualRow['channel']) => {
    const cfg = wizManualChannelConfigs[channel];
    if (!cfg) return;
    setWizMailConfigId(cfg.mailConfigId);
    setWizTaxonomyCode(cfg.taxonomyCode);
    setWizPhysicalCommunicationType(cfg.physicalCommunicationType);
    setWizPostalServiceType(cfg.postalServiceType);
    setWizPostalReturnReceipt(cfg.postalReturnReceipt);
    setWizPostalColorPrint(cfg.postalColorPrint);
    setWizPostalDuplex(cfg.postalDuplex);
    setWizPostalAgolTipoNotificante(cfg.postalAgolTipoNotificante);
    setWizPostalAgolSecondoTentativo(cfg.postalAgolSecondoTentativo);
    setWizPostalAgolNomeNotificante(cfg.postalAgolNomeNotificante);
    setWizPostalAgolNumeroCronologico(cfg.postalAgolNumeroCronologico);
    setWizPostalCodiceContratto(cfg.postalCodiceContratto);
    setWizAppIoServiceId(cfg.ioServiceId);
  };

  const commitCurrentManualRow = (): boolean => {
    if (isManualRowFormInvalid) return false;
    const cf = singleCf.toUpperCase();
    if (isManualCfDuplicate(cf, wizManualEditingId)) {
      notify.error(`Codice Fiscale/P.IVA ${cf} già presente nella lista.`);
      return false;
    }
    if (isFirstRowOfChannel(wizChannel)) captureManualChannelConfig(wizChannel);
    const id = wizManualEditingId ?? `row-${Date.now()}-${wizManualRows.length}`;
    const row = buildManualRowFromForm(id);
    setWizManualRows(prev => {
      const withoutEditing = prev.filter(r => r.id !== wizManualEditingId);
      return [...withoutEditing, row];
    });
    // Con più destinatari il nome automatico "Invio singolo a X" è falso
    // (bug reale: campagne a 2 destinatari chiamate "Invio singolo a …"):
    // si svuota e l'operatore lo sceglie a mano.
    if (wizManualRows.filter(r => r.id !== wizManualEditingId).length >= 1 && isAutoSingleName(wizName)) setWizName('');
    clearManualRowForm();
    return true;
  };

  const startEditManualRow = (row: ManualRow) => {
    setWizChannel(row.channel);
    setSingleCf(row.cf);
    setSingleSurname(row.surname);
    setSingleFirstName(row.firstName);
    setSingleEmail(row.email);
    setSinglePec(row.pec);
    setSingleAddress(row.address);
    setSingleMunicipality(row.municipality);
    setSingleZip(row.zip);
    setSingleProvince(row.province);
    setSingleCountry(row.country);
    setSinglePaymentIuv(row.paymentIuv);
    setSinglePaymentImporto(row.paymentImporto);
    setSinglePaymentScadenza(row.paymentScadenza);
    setSingleInadForced(row.inadForced);
    setSingleInadAddress(row.inadAddress);
    setSingleRegistroImpreseNoPec(row.registroImpreseNoPec);
    setSingleAppIoActive(row.appIoActive);
    setWizManualRows(prev => prev.filter(r => r.id !== row.id));
    setWizManualEditingId(row.id);
  };

  const removeManualRow = (id: string) => {
    setWizManualRows(prev => prev.filter(r => r.id !== id));
    if (wizManualEditingId === id) clearManualRowForm();
  };

  // Costruisce il CSV virtuale per UN bucket-canale, sincronizza la bozza
  // campagna (crea/patcha) e carica gli allegati — riusata sia dal primo
  // bucket (handleWizManualSubmit, dal form) sia dall'avanzamento al bucket
  // successivo di un gruppo multicanale (handleWizLaunch, dopo il lancio
  // riuscito del bucket precedente). `channel`/`rows`/`targetStep` sono
  // sempre parametri espliciti, mai letti da state asincrono nello stesso
  // tick — stesso principio della stale-closure fix sopra.
  const syncManualBucket = async (
    channel: ManualRow['channel'],
    rows: ManualRow[],
    targetStep: number,
    isGrouped: boolean,
    forceNewCampaign?: boolean,
    // Sempre passato esplicitamente dal chiamante (mai letto da wizGroupId
    // di stato qui dentro) — stesso principio di `channel`: subito dopo un
    // eventuale setWizGroupId() nello stesso tick, lo stato non è ancora
    // visibile in questa chiusura.
    groupId?: string,
  ): Promise<boolean> => {
    // Epoca all'inizio: se l'operatore lascia il wizard durante il
    // salvataggio, alla fine non si cambia step (l'id della bozza lo
    // registra comunque assignWizCampaignId, senza navigare).
    const epoch = navEpoch.current;
    // Generazione del wizard all'inizio: se dopo un await il wizard in memoria
    // è stato azzerato o precompilato (altro invio aperto), non si scrive più.
    const generation = wizGenerationRef.current;
    setWizChannel(channel);
    if (!isFirstRowOfChannel(channel)) applyManualChannelConfig(channel);

    const bucketRows = isGrouped ? rows.filter(r => manualRowEffectiveChannel(r) === channel) : rows;
    const bucketNeedsPhysicalAddress = channel === 'POSTAL' || channel === 'SEND';

    const cols: string[] = ['codice_fiscale', 'full_name', 'email', 'pec'];
    if (bucketNeedsPhysicalAddress) cols.push('sd_indirizzo', 'sd_comune', 'sd_cap', 'sd_provincia', 'sd_paese');
    if (wizPaymentEnabled) cols.push('sd_iuv', 'sd_importo', 'sd_scadenza');
    const defaultSlotsWithFile = wizSingleAttachmentSlots.filter(s => s.file);
    defaultSlotsWithFile.forEach((_s, i) => cols.push(`sd_allegato_${i + 1}`));

    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [cols.join(',')];
    const filesToUpload = new Map<string, File>();
    defaultSlotsWithFile.forEach(s => filesToUpload.set(s.file!.name, s.file!));

    bucketRows.forEach(row => {
      const fullName = [row.surname, row.firstName].filter(Boolean).join(' ');
      const vals: string[] = [row.cf, fullName, row.email, row.pec];
      if (bucketNeedsPhysicalAddress) vals.push(row.address, row.municipality, row.zip, row.province, row.country);
      if (wizPaymentEnabled) vals.push(row.paymentIuv, row.paymentImporto, row.paymentScadenza);
      defaultSlotsWithFile.forEach((s) => {
        const override = row.attachmentOverrides[s.id];
        const file = override || s.file!;
        if (override) filesToUpload.set(override.name, override);
        vals.push(file.name);
      });
      lines.push(vals.map(esc).join(','));
    });

    const csvContent = lines.join('\n');
    const file = new File([csvContent], 'destinatari.csv', { type: 'text/csv' });
    setWizCsvFile(file);
    await parseCsvFile(file, true);
    if (wizGenerationRef.current !== generation) return false;

    if (bucketNeedsPhysicalAddress) {
      setWizPostalAddressColumn('sd_indirizzo');
      setWizPostalMunicipalityColumn('sd_comune');
      setWizPostalZipColumn('sd_cap');
      setWizPostalProvinceColumn('sd_provincia');
      setWizPostalCountryColumn('sd_paese');
    }
    if (wizPaymentEnabled) {
      setWizPaymentNoticeCol('sd_iuv');
      setWizPaymentAmountCol('sd_importo');
      setWizPaymentAmountType('euro');
      setWizPaymentDueDateCol('sd_scadenza');
    }
    const newWizAttachments = defaultSlotsWithFile.map((s, i) => ({ key: `sd_allegato_${i + 1}`, label: s.label || `Allegato ${i + 1}` }));
    setWizAttachments(newWizAttachments);
    const uploadFiles = Array.from(filesToUpload.values());
    setWizPdfFiles(uploadFiles);

    const recipientsCsvBlobOverride = new Blob([csvContent], { type: 'text/csv' });
    const campaignId = await syncWizDraftAndRecipients(targetStep, newWizAttachments, recipientsCsvBlobOverride, forceNewCampaign, groupId, channel);
    if (!campaignId || wizGenerationRef.current !== generation) return false;

    try {
      if (!(await ensureWizSingleAttachmentsUploaded(campaignId, uploadFiles))) return false;
    } catch (err) {
      notify.error(errorMessage(err, 'Errore durante il caricamento degli allegati.'));
      return false;
    }

    if (navEpoch.current !== epoch || wizGenerationRef.current !== generation) return false;
    setWizStep(targetStep);
    return true;
  };

  const handleWizManualSubmit = async (explicitTargetStep?: number) => {
    // Se il form corrente ha dati validi, committalo come ultima riga —
    // preserva l'esperienza "riempi una volta, clicca un bottone" per il
    // caso a 1 destinatario (nessun bisogno di premere "Aggiungi" a parte).
    // `rows` va costruito localmente (mai da wizManualRows subito dopo
    // commitCurrentManualRow): setWizManualRows è asincrono, la closure di
    // questa funzione vedrebbe ancora l'array PRIMA del commit nello stesso
    // tick — stesso bug di stale closure già noto altrove in questo file
    // (vedi commento gemello su wizValidRows/handleWizSingleSubmit).
    let rows = wizManualRows;
    if (singleCf.trim() && !isManualRowFormInvalid) {
      if (isFirstRowOfChannel(wizChannel)) captureManualChannelConfig(wizChannel);
      const cf = singleCf.toUpperCase();
      if (isManualCfDuplicate(cf, wizManualEditingId)) {
        notify.error(`Codice Fiscale/P.IVA ${cf} già presente nella lista.`);
        return;
      }
      // eslint-disable-next-line react-hooks/purity -- gestore di clic, non render: id della riga nuova
      const id = wizManualEditingId ?? `row-${Date.now()}-${wizManualRows.length}`;
      const newRow = buildManualRowFromForm(id);
      rows = [...wizManualRows.filter(r => r.id !== wizManualEditingId), newRow];
      setWizManualRows(rows);
      clearManualRowForm();
    } else if (singleCf.trim() && isManualRowFormInvalid) {
      notify.error('Completa correttamente i dati del destinatario corrente prima di procedere, oppure svuota il Codice Fiscale se vuoi inviare solo le righe già aggiunte.');
      return;
    }

    if (rows.length === 0) {
      notify.error('Aggiungi almeno un destinatario prima di procedere.');
      return;
    }
    if (rows.length >= 2 && (!wizName.trim() || isAutoSingleName(wizName))) {
      notify.error(isAutoSingleName(wizName) ? 'Con più destinatari la campagna non è un invio singolo: scegli un nome per la campagna.' : 'Inserisci il nome della campagna prima di procedere.');
      return;
    }

    const distinctChannels = Array.from(new Set(rows.map(manualRowEffectiveChannel)));

    // groupId calcolato localmente (mai da wizGroupId di stato subito dopo
    // averlo appena impostato — stessa stale closure di `rows` sopra):
    // un setWizGroupId() qui non sarebbe ancora leggibile da questa stessa
    // chiusura sincrona.
    const effectiveGroupId = distinctChannels.length > 1 ? (wizGroupId ?? crypto.randomUUID()) : wizGroupId ?? undefined;
    if (distinctChannels.length > 1 && !wizGroupId) {
      setWizGroupChannels(distinctChannels);
      setWizGroupIndex(0);
      setWizGroupId(effectiveGroupId!);
    }
    const activeGroupChannels = distinctChannels.length > 1 ? distinctChannels : [];
    const currentBucketChannel = activeGroupChannels.length > 0 ? activeGroupChannels[0] : wizChannel;
    // explicitTargetStep arriva SOLO dal click su una tab della step-bar
    // (navigazione esplicita dell'operatore verso uno step preciso) — va
    // sempre onorato. Omesso (bottoni "Aggiungi"/"Conferma e Invia"), si
    // ricalcola sul canale reale di QUESTO bucket: il valore che il
    // chiamante avrebbe calcolato da wizChannel al momento del click può
    // non coincidere col bucket effettivamente in lavorazione qui (ordine
    // bucket ≠ canale del form al click).
    const bucketNeedsTemplateStep = currentBucketChannel === 'EMAIL' || currentBucketChannel === 'PEC' || currentBucketChannel === 'APP_IO';
    const resolvedTargetStep = explicitTargetStep ?? (bucketNeedsTemplateStep ? 4 : 6);

    await syncManualBucket(currentBucketChannel, rows, resolvedTargetStep, activeGroupChannels.length > 0, undefined, effectiveGroupId);
  };

  const isManualRowFormInvalid =
    !singleCf.trim() ||
    !singleSurname.trim() ||
    (wizChannel === 'EMAIL' && (!singleEmail.trim() || !isValidEmailFormat(singleEmail))) ||
    (wizChannel === 'PEC' && (!singlePec.trim() || !isValidEmailFormat(singlePec))) ||
    (needsWizSinglePhysicalAddress && (
      !singleAddress.trim() || !singleMunicipality.trim() || abbreviateLongMunicipality(singleMunicipality.trim()).length > 30
      || ((!singleCountry || matchCountry(singleCountry) === 'Italia') && (!singleZip.trim() || !isValidCap(singleZip) || !singleProvince.trim()))
    )) ||
    ((wizChannel === 'SEND' || wizChannel === 'POSTAL') && wizSingleAttachmentSlots.filter(s => s.file).length === 0) ||
    ((wizChannel === 'EMAIL' || wizChannel === 'PEC') && !wizMailConfigId) ||
    ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && !wizAppIoServiceId) ||
    (wizChannel === 'APP_IO' && !wizAppIoServiceId) ||
    (wizChannel === 'POSTAL' && !wizPostalServiceType) ||
    (wizChannel === 'SEND' && !wizTaxonomyCode) ||
    (wizPaymentEnabled && (!singlePaymentIuv.trim() || !singlePaymentImporto.trim()));

  useEffect(() => {
    if (wizCsvRows.length === 0) {
      setWizValidationErrors([]);
      setWizValidationWarnings([]);
      setWizValidRows([]);
      return;
    }

    const cfRegex = /^[A-Z0-9]{16}$/i;
    const pivaRegex = /^\d{11}$/;
    const cfAppIoRegex = /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/i;

    const cfField = wizMapping.codice_fiscale;
    const emailField = wizMapping.email;
    const pecField = wizMapping.pec;

    const isEmailMandatory = wizChannel === 'EMAIL';
    const isPecMandatory = wizChannel === 'PEC';
    const isCfMandatory = wizChannel === 'APP_IO' || wizChannel === 'SEND' || wizAppIoInvolved;

    const errors: Array<{ row: number; field: string; val: string; err: string }> = [];
    const warnings: Array<{ row: number; field: string; val: string; warn: string }> = [];
    const valid: Record<string, string>[] = [];

    wizCsvRows.forEach((row, idx) => {
      let isRowValid = true;
      const rowNum = idx + 1;

      if (row.__colMismatch) {
        errors.push({ row: rowNum, field: 'Struttura riga', val: '', err: row.__colMismatch });
        isRowValid = false;
      }

      if (isEmailMandatory && !emailField) {
        errors.push({ row: rowNum, field: 'Mappatura', val: '', err: 'La colonna Email deve essere mappata per il canale EMAIL' });
        isRowValid = false;
      } else if (emailField && row[emailField]) {
        const valClean = row[emailField].trim();
        if (valClean && !isValidEmailFormat(valClean)) {
          errors.push({ row: rowNum, field: 'Email', val: row[emailField], err: 'Formato e-mail non valido' });
          isRowValid = false;
        }
      } else if (isEmailMandatory && !row[emailField]) {
        errors.push({ row: rowNum, field: 'Email', val: '', err: 'Indirizzo e-mail mancante' });
        isRowValid = false;
      }

      if (isPecMandatory && !pecField) {
        errors.push({ row: rowNum, field: 'Mappatura', val: '', err: 'La colonna PEC deve essere mappata per il canale PEC' });
        isRowValid = false;
      } else if (pecField && row[pecField]) {
        const valClean = row[pecField].trim();
        if (valClean && !isValidEmailFormat(valClean)) {
          errors.push({ row: rowNum, field: 'PEC', val: row[pecField], err: 'Formato PEC non valido' });
          isRowValid = false;
        }
      } else if (isPecMandatory && !row[pecField]) {
        errors.push({ row: rowNum, field: 'PEC', val: '', err: 'Indirizzo PEC mancante' });
        isRowValid = false;
      }

      if (isCfMandatory && !cfField) {
        errors.push({ row: rowNum, field: 'Mappatura', val: '', err: 'La colonna Codice Fiscale / P.IVA deve essere mappata' });
        isRowValid = false;
      } else if (cfField && row[cfField]) {
        const valClean = row[cfField].trim().replace(/\s/g, '');
        const isCf = cfRegex.test(valClean);
        const isPiva = pivaRegex.test(valClean);
        const isAppIoCompatible = cfAppIoRegex.test(valClean);
        if (wizAppIoInvolved && !isAppIoCompatible) {
          if (wizChannel === 'APP_IO') {
            errors.push({ row: rowNum, field: 'Codice Fiscale (App IO)', val: row[cfField], err: 'Codice Fiscale non valido per App IO: richiesto un CF di persona fisica, non una Partita IVA o un valore fuori formato' });
            isRowValid = false;
          } else {
            if (isCf || isPiva) {
              warnings.push({ row: rowNum, field: 'Codice Fiscale (App IO)', val: row[cfField], warn: 'Codice Fiscale non idoneo per App IO: richiesto un CF di persona fisica. La notifica App IO verrà saltata, ma il record sarà inviato tramite il canale primario.' });
            } else {
              if (isCfMandatory) {
                errors.push({ row: rowNum, field: 'Codice Fiscale / P.IVA', val: row[cfField], err: 'Codice Fiscale (16 caratteri) o P.IVA (11 cifre) non valida' });
                isRowValid = false;
              } else {
                warnings.push({ row: rowNum, field: 'Codice Fiscale / P.IVA', val: row[cfField], warn: 'Formato non standard (atteso CF a 16 caratteri o P.IVA a 11 cifre) — il record verrà incluso' });
              }
            }
          }
        } else if (!isCf && !isPiva) {
          if (isCfMandatory) {
            errors.push({ row: rowNum, field: 'Codice Fiscale / P.IVA', val: row[cfField], err: 'Codice Fiscale (16 caratteri) o P.IVA (11 cifre) non valida' });
            isRowValid = false;
          } else {
            warnings.push({ row: rowNum, field: 'Codice Fiscale / P.IVA', val: row[cfField], warn: 'Formato non standard (atteso CF a 16 caratteri o P.IVA a 11 cifre) — il record verrà incluso' });
          }
        }
      } else if (isCfMandatory && !row[cfField]) {
        errors.push({ row: rowNum, field: 'Codice Fiscale', val: '', err: 'Codice Fiscale o P.IVA mancante' });
        isRowValid = false;
      }

      if (wizChannel === 'POSTAL' || wizChannel === 'SEND') {
        const rawCountryVal = wizPostalCountryColumn ? (row[wizPostalCountryColumn]?.trim() || '') : '';
        const matchedCountry = rawCountryVal ? matchCountry(rawCountryVal) : null;
        const isForeignRow = !!matchedCountry && matchedCountry !== 'Italia';

        if (rawCountryVal && !matchedCountry) {
          errors.push({ row: rowNum, field: 'Paese', val: rawCountryVal, err: `Paese "${rawCountryVal}" non riconosciuto: record escluso dall'invio.` });
          isRowValid = false;
        }

        // Indirizzo fisico obbligatorio anche per SEND: PN spedisce la
        // raccomandata quando il destinatario non ha un domicilio digitale,
        // e il lancio blocca la campagna se manca (bug reale: il controllo
        // formale lo ignorava, l'errore usciva solo all'avvio).
        const addressChannelLabel = wizChannel === 'POSTAL' ? 'Postalizzazione' : 'SEND';
        if (wizPostalAddressColumn && !row[wizPostalAddressColumn]?.trim()) {
          errors.push({ row: rowNum, field: 'Indirizzo', val: '', err: `Indirizzo mancante (obbligatorio per ${addressChannelLabel})` });
          isRowValid = false;
        }
        if (wizPostalMunicipalityColumn && !row[wizPostalMunicipalityColumn]?.trim()) {
          errors.push({ row: rowNum, field: 'Città', val: '', err: `Città mancante (obbligatoria per ${addressChannelLabel})` });
          isRowValid = false;
        }
        if (!isForeignRow && (!wizPostalProvinceColumn || !row[wizPostalProvinceColumn]?.trim())) {
          errors.push({ row: rowNum, field: 'Provincia', val: wizPostalProvinceColumn ? (row[wizPostalProvinceColumn] || '') : '', err: `Provincia mancante (obbligatoria per indirizzi italiani in ${addressChannelLabel})` });
          isRowValid = false;
        }
        if (
          !isForeignRow &&
          wizPostalZipColumn && row[wizPostalZipColumn]?.trim() && !isValidCap(row[wizPostalZipColumn])
        ) {
          errors.push({ row: rowNum, field: 'CAP', val: row[wizPostalZipColumn], err: 'CAP non valido (richieste 5 cifre)' });
          isRowValid = false;
        }

        if (wizChannel === 'POSTAL') {
          if (wizPostalMunicipalityColumn && row[wizPostalMunicipalityColumn]?.trim().length > 30) {
            // Uno dei 5 comuni italiani noti oltre 30 caratteri (vedi
            // abbreviateLongMunicipality, @comunicapa/shared-types) →
            // sovrascrive la riga con la forma abbreviata, nessun errore.
            const abbreviated = abbreviateLongMunicipality(row[wizPostalMunicipalityColumn].trim());
            if (abbreviated.length <= 30) {
              row[wizPostalMunicipalityColumn] = abbreviated;
            } else {
              errors.push({ row: rowNum, field: 'Città', val: row[wizPostalMunicipalityColumn], err: 'Città troppo lunga (massimo 30 caratteri per Postalizzazione)' });
              isRowValid = false;
            }
          }
          if (isForeignRow) {
            const activeProvider = postalProviders.find(p => p.active);
            const contrattiPerTipoRow = activeProvider?.contratti.filter(c => wizPostalServiceType.startsWith(c.tipologia)) ?? [];
            const contrattoAttivo = resolvePostalContract(contrattiPerTipoRow, wizPostalCodiceContratto);
            if (contrattoAttivo === 'none') {
              errors.push({ row: rowNum, field: 'Paese', val: matchedCountry || rawCountryVal, err: 'Indirizzo estero ma nessun contratto è configurato per questo Servizio: impossibile verificare il supporto estero, il destinatario verrà escluso dall\'invio.' });
              isRowValid = false;
            } else if (!contrattoAttivo.estero) {
              errors.push({ row: rowNum, field: 'Paese', val: matchedCountry || rawCountryVal, err: 'Indirizzo estero ma il contratto POSTAL configurato non supporta spedizioni estero: record escluso dall\'invio.' });
              isRowValid = false;
            }
          }
        }
      }

      if (isRowValid) {
        valid.push(row);
      }
    });

    setWizValidationErrors(errors);
    setWizValidationWarnings(warnings);
    setWizValidRows(valid);
  }, [wizCsvRows, wizMapping, wizChannel, wizAppIoInvolved, wizPostalAddressColumn, wizPostalMunicipalityColumn, wizPostalZipColumn, wizPostalProvinceColumn, wizPostalCountryColumn, postalProviders, wizPostalServiceType, wizPostalCodiceContratto, setWizValidRows, setWizValidationErrors, setWizValidationWarnings]);

  useEffect(() => {
    if (wizStep === 5 && wizCampaignId) {
      apiFetch(`/campaigns/${wizCampaignId}/attachments/progress`)
        .then(res => {
          if (res.ok) return res.json();
          throw new Error();
        })
        .then(data => {
          setWizAttachmentProgress({
            expected: data.attachmentsExpected,
            present: data.attachmentsPresent
          });
          if (data.filenames) {
            setWizUploadedAttachmentFiles(data.filenames);
          }
        })
        .catch(() => {
          setWizAttachmentProgress(null);
        });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- apiFetch non memoizzata: il trigger è token
  }, [wizStep, wizCampaignId, token]);

  useEffect(() => {
    if (!(wizChannel === 'SEND' && !wizSingleMode && wizCampaignId && wizStep === 6)) return;
    let cancelled = false;
    apiFetch(`/campaigns/${wizCampaignId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setWizCampaignAccess({
          campaignId: wizCampaignId,
          createdBy: data.createdBy,
          canReadAttachments: data.canReadAttachments !== false,
          signerUsername: data.signerUsername ?? null,
          signerDisplayName: data.signerDisplayName ?? null,
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wizChannel, wizSingleMode, wizCampaignId, wizStep, wizCampaignAccessReload]);
  const wizAccess = wizCampaignAccess && wizCampaignAccess.campaignId === wizCampaignId ? wizCampaignAccess : null;

  useEffect(() => {
    // Da sloggati niente polling: un 401 tardivo chiuderebbe la sessione aperta subito dopo.
    if (!token || !(wizChannel === 'SEND' && !wizSingleMode && wizCampaignId && wizStep === 6)) return;
    let cancelled = false;
    // Il job parte di norma all'upload allegati dello step 5, ma una bozza
    // con allegati già sul server senza upload dal wizard (campagna da
    // Arricchimento Tracciati, canale cambiato in SEND dopo l'upload) non ne
    // ha nessuno: GET → 404 e il banner resterebbe "in corso" per sempre col
    // lancio bloccato. Su 404 lo si avvia qui, una sola volta per montaggio.
    let started = false;
    const poll = async () => {
      try {
        const res = await apiFetch(`/campaigns/${wizCampaignId}/signature-verification`);
        if (cancelled) return;
        if (res.ok) {
          setWizSignatureJobStatus(await res.json());
        } else if (res.status === 404 && !started) {
          started = true;
          await apiFetch(`/campaigns/${wizCampaignId}/signature-verification`, { method: 'POST' });
        }
      } catch {
        // silenzioso: stesso principio del polling stato campagna esistente
      }
    };
    poll();
    const interval = setInterval(poll, 3000);
    return () => { cancelled = true; clearInterval(interval); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [token, wizChannel, wizSingleMode, wizCampaignId, wizStep]);

  const handleWizValidation = async () => {
    setWizPreviewIndex(0);
    if (wizValidationErrors.length === 0) {
      await syncAndGoToStep(4);
    }
  };

  const downloadErrorsCsv = () => {
    if (wizValidationErrors.length === 0) return;
    const errorRows = wizCsvRows.filter((_, idx) => {
      return wizValidationErrors.some(err => err.row === idx + 1);
    });
    const headers = [...wizCsvHeaders, 'Motivo Errore'];
    const lines = [headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(',')];
    errorRows.forEach((row) => {
      const realIndex = wizCsvRows.indexOf(row);
      const rowNum = realIndex + 1;
      const rowErrors = wizValidationErrors
        .filter(err => err.row === rowNum)
        .map(err => `${err.field}: ${err.err}`)
        .join('; ');
      const lineValues = wizCsvHeaders.map(h => row[h] || '');
      lineValues.push(rowErrors);
      const line = lineValues.map(val => `"${String(val).replace(/"/g, '""')}"`).join(',');
      lines.push(line);
    });
    const csvContent = lines.join('\n');
    const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const baseName = (wizCsvFile?.name || 'campagna').replace(/\.csv$/i, '');
    link.setAttribute('download', `errori_validazione_${baseName}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Ingresso su /campagne/:id/bozza (Riprendi, Indietro/Avanti, refresh, link
  // diretto dopo il login): se il wizard in memoria è già quella bozza nessun
  // ricaricamento. Guardia idempotente (StrictMode) azzerata uscendo.
  // Layout effect: loadDraft accende il segnaposto prima del paint, così il
  // wizard vecchio non compare nemmeno per un frame (solo setState + fetch).
  const draftLoadedFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!draftRouteId || !token) { draftLoadedFor.current = null; return; }
    const key = `${draftRouteId}|${token}`;
    if (draftLoadedFor.current === key) return;
    draftLoadedFor.current = key;
    // Bozza riaperta dal suo indirizzo (Riprendi, resume): le vecchie voci
    // /campagne/nuova non devono più riportare qui.
    if (wizSavedAfterLeavingRef.current === draftRouteId) wizSavedAfterLeavingRef.current = null;
    if (wizCampaignId === draftRouteId) return;
    void loadDraft(draftRouteId, navEpoch.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trigger: route + token; wizCampaignId letto al momento dell'ingresso
  }, [draftRouteId, token]);

  // Ingresso su /campagne/nuova[/singolo] con Indietro/Avanti o refresh: il
  // wizard resta com'è solo se in memoria c'è un wizard mai salvato della
  // stessa modalità (stessa regola di resolveNavigation per 'pop'); se il
  // primo salvataggio è finito dopo l'uscita da qui, la voce diventa la bozza
  // (newWizardEntry 'resume', replace). I clic
  // del menu azzerano già in navigate (intent new-wizard), Duplica precompila
  // nello stesso tick: in entrambi i casi qui non scatta nulla.
  const newWizardEnteredFor = useRef<string | null>(null);
  useEffect(() => {
    if (!newWizardRouteMode || !token) { newWizardEnteredFor.current = null; return; }
    const key = `${newWizardRouteMode}|${token}`;
    if (newWizardEnteredFor.current === key) return;
    newWizardEnteredFor.current = key;
    const entry = newWizardEntry(newWizardRouteMode, { mode: wizSingleMode ? 'singolo' : 'massivo', campaignId: wizCampaignId }, wizSavedAfterLeavingRef.current);
    if (entry === 'keep') return;
    if (entry === 'resume' && wizCampaignId) {
      // Primo salvataggio concluso dopo l'uscita da qui: questa voce è ormai
      // la bozza (replace, il wizard in memoria resta).
      wizSavedAfterLeavingRef.current = null;
      navigate({ view: 'invio-massivo-wizard', draftId: wizCampaignId }, { origin: 'auto', intent: 'redirect' });
      return;
    }
    resetWizard();
    if (newWizardRouteMode === 'singolo') setWizSingleMode(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trigger: route + token; stato del wizard letto al momento dell'ingresso
  }, [newWizardRouteMode, token]);

  const buildWizChannelConfigDraft = (
    targetStep?: number,
    // wizAttachments può non essere ancora aggiornato: setWizAttachments()
    // chiamato subito prima di questa funzione nello stesso tick (es.
    // handleWizSingleSubmit) non si riflette nella closure corrente — React
    // applica lo state update solo al render successivo. Passare il valore
    // appena calcolato qui evita di persistere channelConfig.attachments
    // stantio (bug reale: wizard singolo, allegato configurato ma mai scritto
    // in channelConfig al primo "Avanti").
    attachmentsOverride?: Array<{ key: string; label: string }>,
    // channelOverride: canale REALE da usare per decidere quali campi
    // includere in channelConfig — mai wizChannel da solo. setWizChannel()
    // è asincrono: un chiamante che l'ha appena invocato nello stesso tick
    // (syncManualBucket, avanzamento bucket gruppo multicanale) leggerebbe
    // qui ancora il canale del bucket PRECEDENTE (stessa classe di bug
    // stale-closure già nota altrove in questo file — verificato dal vivo:
    // senza questo parametro, il channelType salvato in DB per un lancio
    // di gruppo risultava quello del bucket precedente, non quello reale).
    channelOverride?: 'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL',
  ): Record<string, unknown> => {
    const effectiveWizChannel = channelOverride ?? wizChannel;
    const cfg: Record<string, unknown> = {
      subject: wizSubject,
      body: wizBody,
      mailConfigId: wizMailConfigId,
      protocolla: wizProtocolla || groupForcesProtocol(),
      wizStep: targetStep !== undefined ? targetStep : wizStep,
      wizRowCount: wizValidRows.length,
      wizSingleMode,
    };
    if (wizCsvFile) {
      cfg.wizCsvFilename = wizCsvFile.name;
      cfg.wizCsvHasHeaders = wizCsvHasHeaders;
    }
    if (effectiveWizChannel === 'SEND') {
      cfg.taxonomyCode = wizTaxonomyCode;
      cfg.physicalCommunicationType = wizPhysicalCommunicationType;
      // Obbligatorio per SEND (raccomandata quando PN non trova un domicilio
      // digitale; il lancio blocca senza): scritto sia in modalità singola
      // che massiva (bug: prima le campagne SEND massive non avevano MAI
      // physicalAddressConfig, indipendentemente dalla mappatura).
      if (wizPostalAddressColumn) {
        cfg.physicalAddressConfig = {
          enabled: true,
          addressColumn: wizPostalAddressColumn,
          municipalityColumn: wizPostalMunicipalityColumn,
          zipColumn: wizPostalZipColumn,
          provinceColumn: wizPostalProvinceColumn,
          countryColumn: wizPostalCountryColumn,
        };
      }
    }
    if (effectiveWizChannel === 'POSTAL') {
      cfg.postalServiceType = wizPostalServiceType;
      cfg.postalReturnReceipt = wizPostalReturnReceipt;
      cfg.postalColorPrint = wizPostalColorPrint;
      cfg.postalDuplex = wizPostalDuplex;
      if (wizPostalServiceType.startsWith('Agol')) {
        cfg.postalAgolTipoNotificante = wizPostalAgolTipoNotificante;
        cfg.postalAgolSecondoTentativo = wizPostalAgolSecondoTentativo;
        cfg.postalAgolNomeNotificante = wizPostalAgolNomeNotificante;
        cfg.postalAgolNumeroCronologico = wizPostalAgolNumeroCronologico;
        if (wizPostalIdCoverPage) cfg.postalIdCoverPage = wizPostalIdCoverPage;
      }
      if (wizPostalCodiceContratto) {
        cfg.postalCodiceContratto = wizPostalCodiceContratto;
      }
      cfg.physicalAddressConfig = {
        enabled: true,
        addressColumn: wizPostalAddressColumn,
        municipalityColumn: wizPostalMunicipalityColumn,
        zipColumn: wizPostalZipColumn,
        provinceColumn: wizPostalProvinceColumn,
        countryColumn: wizPostalCountryColumn,
      };
      if (wizPostalUserDataColumn) {
        cfg.userDataColumn = wizPostalUserDataColumn;
      }
    }
    const effectiveAttachmentsForConfig = persistedAttachments(attachmentsOverride !== undefined ? attachmentsOverride : wizAttachments);
    if (effectiveAttachmentsForConfig.length > 0) cfg.attachments = effectiveAttachmentsForConfig;
    if (wizMapping.codice_fiscale) cfg.csvMapping = wizMapping;
    if (effectiveWizChannel === 'APP_IO') {
      cfg.ioServiceId = wizAppIoServiceId;
    }
    if (wizAppIoMode !== 'none' && wizAppIoServiceId) {
      cfg.secondaryChannels = [{
        channel: 'APP_IO',
        mode: wizAppIoMode,
        ioServiceId: wizAppIoServiceId,
        ...(wizAppIoDifferentiate ? { subjectOverride: wizAppIoSubjectOverride, bodyOverride: wizAppIoBodyOverride } : {}),
      }];
    }
    if (wizPecReserveMailConfigId) cfg.pecReserveMailConfigId = wizPecReserveMailConfigId;

    if (wizPaymentEnabled) {
      cfg.paymentConfig = {
        enabled: true,
        amountColumn: wizPaymentAmountCol,
        amountType: wizPaymentAmountType,
        noticeNumberColumn: wizPaymentNoticeCol,
        dueDateColumn: wizPaymentDueDateCol || null,
        payeeFiscalCodeType: wizPaymentPayeeType,
        payeeFiscalCodeStatic: wizPaymentPayeeType === 'static' ? wizPaymentPayeeStatic : null,
        payeeFiscalCodeColumn: wizPaymentPayeeType === 'column' ? wizPaymentPayeeCol : null,
      };
    }
    return cfg;
  };

  const buildNormalizedRecipientsCsvBlob = (): Blob => {
    const extraHeaders = wizCsvHeaders.filter(h => 
      h !== wizMapping.codice_fiscale && 
      h !== wizMapping.full_name && 
      h !== wizMapping.full_name_2 && 
      h !== wizMapping.email && 
      h !== wizMapping.pec
    );

    const headerLine = ['codice_fiscale', 'full_name', 'email', 'pec', ...extraHeaders].join(',');
    const rowLines = wizValidRows.map(row => {
      const cf = row[wizMapping.codice_fiscale] || '';
      
      const fn1 = row[wizMapping.full_name] || '';
      const fn2 = wizMapping.full_name_2 ? (row[wizMapping.full_name_2] || '') : '';
      const fn = [fn1, fn2].filter(Boolean).join(' ');

      const email = row[wizMapping.email] || '';
      // wizMapping.pec può essere valorizzato dall'euristica automatica anche
      // per canali diversi da PEC (nessun selettore mostrato per confermarlo/
      // correggerlo in quel caso, vedi CLAUDE.md) — scrivere comunque quel
      // valore su recipient.pec per un canale non-PEC ha già causato dati
      // fuorvianti in UI su campagne EMAIL. Ignorarlo se il canale non è PEC.
      const pec = wizChannel === 'PEC' ? (row[wizMapping.pec] || '') : '';
      const extra = extraHeaders.map(h => row[h] || '');
      return [cf, fn, email, pec, ...extra].map(val => `"${String(val).replace(/"/g, '""')}"`).join(',');
    });

    const csvContent = [headerLine, ...rowLines].join('\n');
    return new Blob([csvContent], { type: 'text/csv' });
  };

  // Rifiuta col motivo (bottone "Salva bozza": scossa + avviso). I passaggi di step
  // usano syncWizDraftAndRecipients, che mostra l'avviso e restituisce null.
  const syncWizDraftAndRecipientsOrThrow = async (
    targetStep: number,
    attachmentsOverride?: Array<{ key: string; label: string }>,
    // wizValidRows è popolato da un useEffect separato che reagisce a
    // wizCsvRows — se questa funzione viene chiamata subito dopo
    // parseCsvFile() nello stesso tick sincrono (handleWizSingleSubmit),
    // wizValidRows è ancora quello di PRIMA (vuoto al primo invio): il gate
    // sotto (wizValidRows.length > 0) salta la creazione del recipient, e
    // l'allegato caricato subito dopo viene scartato da finalizeAttachments
    // perché nessun recipient lo referenzia ancora. Bug reale: "Allegato non
    // trovato" al primo giro di wizard singolo, anche senza mai tornare
    // indietro. Passare qui il blob CSV già pronto bypassa la dipendenza da
    // wizValidRows per questa chiamata.
    recipientsCsvBlobOverride?: Blob,
    // true SOLO quando il chiamante sa di dover creare una campagna
    // NUOVA anche se wizCampaignId in stato riflette ancora quella del
    // bucket precedente (avanzamento gruppo multicanale, handleWizLaunch
    // → syncManualBucket): un setWizCampaignId(null) appena chiamato non è
    // ancora visibile in questa stessa chiusura sincrona (nessun nuovo
    // render tra la chiamata e l'await successivo) — stesso principio di
    // stale closure già noto altrove in questo file.
    forceNewCampaign?: boolean,
    // Stesso principio di forceNewCampaign/channelOverride sopra: wizGroupId
    // appena impostato con setWizGroupId() nello stesso tick (prima riga di
    // un gruppo multicanale, handleWizManualSubmit) non è ancora leggibile
    // dalla chiusura di questa funzione — va passato esplicitamente.
    groupIdOverride?: string,
    channelOverride?: 'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL',
  ): Promise<string | null> => {
    if (!wizName) {
      throw new ActionError(DRAFT_NAME_REQUIRED);
    }
    const epoch = navEpoch.current;
    setWizDraftSaving(true);
    const effectiveWizChannel = channelOverride ?? wizChannel;
    const effectiveGroupId = groupIdOverride ?? wizGroupId;
    const startingCampaignId = forceNewCampaign ? null : wizCampaignId;
    let activeCampaignId = startingCampaignId;
    try {
      const channelConfig = buildWizChannelConfigDraft(targetStep, attachmentsOverride, channelOverride);
      if (!startingCampaignId) {
        const res = await apiFetch('/campaigns', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: wizName,
            description: wizDesc,
            channelType: effectiveWizChannel,
            channelConfig,
            isLegalValue: isChannelAlwaysLegalValue(effectiveWizChannel, wizPostalServiceType) || wizIsLegalValue || groupForcesLegalValue(),
            groupId: effectiveGroupId ?? undefined,
          }),
        });
        if (!res.ok) throw new Error('Errore durante il salvataggio della bozza');
        const created = await res.json();
        activeCampaignId = created.id;
        assignWizCampaignId(created.id, epoch);
      } else {
        const res = await apiFetch(`/campaigns/${startingCampaignId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: wizName,
            description: wizDesc,
            channelConfig,
            isLegalValue: isChannelAlwaysLegalValue(effectiveWizChannel, wizPostalServiceType) || wizIsLegalValue || groupForcesLegalValue(),
          }),
        });
        if (!res.ok) throw new Error('Errore durante il salvataggio della bozza');
      }

      const alreadySynced =
        wizCsvFileSyncedRef.current?.campaignId === activeCampaignId &&
        wizCsvFileSyncedRef.current?.file === wizCsvFile;
      if (wizCsvFile && !alreadySynced) {
        // A chunk: in un'unica richiesta un CSV di migliaia di righe supera
        // il limite di body del proxy di produzione.
        setWizUploadProgress({ label: 'Salvataggio file CSV', loaded: 0, total: wizCsvFile.size });
        await uploadDraftCsv(
          ADMIN_API_BASE,
          token!,
          activeCampaignId!,
          wizCsvFile,
          wizCsvFile.name,
          (loaded) => setWizUploadProgress(p => (p ? { ...p, loaded } : p)),
        );
        setWizUploadProgress(null);
        wizCsvFileSyncedRef.current = { campaignId: activeCampaignId!, file: wizCsvFile };
      }

      if (recipientsCsvBlobOverride || (wizValidRows.length > 0 && wizMapping.codice_fiscale)) {
        const currentFingerprint = recipientsCsvBlobOverride
          ? null
          : JSON.stringify({
              headers: wizCsvHeaders,
              mapping: wizMapping,
              rowCount: wizValidRows.length,
            });
        if (recipientsCsvBlobOverride || currentFingerprint !== wizRecipientsSyncFingerprint) {
          const blob = recipientsCsvBlobOverride || buildNormalizedRecipientsCsvBlob();
          setWizUploadProgress({ label: 'Caricamento destinatari', loaded: 0, total: blob.size });
          const uploadData = await uploadFileInChunks(
            `${ADMIN_API_BASE}/campaigns/${activeCampaignId}/recipients/upload`,
            token!,
            blob,
            'normalized_recipients.csv',
            (loaded) => setWizUploadProgress(p => (p ? { ...p, loaded } : p)),
            () => setWizUploadProgress({ label: 'Elaborazione destinatari in corso', loaded: blob.size, total: blob.size }),
          );
          setWizUploadProgress(null);
          if (uploadData?.blocked) {
            throw new Error(uploadData.message || 'Errore durante il caricamento dei destinatari.');
          }
          setWizRecipientsSyncFingerprint(currentFingerprint);
        }
      }

      if (targetStep === 4) {
        setWizLastSyncedHeaders([...wizCsvHeaders]);
        setWizLastSyncedMapping({ ...wizMapping });
      }

      setWizMaxReachedStep(m => Math.max(m, targetStep));
      fetchCampaigns();
      if (!channelOverride) rememberWizardChoices();
      return activeCampaignId ?? null;
    } catch (err) {
      if (err instanceof ApiAuthError) throw err;
      throw new ActionError(errorMessage(err));
    } finally {
      setWizDraftSaving(false);
      setWizUploadProgress(null);
    }
  };

  const syncWizDraftAndRecipients = async (
    ...args: Parameters<typeof syncWizDraftAndRecipientsOrThrow>
  ): Promise<string | null> => {
    try {
      return await syncWizDraftAndRecipientsOrThrow(...args);
    } catch (err) {
      if (!(err instanceof ApiAuthError)) notify.error(errorMessage(err));
      return null;
    }
  };

  // Bottone "Salva bozza": esito positivo = spunta, errore = scossa + avviso.
  const handleSaveWizardDraft = async (): Promise<string | null> => syncWizDraftAndRecipientsOrThrow(wizStep);

  // Salva la bozza alla transizione step4->step5 (non dentro handleWizUploadAttachments):
  // il lavoro fatto attraverso lo step 4 (Template & Anteprima) non deve rischiare di
  // andare perso se l'operatore abbandona il wizard fermo sullo step 5 prima di aver
  // mai cliccato "Carica allegati e continua". Avanza solo se il salvataggio riesce
  // (stesso pattern di handleWizUploadAttachments: handleSaveWizardDraft mostra già
  // l'errore ed eventualmente ritorna null).
  // Salva la bozza e passa allo step, solo se l'operatore è ancora nello
  // stesso wizard (epoca invariata: il primo salvataggio nuova → bozza non la
  // cambia). Uscito durante il salvataggio, lo step non si tocca.
  const syncAndGoToStep = async (step: number): Promise<void> => {
    const epoch = navEpoch.current;
    if (await syncWizDraftAndRecipients(step) && navEpoch.current === epoch) setWizStep(step);
  };

  const handleWizAdvanceToStep5 = async (): Promise<void> => {
    // In modalità singola lo Step 5 (Upload Allegati) non esiste nella step-bar
    // ([1,4,6], vedi "Steps Progress Header") — gli allegati sono già raccolti
    // allo Step 1 dell'invio singolo. Saltare direttamente allo Step 6.
    // Lo stesso vale per il massivo senza allegati: nulla da caricare.
    await syncAndGoToStep(wizStepAfterTemplate(wizSingleMode, wizAttachmentCount));
  };

  // Core condiviso di upload allegati (chunked, stesso pattern usato in precedenza da
  // handleWizLaunch): estratto da handleWizUploadAttachments per essere riusabile anche
  // dal flusso di invio singolo (Task 6). Nessun alert/reset qui — solo side-effect di
  // stato progress/attachment comuni a entrambi i chiamanti; alert e reset dei file
  // restano responsabilità del chiamante (comportamento pubblico invariato).
  const uploadAttachmentFilesCore = async (
    campaignId: string,
    files: File[],
  ): Promise<{ uploaded: number; discarded?: number; attachmentsExpected?: number; attachmentsPresent?: number; filenames?: string[]; blocked?: boolean; message?: string } | null> => {
    if (files.length === 0) return null;
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    setWizUploadProgress({ label: 'Caricamento allegati', loaded: 0, total: totalBytes });
    let cumulativeBefore = 0;
    let lastAttachData: { uploaded: number; discarded?: number; attachmentsExpected?: number; attachmentsPresent?: number; filenames?: string[]; blocked?: boolean; message?: string } | null = null;
    for (const [i, file] of files.entries()) {
      const base = cumulativeBefore;
      const isZip = file.name.toLowerCase().endsWith('.zip');
      // Validazione (blocco + pulizia cartella) solo sull'ultimo file: farla a
      // ogni file bloccava sempre gli upload multi-file (il primo PDF risultava
      // "senza il secondo" e veniva cancellato).
      const isLast = i === files.length - 1;
      lastAttachData = await uploadFileInChunks<{ uploaded: number; discarded?: number; attachmentsExpected?: number; attachmentsPresent?: number; filenames?: string[] }>(
        `${ADMIN_API_BASE}/campaigns/${campaignId}/attachments/upload`,
        token!,
        file,
        file.name,
        (loaded) => setWizUploadProgress(p => (p ? { ...p, loaded: base + loaded } : p)),
        () => setWizUploadProgress({
          label: isZip ? 'Estrazione allegati in corso' : 'Salvataggio allegato in corso',
          loaded: base + file.size,
          total: totalBytes,
        }),
        { final: isLast },
      );
      cumulativeBefore += file.size;
      if (lastAttachData?.blocked) break;
    }
    setWizUploadProgress(null);
    if (lastAttachData?.blocked) {
      throw new Error(lastAttachData.message || 'Errore durante la finalizzazione degli allegati.');
    }
    if (lastAttachData) {
      setWizAttachmentProgress({
        expected: lastAttachData.attachmentsExpected ?? 0,
        present: lastAttachData.attachmentsPresent ?? 0,
      });
      if (lastAttachData.filenames) {
        setWizUploadedAttachmentFiles(lastAttachData.filenames);
      }
    }
    return lastAttachData;
  };

  // Avvia la verifica firma (job unico, singolo o massivo — il job non
  // distingue) e attende il risultato con un poll breve per dare un alert
  // SUBITO al momento del caricamento, non solo al lancio: l'operatore deve
  // sapere di un allegato non firmato mentre sta ancora sullo step allegati,
  // non scoprirlo minuti dopo al bottone "Lancia". Timeout 20s (un solo file
  // o pochi file, il job dovrebbe chiudersi in pochi secondi) — oltre il
  // timeout si desiste silenziosamente: il pannello di stato allo step 6/7
  // (massivo) o il gate al lancio (singolo) mostrano comunque l'esito reale.
  // Avviso del lancio SEND massivo con allegati senza firma valida: spiega la
  // conseguenza normativa reale (l'allegato È il documento legale notificato
  // su SEND, vedi "Allegati e co-consegna App IO — gotcha" in CLAUDE.md). Lo
  // mostra il bottone di lancio (ConfirmButton, con wizLaunchNeedsUnsignedConfirm
  // come `when`): handleWizLaunch parte solo dopo la conferma.
  const invalidSignaturePrompt = (status: SignatureJobStatus): string => {
    const files = invalidFilesPlainText(status.invalidFiles, status.invalidFilesTotal, status.totalRows);
    return (
      `ATTENZIONE: ${invalidRecipientsText(status.invalidCount, status.totalRows)}.\n\n` +
      (files ? `${files}\n\n` : '') +
      `Per il canale SEND tutti gli allegati sono notificati al cittadino come documenti dell'atto: senza una firma digitale valida (o con firma non riconducibile a una CA della lista di fiducia AgID) non è garantita l'integrità né la provenienza del documento. La notifica rischia di NON avere piena validità legale/probatoria — possibili contestazioni su autenticità dell'atto o decorrenza dei termini.\n\n` +
      `Premi Esc o clicca altrove (consigliato) per non avviare e caricare un allegato correttamente firmato.\n` +
      `Premi di nuovo il bottone («Confermi il lancio?») solo se vuoi procedere comunque, sotto la tua responsabilità.`
    );
  };
  // Il lancio chiede conferma solo per SEND massivo con allegati non firmati
  // validamente e firma non obbligatoria (obbligatoria → handleWizLaunch blocca).
  const wizUnsignedLaunchStatus = (): SignatureJobStatus | null =>
    wizValidRows.length > 0 && wizChannel === 'SEND' && !wizSingleMode && wizSignatureJobStatus?.status === 'done'
      && wizSignatureJobStatus.invalidCount > 0 && !wizSignatureJobStatus.required
      ? wizSignatureJobStatus
      : null;
  const wizLaunchNeedsUnsignedConfirm = (): boolean => wizUnsignedLaunchStatus() !== null;
  const wizUnsignedLaunchPrompt = (): string => {
    const status = wizUnsignedLaunchStatus();
    return status ? invalidSignaturePrompt(status) : '';
  };

  // Avvia la verifica firma (job unico, singolo o massivo — il job non
  // distingue) e attende il risultato con un poll breve per un esito SUBITO
  // al momento del caricamento, non solo al lancio. Timeout 20s — oltre il
  // timeout si desiste silenziosamente: il pannello di stato allo step 6/7
  // (massivo) o il gate al lancio (singolo) mostrano comunque l'esito reale.
  // Niente popup sul caso valido (rumore inutile, l'operatore non ha nulla
  // da decidere) — solo sul caso invalido, dove serve davvero una reazione.
  // Ritorna `false` solo se il singolo viene annullato (Annulla sulla
  // conferma) — i chiamanti interrompono il flusso silenziosamente, nessun
  // ulteriore popup di errore: la conferma già spiegata è l'unico messaggio.
  const askUnsignedDecision = async (campaignId: string, status: SignatureJobStatus, signatureRequired: boolean): Promise<boolean> => {
    let arubaEnabled = false;
    try {
      const res = await apiFetch('/remote-sign/config');
      if (res.ok) arubaEnabled = Boolean((await res.json()).enabled);
    } catch {
      // senza config: solo Invia comunque / Annulla
    }
    const decision = await new Promise<UnsignedDecision>((resolve) => {
      setUnsignedDecision({ campaignId, status, arubaEnabled, signatureRequired, resolve });
    });
    setUnsignedDecision(null);
    return decision === 'continue';
  };

  const triggerAndAlertSignatureVerification = async (campaignId: string): Promise<boolean> => {
    const isSingolo = wizChannel === 'SEND' && wizSingleMode;
    try {
      await apiFetch(`/campaigns/${campaignId}/signature-verification`, { method: 'POST' });
    } catch {
      return true;
    }
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const res = await apiFetch(`/campaigns/${campaignId}/signature-verification`);
        if (!res.ok) continue;
        const status: SignatureJobStatus = await res.json();
        if (wizChannel === 'SEND' && !wizSingleMode) setWizSignatureJobStatus(status);
        if (status.status === 'done') {
          if (status.invalidCount > 0) {
            if (isSingolo) {
              return askUnsignedDecision(campaignId, status, status.required === true);
            }
            const files = invalidFilesPlainText(status.invalidFiles, status.invalidFilesTotal, status.totalRows);
            const signatureMsg = status.required
              ? `${invalidRecipientsText(status.invalidCount, status.totalRows)}.${files ? `\n\n${files}` : ''}\n\nLa firma digitale è obbligatoria: correggi o firma i file prima di avviare la campagna.`
              : `Attenzione: ${invalidRecipientsText(status.invalidCount, status.totalRows)}.${files ? `\n\n${files}` : ''}`;
            if (status.required) notify.error(signatureMsg);
            else notify.info(signatureMsg);
          }
          return true;
        }
        if (status.status === 'failed') return true;
      } catch {
        // silenzioso: stesso principio del polling stato campagna esistente
      }
    }
    return true;
  };

  const ensureWizSingleAttachmentsUploaded = async (campaignId: string, filesOverride?: File[]): Promise<boolean> => {
    // filesOverride: setWizPdfFiles() è async — un chiamante che l'ha appena
    // invocato nello stesso tick (handleWizSingleSubmit) leggerebbe qui
    // wizPdfFiles ancora allo stato PRIMA dell'update (closure stale, stesso
    // bug già noto per wizValidRows), saltando l'upload al primo invio
    // ("nessun allegato" finché non si torna indietro e si riavanza, quando
    // lo state è finalmente committato dal giro precedente).
    const files = filesOverride !== undefined ? filesOverride : wizPdfFiles;
    if (!wizSingleMode || files.length === 0) return true;
    await uploadAttachmentFilesCore(campaignId, files);
    setWizPdfFiles([]);
    if (wizChannel === 'SEND') {
      return triggerAndAlertSignatureVerification(campaignId);
    }
    return true;
  };

  const addWizSingleAttachmentSlot = () => {
    setWizSingleAttachmentSlots(prev => [
      ...prev,
      { id: `slot-${Date.now()}-${prev.length}`, label: `Allegato ${prev.length + 1}`, file: null },
    ]);
  };

  const removeWizSingleAttachmentSlot = (id: string) => {
    setWizSingleAttachmentSlots(prev => prev.filter(s => s.id !== id));
  };

  const updateWizSingleAttachmentSlot = (id: string, patch: Partial<{ label: string; file: File | null }>) => {
    setWizSingleAttachmentSlots(prev => prev.map(s => (s.id === id ? { ...s, ...patch } : s)));
  };

  const setManualRowOverride = (rowId: string, slotId: string, file: File | null) => {
    setWizManualRows(prev => prev.map(r => {
      if (r.id !== rowId) return r;
      const overrides = { ...r.attachmentOverrides };
      if (file) overrides[slotId] = file;
      else delete overrides[slotId];
      return { ...r, attachmentOverrides: overrides };
    }));
  };

  const handleWizUploadAttachments = async (): Promise<void> => {
    setWizSending(true);
    try {
      const campaignId = wizCampaignId;
      if (!campaignId) {
        // Non dovrebbe più accadere: la bozza viene salvata alla transizione
        // step4->step5 (handleWizAdvanceToStep5), prima che questo step sia
        // raggiungibile. Difesa esplicita invece di procedere silenziosamente.
        notify.error('Campagna non ancora salvata. Torna indietro e riprova.');
        return;
      }

      // Stesso pattern di upload chunked usato in precedenza da handleWizLaunch per
      // gli allegati (chunk client-side, sotto il limite del reverse proxy esterno
      // ~1MB) — spostato qui perché ora è un passo esplicito del wizard invece che
      // parte del lancio finale, in modo che gli allegati siano già sul server
      // quando serve un "Avvia Test" (Task 10).
      if (wizPdfFiles && wizPdfFiles.length > 0) {
        const lastAttachData = await uploadAttachmentFilesCore(campaignId, wizPdfFiles);

        const discardCount = lastAttachData?.discarded || 0;
        if (discardCount > 0) {
          notify.success(`Allegati caricati con successo.\nNota: ${discardCount} file non referenziati da alcun cittadino sono stati scartati.`, { sticky: true });
        } else {
          notify.success('Allegati caricati con successo.');
        }

        setWizPdfFiles([]);
        const input = document.getElementById('wiz_pdf_input') as HTMLInputElement;
        if (input) {
          input.value = '';
        }

        // Verifica firma digitale allegati (solo SEND massivo — il singolo la
        // avvia da ensureWizSingleAttachmentsUploaded): avvia il job appena gli
        // allegati sono fisicamente sul server (altrimenti "Allegato non
        // trovato su disco"), poi attende con un poll breve per un alert
        // immediato invece di scoprirlo solo al bottone "Lancia" — il pannello
        // di stato allo step 6/7 resta comunque aggiornato dal proprio poll.
        if (wizChannel === 'SEND' && !wizSingleMode) {
          await triggerAndAlertSignatureVerification(campaignId);
        }
      }
    } catch (err) {
      if (!(err instanceof ApiAuthError)) notify.error(errorMessage(err, 'Errore durante il caricamento degli allegati.'));
    } finally {
      setWizSending(false);
      setWizUploadProgress(null);
    }
  };

  const handleWizLaunch = async () => {
    if (wizValidRows.length === 0) {
      throw new ActionError('Non ci sono destinatari validi da inviare.');
    }
    // SEND massivo con allegati non firmati validamente: lancio consentito
    // solo dopo conferma esplicita sul bottone (wizUnsignedLaunchPrompt) — il backend
    // blocca senza il flag forceUnsignedAttachments e traccia la forzatura in audit.
    let forceUnsignedAttachments = false;
    if (wizChannel === 'SEND' && !wizSingleMode && wizSignatureJobStatus?.status === 'done' && wizSignatureJobStatus.invalidCount > 0) {
      if (wizSignatureJobStatus.required) {
        const files = invalidFilesPlainText(wizSignatureJobStatus.invalidFiles, wizSignatureJobStatus.invalidFilesTotal, wizSignatureJobStatus.totalRows);
        throw new ActionError(`${invalidRecipientsText(wizSignatureJobStatus.invalidCount, wizSignatureJobStatus.totalRows)}.${files ? `\n\n${files}` : ''}\n\nLa firma digitale è obbligatoria (Impostazioni → SEND): correggi o firma i file prima di avviare.`);
      }
      // Confermato sul bottone di lancio (wizLaunchNeedsUnsignedConfirm)
      forceUnsignedAttachments = true;
    }
    // Epoca all'inizio del lancio: alla fine si esce dal wizard verso la
    // dashboard solo se l'operatore è ancora qui.
    const epoch = navEpoch.current;
    const generation = wizGenerationRef.current;
    setWizSending(true);

    try {
      let channelConfig: Record<string, unknown> = {};
      if (wizChannel === 'APP_IO') {
        const svc = ioServices.find(s => s.id === wizAppIoServiceId) || ioServices[0];
        channelConfig = {
          ioServiceId: svc ? svc.id : '',
          subject: wizSubject,
          body: wizBody,
          attachments: persistedAttachments(wizAttachments),
        };
      } else if (wizChannel === 'EMAIL' || wizChannel === 'PEC') {
        const activeCfg = mailConfigs.find(c => c.id === wizMailConfigId);
        channelConfig = {
          subject: wizSubject,
          body: wizBody,
          attachments: persistedAttachments(wizAttachments),
          mailConfigId: wizMailConfigId,
          from: activeCfg?.fromAddress || '',
        };
      } else if (wizChannel === 'SEND') {
        channelConfig = {
          subject: wizSubject,
          body: wizBody,
          protocolla: true,
          taxonomyCode: wizTaxonomyCode,
          physicalCommunicationType: wizPhysicalCommunicationType,
          attachments: persistedAttachments(wizAttachments),
        };
        // Vedi commento gemello in buildWizChannelConfigDraft: facoltativo per
        // SEND, va scritto sia in singolo che massivo quando mappato.
        if (wizPostalAddressColumn) {
          channelConfig.physicalAddressConfig = {
            enabled: true,
            addressColumn: wizPostalAddressColumn,
            municipalityColumn: wizPostalMunicipalityColumn,
            zipColumn: wizPostalZipColumn,
            provinceColumn: wizPostalProvinceColumn,
            countryColumn: wizPostalCountryColumn,
          };
        }
      } else if (wizChannel === 'POSTAL') {
        channelConfig.subject = wizSubject;
        // Non usato per la lettera cartacea (generata da allegati, non da
        // body HTML) ma riusato come template PEC/App IO per i destinatari
        // dirottati da INAD o per la co-consegna App IO senza differenziazione
        // — omesso qui, i dirottati/App IO ricevevano solo il testo di default
        // (bug reale: buildWizChannelConfigDraft lo salva in bozza, questo
        // ramo lo perdeva al lancio per il replace completo di channelConfig).
        channelConfig.body = wizBody;
        channelConfig.attachments = persistedAttachments(wizAttachments);
        channelConfig.postalServiceType = wizPostalServiceType;
        channelConfig.postalReturnReceipt = wizPostalReturnReceipt;
        channelConfig.postalColorPrint = wizPostalColorPrint;
        channelConfig.postalDuplex = wizPostalDuplex;
        if (wizPostalServiceType.startsWith('Agol')) {
          channelConfig.postalAgolTipoNotificante = wizPostalAgolTipoNotificante;
          channelConfig.postalAgolSecondoTentativo = wizPostalAgolSecondoTentativo;
          channelConfig.postalAgolNomeNotificante = wizPostalAgolNomeNotificante;
          channelConfig.postalAgolNumeroCronologico = wizPostalAgolNumeroCronologico;
          if (wizPostalIdCoverPage) channelConfig.postalIdCoverPage = wizPostalIdCoverPage;
        }
        if (wizPostalCodiceContratto) {
          channelConfig.postalCodiceContratto = wizPostalCodiceContratto;
        }
        channelConfig.physicalAddressConfig = {
          enabled: true,
          addressColumn: wizPostalAddressColumn,
          municipalityColumn: wizPostalMunicipalityColumn,
          zipColumn: wizPostalZipColumn,
          provinceColumn: wizPostalProvinceColumn,
          countryColumn: wizPostalCountryColumn,
        };
        if (wizPostalUserDataColumn) {
          channelConfig.userDataColumn = wizPostalUserDataColumn;
        }
      }

      if ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none') {
        const defaultSvc = ioServices.find(s => s.id === wizAppIoServiceId) || ioServices.find(s => s.isDefault) || ioServices[0];
        if (defaultSvc) {
          channelConfig.secondaryChannels = [{
            channel: 'APP_IO',
            mode: wizAppIoMode,
            ioServiceId: defaultSvc.id,
            ...(wizAppIoDifferentiate ? { subjectOverride: wizAppIoSubjectOverride, bodyOverride: wizAppIoBodyOverride } : {}),
          }];
        }
      }

      if (wizChannel !== 'SEND') {
        channelConfig.protocolla = wizProtocolla || groupForcesProtocol();
      }

      // Sempre impostato, qualunque canale: backend legge wizSingleMode per
      // decidere se saltare il check INAD bulk (inadCheckEnabled = !isWizSingleMode
      // in campaigns.service.ts) — se assente qui, un invio singolo PEC/POSTAL/EMAIL
      // rilanciato da questa funzione veniva trattato come bulk, con INAD che
      // dirottava il canale (bug reale: raccomandata AR dirottata su PEC).
      channelConfig.wizSingleMode = wizSingleMode;

      if (wizPaymentEnabled) {
        channelConfig.paymentConfig = {
          enabled: true,
          amountColumn: wizPaymentAmountCol,
          amountType: wizPaymentAmountType,
          noticeNumberColumn: wizPaymentNoticeCol,
          dueDateColumn: wizPaymentDueDateCol || null,
          payeeFiscalCodeType: wizPaymentPayeeType,
          payeeFiscalCodeStatic: wizPaymentPayeeType === 'static' ? wizPaymentPayeeStatic : null,
          payeeFiscalCodeColumn: wizPaymentPayeeType === 'column' ? wizPaymentPayeeCol : null,
        };
      }

      if (wizPecReserveMailConfigId) {
        channelConfig.pecReserveMailConfigId = wizPecReserveMailConfigId;
      }
      if (wizMapping.codice_fiscale) {
        channelConfig.csvMapping = wizMapping;
      }
      // La PATCH sostituisce channelConfig per intero: senza lo stato wizard
      // un lancio BLOCCATO (firma, allegati…) lascia una bozza che "Riprendi"
      // apre dal passo 1 senza CSV (bug reale). Stesse chiavi lette da handleResumeDraft.
      const draftCfg = buildWizChannelConfigDraft(wizStep);
      for (const key of ['wizStep', 'wizRowCount', 'wizSingleMode', 'wizCsvFilename', 'wizCsvHasHeaders']) {
        if (draftCfg[key] !== undefined) channelConfig[key] = draftCfg[key];
      }

      let campaignObj: { id: string };
      if (wizCampaignId) {
        const patchRes = await apiFetch(`/campaigns/${wizCampaignId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: wizName,
            description: wizDesc || wizSubject || wizName,
            channelConfig,
            isLegalValue: isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) || wizIsLegalValue || groupForcesLegalValue(),
          }),
        });
        if (!patchRes.ok) throw new Error('Errore durante l\'aggiornamento della bozza');
        campaignObj = { id: wizCampaignId };
      } else {
        const res = await apiFetch(`/campaigns`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: wizName,
            description: wizDesc || wizSubject || wizName,
            channelType: wizChannel,
            channelConfig,
            isLegalValue: isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) || wizIsLegalValue || groupForcesLegalValue(),
            groupId: wizGroupId ?? undefined,
          }),
        });
        if (!res.ok) throw new Error('Errore durante la creazione della campagna');
        campaignObj = await res.json();
      }

      // Annullo dell'operatore (es. firme non valide, rifiuta il dialogo): niente spunta, bottone fermo
      if (!(await ensureWizSingleAttachmentsUploaded(campaignObj.id))) throw new ActionCancelled();

      const blob = buildNormalizedRecipientsCsvBlob();

      setWizUploadProgress({ label: 'Caricamento destinatari', loaded: 0, total: blob.size });
      const uploadData = await uploadFileInChunks(
        `${ADMIN_API_BASE}/campaigns/${campaignObj.id}/recipients/upload`,
        token!,
        blob,
        'normalized_recipients.csv',
        (loaded) => setWizUploadProgress(p => (p ? { ...p, loaded } : p)),
        () => setWizUploadProgress({ label: 'Elaborazione destinatari in corso', loaded: blob.size, total: blob.size }),
      );
      setWizUploadProgress(null);
      if (uploadData?.blocked) {
        throw new Error(uploadData.message || 'Errore durante il caricamento dei destinatari.');
      }

      // Nota: l'upload degli allegati PDF/ZIP personalizzati NON avviene più qui —
      // è stato spostato al passo dedicato del wizard (Step 5 "Upload Allegati",
      // handleWizUploadAttachments) che gira PRIMA di arrivare a questo riepilogo,
      // in modo che gli allegati siano già sul server quando serve un "Avvia Test".

      const launchRes = await apiFetch(`/campaigns/${campaignObj.id}/launch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(forceUnsignedAttachments ? { forceUnsignedAttachments: true } : {}),
      });

      if (!launchRes.ok) {
        const errBody = await launchRes.json().catch(() => null);
        throw new Error(errBody?.message || 'Errore durante il lancio della campagna.');
      }

      // launch() risponde 200 anche quando blocca il lancio (allegati mancanti):
      // il reverse proxy di produzione intercetta le risposte non-2xx e ne
      // sostituisce il body con una pagina HTML propria, rendendo illeggibile
      // il messaggio di errore — vedi campaigns.service.ts::launch().
      const launchData = await launchRes.json().catch(() => null);
      if (launchData?.blocked) {
        throw new Error(launchData.message || 'Impossibile avviare la campagna.');
      }

      rememberWizardChoices();

      if (launchData?.signatureWarning) {
        // Subito dopo si cambia vista: l'avviso resta finché l'operatore non lo chiude
        notify.info(`Attenzione: ${launchData.signatureWarning}`, { sticky: true });
      }

      const hasNextBucket = wizGroupChannels.length > 0 && wizGroupIndex < wizGroupChannels.length - 1;
      if (hasNextBucket) {
        const justLaunchedChannel = wizChannel;
        const nextIndex = wizGroupIndex + 1;
        const nextChannel = wizGroupChannels[nextIndex];
        setWizGroupIndex(nextIndex);
        setWizSubject('');
        setWizBody('');
        // syncManualBucket costruisce già il CSV/allegati/bozza del prossimo
        // bucket — senza questa chiamata esplicita lo step Template si
        // apriva con "0 destinatari" (bug reale, trovato in verifica
        // browser): saltare direttamente a setWizStep senza ricostruire il
        // CSV lasciava wizValidRows vuoto per il canale successivo, mai
        // popolato perché la costruzione avveniva solo dal form (Step 1),
        // mai attraversato per i bucket 2+.
        const needsTemplateStep = nextChannel === 'EMAIL' || nextChannel === 'PEC' || nextChannel === 'APP_IO';
        // Bozza del canale successivo: nel wizard ancora aperto, oppure in
        // memoria se l'operatore è uscito dal wizard senza aprirne un altro
        // ("Riprendi" dalla Lista la riapre con il gruppo). "Procedi" solo se
        // è ancora qui; se nel frattempo è entrato in un wizard, la campagna
        // lanciata non resta modificabile (releaseLaunchedDraft).
        const stillHere = navEpoch.current === epoch;
        if (stillHere || (currentRoute().view !== 'invio-massivo-wizard' && wizGenerationRef.current === generation)) {
          await syncManualBucket(nextChannel, wizManualRows, needsTemplateStep ? 4 : 6, true, true, wizGroupId ?? undefined);
          if (navEpoch.current === epoch) {
            notify.success(`Canale "${justLaunchedChannel}" del gruppo lanciato. Procedi con il prossimo canale: "${nextChannel}".`, { sticky: true });
          } else {
            if (currentRoute().view === 'invio-massivo-wizard') releaseLaunchedDraft(campaignObj.id);
            notify.success(`Canale "${justLaunchedChannel}" del gruppo lanciato. La bozza del canale "${nextChannel}" è in Lista Campagne: riprendila da lì.`, { sticky: true });
          }
        } else {
          // Nel frattempo è stato aperto un altro wizard: non si tocca.
          releaseLaunchedDraft(campaignObj.id);
          notify.success(`Canale "${justLaunchedChannel}" del gruppo lanciato. Il canale "${nextChannel}" non è stato preparato perché è stato aperto un altro invio: crealo con "Nuova campagna".`, { sticky: true });
        }
      } else {
        fetchCampaigns();
        if (navEpoch.current === epoch) {
          resetWizard();
          navigate({ view: 'dashboard' }, { origin: 'auto', intent: 'leave-wizard' });
        } else {
          releaseLaunchedDraft(campaignObj.id);
        }
        // Si esce verso la dashboard (il bottone sparisce): l'esito va nell'avviso
        notify.success(
          wizGroupChannels.length > 0
            ? 'Gruppo multicanale completato: tutte le campagne sono state avviate.'
            : 'Campagna creata e avviata con successo! I messaggi sono in coda.'
        );
      }
    } catch (err) {
      if (err instanceof ApiAuthError || err instanceof ActionCancelled) throw err;
      throw new ActionError(errorMessage(err, 'Errore durante l\'invio della campagna.'));
    } finally {
      setWizSending(false);
      setWizUploadProgress(null);
    }
  };

  // Step 7: invio di un singolo destinatario di prova su una campagna già
  // creata (bozza patchata almeno fino allo step Upload Allegati, quindi
  // wizCampaignId è già valorizzato — vedi disabled del pulsante "Avvia Test").
  // extraData riusa l'intera prima riga CSV, sovrascrivendo solo le chiavi
  // colonna reali (wizMapping) con i valori del form, così i
  // placeholder %%...%% del template restano coerenti con l'anteprima.
  const handleWizTestSend = async (): Promise<void> => {
    setWizTestError(null);
    setWizTestSubmitting(true);
    try {
      if (!wizCampaignId) throw new Error('Campagna non ancora salvata.');
      if (!wizTestSendAllowed) throw new Error('Invio di prova disponibile solo per Email, PEC, App IO e per la Postalizzazione con App IO o controllo INAD attivi.');
      if (!wizTestForm.codiceFiscale.trim()) throw new Error('Codice Fiscale obbligatorio.');
      if (!(await ensureWizSingleAttachmentsUploaded(wizCampaignId))) return;

      const first = wizValidRows[0] ?? {};
      const extraData: Record<string, string> = { ...first };
      // Normalizza il nominativo con lo stesso helper usato dal lancio reale
      // (getWizRowFullName), altrimenti extraData['full_name'] resta assente
      // a meno che il CSV sorgente non abbia letteralmente una colonna
      // "full_name" — il backend (launchTestSend) legge solo quella chiave.
      extraData['full_name'] = getWizRowFullName(first);
      if (wizMapping.codice_fiscale) extraData[wizMapping.codice_fiscale] = wizTestForm.codiceFiscale;
      if (wizChannel === 'EMAIL' && wizMapping.email) extraData[wizMapping.email] = wizTestForm.email;
      if (wizChannel === 'PEC' && wizMapping.pec) extraData[wizMapping.pec] = wizTestForm.pec;

      const res = await apiFetch(`/campaigns/${wizCampaignId}/test-send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codiceFiscale: wizTestForm.codiceFiscale,
          email: wizChannel === 'EMAIL' ? wizTestForm.email : undefined,
          pec: wizChannel === 'PEC' ? wizTestForm.pec : undefined,
          extraData,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.blocked) {
        throw new Error(data.message || 'Invio di prova bloccato.');
      }
      if (!res.ok) {
        throw new Error(data?.message || 'Errore durante l\'invio di prova.');
      }

      setWizTestHistory((prev) => [
        { attemptId: data.attemptId, codiceFiscale: wizTestForm.codiceFiscale, sentAt: new Date().toISOString() },
        ...prev,
      ]);
      if (data.testCampaignId) {
        setWizTestCampaignId(data.testCampaignId);
      }
    } catch (err) {
      setWizTestError(err instanceof Error ? err.message : 'Errore durante l\'invio di prova.');
    } finally {
      setWizTestSubmitting(false);
    }
  };

  // Task 7: pronto per "Avvia Test" (step6) — per SEND/POSTAL richiede che l'allegato
  // atteso per il primo record CSV (quello usato dal test-send) sia tra i file
  // effettivamente caricati sul server allo step5.
  const wizTestAttachmentReady = wizSingleMode
    ? true
    : (wizChannel !== 'SEND' && wizChannel !== 'POSTAL'
      ? true
      : persistedAttachments(wizAttachments).every((entry) => {
          const expectedFilename = wizValidRows[0]?.[entry.key];
          return expectedFilename && (wizUploadedAttachmentFiles?.includes(expectedFilename) ?? false);
        }));

  return {
    wizSingleNeedsTemplateStep, unsignedDecision, setUnsignedDecision, getWizRowFullName,
    wizColumnOptionLabel, wizAppIoInvolved, wizAppIoBodyText, wizAppIoBodyLen,
    wizAppIoBodyLenInvalid, wizAppIoSubjectText, wizAppIoSubjectLen, wizAppIoSubjectLenInvalid,
    wizSubjectHasAttachmentPlaceholder, wizSendSubjectLenInvalid, wizSendSubjectColumnTooLong,
    wizAttachmentCount, wizPrimaryBodyMissingAttachmentPlaceholder,
    wizAppIoBodyMissingAttachmentPlaceholder, wizPrimaryBodyOrphanPlaceholder,
    wizAppIoBodyOrphanPlaceholder, wizPostalTestAppIo, wizPostalTestInad,
    wizTestSendAllowed, parseCsvFile, handleWizCsvChange, handleWizMappingChange, runWizAnprCheck,
    needsWizSinglePhysicalAddress, buildManualRowFromForm, clearManualRowForm, isManualCfDuplicate,
    groupForcesLegalValue, groupForcesProtocol, isFirstRowOfChannel, captureManualChannelConfig,
    applyManualChannelConfig, commitCurrentManualRow, startEditManualRow, removeManualRow,
    syncManualBucket, handleWizManualSubmit, isManualRowFormInvalid, wizAccess,
    handleWizValidation, downloadErrorsCsv, buildWizChannelConfigDraft,
    buildNormalizedRecipientsCsvBlob, syncWizDraftAndRecipients, handleSaveWizardDraft,
    syncAndGoToStep, handleWizAdvanceToStep5, uploadAttachmentFilesCore,
    wizLaunchNeedsUnsignedConfirm, wizUnsignedLaunchPrompt, askUnsignedDecision,
    triggerAndAlertSignatureVerification, ensureWizSingleAttachmentsUploaded,
    addWizSingleAttachmentSlot, removeWizSingleAttachmentSlot, updateWizSingleAttachmentSlot,
    setManualRowOverride, handleWizUploadAttachments, handleWizLaunch, handleWizTestSend,
    wizTestAttachmentReady,
  };
}
