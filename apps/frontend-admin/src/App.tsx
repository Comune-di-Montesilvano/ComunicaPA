/* eslint-disable react-hooks/refs, react-hooks/immutability -- pattern già
   presenti prima dello split (fetch* dichiarate dopo gli effetti che le usano, ref passati nel render,
   Date.now() in funzioni async del componente), mai segnalati finché App conteneva Impostazioni: il
   React Compiler non analizzava il componente. Da togliere quando le viste rimaste escono da App. */
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import MDEditor from '@uiw/react-md-editor';
import { TemplateEditor } from './components/TemplateEditor';
import { SearchableSelect } from './components/SearchableSelect';
import { SendIunLookupView } from './components/send-iun-lookup/SendIunLookupView';
import { ResendScanView } from './components/resend-scan/ResendScanView';
import { StatisticsView } from './components/StatisticsView';
import { SignaturePanel, ATTACHMENT_RESTRICTED_MESSAGE } from './components/signature/SignaturePanel';
import { UnsignedDecisionModal } from './components/signature/UnsignedDecisionModal';
import { COUNTRIES, isValidCap } from '@comunicapa/shared-types';
import {
  Mails, Smartphone, Send, HelpCircle, X, ChevronLeft, ChevronRight, Loader2, Download, Check, MapPin,
  CheckCircle2, AlertTriangle, AlertCircle, Trash2, Plus, User, TestTube, Pencil, ArrowLeft, ArrowRight, Menu,
  Building2, LineChart as LineChartIcon, PieChart as PieChartIcon, CreditCard, FileSpreadsheet, FileText,
  Save, History, Info, List, Lock, Wand2, Search, LogOut, SlidersHorizontal, RefreshCw, Tag,
  UserCheck, Sparkles, CheckCheck, Shield, Paperclip, Upload, ExternalLink, Contact, Stamp, ShieldCheck,
  FileSearch,
} from 'lucide-react';

import { EMBEDDED_LOGOS, getChannelMeta, channelLabel } from './data/channels';
import { ADMIN_ONLY_VIEWS, documentTitle, isCanonicalPath, isPlainClick, pathToRoute, routeKey, routeToPath, type Route, type SettingsTab, type View } from './routes';
import { browserHistory, resolveNavigation, type NavContext, type NavIntent, type NavOrigin, type Tri } from './navigation';
import { GUIDA_PER_VISTA, GUIDA_WIZARD_MASSIVO, GUIDA_WIZARD_SINGOLO } from './guida';
import { GuidaView } from './views/GuidaView';
import { AuditLogsView } from './views/AuditLogsView';
import { CercaDomicilioView } from './views/CercaDomicilioView';
import { TemplateView } from './views/TemplateView';
import { VerificaDomiciliView } from './views/VerificaDomiciliView';
import { NotificationDetailProvider } from './views/NotificationDetailProvider';
import { NotificationSearchView } from './views/NotificationSearchView';
import { DashboardRouteView } from './views/DashboardRouteView';
import { CampaignListView } from './views/CampaignListView';
import { CampaignDetailView } from './views/campaign-detail/CampaignDetailView';
import { OcrImportModal } from './views/campaign-detail/OcrImportModal';
import { ArricchimentoView } from './views/ArricchimentoView';
import { SettingsView } from './views/settings/SettingsView';
import { useDomicileVerificationStore } from './stores/domicile-verification';
import { useEnrichmentStore } from './stores/enrichment';
import { useSettingsStore } from './stores/settings';
import { errorMessage } from './error-message';
import { API_BASE, ADMIN_API_BASE, createApiFetch, type ApiFetch } from './api';
import { AppContext, makeEpoch, useLatestCallback, type AppContextValue } from './app-context';
import { useAppConfig } from './stores/app-config';
import {
  SEND_STATUS_META, POSTAL_SERVICE_TYPE_META, postalServiceTypeLabel, isChannelAlwaysLegalValue,
  formatEuroCents, isValidCfOrPiva, isValidEmailFormat, resolvePostalContract, isJwtExpired,
  DEFAULT_BRAND_NAME,
} from './format';
import { useCampaignsStore, type AppIoCoDeliveryMode, type Campaign } from './stores/campaigns';
import { useCampaignDetailStore } from './stores/campaign-detail';
import { useWizardStore } from './stores/wizard';
import { APP_IO_MARKDOWN_MAX, APP_IO_MARKDOWN_MIN, APP_IO_SUBJECT_MAX, APP_IO_SUBJECT_MIN, SEND_SUBJECT_MAX, isAutoSingleName, isWizBodyEmpty, manualRowEffectiveChannel, wizDisplayStep } from './wizard-rules';
import { useViewMemory } from './stores/view-memory';
import { ChannelBadge, SendStatusBadge } from './ui/badges';


// Pannello anteprima live destinatari (canale + tab App IO, paging record CSV,
// rendering oggetto/corpo). Estratto da wizStep === 4 ("Template & Anteprima")
// per essere riusato invariato anche da wizStep === 6 ("Anteprima e Invio").
// Nessuno stato interno: riceve tutto da props, comportamento identico all'originale.
function WizRecipientPreviewPanel({
  wizValidRows,
  wizPreviewIndex,
  setWizPreviewIndex,
  wizPreviewResult,
  wizPreviewLoading,
  wizPreviewChannelTab,
  setWizPreviewChannelTab,
  wizChannel,
  wizAppIoMode,
  wizMapping,
  settInadCheckEnabled,
  wizPecReserveMailConfigId,
  wizSingleMode,
  wizPdfFiles,
  fullWidth,
  widthClass,
}: {
  wizValidRows: Record<string, string>[];
  wizPreviewIndex: number;
  setWizPreviewIndex: React.Dispatch<React.SetStateAction<number>>;
  wizPreviewResult: { subject: string; bodyHtml?: string; bodyMarkdown?: string } | null;
  wizPreviewLoading: boolean;
  wizPreviewChannelTab: 'MAIN' | 'PEC' | 'APP_IO';
  setWizPreviewChannelTab: (tab: 'MAIN' | 'PEC' | 'APP_IO') => void;
  wizChannel: 'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL';
  wizAppIoMode: 'none' | 'parallel' | 'exclusive';
  wizMapping: Record<string, string>;
  settInadCheckEnabled?: boolean;
  wizPecReserveMailConfigId?: string;
  wizSingleMode?: boolean;
  wizPdfFiles?: File[];
  fullWidth?: boolean;
  /** Classe colonna Bootstrap quando non fullWidth (default 'col-lg-6'). */
  widthClass?: string;
}): React.JSX.Element {
  return (
    <div className={fullWidth ? 'col-12' : (widthClass || 'col-lg-6')}>
      <h4 className="h6 fw-bold text-dark mb-2">Anteprima Live Destinatari ({wizValidRows.length} totali)</h4>
      <p className="small text-muted mb-3">Sfoglia i record validi del CSV per vedere come verranno risolti i parametri Jolly. Anteprima renderizzata con lo stesso motore usato per l'invio reale (logo, footer e link inclusi).</p>

      {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && (
        <div className="btn-group btn-group-sm mb-3" role="group">
          <button
            type="button"
            className={`btn ${wizPreviewChannelTab === 'MAIN' ? 'btn-primary' : 'btn-outline-secondary'}`}
            onClick={() => setWizPreviewChannelTab('MAIN')}
          >
            <ChannelBadge channel={wizChannel} />
          </button>
          {wizChannel === 'POSTAL' && (settInadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode && (
            <button
              type="button"
              className={`btn ${wizPreviewChannelTab === 'PEC' ? 'btn-primary' : 'btn-outline-secondary'}`}
              onClick={() => setWizPreviewChannelTab('PEC')}
            >
              <ChannelBadge channel="PEC" extra="INAD" />
            </button>
          )}
          <button
            type="button"
            className={`btn ${wizPreviewChannelTab === 'APP_IO' ? 'btn-primary' : 'btn-outline-secondary'}`}
            onClick={() => setWizPreviewChannelTab('APP_IO')}
          >
            <ChannelBadge channel="APP_IO" />
          </button>
        </div>
      )}

      <div className="d-flex align-items-center justify-content-between p-2 border rounded bg-light mb-3">
        <button
          className="btn btn-sm btn-outline-secondary"
          disabled={wizPreviewIndex === 0}
          onClick={() => setWizPreviewIndex(i => Math.max(0, i - 1))}
        >
          <ChevronLeft size={16} /> Prec.
        </button>
        <span className="small fw-bold">Record {wizPreviewIndex + 1} di {wizValidRows.length}</span>
        <button
          className="btn btn-sm btn-outline-secondary"
          disabled={wizPreviewIndex >= wizValidRows.length - 1}
          onClick={() => setWizPreviewIndex(i => Math.min(wizValidRows.length - 1, i + 1))}
        >
          Succ. <ChevronRight size={16} />
        </button>
      </div>

      {wizValidRows[wizPreviewIndex] && (
        <div className="border rounded p-3" style={{ background: '#f8fafc' }}>
          <div className="mb-2 text-muted" style={{ fontSize: '0.8rem' }}>
            <strong>A:</strong> {wizValidRows[wizPreviewIndex][wizMapping.email || ''] || wizValidRows[wizPreviewIndex][wizMapping.pec || ''] || 'N/A'}<br />
            <strong>Oggetto:</strong> {wizPreviewLoading ? '...' : (wizPreviewResult?.subject ?? '')}
          </div>
          {wizPreviewLoading ? (
            <div className="text-center text-muted small py-4">
              <Loader2 className="icon-spin me-1" size={16} /> Rendering anteprima...
            </div>
          ) : wizPreviewChannelTab === 'APP_IO' ? (
            <div className="bg-white border rounded p-3" data-color-mode="light">
              <MDEditor.Markdown source={wizPreviewResult?.bodyMarkdown ?? ''} />
            </div>
          ) : wizPreviewChannelTab === 'MAIN' && wizChannel === 'POSTAL' ? (
            <div className="bg-white border rounded overflow-hidden" style={{ padding: '4px' }}>
              {(() => {
                const row = wizValidRows[wizPreviewIndex];
                if (!row) return null;
                const pdfNameInRow = Object.values(row).find(v => typeof v === 'string' && v.toLowerCase().endsWith('.pdf'));
                let matchedFile = wizPdfFiles?.find(f => f.name === pdfNameInRow);
                if (!matchedFile && wizSingleMode && wizPdfFiles && wizPdfFiles.length > 0) {
                  matchedFile = wizPdfFiles[0];
                }
                
                if (matchedFile) {
                  const url = URL.createObjectURL(matchedFile);
                  // Non ripuliamo URL.revokeObjectURL qui perché causerebbe sfarfallio
                  // continuo ai re-render. Il browser garbage-collecta gli url all'uscita.
                  return <embed type="application/pdf" src={url} style={{ width: '100%', aspectRatio: '1 / 1.414', border: 'none' }} />;
                }
                return (
                  <div className="text-center text-muted small py-5 px-3 bg-light rounded">
                    <FileText className="mb-2 text-secondary" size={32} /><br />
                    Anteprima documento cartaceo indisponibile.<br />
                    Il file PDF verrà caricato o generato {wizSingleMode ? '' : 'nello step successivo.'}
                    {pdfNameInRow && <strong className="d-block mt-3 text-dark">File PDF atteso: {pdfNameInRow}</strong>}
                  </div>
                );
              })()}
            </div>
          ) : wizPreviewResult?.bodyHtml ? (
            <div
              className="bg-white border rounded overflow-hidden"
              style={{ padding: '4px' }}
              dangerouslySetInnerHTML={{ __html: wizPreviewResult.bodyHtml }}
            />
          ) : wizPreviewResult?.bodyMarkdown ? (
            <div className="bg-white border rounded p-3" data-color-mode="light">
              <MDEditor.Markdown source={wizPreviewResult.bodyMarkdown} />
            </div>
          ) : (
            <div className="text-center text-muted small py-4">Nessuna anteprima disponibile per questo canale.</div>
          )}
        </div>
      )}
    </div>
  );
}

// Anteprima inline di un allegato per il record CSV corrente nel wizard
// (Step "Anteprima e Invio"). Fetch autenticato (apiFetch, non un <embed src>
// nudo — l'endpoint richiede il JWT) + conversione Blob -> Object URL,
// stesso pattern di isolamento locale (nessuno stato esterno) di
// WizRecipientPreviewPanel sopra. Non montato da nessuna parte in questo
// task — solo dichiarato.
function WizAttachmentInlinePreview({
  campaignId,
  row,
  attachmentEntry,
  apiFetch,
  bordered = true,
  singleMode = false,
}: {
  campaignId: string | null;
  row: Record<string, string>;
  attachmentEntry: { key: string; label: string; labelColumn?: string };
  apiFetch: ApiFetch;
  /** Separatore superiore (margine+bordo): sì quando il pannello è impilato
   * sotto altro contenuto (es. indirizzo SEND/POSTAL), no quando è l'unico
   * contenuto della propria colonna (step6 EMAIL/PEC/APP_IO affiancato). */
  bordered?: boolean;
  /** Modalità invio singolo: l'allegato si carica al Passo 1, non a un passo dedicato. */
  singleMode?: boolean;
}): React.JSX.Element | null {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filename = row[attachmentEntry.key] || '';
  const isPdf = filename.toLowerCase().endsWith('.pdf');

  useEffect(() => {
    setObjectUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setError(null);

    if (!campaignId || !filename) return;

    let cancelled = false;
    setLoading(true);
    apiFetch(`/campaigns/${campaignId}/attachments/preview-file?filename=${encodeURIComponent(filename)}`)
      .then(async (res) => {
        if (res.ok) return res.blob();
        if (res.status === 403) {
          const body = await res.json().catch(() => null);
          throw new Error(body?.message || ATTACHMENT_RESTRICTED_MESSAGE);
        }
        throw new Error(res.status === 404 ? `Allegato non trovato — verifica il Passo ${singleMode ? 1 : 5}` : 'Errore caricamento allegato');
      })
      .then((blob) => {
        if (cancelled) return;
        setObjectUrl(URL.createObjectURL(blob));
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Errore caricamento allegato');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, filename]);

  // Cleanup solo allo smontaggio: revoca l'ultimo Object URL vivo tramite
  // il setter funzionale (non la variabile `objectUrl` catturata alla
  // creazione dell'effect, che sarebbe sempre null essendo le dipendenze []).
  useEffect(() => {
    return () => {
      setObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, []);

  if (!filename) return null;

  return (
    <div className={bordered ? 'mt-3 pt-3 border-top' : ''}>
      <strong className="d-block mb-2">{attachmentEntry.label || 'Allegato'}: {filename}</strong>
      {loading && <div className="text-center text-muted small py-3"><Loader2 className="icon-spin me-1" size={16} /> Caricamento allegato...</div>}
      {error && <div className="text-danger small">{error}</div>}
      {!loading && !error && objectUrl && isPdf && (
        // Altezza in proporzione A4 (1:1.414) invece di un valore fisso: si
        // adatta alla larghezza reale della colonna invece di un'altezza
        // arbitraria scollegata dalla larghezza disponibile.
        <embed type="application/pdf" src={objectUrl} style={{ width: '100%', aspectRatio: '1 / 1.414', border: '1px solid #dee2e6', borderRadius: '4px' }} />
      )}
      {!loading && !error && objectUrl && (
        <a href={objectUrl} download={filename} className="btn btn-sm btn-outline-secondary mt-2">
          <Download className="me-1" size={16} /> Scarica
        </a>
      )}
    </div>
  );
}

// Pannello anteprima SEND/POSTAL: niente template renderizzato (questi canali
// non hanno un body HTML/markdown risolto come EMAIL/PEC/APP_IO — per POSTAL
// il body non è mai il contenuto reale inviato, vedi gotcha in CLAUDE.md), solo
// indirizzo fisico risolto (4 colonne, sempre obbligatorie per questi canali)
// + un'anteprima inline per ciascun allegato configurato. Stessa barra sfoglia
// di WizRecipientPreviewPanel sopra, sullo stesso stato condiviso
// wizPreviewIndex/setWizPreviewIndex (un solo indice, due render a seconda del
// canale) — nessuno stato interno proprio.
function WizAddressAttachmentPreviewPanel({
  wizValidRows,
  wizPreviewIndex,
  setWizPreviewIndex,
  wizPostalAddressColumn,
  wizPostalMunicipalityColumn,
  wizPostalZipColumn,
  wizPostalProvinceColumn,
  wizAttachments,
  campaignId,
  apiFetch,
  singleMode = false,
}: {
  wizValidRows: Record<string, string>[];
  wizPreviewIndex: number;
  setWizPreviewIndex: React.Dispatch<React.SetStateAction<number>>;
  wizPostalAddressColumn: string;
  wizPostalMunicipalityColumn: string;
  wizPostalZipColumn: string;
  wizPostalProvinceColumn: string;
  wizAttachments: Array<{ key: string; label: string; labelColumn?: string }>;
  campaignId: string | null;
  apiFetch: ApiFetch;
  singleMode?: boolean;
}): React.JSX.Element {
  const row = wizValidRows[wizPreviewIndex];

  return (
    <div>
      <h4 className="h6 fw-bold text-dark mb-2">Anteprima Destinatari ({wizValidRows.length} totali)</h4>
      <p className="small text-muted mb-3">Sfoglia i record validi del CSV per verificare indirizzo e allegato reale prima dell'invio.</p>

      <div className="d-flex align-items-center justify-content-between p-2 border rounded bg-light mb-3">
        <button
          className="btn btn-sm btn-outline-secondary"
          disabled={wizPreviewIndex === 0}
          onClick={() => setWizPreviewIndex(i => Math.max(0, i - 1))}
        >
          <ChevronLeft size={16} /> Prec.
        </button>
        <span className="small fw-bold">Record {wizPreviewIndex + 1} di {wizValidRows.length}</span>
        <button
          className="btn btn-sm btn-outline-secondary"
          disabled={wizPreviewIndex >= wizValidRows.length - 1}
          onClick={() => setWizPreviewIndex(i => Math.min(wizValidRows.length - 1, i + 1))}
        >
          Succ. <ChevronRight size={16} />
        </button>
      </div>

      {row && (
        <div className="border rounded p-3" style={{ background: '#f8fafc' }}>
          <div className="mb-2 text-muted" style={{ fontSize: '0.85rem' }}>
            <strong>Indirizzo:</strong> {row[wizPostalAddressColumn] || 'N/A'}<br />
            <strong>Comune:</strong> {row[wizPostalMunicipalityColumn] || 'N/A'} &nbsp;
            <strong>CAP:</strong> {row[wizPostalZipColumn] || 'N/A'} &nbsp;
            <strong>Provincia:</strong> {row[wizPostalProvinceColumn] || 'N/A'}
          </div>
          {wizAttachments.map((entry, idx) => (
            <WizAttachmentInlinePreview
              key={entry.key || idx}
              campaignId={campaignId}
              row={row}
              attachmentEntry={entry}
              apiFetch={apiFetch}
              singleMode={singleMode}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function App(): React.JSX.Element {
  const [token, setToken] = useState<string | null>(localStorage.getItem('comunicapa_token'));
  const [username, setUsername] = useState<string | null>(localStorage.getItem('comunicapa_username'));
  const [displayName, setDisplayName] = useState<string | null>(localStorage.getItem('comunicapa_display_name'));
  const [role, setRole] = useState<string | null>(localStorage.getItem('comunicapa_role'));
  const [canUsePostal, setCanUsePostal] = useState<boolean>(localStorage.getItem('comunicapa_can_use_postal') === 'true');
  // apiFetch con identità stabile: legge il token dell'ultimo render (ref
  // aggiornato nel primo layout effect di App, prima di qualunque altro).
  const tokenRef = useRef(token);
  useLayoutEffect(() => { tokenRef.current = token; }, [token]);
  const [apiFetch] = useState<ApiFetch>(() => createApiFetch(() => tokenRef.current, () => handleLogout('expired')));
  // Configurazione SALVATA (shell e viste fuori da Impostazioni): i moduli di
  // Impostazioni restano stato proprio e la aggiornano solo dopo un salvataggio.
  const config = useAppConfig(apiFetch, token);
  const { mailConfigs, ioServices, ioServicesLoaded, postalProviders, templates } = config;
  const fetchMailConfigs = config.reloadMailConfigs;
  const fetchTemplates = config.reloadTemplates;
  const fetchIoServices = config.reloadIoServices;
  const fetchPostalProviders = config.reloadPostalProviders;
  // Verifica Domicili: tracciato, job aperto e storico sopravvivono alla vista
  // (il polling del job prosegue anche fuori vista).
  const domicileVerif = useDomicileVerificationStore(apiFetch, ioServices);
  // Impostazioni: moduli non salvati ed esiti sopravvivono all'uscita dalla vista.
  const settings = useSettingsStore(apiFetch, token, role, config);
  // Clic su una voce che porta alla route già aperta (la route non cambia):
  // le viste che vogliono ricaricare osservano il contatore.
  const [sameRouteClick, setSameRouteClick] = useState(0);
  // La route (dall'indirizzo) è l'unica fonte della vista: cambia solo con
  // navigate() o con Indietro/Avanti (listener popstate).
  const [route, setRoute] = useState<Route>(() => pathToRoute(window.location.pathname, window.location.hash) ?? { view: 'dashboard' });
  const view: View = route.view;
  // Epoca di navigazione: cresce a ogni cambio di route; i flussi asincroni la
  // confrontano per non scrivere/navigare dopo che l'utente è andato altrove.
  const navEpoch = useRef(0);
  // Ultima route impostata (da navigate o popstate), sempre aggiornata: un
  // flusso asincrono che naviga dopo un await (es. 404 dopo navigate verso la
  // bozza) non deve confrontarsi con la route vecchia della sua closure.
  const routeRef = useRef<Route>(route);
  // Route derivate per gli effetti di caricamento per vista (Task 5).
  const detailRouteId = route.view === 'campaign-detail' ? route.campaignId : null;
  const draftRouteId = route.view === 'invio-massivo-wizard' && route.draftId ? route.draftId : null;
  // Vista "Esito reinvio": il job viene dall'indirizzo (refresh, Indietro/Avanti).
  const resendJobId = route.view === 'reinvio-esito' ? route.resendJobId : null;

  const openGuida = useLatestCallback((anchor?: string) => {
    const target: Route = { view: 'guida', guidaAnchor: anchor || null };
    // Stessa ancora già aperta: la route non cambia, si riporta la sezione in vista.
    if (anchor && routeKey(routeRef.current) === routeKey(target)) {
      document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
      return;
    }
    navigate(target);
  });

  const guidaLink = useCallback((anchor: string) => (
    <a
      className="btn btn-link btn-sm p-0 ms-2 align-baseline text-decoration-none"
      title="Apri la guida su questo argomento"
      href={routeToPath({ view: 'guida', guidaAnchor: anchor || null })}
      onClick={(e) => { if (!isPlainClick(e)) return; e.preventDefault(); openGuida(anchor); }}
    >
      <HelpCircle size={14} className="me-1" />Guida
    </a>
  ), [openGuida]);
  // Dettaglio campagna aperto: stato in store, vivo anche fuori dalla vista.
  const campaignsStore = useCampaignsStore({ apiFetch });
  const { fetchCampaigns, patchCampaign } = campaignsStore;
  const detail = useCampaignDetailStore({
    apiFetch,
    token,
    navigate: (target, opts) => navigate(target, opts),
    navEpoch,
    fetchCampaigns,
    patchCampaign,
  });
  const {
    setSelectedCampaignId, selectedCampaignIdRef, setCampaign,
    loadCampaignDetail,
  } = detail;
  const [appVersion, setAppVersion] = useState<string>('');
  const [isLdapMock, setIsLdapMock] = useState<boolean>(false);
  const [backendStatus, setBackendStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [brandLogoUrl, setBrandLogoUrl] = useState<string | null>(null);
  const [brandName, setBrandName] = useState<string>(DEFAULT_BRAND_NAME);
  const [brandSubtitle, setBrandSubtitle] = useState<string>('Amministrazione & Gestione Invii');

  // Filtri, pagina e risultati delle viste che sopravvivono a Indietro/Avanti.
  const memory = useViewMemory();

  // Arricchimento Tracciati: job, log in diretta, upload e conversione in
  // campagna vivono in App (sopravvivono all'uscita dalla vista).
  const enrichment = useEnrichmentStore(apiFetch, token);


  const wasBackendOfflineRef = useRef(false);
  useEffect(() => {
    const checkBackend = () => {
      fetch(`${API_BASE}/version`)
        .then((r) => {
          if (!r.ok) throw new Error('not ok');
          return r.json();
        })
        .then((d: { version?: string; isLdapMock?: boolean }) => {
          setAppVersion(d.version ?? 'dev');
          setIsLdapMock(d.isLdapMock ?? false);
          setBackendStatus('online');
          // Riconnessione dopo un down: i fetch falliti durante quella finestra
          // (Impostazioni, config canali/motori per il wizard) sono rimasti
          // fermi sull'ultimo stato — senza questo refetch un operatore che
          // apre "Nuova Campagna" subito dopo un riavvio backend non vede
          // alcun motore configurato, invio impossibile (bug reale segnalato
          // dal vivo). Solo se token già presente (sennò niente da ricaricare).
          if (wasBackendOfflineRef.current && token) {
            settings.fetchSettings();
            fetchMailConfigs();
            fetchPostalProviders();
            settings.fetchPostalAuthorizedUsers();
            fetchIoServices();
          }
          wasBackendOfflineRef.current = false;
        })
        .catch(() => {
          setBackendStatus('offline');
          wasBackendOfflineRef.current = true;
        });
    };
    checkBackend();
    const intervalId = setInterval(checkBackend, 15000);
    return () => clearInterval(intervalId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    fetch(`${API_BASE}/branding`)
      .then((r) => r.json())
      .then((b: { name?: string; subtitle?: string; logoUrl?: string | null }) => {
        if (b.name) {
          setBrandName(b.name);
        }
        if (b.subtitle) {
          setBrandSubtitle(b.subtitle);
        }
        // logo: path relativo al backend o URL esterno assoluto.
        // brand.favicon vale solo per il portale cittadini: il backoffice tiene l'icona ComunicaPA fissa.
        if (b.logoUrl) {
          setBrandLogoUrl(/^https?:\/\//i.test(b.logoUrl) ? b.logoUrl : `${API_BASE}${b.logoUrl}`);
        }
      })
      .catch(() => { /* branding default */ });
  }, []);

  // Login form state
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);


  const [, setInitialVersion] = useState<string | null>(null);
  const [newVersionAvailable, setNewVersionAvailable] = useState<string | null>(null);

  const { highlightCampaignId, setHighlightCampaignId, highlightScrolledRef } = memory.list;

  // Wizard: stato in store, vivo anche fuori dalla vista (wizard non salvato, Duplica).
  const wizard = useWizardStore({
    apiFetch,
    navigate: (target, opts) => navigate(target, opts),
    navEpoch,
    currentRoute: () => routeRef.current,
    fetchCampaigns,
    token,
    route,
    config,
  });
  const {
    addWizSingleAttachmentSlot, applyManualChannelConfig, commitCurrentManualRow,
    downloadErrorsCsv, handleSaveWizardDraft, handleWizAdvanceToStep5, handleWizCsvChange,
    handleWizLaunch, handleWizManualSubmit, handleWizMappingChange, handleWizTestSend,
    handleWizUploadAttachments, handleWizValidation, isFirstRowOfChannel, isManualRowFormInvalid,
    needsWizSinglePhysicalAddress, parseCsvFile, removeManualRow, removeWizSingleAttachmentSlot,
    resetWizard, runWizAnprCheck, setManualRowOverride, setSingleAddress, setSingleAppIoActive,
    setSingleCf, setSingleCountry, setSingleEmail, setSingleFirstName, setSingleInadAddress,
    setSingleInadForced, setSingleMunicipality, setSinglePaymentImporto, setSinglePaymentIuv,
    setSinglePaymentScadenza, setSinglePec, setSingleProvince, setSingleRegistroImpreseNoPec,
    setSingleSurname, setSingleZip, setWizAppIoBodyOverride, setWizAppIoDifferentiate,
    setWizAppIoMode, setWizAppIoServiceId, setWizAppIoSubjectOverride, setWizAttachmentFilter,
    setWizAttachmentSearch, setWizAttachments, setWizBody, setWizCampaignAccessReload,
    setWizCampaignId, setWizChannel, setWizCsvFile, setWizCsvHasHeaders, setWizCsvHeaders,
    setWizCsvRows, setWizDesc, setWizIsLegalValue, setWizLastFocusedField, setWizMailConfigId,
    setWizMapping, setWizName, setWizPaymentAmountCol, setWizPaymentAmountType,
    setWizPaymentDueDateCol, setWizPaymentEnabled, setWizPaymentNoticeCol, setWizPaymentPayeeCol,
    setWizPaymentPayeeStatic, setWizPaymentPayeeType, setWizPdfFiles, setWizPecReserveMailConfigId,
    setWizPhysicalCommunicationType, setWizPostalAddressColumn, setWizPostalAgolNomeNotificante,
    setWizPostalAgolNumeroCronologico, setWizPostalAgolSecondoTentativo,
    setWizPostalAgolTipoNotificante, setWizPostalCodiceContratto, setWizPostalColorPrint,
    setWizPostalCountryColumn, setWizPostalDuplex, setWizPostalIdCoverPage,
    setWizPostalMunicipalityColumn, setWizPostalProvinceColumn, setWizPostalReturnReceipt,
    setWizPostalServiceType, setWizPostalUserDataColumn, setWizPostalZipColumn,
    setWizPreviewChannelTab, setWizPreviewIndex, setWizProtocolla, setWizSingleMode, setWizStep,
    setWizSubject, setWizTaxonomyCode, setWizTestForm, singleAddress, singleAnprCheckedCf,
    singleAnprLoading, singleAppIoActive, singleCf, singleCountry, singleEmail, singleFirstName,
    singleInadAddress, singleInadForced, singleMunicipality, singlePaymentImporto,
    singlePaymentIuv, singlePaymentScadenza, singlePec, singleProvince, singleRegistroImpreseNoPec,
    singleSurname, singleZip, startEditManualRow, syncAndGoToStep, unsignedDecision,
    updateWizSingleAttachmentSlot, wizAccess, wizAppIoBodyLen, wizAppIoBodyLenInvalid,
    wizAppIoBodyMissingAttachmentPlaceholder, wizAppIoBodyOverride, wizAppIoDifferentiate,
    wizAppIoMode, wizAppIoServiceId, wizAppIoSubjectLen, wizAppIoSubjectLenInvalid,
    wizAppIoSubjectOverride, wizAttachmentCount, wizAttachmentFilter, wizAttachmentProgress,
    wizAttachmentSearch, wizAttachments, wizBody, wizCampaignId, wizChannel, wizColumnOptionLabel,
    wizCsvFile, wizCsvHasHeaders, wizCsvHeaders, wizCsvRows, wizDesc, wizDraftSaving,
    wizGroupChannels, wizGroupIndex, wizIsLegalValue, wizLastFocusedField, wizLastSyncedHeaders,
    wizLastSyncedMapping, wizLoadingDraft, wizMailConfigId, wizManualRows, wizMapping,
    wizMaxReachedStep, wizName, wizPaymentAmountCol, wizPaymentAmountType, wizPaymentDueDateCol,
    wizPaymentEnabled, wizPaymentNoticeCol, wizPaymentPayeeCol, wizPaymentPayeeStatic,
    wizPaymentPayeeType, wizPdfFiles, wizPecReserveMailConfigId, wizPhysicalCommunicationType,
    wizPostalAddressColumn, wizPostalAgolNomeNotificante, wizPostalAgolNumeroCronologico,
    wizPostalAgolSecondoTentativo, wizPostalAgolTipoNotificante, wizPostalCodiceContratto,
    wizPostalColorPrint, wizPostalCountryColumn, wizPostalDuplex, wizPostalIdCoverPage,
    wizPostalMunicipalityColumn, wizPostalProvinceColumn, wizPostalReturnReceipt,
    wizPostalServiceType, wizPostalTestAppIo, wizPostalTestInad, wizPostalUserDataColumn,
    wizPostalZipColumn, wizPreviewChannelTab, wizPreviewIndex, wizPreviewLoading, wizPreviewResult,
    wizPrimaryBodyMissingAttachmentPlaceholder, wizProtocolla, wizSavedAfterLeavingRef,
    wizSendSubjectColumnTooLong, wizSendSubjectLenInvalid, wizSending, wizSignatureJobStatus,
    wizSingleAttachmentSlots, wizSingleMode, wizSingleNeedsTemplateStep, wizStep, wizSubject,
    wizSubjectHasAttachmentPlaceholder, wizTaxonomyCode, wizTestAttachmentReady, wizTestCampaignId,
    wizTestError, wizTestForm, wizTestHistory, wizTestSendAllowed, wizTestSubmitting,
    wizUploadProgress, wizUploadedAttachmentFiles, wizValidRows, wizValidationErrors,
    wizValidationWarnings,
  } = wizard;

  // Admin sempre autorizzato; un 'user' solo se presente nell'elenco
  // caricato al login (canUsePostal) — gate solo UX, il controllo reale
  // resta server-side in launch()/launchTestSend().
  const canSelectPostal = role === 'admin' || canUsePostal;
  const subjectInputRef = useRef<HTMLInputElement>(null);

  const insertTokenIntoSubject = (token: string) => {
    const input = subjectInputRef.current;
    if (!input) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    const value = input.value;
    const newValue = value.substring(0, start) + ` ${token} ` + value.substring(end);
    setWizSubject(newValue);
    setTimeout(() => {
      input.focus();
      const newCursorPos = start + token.length + 2; // +2 for surrounding spaces
      input.setSelectionRange(newCursorPos, newCursorPos);
    }, 0);
  };


  // Tab delle Impostazioni: viene dall'indirizzo (/impostazioni/:tab).
  const activeSettingsTab: SettingsTab = route.view === 'impostazioni' ? (route.settingsTab ?? 'personalizzazione') : 'personalizzazione';
  // Ultimo tab aperto: la voce di menu "Impostazioni" ci torna, stessa fonte
  // per href (Ctrl+clic, nuova scheda) e clic.
  const [lastSettingsTab, setLastSettingsTab] = useState<SettingsTab>('personalizzazione');
  useEffect(() => {
    if (route.view === 'impostazioni') setLastSettingsTab(activeSettingsTab);
  }, [route.view, activeSettingsTab]);
  // Sidebar mobile (≤991px): il CSS la nasconde con translateX finché body non ha .bo-sidebar-open
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    document.body.classList.toggle('bo-sidebar-open', sidebarOpen);
    return () => document.body.classList.remove('bo-sidebar-open');
  }, [sidebarOpen]);





  // Auto-refresh degli elenchi campagne (dashboard "Attività Recenti" e "Campagne
  // Massive"): fetchCampaigns() girava solo una volta al login ([token]) — una
  // campagna che passa da "In coda" a "Completata" lato server (worker BullMQ)
  // non si vedeva mai aggiornata in queste liste senza ricaricare la pagina
  // (a differenza del dettaglio campagna, che già fa polling quando in corso).
  useEffect(() => {
    if (!token || (view !== 'dashboard' && view !== 'invio-massivo')) return;
    const timer = setInterval(() => {
      fetchCampaigns();
    }, 5000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [token, view]);


  useEffect(() => {
    if (token) {
      if (isJwtExpired(token)) {
        handleLogout('expired');
        return;
      }
      fetchCampaigns();
      fetchMailConfigs();
      fetchPostalProviders();
      settings.fetchPostalAuthorizedUsers();
      fetchIoServices();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [token]);

  useEffect(() => {
    const checkVersion = async () => {
      try {
        const rawBase = (window as Window & { __COMUNICAPA_CONFIG__?: { apiBase?: string } }).__COMUNICAPA_CONFIG__?.apiBase || API_BASE || '';
        const rootBase = rawBase.replace(/\/admin\/?$/, '').replace(/\/api\/?$/, '');
        const targetUrl = rootBase ? `${rootBase}/version` : '/version';
        const res = await fetch(targetUrl);
        if (res.ok) {
          const data = await res.json();
          if (data?.version) {
            setInitialVersion((prev) => {
              if (!prev) return data.version;
              if (prev !== data.version) {
                setNewVersionAvailable(data.version);
              }
              return prev;
            });
          }
        }
      } catch {
        // ignora errori temporanei
      }
    };
    checkVersion();
    const timer = setInterval(checkVersion, 60000);
    return () => clearInterval(timer);
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  useEffect(() => { if (token) fetchTemplates(); }, [token]);

  // Impostazioni salvate al login (e a ogni riconnessione backend, vedi checkBackend):
  // config salvata e moduli di Impostazioni.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch* dello store: identità nuova a ogni render; il trigger è la sessione
  useEffect(() => { settings.fetchSettings(); }, [token]);

  // Ultimo utente che ha avuto una sessione in questa scheda (sopravvive al
  // logout): un login di un utente diverso azzera i dati in memoria.
  const lastSessionUserRef = useRef<string | null>(username);
  const clearSessionMemory = () => {
    navEpoch.current++;
    resetWizard();
    wizSavedAfterLeavingRef.current = null;
    selectedCampaignIdRef.current = null;
    setSelectedCampaignId(null);
    setCampaign(null);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError(null);
    try {
      const res = await fetch(`${ADMIN_API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUsername, password: loginPassword }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || 'Credenziali non valide o servizio LDAP non disponibile.');
      }

      const data = await res.json();
      // Utente diverso dall'ultimo della scheda (sessione scaduta o Esci, poi
      // login di un altro): wizard e dettaglio in memoria sono del precedente.
      // Azzerati nello stesso batch del token, così gli effetti d'ingresso
      // ricaricano la route per il nuovo utente.
      if (lastSessionUserRef.current !== null && lastSessionUserRef.current !== data.username) clearSessionMemory();
      lastSessionUserRef.current = data.username;
      localStorage.setItem('comunicapa_token', data.access_token);
      localStorage.setItem('comunicapa_username', data.username);
      if (data.displayName) {
        localStorage.setItem('comunicapa_display_name', data.displayName);
        setDisplayName(data.displayName);
      } else {
        localStorage.removeItem('comunicapa_display_name');
        setDisplayName(null);
      }
      localStorage.setItem('comunicapa_role', data.role);
      localStorage.setItem('comunicapa_can_use_postal', String(!!data.canUsePostal));

      setToken(data.access_token);
      setUsername(data.username);
      setRole(data.role);
      setCanUsePostal(!!data.canUsePostal);
      // Nessuna navigazione: la route resta quella dell'indirizzo (link diretto
      // o sessione scaduta); la correzione d'avvio gira all'arrivo del token.
    } catch (err) {
      if (err instanceof TypeError) {
        setLoginError('Impossibile contattare il server. Verificare che il backend sia avviato.');
      } else {
        setLoginError(errorMessage(err, 'Errore durante il login'));
      }
    } finally {
      setLoginLoading(false);
    }
  };

  // voluntary (Esci): torna a "/" con replace. expired (401/token scaduto):
  // l'indirizzo resta, dopo il nuovo login si torna lì.
  const handleLogout = useLatestCallback((reason: 'voluntary' | 'expired') => {
    localStorage.removeItem('comunicapa_token');
    localStorage.removeItem('comunicapa_username');
    localStorage.removeItem('comunicapa_display_name');
    localStorage.removeItem('comunicapa_role');
    localStorage.removeItem('comunicapa_can_use_postal');
    setToken(null);
    setUsername(null);
    setDisplayName(null);
    setRole(null);
    setCanUsePostal(false);
    if (reason === 'voluntary') navigate({ view: 'dashboard' }, { origin: 'auto', intent: 'redirect' });
  });



  // Ricerca IUN SEND: voce di menu solo con la apiKey PN di ricerca configurata
  // (Impostazioni → SEND). Riletto all'uscita dalle Impostazioni.
  // Tre stati: 'unknown' finché non arriva una risposta valida. Errore di rete
  // o risposta non ok (500, 403) non cambiano lo stato: niente rinvio, la
  // vista mostra il caricamento; solo un "enabled: false" esplicito rinvia.
  // Nuova sessione (login, cambio utente): si riparte da 'unknown'.
  const [sendIunLookup, setSendIunLookup] = useState<Tri>('unknown');
  const inSettingsView = view === 'impostazioni';
  useEffect(() => { setSendIunLookup('unknown'); }, [token]);
  useEffect(() => {
    if (!token || inSettingsView) return;
    let alive = true; // risposta per una sessione già chiusa: ignorata
    apiFetch('/send-iun-lookup/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((d: { enabled?: boolean } | null) => { if (d && alive) setSendIunLookup(d.enabled === true ? 'yes' : 'no'); })
      .catch(() => { /* rete: resta lo stato precedente */ });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, inSettingsView]);
  // Guardie di vista (anche dopo Indietro/Avanti, che non passa da
  // resolveNavigation): IUN disattivata, vista solo admin per un operatore.
  // Navigate in un effetto: questo, la correzione d'avvio e (eccezioni
  // accettate) la conversione dell'Arricchimento (job completato -> wizard) e
  // il ritorno da /campagne/nuova alla bozza salvata dopo l'uscita. Solo con
  // sessione: da sloggati l'indirizzo resta dietro il login. Idempotenti
  // (StrictMode): navigate verso la dashboard già corrente non fa nulla.
  useEffect(() => {
    if (!token) return;
    const blocked = (view === 'ricerca-iun-send' && sendIunLookup === 'no') || (ADMIN_ONLY_VIEWS.has(view) && role !== 'admin');
    if (blocked && routeRef.current.view === view) navigate({ view: 'dashboard' }, { origin: 'auto', intent: 'redirect' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- navigate non memoizzata: il trigger sono vista, flag, ruolo e sessione
  }, [token, view, sendIunLookup, role]);

  useEffect(() => {
    if (!token) return;
    const sendHeartbeat = () => {
      apiFetch('/presence/heartbeat', { method: 'POST' }).catch(() => {});
    };
    sendHeartbeat();
    const timer = setInterval(sendHeartbeat, 60000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Reagisce al completamento (in background) della conversione in campagna
  // richiesta da handleEnrichCreateCampaignConfirm: apre il wizard su
  // successo, mostra l'errore su fallimento.
  useEffect(() => {
    if (!enrichment.enrichAwaitingConversionJobId) return;
    const job = enrichment.enrichJobs.find((j) => j.id === enrichment.enrichAwaitingConversionJobId);
    if (!job) return;
    if (job.campaignConversionStatus === 'done' && job.campaignId) {
      enrichment.setEnrichAwaitingConversionJobId(null);
      // Navigava già da qui (via prefillWizardFrom). Solo se l'operatore non è
      // andato altrove dopo la richiesta (epoca invariata): la bozza resta
      // comunque raggiungibile da Lista Campagne. La carica l'effetto della bozza.
      const stale = enrichment.enrichConversionStaleRef.current;
      if (!stale || stale()) return;
      navigate({ view: 'invio-massivo-wizard', draftId: job.campaignId }, { origin: 'auto' });
    } else if (job.campaignConversionStatus === 'failed') {
      enrichment.setEnrichAwaitingConversionJobId(null);
      alert(job.campaignConversionError || 'Creazione bozza campagna fallita');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- navigate/setter letti dal render corrente; il trigger sono job e attesa
  }, [enrichment.enrichJobs, enrichment.enrichAwaitingConversionJobId]);

  // Al ritorno dal dettaglio campagna alla lista, la riga della campagna appena
  // vista viene evidenziata per qualche secondo e portata in vista
  // (CampaignListView; il ref "già scorsa" sta in memory.list).
  const prevViewRef = useRef(view);
  useEffect(() => {
    if (prevViewRef.current === 'campaign-detail' && view === 'invio-massivo' && selectedCampaignIdRef.current) {
      highlightScrolledRef.current = false;
      setHighlightCampaignId(selectedCampaignIdRef.current);
    } else if (view !== 'invio-massivo') {
      setHighlightCampaignId(null);
    }
    prevViewRef.current = view;
  }, [view, setHighlightCampaignId, selectedCampaignIdRef, highlightScrolledRef]);
  useEffect(() => {
    if (!highlightCampaignId) return;
    const t = setTimeout(() => setHighlightCampaignId(null), 4000);
    return () => clearTimeout(t);
  }, [highlightCampaignId, setHighlightCampaignId]);

  // Valori del render più recente letti da navigate: scritti in un effetto
  // (mai letti durante il render), così anche i rinvii dopo un await vedono
  // ruolo, flag IUN e wizard aggiornati invece della closure del clic.
  const navCtxRef = useRef<Pick<NavContext, 'role' | 'sendIunLookup' | 'wizardInMemory'>>({ role, sendIunLookup: 'unknown', wizardInMemory: null });
  useEffect(() => {
    navCtxRef.current = {
      role,
      sendIunLookup,
      wizardInMemory: { mode: wizSingleMode ? 'singolo' : 'massivo', campaignId: wizCampaignId },
    };
  });

  // Unico punto che cambia indirizzo e vista: decisione da resolveNavigation
  // (navigation.ts), poi epoca, cronologia, reset d'azione, scroll, route.
  // keepEpoch: solo per l'indirizzo che segue la bozza dentro lo stesso wizard
  // (nuova → bozza, bozza del canale successivo di un gruppo): il flusso di
  // salvataggio/lancio in corso resta valido e prosegue.
  // lastPushRef: ultimo push (chiavi da/a) senza altre scritture della
  // cronologia dopo; un rinvio verso la voce appena lasciata (es. dettaglio
  // non accessibile aperto dalla Lista) torna indietro invece di aggiungere
  // una seconda voce uguale.
  const lastPushRef = useRef<{ from: string; to: string } | null>(null);
  const navigate = useLatestCallback((target: Route | null, opts: { origin?: NavOrigin; intent?: NavIntent; keepEpoch?: boolean } = {}): void => {
    const origin = opts.origin ?? 'click';
    const decision = resolveNavigation(target, {
      origin,
      intent: opts.intent,
      current: routeRef.current,
      ...navCtxRef.current,
      lastPush: lastPushRef.current,
    });
    const next = decision.route;
    const prevKey = routeKey(routeRef.current);
    if (!opts.keepEpoch && (routeKey(next) !== prevKey || decision.resetWizard || decision.resetViewState)) navEpoch.current++;
    routeRef.current = next;
    const history = browserHistory();
    const path = routeToPath(next);
    if (decision.history !== 'none') lastPushRef.current = decision.history === 'push' ? { from: prevKey, to: routeKey(next) } : null;
    if (decision.history === 'push') history.push(path);
    else if (decision.history === 'replace') history.replace(path);
    // Il popstate che segue trova routeRef già allineato e non fa nulla.
    // Accettato: Avanti dopo questo rinvio riapre una volta la pagina che
    // ha fallito (la voce resta in avanti), che rinvia di nuovo.
    else if (decision.history === 'back') history.back();
    else if (origin === 'boot') {
      // Stessa route ma indirizzo non canonico (es. /impostazioni/personalizzazione, slash finale).
      const cur = history.current();
      if (cur.pathname + cur.hash !== path) history.replace(path);
    }
    if (decision.resetWizard) {
      wizard.resetWizard();
      if (next.view === 'invio-massivo-wizard' && 'wizardMode' in next && next.wizardMode === 'singolo') setWizSingleMode(true);
    }
    // Reset di stato d'ingresso: solo entrando da un'azione, mai con Indietro/Avanti.
    if (decision.resetViewState) {
      if (next.view === 'audit-logs') memory.audit.reset();
      else if (next.view === 'cerca-domicilio') memory.cercaDomicilio.reset();
    }
    if (decision.scrollTop) window.scrollTo(0, 0);
    setRoute(next);
    if (origin === 'click' && routeKey(next) === prevKey) setSameRouteClick(n => n + 1);
    // Clic su un link alla campagna già aperta: la route non cambia, quindi
    // l'effetto del dettaglio non riparte; si aggiornano i dati (stessa
    // campagna: filtri e pagina restano).
    if (origin === 'click' && next.view === 'campaign-detail' && routeKey(next) === prevKey && token) {
      void detail.loadCampaignDetail(next.campaignId, navEpoch.current);
    }
  });

  // Indietro/Avanti: solo route dall'indirizzo + epoca, nessuno stato dalla closure.
  useEffect(() => {
    const history = browserHistory();
    return history.onPop(() => {
      lastPushRef.current = null;
      const cur = history.current();
      const parsed = pathToRoute(cur.pathname, cur.hash);
      const next: Route = parsed ?? { view: 'dashboard' };
      // Eccezione voluta a "la history si scrive solo via navigate": indirizzo
      // sconosciuto o non canonico (es. /impostazioni/xyz, slash finale) ->
      // replace con la forma canonica, senza nuova voce.
      if (!isCanonicalPath(cur.pathname, cur.hash)) history.replace(routeToPath(next));
      if (routeKey(next) === routeKey(routeRef.current)) return;
      routeRef.current = next;
      navEpoch.current++;
      setRoute(next);
    });
  }, []);

  // Ogni cambio di route (navigate o Indietro/Avanti) chiude le finestre
  // globali della shell: Abbinamento OCR da CSV (non durante la scrittura:
  // resta aperta con l'esito), sidebar mobile. Dettaglio Notifica e menu tag
  // destinatari si chiudono da sé (NotificationDetailProvider, CampaignDetailView).
  const currentRouteKey = routeKey(route);
  useEffect(() => {
    if (!detail.ocrImportWritingRef.current) detail.setOcrImportOpen(false);
    setSidebarOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ref e setter dello store stabili; il trigger è la route
  }, [currentRouteKey]);

  // Titolo della scheda: vista (dettaglio: nome campagna), ente, prodotto.
  const titleCampaignName = detailRouteId && detail.selectedCampaignId === detailRouteId ? detail.campaignName : null;
  useEffect(() => {
    document.title = documentTitle(view, { ente: brandName === DEFAULT_BRAND_NAME ? null : brandName, campaignName: titleCampaignName });
  }, [view, brandName, titleCampaignName]);

  // Correzione d'avvio dell'indirizzo (route sconosciuta, vista non permessa,
  // forma non canonica), una volta per token: all'avvio con sessione e dopo
  // ogni login. Navigate in un effetto: vedi l'elenco sopra le guardie di vista.
  const bootCorrectedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!token || bootCorrectedFor.current === token) return;
    bootCorrectedFor.current = token;
    const cur = browserHistory().current();
    navigate(pathToRoute(cur.pathname, cur.hash), { origin: 'boot' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una volta per token; navigate legge ruolo e route dai ref aggiornati
  }, [token]);


  // Dettaglio campagna: carica a ogni ingresso sulla route (clic, Indietro/
  // Avanti, refresh, link diretto dopo il login). Guardia idempotente contro la
  // doppia esecuzione di StrictMode; azzerata uscendo, così il rientro ricarica.
  const detailLoadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!detailRouteId || !token) { detailLoadedFor.current = null; return; }
    const key = `${detailRouteId}|${token}`;
    if (detailLoadedFor.current === key) return;
    detailLoadedFor.current = key;
    void loadCampaignDetail(detailRouteId, navEpoch.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trigger: route + token; i caricatori non sono memoizzati
  }, [detailRouteId, token]);





  // Link vero: href reale (Ctrl/Maiusc/clic centrale li gestisce il browser),
  // clic semplice navigazione interna. `after` = effetti extra del clic semplice.
  const linkProps = useCallback((target: Route, opts: { origin?: NavOrigin; intent?: NavIntent; after?: () => void } = {}) => ({
    href: routeToPath(target),
    onClick: (e: React.MouseEvent) => {
      if (!isPlainClick(e)) return;
      e.preventDefault();
      navigate(target, { origin: opts.origin, intent: opts.intent });
      opts.after?.();
    },
  }), [navigate]);

  // Contesto per shell e viste: identità stabili per i callback, valore nuovo
  // solo quando cambia uno dei dati esposti.
  const [{ captureEpoch }] = useState(() => makeEpoch(navEpoch));
  const currentRoute = useCallback(() => routeRef.current, []);
  const appCtx = useMemo<AppContextValue>(() => ({
    token, role, username, displayName, canUsePostal, canSelectPostal, handleLogout, apiFetch,
    route, view, navigate, linkProps, currentRoute, captureEpoch,
    brandName, brandLogoUrl, brandSubtitle, backendStatus, appVersion, isLdapMock, sendIunLookup,
    openGuida, guidaLink, config, wizard, detail, campaignsStore, memory, domicileVerif, enrichment, settings, sameRouteClick,
  }), [
    token, role, username, displayName, canUsePostal, canSelectPostal, handleLogout, apiFetch,
    route, view, navigate, linkProps, currentRoute, captureEpoch,
    brandName, brandLogoUrl, brandSubtitle, backendStatus, appVersion, isLdapMock, sendIunLookup,
    openGuida, guidaLink, config, wizard, detail, campaignsStore, memory, domicileVerif, enrichment, settings, sameRouteClick,
  ]);

  // Render Guest Login View
  if (!token) {
    return (
      <div className="login-page-wrapper">
        <div className="login-glow-1"></div>
        <div className="login-glow-2"></div>
        <div className="login-card">
          <div className="login-header">
            <div className="login-logo-container">
              {brandLogoUrl ? (
                <img src={brandLogoUrl} alt={brandName} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
              ) : (
                <Building2 />
              )}
            </div>
            <h1 className="login-title">{brandName}</h1>
            <p className="login-subtitle">{brandSubtitle || 'Amministrazione & Gestione Invii'}</p>
            <span className="login-product">
              <img src="/favicon.svg" alt="" width={20} height={20} />
              ComunicaPA
            </span>
          </div>
          <div className="login-body">
            {backendStatus === 'offline' && (
              <div className="login-error-alert" role="alert">
                <AlertTriangle /> Backend non raggiungibile. Attendere l'avvio dello stack o verificare i log.
              </div>
            )}
            <form onSubmit={handleLogin}>
              {loginError && (
                <div className="login-error-alert" role="alert">
                  <AlertTriangle /> {loginError}
                </div>
              )}
              <div className="login-form-group">
                <label className="login-label" htmlFor="username">Utente (sAMAccountName)</label>
                <div className="login-input-wrapper">
                  <input
                    type="text"
                    id="username"
                    className="login-input"
                    placeholder="Es: admin, operator"
                    value={loginUsername}
                    onChange={(e) => setLoginUsername(e.target.value)}
                    required
                  />
                  <span className="login-input-icon"><User /></span>
                </div>
              </div>
              <div className="login-form-group">
                <label className="login-label" htmlFor="password">Password AD/LDAP</label>
                <div className="login-input-wrapper">
                  <input
                    type="password"
                    id="password"
                    className="login-input"
                    placeholder="••••••••"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    required
                  />
                  <span className="login-input-icon"><Lock /></span>
                </div>
              </div>
              <button
                type="submit"
                className="login-button"
                disabled={loginLoading}
              >
                {loginLoading ? (
                  <>
                    <Loader2 className="icon-spin" /> Accesso in corso...
                  </>
                ) : (
                  <>
                    Accedi con Active Directory
                  </>
                )}
              </button>
            </form>
          </div>
          {isLdapMock && (
            <div className="login-footer">
              <div className="login-footer-text">
                Sviluppo locale: usa <code className="login-footer-code">admin/admin</code> o <code className="login-footer-code">operator/operator</code>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Render Shell Layout for Authenticated Users
  return (
    <AppContext value={appCtx}>
    <div className="bo-shell-root">
      {/* Sidebar navigation */}
      <aside className="bo-sidebar">
        <a className="bo-sidebar-brand" style={{ cursor: 'pointer', color: 'inherit', textDecoration: 'none' }} {...linkProps({ view: 'dashboard' })}>
          <span className="bo-sidebar-brand-mark">
            {brandLogoUrl ? (
              <img src={brandLogoUrl} alt={config.entityName} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
            ) : (
              <Building2 className="bo-brand-logo-fallback text-warning" />
            )}
          </span>
          <span className="bo-sidebar-brand-copy">
            <span className="bo-sidebar-brand-title">{config.entityName}</span>
            <span className="bo-sidebar-brand-subtitle">{config.subtitle}</span>
          </span>
        </a>

        <nav className="bo-nav" onClick={() => setSidebarOpen(false)}>
          <div className="bo-nav-section-title">Operativo</div>
          <a
            className={`bo-nav-item ${view === 'dashboard' ? 'is-active' : ''}`}
            {...linkProps({ view: 'dashboard' })}
          >
            <LineChartIcon />
            <span>Dashboard</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'invio-massivo-wizard' && wizSingleMode ? 'is-active' : ''}`}
            {...linkProps({ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'singolo' }, { intent: 'new-wizard' })}
          >
            <Send />
            <span>Invio Manuale</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'invio-massivo-wizard' && !wizSingleMode ? 'is-active' : ''}`}
            {...linkProps({ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' }, { intent: 'new-wizard' })}
          >
            <Mails />
            <span>Invio Massivo</span>
          </a>
          <a
            className={`bo-nav-item ${(view === 'invio-massivo' || view === 'campaign-detail') ? 'is-active' : ''}`}
            {...linkProps({ view: 'invio-massivo' })}
          >
            <List />
            <span>Lista Campagne</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'notifiche-ricerca' ? 'is-active' : ''}`}
            {...linkProps({ view: 'notifiche-ricerca' })}
          >
            <Search />
            <span>Ricerca Notifiche</span>
          </a>
          {sendIunLookup === 'yes' && (
            <a
              className={`bo-nav-item ${view === 'ricerca-iun-send' ? 'is-active' : ''}`}
              {...linkProps({ view: 'ricerca-iun-send' })}
            >
              <FileSearch />
              <span>Ricerca IUN SEND</span>
            </a>
          )}

          <div className="bo-nav-section-title">Utility</div>
          <a
            className={`bo-nav-item ${view === 'statistiche' ? 'is-active' : ''}`}
            {...linkProps({ view: 'statistiche' })}
          >
            <PieChartIcon />
            <span>Statistiche</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'cerca-domicilio' ? 'is-active' : ''}`}
            {...linkProps({ view: 'cerca-domicilio' })}
          >
            <MapPin />
            <span>Verifica Anagrafica</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'verifica-domicili' ? 'is-active' : ''}`}
            {...linkProps({ view: 'verifica-domicili' })}
          >
            <UserCheck />
            <span>Verifica Domicili Digitali</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'template-dashboard' ? 'is-active' : ''}`}
            {...linkProps({ view: 'template-dashboard' })}
          >
            <FileText />
            <span>Template</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'arricchimento' ? 'is-active' : ''}`}
            {...linkProps({ view: 'arricchimento' })}
          >
            <Sparkles />
            <span>Arricchimento Tracciati</span>
          </a>

          <div className="bo-nav-section-title">Sistema</div>
          {role === 'admin' && (
            <a
              className={`bo-nav-item ${view === 'impostazioni' ? 'is-active' : ''}`}
              href={routeToPath({ view: 'impostazioni', settingsTab: lastSettingsTab === 'personalizzazione' ? null : lastSettingsTab })}
              onClick={(e) => { if (!isPlainClick(e)) return; e.preventDefault(); navigate({ view: 'impostazioni', settingsTab: lastSettingsTab === 'personalizzazione' ? null : lastSettingsTab }); }}
            >
              <SlidersHorizontal />
              <span>Impostazioni</span>
            </a>
          )}
          <a
            className={`bo-nav-item ${view === 'audit-logs' ? 'is-active' : ''}`}
            {...linkProps({ view: 'audit-logs' })}
          >
            <History />
            <span>Registro Attività</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'guida' ? 'is-active' : ''}`}
            {...linkProps({ view: 'guida', guidaAnchor: null })}
          >
            <HelpCircle />
            <span>Guida</span>
          </a>
        </nav>

        <div className="bo-sidebar-meta mt-auto">
          <span className={`bo-sidebar-status-dot ${backendStatus}`}></span>
          <span className={`bo-sidebar-meta-label ${backendStatus === 'offline' ? 'offline' : ''}`}>
            {backendStatus === 'online' ? 'Online' : backendStatus === 'offline' ? 'Offline' : 'Verifica...'}
            {import.meta.env.DEV ? ' (Dev Mode)' : ''}
          </span>
          {appVersion && (
            <a
              className="bo-sidebar-version"
              href="https://github.com/Comune-di-Montesilvano/ComunicaPA"
              target="_blank"
              rel="noopener noreferrer"
              title="Repository GitHub ComunicaPA"
            >
              <ExternalLink className="me-1" size={14} />{appVersion}
            </a>
          )}
        </div>
      </aside>

      {/* Backdrop mobile: chiude la sidebar toccando fuori */}
      <button
        type="button"
        className="bo-sidebar-backdrop"
        aria-label="Chiudi menu"
        onClick={() => setSidebarOpen(false)}
      ></button>

      {/* Topbar */}
      <header className="bo-topbar">
        <button
          type="button"
          className="bo-topbar-hamburger"
          aria-label={sidebarOpen ? 'Chiudi menu' : 'Apri menu'}
          aria-expanded={sidebarOpen}
          onClick={() => setSidebarOpen((o) => !o)}
        >
          <Menu />
        </button>
        {/* Nome campagna libero fino a 255 caratteri: una riga sola, troncato con
            i puntini (testo intero nel tooltip), così Guida e azioni restano visibili. */}
        <h2
          className="bo-topbar-title h5 mb-0 text-dark fw-bold"
          title={view === 'campaign-detail' && detail.campaignName ? `Lista Campagne / ${detail.campaignName}` : undefined}
        >
          {view === 'dashboard' && 'Dashboard'}
          {view === 'invio-massivo' && 'Lista Campagne'}
          {view === 'invio-massivo-wizard' && (wizSingleMode ? 'Wizard Invio Singolo' : 'Wizard Nuova Campagna')}
          {view === 'statistiche' && 'Statistiche e Andamento'}
          {view === 'notifiche-ricerca' && 'Ricerca Notifiche'}
          {view === 'template-dashboard' && 'Template'}
          {view === 'arricchimento' && 'Arricchimento Tracciati'}
          {view === 'impostazioni' && 'Impostazioni di Sistema'}
          {view === 'audit-logs' && 'Registro Attività'}
          {view === 'guida' && 'Guida'}
          {view === 'reinvio-esito' && 'Reinvio con indirizzi aggiornati'}
          {view === 'campaign-detail' && (
            <>
              <button type="button" className="btn btn-sm btn-outline-secondary bo-topbar-back" onClick={() => navigate({ view: 'invio-massivo' })} title="Torna a Lista Campagne">
                <ArrowLeft size={14} aria-hidden="true" />Lista Campagne
              </button>
              {detail.campaignName || '...'}
            </>
          )}
        </h2>
        {view !== 'guida' && guidaLink(
          view === 'invio-massivo-wizard'
            ? (wizSingleMode ? GUIDA_WIZARD_SINGOLO : GUIDA_WIZARD_MASSIVO)
            : (GUIDA_PER_VISTA[view] ?? ''),
        )}

        <div className="bo-topbar-actions ms-auto d-flex align-items-center gap-3">
          <span className="bo-topbar-product">
            <img src="/favicon.svg" alt="" width={22} height={22} />
            ComunicaPA
          </span>
          <div className="d-flex align-items-center gap-2">
            <span className="user-initials-avatar" style={{ width: '28px', height: '28px', fontSize: '10px' }}>
              {(displayName || username)?.slice(0, 2).toUpperCase()}
            </span>
            <div className="d-none d-md-block" style={{ lineHeight: 1.1 }}>
              <div className="small fw-bold text-dark">{displayName || username}</div>
              <div className="small text-muted text-uppercase" style={{ fontSize: '9px' }}>{role}</div>
            </div>
          </div>
          <button
            onClick={() => handleLogout('voluntary')}
            className="btn btn-outline-danger btn-sm border-0 px-2"
          >
            <LogOut /> Logout
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="bo-content">
        <div className="bo-content-inner">
        <NotificationDetailProvider>

          {/* VIEW: DASHBOARD */}
          {view === 'dashboard' && <DashboardRouteView />}

              {/* VIEW: INVIO MASSIVO */}
          {view === 'invio-massivo' && <CampaignListView />}
          {/* VIEW: WIZARD INVIO MASSIVO */}
          {view === 'invio-massivo-wizard' && draftRouteId !== null && wizLoadingDraft === draftRouteId && (
            <div className="card shadow-sm bg-white p-4 text-center text-muted" role="status">
              <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
              Caricamento bozza…
            </div>
          )}
          {view === 'invio-massivo-wizard' && !(draftRouteId !== null && wizLoadingDraft === draftRouteId) && (
            <div className="card shadow-sm bg-white p-4">
              {/* Step Navigation Indicators */}
              <div className="d-flex justify-content-between align-items-center mb-4 border-bottom pb-3">
                <div className="d-flex align-items-center gap-2">
                  <h3 className="h5 mb-0 fw-bold text-dark"><Wand2 className="me-2 text-primary" />Procedura Guidata Campagna</h3>
                </div>
                <div className="d-flex gap-2">
                  <button className="btn btn-outline-primary btn-sm" onClick={handleSaveWizardDraft} disabled={wizDraftSaving}>
                    <Save className="me-1" />{wizDraftSaving ? 'Salvataggio...' : 'Salva bozza'}
                  </button>
                  <button className="btn btn-outline-secondary btn-sm" onClick={() => {
                    // Wizard mai salvato: la sua voce esce dalla cronologia (replace).
                    navigate({ view: 'invio-massivo' }, wizCampaignId ? undefined : { origin: 'auto', intent: 'leave-wizard' });
                    setWizCampaignId(null);
                  }}>
                    <X className="me-1" /> Annulla
                  </button>
                </div>
              </div>

              {/* Steps Progress Header — clickable when already visited */}
              <div className="d-flex justify-content-between mb-4 text-center" style={{ fontSize: '0.82rem' }}>
                {(wizSingleMode
                  ? (wizSingleNeedsTemplateStep
                      ? [
                          { n: 1, label: '1. Dettagli & Destinatario' },
                          { n: 4, label: '2. Template' },
                          { n: 6, label: '3. Anteprima e Invio' },
                        ]
                      : [
                          { n: 1, label: '1. Dettagli & Destinatario' },
                          { n: 6, label: '2. Anteprima e Invio' },
                        ])
                  : [
                      { n: 1, label: '1. Dettagli & Canale' },
                      { n: 2, label: '2. Caricamento File' },
                      { n: 3, label: '3. Mappatura & Validazione' },
                      { n: 4, label: '4. Template & Anteprima' },
                      { n: 5, label: '5. Upload Allegati' },
                      { n: 6, label: '6. Anteprima e Invio' },
                    ]
                ).map(({ n, label }) => {
                  const isBackward = n < wizStep;
                  const isMaxReached = n <= wizMaxReachedStep;
                  const forwardGateApplies = n >= 4;
                  const structureUnchanged =
                    wizLastSyncedHeaders !== null &&
                    JSON.stringify(wizCsvHeaders) === JSON.stringify(wizLastSyncedHeaders) &&
                    JSON.stringify(wizMapping) === JSON.stringify(wizLastSyncedMapping);

                  const clickable = isBackward || (isMaxReached && (!forwardGateApplies || structureUnchanged));

                  return (
                    <div
                      key={n}
                      className={`col pb-2 border-bottom-2 ${
                        wizStep === n
                          ? 'border-primary fw-bold text-primary border-bottom'
                          : clickable
                          ? 'border-success text-success fw-semibold border-bottom'
                          : n <= wizMaxReachedStep
                          ? 'border-secondary text-muted border-bottom opacity-75'
                          : 'text-muted'
                      }`}
                      style={{
                        cursor: clickable ? 'pointer' : n <= wizMaxReachedStep ? 'not-allowed' : 'default',
                        userSelect: 'none',
                        transition: 'color 0.15s'
                      }}
                      onClick={async () => {
                        if (n < wizStep) {
                          setWizStep(n);
                        } else if (clickable) {
                          if (wizSingleMode && wizStep === 1) {
                            // In modalità singola solo handleWizSingleSubmit ricostruisce il
                            // CSV/allegati/mappatura sintetici dai campi del form (Step 1) —
                            // syncWizDraftAndRecipients da solo non lo fa. Senza passare da qui,
                            // un click in avanti sulla tab-bar dopo un'edit allo Step 1 perdeva
                            // silenziosamente la modifica (finding 3 review finale).
                            await handleWizManualSubmit(n);
                          } else {
                            await syncAndGoToStep(n);
                          }
                        }
                      }}
                      title={
                        wizStep === n
                          ? undefined
                          : clickable
                          ? `Vai al passo ${n}`
                          : n <= wizMaxReachedStep
                          ? 'Le colonne del file sono cambiate — ripassa dalla Mappatura per confermare'
                          : undefined
                      }
                    >
                      {wizStep !== n && clickable && <Check className="me-1" style={{ fontSize: '0.7rem' }} />}
                      {wizStep !== n && n <= wizMaxReachedStep && !clickable && <Lock className="me-1" style={{ fontSize: '0.7rem' }} />}
                      {label}
                    </div>
                  );
                })}
              </div>

              {wizStep === 1 && wizSingleMode && (
                <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
                  <div className="d-flex align-items-center justify-content-between mb-3 pb-2 border-bottom">
                    <div>
                      <h4 className="h5 fw-bold text-dark mb-1">Passo 1: Dettagli & Destinatario</h4>
                      <p className="small text-muted mb-0">Configura i dati anagrafici, il canale di invio e gli allegati per questo specifico destinatario.</p>
                    </div>
                    <div className="d-flex align-items-center gap-2">
                      <button
                        className="btn btn-outline-primary px-3 fw-medium d-flex align-items-center gap-2"
                        onClick={() => commitCurrentManualRow()}
                        disabled={!singleCf.trim() || isManualRowFormInvalid}
                        title={isManualRowFormInvalid ? 'Completa correttamente i dati del destinatario' : undefined}
                      >
                        <Plus size={16} /> Aggiungi destinatario
                      </button>
                      <button
                        className="btn btn-primary px-4 fw-medium d-flex align-items-center gap-2"
                        onClick={() => handleWizManualSubmit()}
                        disabled={
                          (wizManualRows.length === 0 && (!singleCf.trim() || isManualRowFormInvalid)) ||
                          (wizManualRows.length >= 1 && !wizName.trim()) ||
                          (wizManualRows.length + (singleCf.trim() ? 1 : 0) >= 2 && isAutoSingleName(wizName))
                        }
                      >
                        Conferma e Invia <ArrowRight size={16} />
                      </button>
                    </div>
                  </div>

                  {wizManualRows.length >= 1 && (
                    <div className="mb-3" style={{ maxWidth: '420px' }}>
                      <label className="form-label small fw-bold">Nome della Campagna *</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        placeholder="Es: Ordinanza 123/2026 — lotto SEND"
                        value={wizName}
                        onChange={e => setWizName(e.target.value)}
                        required
                      />
                      <div className="form-text small text-muted">
                        Da quando aggiungi più di un destinatario, il nome campagna va scelto a mano (come per l'invio massivo).
                      </div>
                      {wizManualRows.length + (singleCf.trim() ? 1 : 0) >= 2 && isAutoSingleName(wizName) && (
                        <div className="form-text small text-danger">
                          Con più destinatari non è un invio singolo: cambia il nome della campagna.
                        </div>
                      )}
                    </div>
                  )}

                  {wizManualRows.length >= 20 && (
                    <div className="alert alert-warning d-flex align-items-start gap-2 mb-3">
                      <AlertCircle size={16} className="mt-1 flex-shrink-0" />
                      <div>
                        Hai già {wizManualRows.length} destinatari in lista. Per lotti di queste dimensioni conviene il caricamento da CSV (più veloce da correggere/riverificare) — puoi comunque continuare ad aggiungere righe da qui se preferisci.
                      </div>
                    </div>
                  )}

                  {(() => {
                    const hasDiverted = wizManualRows.some(r => manualRowEffectiveChannel(r) !== r.channel);
                    const hasNonPec = wizManualRows.some(r => manualRowEffectiveChannel(r) !== 'PEC');
                    if (!hasDiverted || !hasNonPec) return null;
                    return (
                      <div className="alert alert-warning d-flex align-items-start gap-2 mb-3">
                        <AlertCircle size={16} className="mt-1 flex-shrink-0" />
                        <div>
                          Il lotto ha destinatari con domicili digitali eterogenei (alcuni dirottati da INAD su PEC, altri no) — valuta SEND: gestisce entrambi i casi in un solo canale, senza dividere il lancio in più bucket.
                        </div>
                      </div>
                    );
                  })()}

                  {wizManualRows.length > 0 && (
                    <div className="card shadow-sm border-0 rounded-3 p-3 mb-3 bg-white">
                      <h5 className="h6 fw-bold text-secondary text-uppercase tracking-wider mb-2">
                        Destinatari aggiunti ({wizManualRows.length})
                      </h5>
                      <div className="table-responsive">
                        <table className="table table-sm align-middle mb-0">
                          <thead>
                            <tr>
                              <th>CF/P.IVA</th>
                              <th>Nominativo</th>
                              <th>Canale effettivo</th>
                              <th>Allegato</th>
                              <th></th>
                            </tr>
                          </thead>
                          <tbody>
                            {wizManualRows.map(row => (
                              <tr key={row.id}>
                                <td className="font-monospace small">{row.cf}</td>
                                <td>{[row.surname, row.firstName].filter(Boolean).join(' ')}</td>
                                <td>
                                  {manualRowEffectiveChannel(row) !== row.channel ? (
                                    <span className="badge bg-info-subtle text-info-emphasis">Dirottato su PEC (INAD)</span>
                                  ) : (
                                    <span className="text-muted small">{row.channel}</span>
                                  )}
                                </td>
                                <td>
                                  {wizSingleAttachmentSlots.length === 0 ? (
                                    <span className="text-muted small">—</span>
                                  ) : (
                                    wizSingleAttachmentSlots.map(slot => (
                                      <div key={slot.id} className="d-flex align-items-center gap-1 mb-1">
                                        <span className="small text-muted" style={{ minWidth: '90px' }}>{slot.label}:</span>
                                        {row.attachmentOverrides[slot.id] ? (
                                          <span className="small text-success">{row.attachmentOverrides[slot.id].name}</span>
                                        ) : (
                                          <span className="small text-muted">comune</span>
                                        )}
                                        <input
                                          type="file"
                                          accept=".pdf"
                                          className="form-control form-control-sm"
                                          style={{ maxWidth: '160px' }}
                                          onChange={(e) => setManualRowOverride(row.id, slot.id, e.target.files?.[0] || null)}
                                        />
                                      </div>
                                    ))
                                  )}
                                </td>
                                <td className="text-end">
                                  <button type="button" className="btn btn-sm btn-outline-secondary me-1" onClick={() => startEditManualRow(row)}>
                                    <Pencil size={14} />
                                  </button>
                                  <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => removeManualRow(row.id)}>
                                    <Trash2 size={14} />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* SEZIONE 1: Dati Destinatario (A tutta larghezza) */}
                  <div className="card shadow-sm border-0 rounded-3 p-3 mb-3 bg-white">
                    <h5 className="h6 fw-bold text-secondary text-uppercase tracking-wider mb-2">Dati Destinatario</h5>
                    <div className="row g-3 align-items-end">
                      <div className="col-md-6">
                        <label className="form-label small fw-bold text-dark mb-1" htmlFor="s_cf">
                          Codice Fiscale / P.IVA <span className="text-danger">*</span>
                        </label>
                        <div className="input-group">
                          <span className="input-group-text bg-light border-end-0"><Contact size={16} className="text-muted" /></span>
                          <input
                            type="text"
                            id="s_cf"
                            className="form-control border-start-0 ps-0 fw-semibold"
                            placeholder="Inserisci CF o P.IVA"
                            maxLength={16}
                            style={{ letterSpacing: '0.5px' }}
                            value={singleCf}
                            onChange={(e) => {
                              const v = e.target.value.toUpperCase();
                              setSingleCf(v);
                              if (wizManualRows.length === 0) {
                                const fullName = [singleSurname.trim(), singleFirstName.trim()].filter(Boolean).join(' ');
                                setWizName(fullName ? `Invio singolo a ${fullName}` : (v ? `Invio singolo a ${v}` : ''));
                              }
                              if (v !== singleAnprCheckedCf) {
                                setSingleInadForced(false);
                                setSingleInadAddress('');
                                setSingleAppIoActive(false);
                                setWizAppIoMode('none');
                                setSingleRegistroImpreseNoPec(false);
                              }
                            }}
                          />
                          <button
                            className="btn btn-outline-primary fw-medium"
                            type="button"
                            disabled={!isValidCfOrPiva(singleCf) || singleAnprLoading}
                            onClick={runWizAnprCheck}
                          >
                            {singleAnprLoading ? <Loader2 className="icon-spin me-1" size={16} /> : null}
                            Carica dati PDND
                          </button>
                        </div>
                      </div>
                      <div className="col-md-3">
                        <label className="form-label small fw-bold text-dark mb-1" htmlFor="s_surname">
                          Cognome / Ragione Sociale <span className="text-danger">*</span>
                        </label>
                        <input
                          type="text"
                          id="s_surname"
                          className="form-control"
                          placeholder="Cognome o Società"
                          value={singleSurname}
                          onChange={(e) => {
                            const v = e.target.value;
                            setSingleSurname(v);
                            if (wizManualRows.length === 0) {
                              const fullName = [v.trim(), singleFirstName.trim()].filter(Boolean).join(' ');
                              setWizName(fullName ? `Invio singolo a ${fullName}` : (singleCf ? `Invio singolo a ${singleCf}` : ''));
                            }
                          }}
                        />
                      </div>
                      <div className="col-md-3">
                        <label className="form-label small fw-bold text-dark mb-1" htmlFor="s_firstname">
                          Nome
                        </label>
                        <input
                          type="text"
                          id="s_firstname"
                          className="form-control"
                          placeholder="Nome"
                          value={singleFirstName}
                          onChange={(e) => {
                            const v = e.target.value;
                            setSingleFirstName(v);
                            if (wizManualRows.length === 0) {
                              const fullName = [singleSurname.trim(), v.trim()].filter(Boolean).join(' ');
                              setWizName(fullName ? `Invio singolo a ${fullName}` : (singleCf ? `Invio singolo a ${singleCf}` : ''));
                            }
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Resto delle impostazioni disposto sotto a due colonne */}
                  <div className="row g-3">
                    {/* COLONNA SINISTRA: Canale e Configurazione */}
                    <div className="col-lg-7">
                      <div className="card shadow-sm border-0 rounded-3 p-3 mb-3 bg-white">
                        <h5 className="h6 fw-bold text-secondary text-uppercase tracking-wider mb-2">Canale di Invio e Configurazione</h5>
                        
                        <div className="mb-3">
                          <label className="form-label small fw-bold text-dark mb-1">Canale di Invio Principale *</label>
                          <select
                            className="form-select"
                            value={wizChannel}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                              const newChan = e.target.value as Campaign['channelType'];
                              setWizChannel(newChan);
                              setWizMailConfigId(prev => {
                                if (prev) return prev;
                                const defaultCfg = mailConfigs.find(c => c.type === newChan && c.active && c.isDefault)
                                  ?? mailConfigs.find(c => c.type === newChan && c.active);
                                return defaultCfg?.id || '';
                              });
                              if (newChan === 'SEND') setWizProtocolla(true);
                              if (newChan !== 'SEND' && newChan !== 'APP_IO' && wizAppIoMode === 'none') {
                                setWizPaymentEnabled(false);
                              }
                              if (!isFirstRowOfChannel(newChan)) applyManualChannelConfig(newChan);
                            }}
                          >
                            {(['EMAIL', 'PEC', 'APP_IO', 'SEND', 'POSTAL'] as const)
                              .filter(key => !singleInadForced || key === 'PEC' || key === 'SEND')
                              .filter(key => key !== 'POSTAL' || canSelectPostal)
                              .map(key => (
                                <option key={key} value={key}>
                                  {getChannelMeta(key).label}
                                </option>
                              ))}
                          </select>
                          {singleInadForced && (
                            <div className="alert alert-success border-0 bg-success-subtle text-success py-2 px-3 small d-flex align-items-center gap-2 mt-2 mb-0">
                              <CheckCircle2 size={16} />
                              <span>
                                {wizChannel === 'SEND'
                                  ? `Domicilio digitale INAD trovato (${singleInadAddress}): invio impostato su SEND.`
                                  : `Domicilio digitale INAD trovato (${singleInadAddress}): canale limitato a PEC o SEND.`}
                              </span>
                            </div>
                          )}
                          {singleRegistroImpreseNoPec && (
                            <div className="alert alert-warning border-0 bg-warning-subtle text-warning-emphasis py-2 px-3 small d-flex align-items-center gap-2 mt-2 mb-0">
                              <AlertTriangle size={16} />
                              <span>
                                Nessuna PEC trovata su Registro Imprese per questa Partita IVA. Indirizzo sede
                                camerale compilato automaticamente: seleziona il canale POSTAL o SEND per usarlo.
                              </span>
                            </div>
                          )}
                        </div>

                        {wizChannel === 'EMAIL' && (
                          <div className="mb-3">
                            <label className="form-label small fw-bold text-dark mb-1" htmlFor="s_email">
                              Indirizzo Email <span className="text-danger">*</span>
                            </label>
                            <input
                              type="email"
                              id="s_email"
                              className="form-control"
                              placeholder="esempio@dominio.it"
                              value={singleEmail}
                              onChange={(e) => setSingleEmail(e.target.value)}
                            />
                            {singleEmail.trim() && !isValidEmailFormat(singleEmail) && (
                              <div className="form-text text-danger small mt-1">Formato e-mail non valido.</div>
                            )}
                          </div>
                        )}
                        {wizChannel === 'PEC' && (
                          <div className="mb-3">
                            <label className="form-label small fw-bold text-dark mb-1" htmlFor="s_pec">
                              Indirizzo PEC <span className="text-danger">*</span>
                            </label>
                            <input
                              type="email"
                              id="s_pec"
                              className="form-control"
                              placeholder="esempio@pec.it"
                              value={singlePec}
                              disabled={singleInadForced}
                              onChange={(e) => setSinglePec(e.target.value)}
                            />
                            {singlePec.trim() && !isValidEmailFormat(singlePec) && (
                              <div className="form-text text-danger small mt-1">Formato PEC non valido.</div>
                            )}
                          </div>
                        )}

                        {!isFirstRowOfChannel(wizChannel) && (
                          <div className="form-text small text-muted mb-3">
                            Configurazione già impostata per questo canale (prima riga aggiunta) — verrà riusata.
                          </div>
                        )}

                        {(wizChannel === 'EMAIL' || wizChannel === 'PEC') && isFirstRowOfChannel(wizChannel) && (
                          <div className="mb-3">
                            <label className="form-label small fw-bold text-dark mb-1">Server di Invio / Mittente *</label>
                            <SearchableSelect
                              className="form-select"
                              value={wizMailConfigId}
                              onChange={setWizMailConfigId}
                              placeholder="-- Seleziona Configurazione Mittente --"
                              options={mailConfigs
                                .filter(c => c.type === wizChannel && c.active)
                                .map(c => ({ value: c.id, label: `${c.name} (${c.fromAddress})`, isDefault: c.isDefault }))}
                            />
                            {mailConfigs.filter(c => c.type === wizChannel && c.active).length === 0 && (
                              <div className="form-text text-danger small mt-1">
                                Attenzione: non ci sono configurazioni attive per il canale {wizChannel}. Creane una nelle impostazioni.
                              </div>
                            )}
                          </div>
                        )}

                        {wizChannel === 'APP_IO' && isFirstRowOfChannel(wizChannel) && (
                          <div className="mb-3">
                            <label className="form-label small fw-bold text-dark mb-1">Servizio App IO Associato *</label>
                            <SearchableSelect
                              className="form-select"
                              value={wizAppIoServiceId}
                              onChange={setWizAppIoServiceId}
                              placeholder="-- Seleziona Servizio App IO --"
                              options={ioServices.map(s => ({ value: s.id, label: s.nome, isDefault: s.isDefault }))}
                            />
                          </div>
                        )}

                        {wizChannel === 'SEND' && isFirstRowOfChannel(wizChannel) && (
                          <div className="d-flex flex-column gap-3">
                            <div>
                              <label className="form-label small fw-bold text-dark mb-1">Tassonomia SEND *</label>
                              <SearchableSelect
                                className="form-select"
                                value={wizTaxonomyCode}
                                onChange={setWizTaxonomyCode}
                                placeholder="-- Seleziona tassonomia --"
                                options={config.sendTaxonomies
                                  .filter(t => t.code.endsWith(wizPaymentEnabled ? 'P' : 'N'))
                                  .map(t => ({ value: t.code, label: `${t.label} - ${t.code}`, isDefault: t.isDefault }))}
                              />
                              {config.sendTaxonomies.filter(t => t.code.endsWith(wizPaymentEnabled ? 'P' : 'N')).length === 0 && (
                                <div className="form-text text-danger small mt-1">
                                  Nessuna tassonomia {wizPaymentEnabled ? 'con pagamento (P)' : 'senza pagamento (N)'} abilitata. Configurale in Impostazioni → SEND.
                                </div>
                              )}
                            </div>
                            <div>
                              <label className="form-label small fw-bold text-dark mb-1">Tipo comunicazione fisica (fallback se la consegna digitale fallisce)</label>
                              <select
                                className="form-select"
                                value={wizPhysicalCommunicationType}
                                onChange={e => setWizPhysicalCommunicationType(e.target.value as 'AR_REGISTERED_LETTER' | 'REGISTERED_LETTER_890')}
                              >
                                <option value="AR_REGISTERED_LETTER">Raccomandata A/R</option>
                                <option value="REGISTERED_LETTER_890">Notifica ex L.890/1982</option>
                              </select>
                            </div>
                          </div>
                        )}

                        {wizChannel === 'POSTAL' && isFirstRowOfChannel(wizChannel) && (() => {
                          const activeProvider = postalProviders.find((p) => p.active);
                          const enabledTypes = activeProvider?.enabledServiceTypes ?? [];
                          const contrattiPerTipo = activeProvider?.contratti.filter((c) => wizPostalServiceType.startsWith(c.tipologia)) ?? [];
                          const resolvedContract = wizPostalServiceType ? resolvePostalContract(contrattiPerTipo, wizPostalCodiceContratto) : 'none';
                          return (
                            <div className="row g-3">
                              {!activeProvider && (
                                <div className="col-12">
                                  <div className="alert alert-warning small mb-0">
                                    Nessun provider di postalizzazione attivo — configuralo e testalo in Impostazioni → Postalizzazione prima di lanciare questa campagna.
                                  </div>
                                </div>
                              )}
                              <div className={contrattiPerTipo.length > 0 ? 'col-md-6' : 'col-md-12'}>
                                <label className="form-label small fw-bold text-dark mb-1">Tipo di invio *</label>
                                <select className="form-select" value={wizPostalServiceType} required disabled={enabledTypes.length === 0}
                                  onChange={(e) => {
                                    const st = e.target.value;
                                    setWizPostalServiceType(st);
                                    setWizPostalCodiceContratto('');
                                    if (st.startsWith('Agol')) setWizProtocolla(true);
                                  }}>
                                  <option value="">Seleziona…</option>
                                  {enabledTypes.map((st) => <option key={st} value={st}>{postalServiceTypeLabel(st)}</option>)}
                                </select>
                                {activeProvider && enabledTypes.length === 0 && (
                                  <div className="form-text small text-warning mt-1">Nessuna tipologia abilitata — esegui il Test del provider in Impostazioni.</div>
                                )}
                                {wizPostalServiceType && POSTAL_SERVICE_TYPE_META[wizPostalServiceType] && (
                                  <div className="form-text small text-muted mt-1">{POSTAL_SERVICE_TYPE_META[wizPostalServiceType].description}</div>
                                )}
                              </div>
                              {contrattiPerTipo.length > 0 && (
                                <div className="col-md-6">
                                  <label className="form-label small fw-bold text-dark mb-1">Contratto {contrattiPerTipo.length > 1 ? '*' : ''}</label>
                                  <select className="form-select" value={wizPostalCodiceContratto} required={contrattiPerTipo.length > 1}
                                    onChange={(e) => setWizPostalCodiceContratto(e.target.value)}>
                                    {contrattiPerTipo.length > 1 && <option value="">Seleziona…</option>}
                                    {contrattiPerTipo.map((c) => (
                                      <option key={c.codiceContratto} value={c.codiceContratto}>{c.descrizione} ({c.codiceContratto})</option>
                                    ))}
                                  </select>
                                </div>
                              )}
                              {wizPostalServiceType && resolvedContract === 'none' && (
                                <div className="col-12">
                                  <div className="alert alert-warning py-2 small mt-2 mb-0">
                                    <AlertCircle className="me-1" size={16} />
                                    Nessun contratto configurato per questo Servizio: i destinatari con indirizzo estero verranno esclusi dall'invio (vedi mapping colonna Paese al Passo 3).
                                  </div>
                                </div>
                              )}
                              {resolvedContract !== 'none' && !resolvedContract.estero && (
                                <div className="col-12">
                                  <div className="alert alert-warning py-2 small mt-2 mb-0">
                                    <AlertCircle className="me-1" size={16} />
                                    Il contratto configurato per questo Servizio non supporta l'estero: i destinatari con indirizzo estero verranno esclusi dall'invio (vedi mapping colonna Paese al Passo 3).
                                  </div>
                                </div>
                              )}
                              {wizPostalServiceType.startsWith('Raccomandata') && (
                                <div className="col-12">
                                  <div className="form-check">
                                    <input className="form-check-input" type="checkbox" id="wizSinglePostalAR"
                                      checked={wizPostalReturnReceipt} onChange={(e) => setWizPostalReturnReceipt(e.target.checked)} />
                                    <label className="form-check-label small fw-medium" htmlFor="wizSinglePostalAR">Ricevuta di ritorno (AR)</label>
                                  </div>
                                </div>
                              )}
                              {wizPostalServiceType.startsWith('Agol') && (
                                <div className="col-12">
                                  <div className="form-text small text-muted mb-0">Ricevuta di ritorno (AR) sempre inclusa per Atto Giudiziario: obbligatoria per legge, non disattivabile.</div>
                                </div>
                              )}
                              <div className="col-6">
                                <div className="form-check">
                                  <input className="form-check-input" type="checkbox" id="wizSinglePostalColor"
                                    checked={wizPostalColorPrint} onChange={(e) => setWizPostalColorPrint(e.target.checked)} />
                                  <label className="form-check-label small fw-medium" htmlFor="wizSinglePostalColor">Stampa a colori</label>
                                </div>
                              </div>
                              <div className="col-6">
                                <div className="form-check">
                                  <input className="form-check-input" type="checkbox" id="wizSinglePostalDuplex"
                                    checked={wizPostalDuplex} onChange={(e) => setWizPostalDuplex(e.target.checked)} />
                                  <label className="form-check-label small fw-medium" htmlFor="wizSinglePostalDuplex">Fronte-retro</label>
                                </div>
                              </div>
                              {wizPostalServiceType.startsWith('Agol') && (
                                <div className="col-12 border-top pt-3 mt-1">
                                  <label className="form-label small fw-bold text-secondary text-uppercase mb-2 d-block" style={{ fontSize: '0.7rem', letterSpacing: '0.5px' }}>Opzioni Atto Giudiziario</label>
                                  <div className="row g-2">
                                    <div className="col-md-6">
                                      <label className="form-label small fw-bold text-dark mb-1">Tipologia secondo tentativo di recapito</label>
                                      <select className="form-select" value={wizPostalAgolSecondoTentativo} onChange={(e) => setWizPostalAgolSecondoTentativo(e.target.value as typeof wizPostalAgolSecondoTentativo)}>
                                        <option value="NonRichiedere">Non utilizzato</option>
                                        <option value="Concordato">Concordato</option>
                                        <option value="Automatico">Automatico</option>
                                      </select>
                                    </div>
                                    <div className="col-md-6">
                                      <label className="form-label small fw-bold text-dark mb-1">Tipologia notificante</label>
                                      <select className="form-select" value={wizPostalAgolTipoNotificante} onChange={(e) => setWizPostalAgolTipoNotificante(e.target.value as typeof wizPostalAgolTipoNotificante)}>
                                        <option value="NonUtilizzato">Non utilizzato</option>
                                        <option value="UfficialeGiudiziario">Ufficiale giudiziario</option>
                                        <option value="Procuratore">Procuratore</option>
                                        <option value="ParteIstante">Parte istante</option>
                                      </select>
                                    </div>
                                    <div className="col-md-6">
                                      <label className="form-label small fw-bold text-dark mb-1">Nome notificante</label>
                                      <input type="text" className="form-control" value={wizPostalAgolNomeNotificante} onChange={(e) => setWizPostalAgolNomeNotificante(e.target.value)} placeholder="Inserisci qui il nome del notificante" />
                                    </div>
                                    <div className="col-md-6">
                                      <label className="form-label small fw-bold text-dark mb-1">Numero cronologico atto</label>
                                      <input type="text" className="form-control" value={wizPostalAgolNumeroCronologico} onChange={(e) => setWizPostalAgolNumeroCronologico(e.target.value)} placeholder="Inserisci qui il numero cronologico registrato per questo atto" />
                                    </div>
                                    <div className="col-md-6">
                                      <label className="form-label small fw-bold text-dark mb-1">ID Cover Page</label>
                                      <input type="text" className="form-control" value={wizPostalIdCoverPage} onChange={(e) => setWizPostalIdCoverPage(e.target.value)} placeholder="ID cover page da portale GlobalCom (opzionale)" />
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {needsWizSinglePhysicalAddress && (
                          <div className="mt-3 pt-3 border-top">
                            <label className="form-label small fw-bold text-secondary text-uppercase mb-2 d-block" style={{ fontSize: '0.7rem', letterSpacing: '0.5px' }}>
                              Indirizzo Fisico{wizChannel === 'SEND' ? ' (fallback consegna digitale)' : ''}
                            </label>
                            <div className="row g-2">
                            <div className="col-md-7">
                              <label className="form-label small fw-bold text-dark mb-1">Indirizzo (via e civico) *</label>
                              <input
                                type="text"
                                className="form-control"
                                placeholder="Es: Via Roma 12"
                                value={singleAddress}
                                onChange={(e) => setSingleAddress(e.target.value)}
                              />
                            </div>
                            <div className="col-md-5">
                              <label className="form-label small fw-bold text-dark mb-1">Comune *</label>
                              <input
                                type="text"
                                className="form-control"
                                placeholder="Comune"
                                value={singleMunicipality}
                                onChange={(e) => setSingleMunicipality(e.target.value)}
                              />
                            </div>
                            <div className="col-md-3">
                              <label className="form-label small fw-bold text-dark mb-1">CAP *</label>
                              <input
                                type="text"
                                className="form-control"
                                placeholder="Es: 65015"
                                maxLength={5}
                                value={singleZip}
                                onChange={(e) => setSingleZip(e.target.value)}
                              />
                              {singleZip.trim() && !isValidCap(singleZip) && (
                                <div className="form-text text-danger small mt-1">CAP non valido (5 cifre).</div>
                              )}
                            </div>
                            <div className="col-md-3">
                              <label className="form-label small fw-bold text-dark mb-1">Provincia *</label>
                              <input
                                type="text"
                                className="form-control"
                                placeholder="Es: PE"
                                maxLength={2}
                                value={singleProvince}
                                onChange={(e) => setSingleProvince(e.target.value.toUpperCase())}
                              />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-semibold">
                                Paese
                                {singleAnprCheckedCf === singleCf && singleCountry !== 'Italia' && (
                                  <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle ms-2">Compilato da AIRE</span>
                                )}
                              </label>
                              <select
                                className="form-select form-select-sm"
                                value={singleCountry}
                                onChange={(e) => setSingleCountry(e.target.value)}
                              >
                                {/* Se l'autofill AIRE ha restituito una dicitura Paese che non
                                    combacia con nessuna voce di COUNTRIES (es. apostrofo tipografico
                                    diverso, dicitura non censita), singleCountry resta comunque
                                    valorizzato con la stringa grezza ANPR — senza questa option
                                    extra il <select> ricadrebbe silenziosamente sulla prima voce
                                    (Italia), mostrando "Italia" mentre lo stato React contiene
                                    ancora il valore estero: un destinatario estero apparirebbe/si
                                    comporterebbe come domestico. Operatore deve verificare a mano. */}
                                {singleCountry !== 'Italia' && !(COUNTRIES as readonly string[]).includes(singleCountry) && (
                                  <option value={singleCountry}>{singleCountry} (non riconosciuto — verificare)</option>
                                )}
                                {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
                              </select>
                            </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Allegati */}
                      <div className="card shadow-sm border-0 rounded-3 p-3 mb-3 bg-white">
                        <h5 className="h6 fw-bold text-secondary text-uppercase tracking-wider mb-2">
                          {wizManualRows.length >= 1 ? 'Allegati (comune a tutte le righe)' : 'Allegati'}
                          {(wizChannel === 'SEND' || wizChannel === 'POSTAL') && <span className="text-danger"> *</span>}
                        </h5>
                        {wizManualRows.length >= 1 && (
                          <p className="small text-muted mb-2">
                            Questi file si applicano di default a ogni destinatario del lotto. Puoi caricare un file diverso per una singola riga già aggiunta dalla tabella sottostante (colonna "Allegato").
                          </p>
                        )}

                        {wizChannel === 'SEND' && (
                          <div className="alert alert-info d-flex align-items-start gap-2 mb-3">
                            <AlertCircle size={16} className="mt-1 flex-shrink-0" />
                            <div>
                              I file devono essere firmati digitalmente in formato <strong>PAdES</strong> (firma integrata nel PDF stesso — il formato prodotto dalla maggior parte dei software di firma su documenti .pdf). Il formato .p7m non è utilizzabile su SEND. Un allegato non firmato correttamente viene rilevato dalla verifica automatica dopo il caricamento.
                            </div>
                          </div>
                        )}

                        {wizSingleAttachmentSlots.map((slot, idx) => (
                          // align-items-start: la riga del nome file sotto l'input allunga la
                          // colonna centrale, con "center" nome e cestino scendono a metà.
                          <div className="row g-2 mb-2 align-items-start" key={slot.id}>
                            <div className="col-md-4">
                              <input
                                type="text"
                                className="form-control form-control-sm"
                                placeholder={`Nome allegato ${idx + 1}`}
                                value={slot.label}
                                onChange={(e) => updateWizSingleAttachmentSlot(slot.id, { label: e.target.value })}
                              />
                            </div>
                            <div className="col-md-6">
                              <input
                                type="file"
                                accept=".pdf"
                                className="form-control form-control-sm"
                                onChange={(e) => updateWizSingleAttachmentSlot(slot.id, { file: e.target.files?.[0] || null })}
                              />
                              {/* <input type="file"> non riflette mai un file preselezionato
                                  (limite nativo browser) — al remount (navigazione step
                                  avanti/indietro) torna sempre "Nessun file selezionato"
                                  anche se slot.file in stato è ancora corretto. Mostriamo
                                  il nome dallo stato per non dare l'impressione che sia
                                  andato perso. */}
                              {slot.file && (
                                <div className="form-text small text-success mb-0 d-flex align-items-center gap-1" title={slot.file.name}>
                                  <CheckCircle2 size={12} className="flex-shrink-0" />
                                  <span className="text-truncate" style={{ minWidth: 0 }}>{slot.file.name}</span>
                                </div>
                              )}
                            </div>
                            <div className="col-md-2 text-end">
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger"
                                onClick={() => removeWizSingleAttachmentSlot(slot.id)}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        ))}

                        <div className="mt-2">
                          <button type="button" className="btn btn-sm btn-outline-primary px-3" onClick={addWizSingleAttachmentSlot}>
                            + Aggiungi allegato
                          </button>
                          <div className="form-text small text-muted mt-1">
                            Il caricamento effettivo dei file avviene al momento dell'invio o del test.
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* COLONNA DESTRA: Opzioni di Invio */}
                    <div className="col-lg-5">
                      {/* Opzioni di Invio */}
                      <div className="card shadow-sm border-0 rounded-3 p-3 mb-3 bg-white">
                        <h5 className="h6 fw-bold text-secondary text-uppercase tracking-wider mb-2">Opzioni di Invio</h5>

                        {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && (
                          <div className="card border-0 rounded-3 mb-2 shadow-sm" style={{ background: '#f8f9fc' }}>
                            <div className="card-body p-2">
                              <div className="d-flex align-items-center gap-2 mb-2">
                                <img src={EMBEDDED_LOGOS.APP_IO} alt="App IO" style={{ height: '22px', width: 'auto' }} />
                                <h6 className="fw-bold text-dark mb-0 small">Co-consegna su App IO</h6>
                              </div>
                              {/* La disponibilità reale (checkProfile) si verifica solo al momento
                                  dell'invio — mai gatare la sola VISIBILITÀ dell'opzione al pre-check
                                  "Carica dati PDND" (stesso principio già in uso per il wizard massivo,
                                  dove App IO parallela/esclusiva è sempre selezionabile a prescindere).
                                  Il banner sotto resta solo un'informazione, se già disponibile. */}
                              {singleAppIoActive ? (
                                <div className="alert alert-success border-0 bg-success-subtle text-success py-2 px-3 small d-flex align-items-center gap-2 mb-3">
                                  <CheckCircle2 size={16} />
                                  <span>Servizio App IO attivo per questo destinatario.</span>
                                </div>
                              ) : (
                                <div className="alert alert-secondary border-0 py-2 px-3 small d-flex align-items-center gap-2 mb-3">
                                  <Info size={16} />
                                  <span>Attivazione App IO non verificata per questo destinatario — in modalità Parallela l'invio su {channelLabel(wizChannel)} avviene comunque, App IO solo se il destinatario risulta effettivamente registrato al momento dell'invio.</span>
                                </div>
                              )}
                              <div className="mb-0">
                                <label className="form-label small">Modalità Co-consegna</label>
                                <select
                                  className="form-select form-select-sm"
                                  value={wizAppIoMode}
                                  onChange={e => {
                                    const mode = e.target.value as 'none' | 'parallel' | 'exclusive';
                                    setWizAppIoMode(mode);
                                    if (mode === 'none') setWizPaymentEnabled(false);
                                  }}
                                >
                                  <option value="none">Disabilitata (Invia solo via {channelLabel(wizChannel)})</option>
                                  <option value="parallel" disabled={ioServicesLoaded && ioServices.length === 0}>Parallela (Invia sia via {channelLabel(wizChannel)} che via App IO)</option>
                                  <option value="exclusive" disabled={ioServicesLoaded && ioServices.length === 0}>Esclusiva (Invia su App IO, ripiega su {channelLabel(wizChannel)} se non registrato)</option>
                                </select>
                                {ioServicesLoaded && ioServices.length === 0 && (
                                  <div className="form-text small text-muted">Nessun servizio App IO configurato: co-consegna non disponibile (Impostazioni → App IO).</div>
                                )}
                              </div>
                              {wizAppIoMode !== 'none' && (
                                <div className="mt-3">
                                  <label className="form-label small fw-bold text-dark mb-1">Servizio App IO *</label>
                                  <SearchableSelect
                                    className="form-select"
                                    value={wizAppIoServiceId}
                                    onChange={setWizAppIoServiceId}
                                    placeholder="-- Seleziona Servizio App IO --"
                                    options={ioServices.map(s => ({ value: s.id, label: s.nome, isDefault: s.isDefault }))}
                                  />
                                  {!wizAppIoServiceId && (
                                    <div className="form-text small text-danger">Seleziona il servizio App IO oppure imposta la co-consegna su Disabilitata per proseguire.</div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="card border-0 rounded-3 mb-2 shadow-sm" style={{ background: '#f8f9fc' }}>
                          <div className="card-body p-2">
                            <div className="d-flex align-items-center gap-2 mb-2">
                              <Stamp className="text-secondary" size={18} />
                              <h6 className="fw-bold text-dark mb-0 small">Protocollazione</h6>
                            </div>
                            <div className="form-check mb-0">
                              <input
                                type="checkbox"
                                className="form-check-input"
                                id="wiz_single_protocolla"
                                checked={wizProtocolla}
                                disabled={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType)}
                                onChange={(e) => setWizProtocolla(e.target.checked)}
                              />
                              <label className="form-check-label small fw-bold text-dark mb-0" htmlFor="wiz_single_protocolla">
                                Protocolla questo invio
                              </label>
                            </div>
                            {isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) && (
                              <div className="alert alert-info border-0 bg-info-subtle text-info py-2 px-3 small d-flex align-items-center gap-2 mt-2 mb-0">
                                <Info size={16} />
                                <span>
                                  {wizChannel === 'SEND'
                                    ? 'Obbligatorio per SEND: ogni invio viene registrato sul Protocollo Informatico.'
                                    : 'Obbligatorio per Atto Giudiziario: ogni invio viene registrato sul Protocollo Informatico.'}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="card border-0 rounded-3 mb-2 shadow-sm" style={{ background: '#f8f9fc' }}>
                          <div className="card-body p-2">
                            <div className="d-flex align-items-center gap-2 mb-2">
                              <ShieldCheck className="text-secondary" size={18} />
                              <h6 className="fw-bold text-dark mb-0 small">Valore legale</h6>
                            </div>
                            <div className="form-check mb-0">
                              <input
                                type="checkbox"
                                className="form-check-input"
                                id="wiz_single_legal_value"
                                checked={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) || wizIsLegalValue}
                                disabled={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType)}
                                onChange={(e) => setWizIsLegalValue(e.target.checked)}
                              />
                              <label className="form-check-label small fw-bold text-dark mb-0" htmlFor="wiz_single_legal_value">
                                Campagna a valore legale
                              </label>
                            </div>
                            {isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) ? (
                              <div className="alert alert-info border-0 bg-info-subtle text-info py-2 px-3 small d-flex align-items-center gap-2 mt-2 mb-0">
                                <Info size={16} />
                                <span>Sempre attivo per {wizChannel === 'SEND' ? 'SEND' : 'Atto Giudiziario'}: non potrà essere eliminata.</span>
                              </div>
                            ) : (
                              <div className="form-text small text-muted mb-0">Se attiva, la campagna non potrà mai essere eliminata (anche a invio completato).</div>
                            )}
                          </div>
                        </div>

                        {(wizChannel === 'SEND' || wizChannel === 'APP_IO' || wizAppIoMode !== 'none') && (
                          <div className="card border-0 rounded-3 mb-2 shadow-sm" style={{ background: '#f8f9fc' }}>
                            <div className="card-body p-2">
                              <div className="d-flex align-items-center gap-2 mb-2">
                                <CreditCard className="text-secondary" size={18} />
                                <h6 className="fw-bold text-dark mb-0 small">Pagamenti pagoPA</h6>
                              </div>
                              <div className="form-check mb-0">
                                <input
                                  type="checkbox"
                                  className="form-check-input"
                                  id="wiz_single_payment_enabled"
                                  checked={wizPaymentEnabled}
                                  onChange={e => setWizPaymentEnabled(e.target.checked)}
                                />
                                <label className="form-check-label small fw-bold text-dark mb-0" htmlFor="wiz_single_payment_enabled">
                                  Integrazione pagamenti pagoPA
                                </label>
                              </div>
                              {wizPaymentEnabled && (
                                <div className="mt-2 ps-2 border-start border-3 border-light">
                                  <div className="mb-2">
                                    <label className="form-label small fw-bold text-dark mb-1">IUV <span className="text-danger">*</span></label>
                                    <input
                                      type="text"
                                      className="form-control"
                                      placeholder="Codice Avviso"
                                      value={singlePaymentIuv}
                                      onChange={(e) => setSinglePaymentIuv(e.target.value)}
                                    />
                                  </div>
                                  <div className="row g-2">
                                    <div className="col-6">
                                      <label className="form-label small fw-bold text-dark mb-1">Importo (€) <span className="text-danger">*</span></label>
                                      <input
                                        type="text"
                                        className="form-control"
                                        placeholder="Es: 15.00"
                                        value={singlePaymentImporto}
                                        onChange={(e) => setSinglePaymentImporto(e.target.value)}
                                      />
                                    </div>
                                    <div className="col-6">
                                      <label className="form-label small fw-bold text-dark mb-1">Scadenza</label>
                                      <input
                                        type="date"
                                        className="form-control"
                                        value={singlePaymentScadenza}
                                        onChange={(e) => setSinglePaymentScadenza(e.target.value)}
                                      />
                                    </div>
                                  </div>
                                  {wizPaymentEnabled && (!singlePaymentIuv.trim() || !singlePaymentImporto.trim()) && (
                                    <div className="form-text small text-danger mt-1">
                                      IUV e Importo sono obbligatori: senza entrambi il pagamento pagoPA non viene allegato al messaggio.
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-2 d-flex justify-content-end gap-2">
                    <button
                      className="btn btn-outline-primary px-3 fw-medium d-flex align-items-center gap-2"
                      onClick={() => commitCurrentManualRow()}
                      disabled={!singleCf.trim() || isManualRowFormInvalid}
                      title={isManualRowFormInvalid ? 'Completa correttamente i dati del destinatario' : undefined}
                    >
                      <Plus size={16} /> Aggiungi destinatario
                    </button>
                    <button
                      className="btn btn-primary px-4 fw-medium d-flex align-items-center gap-2"
                      onClick={() => handleWizManualSubmit()}
                      disabled={
                        (wizManualRows.length === 0 && (!singleCf.trim() || isManualRowFormInvalid)) ||
                        (wizManualRows.length >= 1 && !wizName.trim()) ||
                          (wizManualRows.length + (singleCf.trim() ? 1 : 0) >= 2 && isAutoSingleName(wizName))
                      }
                    >
                      Conferma e Invia <ArrowRight size={16} />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 1: DETTAGLI & CANALE */}
              {wizStep === 1 && !wizSingleMode && (
                <div style={{ maxWidth: '600px', margin: '0 auto' }}>
                  <h4 className="h6 fw-bold text-dark mb-3">Passo 1: Dettagli della Campagna & Canale Principale</h4>

                  <div className="mb-4 pb-3 border-bottom d-flex justify-content-end">
                    <button
                      className="btn btn-primary"
                      onClick={() => setWizStep(2)}
                      disabled={
                        !wizName ||
                        ((wizChannel === 'EMAIL' || wizChannel === 'PEC') && !wizMailConfigId) ||
                        ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && !wizAppIoServiceId) ||
                        (wizChannel === 'APP_IO' && !wizAppIoServiceId) ||
                        (wizChannel === 'POSTAL' && !wizPostalServiceType) ||
                        (wizChannel === 'SEND' && !wizTaxonomyCode)
                      }
                    >
                      Avanti <ArrowRight className="ms-1" />
                    </button>
                  </div>

                  <div className="mb-3">
                    <label className="form-label small fw-bold">Nome della Campagna *</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="Es: Avviso TARI 2026"
                      value={wizName}
                      onChange={e => setWizName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="mb-3">
                    <label className="form-label small fw-semibold text-muted">Descrizione / Note Interne</label>
                    <textarea
                      className="form-control form-control-sm"
                      rows={3}
                      placeholder="Es: Invio massivo TARI acconto per i cittadini residenti..."
                      value={wizDesc}
                      onChange={e => setWizDesc(e.target.value)}
                    ></textarea>
                  </div>
                  <div className="mb-3">
                    <label className="form-label small fw-bold">Canale di Invio Principale *</label>
                    <select
                      className="form-select form-select-sm"
                      value={wizChannel}
                      onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                        const newChan = e.target.value as Campaign['channelType'];
                        setWizChannel(newChan);
                        setWizMailConfigId(prev => {
                          if (prev) return prev;
                          const defaultCfg = mailConfigs.find(c => c.type === newChan && c.active && c.isDefault)
                            ?? mailConfigs.find(c => c.type === newChan && c.active);
                          return defaultCfg?.id || '';
                        });
                        if (newChan === 'SEND') setWizProtocolla(true);
                      }}
                    >
                      {(['EMAIL', 'PEC', 'APP_IO', 'SEND', 'POSTAL'] as const)
                        .filter(key => key !== 'POSTAL' || canSelectPostal)
                        .map(key => (
                          <option key={key} value={key}>{getChannelMeta(key).label}</option>
                        ))}
                    </select>
                  </div>

                  <div className="form-check mb-3">
                    <input
                      type="checkbox"
                      className="form-check-input"
                      id="wiz_protocolla"
                      checked={wizProtocolla}
                      disabled={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType)}
                      onChange={(e) => setWizProtocolla(e.target.checked)}
                    />
                    <label className="form-check-label small" htmlFor="wiz_protocolla">
                      Protocolla questo invio
                      {wizChannel === 'SEND' && (
                        <span className="text-muted"> (obbligatorio per SEND: ogni invio viene registrato sul Protocollo Informatico prima della trasmissione)</span>
                      )}
                      {wizChannel === 'POSTAL' && wizPostalServiceType.startsWith('Agol') && (
                        <span className="text-muted"> (obbligatorio per Atto Giudiziario: ogni invio viene registrato sul Protocollo Informatico prima della trasmissione)</span>
                      )}
                    </label>
                  </div>

                  <div className="form-check mb-3">
                    <input
                      type="checkbox"
                      className="form-check-input"
                      id="wiz-legal-value"
                      checked={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) || wizIsLegalValue}
                      disabled={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType)}
                      onChange={(e) => setWizIsLegalValue(e.target.checked)}
                    />
                    <label className="form-check-label small fw-bold" htmlFor="wiz-legal-value">
                      Campagna a valore legale
                      {isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) && (
                        <span className="text-muted"> (sempre attivo per {wizChannel === 'SEND' ? 'SEND' : 'Atto Giudiziario'}: non può essere eliminata)</span>
                      )}
                    </label>
                    <div className="form-text small text-muted">Se attiva, la campagna non potrà mai essere eliminata (anche a invio completato).</div>
                  </div>

                  <div className="form-check mb-3">
                    <input
                      type="checkbox"
                      className="form-check-input"
                      id="wiz-payment-enabled"
                      checked={wizPaymentEnabled}
                      onChange={e => {
                        setWizPaymentEnabled(e.target.checked);
                        // La lista tassonomie si rifiltra su P/N in base a questo toggle:
                        // una tassonomia già selezionata per lo stato precedente può non
                        // essere più valida, va fatta riselezionare.
                        setWizTaxonomyCode('');
                      }}
                    />
                    <label className="form-check-label small fw-bold" htmlFor="wiz-payment-enabled" style={{ cursor: 'pointer' }}>
                      Integrazione pagamenti pagoPA
                    </label>
                    <div className="form-text small text-muted">Il mapping delle colonne CSV per importo/avviso/CF ente si configura allo step 3.</div>
                  </div>

                  {wizChannel === 'SEND' && (
                    <>
                      <div className="mb-3">
                        <label className="form-label small fw-bold">Tassonomia SEND *</label>
                        <SearchableSelect
                          className="form-select form-select-sm"
                          value={wizTaxonomyCode}
                          onChange={setWizTaxonomyCode}
                          placeholder="-- Seleziona tassonomia --"
                          options={config.sendTaxonomies
                            .filter(t => t.code.endsWith(wizPaymentEnabled ? 'P' : 'N'))
                            .map(t => ({ value: t.code, label: `${t.label} - ${t.code}`, isDefault: t.isDefault }))}
                        />
                        {config.sendTaxonomies.filter(t => t.code.endsWith(wizPaymentEnabled ? 'P' : 'N')).length === 0 && (
                          <div className="form-text text-danger small">
                            Nessuna tassonomia {wizPaymentEnabled ? 'con pagamento (P)' : 'senza pagamento (N)'} abilitata. Configurale in Impostazioni → SEND.
                          </div>
                        )}
                      </div>

                      <div className="mb-3">
                        <label className="form-label small fw-bold">Tipo comunicazione fisica (fallback se la consegna digitale fallisce)</label>
                        <select
                          className="form-select form-select-sm"
                          value={wizPhysicalCommunicationType}
                          onChange={e => setWizPhysicalCommunicationType(e.target.value as 'AR_REGISTERED_LETTER' | 'REGISTERED_LETTER_890')}
                        >
                          <option value="AR_REGISTERED_LETTER">Raccomandata A/R</option>
                          <option value="REGISTERED_LETTER_890">Notifica ex L.890/1982</option>
                        </select>
                        <div className="alert alert-info small mt-2 mb-0">
                          Il costo del cartaceo si applica solo se la consegna digitale fallisce del tutto, e varia per regione/zona di recapito.
                          In generale la <strong>raccomandata A/R</strong> è più economica della <strong>890</strong> a parità di peso.
                          Consulta il <a href="https://notifichedigitali.pagopa.it/static/documents/Prezzi%20Ente%202024.pdf" target="_blank" rel="noreferrer">listino ufficiale aggiornato</a> per le tariffe esatte del tuo lotto/regione.
                        </div>
                      </div>
                    </>
                  )}

                  {wizChannel === 'POSTAL' && (() => {
                    const activeProvider = postalProviders.find((p) => p.active);
                    const enabledTypes = activeProvider?.enabledServiceTypes ?? [];
                    const contrattiPerTipo = activeProvider?.contratti.filter((c) => wizPostalServiceType.startsWith(c.tipologia)) ?? [];
                    const resolvedContract = wizPostalServiceType ? resolvePostalContract(contrattiPerTipo, wizPostalCodiceContratto) : 'none';
                    return (
                    <div className="row g-3 mb-3">
                      {!activeProvider && (
                        <div className="col-12">
                          <div className="alert alert-warning small mb-0">
                            Nessun provider di postalizzazione attivo — configuralo e testalo in Impostazioni → Postalizzazione prima di lanciare questa campagna.
                          </div>
                        </div>
                      )}
                      <div className="col-md-6">
                        <label className="form-label small fw-bold">Tipo di invio *</label>
                        <select className="form-select" value={wizPostalServiceType} required disabled={enabledTypes.length === 0}
                          onChange={(e) => {
                            const st = e.target.value;
                            setWizPostalServiceType(st);
                            setWizPostalCodiceContratto('');
                            if (st.startsWith('Agol')) setWizProtocolla(true);
                          }}>
                          <option value="">Seleziona…</option>
                          {enabledTypes.map((st) => <option key={st} value={st}>{postalServiceTypeLabel(st)}</option>)}
                        </select>
                        {activeProvider && enabledTypes.length === 0 && (
                          <div className="form-text small text-warning">Nessuna tipologia abilitata — esegui il Test del provider in Impostazioni.</div>
                        )}
                        {wizPostalServiceType && POSTAL_SERVICE_TYPE_META[wizPostalServiceType] && (
                          <div className="form-text small text-muted">{POSTAL_SERVICE_TYPE_META[wizPostalServiceType].description}</div>
                        )}
                      </div>
                      {wizPostalServiceType.startsWith('Raccomandata') && (
                        <div className="col-md-4 d-flex align-items-end">
                          <div className="form-check">
                            <input className="form-check-input" type="checkbox" id="wizPostalAR"
                              checked={wizPostalReturnReceipt} onChange={(e) => setWizPostalReturnReceipt(e.target.checked)} />
                            <label className="form-check-label small" htmlFor="wizPostalAR">Ricevuta di ritorno (AR)</label>
                          </div>
                        </div>
                      )}
                      {wizPostalServiceType.startsWith('Agol') && (
                        <div className="col-md-4 d-flex align-items-end">
                          <div className="form-text small text-muted mb-0">AR sempre inclusa per Atto Giudiziario (obbligatoria per legge).</div>
                        </div>
                      )}
                      <div className="col-md-4 d-flex align-items-end">
                        <div className="form-check">
                          <input className="form-check-input" type="checkbox" id="wizPostalColor"
                            checked={wizPostalColorPrint} onChange={(e) => setWizPostalColorPrint(e.target.checked)} />
                          <label className="form-check-label small" htmlFor="wizPostalColor">Stampa a colori</label>
                        </div>
                      </div>
                      <div className="col-md-4 d-flex align-items-end">
                        <div className="form-check">
                          <input className="form-check-input" type="checkbox" id="wizPostalDuplex"
                            checked={wizPostalDuplex} onChange={(e) => setWizPostalDuplex(e.target.checked)} />
                          <label className="form-check-label small" htmlFor="wizPostalDuplex">Fronte-retro</label>
                        </div>
                      </div>
                      {contrattiPerTipo.length > 0 && (
                        <div className="col-md-4">
                          <label className="form-label small fw-bold">Contratto {contrattiPerTipo.length > 1 ? '*' : ''}</label>
                          <select className="form-select" value={wizPostalCodiceContratto} required={contrattiPerTipo.length > 1}
                            onChange={(e) => setWizPostalCodiceContratto(e.target.value)}>
                            {contrattiPerTipo.length > 1 && <option value="">Seleziona…</option>}
                            {contrattiPerTipo.map((c) => (
                              <option key={c.codiceContratto} value={c.codiceContratto}>{c.descrizione} ({c.codiceContratto})</option>
                            ))}
                          </select>
                        </div>
                      )}
                      {wizPostalServiceType && resolvedContract === 'none' && (
                        <div className="col-12">
                          <div className="alert alert-warning py-2 small mt-2 mb-0">
                            <AlertCircle className="me-1" size={16} />
                            Nessun contratto configurato per questo Servizio: i destinatari con indirizzo estero verranno esclusi dall'invio (vedi mapping colonna Paese al Passo 3).
                          </div>
                        </div>
                      )}
                      {resolvedContract !== 'none' && !resolvedContract.estero && (
                        <div className="col-12">
                          <div className="alert alert-warning py-2 small mt-2 mb-0">
                            <AlertCircle className="me-1" size={16} />
                            Il contratto configurato per questo Servizio non supporta l'estero: i destinatari con indirizzo estero verranno esclusi dall'invio (vedi mapping colonna Paese al Passo 3).
                          </div>
                        </div>
                      )}
                      {wizPostalServiceType.startsWith('Agol') && (
                        <div className="col-12 border-top pt-3 mt-1">
                          <label className="form-label small fw-bold text-secondary text-uppercase mb-2 d-block" style={{ fontSize: '0.7rem', letterSpacing: '0.5px' }}>Opzioni Atto Giudiziario</label>
                          <div className="row g-2">
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Tipologia secondo tentativo di recapito</label>
                              <select className="form-select" value={wizPostalAgolSecondoTentativo} onChange={(e) => setWizPostalAgolSecondoTentativo(e.target.value as typeof wizPostalAgolSecondoTentativo)}>
                                <option value="NonRichiedere">Non utilizzato</option>
                                <option value="Concordato">Concordato</option>
                                <option value="Automatico">Automatico</option>
                              </select>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Tipologia notificante</label>
                              <select className="form-select" value={wizPostalAgolTipoNotificante} onChange={(e) => setWizPostalAgolTipoNotificante(e.target.value as typeof wizPostalAgolTipoNotificante)}>
                                <option value="NonUtilizzato">Non utilizzato</option>
                                <option value="UfficialeGiudiziario">Ufficiale giudiziario</option>
                                <option value="Procuratore">Procuratore</option>
                                <option value="ParteIstante">Parte istante</option>
                              </select>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Nome notificante</label>
                              <input type="text" className="form-control" value={wizPostalAgolNomeNotificante} onChange={(e) => setWizPostalAgolNomeNotificante(e.target.value)} placeholder="Inserisci qui il nome del notificante" />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Numero cronologico atto</label>
                              <input type="text" className="form-control" value={wizPostalAgolNumeroCronologico} onChange={(e) => setWizPostalAgolNumeroCronologico(e.target.value)} placeholder="Inserisci qui il numero cronologico registrato per questo atto" />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">ID Cover Page</label>
                              <input type="text" className="form-control" value={wizPostalIdCoverPage} onChange={(e) => setWizPostalIdCoverPage(e.target.value)} placeholder="ID cover page da portale GlobalCom (opzionale)" />
                            </div>
                          </div>
                        </div>
                      )}
                      <div className="col-12">
                        <div className="form-text small text-muted mb-0">
                          <Info className="me-1" />
                          Il mapping delle colonne CSV per indirizzo destinatario (e il riferimento facoltativo per il gestionale tributi) si configura al Passo 3, dopo il caricamento del file.
                        </div>
                      </div>
                    </div>
                    );
                  })()}

                  {(wizChannel === 'EMAIL' || wizChannel === 'PEC') && (
                    <div className="mb-3">
                      <label className="form-label small fw-bold">Server di Invio / Mittente *</label>
                      <SearchableSelect
                        className="form-select form-select-sm"
                        value={wizMailConfigId}
                        onChange={setWizMailConfigId}
                        placeholder="-- Seleziona Configurazione Mittente --"
                        options={mailConfigs
                          .filter(c => c.type === wizChannel && c.active)
                          .map(c => ({ value: c.id, label: `${c.name} (${c.fromAddress})`, isDefault: c.isDefault }))}
                      />
                      {mailConfigs.filter(c => c.type === wizChannel && c.active).length === 0 && (
                        <div className="form-text text-danger small">
                          Attenzione: non ci sono configurazioni attive per il canale {wizChannel}. Creane una nelle impostazioni.
                        </div>
                      )}
                    </div>
                  )}

                  {(wizChannel === 'EMAIL' || wizChannel === 'POSTAL' || wizChannel === 'APP_IO') && (
                    <div className="mb-3">
                      <label className="form-label small fw-bold">Mittente PEC di riserva (verifica domicilio digitale)</label>
                      <SearchableSelect
                        className="form-select form-select-sm"
                        value={wizPecReserveMailConfigId}
                        onChange={setWizPecReserveMailConfigId}
                        placeholder="-- Nessuno --"
                        options={mailConfigs
                          .filter(c => c.type === 'PEC' && c.active)
                          .map(c => ({ value: c.id, label: `${c.name} (${c.fromAddress})`, isDefault: c.isDefault }))}
                      />
                      <div className="form-text small text-muted">
                        Usato solo se un destinatario risulta avere un domicilio digitale attivo — verificato su INAD per i codici fiscali persona fisica, su Registro Imprese per le Partite IVA: l'invio a quel destinatario passa automaticamente su PEC.
                      </div>
                    </div>
                  )}

                  {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && (
                    <div className="card mb-3 border-light shadow-sm" style={{ background: '#f8f9fc' }}>
                      <div className="card-body p-3">
                        <h6 className="small fw-bold text-dark mb-3"><Smartphone className="me-2 text-primary" />Co-consegna su App IO</h6>
                        <div className="mb-3">
                          <label className="form-label small">Modalità Co-consegna</label>
                          <select
                            className="form-select form-select-sm"
                            value={wizAppIoMode}
                            onChange={e => setWizAppIoMode(e.target.value as AppIoCoDeliveryMode)}
                          >
                            <option value="none">Disabilitata (Invia solo via {channelLabel(wizChannel)})</option>
                            <option value="parallel" disabled={ioServicesLoaded && ioServices.length === 0}>Parallela (Invia sia via {channelLabel(wizChannel)} che via App IO)</option>
                            <option value="exclusive" disabled={ioServicesLoaded && ioServices.length === 0}>Esclusiva (Invia su App IO se il cittadino è registrato, altrimenti ripiega su {channelLabel(wizChannel)})</option>
                          </select>
                          {ioServicesLoaded && ioServices.length === 0 && (
                            <div className="form-text small text-muted">Nessun servizio App IO configurato: co-consegna non disponibile (Impostazioni → App IO).</div>
                          )}
                        </div>
                        {wizAppIoMode !== 'none' && (
                          <div className="mb-0">
                            <label className="form-label small fw-bold">Servizio App IO *</label>
                            <SearchableSelect
                              className="form-select form-select-sm"
                              value={wizAppIoServiceId}
                              onChange={setWizAppIoServiceId}
                              placeholder="-- Seleziona Servizio App IO --"
                              options={ioServices.map(s => ({ value: s.id, label: s.nome, isDefault: s.isDefault }))}
                            />
                            {!wizAppIoServiceId && (
                              <div className="form-text small text-danger">Seleziona il servizio App IO oppure imposta la co-consegna su Disabilitata per proseguire.</div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {wizChannel === 'APP_IO' && (
                    <div className="mb-4">
                      <label className="form-label small fw-bold text-dark">Servizio App IO Associato *</label>
                      <SearchableSelect
                        className="form-select form-select-sm"
                        value={wizAppIoServiceId}
                        onChange={setWizAppIoServiceId}
                        placeholder="-- Seleziona Servizio App IO --"
                        options={ioServices.map(s => ({ value: s.id, label: s.nome, isDefault: s.isDefault }))}
                      />
                    </div>
                  )}

                  <div className="mt-4 pt-3 border-top d-flex justify-content-end">
                    <button
                      className="btn btn-primary"
                      onClick={() => setWizStep(2)}
                      disabled={
                        !wizName ||
                        ((wizChannel === 'EMAIL' || wizChannel === 'PEC') && !wizMailConfigId) ||
                        ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && !wizAppIoServiceId) ||
                        (wizChannel === 'APP_IO' && !wizAppIoServiceId) ||
                        (wizChannel === 'POSTAL' && !wizPostalServiceType) ||
                        (wizChannel === 'SEND' && !wizTaxonomyCode)
                      }
                    >
                      Avanti <ArrowRight className="ms-1" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 2: CARICAMENTO FILE (o DESTINATARIO in wizSingleMode) */}
              {wizStep === 2 && !wizSingleMode && (
                <div style={{ maxWidth: '600px', margin: '0 auto' }}>
                  <h4 className="h6 fw-bold text-dark mb-3">Passo 2: Caricamento File Destinatari (CSV)</h4>

                  <div className="mb-4 pb-3 border-bottom d-flex justify-content-between">
                    <button className="btn btn-outline-secondary" onClick={() => setWizStep(1)}>
                      <ArrowLeft className="me-1" /> Indietro
                    </button>
                    <button
                      className="btn btn-primary"
                      onClick={async () => {
                        await syncAndGoToStep(3);
                      }}
                      disabled={!wizCsvFile}
                    >
                      Avanti <ArrowRight className="ms-1" />
                    </button>
                  </div>

                  <div className="p-4 border rounded bg-light text-center mb-4">
                    <FileSpreadsheet className="text-muted mb-3" size={32} />
                    <p className="small text-muted mb-3">Seleziona il file CSV contenente l'elenco dei destinatari della campagna.</p>
                    {wizCsvFile ? (
                      <div className="d-flex flex-column align-items-center mt-3">
                        <div className="badge bg-success p-2 mb-2">
                          <CheckCircle2 className="me-1" /> {wizCsvFile.name} ({wizCsvRows.length} righe rilevate)
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger px-2"
                          onClick={() => {
                            setWizCsvFile(null);
                            setWizCsvHeaders([]);
                            setWizCsvRows([]);
                            setWizMapping({ codice_fiscale: '', full_name: '', full_name_2: '', email: '', pec: '', subject: '', externalId: '' });
                            setWizAttachments([]);
                            const input = document.getElementById('wiz_csv_input') as HTMLInputElement;
                            if (input) input.value = '';
                          }}
                        >
                          <Trash2 className="me-1" /> Rimuovi file
                        </button>
                      </div>
                    ) : (
                      <input
                        type="file"
                        id="wiz_csv_input"
                        accept=".csv"
                        className="form-control form-control-sm mx-auto"
                        style={{ maxWidth: '350px' }}
                        onChange={handleWizCsvChange}
                      />
                    )}
                    <div className="form-check d-flex justify-content-center gap-2 mt-3">
                      <input
                        type="checkbox"
                        className="form-check-input"
                        id="wiz_csv_headers"
                        checked={wizCsvHasHeaders}
                        onChange={e => {
                          const checked = e.target.checked;
                          setWizCsvHasHeaders(checked);
                          if (wizCsvFile) {
                            parseCsvFile(wizCsvFile, checked);
                          }
                        }}
                      />
                      <label className="form-check-label small text-muted" htmlFor="wiz_csv_headers">
                        Il file CSV contiene una riga di intestazione (Header)
                      </label>
                    </div>
                  </div>



                  <div className="mt-4 pt-3 border-top d-flex justify-content-between">
                    <button className="btn btn-outline-secondary" onClick={() => setWizStep(1)}>
                      <ArrowLeft className="me-1" /> Indietro
                    </button>
                    <button
                      className="btn btn-primary"
                      onClick={async () => {
                        await syncAndGoToStep(3);
                      }}
                      disabled={!wizCsvFile}
                    >
                      Avanti <ArrowRight className="ms-1" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 3: MAPPATURA & VALIDAZIONE */}
              {wizStep === 3 && (
                <div style={{ maxWidth: '1100px', margin: '0 auto' }}>
                  <h4 className="h6 fw-bold text-dark mb-3">Passo 3: Associazione Colonne CSV & Validazione Formale</h4>

                  <div className="mb-4 pb-3 border-bottom d-flex justify-content-between">
                    <button className="btn btn-outline-secondary" onClick={() => setWizStep(2)}>
                      <ArrowLeft className="me-1" /> Indietro
                    </button>
                    <button
                      className="btn btn-primary"
                      onClick={async () => {
                        await syncAndGoToStep(4);
                      }}
                      disabled={
                        wizValidRows.length === 0
                        || ((wizChannel === 'POSTAL' || wizChannel === 'SEND') && (!wizPostalAddressColumn || !wizPostalMunicipalityColumn))
                        || ((wizChannel === 'SEND' || wizChannel === 'POSTAL') && wizAttachments.filter(a => a.key).length === 0)
                      }
                    >
                      Procedi a Template <ArrowRight className="ms-1" />
                    </button>
                  </div>

                  <div className="border border-primary rounded-3 p-3 mb-4" style={{ background: '#eef6ff', borderWidth: '2px' }}>
                    <label className="form-label fw-bold text-primary d-flex align-items-center gap-2 mb-1">
                      <Tag size={16} /> External ID (Opzionale)
                    </label>
                    <select
                      className="form-select form-select-sm"
                      value={wizMapping.externalId}
                      onChange={e => handleWizMappingChange('externalId', e.target.value)}
                    >
                      <option value="">-- Nessuna colonna (o auto-rilevata da tracciato arricchito) --</option>
                      {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                    </select>
                    <div className="form-text small text-muted">Identificativo custom mostrato negli export (es. OCR notifica). Se il CSV ha una colonna "external_id" viene rilevata automaticamente. Suggerito: OCR Maggioli o un campo gestionale univoco.</div>
                  </div>

                  <div className="row g-3 mb-4">
                    <div className="col-md-6">
                      <label className="form-label small fw-bold">Codice Fiscale { (wizChannel === 'APP_IO' || wizChannel === 'SEND') ? '*' : '(Consigliato)' }</label>
                      <select
                        className="form-select form-select-sm"
                        value={wizMapping.codice_fiscale}
                        onChange={e => handleWizMappingChange('codice_fiscale', e.target.value)}
                        required={wizChannel === 'APP_IO' || wizChannel === 'SEND'}
                      >
                        <option value="">-- Seleziona Colonna CF --</option>
                        {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                      </select>
                    </div>

                    <div className="col-md-6">
                      <label className="form-label small fw-bold">Nominativo (Cognome o Completo) *</label>
                      <select
                        className="form-select form-select-sm"
                        value={wizMapping.full_name}
                        onChange={e => handleWizMappingChange('full_name', e.target.value)}
                        required
                      >
                        <option value="">-- Seleziona Colonna Cognome/Completo --</option>
                        {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                      </select>
                    </div>

                    <div className="col-md-6">
                      <label className="form-label small fw-semibold text-muted">Nominativo (Nome - Opzionale)</label>
                      <select
                        className="form-select form-select-sm"
                        value={wizMapping.full_name_2}
                        onChange={e => handleWizMappingChange('full_name_2', e.target.value)}
                      >
                        <option value="">-- Seleziona Colonna Nome (Opzionale) --</option>
                        {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                      </select>
                    </div>

                    {wizChannel === 'EMAIL' && (
                      <div className="col-md-6">
                        <label className="form-label small fw-bold">Indirizzo E-mail *</label>
                        <select
                          className="form-select form-select-sm"
                          value={wizMapping.email}
                          onChange={e => handleWizMappingChange('email', e.target.value)}
                          required
                        >
                          <option value="">-- Seleziona Colonna Email --</option>
                          {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                        </select>
                      </div>
                    )}

                    {wizChannel === 'PEC' && (
                      <div className="col-md-6">
                        <label className="form-label small fw-bold">Indirizzo PEC *</label>
                        <select
                          className="form-select form-select-sm"
                          value={wizMapping.pec}
                          onChange={e => handleWizMappingChange('pec', e.target.value)}
                          required
                        >
                          <option value="">-- Seleziona Colonna PEC --</option>
                          {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                        </select>
                      </div>
                    )}

                    {wizChannel === 'SEND' && (
                      <div className="col-md-6">
                        <label className="form-label small fw-semibold text-muted">Oggetto (per destinatario - Opzionale)</label>
                        <select
                          className="form-select form-select-sm"
                          value={wizMapping.subject}
                          onChange={e => handleWizMappingChange('subject', e.target.value)}
                        >
                          <option value="">-- Usa template unico (Passo 4) --</option>
                          {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                        </select>
                        <div className="form-text small text-muted">Se una riga ha questa colonna vuota, viene usato l'Oggetto generico del Passo 4.</div>
                      </div>
                    )}

                    <div className="col-12">
                      <label className="form-label small fw-semibold text-muted">
                        Allegati (uno o più, con etichetta){(wizChannel === 'SEND' || wizChannel === 'POSTAL') ? ' *' : ''}
                      </label>
                      {(wizChannel === 'SEND' || wizChannel === 'POSTAL') && wizAttachments.filter(a => a.key).length === 0 && (
                        <div className="alert alert-warning py-2 small mb-2">
                          <AlertTriangle className="me-1" />
                          Almeno un allegato è obbligatorio per {channelLabel(wizChannel)}: senza non si può proseguire.
                        </div>
                      )}
                      {wizAttachments.map((a, idx) => {
                        const usedElsewhere = wizAttachments.filter((_, i) => i !== idx).map(x => x.key);
                        const availableKeys = wizCsvHeaders.filter(h => h === a.key || !usedElsewhere.includes(h));
                        return (
                          <div key={idx} className="border rounded p-2 mb-2" style={{ background: '#fafbfc' }}>
                            <div className="d-flex align-items-start gap-2">
                              <div className="flex-grow-1">
                                <label className="form-label small mb-1">Allegato {idx + 1}: colonna file (%%allegato{idx + 1}%%)</label>
                                <select
                                  className="form-select form-select-sm"
                                  value={a.key}
                                  onChange={(e) => {
                                    const key = e.target.value;
                                    setWizAttachments(prev => prev.map((x, i) => (i === idx ? { ...x, key } : x)));
                                  }}
                                >
                                  <option value="">-- Seleziona Colonna Allegato --</option>
                                  {availableKeys.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                                </select>
                              </div>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger mt-4"
                                title="Rimuovi allegato"
                                onClick={() => setWizAttachments(prev => prev.filter((_, i) => i !== idx))}
                              >
                                <X />
                              </button>
                            </div>

                            <div className="mt-2">
                              <label className="form-label small mb-1">Etichetta</label>
                              <div className="d-flex gap-2 mb-2">
                                <div className="form-check form-check-inline mb-0">
                                  <input
                                    type="radio"
                                    className="form-check-input"
                                    id={`wiz-attach-label-fixed-${idx}`}
                                    name={`wiz-attach-label-type-${idx}`}
                                    checked={!a.labelColumn}
                                    onChange={() => setWizAttachments(prev => prev.map((x, i) => (i === idx ? { ...x, labelColumn: undefined } : x)))}
                                  />
                                  <label className="form-check-label small" htmlFor={`wiz-attach-label-fixed-${idx}`}>Testo fisso</label>
                                </div>
                                <div className="form-check form-check-inline mb-0">
                                  <input
                                    type="radio"
                                    className="form-check-input"
                                    id={`wiz-attach-label-column-${idx}`}
                                    name={`wiz-attach-label-type-${idx}`}
                                    checked={!!a.labelColumn}
                                    onChange={() => setWizAttachments(prev => prev.map((x, i) => (i === idx ? { ...x, labelColumn: x.labelColumn || wizCsvHeaders[0] || '' } : x)))}
                                  />
                                  <label className="form-check-label small" htmlFor={`wiz-attach-label-column-${idx}`}>Da colonna CSV (varia per destinatario)</label>
                                </div>
                              </div>
                              {a.labelColumn ? (
                                <select
                                  className="form-select form-select-sm"
                                  value={a.labelColumn}
                                  onChange={(e) => {
                                    const labelColumn = e.target.value;
                                    setWizAttachments(prev => prev.map((x, i) => (i === idx ? { ...x, labelColumn } : x)));
                                  }}
                                >
                                  <option value="">-- Seleziona Colonna Etichetta --</option>
                                  {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                                </select>
                              ) : (
                                <input
                                  type="text"
                                  className="form-control form-control-sm"
                                  placeholder="Etichetta (es: Tassa, Ruolo)"
                                  value={a.label}
                                  onChange={(e) => {
                                    const label = e.target.value;
                                    setWizAttachments(prev => prev.map((x, i) => (i === idx ? { ...x, label } : x)));
                                  }}
                                />
                              )}
                            </div>
                          </div>
                        );
                      })}
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-primary"
                        onClick={() => setWizAttachments(prev => [...prev, { key: '', label: '' }])}
                      >
                        <Plus className="me-1" />Aggiungi allegato
                      </button>
                      <div className="form-text small text-muted mt-1">
                        Ordine di aggiunta = %%allegato1%%, %%allegato2%%, ... nel template. Etichetta obbligatoria per usare il blocco "Elenco Allegati".
                      </div>
                    </div>
                  </div>

                  {wizPaymentEnabled && (wizChannel === 'APP_IO' || wizChannel === 'SEND' || (wizAppIoMode && wizAppIoMode !== 'none')) && (
                    <div className="card border-light shadow-sm mb-4" style={{ background: '#f8f9fc' }}>
                      <div className="card-body p-3">
                        <h6 className="small fw-bold text-dark mb-3">
                          <CreditCard className="me-2 text-primary" />Integrazione Pagamenti pagoPA (Opzionale)
                        </h6>

                        {
                          <div className="row g-2">
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Colonna Importo *</label>
                              <select
                                className="form-select form-select-sm"
                                value={wizPaymentAmountCol}
                                onChange={e => setWizPaymentAmountCol(e.target.value)}
                                required
                              >
                                <option value="">-- Seleziona Colonna Importo --</option>
                                {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                              </select>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Formato Importo *</label>
                              <select
                                className="form-select form-select-sm"
                                value={wizPaymentAmountType}
                                onChange={e => setWizPaymentAmountType(e.target.value as 'cents' | 'euro')}
                                required
                              >
                                <option value="euro">Euro (es: 120.50)</option>
                                <option value="cents">Centesimi di Euro (es: 12050)</option>
                              </select>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Colonna Codice Avviso / IUV *</label>
                              <select
                                className="form-select form-select-sm"
                                value={wizPaymentNoticeCol}
                                onChange={e => setWizPaymentNoticeCol(e.target.value)}
                                required
                              >
                                <option value="">-- Seleziona Colonna IUV --</option>
                                {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                              </select>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small">Colonna Data Scadenza (Opzionale)</label>
                              <select
                                className="form-select form-select-sm"
                                value={wizPaymentDueDateCol}
                                onChange={e => setWizPaymentDueDateCol(e.target.value)}
                              >
                                <option value="">-- Nessuna Scadenza --</option>
                                {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                              </select>
                            </div>

                            <div className="col-md-6">
                              <label className="form-label small">Ente Creditore *</label>
                              <select
                                className="form-select form-select-sm"
                                value={wizPaymentPayeeType}
                                onChange={e => setWizPaymentPayeeType(e.target.value as 'static' | 'column')}
                                required
                              >
                                <option value="static">Codice Fiscale Fisso</option>
                                <option value="column">Colonna Dinamica dal CSV</option>
                              </select>
                            </div>

                            <div className="col-md-6">
                              {wizPaymentPayeeType === 'static' ? (
                                <>
                                  <label className="form-label small fw-bold">Codice Fiscale Ente Creditore</label>
                                  <input
                                    type="text"
                                    className="form-control form-control-sm"
                                    placeholder="Codice Fiscale Ente (es: 00223344556)"
                                    value={wizPaymentPayeeStatic}
                                    onChange={e => setWizPaymentPayeeStatic(e.target.value)}
                                  />
                                  <div className="form-text small text-muted">Lascia vuoto se l'Ente Creditore è lo stesso Ente che invia questa comunicazione.</div>
                                </>
                              ) : (
                                <>
                                  <label className="form-label small fw-bold">Colonna Codice Fiscale Ente *</label>
                                  <select
                                    className="form-select form-select-sm"
                                    value={wizPaymentPayeeCol}
                                    onChange={e => setWizPaymentPayeeCol(e.target.value)}
                                    required
                                  >
                                    <option value="">-- Seleziona Colonna CF Ente --</option>
                                    {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                                  </select>
                                </>
                              )}
                            </div>
                          </div>
                        }
                      </div>
                    </div>
                  )}

                  {(wizChannel === 'POSTAL' || wizChannel === 'SEND') && (
                    <div className="card border-light shadow-sm mb-4" style={{ background: '#f8f9fc' }}>
                      <div className="card-body p-3">
                        <h6 className="small fw-bold text-dark mb-3">
                          <MapPin className="me-2 text-primary" />
                          {wizChannel === 'POSTAL'
                            ? 'Indirizzo Destinatario (Postalizzazione)'
                            : 'Indirizzo Destinatario (SEND)'}
                        </h6>
                        {wizChannel === 'SEND' && (
                          <div className="form-text small text-muted mb-2">
                            Obbligatorio per SEND: PN lo usa per spedire la raccomandata quando il destinatario non ha un domicilio digitale. I record senza via, città o provincia (per l'Italia) vengono esclusi dal controllo formale.
                          </div>
                        )}
                        <div className="row g-2">
                          <div className="col-md-6">
                            <label className="form-label small fw-bold">Colonna Indirizzo *</label>
                            <select
                              className="form-select form-select-sm"
                              value={wizPostalAddressColumn}
                              onChange={e => setWizPostalAddressColumn(e.target.value)}
                              required
                            >
                              <option value="">-- Seleziona Colonna Indirizzo --</option>
                              {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                            </select>
                          </div>
                          <div className="col-md-6">
                            <label className="form-label small fw-bold">Colonna Città *</label>
                            <select
                              className="form-select form-select-sm"
                              value={wizPostalMunicipalityColumn}
                              onChange={e => setWizPostalMunicipalityColumn(e.target.value)}
                              required={wizChannel === 'POSTAL'}
                            >
                              <option value="">-- Seleziona Colonna Città --</option>
                              {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                            </select>
                          </div>
                          <div className="col-md-6">
                            <label className="form-label small">Colonna CAP (Opzionale)</label>
                            <select
                              className="form-select form-select-sm"
                              value={wizPostalZipColumn}
                              onChange={e => setWizPostalZipColumn(e.target.value)}
                            >
                              <option value="">-- Seleziona Colonna CAP --</option>
                              {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                            </select>
                          </div>
                          <div className="col-md-6">
                            <label className="form-label small">Colonna Provincia * (indirizzi italiani)</label>
                            <select
                              className="form-select form-select-sm"
                              value={wizPostalProvinceColumn}
                              onChange={e => setWizPostalProvinceColumn(e.target.value)}
                            >
                              <option value="">-- Seleziona Colonna Provincia --</option>
                              {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                            </select>
                          </div>
                          <div className="col-md-6">
                            <label className="form-label small fw-semibold">Colonna Paese (facoltativa)</label>
                            <select
                              className="form-select form-select-sm"
                              value={wizPostalCountryColumn}
                              onChange={(e) => setWizPostalCountryColumn(e.target.value)}
                            >
                              <option value="">-- Nessuna (indirizzo sempre domestico) --</option>
                              {wizCsvHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                            </select>
                            <div className="form-text small">Se non mappata, tutti i destinatari sono trattati come domestici (Italia).</div>
                          </div>
                          {wizChannel === 'POSTAL' && (
                            <div className="col-md-6">
                              <label className="form-label small">Colonna riferimento gestionale tributi (Opzionale)</label>
                              <select
                                className="form-select form-select-sm"
                                value={wizPostalUserDataColumn}
                                onChange={e => setWizPostalUserDataColumn(e.target.value)}
                              >
                                <option value="">-- Nessuna --</option>
                                {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                              </select>
                              <div className="form-text small text-muted">Riportato in UserData1 su GlobalCom per riconciliazione col gestionale tributi (es. Maggioli).</div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Validation Panel */}
                  <div className="p-3 border rounded bg-light mb-4">
                    <h5 className="small fw-bold mb-2"><CheckCheck className="text-success me-1" size={16} />Validazione Formale dei Campi</h5>
                    <p className="small text-muted mb-3">Verrà verificata la sintassi di E-mail, PEC e Codice Fiscale{(wizChannel === 'SEND' || wizChannel === 'POSTAL') ? ", e la presenza dell'indirizzo," : ''} per escludere record malformati.</p>
                    <button className="btn btn-sm btn-outline-success" onClick={handleWizValidation}>
                      <Shield className="me-1" size={16} /> Esegui Controllo e Valida
                    </button>

                    {wizValidationErrors.length > 0 && (
                      <div className="mt-3">
                        <div className="alert alert-warning py-2 small mb-3 d-flex justify-content-between align-items-center">
                          <div>
                            <AlertTriangle className="me-1" size={16} /> Trovati <strong>{wizValidationErrors.length}</strong> errori di validazione formale! I record con errori verranno esclusi dall'invio.
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger fw-bold ms-3"
                            style={{ fontSize: '0.8rem' }}
                            onClick={downloadErrorsCsv}
                          >
                            <Download className="me-1" size={16} /> Scarica Righe Errate (CSV)
                          </button>
                        </div>
                        <div className="table-responsive" style={{ maxHeight: '200px' }}>
                          <table className="table table-striped table-sm align-middle mb-0" style={{ fontSize: '0.78rem' }}>
                            <thead className="table-dark">
                              <tr>
                                <th>Riga</th>
                                <th>Campo</th>
                                <th>Valore Rilevato</th>
                                <th>Errore Riscontrato</th>
                              </tr>
                            </thead>
                            <tbody>
                              {wizValidationErrors.map((err, idx) => (
                                <tr key={idx} className="table-danger-light">
                                  <td className="fw-bold">{err.row}</td>
                                  <td className="fw-bold">{err.field}</td>
                                  <td className="text-danger fw-mono">{err.val || 'VUOTO'}</td>
                                  <td>{err.err}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {wizValidRows.length > 0 && wizValidationErrors.length === 0 && wizValidationWarnings.length === 0 && (
                      <div className="alert alert-success py-2 small mt-3 mb-0">
                        <CheckCircle2 className="me-1" size={16} /> Tutti i {wizValidRows.length} record sono formalmente corretti e pronti per il passo successivo!
                      </div>
                    )}

                    {wizValidationWarnings.length > 0 && (
                      <div className="mt-3">
                        <div className="alert alert-warning py-2 small mb-3 d-flex justify-content-between align-items-center">
                          <div>
                            <AlertCircle className="me-1" size={16} /> <strong>{wizValidationWarnings.length}</strong> record con formato CF/P.IVA non standard: verranno inclusi nell'invio ma potrebbero non essere abbinati correttamente.
                          </div>
                        </div>
                        <div className="table-responsive" style={{ maxHeight: '180px' }}>
                          <table className="table table-striped table-sm align-middle mb-0" style={{ fontSize: '0.78rem' }}>
                            <thead className="table-warning">
                              <tr>
                                <th>Riga</th>
                                <th>Campo</th>
                                <th>Valore Rilevato</th>
                                <th>Avviso</th>
                              </tr>
                            </thead>
                            <tbody>
                              {wizValidationWarnings.map((w, idx) => (
                                <tr key={idx}>
                                  <td className="fw-bold">{w.row}</td>
                                  <td className="fw-bold">{w.field}</td>
                                  <td className="text-warning fw-mono">{w.val || 'VUOTO'}</td>
                                  <td>{w.warn}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {wizValidRows.length > 0 && wizValidationErrors.length > 0 && (
                      <div className="alert alert-info py-2 small mt-3 mb-0">
                        <Info className="me-1" size={16} /> Record validi pronti: <strong>{wizValidRows.length}</strong> su {wizCsvRows.length}.
                      </div>
                    )}
                  </div>

                  <div className="mt-4 pt-3 border-top d-flex justify-content-between">
                    <button className="btn btn-outline-secondary" onClick={() => setWizStep(2)}>
                      <ArrowLeft className="me-1" size={16} /> Indietro
                    </button>
                    <button
                      className="btn btn-primary"
                      onClick={async () => {
                        await syncAndGoToStep(4);
                      }}
                      disabled={
                        wizValidRows.length === 0
                        || ((wizChannel === 'POSTAL' || wizChannel === 'SEND') && (!wizPostalAddressColumn || !wizPostalMunicipalityColumn))
                        || ((wizChannel === 'SEND' || wizChannel === 'POSTAL') && wizAttachments.filter(a => a.key).length === 0)
                      }
                    >
                      Procedi a Template <ArrowRight className="ms-1" size={16} />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 4: TEMPLATE & ANTEPRIMA */}
              {wizStep === 4 && (
                <>
                  {wizGroupChannels.length > 0 && (
                    <div className="alert alert-info d-flex align-items-center gap-2 mb-3">
                      <Info size={16} />
                      <div>
                        Lancio multicanale: canale <strong>{wizChannel}</strong> ({wizGroupIndex + 1} di {wizGroupChannels.length}) — {wizGroupChannels.join(', ')}.
                      </div>
                    </div>
                  )}
                  <div className="mb-3 pb-3 border-bottom d-flex justify-content-between">
                    <button className="btn btn-outline-secondary" onClick={() => setWizStep(wizSingleMode ? 1 : 3)}>
                      <ArrowLeft className="me-1" size={16} /> Indietro
                    </button>
                    <button
                      className="btn btn-primary"
                      onClick={handleWizAdvanceToStep5}
                      disabled={
                        wizDraftSaving || (
                          wizChannel === 'POSTAL' && wizAppIoMode === 'none' && !((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode)
                            ? false
                            : (
                                !wizSubject ||
                                ((wizChannel !== 'SEND' && (wizChannel !== 'POSTAL' || ((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode))) && isWizBodyEmpty(wizBody)) ||
                                wizAppIoBodyLenInvalid ||
                                wizAppIoSubjectLenInvalid ||
                                wizSubjectHasAttachmentPlaceholder ||
                                wizSendSubjectLenInvalid ||
                                wizSendSubjectColumnTooLong > 0 ||
                                wizPrimaryBodyMissingAttachmentPlaceholder ||
                                wizAppIoBodyMissingAttachmentPlaceholder ||
                                ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && wizAppIoDifferentiate && (!wizAppIoSubjectOverride || !wizAppIoBodyOverride))
                              )
                        )
                      }
                    >
                      {wizDraftSaving ? <><Loader2 className="icon-spin me-1" size={16} /> Salvataggio...</> : <>Riepilogo <ArrowRight className="ms-1" size={16} /></>}
                    </button>
                  </div>
                <div className="row g-4">
                  <div className="col-lg-6 border-end">
                    <h4 className="h6 fw-bold text-dark mb-3">{wizChannel === 'SEND' ? `Passo ${wizDisplayStep(4, wizSingleMode)}: Oggetto della Comunicazione` : `Passo ${wizDisplayStep(4, wizSingleMode)}: Scrittura Template & Jolly Fields`}</h4>

                    {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'APP_IO' || (wizChannel === 'POSTAL' && (config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode)) && templates.filter(t => t.type === 'MAIL').length > 0 && (
                      <div className="mb-3">
                        <label className="form-label small">Carica da template</label>
                        <select
                          className="form-select form-select-sm"
                          value=""
                          onChange={e => {
                            const t = templates.find(x => x.id === e.target.value);
                            if (t) {
                              setWizSubject(t.subject);
                              setWizBody(t.bodyHtml);
                            }
                          }}
                        >
                          <option value="">-- Seleziona template --</option>
                          {templates.filter(t => t.type === 'MAIL').map(t => (
                            <option key={t.id} value={t.id}>{t.name}</option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="mb-3">
                      <label className="form-label small fw-bold">Oggetto della Comunicazione (Template)</label>
                      <input
                        ref={subjectInputRef}
                        type="text"
                        className="form-control form-control-sm"
                        placeholder="Es: Avviso Scadenza TARI 2026 - %%nominativo%%"
                        value={wizSubject}
                        onChange={e => setWizSubject(e.target.value)}
                        onFocus={() => setWizLastFocusedField('subject')}
                        required
                      />
                      {wizSubjectHasAttachmentPlaceholder && (
                        <div className="alert alert-warning py-2 small mt-2 mb-0">
                          <AlertTriangle className="me-1" size={16} />
                          L'oggetto non può contenere i segnaposto degli allegati (<code>%%elenco_allegati%%</code>, <code>%%allegatoN%%</code>): vanno inseriti nel testo del messaggio.
                        </div>
                      )}
                      {wizChannel === 'SEND' && (
                        <div className={`form-text small ${wizSendSubjectLenInvalid ? 'text-danger' : 'text-muted'}`}>
                          {wizSubject.length}/{SEND_SUBJECT_MAX} caratteri: SEND rifiuta oggetti più lunghi. I segnaposto vengono sostituiti all'invio e possono allungarlo.
                        </div>
                      )}
                      {wizSendSubjectColumnTooLong > 0 && (
                        <div className="alert alert-warning py-2 small mt-2 mb-0">
                          <AlertTriangle className="me-1" size={16} />
                          Nella colonna «{wizMapping.subject}» {wizSendSubjectColumnTooLong === 1 ? '1 riga ha' : `${wizSendSubjectColumnTooLong} righe hanno`} un oggetto oltre {SEND_SUBJECT_MAX} caratteri: SEND le rifiuterebbe. Accorcia l'oggetto nel file o scegli un'altra colonna al Passo 3.
                        </div>
                      )}
                    </div>

                    {wizChannel !== 'SEND' && (wizChannel !== 'POSTAL' || ((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode)) && (
                      <>
                        <div className="mb-3">
                          <label className="form-label small fw-bold">Corpo del Messaggio (Template)</label>
                          <TemplateEditor
                            value={wizBody}
                            onChange={setWizBody}
                            systemPlaceholders={[
                              ...(wizAttachments.length > 0 ? [{ label: 'Elenco Allegati', token: '%%elenco_allegati%%' }] : []),
                              ...wizAttachments.map((a, idx) => ({ label: `Link: ${a.label || (a.labelColumn ? `da colonna ${a.labelColumn}` : `Allegato ${idx + 1}`)}`, token: `%%allegato${idx + 1}%%` })),
                              { label: 'Nominativo', token: '%%nominativo%%' },
                              { label: 'Codice Fiscale', token: '%%codice_fiscale%%' },
                              ...(wizProtocolla ? [{ label: 'Numero di Protocollo', token: '%%numero_protocollo%%' }] : []),
                              ...(wizPaymentEnabled && wizPaymentNoticeCol ? [{ label: 'pagoPA: Numero Avviso', token: `%%${wizPaymentNoticeCol}%%` }] : []),
                              ...(wizPaymentEnabled && wizPaymentAmountCol ? [{ label: 'pagoPA: Importo', token: `%%${wizPaymentAmountCol}%%` }] : []),
                              ...(wizPaymentEnabled && wizPaymentDueDateCol ? [{ label: 'pagoPA: Data Scadenza', token: `%%${wizPaymentDueDateCol}%%` }] : []),
                              ...(wizPaymentEnabled && wizPaymentPayeeType === 'column' && wizPaymentPayeeCol ? [{ label: 'pagoPA: Codice Fiscale Ente', token: `%%${wizPaymentPayeeCol}%%` }] : []),
                            ]}
                            csvPlaceholders={wizCsvHeaders
                              .filter(h => {
                                const isMappedToSystem =
                                  h === wizMapping.codice_fiscale ||
                                  h === wizMapping.full_name ||
                                  h === wizMapping.full_name_2 ||
                                  h === wizMapping.email ||
                                  h === wizMapping.pec ||
                                  h === wizMapping.subject ||
                                  h === wizMapping.externalId ||
                                  (wizPaymentEnabled && (
                                    h === wizPaymentNoticeCol ||
                                    h === wizPaymentAmountCol ||
                                    h === wizPaymentDueDateCol ||
                                    (wizPaymentPayeeType === 'column' && h === wizPaymentPayeeCol)
                                  )) ||
                                  wizAttachments.some(a => a.key === h);
                                return !isMappedToSystem;
                              })
                              .map(h => ({ label: `Colonna: ${h}`, token: `%%${h}%%` }))
                            }
                            wizLastFocusedField={wizLastFocusedField}
                            onInsertSubjectToken={insertTokenIntoSubject}
                            onFocusEditor={() => setWizLastFocusedField('body')}
                          />
                        </div>

                        {wizAppIoSubjectLenInvalid && (
                          <div className="alert alert-warning py-2 small mb-0">
                            <AlertTriangle className="me-1" size={16} />
                            L'oggetto per App IO deve essere lungo tra {APP_IO_SUBJECT_MIN} e {APP_IO_SUBJECT_MAX} caratteri
                            (attuale: {wizAppIoSubjectLen}). PagoPA rifiuta messaggi più corti o più lunghi.
                          </div>
                        )}
                        {wizAppIoBodyLenInvalid && (
                          <div className="alert alert-warning py-2 small mb-0">
                            <AlertTriangle className="me-1" size={16} />
                            Il testo per App IO deve essere lungo tra {APP_IO_MARKDOWN_MIN} e {APP_IO_MARKDOWN_MAX} caratteri
                            (attuale: {wizAppIoBodyLen}). PagoPA rifiuta messaggi più corti o più lunghi.
                          </div>
                        )}
                        {wizPrimaryBodyMissingAttachmentPlaceholder && (
                          <div className="alert alert-warning py-2 small mb-0">
                            <AlertTriangle className="me-1" size={16} />
                            Ci sono {wizAttachmentCount} allegato/i configurato/i ma il template non contiene
                            il blocco "Elenco Allegati" né tutti i link singoli corrispondenti — usa i token
                            nella toolbar sopra per inserirli, altrimenti il destinatario non potrà scaricarli.
                          </div>
                        )}
                      </>
                    )}

                    {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && (
                      <div className="card mt-3 border-light shadow-sm" style={{ background: '#f8f9fc' }}>
                        <div className="card-body p-3">
                          <h6 className="small fw-bold text-dark mb-3"><Smartphone className="me-2 text-primary" size={16} />Co-consegna su App IO</h6>
                          {wizChannel === 'POSTAL' && ((!config.inadCheckEnabled && !wizPecReserveMailConfigId) || wizSingleMode) ? (
                            <div className="form-text small text-muted mb-2">
                              La lettera cartacea non ha un formato riutilizzabile per una notifica push: oggetto e testo App IO vanno definiti a parte.
                            </div>
                          ) : (
                            <div className="form-check mb-2">
                              <input
                                type="checkbox"
                                className="form-check-input"
                                id="wiz-appio-differentiate"
                                checked={wizAppIoDifferentiate}
                                onChange={e => setWizAppIoDifferentiate(e.target.checked)}
                              />
                              <label className="form-check-label small" htmlFor="wiz-appio-differentiate">
                                Differenzia oggetto e testo per App IO (altrimenti usa lo stesso {wizChannel === 'POSTAL' ? 'della PEC' : `di ${channelLabel(wizChannel)}`})
                              </label>
                            </div>
                          )}
                          {wizAppIoDifferentiate && (
                            <>
                              {templates.filter(t => t.type === 'APP_IO').length > 0 && (
                                <div className="mb-2">
                                  <label className="form-label small">Carica da template</label>
                                  <select
                                    className="form-select form-select-sm"
                                    value=""
                                    onChange={e => {
                                      const t = templates.find(x => x.id === e.target.value);
                                      if (t) {
                                        setWizAppIoSubjectOverride(t.subject);
                                        setWizAppIoBodyOverride(t.bodyMarkdown);
                                      }
                                    }}
                                  >
                                    <option value="">-- Seleziona template App IO --</option>
                                    {templates.filter(t => t.type === 'APP_IO').map(t => (
                                      <option key={t.id} value={t.id}>{t.name}</option>
                                    ))}
                                  </select>
                                </div>
                              )}
                              <div className="mb-2">
                                <label className="form-label small fw-bold">Oggetto App IO *</label>
                                <input
                                  type="text"
                                  className="form-control form-control-sm"
                                  value={wizAppIoSubjectOverride}
                                  onChange={e => setWizAppIoSubjectOverride(e.target.value)}
                                  placeholder="Es: Avviso TARI - %%nominativo%%"
                                  required
                                />
                              </div>
                              <div className="mb-0">
                                <label className="form-label small fw-bold">Testo App IO * (markdown)</label>
                                <textarea
                                  className="form-control form-control-sm"
                                  rows={3}
                                  value={wizAppIoBodyOverride}
                                  onChange={e => setWizAppIoBodyOverride(e.target.value)}
                                  placeholder="Testo dedicato per il messaggio App IO..."
                                  required
                                />
                              </div>
                              {wizAppIoBodyMissingAttachmentPlaceholder && (
                                <div className="alert alert-warning py-2 small mb-0 mt-2">
                                  <AlertTriangle className="me-1" size={16} />
                                  Ci sono {wizAttachmentCount} allegato/i configurato/i ma il testo App IO
                                  differenziato non contiene "Elenco Allegati" né tutti i link singoli —
                                  il destinatario non potrà scaricarli dalla notifica App IO.
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="mt-4 pt-3 border-top d-flex justify-content-between">
                      <button className="btn btn-outline-secondary" onClick={() => setWizStep(wizSingleMode ? 1 : 3)}>
                        <ArrowLeft className="me-1" size={16} /> Indietro
                      </button>
                      <button
                        className="btn btn-primary"
                        onClick={handleWizAdvanceToStep5}
                        disabled={
                          wizDraftSaving || (
                            wizChannel === 'POSTAL' && wizAppIoMode === 'none' && !((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode)
                              ? false
                              : (
                                  !wizSubject ||
                                  ((wizChannel !== 'SEND' && (wizChannel !== 'POSTAL' || ((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode))) && isWizBodyEmpty(wizBody)) ||
                                  wizAppIoBodyLenInvalid ||
                                  wizAppIoSubjectLenInvalid ||
                                  wizSubjectHasAttachmentPlaceholder ||
                                  wizSendSubjectLenInvalid ||
                                  wizSendSubjectColumnTooLong > 0 ||
                                  wizPrimaryBodyMissingAttachmentPlaceholder ||
                                  wizAppIoBodyMissingAttachmentPlaceholder ||
                                  ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && wizAppIoDifferentiate && (!wizAppIoSubjectOverride || !wizAppIoBodyOverride))
                                )
                          )
                        }
                      >
                        {wizDraftSaving ? <><Loader2 className="icon-spin me-1" size={16} /> Salvataggio...</> : <>Riepilogo <ArrowRight className="ms-1" size={16} /></>}
                      </button>
                    </div>
                  </div>

                  {/* Right Column: Live Preview with Paging */}
                  <WizRecipientPreviewPanel
                    wizValidRows={wizValidRows}
                    wizPreviewIndex={wizPreviewIndex}
                    setWizPreviewIndex={setWizPreviewIndex}
                    wizPreviewResult={wizPreviewResult}
                    wizPreviewLoading={wizPreviewLoading}
                    wizPreviewChannelTab={wizPreviewChannelTab}
                    setWizPreviewChannelTab={setWizPreviewChannelTab}
                    wizChannel={wizChannel}
                    wizAppIoMode={wizAppIoMode}
                    wizMapping={wizMapping}
                    settInadCheckEnabled={config.inadCheckEnabled}
                    wizPecReserveMailConfigId={wizPecReserveMailConfigId}
                    wizSingleMode={wizSingleMode}
                    wizPdfFiles={wizPdfFiles}
                  />
                </div>
                </>
              )}

              {/* STEP 5: UPLOAD ALLEGATI */}
              {/* Difensivo: in modalità singola questo step non esiste nella step-bar
                  ([1,4,6]) — irraggiungibile a fix di handleWizAdvanceToStep5 applicato,
                  ma guardia aggiuntiva per non renderlo mai raggiungibile in futuro. */}
              {!wizSingleMode && wizStep === 5 && (() => {
                const expectedSet = new Set<string>();
                wizValidRows.forEach(row => {
                  wizAttachments.forEach(entry => {
                    const val = row[entry.key];
                    if (val) {
                      expectedSet.add(val);
                    }
                  });
                });

                const isAvantiDisabled = wizSending || (
                  wizAttachmentProgress !== null &&
                  wizAttachmentProgress.expected > 0 &&
                  wizAttachmentProgress.present < wizAttachmentProgress.expected
                );

                return (
                  <div style={{ maxWidth: '600px', margin: '0 auto' }}>
                    <h4 className="h6 fw-bold text-dark mb-3"><Paperclip className="text-warning me-2" size={16} />Passo 5: Upload Allegati</h4>

                    {wizChannel === 'SEND' && (
                      <div className="alert alert-info d-flex align-items-start gap-2 mb-3">
                        <AlertCircle size={16} className="mt-1 flex-shrink-0" />
                        <div>
                          I file devono essere firmati digitalmente in formato <strong>PAdES</strong> (firma integrata nel PDF stesso — il formato prodotto dalla maggior parte dei software di firma su documenti .pdf). Il formato .p7m non è utilizzabile su SEND. Un allegato non firmato correttamente viene rilevato dalla verifica automatica dopo il caricamento.
                        </div>
                      </div>
                    )}

                    <div className="mb-4 pb-3 border-bottom d-flex justify-content-between">
                      <button
                        className="btn btn-outline-secondary"
                        onClick={() => setWizStep(4)}
                        disabled={wizSending}
                      >
                        <ArrowLeft className="me-1" size={16} /> Indietro
                      </button>
                      <div className="d-flex gap-2">
                        <button
                          className="btn btn-outline-warning"
                          onClick={handleWizUploadAttachments}
                          disabled={wizSending || wizPdfFiles.length === 0}
                        >
                          {wizSending ? (
                            <>
                              <Loader2 className="icon-spin me-1" size={16} />
                              {wizUploadProgress ? `${wizUploadProgress.label}...` : 'Caricamento...'}
                            </>
                          ) : (
                            <><Upload className="me-1" size={16} /> Carica Allegati</>
                          )}
                        </button>
                        <button
                          className="btn btn-primary"
                          onClick={async () => {
                            await syncAndGoToStep(6);
                          }}
                          disabled={isAvantiDisabled}
                        >
                          Avanti <ArrowRight className="ms-1" size={16} />
                        </button>
                      </div>
                    </div>

                    <p className="small text-muted mb-3">
                      Carica gli allegati configurati al Passo 3 sul server prima di procedere al riepilogo.
                      Necessario anche per poter usare "Avvia Test" al passo successivo.
                    </p>

                    <div className="card shadow-sm border-warning mb-4">
                      <div className="card-header bg-warning-subtle py-2">
                        <h5 className="card-title small fw-bold mb-0 text-warning-emphasis">
                          <Paperclip className="me-1" size={16} /> Carica gli Allegati PDF per questa Spedizione
                        </h5>
                      </div>
                      <div className="card-body p-3">
                        <p className="small text-muted mb-2">
                          Seleziona o trascina qui i file PDF degli avvisi individuali (es. estratti dal desktop) oppure
                          un unico file ZIP che li contiene tutti (consigliato per molti destinatari).
                          Il nome del file PDF deve corrispondere a quello indicato nella colonna mappata del CSV.
                        </p>
                        <input
                          id="wiz_pdf_input"
                          type="file"
                          accept=".pdf,.zip"
                          multiple
                          className="form-control form-control-sm"
                          onChange={e => setWizPdfFiles(Array.from(e.target.files || []))}
                        />
                        <div className="form-text small text-muted">Puoi selezionare e caricare più file PDF o uno ZIP contemporaneamente.</div>
                        {wizPdfFiles.length > 0 && (
                          <div className="badge bg-primary mt-2 p-2 w-100 text-start">
                            <FileText className="me-1" size={16} /> {wizPdfFiles.length} allegati pronti per il caricamento
                          </div>
                        )}
                      </div>
                    </div>

                    {wizUploadProgress && (
                      <div className="mb-3">
                        <div className="d-flex justify-content-between small text-muted mb-1">
                          <span>{wizUploadProgress.label}...</span>
                          <span>
                            {(wizUploadProgress.loaded / (1024 * 1024)).toFixed(1)} / {(wizUploadProgress.total / (1024 * 1024)).toFixed(1)} MB
                            {' '}({wizUploadProgress.total > 0 ? Math.round((wizUploadProgress.loaded / wizUploadProgress.total) * 100) : 0}%)
                          </span>
                        </div>
                        <div className="progress" style={{ height: '8px' }}>
                          <div
                            className="progress-bar"
                            role="progressbar"
                            style={{ width: `${wizUploadProgress.total > 0 ? Math.min(100, (wizUploadProgress.loaded / wizUploadProgress.total) * 100) : 0}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {wizAttachmentProgress && wizAttachmentProgress.expected > 0 && (
                      <div className="mb-3">
                        <div className="d-flex justify-content-between small text-muted mb-1">
                          <span>Allegati: {wizAttachmentProgress.present} di {wizAttachmentProgress.expected} presenti</span>
                          <span>
                            {wizAttachmentProgress.expected > 0 ? Math.round((wizAttachmentProgress.present / wizAttachmentProgress.expected) * 100) : 0}%
                          </span>
                        </div>
                        <div className="progress" style={{ height: '8px' }}>
                          <div
                            className="progress-bar bg-success"
                            role="progressbar"
                            style={{ width: `${wizAttachmentProgress.expected > 0 ? Math.min(100, (wizAttachmentProgress.present / wizAttachmentProgress.expected) * 100) : 0}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {expectedSet.size > 0 && (() => {
                      const expectedList = Array.from(expectedSet);
                      const filteredList = expectedList.filter(filename => {
                        const isPresent = wizUploadedAttachmentFiles?.includes(filename) ?? false;
                        const matchesSearch = filename.toLowerCase().includes(wizAttachmentSearch.toLowerCase());
                        if (wizAttachmentFilter === 'present') return isPresent && matchesSearch;
                        if (wizAttachmentFilter === 'missing') return !isPresent && matchesSearch;
                        return matchesSearch;
                      });

                      const totalPresent = expectedList.filter(f => wizUploadedAttachmentFiles?.includes(f)).length;
                      const totalMissing = expectedList.length - totalPresent;

                      return (
                        <div className="card shadow-sm mt-3 mb-4">
                          <div className="card-header bg-light py-2 d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2">
                            <h6 className="card-title small fw-bold mb-0 text-dark">
                              <List className="me-1 text-primary" size={16} /> Verifica Allegati Richiesti ({expectedList.length})
                            </h6>
                            <div className="d-flex gap-2">
                              <div className="btn-group btn-group-xs" style={{ fontSize: '0.75rem' }}>
                                <button
                                  type="button"
                                  className={`btn btn-xs btn-outline-secondary py-0 px-2 ${wizAttachmentFilter === 'all' ? 'active' : ''}`}
                                  onClick={() => setWizAttachmentFilter('all')}
                                >
                                  Tutti
                                </button>
                                <button
                                  type="button"
                                  className={`btn btn-xs btn-outline-success py-0 px-2 ${wizAttachmentFilter === 'present' ? 'active' : ''}`}
                                  onClick={() => setWizAttachmentFilter('present')}
                                >
                                  Caricati ({totalPresent})
                                </button>
                                <button
                                  type="button"
                                  className={`btn btn-xs btn-outline-danger py-0 px-2 ${wizAttachmentFilter === 'missing' ? 'active' : ''}`}
                                  onClick={() => setWizAttachmentFilter('missing')}
                                >
                                  Mancanti ({totalMissing})
                                </button>
                              </div>
                            </div>
                          </div>
                          <div className="p-2 border-bottom bg-light">
                            <div className="input-group input-group-sm">
                              <span className="input-group-text bg-white border-end-0">
                                <Search className="text-muted" size={16} />
                              </span>
                              <input
                                type="text"
                                placeholder="Cerca file per nome..."
                                className="form-control border-start-0"
                                value={wizAttachmentSearch}
                                onChange={e => setWizAttachmentSearch(e.target.value)}
                              />
                              {wizAttachmentSearch && (
                                <button
                                  className="btn btn-outline-secondary"
                                  type="button"
                                  onClick={() => setWizAttachmentSearch('')}
                                >
                                  <X size={16} />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="card-body p-0" style={{ maxHeight: '200px', overflowY: 'auto' }}>
                            <ul className="list-group list-group-flush small">
                              {filteredList.length === 0 ? (
                                <li className="list-group-item text-center text-muted py-3">
                                  Nessun allegato corrisponde ai criteri di ricerca.
                                </li>
                              ) : (
                                filteredList.slice(0, 50).map(filename => {
                                  const isPresent = wizUploadedAttachmentFiles?.includes(filename) ?? false;
                                  return (
                                    <li key={filename} className="list-group-item d-flex justify-content-between align-items-center py-2">
                                      <span className="text-truncate" style={{ maxWidth: '80%' }}>
                                        <FileText className="me-2 text-danger" size={16} /> {filename}
                                      </span>
                                      {isPresent ? (
                                        <span className="badge bg-success-subtle text-success border border-success">
                                          <Check className="me-1" size={16} /> Caricato
                                        </span>
                                      ) : (
                                        <span className="badge bg-danger-subtle text-danger border border-danger">
                                          <X className="me-1" size={16} /> Mancante
                                        </span>
                                      )}
                                    </li>
                                  );
                                })
                              )}
                            </ul>
                          </div>
                          {filteredList.length > 50 && (
                            <div className="card-footer bg-light text-center text-muted small py-1 border-top">
                              Mostrati i primi 50 di {filteredList.length} allegati filtrati. Usa la ricerca per raffinare.
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <div className="mt-4 pt-3 border-top d-flex justify-content-between">
                      <button
                        className="btn btn-outline-secondary"
                        onClick={() => setWizStep(4)}
                        disabled={wizSending}
                      >
                        <ArrowLeft className="me-1" size={16} /> Indietro
                      </button>
                      <div className="d-flex gap-2">
                        <button
                          className="btn btn-outline-warning"
                          onClick={handleWizUploadAttachments}
                          disabled={wizSending || wizPdfFiles.length === 0}
                        >
                          {wizSending ? (
                            <>
                              <Loader2 className="icon-spin me-1" size={16} />
                              {wizUploadProgress ? `${wizUploadProgress.label}...` : 'Caricamento...'}
                            </>
                          ) : (
                            <><Upload className="me-1" size={16} /> Carica Allegati</>
                          )}
                        </button>
                        <button
                          className="btn btn-primary"
                          onClick={async () => {
                            await syncAndGoToStep(6);
                          }}
                          disabled={isAvantiDisabled}
                        >
                          Avanti <ArrowRight className="ms-1" size={16} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* STEP 6: ANTEPRIMA E INVIO */}
              {wizStep === 6 && (
                <div>
                  <h4 className="h6 fw-bold text-dark mb-3"><CheckCircle2 className="text-success me-2" size={16} />Passo {wizDisplayStep(6, wizSingleMode)}: Anteprima e Invio</h4>

                  {wizGroupChannels.length > 0 && (
                    <div className="alert alert-info d-flex align-items-center gap-2 mb-3">
                      <Info size={16} />
                      <div>
                        Lancio multicanale: canale <strong>{wizChannel}</strong> ({wizGroupIndex + 1} di {wizGroupChannels.length}) — {wizGroupChannels.join(', ')}.
                      </div>
                    </div>
                  )}

                  {wizChannel === 'SEND' && !wizSingleMode && wizCampaignId && (
                    <SignaturePanel
                      apiFetch={apiFetch}
                      token={token!}
                      adminApiBase={ADMIN_API_BASE}
                      campaignId={wizCampaignId}
                      status={wizSignatureJobStatus}
                      canReadAttachments={wizAccess?.canReadAttachments ?? true}
                      canEditSigner={role === 'admin' || (!!wizAccess && wizAccess.createdBy === username)}
                      signerUsername={wizAccess?.signerUsername ?? null}
                      signerDisplayName={wizAccess?.signerDisplayName ?? null}
                      onSignerChanged={() => setWizCampaignAccessReload((n) => n + 1)}
                    />
                  )}

                  <div className="mb-4 pb-3 border-bottom d-flex justify-content-between">
                    <button
                      className="btn btn-outline-secondary"
                      onClick={() => setWizStep(wizSingleMode ? (wizSingleNeedsTemplateStep ? 4 : 1) : 5)}
                      disabled={wizSending}
                    >
                      <ArrowLeft className="me-1" size={16} /> Indietro
                    </button>
                    <div className="d-flex gap-2">
                      {wizTestSendAllowed && (
                        <button
                          type="button"
                          className="btn btn-outline-primary"
                          onClick={async () => {
                            // Unica transizione forward del wizard che non sincronizzava prima di
                            // navigare: se l'operatore modifica l'oggetto/testo a step4, torna
                            // indietro da step6 e preme "Avvia Test" senza mai ripassare da un
                            // bottone "Avanti", il test veniva lanciato con il channelConfig
                            // ancora persistito (stale) mentre l'anteprima mostrava già il nuovo
                            // valore in locale — invio disallineato dalla preview.
                            await syncAndGoToStep(7);
                          }}
                          disabled={wizSending || !wizCampaignId || !wizTestAttachmentReady}
                          title={!wizCampaignId ? (wizSingleMode ? 'Completa prima il Passo 1 (Allegati)' : 'Completa prima il passo Upload Allegati') : (!wizTestAttachmentReady ? `Allegato mancante per il primo destinatario — verifica il Passo ${wizSingleMode ? 1 : 5}` : undefined)}
                        >
                          <TestTube className="me-1" size={16} />Avvia Test
                        </button>
                      )}
                      <button
                        className="btn btn-success"
                        onClick={handleWizLaunch}
                        disabled={wizSending || (wizSingleMode && !wizSingleNeedsTemplateStep && (!wizSubject.trim() || wizSendSubjectLenInvalid)) || (wizChannel === 'SEND' && !wizSingleMode && (!wizSignatureJobStatus || wizSignatureJobStatus.status !== 'done'))}
                      >
                        {wizSending ? (
                          <>
                            <Loader2 className="icon-spin me-1" size={16} />
                            {wizUploadProgress ? `${wizUploadProgress.label}...` : 'Spedizione in corso...'}
                          </>
                        ) : (
                          <><Send className="me-1" size={16} />Conferma ed Avvia Campagna</>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="border rounded bg-light p-4 mb-4" style={{ fontSize: '0.9rem' }}>
                    <div className="mb-2"><strong>Nome Campagna:</strong> {wizName}</div>
                    <div className="mb-2"><strong>Canale di Trasmissione:</strong> {wizChannel}</div>
                    {wizSingleMode && !wizSingleNeedsTemplateStep && (
                      <div className="mb-3">
                        <label className="form-label small fw-bold mb-1" htmlFor="wiz_single_final_subject">
                          Oggetto della Comunicazione <span className="text-danger">*</span>
                        </label>
                        <input
                          id="wiz_single_final_subject"
                          type="text"
                          className="form-control form-control-sm"
                          style={{ maxWidth: '480px' }}
                          placeholder="Es: Avviso Scadenza TARI 2026"
                          value={wizSubject}
                          onChange={e => setWizSubject(e.target.value)}
                          aria-invalid={wizSendSubjectLenInvalid || undefined}
                        />
                        {wizChannel === 'SEND' && (
                          <div className={`form-text small ${wizSendSubjectLenInvalid ? 'text-danger' : 'text-muted'}`}>
                            {wizSubject.length}/{SEND_SUBJECT_MAX} caratteri: SEND rifiuta oggetti più lunghi.
                          </div>
                        )}
                      </div>
                    )}
                    <div className="mb-2"><strong>File Destinatari:</strong> {wizCsvFile?.name} (<strong>{wizValidRows.length}</strong> record pronti per l'invio)</div>
                    {wizValidationErrors.length > 0 && (
                      <div className="mb-2 text-warning">
                        <AlertTriangle className="me-1" size={16} /> {wizValidationErrors.length} righe verranno escluse perché non hanno superato i controlli formali.
                      </div>
                    )}
                    {wizPdfFiles.length > 0 && (
                      <div className="mb-2 text-primary">
                        <Paperclip className="me-1" size={16} /> Allegati PDF caricati: <strong>{wizPdfFiles.length} file</strong>
                      </div>
                    )}
                    {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && (
                      <div className="mb-2 text-success">
                        <Smartphone className="me-1" size={16} /> Co-delivery App IO configurata ({wizAppIoMode === 'exclusive' ? 'esclusiva' : 'invio parallelo per utenti abilitati'})
                      </div>
                    )}
                    <div className="mt-3 pt-3 border-top">
                      {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'APP_IO') ? (() => {
                        // Nessun allegato configurato esplicitamente (wizAttachments vuoto):
                        // stesso fallback legacy del backend (resolveCustomAttachmentFilename,
                        // attachment.service.ts) — scansiona la riga corrente e usa la prima
                        // colonna il cui valore termina in .pdf, etichetta fissa allineata al
                        // testo generato da processTemplate per questo stesso caso.
                        const currentRow = wizValidRows[wizPreviewIndex];
                        let effectiveAttachments = wizAttachments;
                        if (effectiveAttachments.length === 0 && currentRow) {
                          const legacyKey = Object.keys(currentRow).find(
                            k => currentRow[k]?.toLowerCase().endsWith('.pdf')
                          );
                          if (legacyKey) {
                            effectiveAttachments = [{ key: legacyKey, label: 'Documento principale.pdf' }];
                          }
                        }
                        return (
                          <div className="row g-3">
                            <WizRecipientPreviewPanel
                              wizValidRows={wizValidRows}
                              wizPreviewIndex={wizPreviewIndex}
                              setWizPreviewIndex={setWizPreviewIndex}
                              wizPreviewResult={wizPreviewResult}
                              wizPreviewLoading={wizPreviewLoading}
                              wizPreviewChannelTab={wizPreviewChannelTab}
                              setWizPreviewChannelTab={setWizPreviewChannelTab}
                              wizChannel={wizChannel}
                              wizAppIoMode={wizAppIoMode}
                              wizMapping={wizMapping}
                              settInadCheckEnabled={config.inadCheckEnabled}
                              wizSingleMode={wizSingleMode}
                              wizPdfFiles={wizPdfFiles}
                              fullWidth={effectiveAttachments.length === 0 || !currentRow}
                              widthClass="col-lg-5"
                            />
                            {effectiveAttachments.length > 0 && currentRow && (
                              <div className="col-lg-7">
                                {effectiveAttachments.map((entry, idx) => (
                                  <WizAttachmentInlinePreview
                                    key={entry.key || idx}
                                    campaignId={wizCampaignId}
                                    row={currentRow}
                                    attachmentEntry={entry}
                                    apiFetch={apiFetch}
                                    bordered={false}
                                    singleMode={wizSingleMode}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })() : (
                        <WizAddressAttachmentPreviewPanel
                          wizValidRows={wizValidRows}
                          wizPreviewIndex={wizPreviewIndex}
                          setWizPreviewIndex={setWizPreviewIndex}
                          wizPostalAddressColumn={wizPostalAddressColumn}
                          wizPostalMunicipalityColumn={wizPostalMunicipalityColumn}
                          wizPostalZipColumn={wizPostalZipColumn}
                          wizPostalProvinceColumn={wizPostalProvinceColumn}
                          wizAttachments={wizAttachments}
                          campaignId={wizCampaignId}
                          apiFetch={apiFetch}
                          singleMode={wizSingleMode}
                        />
                      )}
                    </div>
                  </div>

                  {wizChannel === 'SEND' && !wizSingleMode && wizCampaignId && (
                    <SignaturePanel
                      apiFetch={apiFetch}
                      token={token!}
                      adminApiBase={ADMIN_API_BASE}
                      campaignId={wizCampaignId}
                      status={wizSignatureJobStatus}
                      canReadAttachments={wizAccess?.canReadAttachments ?? true}
                      canEditSigner={role === 'admin' || (!!wizAccess && wizAccess.createdBy === username)}
                      signerUsername={wizAccess?.signerUsername ?? null}
                      signerDisplayName={wizAccess?.signerDisplayName ?? null}
                      onSignerChanged={() => setWizCampaignAccessReload((n) => n + 1)}
                    />
                  )}

                  <div className="mt-4 pt-3 border-top d-flex justify-content-between">
                    <button
                      className="btn btn-outline-secondary"
                      onClick={() => setWizStep(wizSingleMode ? (wizSingleNeedsTemplateStep ? 4 : 1) : 5)}
                      disabled={wizSending}
                    >
                      <ArrowLeft className="me-1" size={16} /> Indietro
                    </button>
                    <div className="d-flex gap-2">
                      {wizTestSendAllowed && (
                        <button
                          type="button"
                          className="btn btn-outline-primary"
                          onClick={async () => {
                            // Unica transizione forward del wizard che non sincronizzava prima di
                            // navigare: se l'operatore modifica l'oggetto/testo a step4, torna
                            // indietro da step6 e preme "Avvia Test" senza mai ripassare da un
                            // bottone "Avanti", il test veniva lanciato con il channelConfig
                            // ancora persistito (stale) mentre l'anteprima mostrava già il nuovo
                            // valore in locale — invio disallineato dalla preview.
                            await syncAndGoToStep(7);
                          }}
                          disabled={wizSending || !wizCampaignId || !wizTestAttachmentReady}
                          title={!wizCampaignId ? (wizSingleMode ? 'Completa prima il Passo 1 (Allegati)' : 'Completa prima il passo Upload Allegati') : (!wizTestAttachmentReady ? `Allegato mancante per il primo destinatario — verifica il Passo ${wizSingleMode ? 1 : 5}` : undefined)}
                        >
                          <TestTube className="me-1" size={16} />Avvia Test
                        </button>
                      )}
                      <button
                        className="btn btn-success"
                        onClick={handleWizLaunch}
                        disabled={wizSending || (wizSingleMode && !wizSingleNeedsTemplateStep && (!wizSubject.trim() || wizSendSubjectLenInvalid)) || (wizChannel === 'SEND' && !wizSingleMode && (!wizSignatureJobStatus || wizSignatureJobStatus.status !== 'done'))}
                      >
                        {wizSending ? (
                          <>
                            <Loader2 className="icon-spin me-1" size={16} />
                            {wizUploadProgress ? `${wizUploadProgress.label}...` : 'Spedizione in corso...'}
                          </>
                        ) : (
                          <><Send className="me-1" size={16} />Conferma ed Avvia Campagna</>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {wizStep === 7 && wizTestSendAllowed && (
                <div style={{ maxWidth: '600px', margin: '0 auto' }}>
                  <h4 className="h6 fw-bold text-dark mb-3"><TestTube className="text-primary me-2" size={16} />Invio di prova</h4>
                  <p className="small text-muted mb-4">
                    Modifica Codice Fiscale{(wizChannel === 'EMAIL' || wizChannel === 'PEC') ? ' e destinazione' : ''} per
                    verificare l'esito reale dell'invio prima di lanciare la campagna. L'invio di prova usa il primo record
                    del CSV caricato come base, sovrascrivendo solo i campi qui sotto.
                  </p>
                  {wizChannel === 'POSTAL' && (
                    <div className="alert alert-info small d-flex gap-2 mb-3">
                      <Info size={16} className="flex-shrink-0 mt-1" />
                      <div>
                        La prova sulla Postalizzazione <strong>non spedisce la raccomandata</strong>: arriva solo
                        {wizPostalTestAppIo && wizPostalTestInad ? ' su App IO o via PEC, se il Codice Fiscale ha un domicilio digitale su INAD.' : wizPostalTestAppIo ? ' su App IO: usa un Codice Fiscale con App IO attivo.' : ' via PEC: usa un Codice Fiscale con un domicilio digitale su INAD.'}
                      </div>
                    </div>
                  )}

                  <div className="row g-3 mb-3">
                    <div className="col-md-6">
                      <label className="form-label small fw-bold">Codice Fiscale *</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        value={wizTestForm.codiceFiscale}
                        onChange={(e) => setWizTestForm((prev) => ({ ...prev, codiceFiscale: e.target.value.toUpperCase() }))}
                      />
                    </div>

                    {wizChannel === 'EMAIL' && (
                      <div className="col-md-6">
                        <label className="form-label small fw-bold">Indirizzo E-mail *</label>
                        <input
                          type="email"
                          className="form-control form-control-sm"
                          value={wizTestForm.email}
                          onChange={(e) => setWizTestForm((prev) => ({ ...prev, email: e.target.value }))}
                        />
                      </div>
                    )}

                    {wizChannel === 'PEC' && (
                      <div className="col-md-6">
                        <label className="form-label small fw-bold">Indirizzo PEC *</label>
                        <input
                          type="email"
                          className="form-control form-control-sm"
                          value={wizTestForm.pec}
                          onChange={(e) => setWizTestForm((prev) => ({ ...prev, pec: e.target.value }))}
                        />
                      </div>
                    )}

                  </div>

                  {wizTestError && (
                    <div className="alert alert-danger py-2 small">{wizTestError}</div>
                  )}

                  <div className="mt-4 pt-3 border-top d-flex justify-content-between">
                    <button
                      type="button"
                      className="btn btn-outline-secondary"
                      onClick={() => setWizStep(6)}
                      disabled={wizTestSubmitting}
                    >
                      <ArrowLeft className="me-1" size={16} /> Indietro
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleWizTestSend}
                      disabled={wizTestSubmitting || !wizTestForm.codiceFiscale.trim()}
                    >
                      {wizTestSubmitting ? (
                        <><Loader2 className="icon-spin me-1" size={16} />Invio...</>
                      ) : (
                        <><Send className="me-1" size={16} />Invia</>
                      )}
                    </button>
                  </div>

                  {wizTestHistory.length > 0 && (
                    <div className="mt-4 pt-3 border-top">
                      <div className="d-flex justify-content-between align-items-center mb-2">
                        <h6 className="small fw-bold text-dark mb-0">Invii di prova in questa sessione</h6>
                        {wizTestCampaignId && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary"
                            onClick={() => { navigate({ view: 'campaign-detail', campaignId: wizTestCampaignId }); }}
                            title="La campagna di prova riusa lo stesso destinatario tra invii successivi: qui vedi lo storico completo, non solo quello di questa sessione"
                          >
                            <ExternalLink className="me-1" size={16} />Vedi dettaglio test
                          </button>
                        )}
                      </div>
                      <ul className="list-unstyled small mb-0">
                        {wizTestHistory.map((h) => (
                          <li key={h.attemptId} className="mb-1">
                            <CheckCircle2 className="text-success me-1" size={16} />
                            <strong>{h.codiceFiscale}</strong> — {new Date(h.sentAt).toLocaleString('it-IT')}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* VIEW: STATISTICHE */}
          {view === 'statistiche' && (
            <StatisticsView apiFetch={apiFetch} onOpenCampaign={(id) => { navigate({ view: 'campaign-detail', campaignId: id }); }} formatEuroCents={formatEuroCents} />
          )}

          {view === 'notifiche-ricerca' && <NotificationSearchView />}

          {/* Abbinamento OCR da CSV: fuori dalla vista del dettaglio, durante
              la scrittura resta aperta anche uscendo (esito visibile). */}
          {detail.ocrImportOpen && (
            <OcrImportModal campaign={detail.campaign} writingRef={detail.ocrImportWritingRef} onClose={() => detail.setOcrImportOpen(false)} />
          )}

          {view === 'ricerca-iun-send' && sendIunLookup === 'unknown' && (
            <div className="text-center text-muted py-5"><Loader2 className="icon-spin me-1" size={16} />Caricamento…</div>
          )}
          {view === 'ricerca-iun-send' && sendIunLookup === 'yes' && (
            <SendIunLookupView
              apiFetch={apiFetch}
              canDownloadNotifiedDocuments={role === 'admin'}
              renderSendStatus={(status) => <SendStatusBadge status={status} />}
              sendStatusLabel={(status) => SEND_STATUS_META[status]?.label ?? status}
            />
          )}

          {view === 'reinvio-esito' && resendJobId && (
            <ResendScanView
              key={resendJobId}
              apiFetch={apiFetch}
              jobId={resendJobId}
              onBackToCampaign={(id) => { navigate({ view: 'campaign-detail', campaignId: id }); }}
              onOpenDraft={(id) => { navigate({ view: 'invio-massivo-wizard', draftId: id }); }}
            />
          )}

          {view === 'arricchimento' && <ArricchimentoView />}

          {/* VIEW: IMPOSTAZIONI (solo admin: un operatore ci arriva solo con Indietro, e viene rinviato) */}
          {view === 'impostazioni' && role === 'admin' && <SettingsView />}

          {/* VIEW: AUDIT LOGS */}
          {view === 'audit-logs' && <AuditLogsView />}
          {view === 'cerca-domicilio' && <CercaDomicilioView />}
          {view === 'template-dashboard' && <TemplateView />}
          {view === 'verifica-domicili' && <VerificaDomiciliView />}

          {/* VIEW: GUIDA */}
          {view === 'guida' && <GuidaView />}

          {/* VIEW: CAMPAIGN DETAIL */}
          {view === 'campaign-detail' && <CampaignDetailView />}

        </NotificationDetailProvider>
        </div>
      </main>

      {newVersionAvailable && (
        <div
          className="position-fixed bottom-0 end-0 m-3 p-3 bg-dark text-white rounded shadow-lg d-flex align-items-center gap-3"
          style={{ zIndex: 9999, maxWidth: '440px', border: '1px solid #0d6efd' }}
        >
          <div className="small">
            <div className="fw-bold text-warning d-flex align-items-center gap-1 mb-1">
              <RefreshCw size={14} className="icon-spin" /> Nuova versione di ComunicaPA ({newVersionAvailable})
            </div>
            <div>Lo stack è stato aggiornato. Ricarica la pagina per applicare i nuovi menu e aggiornamenti.</div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary text-nowrap fw-semibold"
            onClick={() => window.location.reload()}
          >
            Ricarica Ora
          </button>
        </div>
      )}

      {unsignedDecision && (
        <UnsignedDecisionModal
          apiFetch={apiFetch}
          campaignId={unsignedDecision.campaignId}
          status={unsignedDecision.status}
          arubaEnabled={unsignedDecision.arubaEnabled}
          signatureRequired={unsignedDecision.signatureRequired}
          onDecision={unsignedDecision.resolve}
        />
      )}
    </div>
    </AppContext>
  );
}
