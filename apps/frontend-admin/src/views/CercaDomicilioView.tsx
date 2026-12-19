import { AlertCircle, Check, CheckCircle2, Contact, Copy, Loader2, MapPin, Search, Star, XCircle } from 'lucide-react';
import { IconSwap } from '../components/ui/IconSwap';
import { useCopied } from '../components/ui/use-copied';
import { ApiAuthError } from '../api';
import { useApp } from '../app-context';
import { errorMessage } from '../error-message';
import { formatExternalErrorMessage, isValidCfOrPiva } from '../format';

/** Comune ANPR: alcune risposte usano nomi diversi per la sigla provincia. */
type ComuneProvinciaAlt = { siglaProvincia?: string; provincia?: string };

/**
 * Verifica Anagrafica (Cerca Domicilio): ricerca per codice fiscale, per
 * anagrafica (ANPR C002) e per denominazione d'impresa. Moduli e risultati
 * vivono in `memory.cercaDomicilio` (sopravvivono a Indietro; azzerati da
 * navigate entrando dal menu).
 */
export function CercaDomicilioView() {
  const { apiFetch, memory } = useApp();
  const copied = useCopied();
  const {
    domicilioCf, setDomicilioCf, domicilioValidationError, setDomicilioValidationError, domicilioLoading,
    setDomicilioLoading, domicilioForzaImpresa, setDomicilioForzaImpresa, domicilioResult,
    setDomicilioResult, domicilioAnagraficaOpen, setDomicilioAnagraficaOpen, domicilioAnagraficaForm,
    setDomicilioAnagraficaForm, domicilioAnagraficaLoading, setDomicilioAnagraficaLoading,
    domicilioAnagraficaError, setDomicilioAnagraficaError, domicilioAnagraficaResult,
    setDomicilioAnagraficaResult, domicilioRicercaTipo, setDomicilioRicercaTipo, domicilioImpresaForm,
    setDomicilioImpresaForm, domicilioImpresaLoading, setDomicilioImpresaLoading, domicilioImpresaError,
    setDomicilioImpresaError, domicilioImpresaResult, setDomicilioImpresaResult,
  } = memory.cercaDomicilio;

  const runCercaDomicilio = async (cfOverride?: string, forzaImpresaOverride?: boolean) => {
    const cf = (cfOverride ?? domicilioCf).toUpperCase().trim();
    if (cfOverride !== undefined) setDomicilioCf(cf);
    const forzaImpresa = forzaImpresaOverride ?? domicilioForzaImpresa;
    if (forzaImpresaOverride !== undefined) setDomicilioForzaImpresa(forzaImpresaOverride);
    if (!cf) return;
    if (!isValidCfOrPiva(cf)) {
      setDomicilioValidationError('Formato non valido: Codice Fiscale persona fisica (16 caratteri alfanumerici) o Partita IVA (11 cifre).');
      setDomicilioResult(null);
      return;
    }
    setDomicilioValidationError(null);
    setDomicilioLoading(true);
    setDomicilioResult(null);
    try {
      const res = await apiFetch('/domicilio/cerca', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codiceFiscale: cf, forzaImpresa }),
      });
      const data = await res.json();
      setDomicilioResult(data);
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      const message = errorMessage(err, 'Errore di connessione durante la ricerca');
      setDomicilioResult({
        codiceFiscale: cf,
        inad: { success: false, found: false, message },
        appIo: { success: false, active: false, message },
        anpr: { success: false, found: false, message },
      });
    } finally {
      setDomicilioLoading(false);
    }
  };

  // Ricerca ANPR C002 per anagrafica pura (senza CF) — helper "Non hai il
  // codice fiscale?". Tutti i campi obbligatori (verificato dal vivo, vedi
  // AnprService.getGeneralitaByAnagrafica): nessuna ricerca "parziale".
  const runCercaDomicilioAnagrafica = async () => {
    const f = domicilioAnagraficaForm;
    if (!f.cognome.trim() || !f.nome.trim() || !f.sesso.trim() || !f.dataNascita.trim() || !f.comuneNascita.trim() || !f.motivoRichiesta.trim()) {
      setDomicilioAnagraficaError('Cognome, nome, sesso, data di nascita, comune di nascita e motivo della ricerca sono tutti obbligatori — ANPR non ammette ricerche parziali per anagrafica.');
      setDomicilioAnagraficaResult(null);
      return;
    }
    setDomicilioAnagraficaError(null);
    setDomicilioAnagraficaLoading(true);
    setDomicilioAnagraficaResult(null);
    try {
      const res = await apiFetch('/domicilio/cerca-anagrafica', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cognome: f.cognome.trim(),
          nome: f.nome.trim(),
          sesso: f.sesso.trim(),
          dataNascita: f.dataNascita.trim(),
          comuneNascita: f.comuneNascita.trim(),
          provinciaNascita: f.provinciaNascita.trim() || undefined,
          motivoRichiesta: f.motivoRichiesta.trim(),
        }),
      });
      const data = await res.json();
      setDomicilioAnagraficaResult(data);
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      setDomicilioAnagraficaError(errorMessage(err, 'Errore di connessione durante la ricerca'));
    } finally {
      setDomicilioAnagraficaLoading(false);
    }
  };

  const runCercaDomicilioImpresa = async () => {
    const f = domicilioImpresaForm;
    if (f.denominazione.trim().length < 2) {
      setDomicilioImpresaError('Denominazione: minimo 2 caratteri.');
      setDomicilioImpresaResult(null);
      return;
    }
    setDomicilioImpresaError(null);
    setDomicilioImpresaLoading(true);
    setDomicilioImpresaResult(null);
    try {
      const res = await apiFetch('/domicilio/cerca-denominazione', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          denominazione: f.denominazione.trim(),
          siglaProvincia: f.siglaProvincia.trim() || undefined,
        }),
      });
      const data = await res.json();
      setDomicilioImpresaResult(data);
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      setDomicilioImpresaError(errorMessage(err, 'Errore di connessione durante la ricerca'));
    } finally {
      setDomicilioImpresaLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
      <div className="d-flex align-items-center justify-content-between mb-3">
        <div>
          <h3 className="h5 fw-bold text-dark mb-1 d-flex align-items-center gap-2">
            <MapPin className="text-primary" size={20} />Verifica Anagrafica
          </h3>
          <p className="small text-muted mb-0">
            Persone fisiche (Codice Fiscale): ANPR (generalità e residenza), INAD (domicilio digitale) e App IO (servizi attivi).
            Persone giuridiche (Codice Fiscale): Registro Imprese (dati camerali, PEC) — la ricerca avviene per Codice Fiscale, non per Partita IVA: per la maggior parte delle imprese coincidono, ma per alcuni soggetti (es. enti pubblici, cooperative) possono essere diversi. Se la Partita IVA non dà esito, usa "Non hai il codice fiscale?" → Impresa per cercare per denominazione.
          </p>
        </div>
      </div>

      <div className="card shadow-sm p-4 mb-4 border-0 bg-white rounded-3">
        <label className="form-label small fw-bold text-secondary text-uppercase tracking-wider">Codice Fiscale (persona fisica o giuridica)</label>
        <div className="input-group input-group-sm" style={{ maxWidth: '600px' }}>
          <span className="input-group-text bg-light border-end-0"><Contact size={16} className="text-muted" /></span>
          <input
            type="text"
            className="form-control border-start-0 ps-0 fw-semibold"
            placeholder="CF persona fisica o CF persona giuridica"
            maxLength={16}
            style={{ letterSpacing: '0.5px' }}
            value={domicilioCf}
            onChange={e => { setDomicilioCf(e.target.value.toUpperCase().trim()); setDomicilioValidationError(null); }}
            onKeyDown={e => { if (e.key === 'Enter') runCercaDomicilio(); }}
          />
          <button
            className="btn btn-primary px-4 fw-medium d-flex align-items-center gap-2"
            type="button"
            onClick={() => runCercaDomicilio()}
            disabled={domicilioLoading || !domicilioCf.trim()}
          >
            {domicilioLoading ? (
              <>
                <Loader2 className="icon-spin" size={16} />Verifica in corso...
              </>
            ) : (
              <>
                <Search size={16} />Cerca
              </>
            )}
          </button>
        </div>
        {domicilioValidationError && (
          <div className="small text-danger mt-2">{domicilioValidationError}</div>
        )}
        <div className="form-check mt-2">
          <input
            type="checkbox"
            className="form-check-input"
            id="domicilioForzaImpresa"
            checked={domicilioForzaImpresa}
            onChange={e => setDomicilioForzaImpresa(e.target.checked)}
          />
          <label className="form-check-label small text-muted" htmlFor="domicilioForzaImpresa">
            Cerca come impresa individuale — il CF ha lo stesso formato di un CF persona fisica (16 caratteri), non rilevabile automaticamente: forza la ricerca su Registro Imprese invece di ANPR/INAD/App IO.
          </label>
        </div>
        <button
          type="button"
          className="btn btn-link btn-sm p-0 mt-2 text-decoration-none"
          onClick={() => setDomicilioAnagraficaOpen(o => !o)}
        >
          {domicilioAnagraficaOpen ? 'Nascondi ricerca per anagrafica' : 'Non hai il codice fiscale?'}
        </button>
      </div>

      {domicilioAnagraficaOpen && (
        <div className="card shadow-sm p-4 mb-4 border-0 bg-white rounded-3 border-start border-4 border-info">
          <h6 className="fw-bold text-dark mb-2">Non hai il codice fiscale?</h6>
          <div className="btn-group btn-group-sm mb-3" role="group">
            <button
              type="button"
              className={`btn ${domicilioRicercaTipo === 'fisica' ? 'btn-primary' : 'btn-outline-primary'}`}
              onClick={() => setDomicilioRicercaTipo('fisica')}
            >
              Persona fisica
            </button>
            <button
              type="button"
              className={`btn ${domicilioRicercaTipo === 'impresa' ? 'btn-primary' : 'btn-outline-primary'}`}
              onClick={() => setDomicilioRicercaTipo('impresa')}
            >
              Impresa
            </button>
          </div>

          {domicilioRicercaTipo === 'fisica' && (
          <>
          <p className="small text-muted mb-3">
            Cerca su ANPR (C002) con cognome, nome, sesso, data e comune di nascita — tutti obbligatori,
            nessuna ricerca parziale ammessa. Utile ad es. per procedure di esproprio quando il catasto
            non riporta il CF del soggetto.
          </p>
          <div className="alert alert-warning small py-2 px-3 mb-3">
            Il Ministero dell'Interno (D.M. 3 marzo 2023, art. 3 c. 3) segnala che l'accesso ad ANPR è
            previsto esclusivamente tramite ID ANPR — la ricerca per anagrafica è un fallback in via di
            dismissione, funzionante oggi ma non garantito nel tempo.
          </div>
          <div className="row g-2">
            <div className="col-md-4">
              <label className="form-label small fw-bold text-secondary text-uppercase tracking-wider">Cognome</label>
              <input className="form-control form-control-sm" value={domicilioAnagraficaForm.cognome}
                onChange={e => setDomicilioAnagraficaForm(f => ({ ...f, cognome: e.target.value }))} />
            </div>
            <div className="col-md-4">
              <label className="form-label small fw-bold text-secondary text-uppercase tracking-wider">Nome</label>
              <input className="form-control form-control-sm" value={domicilioAnagraficaForm.nome}
                onChange={e => setDomicilioAnagraficaForm(f => ({ ...f, nome: e.target.value }))} />
            </div>
            <div className="col-md-4">
              <label className="form-label small fw-bold text-secondary text-uppercase tracking-wider">Sesso</label>
              <select className="form-select form-select-sm" value={domicilioAnagraficaForm.sesso}
                onChange={e => setDomicilioAnagraficaForm(f => ({ ...f, sesso: e.target.value }))}>
                <option value="">Seleziona...</option>
                <option value="M">M</option>
                <option value="F">F</option>
              </select>
            </div>
            <div className="col-md-4">
              <label className="form-label small fw-bold text-secondary text-uppercase tracking-wider">Data di nascita</label>
              <input type="date" className="form-control form-control-sm" value={domicilioAnagraficaForm.dataNascita}
                onChange={e => setDomicilioAnagraficaForm(f => ({ ...f, dataNascita: e.target.value }))} />
            </div>
            <div className="col-md-4">
              <label className="form-label small fw-bold text-secondary text-uppercase tracking-wider">Comune di nascita</label>
              <input className="form-control form-control-sm" value={domicilioAnagraficaForm.comuneNascita}
                onChange={e => setDomicilioAnagraficaForm(f => ({ ...f, comuneNascita: e.target.value }))} />
            </div>
            <div className="col-md-4">
              <label className="form-label small fw-bold text-secondary text-uppercase tracking-wider">Provincia (sigla)</label>
              <input className="form-control form-control-sm" maxLength={2} value={domicilioAnagraficaForm.provinciaNascita}
                onChange={e => setDomicilioAnagraficaForm(f => ({ ...f, provinciaNascita: e.target.value.toUpperCase() }))} />
            </div>
            <div className="col-12">
              <label className="form-label small fw-bold text-secondary text-uppercase tracking-wider">Motivo della ricerca (n. pratica/protocollo)</label>
              <input className="form-control form-control-sm" placeholder="es. Esproprio n. 123/2026, prot. 4567"
                value={domicilioAnagraficaForm.motivoRichiesta}
                onChange={e => setDomicilioAnagraficaForm(f => ({ ...f, motivoRichiesta: e.target.value }))} />
            </div>
          </div>
          {domicilioAnagraficaError && <div className="small text-danger mt-2">{domicilioAnagraficaError}</div>}
          <div className="mt-3">
            <button
              type="button"
              className="btn btn-primary btn-sm px-4 fw-medium d-flex align-items-center gap-2"
              onClick={() => runCercaDomicilioAnagrafica()}
              disabled={domicilioAnagraficaLoading}
            >
              {domicilioAnagraficaLoading ? (
                <><Loader2 className="icon-spin" size={16} />Ricerca in corso...</>
              ) : (
                <><Search size={16} />Cerca per anagrafica</>
              )}
            </button>
          </div>

          {domicilioAnagraficaResult && (
            <div className={`mt-3 p-3 rounded-3 ${!domicilioAnagraficaResult.success ? 'bg-danger-subtle' : !domicilioAnagraficaResult.found ? 'bg-light' : 'bg-success-subtle'}`}>
              {!domicilioAnagraficaResult.success && (
                <p className="small text-danger mb-0">{formatExternalErrorMessage(domicilioAnagraficaResult.message)}</p>
              )}
              {domicilioAnagraficaResult.success && !domicilioAnagraficaResult.found && (
                <p className="small text-muted mb-0">Nessun soggetto trovato in ANPR con questi dati anagrafici.</p>
              )}
              {domicilioAnagraficaResult.success && domicilioAnagraficaResult.found && (
                <div className="d-flex flex-column gap-2">
                  <span>
                    <span className="fw-semibold">{domicilioAnagraficaResult.generalita?.nome} {domicilioAnagraficaResult.generalita?.cognome}</span>
                    {' — CF: '}
                    <span className="fw-bold">{domicilioAnagraficaResult.generalita?.codiceFiscale?.codFiscale}</span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-outline-primary btn-sm align-self-start"
                    onClick={() => {
                      const cf = domicilioAnagraficaResult.generalita?.codiceFiscale?.codFiscale;
                      if (!cf) return;
                      setDomicilioAnagraficaOpen(false);
                      runCercaDomicilio(cf, false);
                    }}
                  >
                    Usa questo CF
                  </button>
                </div>
              )}
            </div>
          )}
          </>
          )}

          {domicilioRicercaTipo === 'impresa' && (
          <>
          <p className="small text-muted mb-3">
            Cerca su Registro Imprese per denominazione — utile quando la Partita IVA non corrisponde al
            Codice Fiscale del soggetto (nessun endpoint la risolve direttamente) o quando semplicemente
            non si dispone del CF.
          </p>
          <div className="row g-2">
            <div className="col-md-8">
              <label className="form-label small fw-bold text-secondary text-uppercase tracking-wider">Denominazione</label>
              <input className="form-control form-control-sm" placeholder="min 2 caratteri" value={domicilioImpresaForm.denominazione}
                onChange={e => setDomicilioImpresaForm(f => ({ ...f, denominazione: e.target.value }))}
                onKeyDown={e => { if (e.key === 'Enter') runCercaDomicilioImpresa(); }} />
            </div>
            <div className="col-md-4">
              <label className="form-label small fw-bold text-secondary text-uppercase tracking-wider">Provincia (sigla, opzionale)</label>
              <input className="form-control form-control-sm" maxLength={2} value={domicilioImpresaForm.siglaProvincia}
                onChange={e => setDomicilioImpresaForm(f => ({ ...f, siglaProvincia: e.target.value.toUpperCase() }))} />
            </div>
          </div>
          {domicilioImpresaError && <div className="small text-danger mt-2">{domicilioImpresaError}</div>}
          <div className="mt-3">
            <button
              type="button"
              className="btn btn-primary btn-sm px-4 fw-medium d-flex align-items-center gap-2"
              onClick={() => runCercaDomicilioImpresa()}
              disabled={domicilioImpresaLoading}
            >
              {domicilioImpresaLoading ? (
                <><Loader2 className="icon-spin" size={16} />Ricerca in corso...</>
              ) : (
                <><Search size={16} />Cerca per denominazione</>
              )}
            </button>
          </div>

          {domicilioImpresaResult && (
            <div className={`mt-3 p-3 rounded-3 ${!domicilioImpresaResult.success ? 'bg-danger-subtle' : domicilioImpresaResult.posizioni.length === 0 ? 'bg-light' : 'bg-success-subtle'}`}>
              {!domicilioImpresaResult.success && (
                <p className="small text-danger mb-0">{formatExternalErrorMessage(domicilioImpresaResult.message)}</p>
              )}
              {domicilioImpresaResult.success && domicilioImpresaResult.posizioni.length === 0 && (
                <p className="small text-muted mb-0">Nessuna impresa trovata con questa denominazione.</p>
              )}
              {domicilioImpresaResult.success && domicilioImpresaResult.posizioni.length > 0 && (
                <div className="table-responsive">
                  <table className="table table-sm mb-0">
                    <thead>
                      <tr className="small text-muted text-uppercase">
                        <th>Denominazione</th>
                        <th>Forma giuridica</th>
                        <th>Comune</th>
                        <th>CF</th>
                        <th>Stato</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {domicilioImpresaResult.posizioni.map((p, i) => (
                        <tr key={i}>
                          <td className="small fw-semibold">{p.denominazione || '—'}</td>
                          <td className="small">{p.formaGiuridica || '—'}</td>
                          <td className="small">{p.indirizzo?.comune || '—'}</td>
                          <td className="small fw-bold">{p.cFiscale || '—'}</td>
                          <td className="small">{p.statoImpresa || '—'}</td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-outline-primary btn-sm"
                              disabled={!p.cFiscale}
                              onClick={() => {
                                if (!p.cFiscale) return;
                                setDomicilioAnagraficaOpen(false);
                                runCercaDomicilio(p.cFiscale, true);
                              }}
                            >
                              Usa questo CF
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          </>
          )}
        </div>
      )}

      {domicilioResult && (() => {
        if (domicilioResult.registroImprese) {
          const ri = domicilioResult.registroImprese;
          return (
            <div className={`card shadow-sm border-0 rounded-3 overflow-hidden ${
              !ri.success ? 'border-start border-4 border-danger' : !ri.found ? 'border-start border-4 border-secondary' : 'border-start border-4 border-success'
            }`}>
              <div className="card-header bg-light bg-gradient py-3 px-4 d-flex align-items-center justify-content-between border-bottom-0">
                <div className="d-flex align-items-center gap-2">
                  {!ri.success ? <AlertCircle className="text-danger" size={18} /> :
                   !ri.found ? <XCircle className="text-secondary" size={18} /> :
                   <CheckCircle2 className="text-success" size={18} />}
                  <h6 className="fw-bold mb-0 text-dark">Registro Imprese</h6>
                </div>
                {ri.success && ri.found && ri.data && (() => {
                  // stato-impresa assente nell'XML per le imprese attive (verificato dal
                  // vivo, es. Ferrari S.p.A.) — presente solo per le cessate/cancellate.
                  const stato = ri.data.sede.statoImpresa;
                  const attiva = !stato || stato.toUpperCase() === 'ATTIVA';
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.25rem' }}>
                      <span className={`badge px-3 py-2 rounded-pill ${attiva ? 'bg-success-subtle text-success border border-success-subtle' : 'bg-danger-subtle text-danger border border-danger-subtle'}`}>
                        {attiva ? 'ATTIVA' : stato}
                      </span>
                      {!attiva && ri.data.sede.dtCancellazione && (
                        <span className="small text-muted">
                          Cancellata il {ri.data.sede.dtCancellazione}
                          {ri.data.sede.causaleCessazione && ` (${ri.data.sede.causaleCessazione})`}
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
              <div className="card-body p-4 bg-white">
                {!ri.success && <p className="small text-danger mb-0">{formatExternalErrorMessage(ri.message)}</p>}
                {ri.success && !ri.found && <p className="small text-muted mb-0">Nessuna impresa trovata: la ricerca avviene per Codice Fiscale, se il valore inserito è la Partita IVA e per questo soggetto è diversa dal CF riprovare con il Codice Fiscale</p>}
                {ri.success && ri.found && !ri.data && (
                  <div className="d-flex flex-column gap-1">
                    {ri.denominazione && <span className="fw-semibold">{ri.denominazione}</span>}
                    {ri.pec && <span className="small text-muted">PEC: {ri.pec}</span>}
                    {!ri.pec && <span className="small text-muted">Nessun domicilio digitale disponibile</span>}
                  </div>
                )}
                {ri.success && ri.found && ri.data && (() => {
                  const d = ri.data;
                  const ind = d.sede.indirizzo;
                  const indStr = (i?: typeof ind) => i ? [
                    [i.toponimo, i.via].filter(Boolean).join(' '),
                    i.nCivico ? `n. ${i.nCivico}` : null,
                    [i.cap, i.comune, i.provincia ? `(${i.provincia})` : null].filter(Boolean).join(' '),
                    i.frazione ? `frazione ${i.frazione}` : null,
                  ].filter(Boolean).join(', ') : null;
                  return (
                    <div className="d-flex flex-column gap-3">
                      {/* Sede: sempre visibile, non in collapse */}
                      <div>
                        <span className="fw-bold fs-6">{d.sede.denominazione}</span>
                        {d.sede.formaGiuridica && <span className="text-muted"> — {d.sede.formaGiuridica}</span>}
                        <div className="small text-muted mt-1 d-flex flex-column gap-1">
                          {(d.sede.cFiscale || d.sede.partitaIva) && <span>CF/P.IVA: {d.sede.cFiscale || d.sede.partitaIva}</span>}
                          {(d.sede.cciaa || d.sede.nRea) && <span>REA: {d.sede.cciaa} {d.sede.nRea}</span>}
                          {indStr(ind) && <span>Sede: {indStr(ind)}</span>}
                          {d.sede.pec && (
                            <span className="d-flex align-items-center gap-1">
                              PEC: {d.sede.pec}
                              <button
                                type="button"
                                className="btn btn-sm btn-link p-0 ms-1 hit-36"
                                title="Copia PEC"
                                aria-label="Copia PEC"
                                onClick={() => copied.copy(d.sede.pec!, d.sede.pec!)}
                              >
                                <IconSwap swapped={copied.isCopied(d.sede.pec!)} from={<Copy size={13} />} to={<Check size={13} className="text-success" />} />
                              </button>
                            </span>
                          )}
                          {(d.sede.dtIscrizioneRi || d.sede.dtAttoCostituzione) && (
                            <span>
                              {d.sede.dtAttoCostituzione && `Costituita il ${d.sede.dtAttoCostituzione}`}
                              {d.sede.dtAttoCostituzione && d.sede.dtIscrizioneRi && ' — '}
                              {d.sede.dtIscrizioneRi && `iscritta RI il ${d.sede.dtIscrizioneRi}`}
                            </span>
                          )}
                        </div>
                      </div>

                      {(d.attivita.esercitata || d.attivita.prevalente || d.attivita.secondaria || d.attivita.ateco.length > 0) && (
                        <details className="border rounded p-2">
                          <summary className="fw-semibold small text-dark" style={{ cursor: 'pointer' }}>Attività ({d.attivita.ateco.length} codici ATECO)</summary>
                          <div className="mt-2 small d-flex flex-column gap-2">
                            {d.attivita.prevalente && <div><span className="text-muted">Prevalente: </span>{d.attivita.prevalente}</div>}
                            {d.attivita.esercitata && <div><span className="text-muted">Esercitata: </span>{d.attivita.esercitata}</div>}
                            {d.attivita.secondaria && <div><span className="text-muted">Secondaria: </span>{d.attivita.secondaria}</div>}
                            {d.attivita.ateco.length > 0 && (
                              <ul className="mb-0 ps-3">
                                {d.attivita.ateco.map((a, i) => (
                                  <li key={i}>{a.codice} — {a.descrizione} <span className="text-muted">({a.importanza})</span></li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </details>
                      )}

                      {d.persone.length > 0 && (
                        <details className="border rounded p-2">
                          <summary className="fw-semibold small text-dark" style={{ cursor: 'pointer' }}>Amministratori e cariche ({d.persone.length})</summary>
                          <ul className="mb-0 mt-2 small ps-3">
                            {d.persone.map((p, i) => (
                              <li key={i}>
                                {p.rappresentante && <Star size={12} className="text-warning me-1" />}
                                <span className="fw-semibold">{p.nome} {p.cognome}</span>
                                {p.cFiscale && (
                                  <span className="text-muted"> — <button type="button" className="btn btn-link btn-sm p-0 align-baseline" onClick={() => runCercaDomicilio(p.cFiscale)}>{p.cFiscale}</button></span>
                                )}
                                {p.cariche.length > 0 && <span className="text-muted"> ({p.cariche.join(', ')})</span>}
                                {p.poteri.length > 0 && (
                                  <details className="mt-1">
                                    <summary className="text-muted" style={{ cursor: 'pointer' }}>Poteri</summary>
                                    <div className="text-muted mt-1" style={{ whiteSpace: 'pre-line' }}>{p.poteri.join('\n')}</div>
                                  </details>
                                )}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}

                      {d.localizzazioni.length > 0 && (
                        <details className="border rounded p-2">
                          <summary className="fw-semibold small text-dark" style={{ cursor: 'pointer' }}>Localizzazioni / unità locali ({d.localizzazioni.length})</summary>
                          <ul className="mb-0 mt-2 small ps-3 d-flex flex-column gap-2">
                            {d.localizzazioni.map((l, i) => (
                              <li key={i}>
                                <span className="fw-semibold">{l.tipo}{l.sottoTipi.length > 0 && ` (${l.sottoTipi.join(', ')})`}</span>
                                {indStr(l.indirizzo) && <div className="text-muted">{indStr(l.indirizzo)}</div>}
                                {l.attivitaEsercitata && <div>{l.attivitaEsercitata}</div>}
                                {l.dataApertura && <div className="text-muted">Apertura: {l.dataApertura}</div>}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}

                      {d.soci.length > 0 && (
                        <details className="border rounded p-2">
                          <summary className="fw-semibold small text-dark" style={{ cursor: 'pointer' }}>Soci ({d.soci.length})</summary>
                          <ul className="mb-0 mt-2 small ps-3">
                            {d.soci.map((s, i) => (
                              <li key={i}>
                                <span className="fw-semibold">{s.denominazione}</span>
                                {s.cFiscale && (
                                  <span className="text-muted"> — <button type="button" className="btn btn-link btn-sm p-0 align-baseline" onClick={() => runCercaDomicilio(s.cFiscale)}>{s.cFiscale}</button></span>
                                )}
                                {s.diritto && <span className="text-muted"> ({s.diritto})</span>}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}

                      {(d.statuto.durataSocieta || d.statuto.sistemaAmministrazione || d.statuto.formeAmministrative.length > 0 || d.patrimonio || d.valoreNominaleConferimenti || d.statuto.soggettoControlloContabile) && (
                        <details className="border rounded p-2">
                          <summary className="fw-semibold small text-dark" style={{ cursor: 'pointer' }}>Assetto societario e patrimonio</summary>
                          <div className="mt-2 small d-flex flex-column gap-1">
                            {d.statuto.durataSocieta && (
                              <span>
                                Durata società: fino al {d.statuto.durataSocieta}
                                {d.statuto.tipoProroga && ` (${d.statuto.tipoProroga}${d.statuto.nAnniProrogaTacita ? `, ${d.statuto.nAnniProrogaTacita} anni` : ''})`}
                              </span>
                            )}
                            {d.statuto.dtPrimoEsercizio && <span>Primo esercizio: {d.statuto.dtPrimoEsercizio}</span>}
                            {d.statuto.sistemaAmministrazione && <span>Sistema amministrazione: {d.statuto.sistemaAmministrazione}</span>}
                            {d.statuto.formeAmministrative.length > 0 && <span>Forme amministrative: {d.statuto.formeAmministrative.join(', ')}</span>}
                            {d.statuto.collegioSindacale && <span>Collegio sindacale: {d.statuto.collegioSindacale.effettivi} effettivi, {d.statuto.collegioSindacale.supplenti} supplenti</span>}
                            {d.statuto.soggettoControlloContabile && <span>Controllo contabile: {d.statuto.soggettoControlloContabile}</span>}
                            {d.patrimonio && (
                              <span>
                                Capitale sociale: deliberato {d.patrimonio.deliberato} — sottoscritto {d.patrimonio.sottoscritto} — versato {d.patrimonio.versato} {d.patrimonio.valuta}
                              </span>
                            )}
                            {d.valoreNominaleConferimenti && (
                              <span>Valore nominale conferimenti: {d.valoreNominaleConferimenti.ammontare} {d.valoreNominaleConferimenti.valuta}</span>
                            )}
                          </div>
                        </details>
                      )}

                      {(d.sede.fonte || d.sede.descrizioneTipoSoggetto || d.sede.descrizioneTipoImpresa || d.attivita.dtInizioAttivitaImpresa) && (
                        <details className="border rounded p-2">
                          <summary className="fw-semibold small text-dark" style={{ cursor: 'pointer' }}>Altri dati</summary>
                          <div className="mt-2 small d-flex flex-column gap-1">
                            {d.sede.fonte && <span>Fonte: {d.sede.fonte}</span>}
                            {d.sede.descrizioneTipoSoggetto && <span>Tipo soggetto: {d.sede.descrizioneTipoSoggetto}</span>}
                            {d.sede.descrizioneTipoImpresa && <span>Tipo impresa: {d.sede.descrizioneTipoImpresa}</span>}
                            {d.attivita.dtInizioAttivitaImpresa && <span>Inizio attività: {d.attivita.dtInizioAttivitaImpresa}</span>}
                          </div>
                        </details>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          );
        }

        const anpr = domicilioResult.anpr!;
        const g = anpr.generalita;
        const vitaInfo = anpr.infoSoggettoEnte?.find(i => (i.chiave ?? '').toLowerCase().includes('vita'));
        const altreInfo = (anpr.infoSoggettoEnte ?? []).filter(i => i !== vitaInfo);
        const comuneNascita = g?.luogoNascita?.comune?.nomeComune;
        const provNascita = g?.luogoNascita?.comune?.siglaProvinciaIstat ?? (g?.luogoNascita?.comune as ComuneProvinciaAlt | undefined)?.siglaProvincia ?? (g?.luogoNascita?.comune as ComuneProvinciaAlt | undefined)?.provincia;
        const luogoNascitaStr = comuneNascita
          ? `${comuneNascita}${provNascita ? ` (${provNascita})` : ''}`
          : (g?.luogoNascita?.localita?.descrizioneLocalita ?? g?.luogoNascita?.localita?.descrizioneStato);
        const fmtDate = (d?: string) => d ? new Date(d).toLocaleDateString('it-IT') : d;

        return (
          <div className="d-flex flex-column gap-3">
            {/* Scheda Generalità ANPR */}
            <div className={`card shadow-sm border-0 rounded-3 overflow-hidden ${
              !anpr.success ? 'border-start border-4 border-danger' : !anpr.found ? 'border-start border-4 border-secondary' : 'border-start border-4 border-success'
            }`}>
              <div className="card-header bg-light bg-gradient py-3 px-4 d-flex align-items-center justify-content-between border-bottom-0">
                <div className="d-flex align-items-center gap-2">
                  {!anpr.success ? <AlertCircle className="text-danger" size={18} /> :
                   !anpr.found ? <XCircle className="text-secondary" size={18} /> :
                   <CheckCircle2 className="text-success" size={18} />}
                  <h6 className="fw-bold mb-0 text-dark">Generalità (ANPR)</h6>
                </div>
                {anpr.success && anpr.found && vitaInfo && (
                  <div className="d-flex flex-column align-items-end gap-1">
                    <span className={`badge px-3 py-2 rounded-pill ${vitaInfo.valore === 'S' ? 'bg-success-subtle text-success border border-success-subtle' : vitaInfo.valore === 'N' ? 'bg-danger-subtle text-danger border border-danger-subtle' : 'bg-secondary-subtle text-secondary'}`}>
                      {vitaInfo.valore === 'S' ? 'In vita' : vitaInfo.valore === 'N' ? 'Deceduto' : 'Non specificato'}
                    </span>
                    {vitaInfo.valore === 'N' && domicilioResult.anprEsistenzaInVita?.success && domicilioResult.anprEsistenzaInVita.dataDecesso && (
                      <span className="small text-muted">Decesso avvenuto il {fmtDate(domicilioResult.anprEsistenzaInVita.dataDecesso)}</span>
                    )}
                    {vitaInfo.valore === 'N' && domicilioResult.anprEsistenzaInVita?.success && !domicilioResult.anprEsistenzaInVita.dataDecesso && (
                      <span className="small text-muted">Data decesso non disponibile in ANPR</span>
                    )}
                    {vitaInfo.valore === 'N' && domicilioResult.anprEsistenzaInVita && !domicilioResult.anprEsistenzaInVita.success && (
                      <span className="small text-warning">Data decesso non disponibile ({formatExternalErrorMessage(domicilioResult.anprEsistenzaInVita.message)})</span>
                    )}
                  </div>
                )}
              </div>

              <div className="card-body p-4 bg-white">
                {!anpr.success && <div className="alert alert-danger mb-0 py-2 px-3 small">{formatExternalErrorMessage(anpr.message)}</div>}
                {anpr.success && !anpr.found && <p className="small text-muted mb-0">Nessun dato trovato in ANPR per il Codice Fiscale specificato.</p>}
                {anpr.success && anpr.found && (
                  <div className="row g-4">
                    <div className="col-md-4">
                      <div className="text-muted small text-uppercase fw-semibold mb-1">Nominativo</div>
                      <div className="fs-5 fw-bold text-dark">{g?.cognome} {g?.nome}</div>
                      {anpr.idANPR && <div className="small text-muted mt-1">ID ANPR: <code className="text-dark bg-light px-2 py-1 rounded">{anpr.idANPR}</code></div>}
                    </div>

                    <div className="col-md-4">
                      <div className="text-muted small text-uppercase fw-semibold mb-1">Codice Fiscale</div>
                      <div className="d-flex align-items-center gap-2">
                        <span className="fs-6 fw-semibold font-monospace">{g?.codiceFiscale?.codFiscale}</span>
                        {g?.codiceFiscale?.validitaCF === '1' && (
                          <span className="badge bg-success-subtle text-success border border-success-subtle rounded-pill">validato</span>
                        )}
                      </div>
                      {g?.soggettoAIRE === 'S' && (
                        <div className="mt-2">
                          <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">Iscritto AIRE</span>
                        </div>
                      )}
                    </div>

                    <div className="col-md-4">
                      <div className="text-muted small text-uppercase fw-semibold mb-1">Dati Anagrafici</div>
                      <div className="small text-dark fw-medium mb-1">
                        {g?.dataNascita ? `${g.sesso === 'F' ? 'Nata' : 'Nato'} il ${fmtDate(g.dataNascita)}` : ''} {luogoNascitaStr ? `a ${luogoNascitaStr}` : ''}
                      </div>
                      {g?.sesso && (
                        <div className="mt-1">
                          <span className={`badge rounded-pill ${
                            g.sesso === 'F' ? 'bg-danger-subtle text-danger border border-danger-subtle' :
                            g.sesso === 'M' ? 'bg-primary-subtle text-primary border border-primary-subtle' :
                            'bg-secondary-subtle text-secondary'
                          }`}>
                            Sesso: {g.sesso}
                          </span>
                        </div>
                      )}
                      {altreInfo.length > 0 && (
                        <div className="mt-2 pt-2 border-top">
                          {altreInfo.map((info, i) => (
                            <div key={i} className="small text-muted">
                              <span className="fw-semibold">{info.chiave}:</span> {info.valore ?? info.valoreTesto ?? info.valoreData}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Griglia 3 Riquardi: Residenza, INAD, App IO */}
            <div className="row g-3">
              {/* Indirizzo Fisico ANPR */}
              <div className="col-md-4">
                <div className={`card shadow-sm border-0 rounded-3 h-100 d-flex flex-column ${
                  !anpr.success ? 'border-start border-4 border-danger' : !anpr.found ? 'border-start border-4 border-secondary' : 'border-start border-4 border-success'
                }`}>
                  <div className="card-header bg-light bg-gradient py-3 px-3 d-flex align-items-center justify-content-between border-bottom-0">
                    <div className="d-flex align-items-center gap-2">
                      {!anpr.success ? <AlertCircle className="text-danger" size={16} /> :
                       !anpr.found ? <XCircle className="text-secondary" size={16} /> :
                       <CheckCircle2 className="text-success" size={16} />}
                      <h6 className="fw-bold mb-0 text-dark small">Indirizzo Fisico (ANPR)</h6>
                    </div>
                  </div>
                  <div className="card-body p-3 bg-white flex-grow-1">
                    {!anpr.success && <p className="small text-danger mb-0">{formatExternalErrorMessage(anpr.message)}</p>}
                    {anpr.success && !anpr.found && <p className="small text-muted mb-0">Nessun dato trovato in ANPR</p>}
                    {anpr.success && anpr.found && anpr.residenza?.[0]?.indirizzo && (() => {
                      const resComune = anpr.residenza[0].indirizzo?.comune;
                      const resProv = resComune?.siglaProvinciaIstat ?? (resComune as ComuneProvinciaAlt | undefined)?.siglaProvincia ?? (resComune as ComuneProvinciaAlt | undefined)?.provincia;
                      return (
                        <div className="small">
                          <div className="fw-bold text-dark mb-1">
                            {anpr.residenza[0].indirizzo?.toponimo?.specie} {anpr.residenza[0].indirizzo?.toponimo?.denominazioneToponimo}
                            {anpr.residenza[0].indirizzo?.numeroCivico?.numero ? `, ${anpr.residenza[0].indirizzo.numeroCivico.numero}${anpr.residenza[0].indirizzo.numeroCivico.lettera ?? ''}` : ''}
                          </div>
                          <div className="text-muted">
                            {anpr.residenza[0].indirizzo?.cap} {resComune?.nomeComune} {resProv ? `(${resProv})` : ''}
                          </div>
                        </div>
                      );
                    })()}
                    {anpr.success && anpr.found && !anpr.residenza?.[0]?.indirizzo && anpr.residenza?.[0]?.localitaEstera && (() => {
                      const estero = anpr.residenza[0].localitaEstera!;
                      const ind = estero.indirizzoEstero;
                      const via = [ind?.toponimo?.denominazione, ind?.toponimo?.numeroCivico].filter(Boolean).join(', ');
                      const localita = [ind?.cap, ind?.localita?.descrizioneLocalita, ind?.localita?.descrizioneStato ? `(${ind.localita.descrizioneStato})` : ''].filter(Boolean).join(' ');
                      return (
                        <div className="small">
                          <div className="fw-bold text-dark mb-1">Residente estero (AIRE)</div>
                          {via && <div className="text-muted">{via}</div>}
                          {localita && <div className="text-muted">{localita}</div>}
                          {estero.consolato?.descrizioneConsolato && (
                            <div className="text-muted">Consolato: {estero.consolato.descrizioneConsolato}</div>
                          )}
                        </div>
                      );
                    })()}
                    {anpr.success && anpr.found && !anpr.residenza?.[0]?.indirizzo && !anpr.residenza?.[0]?.localitaEstera && <p className="small text-muted mb-0">Nessun indirizzo di residenza registrato</p>}
                  </div>
                </div>
              </div>

              {/* INAD */}
              <div className="col-md-4">
                <div className={`card shadow-sm border-0 rounded-3 h-100 d-flex flex-column ${
                  !domicilioResult.inad!.success ? 'border-start border-4 border-danger' :
                  !domicilioResult.inad!.found ? 'border-start border-4 border-secondary' : 'border-start border-4 border-success'
                }`}>
                  <div className="card-header bg-light bg-gradient py-3 px-3 d-flex align-items-center justify-content-between border-bottom-0">
                    <div className="d-flex align-items-center gap-2">
                      {!domicilioResult.inad!.success ? <AlertCircle className="text-danger" size={16} /> :
                       !domicilioResult.inad!.found ? <XCircle className="text-secondary" size={16} /> :
                       <CheckCircle2 className="text-success" size={16} />}
                      <h6 className="fw-bold mb-0 text-dark small">INAD</h6>
                    </div>
                    {domicilioResult.inad!.success && (
                      <span className={`badge rounded-pill ${domicilioResult.inad!.found ? 'bg-success-subtle text-success border border-success-subtle' : 'bg-secondary-subtle text-secondary'}`}>
                        {domicilioResult.inad!.found ? 'Eletto' : 'Non Eletto'}
                      </span>
                    )}
                  </div>
                  <div className="card-body p-3 bg-white flex-grow-1">
                    {!domicilioResult.inad!.success && <p className="small text-danger mb-0">{formatExternalErrorMessage(domicilioResult.inad!.message)}</p>}
                    {domicilioResult.inad!.success && !domicilioResult.inad!.found && <p className="small text-muted mb-0">Nessun domicilio digitale eletto</p>}
                    {domicilioResult.inad!.success && domicilioResult.inad!.found && (
                      <ul className="small mb-0 ps-3">
                        {(domicilioResult.inad!.digitalAddress ?? []).map((a, i) => (
                          <li key={i} className="fw-medium font-monospace text-dark">{a.digitalAddress}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>

              {/* App IO */}
              <div className="col-md-4">
                <div className={`card shadow-sm border-0 rounded-3 h-100 d-flex flex-column ${
                  !domicilioResult.appIo!.success ? 'border-start border-4 border-danger' :
                  !domicilioResult.appIo!.active ? 'border-start border-4 border-secondary' : 'border-start border-4 border-success'
                }`}>
                  <div className="card-header bg-light bg-gradient py-3 px-3 d-flex align-items-center justify-content-between border-bottom-0">
                    <div className="d-flex align-items-center gap-2">
                      {!domicilioResult.appIo!.success ? <AlertCircle className="text-danger" size={16} /> :
                       !domicilioResult.appIo!.active ? <XCircle className="text-secondary" size={16} /> :
                       <CheckCircle2 className="text-success" size={16} />}
                      <h6 className="fw-bold mb-0 text-dark small">App IO</h6>
                    </div>
                    {domicilioResult.appIo!.success && (
                      <span className={`badge rounded-pill ${domicilioResult.appIo!.active ? 'bg-success-subtle text-success border border-success-subtle' : 'bg-secondary-subtle text-secondary'}`}>
                        {domicilioResult.appIo!.active ? 'Iscritto' : 'Non Iscritto'}
                      </span>
                    )}
                  </div>
                  <div className="card-body p-3 bg-white flex-grow-1">
                    <p className="small text-muted mb-0">{domicilioResult.appIo!.success ? domicilioResult.appIo!.message : formatExternalErrorMessage(domicilioResult.appIo!.message)}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
