// Wizard, passo 3: mappatura delle colonne del CSV e validazione delle righe.

import { AlertCircle, AlertTriangle, ArrowLeft, ArrowRight, CheckCheck, CheckCircle2, CreditCard, Download, Info, MapPin, Plus, Shield, Tag, X } from 'lucide-react';
import { channelLabel } from '../../data/channels';
import { useApp } from '../../app-context';

export function StepMapping(): React.JSX.Element {
  const { wizard } = useApp();
  const {
    downloadErrorsCsv, handleWizMappingChange, handleWizValidation, setWizAttachments,
    setWizPaymentAmountCol, setWizPaymentAmountType, setWizPaymentDueDateCol,
    setWizPaymentNoticeCol, setWizPaymentPayeeCol, setWizPaymentPayeeStatic,
    setWizPaymentPayeeType, setWizPostalAddressColumn, setWizPostalCountryColumn,
    setWizPostalMunicipalityColumn, setWizPostalProvinceColumn, setWizPostalUserDataColumn,
    setWizPostalZipColumn, setWizStep, syncAndGoToStep, wizAppIoMode, wizAttachments, wizChannel,
    wizColumnOptionLabel, wizCsvHeaders, wizCsvRows, wizMapping, wizPaymentAmountCol,
    wizPaymentAmountType, wizPaymentDueDateCol, wizPaymentEnabled, wizPaymentNoticeCol,
    wizPaymentPayeeCol, wizPaymentPayeeStatic, wizPaymentPayeeType, wizPostalAddressColumn,
    wizPostalCountryColumn, wizPostalMunicipalityColumn, wizPostalProvinceColumn,
    wizPostalUserDataColumn, wizPostalZipColumn, wizValidRows, wizValidationErrors,
    wizValidationWarnings,
  } = wizard;
  return (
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
  );
}
