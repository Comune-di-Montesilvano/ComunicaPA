// Impostazioni: moduli (valori non ancora salvati), esiti dei test e stato
// delle schede vivono in App e sopravvivono all'uscita dalla vista, come
// prima dello split: le modifiche non salvate restano finché non si salva o
// non si ricaricano le impostazioni (login, riconnessione backend). Il
// salvataggio aggiorna la configurazione salvata (`config`) con reloadSettings.

import { useState } from 'react';
import { ApiAuthError, type ApiFetch } from '../api';
import { errorMessage } from '../error-message';
import { parseSendTaxonomies, type AppConfig, type IoService, type MailConfigItem, type PostalProviderItem } from './app-config';

export type AnprPurposeKey = 'c002' | 'c019' | 'massivo-id' | 'massivo-vita';

export type PostalAuthorizedUserItem = {
  id: string;
  username: string;
  addedBy: string;
  addedByDisplayName?: string;
  createdAt: string;
};

export type ExternalClientItem = {
  id: string;
  name: string;
  active: boolean;
  createdAt: string;
  lastUsedAt: string | null;
};

/** Stato di un motore di invio per canale (GET admin/engines). */
export interface EngineStatus {
  channel: string;
  queueName: string;
  pausable: boolean;
  paused: boolean;
  counts: Record<string, number>;
}

export function useSettingsStore(apiFetch: ApiFetch, token: string | null, role: string | null, config: AppConfig) {
  const [settEntityName, setSettEntityName] = useState('Ente');
  const [settSubtitle, setSettSubtitle] = useState('ComunicaPA Hub');
  // brand.logo / brand.favicon: filename locale (da upload) oppure URL esterno https://
  const [settLogoValue, setSettLogoValue] = useState('');
  const [settFaviconValue, setSettFaviconValue] = useState('');

  // Configurazioni mail/PEC multiple (tabella mail_server_configs)
  const [editingMailConfig, setEditingMailConfig] = useState<(Partial<MailConfigItem> & { type: 'EMAIL' | 'PEC' }) | null>(null);
  const [mailConfigTestTo, setMailConfigTestTo] = useState('');
  const [mailConfigBusyId, setMailConfigBusyId] = useState<string | null>(null);
  const [mailConfigMsg, setMailConfigMsg] = useState<{ text: string; error: boolean } | null>(null);

  // App IO New Service form
  const [newSvcNome, setNewSvcNome] = useState('');
  const [newSvcIdService, setNewSvcIdService] = useState('');
  const [newSvcDesc, setNewSvcDesc] = useState('');
  const [newSvcApiKeyPrimaria, setNewSvcApiKeyPrimaria] = useState('');
  const [newSvcApiKeySecondaria, setNewSvcApiKeySecondaria] = useState('');
  const [newSvcCodiceCatalogo, setNewSvcCodiceCatalogo] = useState('');
  const [newSvcIsDefault, setNewSvcIsDefault] = useState(false);
  const [showNewSvcForm, setShowNewSvcForm] = useState(false);

  // App IO Test Service
  const [ioTestCf, setIoTestCf] = useState('');
  const [ioTestBusyId, setIoTestBusyId] = useState<string | null>(null);
  const [ioTestMsg, setIoTestMsg] = useState<{ id: string; text: string; error: boolean } | null>(null);
  const [editingIoService, setEditingIoService] = useState<IoService | null>(null);

  const [settSendEnvironment, setSettSendEnvironment] = useState<'collaudo' | 'produzione'>('collaudo');
  // SEND → tassonomie: codice scelto da aggiungere all'elenco.
  const [settAddTaxonomyCode, setSettAddTaxonomyCode] = useState('');
  const [settSendTestBaseUrl, setSettSendTestBaseUrl] = useState('https://api.uat.notifichedigitali.it');
  const [settSendTestApiKey, setSettSendTestApiKey] = useState('');
  const [settSendTestLookupApiKey, setSettSendTestLookupApiKey] = useState('');
  const [settSendTestPurposeId, setSettSendTestPurposeId] = useState('');
  const [settSendTestGroup, setSettSendTestGroup] = useState('');
  const [settSendSenderTaxId, setSettSendSenderTaxId] = useState('');
  const [settSendRequireSignedAttachments, setSettSendRequireSignedAttachments] = useState(false);
  const [settSendTaxonomies, setSettSendTaxonomies] = useState<Array<{ code: string; label: string; isDefault?: boolean }>>([]);
  const [settDenominazioneAbbreviationsText, setSettDenominazioneAbbreviationsText] = useState('[]');
  const [settDenominazioneAbbreviationsError, setSettDenominazioneAbbreviationsError] = useState('');
  const [settSendEntityType, setSettSendEntityType] = useState('');
  const [settSendProdBaseUrl, setSettSendProdBaseUrl] = useState('https://api.notifichedigitali.it');
  const [settSendProdApiKey, setSettSendProdApiKey] = useState('');
  const [settSendProdLookupApiKey, setSettSendProdLookupApiKey] = useState('');
  const [settSendProdPurposeId, setSettSendProdPurposeId] = useState('');
  const [settSendProdGroup, setSettSendProdGroup] = useState('');
  const [settSendTesting, setSettSendTesting] = useState<'test' | 'prod' | null>(null);
  const [settSendTestResult, setSettSendTestResult] = useState<{ env: 'test' | 'prod'; ok: boolean; message: string } | null>(null);
  const [settSendGroups, setSettSendGroups] = useState<Record<'test' | 'prod', Array<{ id: string; name: string; description: string }>>>({ test: [], prod: [] });
  const [settSendGroupsLoading, setSettSendGroupsLoading] = useState<'test' | 'prod' | null>(null);
  const [settSendGroupsError, setSettSendGroupsError] = useState<Record<'test' | 'prod', string | null>>({ test: null, prod: null });

  // Postalizzazione — provider multi-riga (postal_provider_configs), stesso
  // pattern di mailConfigs: CRUD + test (InformazioniUtenza, auto-discovery
  // tipologie/contratti) + attiva/disattiva. Non più app_settings postal.*.
  const [editingPostalProvider, setEditingPostalProvider] = useState<(Partial<PostalProviderItem> & { type: 'GLOBALCOM' }) | null>(null);
  const [postalProviderBusyId, setPostalProviderBusyId] = useState<string | null>(null);
  const [postalProviderMsg, setPostalProviderMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [postalAuthorizedUsers, setPostalAuthorizedUsers] = useState<PostalAuthorizedUserItem[]>([]);
  const [postalAuthorizedUserMsg, setPostalAuthorizedUserMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [postalAuthorizedUserBusy, setPostalAuthorizedUserBusy] = useState(false);
  const [newPostalAuthorizedUsername, setNewPostalAuthorizedUsername] = useState('');

  const [externalClients, setExternalClients] = useState<ExternalClientItem[]>([]);
  const [externalClientsLoading, setExternalClientsLoading] = useState(false);
  const [externalClientBusyId, setExternalClientBusyId] = useState<string | null>(null);
  const [externalClientMsg, setExternalClientMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [newExternalClientName, setNewExternalClientName] = useState('');
  const [revealedApiKey, setRevealedApiKey] = useState<{ clientId: string; key: string } | null>(null);

  const [settPdndTestTokenUrl, setSettPdndTestTokenUrl] = useState('https://auth.uat.interop.pagopa.it/token.oauth2');
  const [settPdndTestAudience, setSettPdndTestAudience] = useState('auth.uat.interop.pagopa.it/client-assertion');
  const [settPdndTestClientId, setSettPdndTestClientId] = useState('');
  const [settPdndTestKid, setSettPdndTestKid] = useState('');
  const [settPdndTestPrivateKey, setSettPdndTestPrivateKey] = useState('');
  const [settPdndProdTokenUrl, setSettPdndProdTokenUrl] = useState('https://auth.interop.pagopa.it/token.oauth2');
  const [settPdndProdAudience, setSettPdndProdAudience] = useState('auth.interop.pagopa.it/client-assertion');
  const [settPdndProdClientId, setSettPdndProdClientId] = useState('');
  const [settPdndProdKid, setSettPdndProdKid] = useState('');
  const [settPdndProdPrivateKey, setSettPdndProdPrivateKey] = useState('');
  const [settPdndGeneratingKey, setSettPdndGeneratingKey] = useState<'test' | 'prod' | null>(null);
  const [settPdndGeneratedPubKey, setSettPdndGeneratedPubKey] = useState<{ env: 'test' | 'prod'; pem: string } | null>(null);
  const [settPdndTesting, setSettPdndTesting] = useState<'test' | 'prod' | null>(null);
  const [settPdndTestResult, setSettPdndTestResult] = useState<{ env: 'test' | 'prod'; ok: boolean; message: string } | null>(null);

  const [settInadCheckEnabled, setSettInadCheckEnabled] = useState(false);
  const [settPostalPosteTrackingEnabled, setSettPostalPosteTrackingEnabled] = useState(true);
  const [settPostalPosteIntervalSeconds, setSettPostalPosteIntervalSeconds] = useState('15');
  const [settPostalPosteCooldownMinutes, setSettPostalPosteCooldownMinutes] = useState('30');
  const [settPostalPosteStaleDays, setSettPostalPosteStaleDays] = useState('30');
  const [settPostalPosteSendStaleDays, setSettPostalPosteSendStaleDays] = useState('15');
  const [settPostalPosteRecheckDays, setSettPostalPosteRecheckDays] = useState('1');
  const [settInadTestPurposeId, setSettInadTestPurposeId] = useState('');
  const [settInadProdPurposeId, setSettInadProdPurposeId] = useState('');
  const [settInadTesting, setSettInadTesting] = useState<'test' | 'prod' | null>(null);
  const [settInadTestResult, setSettInadTestResult] = useState<{ env: 'test' | 'prod'; ok: boolean; message: string } | null>(null);
  const [settInadExtractCf, setSettInadExtractCf] = useState('');
  const [settInadExtracting, setSettInadExtracting] = useState(false);
  const [settInadExtractResult, setSettInadExtractResult] = useState<
    { success: boolean; found?: boolean; data?: { codiceFiscale: string; since: string; digitalAddress: Array<{ digitalAddress: string; practicedProfession?: string; usageInfo: { motivation: string; dateEndValidity: string } }> }; message?: string } | null
  >(null);
  const [settRegistroImpreseTestPurposeId, setSettRegistroImpreseTestPurposeId] = useState('');
  const [settRegistroImpreseProdPurposeId, setSettRegistroImpreseProdPurposeId] = useState('');
  const [settAnprC002PurposeId, setSettAnprC002PurposeId] = useState('');
  const [settAnprC019PurposeId, setSettAnprC019PurposeId] = useState('');
  const [settAnprMassivoIdPurposeId, setSettAnprMassivoIdPurposeId] = useState('');
  const [settAnprMassivoVitaPurposeId, setSettAnprMassivoVitaPurposeId] = useState('');
  const [settAnprTracingUserLocation, setSettAnprTracingUserLocation] = useState('');
  const [settAnprTracingLoA, setSettAnprTracingLoA] = useState('');
  const [settAnprTesting, setSettAnprTesting] = useState<AnprPurposeKey | null>(null);
  const [settAnprTestResult, setSettAnprTestResult] = useState<{ key: AnprPurposeKey; ok: boolean; message: string } | null>(null);
  const [settRegistroImpreseTesting, setSettRegistroImpreseTesting] = useState<'test' | 'prod' | null>(null);
  const [settRegistroImpreseTestResult, setSettRegistroImpreseTestResult] = useState<{ env: 'test' | 'prod'; ok: boolean; message: string } | null>(null);
  const [settRegistroImpreseDettaglioPiva, setSettRegistroImpreseDettaglioPiva] = useState('');
  const [settRegistroImpreseDettaglioLoading, setSettRegistroImpreseDettaglioLoading] = useState(false);
  const [settRegistroImpreseDettaglioResult, setSettRegistroImpreseDettaglioResult] = useState<
    { success: boolean; found?: boolean; pec?: string; denominazione?: string; message?: string } | null
  >(null);
  const [settRetentionDays, setSettRetentionDays] = useState('90');
  const [settEnrichmentRetentionDays, setSettEnrichmentRetentionDays] = useState('30');

  const [settOidcIssuer, setSettOidcIssuer] = useState('');
  const [settOidcAudience, setSettOidcAudience] = useState('');
  const [settOidcJwksUri, setSettOidcJwksUri] = useState('');
  const [settOidcClientId, setSettOidcClientId] = useState('');
  const [settOidcClientSecret, setSettOidcClientSecret] = useState('');
  const [settOidcLogoutUrl, setSettOidcLogoutUrl] = useState('');
  const [settOidcLegalEntityEnabled, setSettOidcLegalEntityEnabled] = useState(false);
  const [settRemoteSignEnabled, setSettRemoteSignEnabled] = useState(false);
  const [settRemoteSignWsdlUrl, setSettRemoteSignWsdlUrl] = useState('https://arss.arubapec.it/ArubaSignService/ArubaSignService?wsdl');
  const [settRemoteSignOtpDomain, setSettRemoteSignOtpDomain] = useState('firma');
  const [settRemoteSignTypeHsm, setSettRemoteSignTypeHsm] = useState('COSIGN');
  const [settRemoteSignCertId, setSettRemoteSignCertId] = useState('AS0');
  const [remoteSignTestOpen, setRemoteSignTestOpen] = useState(false);
  const [settOidcLegalEntityScope, setSettOidcLegalEntityScope] = useState('legal_entity');
  const [settCitizenPublicUrl, setSettCitizenPublicUrl] = useState('');

  const [settProtoProvider, setSettProtoProvider] = useState('tinn');
  const [settProtoUrl, setSettProtoUrl] = useState('');
  const [settProtoCodiceEnte, setSettProtoCodiceEnte] = useState('');
  const [settProtoUser, setSettProtoUser] = useState('');
  const [settProtoPass, setSettProtoPass] = useState('');
  const [settProtoCodiceTitolario, setSettProtoCodiceTitolario] = useState('6022');
  const [settProtoCodiceAmministrazione, setSettProtoCodiceAmministrazione] = useState('1');
  const [settProtoUnitaOrganizzativa, setSettProtoUnitaOrganizzativa] = useState('1');
  const [settProtoMittenteDenominazione, setSettProtoMittenteDenominazione] = useState('');
  const [settProtoTimeoutMs, setSettProtoTimeoutMs] = useState('120000');
  const [engines, setEngines] = useState<EngineStatus[]>([]);
  const [sendStageCounts, setSendStageCounts] = useState<{ protocollato: number; inviato: number; fallito: number } | null>(null);
  const [posteQueueHealth, setPosteQueueHealth] = useState<{ enabled: boolean; processing: boolean; blockedUntil: string | null; pending: number; dueNow: number; delivered: number; returned: number; gaveUp: number; intervalSeconds: number; activeCampaignRuns: number; lastTickAt: string | null; lastTickChecks: number } | null>(null);
  const [postalQueueHealth, setPostalQueueHealth] = useState<{ candidatesCount: number; oldestCandidateAgeMinutes: number | null; verifiedCount: number; errorCount: number } | null>(null);
  const [loadingEngines, setLoadingEngines] = useState(false);
  const [enginesError, setEnginesError] = useState<string | null>(null);
  const [engineJobsChannel, setEngineJobsChannel] = useState<string | null>(null);
  const [engineJobsStatus, setEngineJobsStatus] = useState<'active' | 'waiting' | 'failed'>('failed');
  const [engineJobs, setEngineJobs] = useState<Array<{ jobId: string; campaignId: string; campaignName: string | null; recipientId: string; failedReason?: string; attemptsMade: number; timestamp: number; finishedOn?: number }>>([]);
  const [expandedJobLogs, setExpandedJobLogs] = useState<{ jobId: string; logs: string[] } | null>(null);
  const [loadingJobLogs, setLoadingJobLogs] = useState(false);

  // Carica le impostazioni persistite dal backend — al login e a ogni
  // riconnessione backend (vedi checkBackend in App): senza refetch al
  // ritorno online, la pagina Impostazioni resta bloccata sull'ultimo
  // fetch fallito durante il down (bug reale segnalato dal vivo).
  // Una sola GET: config.reloadSettings aggiorna la configurazione salvata e
  // restituisce i valori grezzi, da cui si (re)inizializzano i moduli.
  const fetchSettings = () => {
    void config.reloadSettings().then((s) => {
        // null: 401 (apiFetch torna al login) o backend non raggiungibile — la pagina resta editabile
        if (!s) return;
        setSettEntityName(String(s['brand.name'] ?? ''));
        setSettSubtitle(String(s['brand.subtitle'] ?? ''));
        setSettLogoValue(String(s['brand.logo'] ?? ''));
        setSettFaviconValue(String(s['brand.favicon'] ?? ''));
        // SMTP and PEC are loaded dynamically via fetchMailConfigs(); App IO via fetchIoServices()
        setSettSendEnvironment((String(s['send.environment'] ?? 'collaudo')) as 'collaudo' | 'produzione');
        setSettSendTestBaseUrl(String(s['send.test.baseUrl'] ?? ''));
        setSettSendTestApiKey(String(s['send.test.apiKey'] ?? ''));
        setSettSendTestLookupApiKey(String(s['send.test.lookupApiKey'] ?? ''));
        setSettSendTestPurposeId(String(s['send.test.purposeId'] ?? ''));
        setSettSendTestGroup(String(s['send.test.group'] ?? ''));
        setSettSendSenderTaxId(String(s['send.senderTaxId'] ?? ''));
        setSettSendRequireSignedAttachments(s['send.requireSignedAttachments'] === true);
        setSettSendEntityType(String(s['send.entityType'] ?? ''));
        setSettSendTaxonomies(parseSendTaxonomies(s['send.enabledTaxonomyCodes']));
        setSettDenominazioneAbbreviationsText(String(s['notifiche.denominazioneAbbreviations'] ?? '[]'));
        setSettSendProdBaseUrl(String(s['send.prod.baseUrl'] ?? ''));
        setSettSendProdApiKey(String(s['send.prod.apiKey'] ?? ''));
        setSettSendProdLookupApiKey(String(s['send.prod.lookupApiKey'] ?? ''));
        setSettSendProdPurposeId(String(s['send.prod.purposeId'] ?? ''));
        setSettSendProdGroup(String(s['send.prod.group'] ?? ''));
        setSettPdndTestTokenUrl(String(s['pdnd.test.tokenUrl'] ?? ''));
        setSettPdndTestAudience(String(s['pdnd.test.audience'] ?? ''));
        setSettPdndTestClientId(String(s['pdnd.test.clientId'] ?? ''));
        setSettPdndTestKid(String(s['pdnd.test.kid'] ?? ''));
        setSettPdndTestPrivateKey(String(s['pdnd.test.privateKey'] ?? ''));
        setSettPdndProdTokenUrl(String(s['pdnd.prod.tokenUrl'] ?? ''));
        setSettPdndProdAudience(String(s['pdnd.prod.audience'] ?? ''));
        setSettPdndProdClientId(String(s['pdnd.prod.clientId'] ?? ''));
        setSettPdndProdKid(String(s['pdnd.prod.kid'] ?? ''));
        setSettPdndProdPrivateKey(String(s['pdnd.prod.privateKey'] ?? ''));
        setSettInadCheckEnabled(Boolean(s['inad.checkEnabled']));
        setSettPostalPosteTrackingEnabled(s['postalPosteTracking.enabled'] !== false);
        setSettPostalPosteIntervalSeconds(String(s['postalPosteTracking.intervalSeconds'] ?? '15'));
        setSettPostalPosteCooldownMinutes(String(s['postalPosteTracking.cooldownMinutes'] ?? '30'));
        setSettPostalPosteStaleDays(String(s['postalPosteTracking.staleDays'] ?? '30'));
        setSettPostalPosteSendStaleDays(String(s['postalPosteTracking.sendStaleDays'] ?? '15'));
        setSettPostalPosteRecheckDays(String(s['postalPosteTracking.recheckDays'] ?? '1'));
        setSettInadTestPurposeId(String(s['inad.test.purposeId'] ?? ''));
        setSettInadProdPurposeId(String(s['inad.prod.purposeId'] ?? ''));
        setSettRegistroImpreseTestPurposeId(String(s['registroImprese.test.purposeId'] ?? ''));
        setSettRegistroImpreseProdPurposeId(String(s['registroImprese.prod.purposeId'] ?? ''));
        setSettAnprC002PurposeId(String(s['anpr.c002.purposeId'] ?? ''));
        setSettAnprC019PurposeId(String(s['anpr.c019.purposeId'] ?? ''));
        setSettAnprMassivoIdPurposeId(String(s['anpr.massivoId.purposeId'] ?? ''));
        setSettAnprMassivoVitaPurposeId(String(s['anpr.massivoVita.purposeId'] ?? ''));
        setSettAnprTracingUserLocation(String(s['anpr.trackingUserLocation'] ?? 'comunicapa-backend'));
        setSettAnprTracingLoA(String(s['anpr.trackingLoA'] ?? 'https://www.spid.gov.it/SpidL2'));
        setSettProtoProvider(String(s['protocollo.provider'] ?? 'tinn'));
        setSettProtoUrl(String(s['protocollo.baseUrl'] ?? ''));
        setSettProtoCodiceEnte(String(s['protocollo.codiceEnte'] ?? ''));
        setSettProtoUser(String(s['protocollo.username'] ?? ''));
        setSettProtoPass(String(s['protocollo.password'] ?? ''));
        setSettProtoCodiceTitolario(String(s['protocollo.codiceTitolario'] ?? '6022'));
        setSettProtoCodiceAmministrazione(String(s['protocollo.codiceAmministrazione'] ?? '1'));
        setSettProtoUnitaOrganizzativa(String(s['protocollo.unitaOrganizzativa'] ?? '1'));
        setSettProtoMittenteDenominazione(String(s['protocollo.mittenteDenominazione'] ?? ''));
        setSettProtoTimeoutMs(String(s['protocollo.timeoutMs'] ?? '120000'));
        setSettRetentionDays(String(s['retention.maxDays'] ?? '90'));
        setSettEnrichmentRetentionDays(String(s['enrichment.retentionDays'] ?? '30'));
        setSettOidcIssuer(String(s['oidc.issuer'] ?? ''));
        setSettOidcAudience(String(s['oidc.audience'] ?? ''));
        setSettOidcJwksUri(String(s['oidc.jwksUri'] ?? ''));
        setSettOidcClientId(String(s['oidc.clientId'] ?? ''));
        setSettOidcClientSecret(String(s['oidc.clientSecret'] ?? ''));
        setSettOidcLogoutUrl(String(s['oidc.logoutUrl'] ?? ''));
        setSettOidcLegalEntityEnabled(Boolean(s['oidc.legalEntityEnabled']));
        setSettRemoteSignEnabled(Boolean(s['remoteSign.enabled']));
        setSettRemoteSignWsdlUrl(String(s['remoteSign.wsdlUrl'] ?? ''));
        setSettRemoteSignOtpDomain(String(s['remoteSign.otpDomain'] ?? 'firma'));
        setSettRemoteSignTypeHsm(String(s['remoteSign.typeHsm'] ?? 'COSIGN'));
        setSettRemoteSignCertId(String(s['remoteSign.certId'] ?? 'AS0'));
        setSettOidcLegalEntityScope(String(s['oidc.legalEntityScope'] || 'legal_entity'));
        setSettCitizenPublicUrl(String(s['system.citizenPublicUrl'] ?? ''));
    });
  };

  // Settings Save handler
  const buildSettingsPayload = () => ({
    'brand.name': settEntityName,
    'brand.subtitle': settSubtitle,
    'brand.logo': settLogoValue,
    'brand.favicon': settFaviconValue,
    // SMTP and PEC are saved via their own endpoints; App IO via /io-services
    'send.environment': settSendEnvironment,
    'send.test.baseUrl': settSendTestBaseUrl,
    'send.test.apiKey': settSendTestApiKey,
    'send.test.lookupApiKey': settSendTestLookupApiKey,
    'send.test.purposeId': settSendTestPurposeId,
    'send.test.group': settSendTestGroup,
    'send.senderTaxId': settSendSenderTaxId,
    'send.requireSignedAttachments': settSendRequireSignedAttachments,
    'send.entityType': settSendEntityType,
    'send.enabledTaxonomyCodes': JSON.stringify(settSendTaxonomies),
    'notifiche.denominazioneAbbreviations': settDenominazioneAbbreviationsText,
    'send.prod.baseUrl': settSendProdBaseUrl,
    'send.prod.apiKey': settSendProdApiKey,
    'send.prod.lookupApiKey': settSendProdLookupApiKey,
    'send.prod.purposeId': settSendProdPurposeId,
    'send.prod.group': settSendProdGroup,
    'pdnd.test.tokenUrl': settPdndTestTokenUrl,
    'pdnd.test.audience': settPdndTestAudience,
    'pdnd.test.clientId': settPdndTestClientId,
    'pdnd.test.kid': settPdndTestKid,
    'pdnd.test.privateKey': settPdndTestPrivateKey,
    'pdnd.prod.tokenUrl': settPdndProdTokenUrl,
    'pdnd.prod.audience': settPdndProdAudience,
    'pdnd.prod.clientId': settPdndProdClientId,
    'pdnd.prod.kid': settPdndProdKid,
    'pdnd.prod.privateKey': settPdndProdPrivateKey,
    'inad.checkEnabled': settInadCheckEnabled,
    'postalPosteTracking.enabled': settPostalPosteTrackingEnabled,
    'postalPosteTracking.intervalSeconds': Number(settPostalPosteIntervalSeconds) || 15,
    'postalPosteTracking.cooldownMinutes': Number(settPostalPosteCooldownMinutes) || 30,
    'postalPosteTracking.staleDays': Number(settPostalPosteStaleDays) || 30,
    'postalPosteTracking.sendStaleDays': Number(settPostalPosteSendStaleDays) || 15,
    'postalPosteTracking.recheckDays': Number(settPostalPosteRecheckDays) || 1,
    'inad.test.purposeId': settInadTestPurposeId,
    'inad.prod.purposeId': settInadProdPurposeId,
    'registroImprese.test.purposeId': settRegistroImpreseTestPurposeId,
    'registroImprese.prod.purposeId': settRegistroImpreseProdPurposeId,
    'anpr.c002.purposeId': settAnprC002PurposeId,
    'anpr.c019.purposeId': settAnprC019PurposeId,
    'anpr.massivoId.purposeId': settAnprMassivoIdPurposeId,
    'anpr.massivoVita.purposeId': settAnprMassivoVitaPurposeId,
    'anpr.trackingUserLocation': settAnprTracingUserLocation,
    'anpr.trackingLoA': settAnprTracingLoA,
    'protocollo.provider': settProtoProvider,
    'protocollo.baseUrl': settProtoUrl,
    'protocollo.codiceEnte': settProtoCodiceEnte,
    'protocollo.username': settProtoUser,
    'protocollo.password': settProtoPass,
    'protocollo.codiceTitolario': settProtoCodiceTitolario,
    'protocollo.codiceAmministrazione': settProtoCodiceAmministrazione,
    'protocollo.unitaOrganizzativa': settProtoUnitaOrganizzativa,
    'protocollo.mittenteDenominazione': settProtoMittenteDenominazione,
    'protocollo.timeoutMs': Number(settProtoTimeoutMs) || 120000,
    'retention.maxDays': Number(settRetentionDays) || 90,
    'enrichment.retentionDays': Number(settEnrichmentRetentionDays) || 30,
    'oidc.issuer': settOidcIssuer,
    'oidc.audience': settOidcAudience,
    'oidc.jwksUri': settOidcJwksUri,
    'oidc.clientId': settOidcClientId,
    'oidc.clientSecret': settOidcClientSecret,
    'oidc.logoutUrl': settOidcLogoutUrl,
    'oidc.legalEntityEnabled': settOidcLegalEntityEnabled,
    'remoteSign.enabled': settRemoteSignEnabled,
    'remoteSign.wsdlUrl': settRemoteSignWsdlUrl.trim() || 'https://arss.arubapec.it/ArubaSignService/ArubaSignService?wsdl',
    'remoteSign.otpDomain': settRemoteSignOtpDomain.trim() || 'firma',
    'remoteSign.typeHsm': settRemoteSignTypeHsm.trim() || 'COSIGN',
    'remoteSign.certId': settRemoteSignCertId.trim() || 'AS0',
    'oidc.legalEntityScope': settOidcLegalEntityScope.trim() || 'legal_entity',
  });

  const fetchEngines = async () => {
    if (!token) return;
    setLoadingEngines(true);
    setEnginesError(null);
    try {
      const res = await apiFetch(`/engines`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setEngines(data.engines || []);
      const stageRes = await apiFetch(`/engines/send/stage-counts`);
      if (stageRes.ok) setSendStageCounts(await stageRes.json());
    } catch (err) {
      setEnginesError(`Errore nel caricamento dei motori: ${errorMessage(err)}`);
    } finally {
      setLoadingEngines(false);
    }
  };

  const fetchPostalAuthorizedUsers = async () => {
    if (!token || role !== 'admin') return;
    try {
      const res = await apiFetch(`/postal-authorized-users`);
      if (res.ok) {
        const data = await res.json();
        setPostalAuthorizedUsers(data.users || []);
      }
    } catch (err) {
      if (!(err instanceof ApiAuthError)) console.error("Errore caricamento postal-authorized-users:", err);
    }
  };

  return {
    settEntityName, setSettEntityName, settSubtitle, setSettSubtitle, settLogoValue, setSettLogoValue,
    settFaviconValue, setSettFaviconValue, editingMailConfig, setEditingMailConfig, mailConfigTestTo,
    setMailConfigTestTo, mailConfigBusyId, setMailConfigBusyId, mailConfigMsg, setMailConfigMsg, newSvcNome,
    setNewSvcNome, newSvcIdService, setNewSvcIdService, newSvcDesc, setNewSvcDesc, newSvcApiKeyPrimaria,
    setNewSvcApiKeyPrimaria, newSvcApiKeySecondaria, setNewSvcApiKeySecondaria, newSvcCodiceCatalogo,
    setNewSvcCodiceCatalogo, newSvcIsDefault, setNewSvcIsDefault, showNewSvcForm, setShowNewSvcForm,
    ioTestCf, setIoTestCf, ioTestBusyId, setIoTestBusyId, ioTestMsg, setIoTestMsg, editingIoService,
    setEditingIoService, settSendEnvironment, setSettSendEnvironment, settAddTaxonomyCode, setSettAddTaxonomyCode, settSendTestBaseUrl,
    setSettSendTestBaseUrl, settSendTestApiKey, setSettSendTestApiKey, settSendTestLookupApiKey,
    setSettSendTestLookupApiKey, settSendTestPurposeId, setSettSendTestPurposeId, settSendTestGroup,
    setSettSendTestGroup, settSendSenderTaxId, setSettSendSenderTaxId, settSendRequireSignedAttachments,
    setSettSendRequireSignedAttachments, settSendTaxonomies, setSettSendTaxonomies,
    settDenominazioneAbbreviationsText, setSettDenominazioneAbbreviationsText,
    settDenominazioneAbbreviationsError, setSettDenominazioneAbbreviationsError, settSendEntityType,
    setSettSendEntityType, settSendProdBaseUrl, setSettSendProdBaseUrl, settSendProdApiKey,
    setSettSendProdApiKey, settSendProdLookupApiKey, setSettSendProdLookupApiKey, settSendProdPurposeId,
    setSettSendProdPurposeId, settSendProdGroup, setSettSendProdGroup, settSendTesting, setSettSendTesting,
    settSendTestResult, setSettSendTestResult, settSendGroups, setSettSendGroups, settSendGroupsLoading,
    setSettSendGroupsLoading, settSendGroupsError, setSettSendGroupsError, editingPostalProvider,
    setEditingPostalProvider, postalProviderBusyId, setPostalProviderBusyId, postalProviderMsg,
    setPostalProviderMsg, postalAuthorizedUsers, setPostalAuthorizedUsers, postalAuthorizedUserMsg,
    setPostalAuthorizedUserMsg, postalAuthorizedUserBusy, setPostalAuthorizedUserBusy,
    newPostalAuthorizedUsername, setNewPostalAuthorizedUsername, externalClients, setExternalClients,
    externalClientsLoading, setExternalClientsLoading, externalClientBusyId, setExternalClientBusyId,
    externalClientMsg, setExternalClientMsg, newExternalClientName, setNewExternalClientName, revealedApiKey,
    setRevealedApiKey, settPdndTestTokenUrl, setSettPdndTestTokenUrl, settPdndTestAudience,
    setSettPdndTestAudience, settPdndTestClientId, setSettPdndTestClientId, settPdndTestKid,
    setSettPdndTestKid, settPdndTestPrivateKey, setSettPdndTestPrivateKey, settPdndProdTokenUrl,
    setSettPdndProdTokenUrl, settPdndProdAudience, setSettPdndProdAudience, settPdndProdClientId,
    setSettPdndProdClientId, settPdndProdKid, setSettPdndProdKid, settPdndProdPrivateKey,
    setSettPdndProdPrivateKey, settPdndGeneratingKey, setSettPdndGeneratingKey, settPdndGeneratedPubKey,
    setSettPdndGeneratedPubKey, settPdndTesting, setSettPdndTesting, settPdndTestResult,
    setSettPdndTestResult, settInadCheckEnabled, setSettInadCheckEnabled, settPostalPosteTrackingEnabled,
    setSettPostalPosteTrackingEnabled, settPostalPosteIntervalSeconds, setSettPostalPosteIntervalSeconds,
    settPostalPosteCooldownMinutes, setSettPostalPosteCooldownMinutes, settPostalPosteStaleDays,
    setSettPostalPosteStaleDays, settPostalPosteSendStaleDays, setSettPostalPosteSendStaleDays, settPostalPosteRecheckDays, setSettPostalPosteRecheckDays,
    settInadTestPurposeId, setSettInadTestPurposeId, settInadProdPurposeId, setSettInadProdPurposeId,
    settInadTesting, setSettInadTesting, settInadTestResult, setSettInadTestResult, settInadExtractCf,
    setSettInadExtractCf, settInadExtracting, setSettInadExtracting, settInadExtractResult,
    setSettInadExtractResult, settRegistroImpreseTestPurposeId, setSettRegistroImpreseTestPurposeId,
    settRegistroImpreseProdPurposeId, setSettRegistroImpreseProdPurposeId, settAnprC002PurposeId,
    setSettAnprC002PurposeId, settAnprC019PurposeId, setSettAnprC019PurposeId, settAnprMassivoIdPurposeId,
    setSettAnprMassivoIdPurposeId, settAnprMassivoVitaPurposeId, setSettAnprMassivoVitaPurposeId,
    settAnprTracingUserLocation, setSettAnprTracingUserLocation, settAnprTracingLoA, setSettAnprTracingLoA,
    settAnprTesting, setSettAnprTesting, settAnprTestResult, setSettAnprTestResult,
    settRegistroImpreseTesting, setSettRegistroImpreseTesting, settRegistroImpreseTestResult,
    setSettRegistroImpreseTestResult, settRegistroImpreseDettaglioPiva, setSettRegistroImpreseDettaglioPiva,
    settRegistroImpreseDettaglioLoading, setSettRegistroImpreseDettaglioLoading,
    settRegistroImpreseDettaglioResult, setSettRegistroImpreseDettaglioResult, settRetentionDays,
    setSettRetentionDays, settEnrichmentRetentionDays, setSettEnrichmentRetentionDays, settOidcIssuer,
    setSettOidcIssuer, settOidcAudience, setSettOidcAudience, settOidcJwksUri, setSettOidcJwksUri,
    settOidcClientId, setSettOidcClientId, settOidcClientSecret, setSettOidcClientSecret, settOidcLogoutUrl,
    setSettOidcLogoutUrl, settOidcLegalEntityEnabled, setSettOidcLegalEntityEnabled, settRemoteSignEnabled,
    setSettRemoteSignEnabled, settRemoteSignWsdlUrl, setSettRemoteSignWsdlUrl, settRemoteSignOtpDomain,
    setSettRemoteSignOtpDomain, settRemoteSignTypeHsm, setSettRemoteSignTypeHsm, settRemoteSignCertId,
    setSettRemoteSignCertId, remoteSignTestOpen, setRemoteSignTestOpen, settOidcLegalEntityScope,
    setSettOidcLegalEntityScope, settCitizenPublicUrl, setSettCitizenPublicUrl, settProtoProvider,
    setSettProtoProvider, settProtoUrl, setSettProtoUrl, settProtoCodiceEnte, setSettProtoCodiceEnte,
    settProtoUser, setSettProtoUser, settProtoPass, setSettProtoPass, settProtoCodiceTitolario,
    setSettProtoCodiceTitolario, settProtoCodiceAmministrazione, setSettProtoCodiceAmministrazione,
    settProtoUnitaOrganizzativa, setSettProtoUnitaOrganizzativa, settProtoMittenteDenominazione,
    setSettProtoMittenteDenominazione, settProtoTimeoutMs, setSettProtoTimeoutMs, engines, setEngines,
    sendStageCounts, setSendStageCounts, posteQueueHealth, setPosteQueueHealth, postalQueueHealth,
    setPostalQueueHealth, loadingEngines, setLoadingEngines, enginesError, setEnginesError,
    engineJobsChannel, setEngineJobsChannel, engineJobsStatus, setEngineJobsStatus, engineJobs,
    setEngineJobs, expandedJobLogs, setExpandedJobLogs, loadingJobLogs, setLoadingJobLogs,
    fetchSettings, buildSettingsPayload, fetchEngines,
    fetchPostalAuthorizedUsers,
  };
}

export type SettingsStore = ReturnType<typeof useSettingsStore>;
