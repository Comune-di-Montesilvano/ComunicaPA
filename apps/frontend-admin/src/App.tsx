import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { useRubberBand } from './lib/use-rubber-band';
import { SendIunLookupView } from './components/send-iun-lookup/SendIunLookupView';
import { ResendScanView } from './components/resend-scan/ResendScanView';
import { StatisticsView } from './components/StatisticsView';
import { UnsignedDecisionModal } from './components/signature/UnsignedDecisionModal';
import { HelpCircle, Loader2, AlertTriangle, User, Building2, Lock, RefreshCw } from 'lucide-react';

import { ADMIN_ONLY_VIEWS, documentTitle, isCanonicalPath, isPlainClick, pathToRoute, routeKey, routeToPath, settingsTabOf, type Route, type SettingsTab, type View } from './routes';
import { browserHistory, resolveNavigation, type NavContext, type NavIntent, type NavOrigin, type Tri } from './navigation';
import { shouldAnimateRoute } from './lib/page-transition';
import { withViewTransition } from './lib/view-transition';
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
import { Sidebar } from './shell/Sidebar';
import { Topbar } from './shell/Topbar';
import { WizardView } from './views/wizard/WizardView';
import { useDomicileVerificationStore } from './stores/domicile-verification';
import { useEnrichmentStore } from './stores/enrichment';
import { useSettingsStore } from './stores/settings';
import { errorMessage } from './error-message';
import { notify } from './notify';
import { API_BASE, ADMIN_API_BASE, createApiFetch, isJwtExpired, type ApiFetch } from './api';
import { AppContext, makeEpoch, useLatestCallback, type AppContextValue } from './app-context';
import { useAppConfig } from './stores/app-config';
import { SEND_STATUS_META, formatEuroCents, DEFAULT_BRAND_NAME } from './format';
import { useCampaignsStore } from './stores/campaigns';
import { useCampaignDetailStore } from './stores/campaign-detail';
import { useWizardStore } from './stores/wizard';
import { browserStorage, dropRecent } from './lib/local-memory';
import { useViewMemory } from './stores/view-memory';
import { SendStatusBadge } from './ui/badges';
import { ToastHost } from './components/ui/ToastHost';
import { ThemeSwitch } from './components/ui/ThemeSwitch';
import { useLastNonNull } from './components/ui/use-last-non-null';
import { loginErrorMessage } from './login-error';

export function App(): React.JSX.Element {
  const [token, setToken] = useState<string | null>(localStorage.getItem('comunicapa_token'));
  const [pageEl, setPageEl] = useState<HTMLDivElement | null>(null);
  useRubberBand(pageEl, { page: true });
  const [username, setUsername] = useState<string | null>(localStorage.getItem('comunicapa_username'));
  // Utente corrente letto al momento della chiamata (callback passate agli store, es.
  // onCampaignNotAccessible): mai quello catturato dal render che le ha create.
  const usernameRef = useRef(username);
  useLayoutEffect(() => { usernameRef.current = username; }, [username]);
  const [displayName, setDisplayName] = useState<string | null>(localStorage.getItem('comunicapa_display_name'));
  const [role, setRole] = useState<string | null>(localStorage.getItem('comunicapa_role'));
  const [canUsePostal, setCanUsePostal] = useState<boolean>(localStorage.getItem('comunicapa_can_use_postal') === 'true');
  // apiFetch con identità stabile: legge il token dell'ultimo render (ref
  // aggiornato nel primo layout effect di App, prima di qualunque altro).
  const tokenRef = useRef(token);
  useLayoutEffect(() => { tokenRef.current = token; }, [token]);
  // eslint-disable-next-line react-hooks/refs, react-hooks/immutability -- ref e handleLogout letti solo alla chiamata di apiFetch, mai nel render
  const [apiFetch] = useState<ApiFetch>(() => createApiFetch(() => tokenRef.current, () => handleLogout('expired')));
  // Configurazione SALVATA (shell e viste fuori da Impostazioni): i moduli di
  // Impostazioni restano stato proprio e la aggiornano solo dopo un salvataggio.
  const config = useAppConfig(apiFetch, token);
  const { ioServices } = config;
  const fetchMailConfigs = config.reloadMailConfigs;
  const fetchTemplates = config.reloadTemplates;
  const fetchIoServices = config.reloadIoServices;
  const fetchPostalProviders = config.reloadPostalProviders;
  // Verifica Domicili: tracciato, job aperto e storico sopravvivono alla vista
  // (il polling del job prosegue anche fuori vista).
  const domicileVerif = useDomicileVerificationStore(apiFetch, ioServices, token);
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
  // Vista "Esito reinvio": il job viene dall'indirizzo (refresh, Indietro/Avanti).
  const resendJobId = route.view === 'reinvio-esito' ? route.resendJobId : null;

  // Dettaglio campagna aperto: stato in store, vivo anche fuori dalla vista.
  const campaignsStore = useCampaignsStore({ apiFetch });
  const { fetchCampaigns, patchCampaign } = campaignsStore;
  const detail = useCampaignDetailStore({
    apiFetch,
    token,
    // eslint-disable-next-line react-hooks/immutability -- ciclo store↔navigate: chiamata solo da handler/effetti, a navigate già dichiarata
    navigate: (target, opts) => navigate(target, opts),
    navEpoch,
    fetchCampaigns,
    patchCampaign,
    onCampaignNotAccessible: (id) => {
      const st = browserStorage();
      const user = usernameRef.current;
      if (st && user) dropRecent(st, user, id);
    },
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
    username,
    route,
    config,
  });
  const {
    resetWizard, setWizSingleMode, unsignedDecision, wizCampaignId, wizSavedAfterLeavingRef,
    wizSingleMode,
  } = wizard;
  // Decisione allegato non firmato: dati di prima durante l'uscita animata.
  const lastUnsignedDecision = useLastNonNull(unsignedDecision);

  // Admin sempre autorizzato; un 'user' solo se presente nell'elenco
  // caricato al login (canUsePostal) — gate solo UX, il controllo reale
  // resta server-side in launch()/launchTestSend().
  const canSelectPostal = role === 'admin' || canUsePostal;

  // Tab delle Impostazioni: viene dall'indirizzo (/impostazioni/:tab).
  const activeSettingsTab = settingsTabOf(route);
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
        throw new Error(loginErrorMessage(res.status, errData));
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
      notify.error(job.campaignConversionError || 'Creazione bozza campagna fallita');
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
    const prev = routeRef.current;
    const prevKey = routeKey(prev);
    if (!opts.keepEpoch && (routeKey(next) !== prevKey || decision.resetWizard || decision.resetViewState)) navEpoch.current++;
    // Cambio vista scelto dall'operatore: gli errori della vista lasciata non lo seguono.
    // Mai sui rinvii automatici ('auto'): spesso arrivano subito dopo l'errore da mostrare.
    if (origin === 'click' && routeKey(next) !== prevKey) notify.dismissErrors();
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
    // Ref, epoca e cronologia restano sincroni (sopra); lo stato della vista
    // cambia dentro la View Transition, che il browser esegue al frame dopo.
    const apply = (): void => {
      // Superata da una navigazione più recente prima del frame della transizione: non si applica.
      if (routeRef.current !== next) return;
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
    };
    if (shouldAnimateRoute(prev, next, origin, { keepEpoch: opts.keepEpoch })) withViewTransition(apply, { rootClass: 'vt-page' });
    else apply();
    if (origin === 'click' && routeKey(next) === prevKey) setSameRouteClick(n => n + 1);
    // Clic su un link alla campagna già aperta: la route non cambia, quindi
    // l'effetto del dettaglio non riparte; si aggiornano i dati (stessa
    // campagna: filtri e pagina restano).
    if (origin === 'click' && next.view === 'campaign-detail' && routeKey(next) === prevKey && token) {
      void detail.loadCampaignDetail(next.campaignId, navEpoch.current);
    }
  });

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
      const prev = routeRef.current;
      routeRef.current = next;
      navEpoch.current++;
      notify.dismissErrors();
      if (shouldAnimateRoute(prev, next, 'pop')) withViewTransition(() => { if (routeRef.current === next) setRoute(next); }, { rootClass: 'vt-page' });
      else setRoute(next);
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

  // Contesto per shell e viste: callback con identità stabile. Gli store sono
  // oggetti nuovi a ogni render di App, quindi anche il valore lo è: le viste
  // non mettono funzioni degli store nelle deps degli effetti (setter e ref sì).
  // eslint-disable-next-line react-hooks/refs -- makeEpoch legge il ref solo dentro captureEpoch(), mai nel render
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
      <>
      <div className="login-page-wrapper">
        <div className="login-glow-1"></div>
        <div className="login-glow-2"></div>
        {/* Tema scelto prima di entrare: la preferenza è del browser, non dell'utente */}
        <div className="login-theme-switch"><ThemeSwitch /></div>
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
      <ToastHost />
      </>
    );
  }

  // Render Shell Layout for Authenticated Users
  return (
    <AppContext value={appCtx}>
    <div className="bo-shell-root">
      <Sidebar lastSettingsTab={lastSettingsTab} onNavigate={() => setSidebarOpen(false)} />

      {/* Backdrop mobile: chiude la sidebar toccando fuori */}
      <button
        type="button"
        className="bo-sidebar-backdrop"
        aria-label="Chiudi menu"
        onClick={() => setSidebarOpen(false)}
      ></button>

      <Topbar sidebarOpen={sidebarOpen} onToggleSidebar={() => setSidebarOpen((o) => !o)} />

      {/* Main Content Area */}
      <main className="bo-content">
        <div className="bo-content-inner" ref={setPageEl}>
        <NotificationDetailProvider>

          {/* VIEW: DASHBOARD */}
          {view === 'dashboard' && <DashboardRouteView />}

              {/* VIEW: INVIO MASSIVO */}
          {view === 'invio-massivo' && <CampaignListView />}
          {/* VIEW: WIZARD INVIO MASSIVO */}
          {view === 'invio-massivo-wizard' && <WizardView />}

          {/* VIEW: STATISTICHE */}
          {view === 'statistiche' && (
            <StatisticsView apiFetch={apiFetch} onOpenCampaign={(id) => { navigate({ view: 'campaign-detail', campaignId: id }); }} formatEuroCents={formatEuroCents} />
          )}

          {view === 'notifiche-ricerca' && <NotificationSearchView />}

          {/* Abbinamento OCR da CSV: fuori dalla vista del dettaglio, durante
              la scrittura resta aperta anche uscendo (esito visibile). */}
          <OcrImportModal open={detail.ocrImportOpen} campaign={detail.campaign} writingRef={detail.ocrImportWritingRef} onClose={() => detail.setOcrImportOpen(false)} />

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
          style={{ zIndex: 9999, maxWidth: '440px', border: '1px solid var(--bo-link-bright)' }}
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

      <UnsignedDecisionModal
        open={unsignedDecision !== null}
        decision={lastUnsignedDecision && {
          apiFetch,
          campaignId: lastUnsignedDecision.campaignId,
          status: lastUnsignedDecision.status,
          arubaEnabled: lastUnsignedDecision.arubaEnabled,
          signatureRequired: lastUnsignedDecision.signatureRequired,
          onDecision: lastUnsignedDecision.resolve,
        }}
      />
    </div>
    <ToastHost />
    </AppContext>
  );
}
