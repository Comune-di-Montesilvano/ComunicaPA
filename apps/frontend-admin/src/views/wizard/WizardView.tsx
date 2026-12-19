// Wizard nuova campagna / invio singolo / bozza: intestazione, step-bar e passi.
// Tutto lo stato e i flussi vivono in useWizardStore (App): qui solo il
// riferimento al campo Oggetto per l'inserimento dei segnaposto.

import { Check, Lock, Wand2, X } from 'lucide-react';
import { useRef } from 'react';
import { useApp } from '../../app-context';
import { StepSingleRecipients } from './StepSingleRecipients';
import { StepSetup } from './StepSetup';
import { StepUpload } from './StepUpload';
import { StepMapping } from './StepMapping';
import { StepTemplate } from './StepTemplate';
import { StepAttachments } from './StepAttachments';
import { StepSummary } from './StepSummary';
import { StepTestSend } from './StepTestSend';
import { wizSkipsAttachmentsStep } from '../../wizard-rules';

export function WizardView(): React.JSX.Element {
  const { navigate, route, wizard } = useApp();
  const {
    handleWizManualSubmit, setWizCampaignId, setWizStep, setWizSubject,
    syncAndGoToStep, wizCampaignId, wizCsvHeaders, wizLastSyncedHeaders,
    wizLastSyncedMapping, wizMapping, wizMaxReachedStep, wizSingleMode, wizSingleNeedsTemplateStep,
    wizLoadingDraft, wizStep, wizTestSendAllowed, wizAttachmentCount,
  } = wizard;
  // Massivo senza allegati (Passo 3): nessun passo 5 da mostrare, Anteprima diventa il quinto.
  const skipAttachmentsStep = wizSkipsAttachmentsStep(wizSingleMode, wizAttachmentCount);
  const draftRouteId = route.view === 'invio-massivo-wizard' && route.draftId ? route.draftId : null;
  const subjectInputRef = useRef<HTMLInputElement>(null);

  const insertTokenIntoSubject = (token: string) => {
    const input = subjectInputRef.current;
    if (!input) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    const value = input.value;
    const newValue = value.substring(0, start) + ` ${token} ` + value.substring(end);
    setWizSubject(newValue);
    setTimeout(() => {
      input.focus();
      const newCursorPos = start + token.length + 2; // +2 for surrounding spaces
      input.setSelectionRange(newCursorPos, newCursorPos);
    }, 0);
  };

  if (draftRouteId !== null && wizLoadingDraft === draftRouteId) {
    return (
      <div className="card shadow-sm bg-white p-4 text-center text-muted" role="status">
        <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
        Caricamento bozza…
      </div>
    );
  }

  return (
    <div className="card shadow-sm bg-white p-4">
      {/* Step Navigation Indicators */}
      <div className="d-flex justify-content-between align-items-center mb-4 border-bottom pb-3">
        <div className="d-flex align-items-center gap-2">
          <h3 className="h5 mb-0 fw-bold text-dark"><Wand2 className="me-2 text-primary" />Procedura Guidata Campagna</h3>
        </div>
        <div className="d-flex gap-2">
          <button className="btn btn-outline-secondary btn-sm" onClick={() => {
            // Wizard mai salvato: la sua voce esce dalla cronologia (replace).
            navigate({ view: 'invio-massivo' }, wizCampaignId ? undefined : { origin: 'auto', intent: 'leave-wizard' });
            setWizCampaignId(null);
          }}>
            <X className="me-1" /> Annulla
          </button>
        </div>
      </div>

      {/* Steps Progress Header — clickable when already visited */}
      <div className="d-flex justify-content-between mb-4 text-center" style={{ fontSize: '0.82rem' }}>
        {(wizSingleMode
          ? (wizSingleNeedsTemplateStep
              ? [
                  { n: 1, label: '1. Dettagli & Destinatario' },
                  { n: 4, label: '2. Template' },
                  { n: 6, label: '3. Anteprima e Invio' },
                ]
              : [
                  { n: 1, label: '1. Dettagli & Destinatario' },
                  { n: 6, label: '2. Anteprima e Invio' },
                ])
          : [
              { n: 1, label: '1. Dettagli & Canale' },
              { n: 2, label: '2. Caricamento File' },
              { n: 3, label: '3. Mappatura & Validazione' },
              { n: 4, label: '4. Template & Anteprima' },
              ...(skipAttachmentsStep
                ? [{ n: 6, label: '5. Anteprima e Invio' }]
                : [
                    { n: 5, label: '5. Upload Allegati' },
                    { n: 6, label: '6. Anteprima e Invio' },
                  ]),
            ]
        ).map(({ n, label }) => {
          const isBackward = n < wizStep;
          const isMaxReached = n <= wizMaxReachedStep;
          const forwardGateApplies = n >= 4;
          const structureUnchanged =
            wizLastSyncedHeaders !== null &&
            JSON.stringify(wizCsvHeaders) === JSON.stringify(wizLastSyncedHeaders) &&
            JSON.stringify(wizMapping) === JSON.stringify(wizLastSyncedMapping);

          const clickable = isBackward || (isMaxReached && (!forwardGateApplies || structureUnchanged));

          return (
            <div
              key={n}
              className={`col pb-2 border-bottom-2 wiz-steps-item ${wizStep === n ? 'is-current' : n < wizStep ? 'is-done' : ''} ${
                wizStep === n
                  ? 'border-primary fw-bold text-primary border-bottom'
                  : clickable
                  ? 'border-success text-success fw-semibold border-bottom'
                  : n <= wizMaxReachedStep
                  ? 'border-secondary text-muted border-bottom opacity-75'
                  : 'text-muted'
              }`}
              style={{
                cursor: clickable ? 'pointer' : n <= wizMaxReachedStep ? 'not-allowed' : 'default',
                userSelect: 'none',
                transition: 'color 0.15s'
              }}
              onClick={async () => {
                if (n < wizStep) {
                  setWizStep(n);
                } else if (clickable) {
                  if (wizSingleMode && wizStep === 1) {
                    // In modalità singola solo handleWizSingleSubmit ricostruisce il
                    // CSV/allegati/mappatura sintetici dai campi del form (Step 1) —
                    // syncWizDraftAndRecipients da solo non lo fa. Senza passare da qui,
                    // un click in avanti sulla tab-bar dopo un'edit allo Step 1 perdeva
                    // silenziosamente la modifica (finding 3 review finale).
                    await handleWizManualSubmit(n);
                  } else {
                    await syncAndGoToStep(n);
                  }
                }
              }}
              title={
                wizStep === n
                  ? undefined
                  : clickable
                  ? `Vai al passo ${n}`
                  : n <= wizMaxReachedStep
                  ? 'Le colonne del file sono cambiate — ripassa dalla Mappatura per confermare'
                  : undefined
              }
            >
              {wizStep !== n && clickable && <Check className="me-1" style={{ fontSize: '0.7rem' }} />}
              {wizStep !== n && n <= wizMaxReachedStep && !clickable && <Lock className="me-1" style={{ fontSize: '0.7rem' }} />}
              {label}
            </div>
          );
        })}
      </div>

      {/* Corpo dello step: scorre avanti/indietro al cambio di passo (motion.css bo-wiz-step) */}
      <div className="wiz-step-body">
      {wizStep === 1 && wizSingleMode && <StepSingleRecipients />}

      {/* STEP 1: DETTAGLI & CANALE */}
      {wizStep === 1 && !wizSingleMode && <StepSetup />}

      {/* STEP 2: CARICAMENTO FILE (o DESTINATARIO in wizSingleMode) */}
      {wizStep === 2 && !wizSingleMode && <StepUpload />}

      {/* STEP 3: MAPPATURA & VALIDAZIONE */}
      {wizStep === 3 && <StepMapping />}

      {/* STEP 4: TEMPLATE & ANTEPRIMA */}
      {wizStep === 4 && <StepTemplate insertTokenIntoSubject={insertTokenIntoSubject} subjectInputRef={subjectInputRef} />}

      {/* STEP 5: UPLOAD ALLEGATI */}
      {/* Difensivo: in modalità singola questo step non esiste nella step-bar
          ([1,4,6]) — irraggiungibile a fix di handleWizAdvanceToStep5 applicato,
          ma guardia aggiuntiva per non renderlo mai raggiungibile in futuro. */}
      {!wizSingleMode && wizStep === 5 && <StepAttachments />}

      {/* STEP 6: ANTEPRIMA E INVIO */}
      {wizStep === 6 && <StepSummary />}

      {wizStep === 7 && wizTestSendAllowed && <StepTestSend />}
      </div>
    </div>
  );
}
