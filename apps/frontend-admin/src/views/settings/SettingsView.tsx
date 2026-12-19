import React, { useEffect, useRef } from 'react';
import { SearchableSelect } from '../../components/SearchableSelect';
import { ActionButton } from '../../components/ui/ActionButton';
import { ConfirmButton } from '../../components/ui/ConfirmButton';
import { IconSwap } from '../../components/ui/IconSwap';
import { useCopied } from '../../components/ui/use-copied';
import { useBottomBarOffset } from '../../components/ui/use-bottom-bar-offset';
import { useSlidingIndicator } from '../../lib/use-sliding-indicator';
import { ActionError } from '../../action-error';
import { RemoteSignModal } from '../../components/signature/RemoteSignModal';
import { SEND_ENTITY_TYPES, SEND_TAXONOMY_CATALOG } from '@comunicapa/shared-types';
import { MapPin, Settings2, CheckCircle2, AlertTriangle, Building2, Check, Copy, Save, Info, Lock, Contact, Key, Star, PenLine } from 'lucide-react';
import { EMBEDDED_LOGOS, getChannelMeta } from '../../data/channels';
import { settingsTabOf, type SettingsTab } from '../../routes';
import { errorMessage } from '../../error-message';
import { ApiAuthError } from '../../api';
import type { AnprPurposeKey } from '../../stores/settings';
import { useApp } from '../../app-context';
import { AppIoTab } from './AppIoTab';
import { ExternalClientsTab } from './ExternalClientsTab';
import { MailConfigTab } from './MailConfigTab';
import { MotoriTab } from './MotoriTab';
import { PostalProvidersTab } from './PostalProvidersTab';

/** Schede rese fuori dalla form di Impostazioni: niente barra "Salva Impostazioni". */
const TABS_OUTSIDE_SETTINGS_FORM: ReadonlySet<SettingsTab> = new Set<SettingsTab>(['smtp', 'pec', 'app-io', 'motori']);

// ---------------------------------------------------------------------------
// Definizione centralizzata delle voci di navigazione della pagina Impostazioni.
// Le voci canale leggono icona, logo e label direttamente da CHANNELS_REGISTRY.
// ---------------------------------------------------------------------------
type SettingsNavSection = { section: string };
type SettingsNavItem = {
  tab: SettingsTab;
  channelKey?: string;           // se presente, icona/label/logo vengono dal registry
  icon?: React.ComponentType<{ className?: string; size?: number; style?: React.CSSProperties }>;
  label?: string;
  logoSrc?: string;
  logoHeight?: number;
  onClick?: () => void;          // azione extra oltre al cambio di tab
};
const _sm = getChannelMeta;
const SETTINGS_NAV: Array<SettingsNavSection | SettingsNavItem> = [
  // ── Server di posta ────────────────────────────────────────────────────
  { tab: 'smtp',             channelKey: 'EMAIL',          icon: _sm('EMAIL').icon,          label: `${_sm('EMAIL').label} Server` },
  { tab: 'pec',              channelKey: 'PEC',            icon: _sm('PEC').icon,            label: `${_sm('PEC').label} Server` },
  // ── Integrazioni API ───────────────────────────────────────────────────
  { section: 'Integrazioni API' },
  { tab: 'app-io',           channelKey: 'APP_IO',         logoSrc: EMBEDDED_LOGOS.APP_IO,  label: _sm('APP_IO').label,   logoHeight: 16 },
  { tab: 'pdnd',             icon: Key,                    label: 'Client PDND' },
  { tab: 'send',             channelKey: 'SEND',           logoSrc: EMBEDDED_LOGOS.SEND,    label: _sm('SEND').label,     logoHeight: 12 },
  { tab: 'inad',             channelKey: 'INAD',           logoSrc: EMBEDDED_LOGOS.INAD,    label: _sm('INAD').label,     logoHeight: 16 },
  { tab: 'anpr',             icon: MapPin,                 label: 'ANPR (C002/C019)' },
  { tab: 'protocollo',       channelKey: 'PROTOCOLLAZIONE', icon: _sm('PROTOCOLLAZIONE').icon, label: _sm('PROTOCOLLAZIONE').label },
  { tab: 'postalizzazione',  channelKey: 'POSTAL',          icon: _sm('POSTAL').icon,          label: _sm('POSTAL').label },
  { tab: 'firma-remota',     icon: PenLine,                 label: 'Firma remota (Aruba)' },
  { tab: 'external-api',     icon: Lock,                    label: 'API Esterne' },
  // ── Sicurezza ──────────────────────────────────────────────────────────
  { section: 'Sicurezza' },
  { tab: 'oidc',             icon: Contact,                label: 'SPID / CIE (OIDC)' },
  // ── Sistema ────────────────────────────────────────────────────────────
  { section: 'Sistema' },
  { tab: 'motori',           icon: Settings2,              label: 'Motori di Invio' },
];

/**
 * Impostazioni (solo admin). Moduli ed esiti vivono in `settings` (store in
 * App): una modifica non salvata resta all'uscita dalla vista. La scheda
 * attiva viene sempre dalla route.
 */
export function SettingsView() {
  const { apiFetch, route, navigate, backendStatus, config, settings } = useApp();
  const {
    settEntityName, setSettEntityName, settSubtitle, setSettSubtitle, settLogoValue, setSettLogoValue,
    settFaviconValue, setSettFaviconValue, setEditingMailConfig, settSendEnvironment, setSettSendEnvironment,
    settSendTestBaseUrl, setSettSendTestBaseUrl, settSendTestApiKey, setSettSendTestApiKey,
    settSendTestLookupApiKey, setSettSendTestLookupApiKey, settSendTestPurposeId, setSettSendTestPurposeId,
    settSendTestGroup, setSettSendTestGroup, settSendSenderTaxId, setSettSendSenderTaxId,
    settSendRequireSignedAttachments, setSettSendRequireSignedAttachments, settSendTaxonomies,
    setSettSendTaxonomies, settDenominazioneAbbreviationsText, setSettDenominazioneAbbreviationsText,
    settDenominazioneAbbreviationsError, setSettDenominazioneAbbreviationsError, settSendEntityType,
    setSettSendEntityType, settSendProdBaseUrl, setSettSendProdBaseUrl, settSendProdApiKey,
    setSettSendProdApiKey, settSendProdLookupApiKey, setSettSendProdLookupApiKey, settSendProdPurposeId,
    setSettSendProdPurposeId, settSendProdGroup, setSettSendProdGroup, settSendTesting, setSettSendTesting,
    settSendTestResult, setSettSendTestResult, settSendGroups, setSettSendGroups, settSendGroupsLoading,
    setSettSendGroupsLoading, settSendGroupsError, setSettSendGroupsError, settPdndTestTokenUrl,
    setSettPdndTestTokenUrl, settPdndTestAudience, setSettPdndTestAudience, settPdndTestClientId,
    setSettPdndTestClientId, settPdndTestKid, setSettPdndTestKid, settPdndTestPrivateKey,
    setSettPdndTestPrivateKey, settPdndProdTokenUrl, setSettPdndProdTokenUrl, settPdndProdAudience,
    setSettPdndProdAudience, settPdndProdClientId, setSettPdndProdClientId, settPdndProdKid,
    setSettPdndProdKid, settPdndProdPrivateKey, setSettPdndProdPrivateKey, settPdndGeneratingKey,
    setSettPdndGeneratingKey, settPdndGeneratedPubKey, setSettPdndGeneratedPubKey, settPdndTesting,
    setSettPdndTesting, settPdndTestResult, setSettPdndTestResult, settInadCheckEnabled,
    setSettInadCheckEnabled, settInadTestPurposeId, setSettInadTestPurposeId, settInadProdPurposeId,
    setSettInadProdPurposeId, settInadTesting, setSettInadTesting, settInadTestResult, setSettInadTestResult,
    settInadExtractCf, setSettInadExtractCf, settInadExtracting, setSettInadExtracting,
    settInadExtractResult, setSettInadExtractResult, settRegistroImpreseTestPurposeId,
    setSettRegistroImpreseTestPurposeId, settRegistroImpreseProdPurposeId,
    setSettRegistroImpreseProdPurposeId, settAnprC002PurposeId, setSettAnprC002PurposeId,
    settAnprC019PurposeId, setSettAnprC019PurposeId, settAnprMassivoIdPurposeId,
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
    setSettOidcLegalEntityScope, settCitizenPublicUrl, settProtoProvider, setSettProtoProvider, settProtoUrl,
    setSettProtoUrl, settProtoCodiceEnte, setSettProtoCodiceEnte, settProtoUser, setSettProtoUser,
    settProtoPass, setSettProtoPass, settProtoCodiceTitolario, setSettProtoCodiceTitolario,
    settProtoCodiceAmministrazione, setSettProtoCodiceAmministrazione, settProtoUnitaOrganizzativa,
    setSettProtoUnitaOrganizzativa, settProtoMittenteDenominazione, setSettProtoMittenteDenominazione,
    settingsSavedMessage, setSettingsSavedMessage, buildSettingsPayload, fetchEngines,
    settAddTaxonomyCode, setSettAddTaxonomyCode,
  } = settings;

  // Scheda dall'indirizzo (/impostazioni/:tab).
  const activeSettingsTab = settingsTabOf(route);
  // Voce attiva con indicatore che scivola; barra "Salva impostazioni" fissa in fondo
  // (gli avvisi nell'angolo salgono sopra di lei); conferma visiva della copia.
  const { hostRef: navHostRef, indicatorRef: navIndRef } = useSlidingIndicator<HTMLElement>(activeSettingsTab, ':scope > .nav-link.active');
  const saveBarRef = useRef<HTMLDivElement>(null);
  useBottomBarOffset(saveBarRef);
  const copied = useCopied();
  const selectSettingsTab = (tab: SettingsTab): void => {
    if (tab === activeSettingsTab) {
      // Stesso tab: la route non cambia, si ripetono gli effetti del clic.
      if (tab === 'smtp' || tab === 'pec') setEditingMailConfig(null);
      if (tab === 'motori') fetchEngines();
      return;
    }
    navigate({ view: 'impostazioni', settingsTab: tab === 'personalizzazione' ? null : tab }, { origin: 'auto', intent: 'redirect' });
  };

  // Ingresso in un tab (clic, indirizzo, Indietro/Avanti): gli effetti che
  // prima stavano nel clic — form mail chiuso per SMTP/PEC.
  useEffect(() => {
    if (activeSettingsTab === 'smtp' || activeSettingsTab === 'pec') setEditingMailConfig(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setter stabile dello store
  }, [activeSettingsTab]);

  const downloadTextFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'application/x-pem-file' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPdndPublicKey = async (env: 'test' | 'prod') => {
    try {
      const res = await apiFetch(`/settings/pdnd/${env}/public-key`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Errore durante il recupero della chiave pubblica.');
      }
      const data = await res.json();
      downloadTextFile(`pdnd-${env}-public.pem`, data.publicKey);
    } catch (err) {
      // Rifiuta: il bottone trema e l'avviso mostra lo stesso testo (sessione scaduta: silenzio)
      if (err instanceof ApiAuthError) throw err;
      throw new ActionError(errorMessage(err));
    }
  };

  const handleExportPdndPrivateKey = async (env: 'test' | 'prod') => {
    try {
      const res = await apiFetch(`/settings/pdnd/${env}/private-key`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Errore durante il recupero della chiave privata.');
      }
      const data = await res.json();
      downloadTextFile(`pdnd-${env}-private.pem`, data.privateKey);
    } catch (err) {
      if (err instanceof ApiAuthError) throw err;
      throw new ActionError(errorMessage(err));
    }
  };

  const handleImportPdndPrivateKeyFile = (env: 'test' | 'prod', file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '').trim();
      if (env === 'test') setSettPdndTestPrivateKey(content);
      else setSettPdndProdPrivateKey(content);
      setSettPdndGeneratedPubKey(null);
    };
    reader.readAsText(file);
  };

  const handleGeneratePdndKeypair = async (env: 'test' | 'prod') => {
    setSettPdndGeneratingKey(env);
    setSettPdndGeneratedPubKey(null);
    try {
      const res = await apiFetch(`/settings/pdnd/${env}/generate-keypair`, { method: 'POST' });
      if (!res.ok) throw new Error('Errore durante la generazione della coppia di chiavi.');
      const data = await res.json();
      setSettPdndGeneratedPubKey({ env, pem: data.publicKey });
      if (env === 'test') setSettPdndTestPrivateKey('••••••••');
      else setSettPdndProdPrivateKey('••••••••');
    } catch (err) {
      if (err instanceof ApiAuthError) throw err;
      throw new ActionError(errorMessage(err));
    } finally {
      setSettPdndGeneratingKey(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const parsed: unknown = JSON.parse(settDenominazioneAbbreviationsText || '[]');
      if (!Array.isArray(parsed)) {
        throw new Error('non è un array');
      }
      for (const entry of parsed) {
        if (
          !entry ||
          typeof entry !== 'object' ||
          typeof (entry as { pattern?: unknown }).pattern !== 'string' ||
          (entry as { pattern: string }).pattern.length === 0 ||
          typeof (entry as { replacement?: unknown }).replacement !== 'string'
        ) {
          throw new Error('voce malformata');
        }
      }
      setSettDenominazioneAbbreviationsError('');
    } catch {
      setSettDenominazioneAbbreviationsError(
        'Formato non valido nella tabella abbreviazioni denominazione — deve essere un array di oggetti { pattern, replacement } con pattern non vuoto, correggi prima di salvare.',
      );
      return;
    }
    try {
      const res = await apiFetch('/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: buildSettingsPayload() }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { message?: string };
        setSettingsSavedMessage({ text: `Errore salvataggio: ${err.message ?? res.status}`, error: true });
      } else {
        setSettingsSavedMessage({ text: 'Impostazioni salvate con successo!', error: false });
        void config.reloadSettings();
      }
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      setSettingsSavedMessage({ text: 'Errore di rete durante il salvataggio.', error: true });
    }
    setTimeout(() => setSettingsSavedMessage(null), 3000);
  };

  const runPdndTest = async (
    endpoint: string,
    env: 'test' | 'prod',
    setTesting: (v: 'test' | 'prod' | null) => void,
    setResult: (v: { env: 'test' | 'prod'; ok: boolean; message: string } | null) => void,
  ) => {
    setTesting(env);
    setResult(null);
    try {
      // Salva prima le impostazioni correnti: il test legge le credenziali dal DB.
      const saveRes = await apiFetch('/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: buildSettingsPayload() }),
      });
      if (!saveRes.ok) {
        const err = (await saveRes.json()) as { message?: string };
        setResult({ env, ok: false, message: `Errore salvataggio: ${err.message ?? saveRes.status}` });
        return;
      }
      void config.reloadSettings();

      const res = await apiFetch(endpoint, { method: 'POST' });
      const data = await res.json() as { success: boolean; message: string };
      setResult({ env, ok: data.success, message: data.message });
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      setResult({ env, ok: false, message: errorMessage(err, 'Errore di rete durante il test.') });
    } finally {
      setTesting(null);
    }
  };

  const handleValidatePdndClient = (env: 'test' | 'prod') =>
    runPdndTest(`/settings/pdnd/${env}/validate-client`, env, setSettPdndTesting, setSettPdndTestResult);

  const handleTestSendConnection = (env: 'test' | 'prod') =>
    runPdndTest(`/settings/send/${env}/test-connection`, env, setSettSendTesting, setSettSendTestResult);

  const handleLoadSendGroups = async (env: 'test' | 'prod') => {
    setSettSendGroupsLoading(env);
    setSettSendGroupsError(prev => ({ ...prev, [env]: null }));
    try {
      // Salva prima le impostazioni correnti: l'endpoint legge baseUrl/apiKey dal DB.
      const saveRes = await apiFetch('/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: buildSettingsPayload() }),
      });
      if (!saveRes.ok) {
        const err = (await saveRes.json()) as { message?: string };
        setSettSendGroupsError(prev => ({ ...prev, [env]: `Errore salvataggio: ${err.message ?? saveRes.status}` }));
        return;
      }
      void config.reloadSettings();
      const res = await apiFetch(`/settings/send/${env}/groups`);
      const data = await res.json() as { groups: Array<{ id: string; name: string; description: string }>; error?: string };
      setSettSendGroups(prev => ({ ...prev, [env]: data.groups }));
      if (data.error) setSettSendGroupsError(prev => ({ ...prev, [env]: data.error! }));
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      setSettSendGroupsError(prev => ({ ...prev, [env]: errorMessage(err, 'Errore di rete durante il caricamento dei gruppi.') }));
    } finally {
      setSettSendGroupsLoading(null);
    }
  };

  const handleTestInadConnection = (env: 'test' | 'prod') =>
    runPdndTest(`/settings/inad/${env}/test-connection`, env, setSettInadTesting, setSettInadTestResult);

  const handleTestAnprConnection = async (key: AnprPurposeKey) => {
    setSettAnprTesting(key);
    setSettAnprTestResult(null);
    try {
      const saveRes = await apiFetch('/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: buildSettingsPayload() }),
      });
      if (!saveRes.ok) {
        const err = (await saveRes.json()) as { message?: string };
        setSettAnprTestResult({ key, ok: false, message: `Errore salvataggio: ${err.message ?? saveRes.status}` });
        return;
      }
      void config.reloadSettings();
      const res = await apiFetch(`/settings/anpr/${key}/test-connection`, { method: 'POST' });
      const data = (await res.json()) as { success: boolean; message: string };
      setSettAnprTestResult({ key, ok: data.success, message: data.message });
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      setSettAnprTestResult({ key, ok: false, message: errorMessage(err, 'Errore di rete durante il test.') });
    } finally {
      setSettAnprTesting(null);
    }
  };

  const handleExtractInad = async () => {
    if (!settInadExtractCf.trim()) return;
    setSettInadExtracting(true);
    setSettInadExtractResult(null);
    try {
      const res = await apiFetch('/settings/inad/prod/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codiceFiscale: settInadExtractCf.trim() }),
      });
      const data = await res.json();
      setSettInadExtractResult(data);
    } catch (error) {
      if (error instanceof ApiAuthError) return;
      setSettInadExtractResult({ success: false, message: errorMessage(error, 'Errore di rete') });
    } finally {
      setSettInadExtracting(false);
    }
  };


  const handleTestRegistroImpreseConnection = (env: 'test' | 'prod') =>
    runPdndTest(`/settings/registro-imprese/${env}/test-connection`, env, setSettRegistroImpreseTesting, setSettRegistroImpreseTestResult);

  const handleTestRegistroImpreseDettaglio = async () => {
    if (!settRegistroImpreseDettaglioPiva.trim()) return;
    setSettRegistroImpreseDettaglioLoading(true);
    setSettRegistroImpreseDettaglioResult(null);
    try {
      const res = await apiFetch('/settings/registro-imprese/prod/dettaglio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partitaIva: settRegistroImpreseDettaglioPiva.trim() }),
      });
      const data = await res.json();
      setSettRegistroImpreseDettaglioResult(data);
    } catch (error) {
      if (error instanceof ApiAuthError) return;
      setSettRegistroImpreseDettaglioResult({ success: false, message: errorMessage(error, 'Errore di rete') });
    } finally {
      setSettRegistroImpreseDettaglioLoading(false);
    }
  };

  const handleUploadBranding = async (kind: 'logo' | 'favicon', file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await apiFetch(`/settings/branding/${kind}`, {
      method: 'POST',
      body: form,
    });
    if (res.ok) {
      // Allinea il campo URL/filename al file appena caricato, così un
      // successivo "Salva impostazioni" non sovrascrive l'upload
      const { filename } = (await res.json()) as { filename: string };
      if (kind === 'logo') setSettLogoValue(filename);
      else setSettFaviconValue(filename);
    }
    setSettingsSavedMessage(res.ok
      ? { text: `${kind === 'logo' ? 'Logo' : 'Favicon'} caricato.`, error: false }
      : { text: 'Errore upload.', error: true });
    setTimeout(() => setSettingsSavedMessage(null), 3000);
  };

  return (
    <div>
      {backendStatus === 'offline' && (
        <div className="alert alert-danger d-flex align-items-center gap-2 mb-3">
          <AlertTriangle size={16} />
          <strong>Backend non raggiungibile</strong> — le impostazioni mostrate potrebbero non essere aggiornate. Si ricaricano automaticamente appena la connessione torna disponibile.
        </div>
      )}
      {settingsSavedMessage && (
        <div className={`alert ${settingsSavedMessage.error ? 'alert-danger' : 'alert-success'} d-flex align-items-center gap-2 mb-3`} style={{ position: 'fixed', top: '70px', right: '20px', zIndex: 2000, boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}>
          {settingsSavedMessage.error ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          <strong>{settingsSavedMessage.text}</strong>
        </div>
      )}

      <div className="row g-3">
        <div className="col-lg-3">
          <nav ref={navHostRef} className="nav imp-nav slide-host flex-column border rounded bg-white" aria-label="Sezioni impostazioni">
            {/* Personalizzazione — voce fissa non canale */}
            <span className="imp-section-title">Generale</span>
            <button
              type="button"
              className={`nav-link border-0 text-start bg-transparent d-flex align-items-center gap-2 ${activeSettingsTab === 'personalizzazione' ? 'active' : ''}`}
              onClick={() => selectSettingsTab('personalizzazione')}
            >
              <Building2 size={16} style={{ flexShrink: 0 }} />
              <span>Personalizzazione</span>
            </button>

            {/* Tutte le altre voci — guidate da SETTINGS_NAV */}
            {SETTINGS_NAV.map((item, idx) => {
              if ('section' in item) {
                return <span key={`sec-${idx}`} className="imp-section-title">{item.section}</span>;
              }
              const isActive = activeSettingsTab === item.tab;
              const handleClick = () => selectSettingsTab(item.tab);
              const Icon = item.icon;
              return (
                <button
                  key={item.tab}
                  type="button"
                  className={`nav-link border-0 text-start bg-transparent d-flex align-items-center gap-2 ${isActive ? 'active' : ''}`}
                  onClick={handleClick}
                >
                  {item.logoSrc ? (
                    <img src={item.logoSrc} alt={item.label} style={{ height: item.logoHeight ?? 16, width: 'auto', flexShrink: 0 }} />
                  ) : Icon ? (
                    <Icon size={16} style={{ flexShrink: 0 }} />
                  ) : null}
                  <span>{item.label}</span>
                </button>
              );
            })}
            <span ref={navIndRef} className="slide-ind" aria-hidden="true" />
          </nav>

        </div>

        <div className="col-lg-9">
          <div className="card shadow-sm bg-white">
            <div className="card-header bg-white py-3 border-bottom">
              <h3 className="h6 mb-0 fw-bold text-dark">
                {activeSettingsTab === 'personalizzazione' && 'Personalizzazione dell\'Ente'}
                {activeSettingsTab === 'smtp' && 'Mail Server (SMTP) - Configurazione'}
                {activeSettingsTab === 'pec' && 'PEC Server - Configurazione'}
                {activeSettingsTab === 'app-io' && 'Configurazione Servizi App IO'}
                {activeSettingsTab === 'pdnd' && 'Client PDND (Piattaforma Digitale Nazionale Dati)'}
                {activeSettingsTab === 'send' && 'Integrazione SEND (Digital Delivery)'}
                {activeSettingsTab === 'inad' && 'Integrazione INAD (Indice Nazionale Domicili Digitali)'}
                {activeSettingsTab === 'anpr' && 'Integrazione ANPR (C002 - Comunicazione, C019 - Esistenza in Vita)'}
                {activeSettingsTab === 'protocollo' && 'Connettore Protocollo Informatico'}
                {activeSettingsTab === 'postalizzazione' && 'Postalizzazione Cartacea Istituzionale'}
                {activeSettingsTab === 'external-api' && 'API Esterne — Caricamento Puntuale'}
                {activeSettingsTab === 'firma-remota' && 'Firma remota Aruba - Firma allegati SEND'}
                {activeSettingsTab === 'oidc' && 'SPID / CIE (OIDC) - Autenticazione Cittadini'}
                {activeSettingsTab === 'motori' && 'Motori di Invio — Stato Code BullMQ'}
              </h3>
            </div>
            <div className="card-body p-4">
              <form onSubmit={handleSaveSettings}>
                
                {/* TAB: PERSONALIZZAZIONE */}
                {activeSettingsTab === 'personalizzazione' && (
                  <div>
                    <div className="mb-3">
                      <label className="form-label small fw-bold text-dark" htmlFor="entity_name">Nome dell'Amministrazione Pubblica</label>
                      <input
                        type="text"
                        id="entity_name"
                        className="form-control form-control-sm"
                        value={settEntityName}
                        onChange={(e) => setSettEntityName(e.target.value)}
                        required
                      />
                      <div className="form-text small text-muted">Verrà mostrato nell'intestazione visiva dei portali e nei PDF generati.</div>
                    </div>
                    <div className="mb-3">
                      <label className="form-label small fw-semibold text-muted" htmlFor="sett_sub">Sottotitolo Hub</label>
                      <input
                        type="text"
                        id="sett_sub"
                        className="form-control form-control-sm"
                        value={settSubtitle}
                        onChange={(e) => setSettSubtitle(e.target.value)}
                      />
                    </div>
                    <div className="mb-3">
                      <label className="form-label">Logo ente (PNG/JPG/SVG, max 2 MB)</label>
                      <input type="file" className="form-control" accept="image/png,image/jpeg,image/svg+xml"
                        onChange={(e) => e.target.files?.[0] && handleUploadBranding('logo', e.target.files[0])} />
                      <input
                        type="text"
                        className="form-control form-control-sm mt-2"
                        placeholder="…oppure URL esterno, es. https://cdn.ente.it/logo.png"
                        value={settLogoValue}
                        onChange={(e) => setSettLogoValue(e.target.value)}
                      />
                      <div className="form-text small text-muted">In alternativa all'upload puoi indicare un URL https:// (salva con "Salva impostazioni").</div>
                    </div>
                    <div className="mb-3">
                      <label className="form-label">Favicon portale cittadini (ICO/PNG/SVG, max 2 MB)</label>
                      <input type="file" className="form-control" accept="image/x-icon,image/png,image/svg+xml"
                        onChange={(e) => e.target.files?.[0] && handleUploadBranding('favicon', e.target.files[0])} />
                      <input
                        type="text"
                        className="form-control form-control-sm mt-2"
                        placeholder="…oppure URL esterno, es. https://cdn.ente.it/favicon.ico"
                        value={settFaviconValue}
                        onChange={(e) => setSettFaviconValue(e.target.value)}
                      />
                      <div className="form-text small text-muted">Usata solo nel portale cittadini; il backoffice mantiene l'icona ComunicaPA. In alternativa all'upload puoi indicare un URL https:// (salva con "Salva impostazioni").</div>
                    </div>
                    <div className="mb-3">
                      <label className="form-label">Conservazione allegati (giorni)</label>
                      <input type="number" min={1} className="form-control" value={settRetentionDays}
                        onChange={(e) => setSettRetentionDays(e.target.value)} />
                    </div>
                    <div className="mb-3">
                      <label className="form-label">Retention job arricchimento (giorni)</label>
                      <input type="number" min={1} className="form-control" value={settEnrichmentRetentionDays}
                        onChange={(e) => setSettEnrichmentRetentionDays(e.target.value)} />
                    </div>
                    <div className="mb-3">
                      <label className="form-label small fw-semibold">
                        Abbreviazioni denominazione destinatario (POSTAL/SEND)
                      </label>
                      <textarea
                        className={`form-control font-monospace small ${settDenominazioneAbbreviationsError ? 'is-invalid' : ''}`}
                        rows={4}
                        value={settDenominazioneAbbreviationsText}
                        onChange={(e) => setSettDenominazioneAbbreviationsText(e.target.value)}
                      />
                      {settDenominazioneAbbreviationsError && (
                        <div className="invalid-feedback">{settDenominazioneAbbreviationsError}</div>
                      )}
                      <div className="form-text small">
                        JSON: {'[{"pattern": "testo da abbreviare", "replacement": "abbreviazione"}]'}. Applicato prima
                        di troncare un nome destinatario troppo lungo per Denominazione1/2 GlobalCom (44 char) o
                        denomination SEND (88 char) — es. dicitura legale eredi.
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB: SMTP — rendered outside the form (see below) */}

                {/* TAB: PEC — rendered outside the form (see below) */}

                {/* TAB: APP IO — rendered outside the form (see below) */}

                {/* TAB: SEND */}
                {activeSettingsTab === 'pdnd' && (
                  <div>
                    <div className="alert alert-info small mb-3">
                      Client PDND condiviso: le credenziali qui sotto vengono usate da tutte le
                      integrazioni PDND (SEND, INAD, ANPR, Registro Imprese). Ogni integrazione ha
                      il proprio Purpose ID configurato nella sua scheda dedicata.
                    </div>
                    {([
                      { label: 'Collaudo (UAT)', prefix: 'test' as const,
                        tokenUrl: settPdndTestTokenUrl, setTokenUrl: setSettPdndTestTokenUrl,
                        audience: settPdndTestAudience, setAudience: setSettPdndTestAudience,
                        clientId: settPdndTestClientId, setClientId: setSettPdndTestClientId,
                        kid: settPdndTestKid, setKid: setSettPdndTestKid,
                        privateKey: settPdndTestPrivateKey, setPrivateKey: setSettPdndTestPrivateKey },
                      { label: 'Produzione', prefix: 'prod' as const,
                        tokenUrl: settPdndProdTokenUrl, setTokenUrl: setSettPdndProdTokenUrl,
                        audience: settPdndProdAudience, setAudience: setSettPdndProdAudience,
                        clientId: settPdndProdClientId, setClientId: setSettPdndProdClientId,
                        kid: settPdndProdKid, setKid: setSettPdndProdKid,
                        privateKey: settPdndProdPrivateKey, setPrivateKey: setSettPdndProdPrivateKey },
                    ]).map((e) => (
                      <fieldset key={e.prefix} className="border rounded p-3 mb-3">
                        <legend className="float-none w-auto px-2 small fw-bold text-dark">{e.label}</legend>
                        <div className="mb-3">
                          <label className="form-label small fw-semibold text-muted" htmlFor={`pdnd_${e.prefix}_tokenurl`}>Token endpoint PDND</label>
                          <input
                            type="text"
                            id={`pdnd_${e.prefix}_tokenurl`}
                            className="form-control form-control-sm"
                            value={e.tokenUrl}
                            onChange={(ev) => e.setTokenUrl(ev.target.value)}
                          />
                        </div>
                        <div className="mb-3">
                          <label className="form-label small fw-semibold text-muted" htmlFor={`pdnd_${e.prefix}_audience`}>Audience client_assertion</label>
                          <input
                            type="text"
                            id={`pdnd_${e.prefix}_audience`}
                            className="form-control form-control-sm"
                            value={e.audience}
                            onChange={(ev) => e.setAudience(ev.target.value)}
                          />
                        </div>
                        <div className="mb-3">
                          <label className="form-label small fw-semibold text-muted" htmlFor={`pdnd_${e.prefix}_clientid`}>Client ID PDND</label>
                          <input
                            type="text"
                            id={`pdnd_${e.prefix}_clientid`}
                            className="form-control form-control-sm"
                            value={e.clientId}
                            onChange={(ev) => e.setClientId(ev.target.value)}
                          />
                        </div>
                        <div className="mb-3">
                          <label className="form-label small fw-semibold text-muted" htmlFor={`pdnd_${e.prefix}_kid`}>Key ID (kid)</label>
                          <input
                            type="text"
                            id={`pdnd_${e.prefix}_kid`}
                            className="form-control form-control-sm"
                            value={e.kid}
                            onChange={(ev) => e.setKid(ev.target.value)}
                          />
                        </div>
                        <div className="mb-1">
                          <label className="form-label small fw-semibold text-muted" htmlFor={`pdnd_${e.prefix}_privatekey`}>Chiave privata (PEM)</label>
                          <textarea
                            id={`pdnd_${e.prefix}_privatekey`}
                            className="form-control form-control-sm font-monospace"
                            rows={4}
                            placeholder="-----BEGIN PRIVATE KEY-----"
                            value={e.privateKey}
                            onChange={(ev) => e.setPrivateKey(ev.target.value)}
                          />
                          <div className="form-text small text-muted">Cifrata a riposo. Lasciare il valore mascherato per non sovrascriverla, oppure incollarne una tua.</div>
                          <label className="btn btn-outline-secondary btn-sm mt-2 mb-0">
                            Importa da file (.pem/.priv)
                            <input
                              type="file"
                              accept=".pem,.priv,.key,text/plain"
                              hidden
                              onChange={(ev) => {
                                const f = ev.target.files?.[0];
                                if (f) handleImportPdndPrivateKeyFile(e.prefix, f);
                                ev.target.value = '';
                              }}
                            />
                          </label>
                          <div className="form-text small text-muted">Carica una chiave generata altrove (es. via openssl): sostituisce il campo sopra, poi va salvata con "Salva impostazioni".</div>
                        </div>
                        <div className="mt-2 d-flex flex-wrap gap-2">
                          <ConfirmButton
                            className="btn btn-outline-secondary btn-sm"
                            disabled={settPdndGeneratingKey === e.prefix}
                            confirmLabel="Confermi la rigenerazione?"
                            warning={() => `Generare una nuova coppia di chiavi RSA per l'ambiente ${e.prefix === 'prod' ? 'produzione' : 'collaudo'}? La chiave privata attuale verrà sostituita.`}
                            onConfirm={() => handleGeneratePdndKeypair(e.prefix)}
                          >
                            {settPdndGeneratingKey === e.prefix ? 'Generazione…' : 'Genera nuova coppia di chiavi RSA'}
                          </ConfirmButton>
                          <ActionButton
                            className="btn btn-outline-secondary btn-sm"
                            onAction={() => handleExportPdndPublicKey(e.prefix)}
                          >
                            Esporta chiave pubblica
                          </ActionButton>
                          <ConfirmButton
                            className="btn btn-outline-secondary btn-sm"
                            confirmLabel="Confermi lo scaricamento?"
                            warning="La chiave privata verrà scaricata in chiaro sul tuo dispositivo. Continuare?"
                            onConfirm={() => handleExportPdndPrivateKey(e.prefix)}
                          >
                            Esporta chiave privata
                          </ConfirmButton>
                          <div className="form-text small text-muted w-100">"Genera" crea una nuova coppia e salva subito la privata. "Esporta pubblica" ricava la pubblica da quella già salvata sul server (funziona in ogni momento, non solo dopo "Genera"). "Esporta privata" scarica in chiaro quella salvata: usala solo per backup.</div>
                        </div>
                        {settPdndGeneratedPubKey?.env === e.prefix && (
                          <div className="alert alert-success mt-3 mb-0">
                            <div className="fw-bold small mb-1">Chiave pubblica generata — caricala ora su PDND, non verrà mostrata di nuovo:</div>
                            <textarea
                              readOnly
                              className="form-control form-control-sm font-monospace"
                              rows={6}
                              value={settPdndGeneratedPubKey.pem}
                              onFocus={(ev) => ev.target.select()}
                            />
                          </div>
                        )}

                        <hr className="my-3" />
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm"
                          disabled={settPdndTesting === e.prefix}
                          onClick={() => handleValidatePdndClient(e.prefix)}
                        >
                          {settPdndTesting === e.prefix ? 'Verifica in corso…' : 'Verifica configurazione (locale)'}
                        </button>
                        <div className="form-text small text-muted">Salva le impostazioni e verifica in locale che i campi siano compilati e la chiave privata sia valida. PDND rilascia voucher solo per client+finalità insieme: il test reale va fatto dal tab del servizio (SEND/INAD/Registro Imprese).</div>
                        {settPdndTestResult?.env === e.prefix && (
                          <div className={`alert ${settPdndTestResult.ok ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                            {settPdndTestResult.message}
                          </div>
                        )}
                      </fieldset>
                    ))}
                  </div>
                )}

                {activeSettingsTab === 'send' && (
                  <div>
                    <div className="mb-4">
                      <label className="form-label small fw-bold text-dark" htmlFor="send_env">Ambiente attivo</label>
                      <select
                        id="send_env"
                        className="form-select form-select-sm"
                        style={{ maxWidth: 260 }}
                        value={settSendEnvironment}
                        onChange={(e) => setSettSendEnvironment(e.target.value as 'collaudo' | 'produzione')}
                      >
                        <option value="collaudo">Collaudo (UAT)</option>
                        <option value="produzione">Produzione</option>
                      </select>
                      <div className="form-text small text-muted">Determina quale set di credenziali sotto viene usato per l'invio reale.</div>
                    </div>

                    <div className="mb-4">
                      <label className="form-label small fw-bold text-dark" htmlFor="send_sender_taxid">Codice Fiscale / P.IVA Ente (senderTaxId)</label>
                      <input
                        type="text"
                        id="send_sender_taxid"
                        className="form-control form-control-sm"
                        style={{ maxWidth: 260 }}
                        value={settSendSenderTaxId}
                        onChange={(e) => setSettSendSenderTaxId(e.target.value)}
                        maxLength={11}
                      />
                      <div className="form-text small text-muted">11 cifre, obbligatorio nel payload SEND come mittente.</div>
                    </div>

                    <div className="form-check form-switch mb-4">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        role="switch"
                        id="send_require_signed"
                        checked={settSendRequireSignedAttachments}
                        onChange={(e) => setSettSendRequireSignedAttachments(e.target.checked)}
                      />
                      <label className="form-check-label small fw-semibold" htmlFor="send_require_signed">
                        Firma digitale obbligatoria sugli allegati
                      </label>
                      <div className="form-text small text-muted">
                        Se attivo, un allegato senza firma digitale valida blocca sempre l'avvio: invio massivo (senza "procedi comunque"),
                        Invio Manuale e API esterne. Se spento, l'invio massivo chiede conferma e gli altri mostrano solo un avviso.
                      </div>
                    </div>

                    <div className="mb-3">
                      <label className="form-label small fw-bold text-dark" htmlFor="send_entity_type">Tipologia Ente</label>
                      <select
                        id="send_entity_type"
                        className="form-select form-select-sm"
                        style={{ maxWidth: 340 }}
                        value={settSendEntityType}
                        onChange={(e) => { setSettSendEntityType(e.target.value); setSettAddTaxonomyCode(''); }}
                      >
                        <option value="">-- Seleziona tipologia ente --</option>
                        {SEND_ENTITY_TYPES.map(et => (
                          <option key={et.code} value={et.code}>{et.code} - {et.label}</option>
                        ))}
                      </select>
                      <div className="form-text small text-muted">Filtra le tassonomie ufficiali selezionabili qui sotto. Un ente ha di norma una sola tipologia.</div>
                    </div>

                    <div className="mb-4">
                      <label className="form-label small fw-bold text-dark">Tassonomie SEND abilitate</label>
                      <div className="form-text small text-muted mb-2">
                        Codici a 7 caratteri dalla <a href="https://developer.pagopa.it/it/send/guides/knowledge-base/v2.5/tassonomia-send" target="_blank" rel="noreferrer">tabella ufficiale SEND</a>.
                        Termina per "P" se prevede pagamento, "N" se no.
                      </div>
                      <div className="d-flex gap-2 mb-3">
                        <SearchableSelect
                          className="form-select form-select-sm"
                          value={settAddTaxonomyCode}
                          onChange={setSettAddTaxonomyCode}
                          placeholder="-- Scegli tassonomia da elenco ufficiale --"
                          options={SEND_TAXONOMY_CATALOG
                            .filter(t => !settSendEntityType || t.entityType === settSendEntityType)
                            .filter(t => !settSendTaxonomies.some(row => row.code === t.code))
                            .map(t => ({ value: t.code, label: `${t.title} - ${t.code}` }))}
                        />
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm text-nowrap"
                          disabled={!settAddTaxonomyCode}
                          onClick={() => {
                            const entry = SEND_TAXONOMY_CATALOG.find(t => t.code === settAddTaxonomyCode);
                            if (!entry) return;
                            if (settSendTaxonomies.some(row => row.code === entry.code)) {
                              setSettAddTaxonomyCode('');
                              return;
                            }
                            setSettSendTaxonomies(prev => [...prev, { code: entry.code, label: entry.title }]);
                            setSettAddTaxonomyCode('');
                          }}
                        >
                          + Aggiungi da elenco
                        </button>
                      </div>
                      {settAddTaxonomyCode && (
                        <div className="form-text small text-muted mb-2">
                          {SEND_TAXONOMY_CATALOG.find(t => t.code === settAddTaxonomyCode)?.description}
                        </div>
                      )}
                      <div className="form-text small text-muted mb-2">
                        Codice non in elenco? Compila il <a href="https://tassonomia-send.limesurvey.net/638616?newtest=Y&lang=it" target="_blank" rel="noreferrer">questionario ufficiale</a> e inseriscilo qui sotto a mano.
                      </div>
                      {settSendTaxonomies.map((t, idx) => (
                        <div key={idx} className="d-flex gap-2 mb-2 align-items-center">
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            style={{ maxWidth: 120 }}
                            placeholder="Codice"
                            value={t.code}
                            maxLength={7}
                            onChange={(e) => setSettSendTaxonomies(prev => prev.map((row, i) => i === idx ? { ...row, code: e.target.value.toUpperCase() } : row))}
                          />
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            placeholder="Etichetta descrittiva"
                            value={t.label}
                            onChange={(e) => setSettSendTaxonomies(prev => prev.map((row, i) => i === idx ? { ...row, label: e.target.value } : row))}
                          />
                          {!t.isDefault && (
                            <button
                              type="button"
                              className="btn btn-outline-primary btn-sm text-nowrap"
                              title="Imposta come predefinita (per il proprio gruppo con/senza pagamento)"
                              onClick={() => {
                                const suffix = t.code.slice(-1);
                                setSettSendTaxonomies(prev => prev.map((row, i) => {
                                  if (i === idx) return { ...row, isDefault: true };
                                  if (row.code.slice(-1) === suffix) return { ...row, isDefault: false };
                                  return row;
                                }));
                              }}
                            >
                              <Star size={14} />
                            </button>
                          )}
                          {t.isDefault && (
                            <span className="badge bg-primary text-nowrap">Predefinita</span>
                          )}
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-sm"
                            onClick={() => setSettSendTaxonomies(prev => prev.filter((_, i) => i !== idx))}
                          >
                            Rimuovi
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="btn btn-outline-secondary btn-sm"
                        onClick={() => setSettSendTaxonomies(prev => [...prev, { code: '', label: '' }])}
                      >
                        + Aggiungi tassonomia
                      </button>
                    </div>

                    {([
                      { label: 'Collaudo (UAT)', prefix: 'test' as const,
                        baseUrl: settSendTestBaseUrl, setBaseUrl: setSettSendTestBaseUrl,
                        apiKey: settSendTestApiKey, setApiKey: setSettSendTestApiKey,
                        lookupApiKey: settSendTestLookupApiKey, setLookupApiKey: setSettSendTestLookupApiKey,
                        purposeId: settSendTestPurposeId, setPurposeId: setSettSendTestPurposeId,
                        group: settSendTestGroup, setGroup: setSettSendTestGroup },
                      { label: 'Produzione', prefix: 'prod' as const,
                        baseUrl: settSendProdBaseUrl, setBaseUrl: setSettSendProdBaseUrl,
                        apiKey: settSendProdApiKey, setApiKey: setSettSendProdApiKey,
                        lookupApiKey: settSendProdLookupApiKey, setLookupApiKey: setSettSendProdLookupApiKey,
                        purposeId: settSendProdPurposeId, setPurposeId: setSettSendProdPurposeId,
                        group: settSendProdGroup, setGroup: setSettSendProdGroup },
                    ]).map((e) => (
                      <fieldset key={e.prefix} className="border rounded p-3 mb-3">
                        <legend className="float-none w-auto px-2 small fw-bold text-dark">{e.label}</legend>
                        <div className="mb-3">
                          <label className="form-label small fw-semibold text-muted" htmlFor={`send_${e.prefix}_baseurl`}>Base URL API SEND</label>
                          <input
                            type="text"
                            id={`send_${e.prefix}_baseurl`}
                            className="form-control form-control-sm"
                            value={e.baseUrl}
                            onChange={(ev) => e.setBaseUrl(ev.target.value)}
                          />
                        </div>
                        <div className="mb-3">
                          <label className="form-label small fw-semibold text-muted" htmlFor={`send_${e.prefix}_apikey`}>API Key</label>
                          <input
                            type="password"
                            id={`send_${e.prefix}_apikey`}
                            className="form-control form-control-sm"
                            value={e.apiKey}
                            onChange={(ev) => e.setApiKey(ev.target.value)}
                          />
                          <div className="form-text small text-muted">Emessa dal portale self-care di PN (Piattaforma Notifiche) — header x-api-key, richiesta insieme al voucher PDND su ogni chiamata.</div>
                        </div>
                        <div className="mb-3">
                          <label className="form-label small fw-semibold text-muted" htmlFor={`send_${e.prefix}_lookupapikey`}>API Key ricerca IUN (opzionale)</label>
                          <input
                            type="password"
                            id={`send_${e.prefix}_lookupapikey`}
                            className="form-control form-control-sm"
                            value={e.lookupApiKey}
                            onChange={(ev) => e.setLookupApiKey(ev.target.value)}
                          />
                          <div className="form-text small text-muted">Chiave separata, usata solo dal menu "Ricerca IUN SEND" per trovare e aprire notifiche dal numero di protocollo, anche inviate dal portale SEND o da altri gestionali. Creala in self-care PN senza gruppi, così vede le notifiche di tutti gli uffici; non usare la chiave di invio. Vuota = funzione non disponibile.</div>
                        </div>
                        <div className="mb-1">
                          <label className="form-label small fw-semibold text-muted" htmlFor={`send_${e.prefix}_purposeid`}>Purpose ID</label>
                          <input
                            type="text"
                            id={`send_${e.prefix}_purposeid`}
                            className="form-control form-control-sm"
                            value={e.purposeId}
                            onChange={(ev) => e.setPurposeId(ev.target.value)}
                          />
                          <div className="form-text small text-muted">Usato per ottenere il voucher PDND (header Authorization), richiesto insieme alla API Key sopra. Le credenziali del client PDND (client ID, kid, chiave privata) si configurano nella scheda "Client PDND".</div>
                        </div>
                        <div className="mb-1">
                          <label className="form-label small fw-semibold text-muted" htmlFor={`send_${e.prefix}_group`}>Gruppo PN (opzionale)</label>
                          <div className="d-flex gap-2 mb-2">
                            <button
                              type="button"
                              className="btn btn-outline-secondary btn-sm text-nowrap"
                              disabled={settSendGroupsLoading === e.prefix}
                              onClick={() => handleLoadSendGroups(e.prefix)}
                            >
                              {settSendGroupsLoading === e.prefix ? 'Carico…' : 'Carica gruppi'}
                            </button>
                            {settSendGroups[e.prefix].length > 0 && (
                              <select
                                className="form-select form-select-sm"
                                value={e.group}
                                onChange={(ev) => e.setGroup(ev.target.value)}
                              >
                                <option value="">-- Nessun gruppo --</option>
                                {settSendGroups[e.prefix].map(g => (
                                  <option key={g.id} value={g.id}>{g.name} — {g.description}</option>
                                ))}
                              </select>
                            )}
                          </div>
                          {settSendGroupsError[e.prefix] && (
                            <div className="alert alert-danger mt-0 mb-2 small" style={{ wordBreak: 'break-word' }}>
                              {settSendGroupsError[e.prefix]}
                            </div>
                          )}
                          <input
                            type="text"
                            id={`send_${e.prefix}_group`}
                            className="form-control form-control-sm"
                            value={e.group}
                            onChange={(ev) => e.setGroup(ev.target.value)}
                          />
                          <div className="form-text small text-muted">Necessario solo se l'account PN è associato a più gruppi utenti — PN rifiuta l'invio senza specificarlo in quel caso ("Specify a group in cx_groups=..."). Può diventare obbligatorio da un giorno all'altro se viene aggiunto un secondo gruppo all'account lato PN, senza alcuna modifica qui. "Carica gruppi" può dare 403 anche con API Key valida per l'invio (non è legato al numero di gruppi) — se succede, inserisci l'id a mano: compare comunque nel messaggio di errore di un invio fallito per questo motivo. Lascia vuoto se l'account ha un solo gruppo. Dopo aver scelto/incollato il valore, ricordati di salvare con "Salva Impostazioni" in fondo alla pagina — selezionarlo qui non basta.</div>
                        </div>
                        <hr className="my-3" />
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm"
                          disabled={settSendTesting === e.prefix}
                          onClick={() => handleTestSendConnection(e.prefix)}
                        >
                          {settSendTesting === e.prefix ? 'Test in corso…' : 'Test connessione (API Key + voucher PDND)'}
                        </button>
                        <div className="form-text small text-muted">Salva le impostazioni e prova una chiamata reale a PN con API Key + voucher PDND (client PDND + Purpose ID SEND).</div>
                        {settSendTestResult?.env === e.prefix && (
                          <div className={`alert ${settSendTestResult.ok ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                            {settSendTestResult.message}
                          </div>
                        )}
                      </fieldset>
                    ))}
                  </div>
                )}

                {activeSettingsTab === 'inad' && (
                  <div>
                    <div className="alert alert-warning small mb-3">
                      Interrogazione singola disponibile (solo ambiente Produzione). La logica
                      di scelta canale in base al domicilio digitale eletto non è ancora
                      implementata.
                    </div>
                    <div className="form-check form-switch mb-3">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        role="switch"
                        id="inad_check_enabled"
                        checked={settInadCheckEnabled}
                        onChange={(e) => setSettInadCheckEnabled(e.target.checked)}
                      />
                      <label className="form-check-label small fw-semibold" htmlFor="inad_check_enabled">
                        Attiva verifica domicilio digitale (INAD + Registro Imprese per le Partite IVA) per le campagne (tranne SEND)
                      </label>
                    </div>
                    {([
                      { label: 'Collaudo (UAT)', prefix: 'test' as const,
                        purposeId: settInadTestPurposeId, setPurposeId: setSettInadTestPurposeId },
                      { label: 'Produzione', prefix: 'prod' as const,
                        purposeId: settInadProdPurposeId, setPurposeId: setSettInadProdPurposeId },
                    ]).map((e) => (
                      <fieldset key={e.prefix} className="border rounded p-3 mb-3">
                        <legend className="float-none w-auto px-2 small fw-bold text-dark">{e.label}</legend>
                        <div className="mb-1">
                          <label className="form-label small fw-semibold text-muted" htmlFor={`inad_${e.prefix}_purposeid`}>Purpose ID</label>
                          <input
                            type="text"
                            id={`inad_${e.prefix}_purposeid`}
                            className="form-control form-control-sm"
                            value={e.purposeId}
                            onChange={(ev) => e.setPurposeId(ev.target.value)}
                          />
                        </div>
                        <hr className="my-3" />
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm"
                          disabled={settInadTesting === e.prefix}
                          onClick={() => handleTestInadConnection(e.prefix)}
                        >
                          {settInadTesting === e.prefix ? 'Test in corso…' : 'Test connessione (voucher PDND)'}
                        </button>
                        <div className="form-text small text-muted">Salva le impostazioni e prova a ottenere un voucher PDND reale con client PDND + Purpose ID INAD.</div>
                        {settInadTestResult?.env === e.prefix && (
                          <div className={`alert ${settInadTestResult.ok ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                            {settInadTestResult.message}
                          </div>
                        )}
                        {e.prefix === 'prod' && (
                          <>
                            <hr className="my-3" />
                            <label className="form-label small fw-semibold text-muted" htmlFor="inad_extract_cf">Codice Fiscale</label>
                            <input
                              type="text"
                              id="inad_extract_cf"
                              className="form-control form-control-sm mb-2"
                              value={settInadExtractCf}
                              onChange={(ev) => setSettInadExtractCf(ev.target.value.toUpperCase())}
                              placeholder="RSSMRA80A01H501U"
                            />
                            <button
                              type="button"
                              className="btn btn-outline-primary btn-sm"
                              disabled={settInadExtracting || !settInadExtractCf.trim()}
                              onClick={handleExtractInad}
                            >
                              {settInadExtracting ? 'Interrogazione in corso…' : 'Interroga domicilio digitale'}
                            </button>
                            {settInadExtractResult && (
                              <div className={`alert ${settInadExtractResult.success ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                                {!settInadExtractResult.success && (settInadExtractResult.message || 'Errore sconosciuto')}
                                {settInadExtractResult.success && settInadExtractResult.found === false && 'Nessun domicilio digitale associato a questo Codice Fiscale.'}
                                {settInadExtractResult.success && settInadExtractResult.found && settInadExtractResult.data && (
                                  <ul className="mb-0 ps-3">
                                    {settInadExtractResult.data.digitalAddress.map((d, i) => (
                                      <li key={i}>
                                        {d.digitalAddress}
                                        {d.practicedProfession ? ` (${d.practicedProfession})` : ''}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </fieldset>
                    ))}
                    <hr className="my-4" />
                    <div className="alert alert-info small mb-3">
                      Per le Partite IVA (11 cifre) la verifica del domicilio digitale passa dal
                      Registro Imprese via PDND, non da INAD.
                    </div>
                    {([
                      { label: 'Collaudo (UAT)', prefix: 'test' as const,
                        purposeId: settRegistroImpreseTestPurposeId, setPurposeId: setSettRegistroImpreseTestPurposeId },
                      { label: 'Produzione', prefix: 'prod' as const,
                        purposeId: settRegistroImpreseProdPurposeId, setPurposeId: setSettRegistroImpreseProdPurposeId },
                    ]).map((e) => (
                      <fieldset key={`registro-imprese-${e.prefix}`} className="border rounded p-3 mb-3">
                        <legend className="float-none w-auto px-2 small fw-bold text-dark">Registro Imprese — {e.label}</legend>
                        <div className="mb-1">
                          <label className="form-label small fw-semibold text-muted" htmlFor={`registro_imprese_${e.prefix}_purposeid`}>Purpose ID</label>
                          <input
                            type="text"
                            id={`registro_imprese_${e.prefix}_purposeid`}
                            className="form-control form-control-sm"
                            value={e.purposeId}
                            onChange={(ev) => e.setPurposeId(ev.target.value)}
                          />
                        </div>
                        <hr className="my-3" />
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm"
                          disabled={settRegistroImpreseTesting === e.prefix}
                          onClick={() => handleTestRegistroImpreseConnection(e.prefix)}
                        >
                          {settRegistroImpreseTesting === e.prefix ? 'Test in corso…' : 'Test connessione (voucher PDND)'}
                        </button>
                        <div className="form-text small text-muted">Salva le impostazioni e prova a ottenere un voucher PDND reale con client PDND + Purpose ID Registro Imprese.</div>
                        {settRegistroImpreseTestResult?.env === e.prefix && (
                          <div className={`alert ${settRegistroImpreseTestResult.ok ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                            {settRegistroImpreseTestResult.message}
                          </div>
                        )}
                      </fieldset>
                    ))}
                    <fieldset className="border rounded p-3">
                      <legend className="float-none w-auto px-2 small fw-bold text-dark">Interroga Codice Fiscale/Partita IVA (Produzione)</legend>
                      <div className="form-text small text-muted mb-2">La ricerca avviene per Codice Fiscale — di norma coincide con la Partita IVA, ma non sempre (es. enti pubblici, cooperative).</div>
                      <input
                        type="text"
                        id="registro_imprese_dettaglio_piva"
                        className="form-control form-control-sm mb-2"
                        value={settRegistroImpreseDettaglioPiva}
                        onChange={(ev) => setSettRegistroImpreseDettaglioPiva(ev.target.value)}
                        placeholder="01234567890"
                      />
                      <button
                        type="button"
                        className="btn btn-outline-primary btn-sm"
                        disabled={settRegistroImpreseDettaglioLoading || !settRegistroImpreseDettaglioPiva.trim()}
                        onClick={handleTestRegistroImpreseDettaglio}
                      >
                        {settRegistroImpreseDettaglioLoading ? 'Interrogazione in corso…' : 'Interroga Registro Imprese'}
                      </button>
                      {settRegistroImpreseDettaglioResult && (
                        <div className={`alert ${settRegistroImpreseDettaglioResult.success ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                          {!settRegistroImpreseDettaglioResult.success && (settRegistroImpreseDettaglioResult.message || 'Errore sconosciuto')}
                          {settRegistroImpreseDettaglioResult.success && settRegistroImpreseDettaglioResult.found === false && 'Nessuna impresa trovata: ricerca per Codice Fiscale, se diverso dalla Partita IVA inserita riprovare con il CF.'}
                          {settRegistroImpreseDettaglioResult.success && settRegistroImpreseDettaglioResult.found && (
                            <div className="d-flex flex-column gap-1">
                              {settRegistroImpreseDettaglioResult.denominazione && <span className="fw-semibold">{settRegistroImpreseDettaglioResult.denominazione}</span>}
                              <span>PEC: {settRegistroImpreseDettaglioResult.pec || 'non disponibile'}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </fieldset>
                  </div>
                )}

                {activeSettingsTab === 'anpr' && (
                  <div>
                    <div className="alert alert-warning small mb-3">
                      Interrogazione disponibile solo in ambiente Produzione. Richiede lo stesso
                      client PDND già configurato nella tab "Client PDND" (kid/chiave privata) —
                      qui vanno impostati i Purpose ID: C002 (Servizio di Comunicazione),
                      C019 (Accertamento Esistenza in Vita) e le due elaborazioni massive usate da
                      Verifica Domicili (accertamento ID unico nazionale ed esistenza in vita),
                      finalità PDND distinte. Le opzioni ANPR della Verifica Domicili compaiono
                      solo se il relativo Purpose ID è impostato.
                    </div>
                    {([
                      { label: 'C002 - Servizio di Comunicazione', key: 'c002' as const,
                        purposeId: settAnprC002PurposeId, setPurposeId: setSettAnprC002PurposeId },
                      { label: 'C019 - Accertamento Esistenza in Vita', key: 'c019' as const,
                        purposeId: settAnprC019PurposeId, setPurposeId: setSettAnprC019PurposeId },
                      { label: 'Elaborazione massiva - Accertamento ID unico nazionale (C030)', key: 'massivo-id' as const,
                        purposeId: settAnprMassivoIdPurposeId, setPurposeId: setSettAnprMassivoIdPurposeId },
                      { label: 'Elaborazione massiva - Verifica esistenza in vita (C007)', key: 'massivo-vita' as const,
                        purposeId: settAnprMassivoVitaPurposeId, setPurposeId: setSettAnprMassivoVitaPurposeId },
                    ]).map((e) => (
                      <fieldset key={e.key} className="border rounded p-3 mb-3">
                        <legend className="float-none w-auto px-2 small fw-bold text-dark">{e.label}</legend>
                        <div className="mb-1">
                          <label className="form-label small fw-semibold text-muted" htmlFor={`anpr_${e.key}_purposeid`}>Purpose ID</label>
                          <input
                            type="text"
                            id={`anpr_${e.key}_purposeid`}
                            className="form-control form-control-sm"
                            value={e.purposeId}
                            onChange={(ev) => e.setPurposeId(ev.target.value)}
                          />
                        </div>
                        <hr className="my-3" />
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm"
                          disabled={settAnprTesting === e.key}
                          onClick={() => handleTestAnprConnection(e.key)}
                        >
                          {settAnprTesting === e.key ? 'Test in corso…' : 'Test connessione (voucher PDND)'}
                        </button>
                        <div className="form-text small text-muted">Salva le impostazioni e prova a ottenere un voucher PDND reale con client PDND + Purpose ID.</div>
                        {settAnprTestResult?.key === e.key && (
                          <div className={`alert ${settAnprTestResult.ok ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                            {settAnprTestResult.message}
                          </div>
                        )}
                      </fieldset>
                    ))}
                    <fieldset className="border rounded p-3">
                      <legend className="float-none w-auto px-2 small fw-bold text-dark">Tracciamento (Agid-JWT-TrackingEvidence)</legend>
                      <div className="mb-2">
                        <label className="form-label small fw-semibold text-muted" htmlFor="anpr_tracking_location">User Location</label>
                        <input
                          type="text"
                          id="anpr_tracking_location"
                          className="form-control form-control-sm"
                          value={settAnprTracingUserLocation}
                          onChange={(ev) => setSettAnprTracingUserLocation(ev.target.value)}
                        />
                      </div>
                      <div className="mb-1">
                        <label className="form-label small fw-semibold text-muted" htmlFor="anpr_tracking_loa">LoA (Level of Assurance)</label>
                        <input
                          type="text"
                          id="anpr_tracking_loa"
                          className="form-control form-control-sm"
                          value={settAnprTracingLoA}
                          onChange={(ev) => setSettAnprTracingLoA(ev.target.value)}
                        />
                      </div>
                      <div className="form-text small text-muted">Condiviso tra C002 e C019 (stesso claim Agid-JWT-TrackingEvidence). Valori di default non ancora verificati contro un ambiente PDND reale.</div>
                    </fieldset>
                  </div>
                )}

                {/* TAB: PROTOCOLLO */}
                {activeSettingsTab === 'protocollo' && (
                  <div className="row g-3">
                    <div className="col-md-6">
                      <label className="form-label small fw-bold text-dark" htmlFor="proto_provider">Provider Protocollo</label>
                      <select
                        id="proto_provider"
                        className="form-select form-select-sm"
                        value={settProtoProvider}
                        onChange={(e) => setSettProtoProvider(e.target.value)}
                      >
                        <option value="tinn">TINN (Affari Generali)</option>
                      </select>
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-bold text-dark" htmlFor="proto_url">URL Protocollazione</label>
                      <input
                        type="text"
                        id="proto_url"
                        className="form-control form-control-sm"
                        value={settProtoUrl}
                        onChange={(e) => setSettProtoUrl(e.target.value)}
                        placeholder="https://protows01.esempio.it/"
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-semibold text-muted" htmlFor="proto_codice_ente">Codice Ente</label>
                      <input
                        type="text"
                        id="proto_codice_ente"
                        className="form-control form-control-sm"
                        value={settProtoCodiceEnte}
                        onChange={(e) => setSettProtoCodiceEnte(e.target.value)}
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-semibold text-muted" htmlFor="proto_user">Username</label>
                      <input
                        type="text"
                        id="proto_user"
                        className="form-control form-control-sm"
                        value={settProtoUser}
                        onChange={(e) => setSettProtoUser(e.target.value)}
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-semibold text-muted" htmlFor="proto_pass">Password</label>
                      <input
                        type="password"
                        id="proto_pass"
                        className="form-control form-control-sm"
                        value={settProtoPass}
                        onChange={(e) => setSettProtoPass(e.target.value)}
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-semibold text-muted" htmlFor="proto_gerarchia">Gerarchia di Classificazione (Codice Titolario)</label>
                      <input
                        type="text"
                        id="proto_gerarchia"
                        className="form-control form-control-sm"
                        value={settProtoCodiceTitolario}
                        onChange={(e) => setSettProtoCodiceTitolario(e.target.value)}
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-semibold text-muted" htmlFor="proto_codice_amm">Codice Amministrazione (Classifica)</label>
                      <input
                        type="text"
                        id="proto_codice_amm"
                        className="form-control form-control-sm"
                        value={settProtoCodiceAmministrazione}
                        onChange={(e) => setSettProtoCodiceAmministrazione(e.target.value)}
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-semibold text-muted" htmlFor="proto_unita_org">Unità Organizzativa</label>
                      <input
                        type="text"
                        id="proto_unita_org"
                        className="form-control form-control-sm"
                        value={settProtoUnitaOrganizzativa}
                        onChange={(e) => setSettProtoUnitaOrganizzativa(e.target.value)}
                      />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-semibold text-muted" htmlFor="proto_mittente">Denominazione Mittente (Ente)</label>
                      <input
                        type="text"
                        id="proto_mittente"
                        className="form-control form-control-sm"
                        value={settProtoMittenteDenominazione}
                        onChange={(e) => setSettProtoMittenteDenominazione(e.target.value)}
                        placeholder="Es: Comune di Esempio"
                      />
                    </div>
                  </div>
                )}

                {/* TAB: POSTALIZZAZIONE */}
                {activeSettingsTab === 'postalizzazione' && <PostalProvidersTab />}

                {activeSettingsTab === 'external-api' && <ExternalClientsTab />}

                {/* TAB: OIDC (SPID/CIE) */}
                {activeSettingsTab === 'firma-remota' && (
                  <div className="row g-3">
                    <div className="col-12">
                      <div className="form-text small text-muted mb-2">Firma digitale PAdES degli allegati SEND con la firma remota OTP Aruba. Utente, password e OTP si inseriscono al momento della firma e non vengono mai salvati.</div>
                      <div className="form-check form-switch">
                        <input className="form-check-input" type="checkbox" id="rs_enabled" checked={settRemoteSignEnabled} onChange={(e) => setSettRemoteSignEnabled(e.target.checked)} />
                        <label className="form-check-label small fw-bold" htmlFor="rs_enabled">Abilita "Firma con Aruba" nel wizard SEND</label>
                      </div>
                    </div>
                    <div className="col-md-8">
                      <label className="form-label small fw-bold text-dark" htmlFor="rs_wsdl">Endpoint servizio (WSDL)</label>
                      <input type="text" id="rs_wsdl" className="form-control form-control-sm" value={settRemoteSignWsdlUrl} onChange={(e) => setSettRemoteSignWsdlUrl(e.target.value)} />
                      <div className="form-text small text-muted">Servizio ARSS di Aruba. Cambiare solo per un'installazione ATP dell'ente.</div>
                    </div>
                    <div className="col-md-4">
                      <label className="form-label small fw-bold text-dark" htmlFor="rs_domain">Dominio OTP</label>
                      <input type="text" id="rs_domain" className="form-control form-control-sm" value={settRemoteSignOtpDomain} onChange={(e) => setSettRemoteSignOtpDomain(e.target.value)} />
                      <div className="form-text small text-muted"><code>firma</code> per la firma remota personale Aruba.</div>
                    </div>
                    <div className="col-md-4">
                      <label className="form-label small fw-bold text-dark" htmlFor="rs_hsm">Tipo HSM</label>
                      <input type="text" id="rs_hsm" className="form-control form-control-sm" value={settRemoteSignTypeHsm} onChange={(e) => setSettRemoteSignTypeHsm(e.target.value)} />
                    </div>
                    <div className="col-md-4">
                      <label className="form-label small fw-bold text-dark" htmlFor="rs_cert">ID certificato</label>
                      <input type="text" id="rs_cert" className="form-control form-control-sm" value={settRemoteSignCertId} onChange={(e) => setSettRemoteSignCertId(e.target.value)} />
                    </div>
                    <div className="col-12">
                      <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => setRemoteSignTestOpen(true)}>
                        <PenLine size={14} className="me-1" />Prova firma
                      </button>
                      <div className="form-text small text-muted">Salva prima le impostazioni: la prova firma un PDF di test con i parametri salvati e mostra il firmatario.</div>
                    </div>
                    <RemoteSignModal open={remoteSignTestOpen} apiFetch={apiFetch} mode={{ kind: 'test' }} onClose={() => setRemoteSignTestOpen(false)} />
                  </div>
                )}
                {activeSettingsTab === 'oidc' && (
                  <div className="row g-3">
                    <div className="col-12">
                      <div className="form-text small text-muted mb-2">Autenticazione cittadini sul portale pubblico. Lasciare vuoto per disabilitare la verifica issuer/audience.</div>
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-bold text-dark" htmlFor="oidc_issuer">OIDC Issuer (Base URL)</label>
                      <input
                        type="text"
                        id="oidc_issuer"
                        className="form-control form-control-sm"
                        placeholder="https://id.provider.it"
                        value={settOidcIssuer}
                        onChange={(e) => setSettOidcIssuer(e.target.value)}
                      />
                      <div className="form-text small text-muted">URL base del provider OIDC: deve coincidere con il claim <code>iss</code> dei token rilasciati.</div>
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-bold text-dark" htmlFor="oidc_audience">Audience</label>
                      <input
                        type="text"
                        id="oidc_audience"
                        className="form-control form-control-sm"
                        placeholder="es. lo stesso Client ID"
                        value={settOidcAudience}
                        onChange={(e) => setSettOidcAudience(e.target.value)}
                      />
                      <div className="form-text small text-muted">Valore atteso nel claim <code>aud</code> del token (di norma il Client ID assegnato dal provider).</div>
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-bold text-dark" htmlFor="oidc_client_id">Client ID</label>
                      <input
                        type="text"
                        id="oidc_client_id"
                        className="form-control form-control-sm"
                        value={settOidcClientId}
                        onChange={(e) => setSettOidcClientId(e.target.value)}
                      />
                      <div className="form-text small text-muted">Identificativo del client registrato presso il provider SPID/CIE.</div>
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-bold text-dark" htmlFor="oidc_client_secret">Client Secret</label>
                      <input
                        type="password"
                        id="oidc_client_secret"
                        className="form-control form-control-sm"
                        value={settOidcClientSecret}
                        onChange={(e) => setSettOidcClientSecret(e.target.value)}
                      />
                      <div className="form-text small text-muted">Cifrato nel database; il valore salvato viene mostrato mascherato.</div>
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-bold text-dark" htmlFor="oidc_jwks_uri">JWKS URI</label>
                      <input
                        type="text"
                        id="oidc_jwks_uri"
                        className="form-control form-control-sm"
                        placeholder="https://id.provider.it/.well-known/jwks.json"
                        value={settOidcJwksUri}
                        onChange={(e) => setSettOidcJwksUri(e.target.value)}
                      />
                      <div className="form-text small text-muted">Endpoint delle chiavi pubbliche per la verifica delle firme dei token.</div>
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small fw-bold text-dark" htmlFor="oidc_logout_url">OIDC Logout URL</label>
                      <input
                        type="text"
                        id="oidc_logout_url"
                        className="form-control form-control-sm"
                        placeholder="https://id.provider.it/logout"
                        value={settOidcLogoutUrl}
                        onChange={(e) => setSettOidcLogoutUrl(e.target.value)}
                      />
                      <div className="form-text small text-muted">End session endpoint del provider, usato per terminare la sessione SPID/CIE al logout.</div>
                    </div>
                    <div className="col-12">
                      <div className="border rounded p-3" style={{ background: '#fafbfc' }}>
                        <div className="form-check mb-1">
                          <input
                            type="checkbox"
                            className="form-check-input"
                            id="oidc_legal_entity_enabled"
                            checked={settOidcLegalEntityEnabled}
                            onChange={(e) => setSettOidcLegalEntityEnabled(e.target.checked)}
                          />
                          <label className="form-check-label small fw-bold text-dark" htmlFor="oidc_legal_entity_enabled">
                            Accesso SPID per conto di un'impresa (persona giuridica)
                          </label>
                        </div>
                        <div className="form-text small text-muted mb-2">
                          Mostra nel portale cittadino il pulsante "Accedi per conto di un'impresa", che richiede al proxy
                          un'identità SPID per uso professionale della persona giuridica (Avviso AgID n.18) e filtra le
                          notifiche per P.IVA. Prima di attivarlo: nel proxy abilitare "Persona giuridica" nelle impostazioni
                          ente e aggiungere lo scope qui sotto agli scope consentiti di questo client, altrimenti il login
                          impresa fallisce con <code>invalid_scope</code>. Si può spegnere in qualunque momento senza deploy.
                        </div>
                        {settOidcLegalEntityEnabled && (
                          <div style={{ maxWidth: 320 }}>
                            <label className="form-label small fw-bold text-dark" htmlFor="oidc_legal_entity_scope">Scope persona giuridica</label>
                            <input
                              type="text"
                              id="oidc_legal_entity_scope"
                              className="form-control form-control-sm font-monospace"
                              value={settOidcLegalEntityScope}
                              onChange={(e) => setSettOidcLegalEntityScope(e.target.value)}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="col-12">
                      <div className="border border-primary rounded p-3 mt-2" style={{background:'#f4f8fd'}}>
                        <h6 className="small fw-bold text-dark mb-2"><Info className="me-1 text-primary" />Parametri da configurare nel proxy OIDC</h6>
                        <p className="small text-muted mb-2">Usa questi dati per registrare il client nella WebUI del proxy (es. pa-sso-proxy):</p>
                        <label className="form-label small fw-semibold text-muted mb-1">Redirect URI</label>
                        <div className="input-group input-group-sm mb-2">
                          <input
                            type="text"
                            className="form-control font-monospace"
                            readOnly
                            value={settCitizenPublicUrl
                              ? `${settCitizenPublicUrl.replace(/\/+$/, '')}/oidc/callback`
                              : ''}
                            placeholder="Imposta CITIZEN_ORIGIN nel .env del server e riavvia il backend"
                          />
                          <button
                            type="button"
                            className="btn btn-outline-primary"
                            title="Copia negli appunti"
                            aria-label="Copia la Redirect URI negli appunti"
                            disabled={!settCitizenPublicUrl}
                            onClick={() => {
                              copied.copy(`${settCitizenPublicUrl.replace(/\/+$/, '')}/oidc/callback`, 'default', () => {
                                setSettingsSavedMessage({ text: 'Redirect URI copiata negli appunti.', error: false });
                                setTimeout(() => setSettingsSavedMessage(null), 3000);
                              });
                            }}
                          >
                            <IconSwap swapped={copied.isCopied()} from={<Copy />} to={<Check />} />
                          </button>
                        </div>
                        <div className="small">
                          <span className="me-4"><strong>Allowed Scopes:</strong> <code>openid profile email</code></span>
                          <span><strong>Response Type:</strong> <code>code</code> (Auth Code Flow + PKCE)</span>
                        </div>
                        <div className="form-text small text-muted mt-2">La Redirect URI deriva da <code>CITIZEN_ORIGIN</code> nel <code>.env</code> del server (bootstrap, non modificabile da qui).</div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Le schede fuori dalla form (server mail, App IO, motori) hanno il loro "Salva":
                    qui "Salva Impostazioni" non salverebbe nulla e farebbe da secondo bottone pieno. */}
                {!TABS_OUTSIDE_SETTINGS_FORM.has(activeSettingsTab) && (
                <div ref={saveBarRef} className="set-savebar" role="group" aria-label="Salvataggio impostazioni">
                  <button
                    type="submit"
                    className="btn btn-primary px-4 py-2"
                    style={{ backgroundColor: 'var(--bi-navy)', border: 'none' }}
                  >
                    <Save className="me-2" />Salva Impostazioni
                  </button>
                </div>
                )}

              </form>

              {/* TAB: SMTP — outside form to avoid nested form conflicts */}
              {activeSettingsTab === 'smtp' && <MailConfigTab type="EMAIL" />}

              {/* TAB: PEC — outside form to avoid nested form conflicts */}
              {activeSettingsTab === 'pec' && <MailConfigTab type="PEC" />}

              {/* TAB: APP IO (Multiple services creation & management) — outside form to avoid nested form conflicts */}
              {activeSettingsTab === 'app-io' && <AppIoTab />}

              {/* TAB: MOTORI — outside form to avoid submit conflicts */}
              {activeSettingsTab === 'motori' && <MotoriTab />}

            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
