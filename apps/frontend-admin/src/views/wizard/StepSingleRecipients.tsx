// Invio Manuale, passo 1: dettagli, destinatari (form + elenco righe) e canale.

import { COUNTRIES, isValidCap } from '@comunicapa/shared-types';
import { AlertCircle, AlertTriangle, ArrowRight, CheckCircle2, Contact, CreditCard, Info, Loader2, Pencil, Plus, ShieldCheck, Stamp, Trash2 } from 'lucide-react';
import React from 'react';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EMBEDDED_LOGOS, channelLabel, getChannelMeta } from '../../data/channels';
import { POSTAL_SERVICE_TYPE_META, isChannelAlwaysLegalValue, isValidCfOrPiva, isValidEmailFormat, postalServiceTypeLabel, resolvePostalContract } from '../../format';
import type { Campaign } from '../../stores/campaigns';
import { isAutoSingleName, manualRowEffectiveChannel } from '../../wizard-rules';
import { useApp } from '../../app-context';

export function StepSingleRecipients(): React.JSX.Element {
  const { canSelectPostal, config, wizard } = useApp();
  const { ioServices, ioServicesLoaded, mailConfigs, postalProviders } = config;
  const {
    addWizSingleAttachmentSlot, applyManualChannelConfig, commitCurrentManualRow,
    handleWizManualSubmit, isFirstRowOfChannel, isManualRowFormInvalid,
    needsWizSinglePhysicalAddress, removeManualRow, removeWizSingleAttachmentSlot, runWizAnprCheck,
    setManualRowOverride, setSingleAddress, setSingleAppIoActive, setSingleCf, setSingleCountry,
    setSingleEmail, setSingleFirstName, setSingleInadAddress, setSingleInadForced,
    setSingleMunicipality, setSinglePaymentImporto, setSinglePaymentIuv, setSinglePaymentScadenza,
    setSinglePec, setSingleProvince, setSingleRegistroImpreseNoPec, setSingleSurname, setSingleZip,
    setWizAppIoMode, setWizAppIoServiceId, setWizChannel, setWizIsLegalValue, setWizMailConfigId,
    setWizName, setWizPaymentEnabled, setWizPhysicalCommunicationType,
    setWizPostalAgolNomeNotificante, setWizPostalAgolNumeroCronologico,
    setWizPostalAgolSecondoTentativo, setWizPostalAgolTipoNotificante, setWizPostalCodiceContratto,
    setWizPostalColorPrint, setWizPostalDuplex, setWizPostalIdCoverPage, setWizPostalReturnReceipt,
    setWizPostalServiceType, setWizProtocolla, setWizTaxonomyCode, singleAddress,
    singleAnprCheckedCf, singleAnprLoading, singleAppIoActive, singleCf, singleCountry,
    singleEmail, singleFirstName, singleInadAddress, singleInadForced, singleMunicipality,
    singlePaymentImporto, singlePaymentIuv, singlePaymentScadenza, singlePec, singleProvince,
    singleRegistroImpreseNoPec, singleSurname, singleZip, startEditManualRow,
    updateWizSingleAttachmentSlot, wizAppIoMode, wizAppIoServiceId, wizChannel, wizIsLegalValue,
    wizMailConfigId, wizManualRows, wizName, wizPaymentEnabled, wizPhysicalCommunicationType,
    wizPostalAgolNomeNotificante, wizPostalAgolNumeroCronologico, wizPostalAgolSecondoTentativo,
    wizPostalAgolTipoNotificante, wizPostalCodiceContratto, wizPostalColorPrint, wizPostalDuplex,
    wizPostalIdCoverPage, wizPostalReturnReceipt, wizPostalServiceType, wizProtocolla,
    wizSingleAttachmentSlots, wizTaxonomyCode,
  } = wizard;
  return (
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
  );
}
