import { useEffect } from 'react';
import { FileSpreadsheet, History, Loader2, Play, Plus, RotateCcw, Trash2, UserCheck, XCircle } from 'lucide-react';
import { ADMIN_API_BASE } from '../api';
import { useApp } from '../app-context';
import { uploadFileInChunks } from '../chunked-upload';
import { SearchableSelect } from '../components/SearchableSelect';
import { ActionButton } from '../components/ui/ActionButton';
import { ConfirmButton } from '../components/ui/ConfirmButton';
import { ActionError, rethrowAction } from '../action-error';
import { errorMessage } from '../error-message';
import { StatusBadge } from '../ui/badges';

/**
 * Verifica Domicili Digitali. Tracciato, job aperto e storico vivono in
 * `domicileVerif` (store in App: il polling del job prosegue anche fuori
 * vista). Storico e opzioni ANPR si ricaricano a ogni ingresso nella vista e
 * al clic sulla voce di menu già attiva (`sameRouteClick`).
 */
export function VerificaDomiciliView() {
  const { token, role, apiFetch, sameRouteClick, config, domicileVerif } = useApp();
  const { ioServices } = config;
  const {
    domicileVerifFile, setDomicileVerifFile, domicileVerifHasHeaders, setDomicileVerifHasHeaders,
    domicileVerifHeaders, setDomicileVerifHeaders, domicileVerifCfColumn, setDomicileVerifCfColumn,
    domicileVerifServiceId, setDomicileVerifServiceId, domicileVerifJobId, setDomicileVerifJobId,
    domicileVerifStatus, setDomicileVerifStatus, domicileVerifSubmitting, setDomicileVerifSubmitting,
    domicileVerifSkipping, setDomicileVerifSkipping, domicileVerifOptions, domicileVerifAnprId,
    setDomicileVerifAnprId, domicileVerifAnprVita, setDomicileVerifAnprVita, domicileVerifSubmitError,
    setDomicileVerifSubmitError, domicileVerifJobs, domicileVerifJobsLoading,
    fetchDomicileVerifOptions, fetchDomicileVerifJobs,
  } = domicileVerif;

  // Storico job e opzioni ANPR a ogni ingresso nella vista (menu, indirizzo
  // diretto, Ctrl+clic, Indietro dopo reload) e al clic sulla voce già attiva.
  useEffect(() => {
    if (token) { fetchDomicileVerifJobs(); fetchDomicileVerifOptions(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch* dello store: identità nuova a ogni render di App; il trigger sono sessione, ingresso e clic sulla voce attiva
  }, [token, sameRouteClick]);

  const parseDomicileVerifHeaders = (file: File, hasHeaders: boolean) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return;
      const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
      if (lines.length === 0) { setDomicileVerifHeaders([]); return; }
      const parseCsvLineLocal = (line: string) => {
        const result: string[] = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const char = line[i];
          if (char === '"') inQuotes = !inQuotes;
          else if ((char === ',' || char === ';') && !inQuotes) { result.push(current.trim()); current = ''; }
          else current += char;
        }
        result.push(current.trim());
        return result.map(col => col.replace(/^"(.*)"$/, '$1'));
      };
      const firstLineCols = parseCsvLineLocal(lines[0]);
      const headers = hasHeaders ? firstLineCols : firstLineCols.map((_, idx) => `Colonna ${idx + 1}`);
      setDomicileVerifHeaders(headers);
      const guessed = headers.find(h => ['codicefiscale', 'cf'].includes(h.toLowerCase().replace(/[\s_-]/g, '')));
      setDomicileVerifCfColumn(guessed || '');
    };
    reader.readAsText(file);
  };

  const handleDomicileVerifFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDomicileVerifFile(file);
    setDomicileVerifJobId(null);
    setDomicileVerifStatus(null);
    setDomicileVerifSubmitError(null);
    parseDomicileVerifHeaders(file, domicileVerifHasHeaders);
  };

  const handleDomicileVerifSubmit = async () => {
    if (!domicileVerifFile || !domicileVerifCfColumn || !domicileVerifServiceId) return;
    setDomicileVerifSubmitting(true);
    setDomicileVerifSubmitError(null);
    try {
      const data = await uploadFileInChunks<{ jobId: string }>(
        `${ADMIN_API_BASE}/domicile-verification/verify/upload`,
        token!,
        domicileVerifFile,
        domicileVerifFile.name,
        () => {},
        undefined,
        {
          hasHeaders: domicileVerifHasHeaders,
          cfColumn: domicileVerifCfColumn,
          ioServiceId: domicileVerifServiceId,
          anprId: domicileVerifOptions.anprIdAvailable && domicileVerifAnprId,
          anprVita: domicileVerifOptions.anprVitaAvailable && domicileVerifAnprVita,
        },
      );
      if (data.blocked) {
        setDomicileVerifSubmitError(data.message || 'Richiesta bloccata');
        return;
      }
      setDomicileVerifJobId(data.jobId);
      setDomicileVerifStatus({
        status: 'queued', totalRows: 0, cfFisicoTotal: 0, pivaTotal: 0,
        inadBatchesTotal: 0, inadBatchesDone: 0, inadFoundCount: 0,
        appIoDone: false, appIoProcessedRows: 0, appIoPresentCount: 0,
        registroImpreseTotal: 0, registroImpreseDone: 0, registroImpreseFoundCount: 0, registroImpreseCeasedCount: 0,
        errorMessage: null,
      });
      fetchDomicileVerifJobs();
    } catch (err) {
      setDomicileVerifSubmitError(errorMessage(err, 'Errore di connessione'));
    } finally {
      setDomicileVerifSubmitting(false);
    }
  };

  const handleDomicileVerifOpenJob = async (jobId: string) => {
    setDomicileVerifJobId(jobId);
    setDomicileVerifSubmitError(null);
    try {
      const res = await apiFetch(`/domicile-verification/jobs/${jobId}`);
      const data = await res.json();
      setDomicileVerifStatus(data);
    } catch (err) {
      setDomicileVerifSubmitError(errorMessage(err, 'Errore nel recupero dello stato del job'));
    }
  };

  const handleDomicileVerifDownload = async (variant: 'assenti' | 'app-io' | 'inad' | 'registro-imprese' | 'aggregato') => {
    if (!domicileVerifJobId) return;
    try {
      const res = await apiFetch(`/domicile-verification/jobs/${domicileVerifJobId}/${variant}.csv`);
      if (!res.ok) throw new ActionError('Errore durante il download');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `verifica_domicili_${variant}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      rethrowAction(err, 'Errore durante il download');
    }
  };

  const handleDomicileVerifSkipInad = async () => {
    if (!domicileVerifJobId) return;
    setDomicileVerifSkipping(true);
    try {
      const res = await apiFetch(`/domicile-verification/jobs/${domicileVerifJobId}/skip-inad`, { method: 'POST' });
      if (!res.ok) throw new ActionError('Errore durante lo skip della verifica INAD');
      await handleDomicileVerifOpenJob(domicileVerifJobId);
    } catch (err) {
      rethrowAction(err, 'Errore durante lo skip della verifica INAD');
    } finally {
      setDomicileVerifSkipping(false);
    }
  };

  const handleDomicileVerifCancel = async () => {
    if (!domicileVerifJobId) return;
    setDomicileVerifSkipping(true);
    try {
      const res = await apiFetch(`/domicile-verification/jobs/${domicileVerifJobId}/cancel`, { method: 'POST' });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new ActionError(data?.message || 'Errore durante l\'annullamento');
      }
      await handleDomicileVerifOpenJob(domicileVerifJobId);
      fetchDomicileVerifJobs();
    } catch (err) {
      rethrowAction(err, 'Errore durante l\'annullamento');
    } finally {
      setDomicileVerifSkipping(false);
    }
  };

  const handleDomicileVerifSkipAnpr = async () => {
    if (!domicileVerifJobId) return;
    setDomicileVerifSkipping(true);
    try {
      const res = await apiFetch(`/domicile-verification/jobs/${domicileVerifJobId}/skip-anpr`, { method: 'POST' });
      if (!res.ok) throw new ActionError('Errore durante lo skip della verifica ANPR');
      await handleDomicileVerifOpenJob(domicileVerifJobId);
    } catch (err) {
      rethrowAction(err, 'Errore durante lo skip della verifica ANPR');
    } finally {
      setDomicileVerifSkipping(false);
    }
  };

  const handleDomicileVerifReset = () => {
    setDomicileVerifFile(null);
    setDomicileVerifHeaders([]);
    setDomicileVerifCfColumn('');
    setDomicileVerifJobId(null);
    setDomicileVerifStatus(null);
    setDomicileVerifSubmitError(null);
  };

  const handleDomicileVerifDelete = async (jobId: string) => {
    try {
      const res = await apiFetch(`/domicile-verification/jobs/${jobId}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new ActionError(data?.message || 'Errore durante l\'eliminazione');
      }
      if (jobId === domicileVerifJobId) handleDomicileVerifReset();
      fetchDomicileVerifJobs();
    } catch (err) {
      rethrowAction(err, 'Errore durante l\'eliminazione');
    }
  };

  return (
    <div style={{ maxWidth: '900px', margin: '0 auto' }}>
      <h3 className="h5 fw-bold text-dark mb-3">
        <UserCheck className="me-2" size={16} />Verifica Domicili Digitali
      </h3>

      <div className="card shadow-sm p-4 mb-4">
        <p className="small text-muted mb-3">
          Carica un CSV con un elenco di codici fiscali e/o partite IVA: la verifica gira in background (può richiedere diversi minuti su elenchi ampi — INAD batcha fino a 10 minuti) e resta in coda fino a 7 giorni, ritrovabile dallo storico qui sotto anche dopo aver chiuso la pagina. Verifica CF fisici su INAD e App IO; Registro Imprese subito per le Partite IVA e come fallback sui CF fisici che INAD non trova. Codici fiscali e partite IVA con carattere di controllo errato non vengono interrogati: l'errore compare nella colonna "errori" del report aggregato. Per una verifica puntuale su un singolo codice fiscale, usa "Verifica Anagrafica" nel menu.
        </p>

        {!domicileVerifJobId && (
          <>
            <div className="mb-3">
              <label className="form-label small fw-bold">Servizio App IO da usare per la verifica</label>
              <SearchableSelect
                className="form-select form-select-sm"
                value={domicileVerifServiceId}
                onChange={setDomicileVerifServiceId}
                placeholder="-- Seleziona Servizio App IO --"
                options={ioServices.map(s => ({ value: s.id, label: s.nome, isDefault: s.isDefault }))}
              />
              <div className="form-text small text-muted">
                Richiesto anche per un CSV di sole Partite IVA (App IO non verrà comunque interrogato su quelle righe).
              </div>
            </div>

            <div className="mb-3">
              <div className="form-check form-check-inline">
                <input className="form-check-input" type="checkbox" id="domicileVerifHasHeaders" checked={domicileVerifHasHeaders}
                  onChange={e => {
                    setDomicileVerifHasHeaders(e.target.checked);
                    if (domicileVerifFile) parseDomicileVerifHeaders(domicileVerifFile, e.target.checked);
                  }} />
                <label className="form-check-label small" htmlFor="domicileVerifHasHeaders">Il file ha una riga di intestazione</label>
              </div>
            </div>

            <div className="mb-3">
              <label className="form-label small fw-bold">File CSV</label>
              <input type="file" accept=".csv" className="form-control form-control-sm" onChange={handleDomicileVerifFileChange} />
            </div>

            {domicileVerifHeaders.length > 0 && (
              <div className="mb-3">
                <label className="form-label small fw-bold">Colonna Codice Fiscale / Partita IVA</label>
                <select className="form-select form-select-sm" value={domicileVerifCfColumn} onChange={e => setDomicileVerifCfColumn(e.target.value)}>
                  <option value="">— seleziona —</option>
                  {domicileVerifHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
              </div>
            )}

            {(domicileVerifOptions.anprIdAvailable || domicileVerifOptions.anprVitaAvailable) && (
              <div className="mb-3">
                <label className="form-label small fw-bold d-block">Verifiche ANPR facoltative</label>
                {domicileVerifOptions.anprIdAvailable && (
                  <div className="form-check">
                    <input className="form-check-input" type="checkbox" id="domicileVerifAnprId"
                      checked={domicileVerifAnprId || (domicileVerifOptions.anprVitaAvailable && domicileVerifAnprVita)}
                      disabled={domicileVerifOptions.anprVitaAvailable && domicileVerifAnprVita}
                      onChange={e => setDomicileVerifAnprId(e.target.checked)} />
                    <label className="form-check-label small" htmlFor="domicileVerifAnprId">Verifica che i codici fiscali siano presenti in ANPR</label>
                  </div>
                )}
                {domicileVerifOptions.anprVitaAvailable && (
                  <div className="form-check">
                    <input className="form-check-input" type="checkbox" id="domicileVerifAnprVita" checked={domicileVerifAnprVita}
                      onChange={e => setDomicileVerifAnprVita(e.target.checked)} />
                    <label className="form-check-label small" htmlFor="domicileVerifAnprVita">Verifica esistenza in vita (segnala anche i codici fiscali non presenti in ANPR)</label>
                  </div>
                )}
                <div className="form-text small text-muted">
                  Elaborazione massiva ANPR: può richiedere fino a 3 giorni, il risultato è disponibile solo al termine. Riguarda solo i codici fiscali di persone fisiche.
                </div>
              </div>
            )}

            {domicileVerifSubmitError && (
              <div className="alert alert-danger small">{domicileVerifSubmitError}</div>
            )}

            <button
              className="btn btn-primary btn-sm"
              type="button"
              onClick={handleDomicileVerifSubmit}
              disabled={domicileVerifSubmitting || !domicileVerifFile || !domicileVerifCfColumn || !domicileVerifServiceId}
            >
              {domicileVerifSubmitting ? (
                <><Loader2 className="icon-spin me-1" size={16} />Avvio...</>
              ) : (
                <><Play className="me-1" size={16} />Avvia verifica</>
              )}
            </button>
          </>
        )}

        {domicileVerifJobId && domicileVerifStatus && (
          <div>
            {domicileVerifStatus.status !== 'failed' && domicileVerifStatus.status !== 'cancelled' && domicileVerifStatus.errorMessage && (
              <div className="alert alert-warning small">Attenzione: {domicileVerifStatus.errorMessage}</div>
            )}

            {(domicileVerifStatus.status === 'queued' || domicileVerifStatus.status === 'processing') && (
              <div className="mb-3">
                <p className="small text-muted mb-2">
                  {domicileVerifStatus.totalRows} righe totali — {domicileVerifStatus.cfFisicoTotal} CF fisici, {domicileVerifStatus.pivaTotal} Partite IVA.
                </p>
                {domicileVerifStatus.cfFisicoTotal > 0 && (
                  <>
                    <p className="small text-muted mb-1">INAD: {domicileVerifStatus.inadBatchesDone} / {domicileVerifStatus.inadBatchesTotal || '…'} batch completati</p>
                    <div className="progress mb-2" style={{ height: '8px' }}>
                      <div className="progress-bar" style={{ width: domicileVerifStatus.inadBatchesTotal > 0 ? `${Math.round((domicileVerifStatus.inadBatchesDone / domicileVerifStatus.inadBatchesTotal) * 100)}%` : '5%' }} />
                    </div>
                    <p className="small text-muted mb-1">App IO: {domicileVerifStatus.appIoProcessedRows} / {domicileVerifStatus.cfFisicoTotal} CF verificati</p>
                    <div className="progress mb-2" style={{ height: '8px' }}>
                      <div className="progress-bar" style={{ width: domicileVerifStatus.cfFisicoTotal > 0 ? `${Math.round((domicileVerifStatus.appIoProcessedRows / domicileVerifStatus.cfFisicoTotal) * 100)}%` : '5%' }} />
                    </div>
                  </>
                )}
                {domicileVerifStatus.registroImpreseTotal > 0 && (
                  <>
                    <p className="small text-muted mb-1">Registro Imprese: {domicileVerifStatus.registroImpreseDone} / {domicileVerifStatus.registroImpreseTotal} verificate</p>
                    <div className="progress mb-2" style={{ height: '8px' }}>
                      <div className="progress-bar" style={{ width: `${Math.round((domicileVerifStatus.registroImpreseDone / domicileVerifStatus.registroImpreseTotal) * 100)}%` }} />
                    </div>
                  </>
                )}
                {(domicileVerifStatus.anprRequestsTotal ?? 0) > 0 && (
                  <>
                    <p className="small text-muted mb-1">
                      ANPR ({domicileVerifStatus.anprVitaRequested ? 'esistenza in vita' : 'presenza in ANPR'}): {domicileVerifStatus.anprRequestsDone ?? 0} / {domicileVerifStatus.anprRequestsTotal} elaborazioni concluse — può richiedere fino a 3 giorni
                    </p>
                    <div className="progress mb-2" style={{ height: '8px' }}>
                      <div className="progress-bar" style={{ width: `${Math.max(5, Math.round(((domicileVerifStatus.anprRequestsDone ?? 0) / (domicileVerifStatus.anprRequestsTotal ?? 1)) * 100))}%` }} />
                    </div>
                  </>
                )}
                <ConfirmButton
                  className="btn btn-sm btn-danger mt-1 me-2"
                  disabled={domicileVerifSkipping}
                  confirmLabel="Confermi l'annullo?"
                  warning={'Annullare questa verifica? Le interrogazioni ancora in coda vengono fermate e non verrà prodotto nessun risultato. L\'operazione non si può annullare.'}
                  onConfirm={handleDomicileVerifCancel}
                >
                  <XCircle className="me-1" size={14} />Annulla verifica
                </ConfirmButton>
                {(domicileVerifStatus.anprRequestsDone ?? 0) < (domicileVerifStatus.anprRequestsTotal ?? 0) && (
                  <ConfirmButton
                    className="btn btn-sm btn-outline-danger mt-1 me-2"
                    disabled={domicileVerifSkipping}
                    confirmLabel="Confermi l'abbandono?"
                    warning={'Abbandonare la verifica ANPR ancora in corso? I codici fiscali non ancora verificati non avranno l\'esito ANPR nel report — le altre verifiche proseguono normalmente.'}
                    onConfirm={handleDomicileVerifSkipAnpr}
                  >
                    {domicileVerifSkipping ? 'Salto in corso…' : 'Salta verifica ANPR'}
                  </ConfirmButton>
                )}
                {domicileVerifStatus.cfFisicoTotal > 0 && domicileVerifStatus.inadBatchesDone < domicileVerifStatus.inadBatchesTotal && (
                  <ConfirmButton
                    className="btn btn-sm btn-outline-danger mt-1"
                    disabled={domicileVerifSkipping}
                    confirmLabel="Confermi l'abbandono?"
                    warning={'Abbandonare la verifica INAD per i codici fiscali ancora in coda? Verranno trattati come "non trovati" — App IO e Registro Imprese proseguono normalmente.'}
                    onConfirm={handleDomicileVerifSkipInad}
                  >
                    {domicileVerifSkipping ? 'Salto in corso…' : 'Salta verifica INAD'}
                  </ConfirmButton>
                )}
              </div>
            )}

            {domicileVerifStatus.status === 'done' && (
              <>
                <div className="alert alert-success small">
                  Verifica completata: <strong>{domicileVerifStatus.inadFoundCount}</strong> trovati su INAD, <strong>{domicileVerifStatus.appIoPresentCount}</strong> presenti su App IO, <strong>{domicileVerifStatus.registroImpreseFoundCount}</strong> trovati su Registro Imprese{(domicileVerifStatus.registroImpreseCeasedCount ?? 0) > 0 && <> (di cui <strong>{domicileVerifStatus.registroImpreseCeasedCount}</strong> partite IVA di imprese cessate)</>}.
                  {domicileVerifStatus.anprIdRequested && (
                    <> ANPR: <strong>{domicileVerifStatus.anprNotFoundCount ?? 0}</strong> codici fiscali non presenti{domicileVerifStatus.anprVitaRequested && <>, <strong>{domicileVerifStatus.anprDeceasedCount ?? 0}</strong> soggetti deceduti</>}.</>
                  )}
                  {' '}L'aggregato è il file caricato con in più le colonne domicilio_digitale, app_io ed errori.
                </div>
                <div className="d-flex gap-2 mb-3 flex-wrap">
                  <ActionButton className="btn btn-sm btn-outline-primary" onAction={() => handleDomicileVerifDownload('aggregato')}>
                    <FileSpreadsheet className="me-1" size={16} />Scarica aggregato
                  </ActionButton>
                  <ActionButton className="btn btn-sm btn-outline-secondary" onAction={() => handleDomicileVerifDownload('assenti')}>
                    <FileSpreadsheet className="me-1" size={16} />Scarica assenti
                  </ActionButton>
                  {domicileVerifStatus.appIoPresentCount > 0 && (
                    <ActionButton className="btn btn-sm btn-outline-success" onAction={() => handleDomicileVerifDownload('app-io')}>
                      <FileSpreadsheet className="me-1" size={16} />Scarica App IO
                    </ActionButton>
                  )}
                  {domicileVerifStatus.inadFoundCount > 0 && (
                    <ActionButton className="btn btn-sm btn-outline-success" onAction={() => handleDomicileVerifDownload('inad')}>
                      <FileSpreadsheet className="me-1" size={16} />Scarica INAD
                    </ActionButton>
                  )}
                  {domicileVerifStatus.registroImpreseFoundCount > 0 && (
                    <ActionButton className="btn btn-sm btn-outline-success" onAction={() => handleDomicileVerifDownload('registro-imprese')}>
                      <FileSpreadsheet className="me-1" size={16} />Scarica Registro Imprese
                    </ActionButton>
                  )}
                </div>
              </>
            )}

            {domicileVerifStatus.status === 'failed' && (
              <div className="alert alert-danger small">
                Verifica fallita: {domicileVerifStatus.errorMessage || 'errore sconosciuto'}
              </div>
            )}

            {domicileVerifStatus.status === 'cancelled' && (
              <div className="alert alert-secondary small">
                {domicileVerifStatus.errorMessage || 'Verifica annullata'}: nessun risultato disponibile.
              </div>
            )}

            {(domicileVerifStatus.status === 'done' || domicileVerifStatus.status === 'failed' || domicileVerifStatus.status === 'cancelled') ? (
              <button className="btn btn-sm btn-outline-primary" onClick={handleDomicileVerifReset}>
                <RotateCcw className="me-1" size={16} />Nuova verifica
              </button>
            ) : (
              // In coda o in corso: si può caricare un'altra verifica, questa
              // continua in background e resta riapribile dallo storico.
              <button
                className="btn btn-sm btn-outline-primary"
                onClick={() => { handleDomicileVerifReset(); fetchDomicileVerifJobs(); }}
                title="Questa verifica continua in background: la ritrovi nello storico qui sotto"
              >
                <Plus className="me-1" size={16} />Accoda un'altra verifica
              </button>
            )}
          </div>
        )}
      </div>

      <div className="card shadow-sm p-4">
        <h4 className="h6 fw-bold text-dark mb-3">
          <History className="me-2" size={16} />Storico verifiche
        </h4>
        {domicileVerifJobsLoading && domicileVerifJobs.length === 0 && (
          <p className="small text-muted mb-0"><Loader2 className="icon-spin me-1" size={14} />Caricamento…</p>
        )}
        {!domicileVerifJobsLoading && domicileVerifJobs.length === 0 && (
          <p className="small text-muted mb-0">Nessuna verifica ancora eseguita.</p>
        )}
        {domicileVerifJobs.length > 0 && (
          <div className="table-responsive">
            <table className="table table-sm">
              <thead>
                <tr>
                  <th>Data</th>
                  {role === 'admin' && <th>Operatore</th>}
                  <th>Stato</th>
                  <th>Righe</th>
                  <th>CF fisici</th>
                  <th>Partite IVA</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {domicileVerifJobs.map(job => (
                  <tr key={job.id}>
                    <td className="small">{new Date(job.createdAt).toLocaleString('it-IT')}</td>
                    {role === 'admin' && <td className="small">{job.createdBy ?? <span className="text-muted">—</span>}</td>}
                    <td><StatusBadge status={job.status} /></td>
                    <td className="small">{job.totalRows}</td>
                    <td className="small">{job.cfFisicoTotal}</td>
                    <td className="small">{job.pivaTotal}</td>
                    <td className="text-nowrap">
                      <button className="btn btn-sm btn-outline-secondary me-1" onClick={() => handleDomicileVerifOpenJob(job.id)}>
                        Apri
                      </button>
                      <ConfirmButton
                        className="btn btn-sm btn-outline-danger"
                        confirmLabel="Confermi l'eliminazione?"
                        warning={'Eliminare questa verifica dallo storico? Il tracciato caricato e i CSV dei risultati verranno cancellati definitivamente.'}
                        onConfirm={() => handleDomicileVerifDelete(job.id)}
                        disabled={job.status === 'processing'}
                        title={job.status === 'processing' ? 'Eliminabile a verifica conclusa' : 'Elimina dallo storico'}
                        aria-label="Elimina dallo storico"
                      >
                        <Trash2 size={14} />
                      </ConfirmButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
