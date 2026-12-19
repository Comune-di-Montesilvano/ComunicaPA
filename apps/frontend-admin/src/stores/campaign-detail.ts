// Dettaglio campagna aperto (/campagne/:id): campagna, contatori, grafici,
// pagina e filtri dei destinatari. Creato una volta in App: tornando sulla
// stessa campagna (es. da /reinvio/:jobId o con Indietro) filtri e pagina
// restano; una campagna diversa li azzera (loadCampaignDetail).

import { useEffect, useRef, useState } from 'react';
import { ApiAuthError, type ApiFetch } from '../api';
import { notify } from '../notify';
import type { NavigateOpts } from '../app-context';
import { errorMessage } from '../error-message';
import { splitResendJobs, type ResendScanJobView } from '../resend-scan';
import type { Route } from '../routes';
import { CAMPAIGN_NOT_ACCESSIBLE_MESSAGE, type Campaign } from './campaigns';

interface InadStatusBatch {
  id: string;
  recipientCount: number;
  done: boolean;
  state: string | null;
  error: string | null;
}
export interface InadStatusInfo {
  requestedAt: string | null;
  totalBatches: number;
  completedBatches: number;
  batches: InadStatusBatch[];
  pivaTotal: number;
  pivaCompleted: number;
}

export interface CampaignDetailStoreDeps {
  apiFetch: ApiFetch;
  /** Sessione: la verifica su Poste in corso si rilegge a ogni nuova sessione. */
  token: string | null;
  navigate(target: Route | null, opts?: NavigateOpts): void;
  /** Epoca di navigazione (sola lettura): il rinvio su 404 la confronta. */
  navEpoch: { readonly current: number };
  fetchCampaigns(): Promise<void>;
  /** Aggiorna nella lista la riga della campagna appena riletta. */
  patchCampaign(c: Partial<Campaign> & { id: string }): void;
  /** Campagna non più accessibile (404/403): la si toglie da "Aperte di recente". */
  onCampaignNotAccessible?(id: string): void;
}

export function useCampaignDetailStore(deps: CampaignDetailStoreDeps) {
  const { apiFetch, token, navigate, navEpoch, fetchCampaigns, patchCampaign, onCampaignNotAccessible } = deps;

  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  // Campagna aperta, aggiornata in modo sincrono da loadCampaignDetail: i
  // fetch del dettaglio la confrontano prima di scrivere lo state. Bug reale:
  // passando da una campagna all'altra, una risposta in ritardo della
  // precedente sovrascriveva i contatori (es. Discrepanze GlobalCom/Poste e
  // Controllati su Poste a zero) finché non si usciva e rientrava.
  const selectedCampaignIdRef = useRef<string | null>(null);
  const isCurrentCampaign = (id: string) => selectedCampaignIdRef.current === id;
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [loadingCampaignDetail, setLoadingCampaignDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [failureGroups, setFailureGroups] = useState<Array<{ errorMessage: string; count: number; recipientIds: string[] }>>([]);
  const [retryingGroup, setRetryingGroup] = useState<string | null>(null);
  // Job async (CampaignBulkRetryProcessor) — "Rimetti in coda tutti" non è più
  // una singola richiesta sincrona (limite 500 legato al rischio timeout
  // proxy/event-loop su migliaia di destinatari): il bottone crea un job e
  // questo stato traccia il polling fino a DONE/FAILED.
  const [retryBulkJobId, setRetryBulkJobId] = useState<string | null>(null);
  const [retryBulkStatus, setRetryBulkStatus] = useState<{
    status: 'queued' | 'processing' | 'done' | 'failed';
    totalCount: number;
    processedCount: number;
    requeuedCount: number;
    failed: Array<{ recipientId: string; reason: string }>;
    errorMessage: string | null;
  } | null>(null);
  // PEC difformi Registro Imprese (destinatari PENDING_REVIEW): pannello a
  // parte, mai legato allo status campagna (può esistere anche a campagna
  // già COMPLETED) — stesso principio "un pannello, un proprio polling" già
  // in uso per gli altri pannelli di dettaglio campagna.
  const [pendingPecReview, setPendingPecReview] = useState<Array<{ recipientId: string; fullName: string | null; codiceFiscale: string; pecOriginale: string | null; pecTrovata: string | null }>>([]);

  const [recipientsPage, setRecipientsPage] = useState<{ page: number; pageSize: number; total: number; items: Array<{ id: string; fullName: string | null; codiceFiscale: string; email: string | null; pec: string | null; status: string; downloadCount: number; costCents?: number | null; iun?: string | null; sendStatus?: string | null; sendStatusUpdatedAt?: string | null; sendStatusSince?: string | null; sendLastCheckedAt?: string | null; sendLegalAt?: string | null; sendEntityLegalAt?: string | null; postalStatus?: string | null; postalStatusUpdatedAt?: string | null; postalDeliveryStatus?: string | null; postalDeliveryCode?: number | null; postalDeliveryDate?: string | null; postalAcceptanceId?: string | null; posteVerificationStatus?: string | null; posteDeliveredAt?: string | null; legalOutcome?: string | null; legalOutcomeReason?: string | null; legalOutcomeAt?: string | null; sentAt?: string | null; firstReadAt?: string | null; attemptsCount?: number; lastError?: string | null; protocolNumber?: number | null; protocolYear?: number | null; resentCampaign?: { id: string; name: string } | null; inadCheck?: { found: boolean; diverted: boolean } | null; signatureCheck?: { valid: boolean; reason: string | null } | null }> } | null>(null);
  const [recipientsSearch, setRecipientsSearch] = useState('');
  const [recipientsPageNum, setRecipientsPageNum] = useState(1);
  const [recipientsStatusFilter, setRecipientsStatusFilter] = useState('');
  const [recipientsDeliveryStatusFilter, setRecipientsDeliveryStatusFilter] = useState('');
  const [recipientsPostalDeliveryStatusFilter, setRecipientsPostalDeliveryStatusFilter] = useState('');
  const [recipientsSortBy, setRecipientsSortBy] = useState<string>('alphabetical');
  const [recipientsSortDir, setRecipientsSortDir] = useState<'ASC' | 'DESC'>('ASC');
  // Tag combinabili in AND: "diverted" (dirottato INAD), "primary" (canale
  // primario, non dirottato), "appio" (co-consegna App IO tentata).
  const [recipientsTagsFilter, setRecipientsTagsFilter] = useState<string[]>([]);

  const [recipientsDownloadFilter, setRecipientsDownloadFilter] = useState('');
  const [recipientsDownloadChannelFilter, setRecipientsDownloadChannelFilter] = useState('');
  // '' | 'yes' (solo rimandati) | 'no' (esclusi i rimandati), vedi recipient-resent.util.ts
  const [recipientsResentFilter, setRecipientsResentFilter] = useState('');
  const [recipientsFiltersPanelOpen, setRecipientsFiltersPanelOpen] = useState(false);

  const [recipientsFilterOptions, setRecipientsFilterOptions] = useState<{ statuses: Array<string | { value: string; count: number }>; deliveryStatuses: Array<string | { value: string; count: number }>; postalDeliveryStatuses?: Array<string | { value: string; count: number }>; posteCheckedCount?: number; resentCount?: number; downloadChannelCombos?: Array<{ value: string; count: number }> } | null>(null);
  const [channelBreakdown, setChannelBreakdown] = useState<{ primaryOnly: number; both: number; appIoOnly: number; appIoDespitePrimaryFail: number; neither: number; inadDiverted: number; appIoMode: 'none' | 'parallel' | 'exclusive'; inadCheckRan: boolean } | null>(null);

  const [effectiveChannelBreakdown, setEffectiveChannelBreakdown] = useState<Record<string, number> | null>(null);
  const [campaignSendStageCounts, setCampaignSendStageCounts] = useState<{ queued: number; protocollato: number; inviato: number; fallito: number } | null>(null);
  const [sendStatusBreakdown, setSendStatusBreakdown] = useState<Array<{ status: string | null; count: number }> | null>(null);
  const [postalStatusBreakdown, setPostalStatusBreakdown] = useState<Array<{ status: string | null; count: number }> | null>(null);

  const [maggioliSummary, setMaggioliSummary] = useState<{ notifiche: number; mancate: number; senzaOcr: number; ocrMancanti: number; nonEsportabili: number } | null>(null);
  const [postalDeliveryStatusBreakdown, setPostalDeliveryStatusBreakdown] = useState<Array<{ status: string | null; count: number }> | null>(null);
  const [campaignCost, setCampaignCost] = useState<{ campaignId: string; totalCostCents: number; byChannel: Array<{ channel: string; totalCostCents: number; uncalculatedCount: number }> } | null>(null);
  const [campaignCostSavings, setCampaignCostSavings] = useState<{ campaignId: string; totalSavingCents: number; postalNotEstimableCount: number; sendEstimatedCount?: number } | null>(null);
  const [campaignPaymentTotal, setCampaignPaymentTotal] = useState<{ campaignId: string; enabled: boolean; totalAmountCents: number; recipientsWithPaymentCount: number } | null>(null);
  const [downloadCombinations, setDownloadCombinations] = useState<Array<{ channels: string[]; count: number; sentSuccessfully: boolean }> | null>(null);
  const [postalNoDigitalDownloaded, setPostalNoDigitalDownloaded] = useState(0);

  // Reinvio destinatari filtrati: verifica ANPR/Registro Imprese aperta nella
  // vista "reinvio-esito" e ultima verifica della campagna aperta (avviso nel dettaglio).
  const [resendLatestJob, setResendLatestJob] = useState<ResendScanJobView | null>(null);
  const [resendJobHistory, setResendJobHistory] = useState<ResendScanJobView[]>([]);

  const [posteRun, setPosteRun] = useState<{ campaignId: string; running: boolean; total: number; done: number; delivered: number; returned: number; errors: number; skipped?: number; remaining?: number; etaSeconds?: number; blockedUntil?: string | null } | null>(null);

  // Azioni in corso (lancio, annullamento, reinvii): restano tali uscendo e
  // rientrando nel dettaglio finché la richiesta non risponde.
  const [launching, setLaunching] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [resendingOutcome, setResendingOutcome] = useState<string | null>(null);
  const [resendStarting, setResendStarting] = useState(false);

  // Abbinamento OCR a posteriori da CSV (campagne SEND/POSTAL): finestra
  // montata da App fuori dalla vista, così durante la scrittura resta aperta
  // con l'esito anche uscendo dal dettaglio (Indietro durante l'invio).
  const [ocrImportOpen, setOcrImportOpen] = useState(false);
  // Scrittura OCR in corso: la finestra non si chiude cambiando route.
  const ocrImportWritingRef = useRef(false);

  // Verifica INAD in corso (campagna in checking_inad): avanzamento dei batch.
  const [inadStatusInfo, setInadStatusInfo] = useState<InadStatusInfo | null>(null);
  const [loadingInadStatus, setLoadingInadStatus] = useState<boolean>(false);

  const fetchResendLatestJob = async (campaignId: string) => {
    try {
      const res = await apiFetch(`/resend-scan/campaigns/${campaignId}/jobs`);
      if (!isCurrentCampaign(campaignId)) return;
      if (!res.ok) { setResendLatestJob(null); setResendJobHistory([]); return; }
      const jobs = (await res.json()) as ResendScanJobView[];
      if (!isCurrentCampaign(campaignId)) return;
      const { banner, history } = splitResendJobs(jobs);
      setResendLatestJob(banner);
      setResendJobHistory(history);
    } catch {
      /* avviso facoltativo: nessun errore a video */
    }
  };

  const fetchInadStatus = async (campaignId: string): Promise<InadStatusInfo | null> => {
    setLoadingInadStatus(true);
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/inad-check/status`);
      if (!res.ok) return null;
      const data: InadStatusInfo = await res.json();
      setInadStatusInfo(data);
      return data;
    } catch {
      return null;
    } finally {
      setLoadingInadStatus(false);
    }
  };

  const fetchCampaignDetail = async (id: string, epoch: number = navEpoch.current) => {
    setLoadingCampaignDetail(true);
    setDetailError(null);
    try {
      const res = await apiFetch(`/campaigns/${id}`);
      if (res.status === 404 || res.status === 403) onCampaignNotAccessible?.(id);
      if (res.status === 404) {
        // Bozza di un altro operatore (o campagna eliminata): torna all'elenco,
        // solo se l'operatore è ancora dove ha chiesto il dettaglio (epoca).
        if (!isCurrentCampaign(id) || navEpoch.current !== epoch) return;
        setDetailError(CAMPAIGN_NOT_ACCESSIBLE_MESSAGE);
        notify.error(CAMPAIGN_NOT_ACCESSIBLE_MESSAGE);
        navigate({ view: 'invio-massivo' }, { origin: 'auto', intent: 'redirect' });
        void fetchCampaigns();
        return;
      }
      if (!res.ok) throw new Error('Impossibile caricare il dettaglio della campagna.');
      const data = await res.json();
      patchCampaign({ ...data, id });
      if (!isCurrentCampaign(id)) return;
      setCampaign(data);
      if (data.status === 'checking_inad') {
        fetchInadStatus(id);
      }
    } catch (err) {
      if (err instanceof ApiAuthError || !isCurrentCampaign(id)) return;
      setDetailError(errorMessage(err));
    } finally {
      if (isCurrentCampaign(id)) setLoadingCampaignDetail(false);
    }
  };

  const fetchPendingPecReview = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/pending-pec-review`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setPendingPecReview(data.recipients ?? []);
    } catch {
      // best-effort, stesso principio del polling di dettaglio campagna
    }
  };

  const fetchFailureGroups = async (campaignId: string) => {
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/failures/by-reason`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(campaignId)) return;
      setFailureGroups(data);
    } catch {
      // Non bloccante.
    }
  };

  const fetchChannelBreakdown = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/channel-stats`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setChannelBreakdown(data.breakdown);
    } catch {
      // Non bloccante: la pagina dettaglio resta usabile senza il breakdown.
    }
  };

  const fetchEffectiveChannelBreakdown = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/effective-channel-stats`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setEffectiveChannelBreakdown(data.breakdown);
    } catch {
      // Non bloccante: la pagina dettaglio resta usabile senza il breakdown.
    }
  };

  const fetchCampaignSendStageCounts = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/send-stage-counts`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setCampaignSendStageCounts(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza la barra a stadi.
    }
  };

  const fetchSendStatusBreakdown = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/send-status-breakdown`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setSendStatusBreakdown(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza la barra.
    }
  };

  // Mai nel polling da 5 s: ricalcola gli esiti di tutta la campagna.
  const fetchMaggioliSummary = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/maggioli-export-summary`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setMaggioliSummary(data);
    } catch {
      // Non bloccante: senza riepilogo il bottone non compare.
    }
  };

  const fetchPostalStatusBreakdown = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/postal-status-breakdown`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setPostalStatusBreakdown(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza la barra.
    }
  };

  const fetchPostalDeliveryStatusBreakdown = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/postal-delivery-status-breakdown`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setPostalDeliveryStatusBreakdown(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza la barra.
    }
  };

  const fetchCampaignCost = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/cost`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setCampaignCost(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza il costo.
    }
  };

  const fetchCampaignCostSavings = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/cost-savings`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setCampaignCostSavings(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza il risparmio.
    }
  };

  const fetchCampaignPaymentTotal = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/payment-total`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setCampaignPaymentTotal(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza il totale PagoPA.
    }
  };

  const RECIPIENTS_PAGE_SIZE = 50;

  const fetchRecipientsPage = async (
    campaignId: string,
    page: number = recipientsPageNum,
    search: string = recipientsSearch,
    statusFilter: string = recipientsStatusFilter,
    deliveryStatusFilter: string = recipientsDeliveryStatusFilter,
    tagsFilter: string[] = recipientsTagsFilter,
    downloadFilter: string = recipientsDownloadFilter,
    postalDeliveryStatusFilter: string = recipientsPostalDeliveryStatusFilter,
    sortBy: string = recipientsSortBy,
    sortDir: string = recipientsSortDir,
    downloadChannelFilter: string = recipientsDownloadChannelFilter,
    resentFilter: string = recipientsResentFilter,
  ) => {
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(RECIPIENTS_PAGE_SIZE) });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (deliveryStatusFilter) params.set('deliveryStatus', deliveryStatusFilter);
      if (postalDeliveryStatusFilter) params.set('postalDeliveryStatus', postalDeliveryStatusFilter);
      if (tagsFilter.length > 0) params.set('tags', tagsFilter.join(','));
      if (downloadFilter) params.set('hasDownload', downloadFilter);
      if (downloadChannelFilter) params.set('downloadChannels', downloadChannelFilter);
      if (resentFilter) params.set('resent', resentFilter);
      if (sortBy) params.set('sortBy', sortBy);
      if (sortDir) params.set('sortDir', sortDir);
      const res = await apiFetch(`/campaigns/${campaignId}/stats/recipients?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(campaignId)) return;
      setRecipientsPage(data);
    } catch {
      // Non bloccante: la tabella resta sullo stato precedente.
    }
  };

  const fetchRecipientsFilterOptions = async (campaignId: string) => {
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/stats/recipients/filter-options`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(campaignId)) return;
      setRecipientsFilterOptions(data);
    } catch {
      // Non bloccante: le select filtro restano vuote.
    }
  };

  const fetchDownloadCombinationStats = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/download-combination-stats`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setDownloadCombinations(data.combinations && data.combinations.length > 0 ? data.combinations : null);
      setPostalNoDigitalDownloaded(data.postalNoDigitalDownloaded ?? 0);
    } catch {
      // Non bloccante.
    }
  };

  const refreshCampaignAllDetails = async (id: string) => {
    await Promise.all([
      fetchCampaignDetail(id),
      fetchCampaigns(),
      fetchFailureGroups(id),
      fetchChannelBreakdown(id),
      fetchEffectiveChannelBreakdown(id),
      fetchCampaignSendStageCounts(id),
      fetchSendStatusBreakdown(id),
      fetchPostalStatusBreakdown(id),
      fetchPostalDeliveryStatusBreakdown(id),
      fetchMaggioliSummary(id),
      fetchCampaignCost(id),
      fetchCampaignCostSavings(id),
      fetchCampaignPaymentTotal(id),
      fetchDownloadCombinationStats(id),
      fetchRecipientsFilterOptions(id),
    ]);
  };

  // Tutti i dati del dettaglio campagna (chiamato da loadCampaignDetail).
  // Ogni fetch scrive solo se la campagna è ancora quella aperta
  // (isCurrentCampaign); il rinvio su 404 controlla anche l'epoca.
  const fetchCampaignData = async (id: string, epoch: number): Promise<void> => {
    void fetchResendLatestJob(id);
    fetchFailureGroups(id);
    fetchChannelBreakdown(id);
    fetchEffectiveChannelBreakdown(id);
    fetchCampaignSendStageCounts(id);
    fetchSendStatusBreakdown(id);
    fetchPostalStatusBreakdown(id);
    fetchPostalDeliveryStatusBreakdown(id);
    fetchMaggioliSummary(id);
    fetchCampaignCost(id);
    fetchCampaignCostSavings(id);
    fetchCampaignPaymentTotal(id);
    fetchDownloadCombinationStats(id);
    fetchRecipientsFilterOptions(id);
    await fetchCampaignDetail(id, epoch);
  };

  // Caricatore del dettaglio campagna, chiamato dall'effetto della vista
  // (route + token), mai dai clic. Stessa campagna già in memoria (es. ritorno
  // da /reinvio/:jobId o Indietro): solo aggiornamento dati, filtri e pagina
  // destinatari intatti. Campagna diversa: dati e filtri azzerati, anche con
  // Indietro/Avanti (i filtri, es. "Tipo invio", sono specifici della campagna).
  const loadCampaignDetail = async (id: string, epoch: number): Promise<void> => {
    if (selectedCampaignIdRef.current !== id) {
      selectedCampaignIdRef.current = id;
      setSelectedCampaignId(id);
      setCampaign(null);
      setResendLatestJob(null);
      setResendJobHistory([]);
      setFailureGroups([]);
      setRetryBulkJobId(null);
      setRetryBulkStatus(null);
      setRetryingGroup(null);
      setChannelBreakdown(null);
      setEffectiveChannelBreakdown(null);
      setCampaignSendStageCounts(null);
      setSendStatusBreakdown(null);
      setPostalStatusBreakdown(null);
      setPostalDeliveryStatusBreakdown(null);
      setMaggioliSummary(null);
      setCampaignCost(null);
      setCampaignCostSavings(null);
      setCampaignPaymentTotal(null);
      setDownloadCombinations(null);
      setPostalNoDigitalDownloaded(0);
      setRecipientsPage(null);
      setRecipientsFilterOptions(null);
      setRecipientsSearch('');
      setRecipientsPageNum(1);
      setRecipientsStatusFilter('');
      setRecipientsDeliveryStatusFilter('');
      setRecipientsPostalDeliveryStatusFilter('');
      // Bug reale segnalato dal vivo: questi due restavano impostati passando
      // da una campagna all'altra (es. "Tipo invio" con un tag specifico
      // della campagna precedente) — la nuova campagna mostrava "Nessun
      // destinatario associato" perché il filtro non trovava mai match,
      // scambiato per una perdita di dati reale.
      setRecipientsTagsFilter([]);
      setRecipientsDownloadFilter('');
      setRecipientsDownloadChannelFilter('');
      setRecipientsResentFilter('');
      setRecipientsSortBy('alphabetical');
      setRecipientsSortDir('ASC');
    }
    await fetchCampaignData(id, epoch);
  };

  // Verifica su Poste in corso (run in memoria lato backend): alla apertura
  // di una campagna si rilegge lo stato, così avanzamento e riepilogo finale
  // sopravvivono a reload/navigazione e un run di un'altra campagna non
  // resta mai attaccato al bottone di quella aperta.
  useEffect(() => {
    if (!selectedCampaignId || !token) return;
    let cancelled = false;
    apiFetch(`/campaigns/${selectedCampaignId}/postal/poste-check`)
      .then((r) => (r.ok ? r.json() : null))
      .then((state) => {
        if (cancelled) return;
        setPosteRun(state?.running ? { ...state, campaignId: selectedCampaignId } : null);
      })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCampaignId, token]);

  // Polling avanzamento solo per la campagna aperta: cleanup su cambio
  // campagna/fine run; qualunque errore (401, 4xx/5xx, rete) ferma il timer.
  useEffect(() => {
    // Da sloggati niente polling: un 401 tardivo chiuderebbe la sessione aperta subito dopo.
    if (!token || !posteRun?.running || posteRun.campaignId !== selectedCampaignId) return;
    const campaignId = posteRun.campaignId;
    let stopped = false;
    // Un tick alla volta: se una GET dura più dell'intervallo, due tick
    // vedevano entrambi il run finito → avviso di fine mostrato due volte.
    let inFlight = false;
    const timer = setInterval(async () => {
      if (inFlight || stopped) return;
      inFlight = true;
      try {
        const r = await apiFetch(`/campaigns/${campaignId}/postal/poste-check`);
        if (stopped) return;
        if (!r.ok) {
          clearInterval(timer);
          setPosteRun(null);
          return;
        }
        const state = await r.json();
        if (stopped) return;
        if (state.running) {
          setPosteRun({ ...state, campaignId });
          return;
        }
        stopped = true;
        clearInterval(timer);
        setPosteRun(null);
        const posteOutcome = `Verifica su Poste completata: ${state.delivered} consegnate secondo Poste, ${state.returned} restituite, ${state.errors} errori${state.skipped ? `, ${state.skipped} saltate (già controllate nelle ultime 23 ore)` : ''}.`;
        if (state.errors > 0) notify.error(posteOutcome);
        else notify.success(posteOutcome);
        fetchCampaignDetail(campaignId);
        fetchRecipientsPage(campaignId);
        fetchRecipientsFilterOptions(campaignId);
        fetchPostalDeliveryStatusBreakdown(campaignId);
      } catch {
        clearInterval(timer);
        if (!stopped) setPosteRun(null);
      } finally {
        inFlight = false;
      }
    }, 3000);
    return () => { stopped = true; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, posteRun?.running, posteRun?.campaignId, selectedCampaignId]);

  // Polling stato job async — si ferma da solo a DONE/FAILED, poi aggiorna
  // una volta i pannelli campagna (stesso pattern verifica bulk App IO/INAD).
  useEffect(() => {
    if (!token || !retryBulkJobId) return;
    if (retryBulkStatus?.status === 'done' || retryBulkStatus?.status === 'failed') return;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch(`/campaigns/${selectedCampaignId}/recipients/retry-bulk/${retryBulkJobId}`);
        const data = await res.json();
        setRetryBulkStatus(data);
        if (data.status === 'done' || data.status === 'failed') {
          setRetryingGroup(null);
          if (selectedCampaignId) await refreshCampaignAllDetails(selectedCampaignId);
        }
      } catch {
        // errore transitorio di polling: riprova al giro successivo
      }
    }, 2000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [token, retryBulkJobId, retryBulkStatus?.status, selectedCampaignId]);

  // Nome della campagna in memoria (breadcrumb e titolo della scheda).
  const campaignName = campaign ? campaign.name : null;

  return {
    selectedCampaignId, setSelectedCampaignId, selectedCampaignIdRef, campaign, setCampaign,
    loadingCampaignDetail, setLoadingCampaignDetail, detailError, setDetailError, failureGroups,
    setFailureGroups, retryingGroup, setRetryingGroup, retryBulkJobId, setRetryBulkJobId, retryBulkStatus,
    setRetryBulkStatus, pendingPecReview, setPendingPecReview, recipientsPage, setRecipientsPage,
    recipientsSearch, setRecipientsSearch, recipientsPageNum, setRecipientsPageNum, recipientsStatusFilter,
    setRecipientsStatusFilter, recipientsDeliveryStatusFilter, setRecipientsDeliveryStatusFilter,
    recipientsPostalDeliveryStatusFilter, setRecipientsPostalDeliveryStatusFilter, recipientsSortBy,
    setRecipientsSortBy, recipientsSortDir, setRecipientsSortDir, recipientsTagsFilter,
    setRecipientsTagsFilter, recipientsDownloadFilter, setRecipientsDownloadFilter,
    recipientsDownloadChannelFilter, setRecipientsDownloadChannelFilter, recipientsResentFilter,
    setRecipientsResentFilter, recipientsFiltersPanelOpen, setRecipientsFiltersPanelOpen,
    recipientsFilterOptions, setRecipientsFilterOptions, channelBreakdown, setChannelBreakdown,
    effectiveChannelBreakdown, setEffectiveChannelBreakdown, campaignSendStageCounts,
    setCampaignSendStageCounts, sendStatusBreakdown, setSendStatusBreakdown, postalStatusBreakdown,
    setPostalStatusBreakdown, maggioliSummary, setMaggioliSummary, postalDeliveryStatusBreakdown,
    setPostalDeliveryStatusBreakdown, campaignCost, setCampaignCost, campaignCostSavings,
    setCampaignCostSavings, campaignPaymentTotal, setCampaignPaymentTotal, downloadCombinations,
    setDownloadCombinations, postalNoDigitalDownloaded, setPostalNoDigitalDownloaded, resendLatestJob,
    setResendLatestJob, resendJobHistory, setResendJobHistory, isCurrentCampaign, loadCampaignDetail,
    campaignName, posteRun, setPosteRun, inadStatusInfo, loadingInadStatus, fetchResendLatestJob,
    fetchCampaignDetail, fetchPendingPecReview, fetchInadStatus, fetchFailureGroups,
    refreshCampaignAllDetails, fetchChannelBreakdown, fetchEffectiveChannelBreakdown,
    fetchCampaignSendStageCounts, fetchSendStatusBreakdown, fetchMaggioliSummary,
    fetchPostalStatusBreakdown, fetchPostalDeliveryStatusBreakdown, fetchCampaignCost,
    fetchCampaignCostSavings, fetchCampaignPaymentTotal, fetchRecipientsPage,
    fetchRecipientsFilterOptions, fetchDownloadCombinationStats, launching, setLaunching, cancelling,
    setCancelling, resendingOutcome, setResendingOutcome, resendStarting, setResendStarting, ocrImportOpen,
    setOcrImportOpen, ocrImportWritingRef,
  };
}

export type CampaignDetailStore = ReturnType<typeof useCampaignDetailStore>;
