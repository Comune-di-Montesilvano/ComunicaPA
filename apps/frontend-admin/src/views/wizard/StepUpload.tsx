// Wizard massivo, passo 2: caricamento del file CSV dei destinatari.

import { ArrowLeft, ArrowRight, CheckCircle2, FileSpreadsheet, Trash2 } from 'lucide-react';
import { useApp } from '../../app-context';

export function StepUpload(): React.JSX.Element {
  const { wizard } = useApp();
  const {
    handleWizCsvChange, parseCsvFile, setWizAttachments, setWizCsvFile, setWizCsvHasHeaders,
    setWizCsvHeaders, setWizCsvRows, setWizMapping, setWizStep, syncAndGoToStep, wizCsvFile,
    wizCsvHasHeaders, wizCsvRows,
  } = wizard;
  return (
    <div style={{ maxWidth: '600px', margin: '0 auto' }}>
      <h4 className="h6 fw-bold text-dark mb-3">Passo 2: Caricamento File Destinatari (CSV)</h4>

      <div className="mb-4 pb-3 border-bottom d-flex justify-content-between">
        <button className="btn btn-outline-secondary" onClick={() => setWizStep(1)}>
          <ArrowLeft className="me-1" /> Indietro
        </button>
        <button
          className="btn btn-primary"
          onClick={async () => {
            await syncAndGoToStep(3);
          }}
          disabled={!wizCsvFile}
        >
          Avanti <ArrowRight className="ms-1" />
        </button>
      </div>

      <div className="p-4 border rounded bg-light text-center mb-4">
        <FileSpreadsheet className="text-muted mb-3" size={32} />
        <p className="small text-muted mb-3">Seleziona il file CSV contenente l'elenco dei destinatari della campagna.</p>
        {wizCsvFile ? (
          <div className="d-flex flex-column align-items-center mt-3">
            <div className="badge bg-success p-2 mb-2">
              <CheckCircle2 className="me-1" /> {wizCsvFile.name} ({wizCsvRows.length} righe rilevate)
            </div>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger px-2"
              onClick={() => {
                setWizCsvFile(null);
                setWizCsvHeaders([]);
                setWizCsvRows([]);
                setWizMapping({ codice_fiscale: '', full_name: '', full_name_2: '', email: '', pec: '', subject: '', externalId: '' });
                setWizAttachments([]);
                const input = document.getElementById('wiz_csv_input') as HTMLInputElement;
                if (input) input.value = '';
              }}
            >
              <Trash2 className="me-1" /> Rimuovi file
            </button>
          </div>
        ) : (
          <input
            type="file"
            id="wiz_csv_input"
            accept=".csv"
            className="form-control form-control-sm mx-auto"
            style={{ maxWidth: '350px' }}
            onChange={handleWizCsvChange}
          />
        )}
        <div className="form-check d-flex justify-content-center gap-2 mt-3">
          <input
            type="checkbox"
            className="form-check-input"
            id="wiz_csv_headers"
            checked={wizCsvHasHeaders}
            onChange={e => {
              const checked = e.target.checked;
              setWizCsvHasHeaders(checked);
              if (wizCsvFile) {
                parseCsvFile(wizCsvFile, checked);
              }
            }}
          />
          <label className="form-check-label small text-muted" htmlFor="wiz_csv_headers">
            Il file CSV contiene una riga di intestazione (Header)
          </label>
        </div>
      </div>



      <div className="mt-4 pt-3 border-top d-flex justify-content-between">
        <button className="btn btn-outline-secondary" onClick={() => setWizStep(1)}>
          <ArrowLeft className="me-1" /> Indietro
        </button>
        <button
          className="btn btn-primary"
          onClick={async () => {
            await syncAndGoToStep(3);
          }}
          disabled={!wizCsvFile}
        >
          Avanti <ArrowRight className="ms-1" />
        </button>
      </div>
    </div>
  );
}
