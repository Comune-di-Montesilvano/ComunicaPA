import React, { useEffect } from 'react';
import { Truck, Clock, Loader2, Pause, Check, AlertTriangle, List, Search, RefreshCw, Play } from 'lucide-react';
import { getChannelMeta } from '../../data/channels';
import { errorMessage } from '../../error-message';
import { notify } from '../../notify';
import { useApp } from '../../app-context';

/** Scheda Motori di Invio: stato code BullMQ, pausa/ripresa, job e log. */
export function MotoriTab() {
  const { token, apiFetch, settings } = useApp();
  const {
    engines, sendStageCounts, posteQueueHealth, setPosteQueueHealth, postalQueueHealth, setPostalQueueHealth,
    loadingEngines, setLoadingEngines, enginesError, setEnginesError, engineJobsChannel,
    setEngineJobsChannel, engineJobsStatus, setEngineJobsStatus, engineJobs, setEngineJobs, expandedJobLogs,
    setExpandedJobLogs, loadingJobLogs, setLoadingJobLogs, fetchEngines,
  } = settings;

  // Estratto da fetchEngines: la salute coda POSTAL è visibile solo nella tab
  // Motori (mai sulla dashboard) — fetch dedicato, mai dentro il polling
  // dashboard-wide di fetchEngines (3 query aggregate non indicizzate su
  // notification_attempts, inutili se il pannello non è a schermo).
  const fetchPostalQueueHealth = async () => {
    if (!token) return;
    try {
      const res = await apiFetch(`/engines/postal/queue-health`);
      if (res.ok) setPostalQueueHealth(await res.json());
    } catch {
      // silenzioso: pannello secondario, non deve bloccare/segnalare errore sulla tab Motori
    }
    try {
      const res = await apiFetch(`/engines/poste/queue-health`);
      if (res.ok) setPosteQueueHealth(await res.json());
    } catch {
      // silenzioso, come sopra
    }
  };

  const handleEngineAction = async (channel: string, action: 'pause' | 'resume') => {
    if (!token) return;
    setLoadingEngines(true);
    setEnginesError(null);
    try {
      const res = await apiFetch(`/engines/${channel.toLowerCase()}/${action}`, {
        method: 'POST',
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || `Errore ${action}`);
      }
      await fetchEngines();
    } catch (err) {
      setEnginesError(`Errore: ${errorMessage(err)}`);
      setLoadingEngines(false);
    }
  };

  const handleReconcileOrphans = async (channel: string) => {
    if (!token) return;
    setLoadingEngines(true);
    setEnginesError(null);
    try {
      const res = await apiFetch(`/engines/${channel.toLowerCase()}/reconcile-orphans`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Errore controllo job orfani');
      }
      await fetchEngines();
      notify.success(
        data.repaired > 0
          ? `Controllati ${data.checked} attempt in coda: riparati ${data.repaired} job orfani (job BullMQ mancante, es. perso su riavvio Redis). Il motore riprenderà a processarli.`
          : `Controllati ${data.checked} attempt in coda: nessun job orfano trovato.`,
      );
    } catch (err) {
      setEnginesError(`Errore: ${errorMessage(err)}`);
    } finally {
      setLoadingEngines(false);
    }
  };

  const handleViewEngineJobs = async (channel: string, status: 'active' | 'waiting' | 'failed' = engineJobsStatus) => {
    // Riapre sullo stesso canale con lo status scelto (toggle "In corso"/"In
    // attesa"/"Falliti") — mai un default fisso "failed": prima era l'unico
    // stato visibile, impossibile vedere "cosa sta inviando adesso".
    const closing = engineJobsChannel === channel && engineJobsStatus === status;
    if (closing) {
      setEngineJobsChannel(null);
      return;
    }
    setEngineJobsChannel(channel);
    setEngineJobsStatus(status);
    setExpandedJobLogs(null);
    const res = await apiFetch(`/engines/${channel.toLowerCase()}/jobs?status=${status}&limit=50`);
    const data = await res.json();
    setEngineJobs(data.jobs || []);
  };

  const handleViewJobLogs = async (channel: string, jobId: string) => {
    if (expandedJobLogs?.jobId === jobId) {
      setExpandedJobLogs(null);
      return;
    }
    setLoadingJobLogs(true);
    try {
      const res = await apiFetch(`/engines/${channel.toLowerCase()}/jobs/${jobId}/logs`);
      const data = await res.json();
      setExpandedJobLogs({ jobId, logs: data.logs || [] });
    } finally {
      setLoadingJobLogs(false);
    }
  };

  // Ingresso nella scheda: motori e salute code POSTAL/Poste, poi polling 5s
  // della sola salute coda finché la scheda resta aperta.
  useEffect(() => {
    if (!token) return;
    fetchEngines();
    fetchPostalQueueHealth();
    const timer = setInterval(() => {
      fetchPostalQueueHealth();
    }, 5000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch* non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger è la sessione
  }, [token]);

  return (
    <div>
      <div className="d-flex justify-content-between align-items-center mb-4">
        <p className="text-muted small mb-0">Stato in tempo reale delle code BullMQ. Puoi mettere in pausa o riprendere ogni motore individualmente.</p>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-2"
          onClick={fetchEngines}
          disabled={loadingEngines}
        >
          <RefreshCw className={loadingEngines ? 'icon-spin' : ''} />
          Aggiorna
        </button>
      </div>

      {enginesError && (
        <div className="alert alert-danger d-flex align-items-center gap-2">
          <AlertTriangle />
          {enginesError}
        </div>
      )}

      {loadingEngines && engines.length === 0 ? (
        <div className="d-flex flex-column gap-3" role="status" aria-label="Caricamento stato motori">
          {[0, 1, 2].map((i) => (
            <div key={i} className="card shadow-sm"><div className="card-body d-flex align-items-center gap-3">
              <span className="sk" style={{ width: 36, height: 28 }} />
              <span className="sk" style={{ width: '30%', height: 16 }} />
              <span className="sk ms-auto" style={{ width: 90, height: 20, borderRadius: 10 }} />
            </div></div>
          ))}
        </div>
      ) : (
        <div className="d-flex flex-column gap-3">
          {engines.map((eng) => {
            const engMeta = getChannelMeta(eng.channel);
            const EngIcon = engMeta.icon;
            const total = (eng.counts?.waiting ?? 0) + (eng.counts?.active ?? 0) + (eng.counts?.delayed ?? 0);
            const failed = eng.counts?.failed ?? 0;
            const completed = eng.counts?.completed ?? 0;

            return (
              <React.Fragment key={eng.channel}>
              <div className={`card border shadow-sm ${eng.paused ? 'border-warning' : failed > 0 ? 'border-danger' : 'border-light'}`}>
                <div className="card-body p-3">
                  <div className="d-flex justify-content-between align-items-start flex-wrap gap-2">
                    <div className="d-flex align-items-center gap-3">
                      <div
                        className={`d-flex align-items-center justify-content-center rounded ${eng.paused ? 'bg-warning' : engMeta.logoUrl ? `bo-logo-plate${engMeta.key === 'SEND' ? ' is-send' : ''}` : ''}`}
                        style={{
                          width: 44, height: 44, flexShrink: 0,
                          background: eng.paused || engMeta.logoUrl ? undefined : engMeta.color,
                          border: engMeta.logoUrl && !eng.paused ? `2px solid ${engMeta.color}` : undefined,
                        }}
                      >
                        {engMeta.logoUrl ? (
                          <img
                            src={engMeta.logoUrl}
                            alt={engMeta.label}
                            style={{ maxWidth: 36, maxHeight: 28, width: 'auto', height: 'auto', objectFit: 'contain', display: 'block' }}
                          />
                        ) : (
                          <EngIcon size={22} className="text-white" />
                        )}
                      </div>
                      <div>
                        <div className="fw-bold text-dark">{engMeta.label}</div>
                        <div className="text-muted small">{eng.queueName}</div>
                      </div>
                    </div>

                    <div className="d-flex align-items-center gap-3">
                      <div className="d-flex gap-3 text-center">
                        <div>
                          <div className="fw-bold text-primary">{eng.counts?.waiting ?? 0}</div>
                          <div className="text-muted" style={{ fontSize: '0.7rem' }}>In Attesa</div>
                        </div>
                        <div>
                          <div className="fw-bold text-info">{eng.counts?.active ?? 0}</div>
                          <div className="text-muted" style={{ fontSize: '0.7rem' }}>Attivi</div>
                        </div>
                        <div>
                          <div className="fw-bold text-secondary">{eng.counts?.delayed ?? 0}</div>
                          <div className="text-muted" style={{ fontSize: '0.7rem' }}>In Ritardo</div>
                        </div>
                        <div>
                          <div className="fw-bold text-success">{completed}</div>
                          <div className="text-muted" style={{ fontSize: '0.7rem' }}>Completati</div>
                        </div>
                        <div>
                          <div className={`fw-bold ${failed > 0 ? 'text-danger' : 'text-muted'}`}>{failed}</div>
                          <div className="text-muted" style={{ fontSize: '0.7rem' }}>Falliti</div>
                        </div>
                      </div>

                      <div>
                        {eng.pausable === false ? (
                          <span className={`badge ${total > 0 ? 'bg-primary' : 'bg-secondary'}`}>
                            {total > 0 ? <><Loader2 className="icon-spin me-1" />Attivo ({total})</> : <><Check className="me-1" />Idle</>}
                          </span>
                        ) : eng.paused ? (
                          <div className="d-flex flex-column align-items-center gap-1">
                            <span className="badge bg-warning text-dark mb-1"><Pause className="me-1" />In Pausa</span>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-success d-flex align-items-center gap-1"
                              onClick={() => handleEngineAction(eng.channel, 'resume')}
                              disabled={loadingEngines}
                            >
                              <Play /> Riprendi
                            </button>
                          </div>
                        ) : (
                          <div className="d-flex flex-column align-items-center gap-1">
                            <span className={`badge ${total > 0 ? 'bg-primary' : 'bg-secondary'} mb-1`}>
                              {total > 0 ? <><Loader2 className="icon-spin me-1" />Attivo ({total})</> : <><Check className="me-1" />Idle</>}
                            </span>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-warning d-flex align-items-center gap-1"
                              onClick={() => handleEngineAction(eng.channel, 'pause')}
                              disabled={loadingEngines}
                            >
                              <Pause /> Pausa
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {eng.pausable !== false && (
                  <div className="mt-2">
                    <div className="btn-group" role="group">
                      <button
                        type="button"
                        className={`btn btn-sm ${engineJobsChannel === eng.channel && engineJobsStatus === 'active' ? 'btn-primary' : 'btn-outline-secondary'}`}
                        onClick={() => handleViewEngineJobs(eng.channel, 'active')}
                      >
                        <List className="me-1" />In corso
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${engineJobsChannel === eng.channel && engineJobsStatus === 'waiting' ? 'btn-primary' : 'btn-outline-secondary'}`}
                        onClick={() => handleViewEngineJobs(eng.channel, 'waiting')}
                      >
                        In attesa
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${engineJobsChannel === eng.channel && engineJobsStatus === 'failed' ? 'btn-primary' : 'btn-outline-secondary'}`}
                        onClick={() => handleViewEngineJobs(eng.channel, 'failed')}
                      >
                        Falliti
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary"
                        onClick={() => handleReconcileOrphans(eng.channel)}
                        disabled={loadingEngines}
                        title="Ripara attempt rimasti in coda il cui job BullMQ è andato perso (es. Redis riavviato) — ri-accoda i job mancanti"
                      >
                        <Search className="me-1" size={14} />Job orfani
                      </button>
                    </div>
                    {engineJobsChannel === eng.channel && (
                      <div className="table-responsive">
                        <table className="table table-sm mt-2">
                          <thead><tr><th>Data</th><th>Job</th><th>Campagna</th><th>Destinatario</th><th>Tentativi</th><th>Motivo</th><th>Log</th></tr></thead>
                          <tbody>
                            {engineJobs.map(j => (
                              <React.Fragment key={j.jobId}>
                                <tr>
                                  <td className="small text-nowrap">{new Date(j.finishedOn ?? j.timestamp).toLocaleString('it-IT')}</td>
                                  <td className="font-monospace small">{j.jobId}</td>
                                  <td className="small">{j.campaignName ?? <span className="text-muted fst-italic">campagna eliminata</span>}</td>
                                  <td className="font-monospace small">{j.recipientId}</td>
                                  <td>{j.attemptsMade}</td>
                                  <td className="small text-danger">{j.failedReason || '—'}</td>
                                  <td>
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-outline-secondary"
                                      onClick={() => handleViewJobLogs(eng.channel, j.jobId)}
                                      disabled={loadingJobLogs}
                                    >
                                      {expandedJobLogs?.jobId === j.jobId ? 'Nascondi' : 'Vedi log'}
                                    </button>
                                  </td>
                                </tr>
                                {expandedJobLogs?.jobId === j.jobId && (
                                  <tr>
                                    <td colSpan={7}>
                                      {expandedJobLogs.logs.length === 0 ? (
                                        <div className="text-muted small">Nessun log registrato per questo job.</div>
                                      ) : (
                                        <pre className="small bg-light border rounded p-2 mb-0" style={{ whiteSpace: 'pre-wrap', maxHeight: '300px', overflowY: 'auto' }}>
                                          {expandedJobLogs.logs.join('\n')}
                                        </pre>
                                      )}
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            ))}
                            {engineJobs.length === 0 && <tr><td colSpan={7} className="text-center text-muted">Nessun job</td></tr>}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                  )}
                </div>
              </div>
                {eng.channel === 'POSTAL' && postalQueueHealth && (() => {
                  const isStale = (postalQueueHealth.oldestCandidateAgeMinutes ?? 0) > 15;
                  return (
                    <div className={`card border shadow-sm ${isStale ? 'border-danger' : 'border-light'}`}>
                      <div className="card-body p-3">
                        <div className="d-flex align-items-center gap-3 mb-2">
                          <div
                            className="d-flex align-items-center justify-content-center rounded"
                            style={{ width: 44, height: 44, flexShrink: 0, background: isStale ? 'var(--bo-surface)' : 'var(--bo-data-grey)', border: isStale ? '2px solid var(--bo-data-red)' : undefined }}
                          >
                            <Clock size={22} className={isStale ? 'text-danger' : 'text-white'} />
                          </div>
                          <div>
                            <div className="fw-bold text-dark">Verifica Stato POSTAL</div>
                            <div className="text-muted small">Interrogazione periodica GlobalCom per lo stato di consegna (demone schedulato)</div>
                          </div>
                          {isStale && (
                            <span className="badge bg-danger-subtle text-danger border border-danger-subtle ms-auto">
                              <AlertTriangle className="me-1" size={14} />In ritardo
                            </span>
                          )}
                        </div>
                        <div className="d-flex gap-3 text-center">
                          <div>
                            <div className="fw-bold text-primary">{postalQueueHealth.candidatesCount}</div>
                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>In coda</div>
                          </div>
                          <div>
                            <div className={`fw-bold ${isStale ? 'text-danger' : 'text-muted'}`}>
                              {postalQueueHealth.oldestCandidateAgeMinutes === null
                                ? '—'
                                : postalQueueHealth.oldestCandidateAgeMinutes >= 60
                                  ? `${Math.floor(postalQueueHealth.oldestCandidateAgeMinutes / 60)}h ${postalQueueHealth.oldestCandidateAgeMinutes % 60}m`
                                  : `${postalQueueHealth.oldestCandidateAgeMinutes} min`}
                            </div>
                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>Più vecchio in attesa da</div>
                          </div>
                          <div>
                            <div className="fw-bold text-success">{postalQueueHealth.verifiedCount}</div>
                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>Verificato</div>
                          </div>
                          <div>
                            <div className={`fw-bold ${postalQueueHealth.errorCount > 0 ? 'text-danger' : 'text-muted'}`}>{postalQueueHealth.errorCount}</div>
                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>Errore</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}
                {eng.channel === 'POSTAL' && posteQueueHealth && (() => {
                  const h = posteQueueHealth;
                  const paused = !!h.blockedUntil;
                  const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
                  const status = !h.enabled ? 'Disattivata in Impostazioni'
                    : paused ? `Poste limita le richieste: ripresa alle ${hhmm(h.blockedUntil!)}`
                    : h.processing ? `In corso: un controllo ogni ${h.intervalSeconds} secondi circa`
                    : 'In attesa del prossimo giro (ogni 5 minuti)';
                  return (
                    <div className={`card border shadow-sm ${paused ? 'border-warning' : 'border-light'}`}>
                      <div className="card-body p-3">
                        <div className="d-flex align-items-center gap-3 mb-2">
                          <div className="d-flex align-items-center justify-content-center rounded" style={{ width: 44, height: 44, flexShrink: 0, background: paused ? 'var(--bo-surface)' : 'var(--bo-tone-gold)', border: paused ? '2px solid var(--bo-tone-amber)' : undefined }}>
                            <Truck size={22} className={paused ? 'text-warning' : 'text-white'} />
                          </div>
                          <div>
                            <div className="fw-bold text-dark">Verifica su Poste</div>
                            <div className="text-muted small">{status}{h.activeCampaignRuns > 0 ? ` — ${h.activeCampaignRuns} ${h.activeCampaignRuns === 1 ? 'campagna' : 'campagne'} in verifica manuale` : ''}</div>
                          </div>
                          {paused && (
                            <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle ms-auto">
                              <Clock className="me-1" size={14} />In pausa
                            </span>
                          )}
                        </div>
                        <div className="d-flex flex-wrap gap-3 text-center">
                          <div>
                            <div className="fw-bold text-primary">{h.dueNow.toLocaleString('it-IT')}</div>
                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>Da controllare adesso</div>
                          </div>
                          <div>
                            <div className="fw-bold text-dark">{h.pending.toLocaleString('it-IT')}</div>
                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>In verifica</div>
                          </div>
                          <div>
                            <div className="fw-bold text-success">{h.delivered.toLocaleString('it-IT')}</div>
                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>Consegnate</div>
                          </div>
                          <div>
                            <div className="fw-bold text-warning-emphasis">{h.returned.toLocaleString('it-IT')}</div>
                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>Restituite</div>
                          </div>
                          <div>
                            <div className="fw-bold text-muted">{h.gaveUp.toLocaleString('it-IT')}</div>
                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>Concluse (90 giorni)</div>
                          </div>
                          <div>
                            <div className="fw-bold text-muted">{h.lastTickAt ? hhmm(h.lastTickAt) : '—'}</div>
                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>Ultimo giro{h.lastTickAt ? ` (${h.lastTickChecks} controlli)` : ''}</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </React.Fragment>
            );
          })}

          {sendStageCounts && (() => {
              const sendMeta = getChannelMeta('SEND');
              return (
                <div className="card border shadow-sm border-light">
                  <div className="card-body p-3">
                    <div className="d-flex align-items-center gap-3 mb-2">
                      <div
                        className="d-flex align-items-center justify-content-center rounded bo-logo-plate is-send"
                        style={{ width: 44, height: 44, flexShrink: 0, border: `2px solid ${sendMeta.color}` }}
                      >
                        <img
                          src={sendMeta.logoUrl}
                          alt={sendMeta.label}
                          style={{ maxWidth: 36, maxHeight: 28, width: 'auto', height: 'auto', objectFit: 'contain', display: 'block' }}
                        />
                      </div>
                      <div>
                        <div className="fw-bold text-dark">{sendMeta.label}</div>
                        <div className="text-muted small">Trasmissione notifiche alla piattaforma SEND — Notifiche Digitali (demone schedulato)</div>
                      </div>
                    </div>
                <div className="d-flex gap-3 text-center">
                  <div>
                    <div className="fw-bold text-info">{sendStageCounts.protocollato}</div>
                    <div className="text-muted" style={{ fontSize: '0.7rem' }}>Protocollato (da inviare)</div>
                  </div>
                  <div>
                    <div className="fw-bold text-success">{sendStageCounts.inviato}</div>
                    <div className="text-muted" style={{ fontSize: '0.7rem' }}>Inviato</div>
                  </div>
                  <div>
                    <div className={`fw-bold ${sendStageCounts.fallito > 0 ? 'text-danger' : 'text-muted'}`}>{sendStageCounts.fallito}</div>
                    <div className="text-muted" style={{ fontSize: '0.7rem' }}>Fallito</div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
        </div>
      )}
    </div>
  );
}
