// Wizard, passo 6: riepilogo, anteprima, firme (SEND) e lancio.

import { AlertTriangle, ArrowLeft, CheckCircle2, Info, Loader2, Paperclip, Send, Smartphone, TestTube } from 'lucide-react';
import { ADMIN_API_BASE } from '../../api';
import { SignaturePanel } from '../../components/signature/SignaturePanel';
import { ConfirmButton } from '../../components/ui/ConfirmButton';
import { WizAddressAttachmentPreviewPanel, WizAttachmentInlinePreview, WizRecipientPreviewPanel } from './WizardPreviews';
import { SEND_SUBJECT_MAX, wizDisplayStep } from '../../wizard-rules';
import { useApp } from '../../app-context';

export function StepSummary(): React.JSX.Element {
  const { apiFetch, config, role, token, username, wizard } = useApp();
  const {
    handleWizLaunch, wizLaunchNeedsUnsignedConfirm, wizUnsignedLaunchPrompt, setWizCampaignAccessReload, setWizPreviewChannelTab, setWizPreviewIndex,
    setWizStep, setWizSubject, syncAndGoToStep, wizAccess, wizAppIoMode, wizAttachments,
    wizCampaignId, wizChannel, wizCsvFile, wizGroupChannels, wizGroupIndex, wizMapping, wizName,
    wizPdfFiles, wizPostalAddressColumn, wizPostalMunicipalityColumn, wizPostalProvinceColumn,
    wizPostalZipColumn, wizPreviewChannelTab, wizPreviewIndex, wizPreviewLoading, wizPreviewResult,
    wizSendSubjectLenInvalid, wizSending, wizSignatureJobStatus, wizSingleMode,
    wizSingleNeedsTemplateStep, wizSubject, wizTestAttachmentReady, wizTestSendAllowed,
    wizUploadProgress, wizValidRows, wizValidationErrors,
  } = wizard;
  return (
    <div>
      <h4 className="h6 fw-bold text-dark mb-3"><CheckCircle2 className="text-success me-2" size={16} />Passo {wizDisplayStep(6, wizSingleMode)}: Anteprima e Invio</h4>

      {wizGroupChannels.length > 0 && (
        <div className="alert alert-info d-flex align-items-center gap-2 mb-3">
          <Info size={16} />
          <div>
            Lancio multicanale: canale <strong>{wizChannel}</strong> ({wizGroupIndex + 1} di {wizGroupChannels.length}) — {wizGroupChannels.join(', ')}.
          </div>
        </div>
      )}

      {wizChannel === 'SEND' && !wizSingleMode && wizCampaignId && (
        <SignaturePanel
          apiFetch={apiFetch}
          token={token!}
          adminApiBase={ADMIN_API_BASE}
          campaignId={wizCampaignId}
          status={wizSignatureJobStatus}
          canReadAttachments={wizAccess?.canReadAttachments ?? true}
          canEditSigner={role === 'admin' || (!!wizAccess && wizAccess.createdBy === username)}
          signerUsername={wizAccess?.signerUsername ?? null}
          signerDisplayName={wizAccess?.signerDisplayName ?? null}
          onSignerChanged={() => setWizCampaignAccessReload((n) => n + 1)}
        />
      )}

      <div className="mb-4 pb-3 border-bottom d-flex justify-content-between">
        <button
          className="btn btn-outline-secondary"
          onClick={() => setWizStep(wizSingleMode ? (wizSingleNeedsTemplateStep ? 4 : 1) : 5)}
          disabled={wizSending}
        >
          <ArrowLeft className="me-1" size={16} /> Indietro
        </button>
        <div className="d-flex gap-2">
          {wizTestSendAllowed && (
            <button
              type="button"
              className="btn btn-outline-primary"
              onClick={async () => {
                // Unica transizione forward del wizard che non sincronizzava prima di
                // navigare: se l'operatore modifica l'oggetto/testo a step4, torna
                // indietro da step6 e preme "Avvia Test" senza mai ripassare da un
                // bottone "Avanti", il test veniva lanciato con il channelConfig
                // ancora persistito (stale) mentre l'anteprima mostrava già il nuovo
                // valore in locale — invio disallineato dalla preview.
                await syncAndGoToStep(7);
              }}
              disabled={wizSending || !wizCampaignId || !wizTestAttachmentReady}
              title={!wizCampaignId ? (wizSingleMode ? 'Completa prima il Passo 1 (Allegati)' : 'Completa prima il passo Upload Allegati') : (!wizTestAttachmentReady ? `Allegato mancante per il primo destinatario — verifica il Passo ${wizSingleMode ? 1 : 5}` : undefined)}
            >
              <TestTube className="me-1" size={16} />Avvia Test
            </button>
          )}
          <ConfirmButton
            className="btn btn-success"
            confirmLabel="Confermi il lancio?"
            when={wizLaunchNeedsUnsignedConfirm}
            warning={wizUnsignedLaunchPrompt}
            onConfirm={handleWizLaunch}
            disabled={wizSending || (wizSingleMode && !wizSingleNeedsTemplateStep && (!wizSubject.trim() || wizSendSubjectLenInvalid)) || (wizChannel === 'SEND' && !wizSingleMode && (!wizSignatureJobStatus || wizSignatureJobStatus.status !== 'done'))}
          >
            {wizSending ? (
              <>
                <Loader2 className="icon-spin me-1" size={16} />
                {wizUploadProgress ? `${wizUploadProgress.label}...` : 'Spedizione in corso...'}
              </>
            ) : (
              <><Send className="me-1" size={16} />Conferma ed Avvia Campagna</>
            )}
          </ConfirmButton>
        </div>
      </div>

      <div className="border rounded bg-light p-4 mb-4" style={{ fontSize: '0.9rem' }}>
        <div className="mb-2"><strong>Nome Campagna:</strong> {wizName}</div>
        <div className="mb-2"><strong>Canale di Trasmissione:</strong> {wizChannel}</div>
        {wizSingleMode && !wizSingleNeedsTemplateStep && (
          <div className="mb-3">
            <label className="form-label small fw-bold mb-1" htmlFor="wiz_single_final_subject">
              Oggetto della Comunicazione <span className="text-danger">*</span>
            </label>
            <input
              id="wiz_single_final_subject"
              type="text"
              className="form-control form-control-sm"
              style={{ maxWidth: '480px' }}
              placeholder="Es: Avviso Scadenza TARI 2026"
              value={wizSubject}
              onChange={e => setWizSubject(e.target.value)}
              aria-invalid={wizSendSubjectLenInvalid || undefined}
            />
            {wizChannel === 'SEND' && (
              <div className={`form-text small ${wizSendSubjectLenInvalid ? 'text-danger' : 'text-muted'}`}>
                {wizSubject.length}/{SEND_SUBJECT_MAX} caratteri: SEND rifiuta oggetti più lunghi.
              </div>
            )}
          </div>
        )}
        <div className="mb-2"><strong>File Destinatari:</strong> {wizCsvFile?.name} (<strong>{wizValidRows.length}</strong> record pronti per l'invio)</div>
        {wizValidationErrors.length > 0 && (
          <div className="mb-2 text-warning">
            <AlertTriangle className="me-1" size={16} /> {wizValidationErrors.length} righe verranno escluse perché non hanno superato i controlli formali.
          </div>
        )}
        {wizPdfFiles.length > 0 && (
          <div className="mb-2 text-primary">
            <Paperclip className="me-1" size={16} /> Allegati PDF caricati: <strong>{wizPdfFiles.length} file</strong>
          </div>
        )}
        {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && (
          <div className="mb-2 text-success">
            <Smartphone className="me-1" size={16} /> Co-delivery App IO configurata ({wizAppIoMode === 'exclusive' ? 'esclusiva' : 'invio parallelo per utenti abilitati'})
          </div>
        )}
        <div className="mt-3 pt-3 border-top">
          {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'APP_IO') ? (() => {
            // Nessun allegato configurato esplicitamente (wizAttachments vuoto):
            // stesso fallback legacy del backend (resolveCustomAttachmentFilename,
            // attachment.service.ts) — scansiona la riga corrente e usa la prima
            // colonna il cui valore termina in .pdf, etichetta fissa allineata al
            // testo generato da processTemplate per questo stesso caso.
            const currentRow = wizValidRows[wizPreviewIndex];
            let effectiveAttachments = wizAttachments;
            if (effectiveAttachments.length === 0 && currentRow) {
              const legacyKey = Object.keys(currentRow).find(
                k => currentRow[k]?.toLowerCase().endsWith('.pdf')
              );
              if (legacyKey) {
                effectiveAttachments = [{ key: legacyKey, label: 'Documento principale.pdf' }];
              }
            }
            return (
              <div className="row g-3">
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
                  wizSingleMode={wizSingleMode}
                  wizPdfFiles={wizPdfFiles}
                  fullWidth={effectiveAttachments.length === 0 || !currentRow}
                  widthClass="col-lg-5"
                />
                {effectiveAttachments.length > 0 && currentRow && (
                  <div className="col-lg-7">
                    {effectiveAttachments.map((entry, idx) => (
                      <WizAttachmentInlinePreview
                        key={entry.key || idx}
                        campaignId={wizCampaignId}
                        row={currentRow}
                        attachmentEntry={entry}
                        apiFetch={apiFetch}
                        bordered={false}
                        singleMode={wizSingleMode}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })() : (
            <WizAddressAttachmentPreviewPanel
              wizValidRows={wizValidRows}
              wizPreviewIndex={wizPreviewIndex}
              setWizPreviewIndex={setWizPreviewIndex}
              wizPostalAddressColumn={wizPostalAddressColumn}
              wizPostalMunicipalityColumn={wizPostalMunicipalityColumn}
              wizPostalZipColumn={wizPostalZipColumn}
              wizPostalProvinceColumn={wizPostalProvinceColumn}
              wizAttachments={wizAttachments}
              campaignId={wizCampaignId}
              apiFetch={apiFetch}
              singleMode={wizSingleMode}
            />
          )}
        </div>
      </div>

      {wizChannel === 'SEND' && !wizSingleMode && wizCampaignId && (
        <SignaturePanel
          apiFetch={apiFetch}
          token={token!}
          adminApiBase={ADMIN_API_BASE}
          campaignId={wizCampaignId}
          status={wizSignatureJobStatus}
          canReadAttachments={wizAccess?.canReadAttachments ?? true}
          canEditSigner={role === 'admin' || (!!wizAccess && wizAccess.createdBy === username)}
          signerUsername={wizAccess?.signerUsername ?? null}
          signerDisplayName={wizAccess?.signerDisplayName ?? null}
          onSignerChanged={() => setWizCampaignAccessReload((n) => n + 1)}
        />
      )}

      <div className="mt-4 pt-3 border-top d-flex justify-content-between">
        <button
          className="btn btn-outline-secondary"
          onClick={() => setWizStep(wizSingleMode ? (wizSingleNeedsTemplateStep ? 4 : 1) : 5)}
          disabled={wizSending}
        >
          <ArrowLeft className="me-1" size={16} /> Indietro
        </button>
        <div className="d-flex gap-2">
          {wizTestSendAllowed && (
            <button
              type="button"
              className="btn btn-outline-primary"
              onClick={async () => {
                // Unica transizione forward del wizard che non sincronizzava prima di
                // navigare: se l'operatore modifica l'oggetto/testo a step4, torna
                // indietro da step6 e preme "Avvia Test" senza mai ripassare da un
                // bottone "Avanti", il test veniva lanciato con il channelConfig
                // ancora persistito (stale) mentre l'anteprima mostrava già il nuovo
                // valore in locale — invio disallineato dalla preview.
                await syncAndGoToStep(7);
              }}
              disabled={wizSending || !wizCampaignId || !wizTestAttachmentReady}
              title={!wizCampaignId ? (wizSingleMode ? 'Completa prima il Passo 1 (Allegati)' : 'Completa prima il passo Upload Allegati') : (!wizTestAttachmentReady ? `Allegato mancante per il primo destinatario — verifica il Passo ${wizSingleMode ? 1 : 5}` : undefined)}
            >
              <TestTube className="me-1" size={16} />Avvia Test
            </button>
          )}
          <ConfirmButton
            className="btn btn-success"
            confirmLabel="Confermi il lancio?"
            when={wizLaunchNeedsUnsignedConfirm}
            warning={wizUnsignedLaunchPrompt}
            onConfirm={handleWizLaunch}
            disabled={wizSending || (wizSingleMode && !wizSingleNeedsTemplateStep && (!wizSubject.trim() || wizSendSubjectLenInvalid)) || (wizChannel === 'SEND' && !wizSingleMode && (!wizSignatureJobStatus || wizSignatureJobStatus.status !== 'done'))}
          >
            {wizSending ? (
              <>
                <Loader2 className="icon-spin me-1" size={16} />
                {wizUploadProgress ? `${wizUploadProgress.label}...` : 'Spedizione in corso...'}
              </>
            ) : (
              <><Send className="me-1" size={16} />Conferma ed Avvia Campagna</>
            )}
          </ConfirmButton>
        </div>
      </div>
    </div>
  );
}
