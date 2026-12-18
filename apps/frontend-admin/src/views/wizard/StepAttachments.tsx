// Wizard massivo, passo 5: upload degli allegati referenziati dal CSV.

import { AlertCircle, ArrowLeft, ArrowRight, Check, FileText, List, Loader2, Paperclip, Search, Upload, X } from 'lucide-react';
import { useApp } from '../../app-context';

export function StepAttachments(): React.JSX.Element {
  const { wizard } = useApp();
  const {
    handleWizUploadAttachments, setWizAttachmentFilter, setWizAttachmentSearch, setWizPdfFiles,
    setWizStep, syncAndGoToStep, wizAttachmentFilter, wizAttachmentProgress, wizAttachmentSearch,
    wizAttachments, wizChannel, wizPdfFiles, wizSending, wizUploadProgress,
    wizUploadedAttachmentFiles, wizValidRows,
  } = wizard;
  const expectedSet = new Set<string>();
  wizValidRows.forEach(row => {
    wizAttachments.forEach(entry => {
      const val = row[entry.key];
      if (val) {
        expectedSet.add(val);
      }
    });
  });

  const isAvantiDisabled = wizSending || (
    wizAttachmentProgress !== null &&
    wizAttachmentProgress.expected > 0 &&
    wizAttachmentProgress.present < wizAttachmentProgress.expected
  );

  return (
    <div style={{ maxWidth: '600px', margin: '0 auto' }}>
      <h4 className="h6 fw-bold text-dark mb-3"><Paperclip className="text-warning me-2" size={16} />Passo 5: Upload Allegati</h4>

      {wizChannel === 'SEND' && (
        <div className="alert alert-info d-flex align-items-start gap-2 mb-3">
          <AlertCircle size={16} className="mt-1 flex-shrink-0" />
          <div>
            I file devono essere firmati digitalmente in formato <strong>PAdES</strong> (firma integrata nel PDF stesso — il formato prodotto dalla maggior parte dei software di firma su documenti .pdf). Il formato .p7m non è utilizzabile su SEND. Un allegato non firmato correttamente viene rilevato dalla verifica automatica dopo il caricamento.
          </div>
        </div>
      )}

      <div className="mb-4 pb-3 border-bottom d-flex justify-content-between">
        <button
          className="btn btn-outline-secondary"
          onClick={() => setWizStep(4)}
          disabled={wizSending}
        >
          <ArrowLeft className="me-1" size={16} /> Indietro
        </button>
        <div className="d-flex gap-2">
          <button
            className="btn btn-outline-warning"
            onClick={handleWizUploadAttachments}
            disabled={wizSending || wizPdfFiles.length === 0}
          >
            {wizSending ? (
              <>
                <Loader2 className="icon-spin me-1" size={16} />
                {wizUploadProgress ? `${wizUploadProgress.label}...` : 'Caricamento...'}
              </>
            ) : (
              <><Upload className="me-1" size={16} /> Carica Allegati</>
            )}
          </button>
          <button
            className="btn btn-primary"
            onClick={async () => {
              await syncAndGoToStep(6);
            }}
            disabled={isAvantiDisabled}
          >
            Avanti <ArrowRight className="ms-1" size={16} />
          </button>
        </div>
      </div>

      <p className="small text-muted mb-3">
        Carica gli allegati configurati al Passo 3 sul server prima di procedere al riepilogo.
        Necessario anche per poter usare "Avvia Test" al passo successivo.
      </p>

      <div className="card shadow-sm border-warning mb-4">
        <div className="card-header bg-warning-subtle py-2">
          <h5 className="card-title small fw-bold mb-0 text-warning-emphasis">
            <Paperclip className="me-1" size={16} /> Carica gli Allegati PDF per questa Spedizione
          </h5>
        </div>
        <div className="card-body p-3">
          <p className="small text-muted mb-2">
            Seleziona o trascina qui i file PDF degli avvisi individuali (es. estratti dal desktop) oppure
            un unico file ZIP che li contiene tutti (consigliato per molti destinatari).
            Il nome del file PDF deve corrispondere a quello indicato nella colonna mappata del CSV.
          </p>
          <input
            id="wiz_pdf_input"
            type="file"
            accept=".pdf,.zip"
            multiple
            className="form-control form-control-sm"
            onChange={e => setWizPdfFiles(Array.from(e.target.files || []))}
          />
          <div className="form-text small text-muted">Puoi selezionare e caricare più file PDF o uno ZIP contemporaneamente.</div>
          {wizPdfFiles.length > 0 && (
            <div className="badge bg-primary mt-2 p-2 w-100 text-start">
              <FileText className="me-1" size={16} /> {wizPdfFiles.length} allegati pronti per il caricamento
            </div>
          )}
        </div>
      </div>

      {wizUploadProgress && (
        <div className="mb-3">
          <div className="d-flex justify-content-between small text-muted mb-1">
            <span>{wizUploadProgress.label}...</span>
            <span>
              {(wizUploadProgress.loaded / (1024 * 1024)).toFixed(1)} / {(wizUploadProgress.total / (1024 * 1024)).toFixed(1)} MB
              {' '}({wizUploadProgress.total > 0 ? Math.round((wizUploadProgress.loaded / wizUploadProgress.total) * 100) : 0}%)
            </span>
          </div>
          <div className="progress" style={{ height: '8px' }}>
            <div
              className="progress-bar"
              role="progressbar"
              style={{ width: `${wizUploadProgress.total > 0 ? Math.min(100, (wizUploadProgress.loaded / wizUploadProgress.total) * 100) : 0}%` }}
            />
          </div>
        </div>
      )}

      {wizAttachmentProgress && wizAttachmentProgress.expected > 0 && (
        <div className="mb-3">
          <div className="d-flex justify-content-between small text-muted mb-1">
            <span>Allegati: {wizAttachmentProgress.present} di {wizAttachmentProgress.expected} presenti</span>
            <span>
              {wizAttachmentProgress.expected > 0 ? Math.round((wizAttachmentProgress.present / wizAttachmentProgress.expected) * 100) : 0}%
            </span>
          </div>
          <div className="progress" style={{ height: '8px' }}>
            <div
              className="progress-bar bg-success"
              role="progressbar"
              style={{ width: `${wizAttachmentProgress.expected > 0 ? Math.min(100, (wizAttachmentProgress.present / wizAttachmentProgress.expected) * 100) : 0}%` }}
            />
          </div>
        </div>
      )}

      {expectedSet.size > 0 && (() => {
        const expectedList = Array.from(expectedSet);
        const filteredList = expectedList.filter(filename => {
          const isPresent = wizUploadedAttachmentFiles?.includes(filename) ?? false;
          const matchesSearch = filename.toLowerCase().includes(wizAttachmentSearch.toLowerCase());
          if (wizAttachmentFilter === 'present') return isPresent && matchesSearch;
          if (wizAttachmentFilter === 'missing') return !isPresent && matchesSearch;
          return matchesSearch;
        });

        const totalPresent = expectedList.filter(f => wizUploadedAttachmentFiles?.includes(f)).length;
        const totalMissing = expectedList.length - totalPresent;

        return (
          <div className="card shadow-sm mt-3 mb-4">
            <div className="card-header bg-light py-2 d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2">
              <h6 className="card-title small fw-bold mb-0 text-dark">
                <List className="me-1 text-primary" size={16} /> Verifica Allegati Richiesti ({expectedList.length})
              </h6>
              <div className="d-flex gap-2">
                <div className="btn-group btn-group-xs" style={{ fontSize: '0.75rem' }}>
                  <button
                    type="button"
                    className={`btn btn-xs btn-outline-secondary py-0 px-2 ${wizAttachmentFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setWizAttachmentFilter('all')}
                  >
                    Tutti
                  </button>
                  <button
                    type="button"
                    className={`btn btn-xs btn-outline-success py-0 px-2 ${wizAttachmentFilter === 'present' ? 'active' : ''}`}
                    onClick={() => setWizAttachmentFilter('present')}
                  >
                    Caricati ({totalPresent})
                  </button>
                  <button
                    type="button"
                    className={`btn btn-xs btn-outline-danger py-0 px-2 ${wizAttachmentFilter === 'missing' ? 'active' : ''}`}
                    onClick={() => setWizAttachmentFilter('missing')}
                  >
                    Mancanti ({totalMissing})
                  </button>
                </div>
              </div>
            </div>
            <div className="p-2 border-bottom bg-light">
              <div className="input-group input-group-sm">
                <span className="input-group-text bg-white border-end-0">
                  <Search className="text-muted" size={16} />
                </span>
                <input
                  type="text"
                  placeholder="Cerca file per nome..."
                  className="form-control border-start-0"
                  value={wizAttachmentSearch}
                  onChange={e => setWizAttachmentSearch(e.target.value)}
                />
                {wizAttachmentSearch && (
                  <button
                    className="btn btn-outline-secondary"
                    type="button"
                    onClick={() => setWizAttachmentSearch('')}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            </div>
            <div className="card-body p-0" style={{ maxHeight: '200px', overflowY: 'auto' }}>
              <ul className="list-group list-group-flush small">
                {filteredList.length === 0 ? (
                  <li className="list-group-item text-center text-muted py-3">
                    Nessun allegato corrisponde ai criteri di ricerca.
                  </li>
                ) : (
                  filteredList.slice(0, 50).map(filename => {
                    const isPresent = wizUploadedAttachmentFiles?.includes(filename) ?? false;
                    return (
                      <li key={filename} className="list-group-item d-flex justify-content-between align-items-center py-2">
                        <span className="text-truncate" style={{ maxWidth: '80%' }}>
                          <FileText className="me-2 text-danger" size={16} /> {filename}
                        </span>
                        {isPresent ? (
                          <span className="badge bg-success-subtle text-success border border-success">
                            <Check className="me-1" size={16} /> Caricato
                          </span>
                        ) : (
                          <span className="badge bg-danger-subtle text-danger border border-danger">
                            <X className="me-1" size={16} /> Mancante
                          </span>
                        )}
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
            {filteredList.length > 50 && (
              <div className="card-footer bg-light text-center text-muted small py-1 border-top">
                Mostrati i primi 50 di {filteredList.length} allegati filtrati. Usa la ricerca per raffinare.
              </div>
            )}
          </div>
        );
      })()}

      <div className="mt-4 pt-3 border-top d-flex justify-content-between">
        <button
          className="btn btn-outline-secondary"
          onClick={() => setWizStep(4)}
          disabled={wizSending}
        >
          <ArrowLeft className="me-1" size={16} /> Indietro
        </button>
        <div className="d-flex gap-2">
          <button
            className="btn btn-outline-warning"
            onClick={handleWizUploadAttachments}
            disabled={wizSending || wizPdfFiles.length === 0}
          >
            {wizSending ? (
              <>
                <Loader2 className="icon-spin me-1" size={16} />
                {wizUploadProgress ? `${wizUploadProgress.label}...` : 'Caricamento...'}
              </>
            ) : (
              <><Upload className="me-1" size={16} /> Carica Allegati</>
            )}
          </button>
          <button
            className="btn btn-primary"
            onClick={async () => {
              await syncAndGoToStep(6);
            }}
            disabled={isAvantiDisabled}
          >
            Avanti <ArrowRight className="ms-1" size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
