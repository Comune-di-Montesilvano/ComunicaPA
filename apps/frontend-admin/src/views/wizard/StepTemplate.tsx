// Wizard, passo 4: oggetto, testo (template) e anteprima per destinatario.

import type React from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Info, Loader2, Smartphone } from 'lucide-react';
import { TemplateEditor } from '../../components/TemplateEditor';
import { channelLabel } from '../../data/channels';
import { WizRecipientPreviewPanel } from './WizardPreviews';
import { APP_IO_MARKDOWN_MAX, APP_IO_MARKDOWN_MIN, APP_IO_SUBJECT_MAX, APP_IO_SUBJECT_MIN, SEND_SUBJECT_MAX, isWizBodyEmpty, wizDisplayStep } from '../../wizard-rules';
import { useApp } from '../../app-context';

export function StepTemplate({ insertTokenIntoSubject, subjectInputRef }: { insertTokenIntoSubject: (token: string) => void; subjectInputRef: React.RefObject<HTMLInputElement | null> }): React.JSX.Element {
  const { config, wizard } = useApp();
  const { templates } = config;
  const {
    handleWizAdvanceToStep5, setWizAppIoBodyOverride, setWizAppIoDifferentiate,
    setWizAppIoSubjectOverride, setWizBody, setWizLastFocusedField, setWizPreviewChannelTab,
    setWizPreviewIndex, setWizStep, setWizSubject, wizAppIoBodyLen, wizAppIoBodyLenInvalid,
    wizAppIoBodyMissingAttachmentPlaceholder, wizAppIoBodyOverride, wizAppIoDifferentiate,
    wizAppIoMode, wizAppIoSubjectLen, wizAppIoSubjectLenInvalid, wizAppIoSubjectOverride,
    wizAttachmentCount, wizAttachments, wizBody, wizChannel, wizCsvHeaders, wizDraftSaving,
    wizGroupChannels, wizGroupIndex, wizLastFocusedField, wizMapping, wizPaymentAmountCol,
    wizPaymentDueDateCol, wizPaymentEnabled, wizPaymentNoticeCol, wizPaymentPayeeCol,
    wizPaymentPayeeType, wizPdfFiles, wizPecReserveMailConfigId, wizPreviewChannelTab,
    wizPreviewIndex, wizPreviewLoading, wizPreviewResult,
    wizPrimaryBodyMissingAttachmentPlaceholder, wizProtocolla, wizSendSubjectColumnTooLong,
    wizSendSubjectLenInvalid, wizSingleMode, wizSubject, wizSubjectHasAttachmentPlaceholder,
    wizValidRows,
  } = wizard;
  return (
    <>
      {wizGroupChannels.length > 0 && (
        <div className="alert alert-info d-flex align-items-center gap-2 mb-3">
          <Info size={16} />
          <div>
            Lancio multicanale: canale <strong>{wizChannel}</strong> ({wizGroupIndex + 1} di {wizGroupChannels.length}) — {wizGroupChannels.join(', ')}.
          </div>
        </div>
      )}
      <div className="mb-3 pb-3 border-bottom d-flex justify-content-between">
        <button className="btn btn-outline-secondary" onClick={() => setWizStep(wizSingleMode ? 1 : 3)}>
          <ArrowLeft className="me-1" size={16} /> Indietro
        </button>
        <button
          className="btn btn-primary"
          onClick={handleWizAdvanceToStep5}
          disabled={
            wizDraftSaving || (
              wizChannel === 'POSTAL' && wizAppIoMode === 'none' && !((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode)
                ? false
                : (
                    !wizSubject ||
                    ((wizChannel !== 'SEND' && (wizChannel !== 'POSTAL' || ((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode))) && isWizBodyEmpty(wizBody)) ||
                    wizAppIoBodyLenInvalid ||
                    wizAppIoSubjectLenInvalid ||
                    wizSubjectHasAttachmentPlaceholder ||
                    wizSendSubjectLenInvalid ||
                    wizSendSubjectColumnTooLong > 0 ||
                    wizPrimaryBodyMissingAttachmentPlaceholder ||
                    wizAppIoBodyMissingAttachmentPlaceholder ||
                    ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && wizAppIoDifferentiate && (!wizAppIoSubjectOverride || !wizAppIoBodyOverride))
                  )
            )
          }
        >
          {wizDraftSaving ? <><Loader2 className="icon-spin me-1" size={16} /> Salvataggio...</> : <>Riepilogo <ArrowRight className="ms-1" size={16} /></>}
        </button>
      </div>
    <div className="row g-4">
      <div className="col-lg-6 border-end">
        <h4 className="h6 fw-bold text-dark mb-3">{wizChannel === 'SEND' ? `Passo ${wizDisplayStep(4, wizSingleMode)}: Oggetto della Comunicazione` : `Passo ${wizDisplayStep(4, wizSingleMode)}: Scrittura Template & Jolly Fields`}</h4>

        {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'APP_IO' || (wizChannel === 'POSTAL' && (config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode)) && templates.filter(t => t.type === 'MAIL').length > 0 && (
          <div className="mb-3">
            <label className="form-label small">Carica da template</label>
            <select
              className="form-select form-select-sm"
              value=""
              onChange={e => {
                const t = templates.find(x => x.id === e.target.value);
                if (t) {
                  setWizSubject(t.subject);
                  setWizBody(t.bodyHtml);
                }
              }}
            >
              <option value="">-- Seleziona template --</option>
              {templates.filter(t => t.type === 'MAIL').map(t => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
        )}

        <div className="mb-3">
          <label className="form-label small fw-bold">Oggetto della Comunicazione (Template)</label>
          <input
            ref={subjectInputRef}
            type="text"
            className="form-control form-control-sm"
            placeholder="Es: Avviso Scadenza TARI 2026 - %%nominativo%%"
            value={wizSubject}
            onChange={e => setWizSubject(e.target.value)}
            onFocus={() => setWizLastFocusedField('subject')}
            required
          />
          {wizSubjectHasAttachmentPlaceholder && (
            <div className="alert alert-warning py-2 small mt-2 mb-0">
              <AlertTriangle className="me-1" size={16} />
              L'oggetto non può contenere i segnaposto degli allegati (<code>%%elenco_allegati%%</code>, <code>%%allegatoN%%</code>): vanno inseriti nel testo del messaggio.
            </div>
          )}
          {wizChannel === 'SEND' && (
            <div className={`form-text small ${wizSendSubjectLenInvalid ? 'text-danger' : 'text-muted'}`}>
              {wizSubject.length}/{SEND_SUBJECT_MAX} caratteri: SEND rifiuta oggetti più lunghi. I segnaposto vengono sostituiti all'invio e possono allungarlo.
            </div>
          )}
          {wizSendSubjectColumnTooLong > 0 && (
            <div className="alert alert-warning py-2 small mt-2 mb-0">
              <AlertTriangle className="me-1" size={16} />
              Nella colonna «{wizMapping.subject}» {wizSendSubjectColumnTooLong === 1 ? '1 riga ha' : `${wizSendSubjectColumnTooLong} righe hanno`} un oggetto oltre {SEND_SUBJECT_MAX} caratteri: SEND le rifiuterebbe. Accorcia l'oggetto nel file o scegli un'altra colonna al Passo 3.
            </div>
          )}
        </div>

        {wizChannel !== 'SEND' && (wizChannel !== 'POSTAL' || ((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode)) && (
          <>
            <div className="mb-3">
              <label className="form-label small fw-bold">Corpo del Messaggio (Template)</label>
              <TemplateEditor
                value={wizBody}
                onChange={setWizBody}
                systemPlaceholders={[
                  ...(wizAttachments.length > 0 ? [{ label: 'Elenco Allegati', token: '%%elenco_allegati%%' }] : []),
                  ...wizAttachments.map((a, idx) => ({ label: `Link: ${a.label || (a.labelColumn ? `da colonna ${a.labelColumn}` : `Allegato ${idx + 1}`)}`, token: `%%allegato${idx + 1}%%` })),
                  { label: 'Nominativo', token: '%%nominativo%%' },
                  { label: 'Codice Fiscale', token: '%%codice_fiscale%%' },
                  ...(wizProtocolla ? [{ label: 'Numero di Protocollo', token: '%%numero_protocollo%%' }] : []),
                  ...(wizPaymentEnabled && wizPaymentNoticeCol ? [{ label: 'pagoPA: Numero Avviso', token: `%%${wizPaymentNoticeCol}%%` }] : []),
                  ...(wizPaymentEnabled && wizPaymentAmountCol ? [{ label: 'pagoPA: Importo', token: `%%${wizPaymentAmountCol}%%` }] : []),
                  ...(wizPaymentEnabled && wizPaymentDueDateCol ? [{ label: 'pagoPA: Data Scadenza', token: `%%${wizPaymentDueDateCol}%%` }] : []),
                  ...(wizPaymentEnabled && wizPaymentPayeeType === 'column' && wizPaymentPayeeCol ? [{ label: 'pagoPA: Codice Fiscale Ente', token: `%%${wizPaymentPayeeCol}%%` }] : []),
                ]}
                csvPlaceholders={wizCsvHeaders
                  .filter(h => {
                    const isMappedToSystem =
                      h === wizMapping.codice_fiscale ||
                      h === wizMapping.full_name ||
                      h === wizMapping.full_name_2 ||
                      h === wizMapping.email ||
                      h === wizMapping.pec ||
                      h === wizMapping.subject ||
                      h === wizMapping.externalId ||
                      (wizPaymentEnabled && (
                        h === wizPaymentNoticeCol ||
                        h === wizPaymentAmountCol ||
                        h === wizPaymentDueDateCol ||
                        (wizPaymentPayeeType === 'column' && h === wizPaymentPayeeCol)
                      )) ||
                      wizAttachments.some(a => a.key === h);
                    return !isMappedToSystem;
                  })
                  .map(h => ({ label: `Colonna: ${h}`, token: `%%${h}%%` }))
                }
                wizLastFocusedField={wizLastFocusedField}
                onInsertSubjectToken={insertTokenIntoSubject}
                onFocusEditor={() => setWizLastFocusedField('body')}
              />
            </div>

            {wizAppIoSubjectLenInvalid && (
              <div className="alert alert-warning py-2 small mb-0">
                <AlertTriangle className="me-1" size={16} />
                L'oggetto per App IO deve essere lungo tra {APP_IO_SUBJECT_MIN} e {APP_IO_SUBJECT_MAX} caratteri
                (attuale: {wizAppIoSubjectLen}). PagoPA rifiuta messaggi più corti o più lunghi.
              </div>
            )}
            {wizAppIoBodyLenInvalid && (
              <div className="alert alert-warning py-2 small mb-0">
                <AlertTriangle className="me-1" size={16} />
                Il testo per App IO deve essere lungo tra {APP_IO_MARKDOWN_MIN} e {APP_IO_MARKDOWN_MAX} caratteri
                (attuale: {wizAppIoBodyLen}). PagoPA rifiuta messaggi più corti o più lunghi.
              </div>
            )}
            {wizPrimaryBodyMissingAttachmentPlaceholder && (
              <div className="alert alert-warning py-2 small mb-0">
                <AlertTriangle className="me-1" size={16} />
                Ci sono {wizAttachmentCount} allegato/i configurato/i ma il template non contiene
                il blocco "Elenco Allegati" né tutti i link singoli corrispondenti — usa i token
                nella toolbar sopra per inserirli, altrimenti il destinatario non potrà scaricarli.
              </div>
            )}
          </>
        )}

        {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && (
          <div className="card mt-3 border-light shadow-sm" style={{ background: '#f8f9fc' }}>
            <div className="card-body p-3">
              <h6 className="small fw-bold text-dark mb-3"><Smartphone className="me-2 text-primary" size={16} />Co-consegna su App IO</h6>
              {wizChannel === 'POSTAL' && ((!config.inadCheckEnabled && !wizPecReserveMailConfigId) || wizSingleMode) ? (
                <div className="form-text small text-muted mb-2">
                  La lettera cartacea non ha un formato riutilizzabile per una notifica push: oggetto e testo App IO vanno definiti a parte.
                </div>
              ) : (
                <div className="form-check mb-2">
                  <input
                    type="checkbox"
                    className="form-check-input"
                    id="wiz-appio-differentiate"
                    checked={wizAppIoDifferentiate}
                    onChange={e => setWizAppIoDifferentiate(e.target.checked)}
                  />
                  <label className="form-check-label small" htmlFor="wiz-appio-differentiate">
                    Differenzia oggetto e testo per App IO (altrimenti usa lo stesso {wizChannel === 'POSTAL' ? 'della PEC' : `di ${channelLabel(wizChannel)}`})
                  </label>
                </div>
              )}
              {wizAppIoDifferentiate && (
                <>
                  {templates.filter(t => t.type === 'APP_IO').length > 0 && (
                    <div className="mb-2">
                      <label className="form-label small">Carica da template</label>
                      <select
                        className="form-select form-select-sm"
                        value=""
                        onChange={e => {
                          const t = templates.find(x => x.id === e.target.value);
                          if (t) {
                            setWizAppIoSubjectOverride(t.subject);
                            setWizAppIoBodyOverride(t.bodyMarkdown);
                          }
                        }}
                      >
                        <option value="">-- Seleziona template App IO --</option>
                        {templates.filter(t => t.type === 'APP_IO').map(t => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="mb-2">
                    <label className="form-label small fw-bold">Oggetto App IO *</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      value={wizAppIoSubjectOverride}
                      onChange={e => setWizAppIoSubjectOverride(e.target.value)}
                      placeholder="Es: Avviso TARI - %%nominativo%%"
                      required
                    />
                  </div>
                  <div className="mb-0">
                    <label className="form-label small fw-bold">Testo App IO * (markdown)</label>
                    <textarea
                      className="form-control form-control-sm"
                      rows={3}
                      value={wizAppIoBodyOverride}
                      onChange={e => setWizAppIoBodyOverride(e.target.value)}
                      placeholder="Testo dedicato per il messaggio App IO..."
                      required
                    />
                  </div>
                  {wizAppIoBodyMissingAttachmentPlaceholder && (
                    <div className="alert alert-warning py-2 small mb-0 mt-2">
                      <AlertTriangle className="me-1" size={16} />
                      Ci sono {wizAttachmentCount} allegato/i configurato/i ma il testo App IO
                      differenziato non contiene "Elenco Allegati" né tutti i link singoli —
                      il destinatario non potrà scaricarli dalla notifica App IO.
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        <div className="mt-4 pt-3 border-top d-flex justify-content-between">
          <button className="btn btn-outline-secondary" onClick={() => setWizStep(wizSingleMode ? 1 : 3)}>
            <ArrowLeft className="me-1" size={16} /> Indietro
          </button>
          <button
            className="btn btn-primary"
            onClick={handleWizAdvanceToStep5}
            disabled={
              wizDraftSaving || (
                wizChannel === 'POSTAL' && wizAppIoMode === 'none' && !((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode)
                  ? false
                  : (
                      !wizSubject ||
                      ((wizChannel !== 'SEND' && (wizChannel !== 'POSTAL' || ((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode))) && isWizBodyEmpty(wizBody)) ||
                      wizAppIoBodyLenInvalid ||
                      wizAppIoSubjectLenInvalid ||
                      wizSubjectHasAttachmentPlaceholder ||
                      wizSendSubjectLenInvalid ||
                      wizSendSubjectColumnTooLong > 0 ||
                      wizPrimaryBodyMissingAttachmentPlaceholder ||
                      wizAppIoBodyMissingAttachmentPlaceholder ||
                      ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && wizAppIoDifferentiate && (!wizAppIoSubjectOverride || !wizAppIoBodyOverride))
                    )
              )
            }
          >
            {wizDraftSaving ? <><Loader2 className="icon-spin me-1" size={16} /> Salvataggio...</> : <>Riepilogo <ArrowRight className="ms-1" size={16} /></>}
          </button>
        </div>
      </div>

      {/* Right Column: Live Preview with Paging */}
      <WizRecipientPreviewPanel
        wizValidRows={wizValidRows}
        wizPreviewIndex={wizPreviewIndex}
        setWizPreviewIndex={setWizPreviewIndex}
        wizPreviewResult={wizPreviewResult}
        wizPreviewLoading={wizPreviewLoading}
        wizPreviewChannelTab={wizPreviewChannelTab}
        setWizPreviewChannelTab={setWizPreviewChannelTab}
        wizChannel={wizChannel}
        wizAppIoMode={wizAppIoMode}
        wizMapping={wizMapping}
        settInadCheckEnabled={config.inadCheckEnabled}
        wizPecReserveMailConfigId={wizPecReserveMailConfigId}
        wizSingleMode={wizSingleMode}
        wizPdfFiles={wizPdfFiles}
      />
    </div>
    </>
  );
}
