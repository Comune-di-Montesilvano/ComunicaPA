// Vista "Esito verifica reinvio": avanzamento della riverifica ANPR/Registro
// Imprese, revisione riga per riga e creazione della bozza di campagna.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, CheckCircle2, Download, FilePlus2, Loader2, RotateCcw, User, XCircle } from 'lucide-react';
import {
  RESEND_DECISION_LABELS,
  RESEND_OUTCOMES,
  RESEND_OUTCOME_META,
  createLatestGate,
  formatResendAddress,
  isResendDecisionAllowed,
  resendDecisionsEditable,
  resendItemsVisible,
  resendExportCsvPath,
  resendOutcomeBadgeClass,
  type ResendDecision,
  type ResendOutcome,
  type ResendScanItemView,
  type ResendScanJobView,
} from '../../resend-scan';
import { ActionError, rethrowAction } from '../../action-error';
import { ApiAuthError } from '../../api';
import { errorMessage } from '../../error-message';
import { notify } from '../../notify';
import { ActionButton } from '../ui/ActionButton';
import { ConfirmButton } from '../ui/ConfirmButton';

export type ApiFetch = (path: string, init?: RequestInit) => Promise<Response>;

interface Props {
  apiFetch: ApiFetch;
  jobId: string;
  onBackToCampaign: (campaignId: string) => void;
  onOpenDraft: (campaignId: string) => void;
}

const PAGE_SIZE = 50;
const POLL_MS = 3000;
const STUCK_AFTER_MS = 30 * 60 * 1000;
const DECISIONS: ResendDecision[] = ['new', 'old', 'exclude'];
/** Avviso attaccato al fondo della card: angoli solo in basso (niente utility rounded-* nell'admin). */
const FOOTER_ALERT = { borderRadius: '0 0 6px 6px' } as const;

async function readError(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  const msg = (data as { message?: unknown }).message;
  return Array.isArray(msg) ? msg.join(' ') : typeof msg === 'string' && msg ? msg : fallback;
}

function OutcomeBadge({ outcome, detail }: { outcome: ResendOutcome | null; detail: string | null }) {
  if (!outcome) return <span className="badge bg-light text-muted border">Da verificare</span>;
  const m = RESEND_OUTCOME_META[outcome];
  return (
    <span className={resendOutcomeBadgeClass(outcome)} title={detail ? `${m.hint} ${detail}` : m.hint}>
      {m.label}
    </span>
  );
}

export function ResendScanView({ apiFetch, jobId, onBackToCampaign, onOpenDraft }: Props) {
  const [job, setJob] = useState<ResendScanJobView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [items, setItems] = useState<{ total: number; items: ResendScanItemView[] } | null>(null);
  const [outcomeFilter, setOutcomeFilter] = useState<ResendOutcome | ''>('');
  // Solo le righe già in un'altra campagna di reinvio (combinabile con l'esito).
  const [inResendFilter, setInResendFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  // Ora corrente per "Sblocca": aggiornata dal polling, mai letta durante il render.
  const [now, setNow] = useState(() => Date.now());
  const awaitingDraft = useRef(false);
  const itemsGate = useRef(createLatestGate());
  const lastStatus = useRef<string | null>(null);

  const fetchJob = useCallback(async (): Promise<ResendScanJobView | null> => {
    // Errore di rete (es. backend in riavvio): resta l'ultimo stato, il polling riprova.
    const res = await apiFetch(`/resend-scan/jobs/${jobId}`).catch(() => null);
    if (!res) return null;
    if (!res.ok) {
      setLoadError(res.status === 404 ? 'Verifica non trovata o non accessibile.' : await readError(res, 'Impossibile leggere la verifica.'));
      return null;
    }
    const data = (await res.json()) as ResendScanJobView;
    setJob(data);
    return data;
  }, [apiFetch, jobId]);

  const fetchItems = useCallback(async (p: number, outcome: ResendOutcome | '', inResend: boolean) => {
    const qs = new URLSearchParams({ page: String(p), pageSize: String(PAGE_SIZE) });
    if (outcome) qs.set('outcome', outcome);
    if (inResend) qs.set('inResend', 'yes');
    const seq = itemsGate.current.next();
    const res = await apiFetch(`/resend-scan/jobs/${jobId}/items?${qs.toString()}`).catch(() => null);
    if (!res?.ok) return;
    const data = await res.json();
    // Pagina cambiata nel frattempo: questa risposta è vecchia.
    if (itemsGate.current.isLatest(seq)) setItems(data);
  }, [apiFetch, jobId]);

  const exportCsv = async () => {
    let res: Response;
    try {
      res = await apiFetch(resendExportCsvPath(jobId, outcomeFilter, inResendFilter));
    } catch (err) {
      rethrowAction(err, 'Impossibile esportare il CSV.');
    }
    if (!res.ok) throw new ActionError(await readError(res, 'Impossibile esportare il CSV.'));
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `reinvio_${outcomeFilter || 'tutti'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Caricamento iniziale e nome proposto.
  useEffect(() => {
    void fetchJob().then((j) => {
      if (j) setName(j.newCampaignName);
    });
  }, [fetchJob]);

  // Polling finché verifica o creazione bozza sono in corso.
  const polling = job?.status === 'processing' || job?.conversionStatus === 'processing';
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => { setNow(Date.now()); void fetchJob(); }, POLL_MS);
    return () => clearInterval(t);
  }, [polling, fetchJob]);

  // Righe: a verifica conclusa e a ogni cambio filtro/pagina.
  useEffect(() => {
    const status = job?.status;
    const visible = status !== undefined && resendItemsVisible(status);
    const wasVisible = lastStatus.current !== null && resendItemsVisible(lastStatus.current as ResendScanJobView['status']);
    if (visible && !wasVisible) void fetchItems(page, outcomeFilter, inResendFilter);
    lastStatus.current = status ?? null;
  }, [job?.status, fetchItems, page, outcomeFilter, inResendFilter]);

  // Bozza appena creata: le sue righe ora risultano «già in reinvio».
  const lastConversion = useRef<string | null>(null);
  useEffect(() => {
    const st = job?.conversionStatus ?? null;
    if (st === 'done' && lastConversion.current === 'processing') void fetchItems(page, outcomeFilter, inResendFilter);
    lastConversion.current = st;
  }, [job?.conversionStatus, fetchItems, page, outcomeFilter, inResendFilter]);

  // Bozza pronta → apre il wizard.
  useEffect(() => {
    if (!job || !awaitingDraft.current) return;
    if (job.conversionStatus === 'done' && job.createdCampaignIds.length > 0) {
      awaitingDraft.current = false;
      onOpenDraft(job.createdCampaignIds[job.createdCampaignIds.length - 1]!);
    } else if (job.conversionStatus === 'failed') {
      awaitingDraft.current = false;
    }
  }, [job, onOpenDraft]);

  const changeFilter = (o: ResendOutcome | '') => {
    setOutcomeFilter(o);
    setPage(1);
    void fetchItems(1, o, inResendFilter);
  };

  const toggleInResend = () => {
    const next = !inResendFilter;
    setInResendFilter(next);
    setPage(1);
    void fetchItems(1, outcomeFilter, next);
  };

  const changePage = (p: number) => {
    setPage(p);
    void fetchItems(p, outcomeFilter, inResendFilter);
  };

  const setDecision = async (item: ResendScanItemView, decision: ResendDecision) => {
    if (item.decision === decision) return;
    const previous = item.decision;
    setItems((cur) => cur && { ...cur, items: cur.items.map((i) => (i.id === item.id ? { ...i, decision } : i)) });
    const res = await apiFetch(`/resend-scan/jobs/${jobId}/items/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
    if (!res.ok) {
      setItems((cur) => cur && { ...cur, items: cur.items.map((i) => (i.id === item.id ? { ...i, decision: previous } : i)) });
      // Interruttore della riga: la scelta torna com'era, il motivo va nell'avviso
      notify.error(await readError(res, 'Scelta non salvata.'));
      return;
    }
    void fetchJob();
  };

  const setDecisionForOutcome = async (outcome: ResendOutcome, decision: ResendDecision) => {
    setBusy('bulk');
    try {
      const res = await apiFetch(`/resend-scan/jobs/${jobId}/decisions`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outcome, decision }),
      });
      if (!res.ok) throw new ActionError(await readError(res, 'Scelta non salvata.'));
      await Promise.all([fetchJob(), fetchItems(page, outcomeFilter, inResendFilter)]);
    } finally {
      setBusy(null);
    }
  };

  // Nome della bozza: rifiuta col motivo (dal bottone "Crea bozza" = scossa + avviso,
  // all'uscita dal campo = solo avviso).
  const saveName = async (): Promise<void> => {
    if (!job) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setName(job.newCampaignName);
      throw new ActionError('Indica il nome della nuova campagna.');
    }
    if (trimmed === job.newCampaignName) return;
    const res = await apiFetch(`/resend-scan/jobs/${jobId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newCampaignName: trimmed }),
    });
    if (!res.ok) throw new ActionError(await readError(res, 'Nome non salvato.'));
    setJob({ ...job, newCampaignName: trimmed });
  };

  const saveNameOnBlur = () => {
    saveName().catch((err: unknown) => {
      if (!(err instanceof ApiAuthError)) notify.error(errorMessage(err, 'Nome non salvato.'));
    });
  };

  const createDraft = async () => {
    if (!job) return;
    await saveName();
    setBusy('draft');
    try {
      const res = await apiFetch(`/resend-scan/jobs/${jobId}/create-draft`, { method: 'POST' });
      if (!res.ok) throw new ActionError(await readError(res, 'Impossibile creare la bozza.'));
      awaitingDraft.current = true;
      await fetchJob();
    } finally {
      setBusy(null);
    }
  };

  // Lo stato si rilegge comunque, poi l'eventuale errore fa tremare il bottone.
  const cancelScan = async () => {
    setBusy('cancel');
    try {
      const res = await apiFetch(`/resend-scan/jobs/${jobId}/cancel`, { method: 'POST' });
      const failure = res.ok ? null : await readError(res, 'Annullamento non riuscito.');
      await fetchJob();
      if (failure) throw new ActionError(failure);
    } finally {
      setBusy(null);
    }
  };

  const resetConversion = async () => {
    const res = await apiFetch(`/resend-scan/jobs/${jobId}/conversion/reset`, { method: 'POST' });
    const failure = res.ok ? null : await readError(res, 'Sblocco non riuscito.');
    await fetchJob();
    if (failure) throw new ActionError(failure);
  };

  if (loadError) {
    return <div className="alert alert-danger" style={{ maxWidth: 1200, margin: '0 auto' }}>{loadError}</div>;
  }
  if (!job) {
    return (
      <div className="d-flex align-items-center gap-2 text-muted" style={{ maxWidth: 1200, margin: '0 auto' }}>
        <Loader2 size={16} className="icon-spin" /> Caricamento verifica…
      </div>
    );
  }

  const percent = job.total > 0 ? Math.round((job.done / job.total) * 100) : 0;
  const pages = items ? Math.max(1, Math.ceil(items.total / PAGE_SIZE)) : 1;
  const stuck = job.conversionStatus === 'processing' && job.conversionStartedAt != null
    && now - new Date(job.conversionStartedAt).getTime() > STUCK_AFTER_MS;
  const editable = resendDecisionsEditable(job.status);
  const bulkDecisions = outcomeFilter ? DECISIONS.filter((d) => isResendDecisionAllowed(outcomeFilter, d)) : [];

  return (
    <div style={{ maxWidth: 1400, margin: '0 auto' }}>
      <button type="button" className="btn btn-link btn-sm px-0 mb-2 d-inline-flex align-items-center" onClick={() => onBackToCampaign(job.sourceCampaignId)}>
        <ArrowLeft size={14} className="me-1" />Torna alla campagna «{job.sourceCampaignName}»
      </button>

      <div className="d-flex align-items-start justify-content-between flex-wrap gap-2 mb-3">
        <div>
          <h3 className="h5 fw-bold text-dark mb-1 d-flex align-items-center gap-2">
            <RotateCcw className="text-primary" size={20} />Reinvio con indirizzi aggiornati
          </h3>
          <p className="small text-muted mb-0">
            {job.total} destinatari di «{job.sourceCampaignName}» riverificati su ANPR (persone) e Registro Imprese (imprese).
            Scegli per ogni riga quale indirizzo usare, poi crea la bozza: diventa una campagna normale, con canale e impostazioni da completare nel wizard.
          </p>
        </div>
      </div>

      {job.status === 'processing' && (
        <div className="card shadow-sm mb-3">
          <div className="card-body">
            <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2">
              <div className="fw-semibold d-flex align-items-center gap-2">
                <Loader2 size={16} className="icon-spin text-primary" />
                Verifica in corso: {job.done} di {job.total}
              </div>
              <ConfirmButton className="btn btn-sm btn-outline-danger" disabled={busy === 'cancel'}
                confirmLabel="Confermi l'annullo?"
                warning="Annullare la verifica? Le righe già verificate restano consultabili, ma non sarà possibile creare la bozza."
                onConfirm={cancelScan}>
                Annulla verifica
              </ConfirmButton>
            </div>
            <div className="progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} style={{ height: 8 }}>
              <div className="progress-bar" style={{ width: `${percent}%` }} />
            </div>
            <p className="small text-muted mb-0 mt-2">
              Puoi lasciare questa pagina: la verifica prosegue e la ritrovi dal dettaglio della campagna.
            </p>
          </div>
        </div>
      )}

      {job.status === 'failed' && <div className="alert alert-danger">{job.errorMessage ?? 'Verifica non riuscita.'}</div>}
      {job.status === 'cancelled' && (
        <div className="alert alert-warning">Verifica annullata ({job.done} di {job.total} righe verificate). Per reinviare avviane una nuova dal dettaglio della campagna.</div>
      )}

      {resendItemsVisible(job.status) && (
        <>
          <div className="d-flex flex-wrap gap-2 mb-3" role="group" aria-label="Filtra per esito">
            <button
              type="button"
              className={`btn btn-sm ${outcomeFilter === '' ? 'btn-primary' : 'btn-outline-primary'}`}
              aria-pressed={outcomeFilter === ''}
              onClick={() => changeFilter('')}
            >
              Tutti <span className="ms-1 fw-semibold">{job.total}</span>
            </button>
            {RESEND_OUTCOMES.filter((o) => job.counts[o] > 0).map((o) => {
              const m = RESEND_OUTCOME_META[o];
              const active = outcomeFilter === o;
              return (
                <button
                  key={o}
                  type="button"
                  className={`btn btn-sm ${active ? `btn-${m.tone === 'dark' ? 'secondary' : m.tone}` : `btn-outline-${m.tone}`}`}
                  aria-pressed={active}
                  title={m.hint}
                  onClick={() => changeFilter(active ? '' : o)}
                >
                  {m.label} <span className="ms-1 fw-semibold">{job.counts[o]}</span>
                </button>
              );
            })}
            {(job.inResend > 0 || inResendFilter) && (
              <button
                type="button"
                className={`btn btn-sm d-inline-flex align-items-center ${inResendFilter ? 'btn-primary' : 'btn-outline-primary'}`}
                aria-pressed={inResendFilter}
                title="Destinatari già in un'altra campagna di reinvio (bozza o partita): non entrano in una nuova bozza"
                onClick={toggleInResend}
              >
                <RotateCcw size={13} className="me-1" aria-hidden="true" />Già in reinvio <span className="ms-1 fw-semibold">{job.inResend}</span>
              </button>
            )}
            <ActionButton className="btn btn-sm btn-outline-secondary ms-auto" onAction={exportCsv} title="Scarica le righe del filtro scelto (tutte le pagine)">
              <Download size={14} className="me-1" aria-hidden="true" />Esporta CSV
            </ActionButton>
          </div>

          {outcomeFilter && (
            <div className="d-flex align-items-center flex-wrap gap-2 mb-2 small">
              <span className="text-muted">{RESEND_OUTCOME_META[outcomeFilter].hint}</span>
              {editable && bulkDecisions.length > 1 && (
                <>
                  <span className="text-muted ms-2">Per tutte le {job.counts[outcomeFilter]} righe:</span>
                  {bulkDecisions.map((d) => (
                    <ActionButton key={d} className="btn btn-sm btn-outline-primary py-0" disabled={busy === 'bulk'} onAction={() => setDecisionForOutcome(outcomeFilter, d)}>
                      {RESEND_DECISION_LABELS[d]}
                    </ActionButton>
                  ))}
                </>
              )}
            </div>
          )}

          <div className="card shadow-sm mb-3">
            <div className="table-responsive">
              <table className="table table-sm align-middle mb-0" style={{ tableLayout: 'fixed', minWidth: 940 }}>
                <colgroup>
                  <col style={{ width: '16%' }} />
                  <col style={{ width: '19%' }} />
                  <col style={{ width: '19%' }} />
                  <col style={{ width: '13%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: 236 }} />
                </colgroup>
                <thead className="table-light">
                  <tr className="small text-uppercase text-muted">
                    <th>Destinatario</th>
                    <th>Indirizzo usato</th>
                    <th>Indirizzo verificato</th>
                    <th>PEC trovata</th>
                    <th>Esito</th>
                    <th>Nella nuova campagna</th>
                  </tr>
                </thead>
                <tbody>
                  {items?.items.length === 0 && (
                    <tr><td colSpan={6} className="text-center text-muted py-4">Nessuna riga.</td></tr>
                  )}
                  {items?.items.map((it) => {
                    const changed = it.outcome === 'changed';
                    const tracked = it.resendCampaign;
                    return (
                      <tr key={it.id} className={it.decision === 'exclude' || tracked ? 'opacity-75' : undefined}>
                        <td className="text-break">
                          <div className="fw-semibold d-flex align-items-center gap-1">
                            {it.subjectKind === 'PG' ? <Building2 size={13} className="text-muted flex-shrink-0" /> : <User size={13} className="text-muted flex-shrink-0" />}
                            {it.fullName || '—'}
                          </div>
                          <div className="small text-muted font-monospace">{it.codiceFiscale}</div>
                        </td>
                        <td className={`small text-break ${it.decision === 'old' ? '' : 'text-muted'}`}>{formatResendAddress(it.oldAddress) || '—'}</td>
                        <td className={`small text-break ${changed ? 'fw-semibold text-success' : ''} ${it.decision === 'new' ? '' : 'text-muted'}`}>
                          {formatResendAddress(it.newAddress) || '—'}
                        </td>
                        <td className="small text-break">{it.newPec || '—'}</td>
                        <td><OutcomeBadge outcome={it.outcome} detail={it.outcomeDetail} /></td>
                        <td>
                          {tracked ? (
                            // Già in un'altra campagna di reinvio: esclusa dalla bozza dal backend,
                            // la scelta non conta finché quel reinvio esiste.
                            <div className="small">
                              <span className="badge bg-primary d-inline-flex align-items-center mb-1">
                                <RotateCcw size={11} className="me-1" aria-hidden="true" />{tracked.sent ? 'Già rimandato' : tracked.failed ? 'Reinvio fallito' : 'Già in reinvio'}
                              </span>
                              <button
                                type="button"
                                className="btn btn-link btn-sm p-0 d-block text-start text-break"
                                style={{ fontSize: '0.8rem' }}
                                title={tracked.status === 'draft' ? 'Apri la bozza di reinvio' : 'Apri la campagna di reinvio'}
                                onClick={() => (tracked.status === 'draft' ? onOpenDraft(tracked.id) : onBackToCampaign(tracked.id))}
                              >
                                {tracked.status === 'draft' ? 'Bozza' : 'Campagna'} «{tracked.name}»
                              </button>
                            </div>
                          ) : (
                          <div className="btn-group btn-group-sm" role="group" aria-label={`Scelta per ${it.fullName ?? it.codiceFiscale}`}>
                            {DECISIONS.map((d) => {
                              const allowed = isResendDecisionAllowed(it.outcome, d);
                              const active = it.decision === d;
                              const cls = active
                                ? (d === 'exclude' ? 'btn-secondary' : 'btn-primary')
                                : 'btn-outline-secondary';
                              return (
                                <button
                                  key={d}
                                  type="button"
                                  className={`btn ${cls}`}
                                  style={{ padding: '2px 10px', fontSize: '0.8rem' }}
                                  disabled={!allowed || !editable}
                                  aria-pressed={active}
                                  title={allowed ? RESEND_DECISION_LABELS[d] : 'Non disponibile per questo esito'}
                                  onClick={() => void setDecision(it, d)}
                                >
                                  {d === 'new' ? 'Nuovo' : d === 'old' ? 'Attuale' : 'Escludi'}
                                </button>
                              );
                            })}
                          </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <div className="card-footer bg-white d-flex justify-content-between align-items-center small">
                <span className="text-muted">Pagina {page} di {pages} · {items?.total ?? 0} righe</span>
                <div className="btn-group btn-group-sm">
                  <button type="button" className="btn btn-outline-secondary" disabled={page <= 1} onClick={() => changePage(page - 1)}>‹ Precedente</button>
                  <button type="button" className="btn btn-outline-secondary" disabled={page >= pages} onClick={() => changePage(page + 1)}>Successiva ›</button>
                </div>
              </div>
            )}
          </div>

          {editable && (
          <div className="card shadow-sm border-primary" style={{ position: 'sticky', bottom: 12, zIndex: 5 }}>
            <div className="card-body d-flex align-items-end flex-wrap gap-3">
              <div style={{ flex: '1 1 320px' }}>
                <label className="form-label small text-muted mb-1" htmlFor="resend-name">Nome della nuova campagna</label>
                <input
                  id="resend-name"
                  className="form-control form-control-sm"
                  maxLength={255}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={saveNameOnBlur}
                  disabled={job.conversionStatus === 'processing'}
                />
              </div>
              <div className="small text-muted" style={{ flex: '1 1 260px' }}>
                <strong className="text-dark">{job.included}</strong> di {job.total} destinatari entrano nella nuova campagna, con i loro documenti e i dati di pagamento.
                {job.inResend > 0 && <> {job.inResend} sono già in un'altra campagna di reinvio e restano fuori.</>}{' '}
                La bozza si apre nel wizard con canale SEND, modificabile.
              </div>
              {job.conversionStatus === 'processing' ? (
                <div className="d-flex align-items-center gap-2">
                  <span className="small d-flex align-items-center gap-2"><Loader2 size={16} className="icon-spin text-primary" />Creazione bozza in corso…</span>
                  {stuck && <ActionButton className="btn btn-sm btn-outline-warning" onAction={resetConversion}>Sblocca</ActionButton>}
                </div>
              ) : (
                <ActionButton
                  className="btn btn-primary d-inline-flex align-items-center"
                  disabled={job.included === 0 || busy === 'draft'}
                  onAction={createDraft}
                >
                  <FilePlus2 size={16} className="me-2" />
                  {job.createdCampaignIds.length > 0 ? 'Crea un\'altra bozza' : 'Crea bozza'} ({job.included})
                </ActionButton>
              )}
            </div>
            {job.conversionStatus === 'failed' && job.conversionMessage && (
              <div className="alert alert-danger small mb-0 d-flex align-items-center gap-2" style={FOOTER_ALERT}>
                <XCircle size={16} />{job.conversionMessage}
              </div>
            )}
            {job.conversionStatus === 'done' && job.createdCampaignIds.length > 0 && (
              <div className="alert alert-success small mb-0 d-flex align-items-center flex-wrap gap-2" style={FOOTER_ALERT}>
                <CheckCircle2 size={16} />Bozza creata.{job.conversionMessage ? ` ${job.conversionMessage}` : ''}
                <button type="button" className="btn btn-link btn-sm p-0 d-inline-flex align-items-center" onClick={() => onOpenDraft(job.createdCampaignIds[job.createdCampaignIds.length - 1]!)}>
                  Apri la bozza<ArrowRight size={14} className="ms-1" />
                </button>
              </div>
            )}
          </div>
          )}
        </>
      )}
    </div>
  );
}
