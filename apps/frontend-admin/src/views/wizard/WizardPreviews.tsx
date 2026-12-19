// Pannelli di anteprima del wizard (destinatario, allegati, indirizzo): solo props, nessuno stato esterno.

import MDEditor from '@uiw/react-md-editor';
import { ChevronLeft, ChevronRight, Download, FileText, Loader2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type { ApiFetch } from '../../api';
import { ATTACHMENT_RESTRICTED_MESSAGE } from '../../components/signature/SignaturePanel';
import { ChannelBadge } from '../../ui/badges';

// Pannello anteprima live destinatari (canale + tab App IO, paging record CSV,
// rendering oggetto/corpo). Estratto da wizStep === 4 ("Template & Anteprima")
// per essere riusato invariato anche da wizStep === 6 ("Anteprima e Invio").
// Nessuno stato interno: riceve tutto da props, comportamento identico all'originale.
export function WizRecipientPreviewPanel({
  wizValidRows,
  wizPreviewIndex,
  setWizPreviewIndex,
  wizPreviewResult,
  wizPreviewLoading,
  wizPreviewChannelTab,
  setWizPreviewChannelTab,
  wizChannel,
  wizAppIoMode,
  wizMapping,
  settInadCheckEnabled,
  wizPecReserveMailConfigId,
  wizSingleMode,
  wizPdfFiles,
  fullWidth,
  widthClass,
}: {
  wizValidRows: Record<string, string>[];
  wizPreviewIndex: number;
  setWizPreviewIndex: React.Dispatch<React.SetStateAction<number>>;
  wizPreviewResult: { subject: string; bodyHtml?: string; bodyMarkdown?: string } | null;
  wizPreviewLoading: boolean;
  wizPreviewChannelTab: 'MAIN' | 'PEC' | 'APP_IO';
  setWizPreviewChannelTab: (tab: 'MAIN' | 'PEC' | 'APP_IO') => void;
  wizChannel: 'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL';
  wizAppIoMode: 'none' | 'parallel' | 'exclusive';
  wizMapping: Record<string, string>;
  settInadCheckEnabled?: boolean;
  wizPecReserveMailConfigId?: string;
  wizSingleMode?: boolean;
  wizPdfFiles?: File[];
  fullWidth?: boolean;
  /** Classe colonna Bootstrap quando non fullWidth (default 'col-lg-6'). */
  widthClass?: string;
}): React.JSX.Element {
  return (
    <div className={fullWidth ? 'col-12' : (widthClass || 'col-lg-6')}>
      <h4 className="h6 fw-bold text-dark mb-2">Anteprima Live Destinatari ({wizValidRows.length} totali)</h4>
      <p className="small text-muted mb-3">Sfoglia i record validi del CSV per vedere come verranno risolti i parametri Jolly. Anteprima renderizzata con lo stesso motore usato per l'invio reale (logo, footer e link inclusi).</p>

      {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && (
        <div className="btn-group btn-group-sm mb-3" role="group">
          <button
            type="button"
            className={`btn ${wizPreviewChannelTab === 'MAIN' ? 'btn-primary' : 'btn-outline-secondary'}`}
            onClick={() => setWizPreviewChannelTab('MAIN')}
          >
            <ChannelBadge channel={wizChannel} />
          </button>
          {wizChannel === 'POSTAL' && (settInadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode && (
            <button
              type="button"
              className={`btn ${wizPreviewChannelTab === 'PEC' ? 'btn-primary' : 'btn-outline-secondary'}`}
              onClick={() => setWizPreviewChannelTab('PEC')}
            >
              <ChannelBadge channel="PEC" extra="INAD" />
            </button>
          )}
          <button
            type="button"
            className={`btn ${wizPreviewChannelTab === 'APP_IO' ? 'btn-primary' : 'btn-outline-secondary'}`}
            onClick={() => setWizPreviewChannelTab('APP_IO')}
          >
            <ChannelBadge channel="APP_IO" />
          </button>
        </div>
      )}

      <div className="d-flex align-items-center justify-content-between p-2 border rounded bg-light mb-3">
        <button
          className="btn btn-sm btn-outline-secondary"
          disabled={wizPreviewIndex === 0}
          onClick={() => setWizPreviewIndex(i => Math.max(0, i - 1))}
        >
          <ChevronLeft size={16} /> Prec.
        </button>
        <span className="small fw-bold">Record {wizPreviewIndex + 1} di {wizValidRows.length}</span>
        <button
          className="btn btn-sm btn-outline-secondary"
          disabled={wizPreviewIndex >= wizValidRows.length - 1}
          onClick={() => setWizPreviewIndex(i => Math.min(wizValidRows.length - 1, i + 1))}
        >
          Succ. <ChevronRight size={16} />
        </button>
      </div>

      {wizValidRows[wizPreviewIndex] && (
        <div className="border rounded p-3" style={{ background: 'var(--bo-surface-soft)' }}>
          <div className="mb-2 text-muted" style={{ fontSize: '0.8rem' }}>
            <strong>A:</strong> {wizValidRows[wizPreviewIndex][wizMapping.email || ''] || wizValidRows[wizPreviewIndex][wizMapping.pec || ''] || 'N/A'}<br />
            <strong>Oggetto:</strong> {wizPreviewLoading ? '...' : (wizPreviewResult?.subject ?? '')}
          </div>
          {wizPreviewLoading ? (
            <div className="text-center text-muted small py-4">
              <Loader2 className="icon-spin me-1" size={16} /> Rendering anteprima...
            </div>
          ) : wizPreviewChannelTab === 'APP_IO' ? (
            <div className="bg-white border rounded p-3 bo-citizen-preview" data-theme="light" data-color-mode="light">
              <MDEditor.Markdown source={wizPreviewResult?.bodyMarkdown ?? ''} />
            </div>
          ) : wizPreviewChannelTab === 'MAIN' && wizChannel === 'POSTAL' ? (
            <div className="bg-white border rounded overflow-hidden bo-citizen-preview" data-theme="light" style={{ padding: '4px' }}>
              {(() => {
                const row = wizValidRows[wizPreviewIndex];
                if (!row) return null;
                const pdfNameInRow = Object.values(row).find(v => typeof v === 'string' && v.toLowerCase().endsWith('.pdf'));
                let matchedFile = wizPdfFiles?.find(f => f.name === pdfNameInRow);
                if (!matchedFile && wizSingleMode && wizPdfFiles && wizPdfFiles.length > 0) {
                  matchedFile = wizPdfFiles[0];
                }
                
                if (matchedFile) {
                  const url = URL.createObjectURL(matchedFile);
                  // Non ripuliamo URL.revokeObjectURL qui perché causerebbe sfarfallio
                  // continuo ai re-render. Il browser garbage-collecta gli url all'uscita.
                  return <embed type="application/pdf" src={url} style={{ width: '100%', aspectRatio: '1 / 1.414', border: 'none' }} />;
                }
                return (
                  <div className="text-center text-muted small py-5 px-3 bg-light rounded">
                    <FileText className="mb-2 text-secondary" size={32} /><br />
                    Anteprima documento cartaceo indisponibile.<br />
                    Il file PDF verrà caricato o generato {wizSingleMode ? '' : 'nello step successivo.'}
                    {pdfNameInRow && <strong className="d-block mt-3 text-dark">File PDF atteso: {pdfNameInRow}</strong>}
                  </div>
                );
              })()}
            </div>
          ) : wizPreviewResult?.bodyHtml ? (
            <div
              className="bg-white border rounded overflow-hidden bo-citizen-preview"
              data-theme="light"
              style={{ padding: '4px' }}
              dangerouslySetInnerHTML={{ __html: wizPreviewResult.bodyHtml }}
            />
          ) : wizPreviewResult?.bodyMarkdown ? (
            <div className="bg-white border rounded p-3 bo-citizen-preview" data-theme="light" data-color-mode="light">
              <MDEditor.Markdown source={wizPreviewResult.bodyMarkdown} />
            </div>
          ) : (
            <div className="text-center text-muted small py-4">Nessuna anteprima disponibile per questo canale.</div>
          )}
        </div>
      )}
    </div>
  );
}

// Anteprima inline di un allegato per il record CSV corrente nel wizard
// (Step "Anteprima e Invio"). Fetch autenticato (apiFetch, non un <embed src>
// nudo — l'endpoint richiede il JWT) + conversione Blob -> Object URL,
// stesso pattern di isolamento locale (nessuno stato esterno) di
// WizRecipientPreviewPanel sopra. Non montato da nessuna parte in questo
// task — solo dichiarato.
export function WizAttachmentInlinePreview({
  campaignId,
  row,
  attachmentEntry,
  apiFetch,
  bordered = true,
  singleMode = false,
}: {
  campaignId: string | null;
  row: Record<string, string>;
  attachmentEntry: { key: string; label: string; labelColumn?: string };
  apiFetch: ApiFetch;
  /** Separatore superiore (margine+bordo): sì quando il pannello è impilato
   * sotto altro contenuto (es. indirizzo SEND/POSTAL), no quando è l'unico
   * contenuto della propria colonna (step6 EMAIL/PEC/APP_IO affiancato). */
  bordered?: boolean;
  /** Modalità invio singolo: l'allegato si carica al Passo 1, non a un passo dedicato. */
  singleMode?: boolean;
}): React.JSX.Element | null {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filename = row[attachmentEntry.key] || '';
  const isPdf = filename.toLowerCase().endsWith('.pdf');

  useEffect(() => {
    setObjectUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setError(null);

    if (!campaignId || !filename) return;

    let cancelled = false;
    setLoading(true);
    apiFetch(`/campaigns/${campaignId}/attachments/preview-file?filename=${encodeURIComponent(filename)}`)
      .then(async (res) => {
        if (res.ok) return res.blob();
        if (res.status === 403) {
          const body = await res.json().catch(() => null);
          throw new Error(body?.message || ATTACHMENT_RESTRICTED_MESSAGE);
        }
        throw new Error(res.status === 404 ? `Allegato non trovato — verifica il Passo ${singleMode ? 1 : 5}` : 'Errore caricamento allegato');
      })
      .then((blob) => {
        if (cancelled) return;
        setObjectUrl(URL.createObjectURL(blob));
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Errore caricamento allegato');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, filename]);

  // Cleanup solo allo smontaggio: revoca l'ultimo Object URL vivo tramite
  // il setter funzionale (non la variabile `objectUrl` catturata alla
  // creazione dell'effect, che sarebbe sempre null essendo le dipendenze []).
  useEffect(() => {
    return () => {
      setObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, []);

  if (!filename) return null;

  return (
    <div className={bordered ? 'mt-3 pt-3 border-top' : ''}>
      <strong className="d-block mb-2">{attachmentEntry.label || 'Allegato'}: {filename}</strong>
      {loading && <div className="text-center text-muted small py-3"><Loader2 className="icon-spin me-1" size={16} /> Caricamento allegato...</div>}
      {error && <div className="text-danger small">{error}</div>}
      {!loading && !error && objectUrl && isPdf && (
        // Altezza in proporzione A4 (1:1.414) invece di un valore fisso: si
        // adatta alla larghezza reale della colonna invece di un'altezza
        // arbitraria scollegata dalla larghezza disponibile.
        <embed type="application/pdf" src={objectUrl} className="bo-citizen-preview" data-theme="light" style={{ width: '100%', aspectRatio: '1 / 1.414', border: '1px solid var(--bo-border)', borderRadius: '4px' }} />
      )}
      {!loading && !error && objectUrl && (
        <a href={objectUrl} download={filename} className="btn btn-sm btn-outline-secondary mt-2">
          <Download className="me-1" size={16} /> Scarica
        </a>
      )}
    </div>
  );
}

// Pannello anteprima SEND/POSTAL: niente template renderizzato (questi canali
// non hanno un body HTML/markdown risolto come EMAIL/PEC/APP_IO — per POSTAL
// il body non è mai il contenuto reale inviato, vedi gotcha in CLAUDE.md), solo
// indirizzo fisico risolto (4 colonne, sempre obbligatorie per questi canali)
// + un'anteprima inline per ciascun allegato configurato. Stessa barra sfoglia
// di WizRecipientPreviewPanel sopra, sullo stesso stato condiviso
// wizPreviewIndex/setWizPreviewIndex (un solo indice, due render a seconda del
// canale) — nessuno stato interno proprio.
export function WizAddressAttachmentPreviewPanel({
  wizValidRows,
  wizPreviewIndex,
  setWizPreviewIndex,
  wizPostalAddressColumn,
  wizPostalMunicipalityColumn,
  wizPostalZipColumn,
  wizPostalProvinceColumn,
  wizAttachments,
  campaignId,
  apiFetch,
  singleMode = false,
}: {
  wizValidRows: Record<string, string>[];
  wizPreviewIndex: number;
  setWizPreviewIndex: React.Dispatch<React.SetStateAction<number>>;
  wizPostalAddressColumn: string;
  wizPostalMunicipalityColumn: string;
  wizPostalZipColumn: string;
  wizPostalProvinceColumn: string;
  wizAttachments: Array<{ key: string; label: string; labelColumn?: string }>;
  campaignId: string | null;
  apiFetch: ApiFetch;
  singleMode?: boolean;
}): React.JSX.Element {
  const row = wizValidRows[wizPreviewIndex];

  return (
    <div>
      <h4 className="h6 fw-bold text-dark mb-2">Anteprima Destinatari ({wizValidRows.length} totali)</h4>
      <p className="small text-muted mb-3">Sfoglia i record validi del CSV per verificare indirizzo e allegato reale prima dell'invio.</p>

      <div className="d-flex align-items-center justify-content-between p-2 border rounded bg-light mb-3">
        <button
          className="btn btn-sm btn-outline-secondary"
          disabled={wizPreviewIndex === 0}
          onClick={() => setWizPreviewIndex(i => Math.max(0, i - 1))}
        >
          <ChevronLeft size={16} /> Prec.
        </button>
        <span className="small fw-bold">Record {wizPreviewIndex + 1} di {wizValidRows.length}</span>
        <button
          className="btn btn-sm btn-outline-secondary"
          disabled={wizPreviewIndex >= wizValidRows.length - 1}
          onClick={() => setWizPreviewIndex(i => Math.min(wizValidRows.length - 1, i + 1))}
        >
          Succ. <ChevronRight size={16} />
        </button>
      </div>

      {row && (
        <div className="border rounded p-3" style={{ background: 'var(--bo-surface-soft)' }}>
          <div className="mb-2 text-muted" style={{ fontSize: '0.85rem' }}>
            <strong>Indirizzo:</strong> {row[wizPostalAddressColumn] || 'N/A'}<br />
            <strong>Comune:</strong> {row[wizPostalMunicipalityColumn] || 'N/A'} &nbsp;
            <strong>CAP:</strong> {row[wizPostalZipColumn] || 'N/A'} &nbsp;
            <strong>Provincia:</strong> {row[wizPostalProvinceColumn] || 'N/A'}
          </div>
          {wizAttachments.map((entry, idx) => (
            <WizAttachmentInlinePreview
              key={entry.key || idx}
              campaignId={campaignId}
              row={row}
              attachmentEntry={entry}
              apiFetch={apiFetch}
              singleMode={singleMode}
            />
          ))}
        </div>
      )}
    </div>
  );
}
