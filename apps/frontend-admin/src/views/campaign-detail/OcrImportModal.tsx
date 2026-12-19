// Abbinamento OCR a posteriori da CSV (campagne SEND/POSTAL): l'OCR viene
// scritto come External ID per l'export esiti Sicr@Web (tracciati Service
// Maggioli). Aperta dal dettaglio campagna (detail.ocrImportOpen), montata da
// App fuori dalla vista: a ogni apertura stato nuovo; durante la scrittura
// resta aperta anche uscendo dal dettaglio.

import { useEffect, useState, type RefObject } from 'react';
import { Loader2 } from 'lucide-react';
import { ConfirmButton } from '../../components/ui/ConfirmButton';
import { useApp } from '../../app-context';
import { ModalShell } from '../../components/ui/ModalShell';
import { notify } from '../../notify';
import { guessOcrColumns, ocrPairs, parseOcrCsv, type OcrCsv } from '../../ocr-csv';
import type { Campaign } from '../../stores/campaigns';

interface Props {
  campaign: Campaign | null;
  /** Scrittura in corso: App non chiude la finestra cambiando route. */
  writingRef: RefObject<boolean>;
  onClose(): void;
}

export function OcrImportModal({ open, ...props }: Props & { open: boolean }): React.JSX.Element {
  // Richiesta in corso (anteprima o scrittura): Esc, sfondo e × non chiudono.
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDone(false);
  }
  // Campagna non ancora caricata (passaggio a un'altra campagna): finestra
  // nascosta, salvo scrittura in corso o esito da mostrare.
  return (
    <ModalShell open={open && (props.campaign !== null || busy || done)} onClose={props.onClose} locked={busy} labelledBy="ocr-import-title">
      <OcrImportBody {...props} ocrImportBusy={busy} setOcrImportBusy={setBusy} ocrImportDone={done} setOcrImportDone={setDone} />
    </ModalShell>
  );
}

// Corpo montato solo mentre la finestra è presente: a ogni apertura stato nuovo.
function OcrImportBody({ campaign, writingRef, onClose, ocrImportBusy, setOcrImportBusy, ocrImportDone, setOcrImportDone }: Props & {
  ocrImportBusy: boolean;
  setOcrImportBusy(busy: boolean): void;
  ocrImportDone: boolean;
  setOcrImportDone(done: boolean): void;
}): React.JSX.Element {
  const { apiFetch, detail } = useApp();
  const [ocrImportCsv, setOcrImportCsv] = useState<OcrCsv | null>(null);
  const [ocrImportCols, setOcrImportCols] = useState<{ cf: number; ocr: number }>({ cf: -1, ocr: -1 });
  const [ocrImportPreview, setOcrImportPreview] = useState<Record<string, number> | null>(null);
  const [ocrImportOverwrite, setOcrImportOverwrite] = useState(false);

  const resetOcrImport = () => {
    setOcrImportCsv(null);
    setOcrImportCols({ cf: -1, ocr: -1 });
    setOcrImportPreview(null);
    setOcrImportDone(false);
    setOcrImportOverwrite(false);
  };

  const handleOcrImportFile = async (file: File | undefined) => {
    resetOcrImport();
    if (!file) return;
    const csv = parseOcrCsv(await file.text());
    setOcrImportCsv(csv);
    setOcrImportCols(guessOcrColumns(csv.headers));
  };

  // Scrittura che sostituisce OCR già presenti: il bottone chiede la conferma
  // (ConfirmButton.when), l'anteprima e la scrittura senza sovrascritture no.
  const ocrOverwriteCount = () => (ocrImportOverwrite ? ocrImportPreview?.sovrascritti ?? 0 : 0);

  const handleOcrImportRun = async (dryRun: boolean) => {
    if (!campaign || !ocrImportCsv || ocrImportCols.cf < 0 || ocrImportCols.ocr < 0) return;
    setOcrImportBusy(true);
    if (!dryRun) writingRef.current = true;
    let failure: string | null = null;
    try {
      const res = await apiFetch(`/campaigns/${campaign.id}/maggioli-ocr-import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pairs: ocrPairs(ocrImportCsv, ocrImportCols.cf, ocrImportCols.ocr), dryRun, overwrite: ocrImportOverwrite }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        failure = data?.message || 'Errore durante l\'abbinamento OCR';
      } else {
        setOcrImportPreview(data);
        if (!dryRun) {
          setOcrImportDone(true);
          detail.fetchMaggioliSummary(campaign.id);
        }
      }
    } catch {
      failure = 'Errore durante l\'abbinamento OCR';
    } finally {
      if (!dryRun) writingRef.current = false;
      setOcrImportBusy(false);
    }
    if (failure === null) return;
    // Anteprima automatica: avviso; scrittura dal bottone: rifiuta (scossa + avviso)
    if (dryRun) notify.error(failure);
    else throw new Error(failure);
  };

  // Anteprima automatica: ricalcolata a ogni cambio di file, colonne o
  // "Sovrascrivi" (selettori disabilitati durante la richiesta: niente
  // risposte fuori ordine).
  useEffect(() => {
    if (ocrImportDone || !ocrImportCsv || ocrImportCols.cf < 0 || ocrImportCols.ocr < 0) return;
    void handleOcrImportRun(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ocrImportDone, ocrImportCsv, ocrImportCols.cf, ocrImportCols.ocr, ocrImportOverwrite]);

  return (
    <>
      <div className="modal-header">
        <h5 id="ocr-import-title" className="modal-title">Abbina OCR da CSV</h5>
        <button type="button" className="btn-close" aria-label="Chiudi" disabled={ocrImportBusy} onClick={onClose} />
      </div>
      <div className="modal-body">
        <p className="small text-muted">
          Carica un CSV con il codice fiscale / partita IVA e il codice OCR dell'atto. L'OCR viene scritto come External ID sui destinatari che non lo hanno; i valori già presenti non vengono toccati, salvo scegliere di sovrascrivere quelli diversi. Un codice fiscale presente più volte nella campagna, o con OCR diversi nel CSV, viene saltato.
        </p>
        <input type="file" accept=".csv,text/csv" className="form-control mb-3" disabled={ocrImportBusy} onChange={(e) => handleOcrImportFile(e.target.files?.[0])} />
        {ocrImportCsv && (
          <>
            <div className="row g-2 mb-3">
              <div className="col-md-6">
                <label className="form-label small fw-semibold" htmlFor="ocr_col_cf">Colonna codice fiscale / P.IVA</label>
                <select id="ocr_col_cf" className="form-select form-select-sm" value={ocrImportCols.cf} disabled={ocrImportBusy || ocrImportDone} onChange={(e) => { setOcrImportCols({ ...ocrImportCols, cf: Number(e.target.value) }); setOcrImportPreview(null); }}>
                  <option value={-1}>— scegli —</option>
                  {ocrImportCsv.headers.map((h, i) => <option key={i} value={i}>{h || `Colonna ${i + 1}`}</option>)}
                </select>
              </div>
              <div className="col-md-6">
                <label className="form-label small fw-semibold" htmlFor="ocr_col_ocr">Colonna OCR</label>
                <select id="ocr_col_ocr" className="form-select form-select-sm" value={ocrImportCols.ocr} disabled={ocrImportBusy || ocrImportDone} onChange={(e) => { setOcrImportCols({ ...ocrImportCols, ocr: Number(e.target.value) }); setOcrImportPreview(null); }}>
                  <option value={-1}>— scegli —</option>
                  {ocrImportCsv.headers.map((h, i) => <option key={i} value={i}>{h || `Colonna ${i + 1}`}</option>)}
                </select>
              </div>
            </div>
            <p className="small text-muted mb-2">{ocrImportCsv.rows.length} righe nel file.</p>
            <div className="form-check mb-2">
              <input id="ocr_overwrite" type="checkbox" className="form-check-input" checked={ocrImportOverwrite} disabled={ocrImportBusy || ocrImportDone} onChange={(e) => { setOcrImportOverwrite(e.target.checked); setOcrImportPreview(null); }} />
              <label className="form-check-label small" htmlFor="ocr_overwrite">Sovrascrivi gli OCR già presenti diversi da quelli del CSV</label>
            </div>
          </>
        )}
        {ocrImportBusy && !ocrImportPreview && (
          <p className="small text-muted mb-0 d-flex align-items-center"><Loader2 className="icon-spin me-1" size={14} />Calcolo anteprima…</p>
        )}
        {ocrImportPreview && (
          <div className={`alert ${ocrImportDone ? 'alert-success' : 'alert-info'} small mb-0`}>
            <strong>{ocrImportDone ? `OCR scritto su ${ocrImportPreview.daScrivere} destinatari.` : `Da scrivere: ${ocrImportPreview.daScrivere} destinatari.`}</strong>
            <ul className="mb-0 mt-1">
              <li>Già presenti (uguali): {ocrImportPreview.giaPresenti}</li>
              {ocrImportOverwrite
                ? <li>Già presenti con OCR diverso ({ocrImportDone ? 'sovrascritti' : 'da sovrascrivere'}, compresi sopra): {ocrImportPreview.sovrascritti ?? 0}</li>
                : <li>Già presenti con OCR diverso (non toccati): {ocrImportPreview.diversi}</li>}
              <li>Codice fiscale non presente nella campagna: {ocrImportPreview.nonTrovati}</li>
              <li>Codice fiscale ripetuto nella campagna: {ocrImportPreview.ambiguiCampagna}</li>
              <li>Codice fiscale con OCR diversi nel CSV: {ocrImportPreview.ambiguiCsv}</li>
              <li>Righe senza CF o con OCR non valido (meno di 16 caratteri): {ocrImportPreview.nonValidi}</li>
              <li>Destinatari della campagna ancora senza OCR {ocrImportDone ? '' : 'dopo l\'abbinamento'}: {ocrImportPreview.senzaOcrDopo}</li>
            </ul>
          </div>
        )}
      </div>
      <div className="modal-footer">
        <button type="button" className="btn btn-outline-secondary" disabled={ocrImportBusy} onClick={onClose}>Chiudi</button>
        {!ocrImportDone && (
          <>
            <ConfirmButton className="btn btn-primary" disabled={ocrImportBusy || !ocrImportPreview || ocrImportPreview.daScrivere === 0}
              confirmLabel="Confermi la sostituzione?"
              when={() => ocrOverwriteCount() > 0}
              warning={() => `Verrà sostituito l'OCR già presente su ${ocrOverwriteCount()} destinatari con quello del CSV. Procedere?`}
              onConfirm={() => handleOcrImportRun(false)}>
              {ocrImportBusy ? <Loader2 className="icon-spin me-1" size={14} /> : null}Scrivi OCR
            </ConfirmButton>
          </>
        )}
      </div>
    </>
  );
}
