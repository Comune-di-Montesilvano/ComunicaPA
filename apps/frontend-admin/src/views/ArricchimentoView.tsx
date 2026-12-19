import { useEffect, type ChangeEvent, type ComponentType } from 'react';
import {
  AlertCircle, AlertTriangle, CheckCircle2, ChevronRight, Contact, CreditCard, EyeOff, FileArchive,
  FileSpreadsheet, FileText, History, Info, Loader2, MapPin, Megaphone, Pencil, Play, Plus, RotateCcw,
  RotateCw, Sparkles, Trash2, XCircle,
} from 'lucide-react';
import { ADMIN_API_BASE } from '../api';
import { ActionButton } from '../components/ui/ActionButton';
import { ConfirmButton } from '../components/ui/ConfirmButton';
import { ActionError, rethrowAction } from '../action-error';
import { notify } from '../notify';
import { useApp } from '../app-context';
import { uploadFileInChunks } from '../chunked-upload';
import { getChannelMeta } from '../data/channels';
import { errorMessage } from '../error-message';
import { formatExternalErrorMessage, isValidCfOrPiva } from '../format';
import type { Campaign } from '../stores/campaigns';
import type { EnrichmentJobItem } from '../stores/enrichment';

// Più warning di arricchimento sulla stessa riga/PDF (es. "Indirizzo non
// estratto" + "Città mancante" + "Provincia mancante") vanno mostrati come
// un solo blocco con un solo form "Correggi indirizzo" — raggruppa per
// `pdf` preservando l'ordine di prima apparizione (openEnrichAddressEdit
// identifica la riga editabile solo per `pdf`, quindi il raggruppamento
// usa la stessa chiave, nessuna assunzione nuova).
function groupWarningsByPdf(
  warnings: Array<{ row: number; pdf: string; message: string }>,
): Array<{ row: number; pdf: string; messages: string[] }> {
  const groups: Array<{ row: number; pdf: string; messages: string[] }> = [];
  const indexByPdf = new Map<string, number>();
  for (const w of warnings) {
    const idx = indexByPdf.get(w.pdf);
    if (idx !== undefined) {
      groups[idx].messages.push(w.message);
    } else {
      indexByPdf.set(w.pdf, groups.length);
      groups.push({ row: w.row, pdf: w.pdf, messages: [w.message] });
    }
  }
  return groups;
}

// Divide le righe raggruppate in "da sistemare" e "risolte" (corrette o
// ignorate) in base allo stato di risoluzione per pdf — usato sia per il
// conteggio del badge "Avvisi (N)" sia per le due sezioni del pannello.
function splitWarningGroupsByResolution(
  warnings: Array<{ row: number; pdf: string; message: string }>,
  resolutionByPdf: Record<string, 'corrected' | 'dismissed'>,
): {
  unresolved: Array<{ row: number; pdf: string; messages: string[] }>;
  resolved: Array<{ row: number; pdf: string; messages: string[] }>;
} {
  const groups = groupWarningsByPdf(warnings);
  return {
    unresolved: groups.filter((g) => !resolutionByPdf[g.pdf]),
    resolved: groups.filter((g) => resolutionByPdf[g.pdf]),
  };
}

// Classificazione per TIPO di avviso — il backend restituisce solo un
// `message` in prosa libera (nessun campo type), qui si riconosce il tipo
// per pattern sul prefisso testuale. Ordine = priorità di visualizzazione
// (PagoPa/PDF prima, sono i più spesso "da decidere"; CF è quasi sempre già
// auto-corretto dal PDF, informativo).
const ENRICH_WARNING_CATEGORIES: Array<{
  key: string;
  label: string;
  icon: ComponentType<{ size?: number; className?: string }>;
  badgeClass: string;
  match: (message: string) => boolean;
}> = [
  { key: 'pdf', label: 'PDF/Estrazione', icon: AlertCircle, badgeClass: 'bg-danger-subtle text-danger-emphasis border', match: (m) => /pdf non trovato|estrazione fallita|pdf non elaborabile/i.test(m) },
  { key: 'pagopa', label: 'PagoPa', icon: CreditCard, badgeClass: 'bg-warning-subtle text-warning-emphasis border', match: (m) => /pagopa|cbill|qr /i.test(m) },
  { key: 'indirizzo', label: 'Indirizzo', icon: MapPin, badgeClass: 'bg-secondary-subtle text-secondary-emphasis border', match: (m) => /indirizzo|città|provincia|\bcap\b|paese/i.test(m) },
  { key: 'cf', label: 'Codice Fiscale/Partita IVA', icon: Contact, badgeClass: 'bg-secondary-subtle text-secondary-emphasis border', match: (m) => /codice fiscale|partita iva/i.test(m) },
];
const ENRICH_WARNING_CATEGORY_OTHER = {
  key: 'altro',
  label: 'Altro',
  icon: Info,
  badgeClass: 'bg-secondary-subtle text-secondary-emphasis border',
};

// Un gruppo (riga/pdf) può avere più messaggi di categorie diverse (es.
// "Provincia mancante" + "Codice Fiscale non valido" sulla stessa riga) —
// compare in OGNI sezione pertinente, non solo nella prima che matcha:
// l'operatore che apre "Indirizzo" deve vederlo anche se il problema
// principale della riga è altrove.
function groupEnrichWarningsByCategory(
  groups: Array<{ row: number; pdf: string; messages: string[] }>,
): Array<{ category: typeof ENRICH_WARNING_CATEGORIES[number] | typeof ENRICH_WARNING_CATEGORY_OTHER; groups: typeof groups }> {
  const byKey = new Map<string, typeof groups>();
  for (const g of groups) {
    const matched = ENRICH_WARNING_CATEGORIES.filter((c) => g.messages.some((m) => c.match(m)));
    const cats = matched.length > 0 ? matched : [ENRICH_WARNING_CATEGORY_OTHER];
    for (const c of cats) {
      const bucket = byKey.get(c.key) ?? [];
      bucket.push(g);
      byKey.set(c.key, bucket);
    }
  }
  const ordered = [...ENRICH_WARNING_CATEGORIES, ENRICH_WARNING_CATEGORY_OTHER];
  return ordered
    .filter((c) => (byKey.get(c.key)?.length ?? 0) > 0)
    .map((c) => ({ category: c, groups: byKey.get(c.key)! }));
}

/**
 * Arricchimento Tracciati. Stato in `enrichment` (store in App: upload, log
 * in diretta e conversione proseguono anche fuori vista). All'ingresso
 * ricarica i job, riaggancia il log del job in corso e, finché la vista è
 * aperta, rilegge i job ogni 3 s se uno è in lavorazione o in conversione.
 */
export function ArricchimentoView() {
  const { token, role, apiFetch, navigate, canSelectPostal, captureEpoch, enrichment } = useApp();
  const {
    enrichJobs, setEnrichJobs, enrichFiles, setEnrichFiles, enrichDragOver, setEnrichDragOver,
    enrichSearchPayments, setEnrichSearchPayments, enrichUploading, setEnrichUploading,
    enrichUploadProgress, setEnrichUploadProgress, enrichError, setEnrichError, enrichDetailJobId,
    setEnrichDetailJobId, enrichCreateCampaignJobId, setEnrichCreateCampaignJobId,
    enrichCampaignName, setEnrichCampaignName, enrichCampaignChannel, setEnrichCampaignChannel,
    enrichSplitMissingPayment, setEnrichSplitMissingPayment, enrichCampaignSubmitting,
    setEnrichCampaignSubmitting, enrichCampaignError, setEnrichCampaignError,
    setEnrichAwaitingConversionJobId, enrichLiveLogs,
    enrichStreamingJobId, enrichAddressEditJobId, setEnrichAddressEditJobId, enrichAddressEditPdf,
    setEnrichAddressEditPdf, enrichAddressEditCf, setEnrichAddressEditCf, enrichAddressEditHeaders,
    setEnrichAddressEditHeaders, enrichAddressEditFields, setEnrichAddressEditFields,
    enrichAddressEditLoading, setEnrichAddressEditLoading,
    setEnrichAddressEditAnprLoading, enrichAddressEditSaving, setEnrichAddressEditSaving,
    enrichAddressEditError, setEnrichAddressEditError, enrichWarningResolution,
    setEnrichWarningResolution, enrichResolvedSectionOpen, setEnrichResolvedSectionOpen,
    enrichWarningCategoryOpen, setEnrichWarningCategoryOpen, enrichConversionStaleRef,
    enrichStreamingJobIdRef, fetchEnrichJobs, streamEnrichJobLog, fetchEnrichOverrides,
  } = enrichment;

  useEffect(() => {
    if (!token) return;
    fetchEnrichJobs().then((jobs) => {
      // Lettura diretta del valore risolto, mai un side-effect dentro
      // l'updater di setEnrichJobs: un updater impuro viene invocato due
      // volte in dev (React 19 StrictMode), avviando due connessioni SSE
      // concorrenti per lo stesso job.
      const inProgress = jobs.find((j) => j.status === 'queued' || j.status === 'processing');
      if (inProgress && !enrichStreamingJobIdRef.current) streamEnrichJobLog(inProgress.id);
    });
    const interval = setInterval(() => {
      // Poll se c'è un job non terminale O una conversione in campagna in corso
      setEnrichJobs((prev) => {
        if (prev.some((j) => j.status === 'queued' || j.status === 'processing' || j.campaignConversionStatus === 'pending' || j.campaignConversionStatus === 'processing')) {
          fetchEnrichJobs();
        }
        return prev;
      });
    }, 3000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch* dello store ricreate a ogni render di App; il trigger è la sessione
  }, [token]);

  const handleEnrichUpload = async () => {
    if (enrichFiles.length === 0 || !token) return;
    setEnrichUploading(true);
    setEnrichError(null);
    setEnrichUploadProgress(0);
    try {
      const batchInitRes = await apiFetch('/enrichment/upload/batch/init', { method: 'POST' });
      if (!batchInitRes.ok) throw new Error('Errore inizializzazione upload');
      const { batchId } = await batchInitRes.json() as { batchId: string };

      const totalSize = enrichFiles.reduce((sum, f) => sum + f.size, 0);
      let loadedBefore = 0;
      for (const file of enrichFiles) {
        const baseLoaded = loadedBefore;
        const result = await uploadFileInChunks(
          `${ADMIN_API_BASE}/enrichment/upload`,
          token,
          file,
          file.name,
          (loaded) => setEnrichUploadProgress(Math.round(((baseLoaded + loaded) / totalSize) * 100)),
          undefined,
          { batchId },
        );
        if (result.blocked) {
          throw new Error(result.message || `Errore caricamento "${file.name}"`);
        }
        loadedBefore += file.size;
      }

      const completeRes = await apiFetch(`/enrichment/upload/batch/${batchId}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ traceFormat: 'MAGGIOLI', searchPayments: enrichSearchPayments }),
      });
      if (!completeRes.ok) throw new Error('Errore completamento upload');
      const result = await completeRes.json();
      if (result.blocked) {
        setEnrichError(result.message || 'Tracciato non valido');
      } else {
        setEnrichFiles([]);
        await fetchEnrichJobs();
        if (result.jobId) streamEnrichJobLog(result.jobId);
      }
    } catch (err) {
      setEnrichError(errorMessage(err, 'Errore durante il caricamento'));
    } finally {
      setEnrichUploading(false);
    }
  };

  const downloadEnrichResult = async (jobId: string, kind: 'csv' | 'zip') => {
    if (!token) return;
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/result.${kind}`);
      if (!res.ok) {
        // 403 = ZIP riservato a chi ha caricato l'Arricchimento e agli admin.
        const body = res.status === 403 ? await res.json().catch(() => null) : null;
        throw new ActionError(body?.message || 'Download non disponibile');
      }
      // Il backend risponde 200 + {blocked:true} (mai un errore HTTP) se il
      // risultato non è (più) disponibile: senza questo controllo il JSON
      // verrebbe salvato come se fosse il file richiesto.
      if ((res.headers.get('Content-Type') || '').includes('application/json')) {
        const body = await res.json().catch(() => ({}));
        throw new ActionError(body.message || 'Download non disponibile');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `arricchito_${jobId.slice(0, 8)}.${kind}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      rethrowAction(err, 'Errore durante il download');
    }
  };

  const handleEnrichDelete = async (jobId: string) => {
    if (!token) return;
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (body.blocked) throw new ActionError(body.message);
      if (!res.ok) throw new ActionError(body.message || 'Errore durante l\'eliminazione');
      fetchEnrichJobs();
    } catch (err) {
      rethrowAction(err, 'Errore durante l\'eliminazione');
    }
  };

  const openEnrichWarnings = async (jobId: string) => {
    if (enrichDetailJobId === jobId) {
      setEnrichDetailJobId(null);
      return;
    }
    setEnrichDetailJobId(jobId);
    await fetchEnrichOverrides(jobId);
  };

  const handleEnrichDismissWarning = async (jobId: string, pdfFilename: string) => {
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/rows/${encodeURIComponent(pdfFilename)}/dismiss`, { method: 'POST' });
      if (!res.ok) throw new Error();
      setEnrichWarningResolution((prev) => ({
        ...prev,
        [jobId]: { ...(prev[jobId] || {}), [pdfFilename]: 'dismissed' },
      }));
    } catch (err) {
      rethrowAction(err, 'Errore durante l\'operazione. Riprova.');
    }
  };

  const openEnrichAddressEdit = async (jobId: string, pdfFilename: string) => {
    setEnrichAddressEditJobId(jobId);
    setEnrichAddressEditPdf(pdfFilename);
    setEnrichAddressEditError(null);
    setEnrichAddressEditLoading(true);
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/rows/${encodeURIComponent(pdfFilename)}`);
      const row = await res.json();
      if (!res.ok) {
        setEnrichAddressEditError(row.message || 'Riga non trovata');
        return;
      }
      const headers: string[] = row.headers || [];
      const currentRow: Record<string, string> = row.row || {};
      const override = row.override;
      const fields: Record<string, string> = {};
      for (const h of headers) {
        if (override) {
          // "stato_estero" (colonna CSV) è l'unico header mappato a un nome
          // diverso lato override tipizzato (camelCase "statoEstero") — tutti
          // gli altri campi tipizzati e ogni extraField usano lo stesso nome
          // colonna, nessuna traduzione.
          if (h === 'stato_estero' && override.statoEstero != null) { fields[h] = override.statoEstero; continue; }
          if ((h === 'indirizzo' || h === 'cap' || h === 'comune' || h === 'provincia') && override[h] != null) { fields[h] = override[h]; continue; }
          if (override.extraFields && override.extraFields[h] != null) { fields[h] = override.extraFields[h]; continue; }
        }
        fields[h] = currentRow[h] ?? '';
      }
      setEnrichAddressEditHeaders(headers);
      setEnrichAddressEditFields(fields);
      // Valore riconciliato (override se presente), non il CSV grezzo —
      // altrimenti riaprire una riga già corretta mostra il vecchio CF nel
      // testo di stato pur avendo il campo form già aggiornato.
      setEnrichAddressEditCf(fields['codice_fiscale'] || row.codiceFiscale || '');
    } catch {
      setEnrichAddressEditError('Errore durante il caricamento della riga');
    } finally {
      setEnrichAddressEditLoading(false);
    }
  };

  const enrichHeaderLabel = (h: string): string => {
    const m = h.match(/^rata(\d+)_(numero_avviso|importo|scadenza)$/);
    if (m) {
      const sub = { numero_avviso: 'N. avviso', importo: 'Importo', scadenza: 'Scadenza' }[m[2]];
      return `Rata ${m[1]} — ${sub}`;
    }
    return h.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  };

  const closeEnrichAddressEdit = () => {
    setEnrichAddressEditJobId(null);
    setEnrichAddressEditPdf(null);
    setEnrichAddressEditError(null);
    setEnrichAddressEditHeaders([]);
    setEnrichAddressEditFields({});
  };

  // Stessa mappatura toponimo+numeroCivico → indirizzo già usata in
  // runAddressEditAnprCheck (correzione indirizzo POSTAL) — qui adattata ai
  // nomi colonna del CSV arricchito (indirizzo/cap/comune/provincia/statoEstero).
  const runEnrichAddressAnprCheck = async () => {
    const cf = (enrichAddressEditFields['codice_fiscale'] || '').trim();
    if (!cf || !isValidCfOrPiva(cf)) return;
    setEnrichAddressEditAnprLoading(true);
    try {
      const res = await apiFetch('/domicilio/cerca', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codiceFiscale: cf }),
      });
      const data = await res.json();
      // Persona giuridica (PIVA/CF 11 cifre) — backend instrada su Registro
      // Imprese, mai su ANPR: leggere data.registroImprese, non data.anpr.
      if (/^\d{11}$/.test(cf)) {
        const ri = data?.registroImprese;
        const ind = ri?.data?.sede?.indirizzo;
        if (ri?.success && ri?.found && ind) {
          const via = [ind.toponimo, ind.via].filter(Boolean).join(' ');
          setEnrichAddressEditFields((f) => ({
            ...f,
            indirizzo: [via, ind.nCivico].filter(Boolean).join(', '),
            cap: ind.cap || '',
            comune: ind.comune || '',
            provincia: ind.provincia || '',
            stato_estero: '',
            ...(f.pec !== undefined ? { pec: ri.pec || '' } : {}),
          }));
        } else if (ri?.success && !ri?.found) {
          throw new ActionError('Registro Imprese: nessuna impresa trovata per questo Codice Fiscale/Partita IVA.');
        } else {
          throw new ActionError(formatExternalErrorMessage(ri?.message));
        }
        return;
      }
      const residenza = data?.anpr?.residenza?.[0];
      if (data?.anpr?.success && data?.anpr?.found && residenza?.indirizzo) {
        const ind = residenza.indirizzo;
        const via = [ind.toponimo?.specie, ind.toponimo?.denominazioneToponimo].filter(Boolean).join(' ');
        const civico = [ind.numeroCivico?.numero, ind.numeroCivico?.lettera].filter(Boolean).join('');
        setEnrichAddressEditFields((f) => ({
          ...f,
          indirizzo: [via, civico].filter(Boolean).join(', '),
          cap: ind.cap || '',
          comune: ind.comune?.nomeComune || '',
          provincia: ind.comune?.siglaProvinciaIstat || '',
          stato_estero: '',
        }));
      } else if (data?.anpr?.success && data?.anpr?.found && residenza?.localitaEstera?.indirizzoEstero) {
        const ind = residenza.localitaEstera.indirizzoEstero;
        const via = [ind.toponimo?.denominazione, ind.toponimo?.numeroCivico].filter(Boolean).join(' ');
        setEnrichAddressEditFields((f) => ({
          ...f,
          indirizzo: via,
          cap: ind.cap || '',
          comune: ind.localita?.descrizioneLocalita || '',
          provincia: '',
          stato_estero: ind.localita?.descrizioneStato || '',
        }));
      } else {
        // Esito negativo: niente spunta, il bottone trema col motivo
        throw new ActionError('ANPR: nessun indirizzo di residenza trovato per questo CF.');
      }
    } catch (err) {
      rethrowAction(err, 'Errore di connessione durante la verifica ANPR.');
    } finally {
      setEnrichAddressEditAnprLoading(false);
    }
  };

  const handleSaveEnrichAddress = async () => {
    if (!enrichAddressEditJobId || !enrichAddressEditPdf) return;
    if (!(enrichAddressEditFields.indirizzo ?? '').trim() || !(enrichAddressEditFields.comune ?? '').trim()) {
      setEnrichAddressEditError('Indirizzo e Comune sono obbligatori.');
      return;
    }
    setEnrichAddressEditSaving(true);
    setEnrichAddressEditError(null);
    try {
      const res = await apiFetch(
        `/enrichment/jobs/${enrichAddressEditJobId}/rows/${encodeURIComponent(enrichAddressEditPdf)}`,
        { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(enrichAddressEditFields) },
      );
      const body = await res.json();
      if (body.blocked) {
        setEnrichAddressEditError(body.message || 'Errore durante il salvataggio');
        return;
      }
      // Un job già DONE non rilegge più le correzioni da solo (il CSV finale
      // è già scritto) — senza questo, "Scarica CSV"/"Scarica ZIP"/"Crea
      // bozza campagna" restano sull'indirizzo vecchio finché l'operatore
      // non clicca "Rigenera CSV" a mano, e "Crea bozza campagna" in
      // particolare elimina la cartella del job subito dopo: la correzione
      // andrebbe persa in modo irrecuperabile se dimenticata. Silenzioso e
      // best-effort: per un job ancora in PROCESSING l'endpoint risponde
      // blocked (nessun CSV finale da rigenerare ancora), normale qui, non
      // un errore da segnalare.
      try {
        const regenRes = await apiFetch(`/enrichment/jobs/${enrichAddressEditJobId}/regenerate-csv`, { method: 'POST' });
        await regenRes.json();
      } catch {
        // best-effort — un fallimento qui non deve bloccare la chiusura del
        // form, la correzione è comunque salvata in DB e riapplicabile con
        // "Rigenera CSV" manualmente.
      }
      setEnrichWarningResolution((prev) => ({
        ...prev,
        [enrichAddressEditJobId]: { ...(prev[enrichAddressEditJobId] || {}), [enrichAddressEditPdf]: 'corrected' },
      }));
      closeEnrichAddressEdit();
    } catch {
      setEnrichAddressEditError('Errore durante il salvataggio dell\'indirizzo');
    } finally {
      setEnrichAddressEditSaving(false);
    }
  };

  const handleEnrichRegenerateCsv = async (jobId: string) => {
    if (!token) return;
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/regenerate-csv`, { method: 'POST' });
      const body = await res.json();
      if (body.blocked) throw new ActionError(body.message);
      if (!res.ok) throw new ActionError(body.message || 'Errore durante la rigenerazione del CSV');
      // missingPaymentCount/warningCount vengono ricalcolati lato server dal
      // CSV appena rigenerato — senza un refetch qui restano quelli vecchi
      // nello stato React (bug reale: checkbox split PagoPa mai comparsa
      // dopo "Rigenera CSV", anche a fix backend deployato).
      await fetchEnrichJobs();
      // Esito positivo: spunta sul bottone "Rigenera CSV"
    } catch (err) {
      rethrowAction(err, 'Errore durante la rigenerazione del CSV');
    }
  };

  const handleEnrichRetryFailedPdfs = async (jobId: string) => {
    if (!token) return;
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/retry-failed-pdfs`, { method: 'POST' });
      const body = await res.json();
      if (body.blocked) throw new ActionError(body.message);
      if (!res.ok) throw new ActionError(body.message || 'Errore durante il retry delle righe fallite');
      await fetchEnrichJobs();
      // Conteggio per l'operatore: avviso oltre alla spunta
      notify.info(
        body.queuedRows === 0
          ? 'Nessuna riga con "Estrazione fallita" da riprovare.'
          : `${body.queuedRows} righe accodate per il retry: verranno rielaborate dal job dopo aver finito il passaggio principale.`,
      );
    } catch (err) {
      rethrowAction(err, 'Errore durante il retry delle righe fallite');
    }
  };

  const handleEnrichCreateCampaignOpen = (job: EnrichmentJobItem) => {
    setEnrichCreateCampaignJobId(job.id);
    setEnrichCampaignName(job.sourceFilename.replace(/\.zip$/i, ''));
    setEnrichCampaignChannel('PEC');
    setEnrichSplitMissingPayment(true);
    setEnrichCampaignError(null);
  };

  const handleEnrichCreateCampaignCancel = () => {
    setEnrichCreateCampaignJobId(null);
    setEnrichCampaignError(null);
  };

  const handleEnrichCreateCampaignConfirm = async () => {
    if (!token || !enrichCreateCampaignJobId || !enrichCampaignName.trim()) return;
    const stale = captureEpoch();
    setEnrichCampaignSubmitting(true);
    setEnrichCampaignError(null);
    try {
      const res = await apiFetch(`/enrichment/jobs/${enrichCreateCampaignJobId}/create-campaign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: enrichCampaignName.trim(),
          channelType: enrichCampaignChannel,
          splitMissingPayment: enrichSplitMissingPayment,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        // 403 = conversione riservata a chi ha caricato l'Arricchimento e agli admin.
        const msg = Array.isArray(body?.message) ? body.message.join(', ') : body?.message;
        setEnrichCampaignError(msg || 'Errore durante la creazione della campagna');
        return;
      }
      if (body.blocked) {
        setEnrichCampaignError(body.message || 'Richiesta bloccata');
        return;
      }
      // Risposta immediata (accepted:true): il lavoro pesante (unzip +
      // scrittura PDF) gira in background su coda, mai dentro questa
      // richiesta HTTP. La UI aspetta campaignConversionStatus via polling
      // (vedi l'effetto su enrichAwaitingConversionJobId in App).
      enrichConversionStaleRef.current = stale;
      setEnrichAwaitingConversionJobId(enrichCreateCampaignJobId);
      setEnrichCreateCampaignJobId(null);
      await fetchEnrichJobs();
    } catch (err) {
      setEnrichCampaignError(errorMessage(err, 'Errore durante la creazione della campagna'));
    } finally {
      setEnrichCampaignSubmitting(false);
    }
  };

  return (
    <div className="stx" style={{ maxWidth: '1100px', margin: '0 auto' }}>
      <div className="stx-card">
        <div className="stx-card-head">
          <h3 className="stx-card-title"><Sparkles size={16} />Nuovo arricchimento</h3>
          <span className="stx-card-hint">Tracciato Maggioli · rubrica.csv o pag_indice.csv + cartella allegati/</span>
        </div>
        <div className="stx-card-body">
          <p className="stx-note" style={{ marginTop: 0, marginBottom: '0.75rem', alignItems: 'flex-start' }}>
            <Info size={13} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              I PDF vengono analizzati per estrarre indirizzi e dati PagoPA; al termine scarichi il CSV arricchito o
              crei direttamente una bozza di campagna. Tracciato spezzato in più ZIP? Selezionali insieme: vengono
              uniti in un unico tracciato (stesso formato e stesse colonne, altrimenti il caricamento viene bloccato).
            </span>
          </p>
          <label
            className={`stx-drop ${enrichDragOver ? 'is-over' : ''} ${enrichFiles.length > 0 ? 'has-files' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setEnrichDragOver(true); }}
            onDragLeave={() => setEnrichDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setEnrichDragOver(false);
              const zips = Array.from(e.dataTransfer.files || []).filter((f) => f.name.toLowerCase().endsWith('.zip'));
              if (zips.length > 0) setEnrichFiles(zips);
            }}
          >
            <input
              type="file"
              accept=".zip"
              multiple
              className="visually-hidden"
              onChange={(e) => setEnrichFiles(Array.from(e.target.files || []))}
            />
            <FileArchive size={26} />
            {enrichFiles.length === 0 ? (
              <>
                <strong>Trascina qui gli ZIP del tracciato</strong>
                <span>oppure clicca per sceglierli · uno o più pezzi dello stesso tracciato</span>
              </>
            ) : (
              <>
                <strong>{enrichFiles.length === 1 ? '1 file selezionato' : `${enrichFiles.length} file selezionati`} · {(enrichFiles.reduce((sum, f) => sum + f.size, 0) / 1024 / 1024).toFixed(1)} MB</strong>
                <span className="stx-drop-files">
                  {enrichFiles.map((f) => <span key={f.name}>{f.name}</span>)}
                </span>
                <span>clicca per cambiare selezione</span>
              </>
            )}
          </label>
          <div className="stx-upload-bar">
            <div className="form-check mb-0">
              <input
                type="checkbox"
                className="form-check-input"
                id="enrichSearchPaymentsCheck"
                checked={enrichSearchPayments}
                onChange={(e) => setEnrichSearchPayments(e.target.checked)}
              />
              <label className="form-check-label small" htmlFor="enrichSearchPaymentsCheck">
                Cerca dati PagoPA / pagamenti nei PDF
              </label>
            </div>
            <button
              className="btn btn-primary btn-sm d-inline-flex align-items-center text-nowrap px-3"
              type="button"
              disabled={enrichFiles.length === 0 || enrichUploading}
              onClick={handleEnrichUpload}
            >
              {enrichUploading ? (
                <><Loader2 className="icon-spin me-1" size={15} />Caricamento {enrichUploadProgress}%…</>
              ) : (
                <><Play className="me-1" size={15} />Avvia arricchimento</>
              )}
            </button>
          </div>
          {enrichUploading && (
            <div className="stx-bar-track" style={{ marginTop: '0.6rem' }}>
              <div className="stx-bar-fill" style={{ width: `${enrichUploadProgress}%`, background: 'var(--bo-accent, #17324d)' }} />
            </div>
          )}
          {enrichError && <div className="alert alert-danger small mt-3 mb-0">{enrichError}</div>}
        </div>
      </div>

      <div className="stx-card">
        <div className="stx-card-head">
          <h3 className="stx-card-title"><History size={16} />Job di arricchimento</h3>
          <span className="stx-card-hint">{enrichJobs.length === 1 ? '1 job' : `${enrichJobs.length} job`} · conservati fino alla scadenza della retention</span>
        </div>
        {enrichJobs.length === 0 && <div className="stx-card-body"><div className="stx-empty">Nessun job presente. Carica uno ZIP qui sopra per iniziare.</div></div>}
        {enrichJobs.map((job) => {
          // "2 file: A.zip, B.zip" (merge multi-ZIP) → titolo + elenco pezzi.
          const multi = /^(\d+) file: (.*)$/.exec(job.sourceFilename);
          const pieces = multi ? multi[2].split(', ') : [job.sourceFilename];
          const progress = job.totalRecords > 0 ? Math.min(100, Math.round((job.processedRecords / job.totalRecords) * 100)) : 0;
          const status =
            job.status === 'done' ? { label: 'Completato', tone: 'is-ok' }
              : job.status === 'failed' ? { label: 'Fallito', tone: 'is-bad' }
                : job.status === 'processing' ? { label: job.totalRecords > 0 ? `In elaborazione · ${progress}%` : 'Preparazione file…', tone: 'is-run' }
                  : { label: 'In coda', tone: 'is-idle' };
          const unresolvedCount = job.warningCount > 0
            ? splitWarningGroupsByResolution(job.warnings || [], enrichWarningResolution[job.id] || {}).unresolved.length
            : 0;
          const converting = job.campaignConversionStatus === 'pending' || job.campaignConversionStatus === 'processing';
          return (
          <div key={job.id} className={`stx-job ${enrichDetailJobId === job.id ? 'is-open' : ''}`}>
            <div className="stx-job-head">
              <div className="stx-job-icon"><FileArchive size={18} /></div>
              <div className="stx-job-main">
                <div className="stx-job-title" title={pieces.join('\n')}>
                  {multi ? `${multi[1]} ZIP uniti · ${pieces[0]}${pieces.length > 1 ? ` + ${pieces.length - 1}` : ''}` : job.sourceFilename}
                </div>
                <div className="stx-job-meta">
                  <span>{new Date(job.createdAt).toLocaleString('it-IT', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  {job.totalRecords > 0 && <span>{job.totalRecords.toLocaleString('it-IT')} righe</span>}
                  {job.warningCount > 0 && <span>{job.warningCount.toLocaleString('it-IT')} avvisi</span>}
                  {job.searchPayments === false && <span>senza ricerca PagoPA</span>}
                </div>
              </div>
              <span className={`stx-status ${status.tone}`}>{status.label}</span>
            </div>

            {job.status === 'processing' && job.totalRecords > 0 && (
              <div className="stx-job-progress" title={`${job.processedRecords}/${job.totalRecords} righe`}>
                <div className="stx-bar-track"><div className="stx-bar-fill" style={{ width: `${progress}%`, background: '#2a78d6' }} /></div>
                <small>{job.processedRecords.toLocaleString('it-IT')} / {job.totalRecords.toLocaleString('it-IT')} righe</small>
              </div>
            )}
            {job.status === 'failed' && job.errorMessage && (
              <div className="stx-job-error"><XCircle size={14} />{job.errorMessage}</div>
            )}

            {job.campaignId && (
              <div className="stx-job-links">
                <span className="stx-job-links-label">Bozze create</span>
                {job.secondaryCampaignId ? (
                  <>
                    <button type="button" className="stx-link-chip" onClick={() => { navigate({ view: 'campaign-detail', campaignId: job.campaignId! }); }}>
                      <CreditCard size={13} />Con PagoPA<ChevronRight size={13} />
                    </button>
                    <button type="button" className="stx-link-chip" onClick={() => { navigate({ view: 'campaign-detail', campaignId: job.secondaryCampaignId! }); }}>
                      <FileText size={13} />Senza PagoPA<ChevronRight size={13} />
                    </button>
                  </>
                ) : (
                  <button type="button" className="stx-link-chip" onClick={() => { navigate({ view: 'campaign-detail', campaignId: job.campaignId! }); }}>
                    <Megaphone size={13} />Campagna<ChevronRight size={13} />
                  </button>
                )}
              </div>
            )}

            <div className="stx-job-actions">
              {job.status === 'done' && (
                converting ? (
                  <button className="btn btn-sm btn-primary d-inline-flex align-items-center text-nowrap" type="button" disabled>
                    <Loader2 className="icon-spin me-1" size={15} />Creazione bozza…
                  </button>
                ) : (
                  <button
                    className="btn btn-sm btn-primary d-inline-flex align-items-center text-nowrap"
                    type="button"
                    onClick={() => handleEnrichCreateCampaignOpen(job)}
                    title={job.campaignId ? 'Crea una nuova bozza indipendente dagli stessi dati arricchiti (es. per rilanciare dopo una campagna con impostazione sbagliata)' : undefined}
                  >
                    <Plus className="me-1" size={15} />{job.campaignId ? 'Nuova bozza' : 'Crea bozza campagna'}
                  </button>
                )
              )}
              {job.status === 'done' && (
                <div className="btn-group" role="group" aria-label="Scarica risultato">
                  <ActionButton className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center text-nowrap" onAction={() => downloadEnrichResult(job.id, 'csv')}>
                    <FileSpreadsheet className="me-1" size={15} />CSV
                  </ActionButton>
                  <ActionButton className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center text-nowrap" onAction={() => downloadEnrichResult(job.id, 'zip')}>
                    <FileArchive className="me-1" size={15} />ZIP
                  </ActionButton>
                </div>
              )}
              {job.status === 'done' && (
                <ActionButton className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center text-nowrap" onAction={() => handleEnrichRegenerateCsv(job.id)}
                  title="Rigenera il CSV applicando le correzioni salvate">
                  <RotateCw className="me-1" size={15} />Rigenera CSV
                </ActionButton>
              )}
              {(job.status === 'done' || job.status === 'processing') && job.warnings.some((w) => w.message.startsWith('Estrazione fallita:')) && (
                <ActionButton
                  className="btn btn-sm btn-outline-warning d-inline-flex align-items-center text-nowrap"
                  onAction={() => handleEnrichRetryFailedPdfs(job.id)}
                  title={
                    job.status === 'processing'
                      ? "Accoda le righe con 'Estrazione fallita' per essere rielaborate dal job dopo il passaggio principale — nessuna rilavorazione delle righe buone"
                      : "Job già completato: nessun modo automatico di rielaborare solo le righe fallite — correggi a mano via 'Correggi dati' o rilancia l'intero job"
                  }
                >
                  <RotateCcw className="me-1" size={15} />Riprova righe fallite
                </ActionButton>
              )}
              {job.warningCount > 0 && (
                <button
                  className={`btn btn-sm d-inline-flex align-items-center text-nowrap ${enrichDetailJobId === job.id ? 'btn-secondary' : unresolvedCount > 0 ? 'btn-outline-warning' : 'btn-outline-secondary'}`}
                  type="button"
                  aria-expanded={enrichDetailJobId === job.id}
                  onClick={() => openEnrichWarnings(job.id)}
                >
                  {unresolvedCount > 0 ? <AlertTriangle className="me-1" size={15} /> : <CheckCircle2 className="me-1" size={15} />}
                  {enrichDetailJobId === job.id ? 'Nascondi avvisi' : unresolvedCount > 0 ? `${unresolvedCount} avvisi da gestire` : 'Avvisi gestiti'}
                </button>
              )}
              {role === 'admin' && (
                <ConfirmButton
                  className="btn btn-sm btn-outline-danger d-inline-flex align-items-center text-nowrap stx-push-right"
                  confirmLabel="Confermi l'eliminazione?"
                  warning="Eliminare il job e i suoi file? Azione irreversibile."
                  onConfirm={() => handleEnrichDelete(job.id)}
                  title={job.status === 'processing' ? 'Elimina forzando un job rimasto bloccato in elaborazione' : 'Elimina job e file'}
                >
                  <Trash2 className="me-1" size={15} />
                  {job.status === 'processing' ? 'Elimina (forza)' : 'Elimina'}
                </ConfirmButton>
              )}
            </div>

            <div className="stx-job-panels">
            {enrichDetailJobId === job.id && (() => {
              const jobResolution = enrichWarningResolution[job.id] || {};
              const { unresolved, resolved } = splitWarningGroupsByResolution(job.warnings || [], jobResolution);
              // Più warning sulla stessa riga/PDF (es. "Indirizzo non
              // estratto" + "Città mancante" + "Provincia mancante")
              // vanno accorpati in un solo <li> con un solo form
              // "Correggi indirizzo" — altrimenti il form si ripete
              // identico una volta per warning sulla stessa riga.
              // Riga card: "problema" (riga/pdf/badge stato, in
              // grassetto) separato visivamente dalla "descrizione"
              // (messaggio grezzo, sotto, più piccolo/muted) — prima
              // era tutto sulla stessa riga senza distinzione.
              const renderWarningRow = (g: { row: number; pdf: string; messages: string[] }) => {
                const committed = job.status === 'done' || g.row <= (job.checkpointRow ?? 0);
                const resolution = jobResolution[g.pdf];
                const editingThisRow = enrichAddressEditJobId === job.id && enrichAddressEditPdf === g.pdf;
                return (
                  <li key={g.pdf} className="mb-2 pb-2 border-bottom">
                    <div className="d-flex align-items-center gap-2 flex-wrap mb-1">
                      <span className="badge bg-light text-dark border font-monospace">Riga {g.row}</span>
                      <span className="fw-bold small font-monospace">{g.pdf}</span>
                      {resolution === 'corrected' && (
                        <span className="badge bg-success-subtle text-success-emphasis border">
                          <CheckCircle2 className="me-1" size={12} />Corretto
                        </span>
                      )}
                      {resolution === 'dismissed' && (
                        <span className="badge bg-secondary-subtle text-secondary-emphasis border">
                          <EyeOff className="me-1" size={12} />Ignorato
                        </span>
                      )}
                    </div>
                    <div className="small text-muted mb-2">{g.messages.join(' | ')}</div>
                    <div className="d-flex align-items-center gap-2 flex-wrap">
                      <button
                        className="btn btn-sm btn-outline-primary"
                        type="button"
                        disabled={!committed}
                        title={committed ? '' : 'In attesa di checkpoint (salvataggio ogni 100 righe)'}
                        onClick={() => openEnrichAddressEdit(job.id, g.pdf)}
                      >
                        <Pencil className="me-1" size={14} />
                        {resolution === 'corrected' ? 'Modifica correzione' : 'Correggi dati'}
                      </button>
                      {!resolution && (
                        <ActionButton
                          className="btn btn-sm btn-outline-secondary"
                          disabled={!committed}
                          title="Segna come ok senza modificare i dati (es. falso positivo)"
                          onAction={() => handleEnrichDismissWarning(job.id, g.pdf)}
                        >
                          <EyeOff className="me-1" size={14} />Ignora
                        </ActionButton>
                      )}
                    </div>
                    {editingThisRow && (
                      <div className="border rounded p-3 mt-2 bg-light">
                        <h6 className="small fw-bold mb-2">Correggi dati — {enrichAddressEditPdf}</h6>
                        {enrichAddressEditLoading ? (
                          <div className="small text-muted"><Loader2 className="icon-spin me-1" size={16} />Caricamento...</div>
                        ) : (
                          <>
                            <div className="mb-2 small text-muted">CF: {enrichAddressEditCf || '—'}</div>
                            <ActionButton
                              className="btn btn-sm btn-outline-primary mb-3"
                              disabled={!isValidCfOrPiva(enrichAddressEditFields['codice_fiscale'] || '')}
                              onAction={runEnrichAddressAnprCheck}
                            >
                              {/^\d{11}$/.test((enrichAddressEditFields['codice_fiscale'] || '').trim())
                                ? 'Carica da Registro Imprese'
                                : 'Carica da ANPR'}
                            </ActionButton>
                            {/* Form dinamico: tutte le colonne del job (indirizzo + dati pagamento/rate
                                inclusi) — caso PDF illeggibile, nessun dato estratto, l'operatore deve
                                poter compilare tutto a mano, non solo l'indirizzo. */}
                            <div className="row g-2 mb-2">
                              {enrichAddressEditHeaders
                                .filter((h) => h !== 'allegato')
                                .map((h) => (
                                  <div className="col-md-3" key={h}>
                                    <label className="form-label small fw-bold">{enrichHeaderLabel(h)}</label>
                                    <input
                                      type="text"
                                      className="form-control form-control-sm"
                                      value={enrichAddressEditFields[h] ?? ''}
                                      onChange={(e) => setEnrichAddressEditFields((f) => ({ ...f, [h]: e.target.value }))}
                                    />
                                  </div>
                                ))}
                            </div>
                            {enrichAddressEditError && <div className="alert alert-danger small">{enrichAddressEditError}</div>}
                            <div className="d-flex gap-2">
                              <button className="btn btn-sm btn-primary" type="button" disabled={enrichAddressEditSaving} onClick={handleSaveEnrichAddress}>
                                {enrichAddressEditSaving ? <><Loader2 className="icon-spin me-1" size={16} />Salvataggio...</> : 'Salva correzione'}
                              </button>
                              <button className="btn btn-sm btn-outline-secondary" type="button" disabled={enrichAddressEditSaving} onClick={closeEnrichAddressEdit}>
                                Annulla
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </li>
                );
              };
              // Raggruppa per TIPO di avviso (PagoPa/Indirizzo/CF/PDF/Altro),
              // ogni categoria collassabile col proprio contatore — prima
              // era un'unica lista piatta, difficile scorrere con decine
              // di avvisi misti.
              const renderCategorySections = (groups: Array<{ row: number; pdf: string; messages: string[] }>, sectionKey: string) => {
                const byCategory = groupEnrichWarningsByCategory(groups);
                return byCategory.map(({ category, groups: catGroups }) => {
                  const openKey = `${job.id}__${sectionKey}__${category.key}`;
                  const isOpen = enrichWarningCategoryOpen[openKey] !== false; // default aperto
                  const Icon = category.icon;
                  return (
                    <div key={category.key} className="mb-3">
                      <button
                        type="button"
                        className="btn btn-sm btn-light border d-inline-flex align-items-center gap-2 mb-2"
                        onClick={() => setEnrichWarningCategoryOpen((prev) => ({ ...prev, [openKey]: !isOpen }))}
                      >
                        <Icon size={14} />
                        <span className="fw-bold">{category.label}</span>
                        <span className={`badge ${category.badgeClass}`}>{catGroups.length}</span>
                        <span className="text-muted small">{isOpen ? 'Nascondi' : 'Mostra'}</span>
                      </button>
                      {isOpen && (
                        <ul className="list-unstyled ps-2">
                          {catGroups.map((g) => renderWarningRow(g))}
                        </ul>
                      )}
                    </div>
                  );
                });
              };
              return (
                <div className="mt-2">
                  {job.warnings && job.warnings.length > 0 ? (
                    <>
                      {unresolved.length > 0 ? (
                        renderCategorySections(unresolved, 'unresolved')
                      ) : resolved.length > 0 ? (
                        <div className="fst-italic text-success small">Tutti gli avvisi sono stati sistemati.</div>
                      ) : null}
                      {resolved.length > 0 && (
                        <div className="mt-2">
                          <button
                            className="btn btn-sm btn-link p-0 text-muted"
                            type="button"
                            onClick={() => setEnrichResolvedSectionOpen((prev) => ({ ...prev, [job.id]: !prev[job.id] }))}
                          >
                            {enrichResolvedSectionOpen[job.id] ? 'Nascondi' : 'Mostra'} risolti ({resolved.length})
                          </button>
                          {enrichResolvedSectionOpen[job.id] && (
                            <div className="mt-2">
                              {renderCategorySections(resolved, 'resolved')}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="fst-italic text-muted small">Sincronizzazione avvisi in corso...</div>
                  )}
                </div>
              );
            })()}

            {enrichLiveLogs[job.id]?.length > 0 && (
              <div className="border rounded p-3 mt-2 bg-light">
                <h6 className="small fw-bold mb-2">
                  Log elaborazione {enrichStreamingJobId === job.id && <span className="badge bg-info-subtle text-info-emphasis ms-1">live</span>}
                </h6>
                {enrichLiveLogs[job.id].map((entry, i) =>
                  entry.type === 'stage' ? (
                    <div key={i} className="small text-primary fst-italic mb-1">{entry.message}</div>
                  ) : entry.detail === 'full' ? (
                    <div key={i} className="border rounded p-2 mb-2 bg-white">
                      <strong className="small">Riga {entry.row} — {entry.pdf}</strong>
                      <pre className="small mb-0 mt-1" style={{ whiteSpace: 'pre-wrap' }}>
                        {JSON.stringify(entry.payload, null, 2)}
                      </pre>
                    </div>
                  ) : entry.payload?.errore ? (
                    <div key={i} className="small text-danger fw-bold">
                      Riga {entry.row} — {entry.pdf}: {String(entry.payload.errore)}
                    </div>
                  ) : Array.isArray(entry.payload?.warnings) ? (
                    <div key={i} className="small text-warning">
                      Riga {entry.row} — {entry.pdf}: {(entry.payload.warnings as string[]).join(' | ')}
                    </div>
                  ) : (
                    <div key={i} className="small text-muted">
                      Riga {entry.row} — {entry.pdf}: {JSON.stringify(entry.payload)}
                    </div>
                  ),
                )}
              </div>
            )}

            {enrichCreateCampaignJobId === job.id && (
              <div className="border rounded p-3 mt-2 bg-light">
                <div className="mb-2">
                  <label className="form-label small fw-bold">Nome campagna</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={enrichCampaignName}
                    onChange={(e) => setEnrichCampaignName(e.target.value)}
                  />
                </div>
                <div className="mb-2">
                  <label className="form-label small fw-bold">Canale</label>
                  <select
                    className="form-select form-select-sm"
                    value={enrichCampaignChannel}
                    onChange={(e: ChangeEvent<HTMLSelectElement>) => setEnrichCampaignChannel(e.target.value as Campaign['channelType'])}
                  >
                    {(['EMAIL', 'PEC', 'APP_IO', 'SEND', 'POSTAL'] as const)
                      .filter(k => k !== 'POSTAL' || canSelectPostal)
                      .map(k => (
                        <option key={k} value={k}>{getChannelMeta(k).label}</option>
                      ))}
                  </select>
                </div>
                {job.missingPaymentCount > 0 && (
                  <div className="alert alert-warning small mb-2">
                    <strong>{job.missingPaymentCount}</strong> destinatari senza dati PagoPa (probabile saldo zero) — probabilmente serve un testo diverso per loro.
                    <div className="form-check mt-1">
                      <input
                        type="checkbox"
                        className="form-check-input"
                        id={`enrichSplitPaymentCheck-${job.id}`}
                        checked={enrichSplitMissingPayment}
                        onChange={(e) => setEnrichSplitMissingPayment(e.target.checked)}
                      />
                      <label className="form-check-label" htmlFor={`enrichSplitPaymentCheck-${job.id}`}>
                        Separa in una bozza dedicata (potrai scrivere un template diverso per loro)
                      </label>
                    </div>
                  </div>
                )}
                {enrichCampaignError && <div className="alert alert-danger small">{enrichCampaignError}</div>}
                <div className="d-flex gap-2">
                  <button
                    className="btn btn-sm btn-primary"
                    type="button"
                    disabled={!enrichCampaignName.trim() || enrichCampaignSubmitting}
                    onClick={handleEnrichCreateCampaignConfirm}
                  >
                    {enrichCampaignSubmitting ? (
                      <><Loader2 className="icon-spin me-1" size={16} />Creazione...</>
                    ) : (
                      'Crea bozza'
                    )}
                  </button>
                  <button
                    className="btn btn-sm btn-outline-secondary"
                    type="button"
                    onClick={handleEnrichCreateCampaignCancel}
                    disabled={enrichCampaignSubmitting}
                  >
                    Annulla
                  </button>
                </div>
              </div>
            )}
            </div>

          </div>
          );
        })}
      </div>
    </div>
  );
}
