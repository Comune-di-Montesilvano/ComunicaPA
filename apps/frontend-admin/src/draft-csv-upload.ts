import { uploadFileInChunks } from './chunked-upload';

/**
 * Salva il CSV originale della bozza (passo 2 del wizard) a chunk: in un'unica
 * richiesta un tracciato di qualche migliaio di righe supera il limite del
 * reverse proxy di produzione (~1 MB). Gli errori previsti arrivano come
 * 200 + `blocked`/`message` (il proxy sostituisce il body dei non-2xx).
 */
export async function uploadDraftCsv(
  adminApiBase: string,
  token: string,
  campaignId: string,
  file: Blob,
  filename: string,
  onProgress: (loadedBytes: number) => void,
): Promise<void> {
  const result = await uploadFileInChunks<{ ok?: boolean }>(
    `${adminApiBase}/campaigns/${campaignId}/recipients/draft-csv/upload`,
    token,
    file,
    filename,
    onProgress,
  );
  if (result.blocked || result.ok === false) {
    throw new Error(result.message || 'Errore durante il caricamento del file CSV in bozza');
  }
}
