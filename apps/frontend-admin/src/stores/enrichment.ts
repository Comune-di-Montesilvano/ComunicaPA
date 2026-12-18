// Arricchimento Tracciati: job, file scelti, log in diretta, correzioni e
// conversione in campagna vivono in App e sopravvivono all'uscita dalla
// vista, come prima dello split. Upload, stream SSE del log e conversione
// già avviati proseguono anche a vista smontata; il polling dei job gira
// solo a vista aperta (lo avvia ArricchimentoView).

import { useEffect, useRef, useState } from 'react';
import type { ApiFetch } from '../api';

export interface EnrichmentJobItem {
  id: string;
  status: 'queued' | 'processing' | 'done' | 'failed';
  traceFormat: string;
  searchPayments?: boolean;
  sourceFilename: string;
  totalRecords: number;
  processedRecords: number;
  checkpointRow: number;
  warningCount: number;
  warnings: Array<{ row: number; pdf: string; message: string }>;
  errorMessage: string | null;
  campaignId: string | null;
  // Seconda bozza campagna creata quando "Crea bozza campagna" separa i
  // destinatari senza dati PagoPa (splitMissingPayment).
  secondaryCampaignId: string | null;
  // Righe con numero_avviso/importo/scadenza tutte vuote — usato per
  // proporre lo split in "Crea bozza campagna".
  missingPaymentCount: number;
  // Conversione in campagna asincrona (coda BullMQ, mai dentro la richiesta
  // HTTP: unzip + scrittura di migliaia di PDF bloccherebbe l'event loop
  // Node abbastanza a lungo da far scattare il timeout del proxy esterno).
  campaignConversionStatus: 'pending' | 'processing' | 'done' | 'failed' | null;
  campaignConversionError: string | null;
  createdAt: string;
}

export interface EnrichLogEntry {
  type?: 'log';
  row: number;
  pdf: string;
  detail: 'full' | 'summary';
  payload: Record<string, unknown>;
}
export interface EnrichStageEntry {
  type: 'stage';
  message: string;
}
export type EnrichLiveEntry = EnrichLogEntry | EnrichStageEntry;

export function useEnrichmentStore(apiFetch: ApiFetch, token: string | null) {
  const [enrichJobs, setEnrichJobs] = useState<EnrichmentJobItem[]>([]);
  const [enrichFiles, setEnrichFiles] = useState<File[]>([]);
  const [enrichDragOver, setEnrichDragOver] = useState(false);
  const [enrichSearchPayments, setEnrichSearchPayments] = useState(true);
  const [enrichUploading, setEnrichUploading] = useState(false);
  const [enrichUploadProgress, setEnrichUploadProgress] = useState(0);
  const [enrichError, setEnrichError] = useState<string | null>(null);
  const [enrichDetailJobId, setEnrichDetailJobId] = useState<string | null>(null);
  const [enrichCreateCampaignJobId, setEnrichCreateCampaignJobId] = useState<string | null>(null);
  const [enrichCampaignName, setEnrichCampaignName] = useState('');
  const [enrichCampaignChannel, setEnrichCampaignChannel] = useState<'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL'>('PEC');
  const [enrichSplitMissingPayment, setEnrichSplitMissingPayment] = useState(true);
  const [enrichCampaignSubmitting, setEnrichCampaignSubmitting] = useState(false);
  const [enrichCampaignError, setEnrichCampaignError] = useState<string | null>(null);
  // Job la cui conversione in campagna è stata accodata: la UI aspetta che
  // campaignConversionStatus diventi 'done'/'failed' via polling, poi apre
  // il wizard o mostra l'errore (vedi useEffect più sotto).
  const [enrichAwaitingConversionJobId, setEnrichAwaitingConversionJobId] = useState<string | null>(null);
  const [enrichLiveLogs, setEnrichLiveLogs] = useState<Record<string, EnrichLiveEntry[]>>({});
  const [enrichStreamingJobId, setEnrichStreamingJobId] = useState<string | null>(null);

  const [enrichAddressEditJobId, setEnrichAddressEditJobId] = useState<string | null>(null);
  const [enrichAddressEditPdf, setEnrichAddressEditPdf] = useState<string | null>(null);
  const [enrichAddressEditCf, setEnrichAddressEditCf] = useState('');
  // Form dinamico: campi = tutte le colonne del CSV del job (incl. rataN_* variabili),
  // non una lista fissa — caso PDF illeggibile (es. "ADM-ZIP: Unknown descriptor
  // format"), nessun dato estratto, l'operatore deve poter compilare tutto a mano.
  const [enrichAddressEditHeaders, setEnrichAddressEditHeaders] = useState<string[]>([]);
  const [enrichAddressEditFields, setEnrichAddressEditFields] = useState<Record<string, string>>({});
  const [enrichAddressEditLoading, setEnrichAddressEditLoading] = useState(false);
  const [enrichAddressEditAnprLoading, setEnrichAddressEditAnprLoading] = useState(false);
  const [enrichAddressEditSaving, setEnrichAddressEditSaving] = useState(false);
  const [enrichAddressEditError, setEnrichAddressEditError] = useState<string | null>(null);
  // Stato di risoluzione per pdf (per job) — riconciliato dal server via
  // GET overrides, mai solo ottimistico: 'corrected' (dati modificati) vs
  // 'dismissed' (avviso ignorato senza toccare i dati) sono due concetti
  // distinti sulla stessa riga (jobId+pdfFilename).
  const [enrichWarningResolution, setEnrichWarningResolution] = useState<Record<string, Record<string, 'corrected' | 'dismissed'>>>({});
  const [enrichResolvedSectionOpen, setEnrichResolvedSectionOpen] = useState<Record<string, boolean>>({});
  // Toggle per sezione categoria avvisi, chiave `${jobId}__${unresolved|resolved}__${categoryKey}` — default aperto.
  const [enrichWarningCategoryOpen, setEnrichWarningCategoryOpen] = useState<Record<string, boolean>>({});
  // Richiesta di conversione Arricchimento → bozza: `captureEpoch()` preso
  // all'invio; a conversione finita si apre la bozza solo se non è scaduto
  // (l'operatore non è andato altrove). Lo legge l'effetto in App.
  const enrichConversionStaleRef = useRef<(() => boolean) | null>(null);
  // Specchio sincrono di enrichStreamingJobId: l'ingresso nella vista apre
  // lo stream del job in corso solo se non ce n'è già uno (anche col doppio
  // montaggio di StrictMode in dev).
  const enrichStreamingJobIdRef = useRef<string | null>(null);
  const setStreamingJobId = (jobId: string | null) => {
    enrichStreamingJobIdRef.current = jobId;
    setEnrichStreamingJobId(jobId);
  };

  const fetchEnrichJobs = async (): Promise<EnrichmentJobItem[]> => {
    if (!token) return [];
    try {
      const res = await apiFetch('/enrichment/jobs');
      if (res.ok) {
        const body = await res.json();
        const jobs: EnrichmentJobItem[] = body.jobs || [];
        setEnrichJobs(jobs);
        return jobs;
      }
    } catch {
      // errore transitorio di polling: riprova al giro successivo
    }
    return [];
  };

  const streamEnrichJobLog = async (jobId: string) => {
    setStreamingJobId(jobId);
    setEnrichLiveLogs((prev) => ({ ...prev, [jobId]: [] }));
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/stream`);
      if (!res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith('data:')) continue;
          let json: unknown;
          try {
            json = JSON.parse(line.slice('data:'.length).trim());
          } catch {
            // Riga malformata/troncata: la si scarta, il log continua a
            // ricevere gli eventi successivi invece di terminare l'intero
            // stream su un singolo evento non parsabile.
            continue;
          }
          const eventType = (json as { type?: string } | null)?.type;
          if (eventType === 'done' || eventType === 'error') {
            setStreamingJobId(null);
            await fetchEnrichJobs();
            return;
          }
          // Evento di log/fase dello stream SSE dell'arricchimento (JSON del backend).
          const entry = json as EnrichLiveEntry;
          setEnrichLiveLogs((prev) => ({
            ...prev,
            [jobId]: [...(prev[jobId] || []), entry],
          }));
        }
      }
    } catch {
      setStreamingJobId(null);
    }
  };

  // `enrichWarningResolution` va sempre riconciliato dal server (mai solo
  // ottimistico): un remount/refresh lo azzera anche se correzione/dismiss
  // restano salvati in DB (override table).
  const fetchEnrichOverrides = async (jobId: string) => {
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/overrides`);
      const body = await res.json();
      if (res.ok && Array.isArray(body.pdfs)) {
        const map: Record<string, 'corrected' | 'dismissed'> = {};
        for (const p of body.pdfs as Array<{ pdfFilename: string; dismissed: boolean }>) {
          map[p.pdfFilename] = p.dismissed ? 'dismissed' : 'corrected';
        }
        setEnrichWarningResolution((prev) => ({ ...prev, [jobId]: map }));
      }
    } catch {
      // best-effort — il badge resta quello già in stato locale (vuoto al primo giro)
    }
  };

  // Badge "Avvisi (N)" deve contare solo le righe NON risolte fin da subito
  // (senza aspettare che l'operatore apra il pannello) — fetch eager degli
  // override per ogni job con warningCount>0 non ancora riconciliato.
  useEffect(() => {
    for (const job of enrichJobs) {
      if (job.warningCount > 0 && !(job.id in enrichWarningResolution)) {
        fetchEnrichOverrides(job.id);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrichJobs]);

  return {
    enrichJobs, setEnrichJobs, enrichFiles, setEnrichFiles, enrichDragOver, setEnrichDragOver,
    enrichSearchPayments, setEnrichSearchPayments, enrichUploading, setEnrichUploading,
    enrichUploadProgress, setEnrichUploadProgress, enrichError, setEnrichError, enrichDetailJobId,
    setEnrichDetailJobId, enrichCreateCampaignJobId, setEnrichCreateCampaignJobId,
    enrichCampaignName, setEnrichCampaignName, enrichCampaignChannel, setEnrichCampaignChannel,
    enrichSplitMissingPayment, setEnrichSplitMissingPayment, enrichCampaignSubmitting,
    setEnrichCampaignSubmitting, enrichCampaignError, setEnrichCampaignError,
    enrichAwaitingConversionJobId, setEnrichAwaitingConversionJobId, enrichLiveLogs,
    setEnrichLiveLogs, enrichStreamingJobId, enrichAddressEditJobId, setEnrichAddressEditJobId,
    enrichAddressEditPdf, setEnrichAddressEditPdf, enrichAddressEditCf, setEnrichAddressEditCf,
    enrichAddressEditHeaders, setEnrichAddressEditHeaders, enrichAddressEditFields,
    setEnrichAddressEditFields, enrichAddressEditLoading, setEnrichAddressEditLoading,
    enrichAddressEditAnprLoading, setEnrichAddressEditAnprLoading, enrichAddressEditSaving,
    setEnrichAddressEditSaving, enrichAddressEditError, setEnrichAddressEditError,
    enrichWarningResolution, setEnrichWarningResolution, enrichResolvedSectionOpen,
    setEnrichResolvedSectionOpen, enrichWarningCategoryOpen, setEnrichWarningCategoryOpen,
    enrichConversionStaleRef, enrichStreamingJobIdRef, fetchEnrichJobs, streamEnrichJobLog,
    fetchEnrichOverrides,
  };
}

export type EnrichmentStore = ReturnType<typeof useEnrichmentStore>;
