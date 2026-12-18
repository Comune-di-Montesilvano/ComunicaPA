// Wizard, invio di prova a un destinatario (Email, PEC, App IO, Postalizzazione con App IO/INAD).

import { ArrowLeft, CheckCircle2, ExternalLink, Info, Loader2, Send, TestTube } from 'lucide-react';
import { useApp } from '../../app-context';

export function StepTestSend(): React.JSX.Element {
  const { navigate, wizard } = useApp();
  const {
    handleWizTestSend, setWizStep, setWizTestForm, wizChannel, wizPostalTestAppIo,
    wizPostalTestInad, wizTestCampaignId, wizTestError, wizTestForm, wizTestHistory,
    wizTestSubmitting,
  } = wizard;
  return (
    <div style={{ maxWidth: '600px', margin: '0 auto' }}>
      <h4 className="h6 fw-bold text-dark mb-3"><TestTube className="text-primary me-2" size={16} />Invio di prova</h4>
      <p className="small text-muted mb-4">
        Modifica Codice Fiscale{(wizChannel === 'EMAIL' || wizChannel === 'PEC') ? ' e destinazione' : ''} per
        verificare l'esito reale dell'invio prima di lanciare la campagna. L'invio di prova usa il primo record
        del CSV caricato come base, sovrascrivendo solo i campi qui sotto.
      </p>
      {wizChannel === 'POSTAL' && (
        <div className="alert alert-info small d-flex gap-2 mb-3">
          <Info size={16} className="flex-shrink-0 mt-1" />
          <div>
            La prova sulla Postalizzazione <strong>non spedisce la raccomandata</strong>: arriva solo
            {wizPostalTestAppIo && wizPostalTestInad ? ' su App IO o via PEC, se il Codice Fiscale ha un domicilio digitale su INAD.' : wizPostalTestAppIo ? ' su App IO: usa un Codice Fiscale con App IO attivo.' : ' via PEC: usa un Codice Fiscale con un domicilio digitale su INAD.'}
          </div>
        </div>
      )}

      <div className="row g-3 mb-3">
        <div className="col-md-6">
          <label className="form-label small fw-bold">Codice Fiscale *</label>
          <input
            type="text"
            className="form-control form-control-sm"
            value={wizTestForm.codiceFiscale}
            onChange={(e) => setWizTestForm((prev) => ({ ...prev, codiceFiscale: e.target.value.toUpperCase() }))}
          />
        </div>

        {wizChannel === 'EMAIL' && (
          <div className="col-md-6">
            <label className="form-label small fw-bold">Indirizzo E-mail *</label>
            <input
              type="email"
              className="form-control form-control-sm"
              value={wizTestForm.email}
              onChange={(e) => setWizTestForm((prev) => ({ ...prev, email: e.target.value }))}
            />
          </div>
        )}

        {wizChannel === 'PEC' && (
          <div className="col-md-6">
            <label className="form-label small fw-bold">Indirizzo PEC *</label>
            <input
              type="email"
              className="form-control form-control-sm"
              value={wizTestForm.pec}
              onChange={(e) => setWizTestForm((prev) => ({ ...prev, pec: e.target.value }))}
            />
          </div>
        )}

      </div>

      {wizTestError && (
        <div className="alert alert-danger py-2 small">{wizTestError}</div>
      )}

      <div className="mt-4 pt-3 border-top d-flex justify-content-between">
        <button
          type="button"
          className="btn btn-outline-secondary"
          onClick={() => setWizStep(6)}
          disabled={wizTestSubmitting}
        >
          <ArrowLeft className="me-1" size={16} /> Indietro
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleWizTestSend}
          disabled={wizTestSubmitting || !wizTestForm.codiceFiscale.trim()}
        >
          {wizTestSubmitting ? (
            <><Loader2 className="icon-spin me-1" size={16} />Invio...</>
          ) : (
            <><Send className="me-1" size={16} />Invia</>
          )}
        </button>
      </div>

      {wizTestHistory.length > 0 && (
        <div className="mt-4 pt-3 border-top">
          <div className="d-flex justify-content-between align-items-center mb-2">
            <h6 className="small fw-bold text-dark mb-0">Invii di prova in questa sessione</h6>
            {wizTestCampaignId && (
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={() => { navigate({ view: 'campaign-detail', campaignId: wizTestCampaignId }); }}
                title="La campagna di prova riusa lo stesso destinatario tra invii successivi: qui vedi lo storico completo, non solo quello di questa sessione"
              >
                <ExternalLink className="me-1" size={16} />Vedi dettaglio test
              </button>
            )}
          </div>
          <ul className="list-unstyled small mb-0">
            {wizTestHistory.map((h) => (
              <li key={h.attemptId} className="mb-1">
                <CheckCircle2 className="text-success me-1" size={16} />
                <strong>{h.codiceFiscale}</strong> — {new Date(h.sentAt).toLocaleString('it-IT')}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
