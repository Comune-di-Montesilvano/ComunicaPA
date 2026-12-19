// Wizard, passo 6: "Cosa succede al lancio" — destinatari, canali e stima
// del costo dallo storico. La stima non condiziona mai il lancio: se tarda o
// fallisce la card scrive "Stima non disponibile" e il bottone resta com'è.

import { useEffect, useMemo, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { useApp } from '../../app-context';
import { channelLabel } from '../../data/channels';
import { postalServiceTypeLabel } from '../../format';
import {
  ESTIMATE_TIMEOUT_MS, estimateBasisNote, estimateFailureOutcome, estimateQuery as buildEstimateQuery, formatEuroRange, isForeignCountry,
  resolveEstimateProduct, splitRecipients,
  type CostEstimateResponse,
} from './launch-summary';

const SEND_PRODUCT_LABEL: Record<string, string> = {
  AR_REGISTERED_LETTER: 'raccomandata A/R',
  REGISTERED_LETTER_890: 'notifica ex L.890/1982',
};

// Esito legato alla richiesta che lo ha prodotto: se i parametri cambiano,
// un esito con chiave diversa vale come "in calcolo" (niente lampo della
// stima precedente).
type EstimateResult =
  | { key: string; kind: 'ready'; data: CostEstimateResponse }
  | { key: string; kind: 'error' };

const nf = (n: number): string => n.toLocaleString('it-IT', { useGrouping: true });

export function LaunchSummaryCard(): React.JSX.Element {
  const { apiFetch, config, wizard } = useApp();
  const { inadCheckEnabled, ioServices, mailConfigs, postalProviders } = config;
  const {
    wizAppIoMode, wizAppIoServiceId, wizChannel, wizMailConfigId, wizPecReserveMailConfigId,
    wizPhysicalCommunicationType, wizPostalColorPrint, wizPostalCountryColumn, wizPostalDuplex, wizPostalReturnReceipt,
    wizPostalServiceType, wizSingleMode, wizValidRows,
  } = wizard;

  const hasAddress = wizChannel === 'POSTAL' || wizChannel === 'SEND';
  const split = useMemo(
    () => splitRecipients(wizValidRows, hasAddress ? wizPostalCountryColumn || null : null, isForeignCountry),
    [wizValidRows, wizPostalCountryColumn, hasAddress],
  );
  const product = resolveEstimateProduct(wizChannel, {
    postalServiceType: wizPostalServiceType,
    physicalCommunicationType: wizPhysicalCommunicationType,
    postalProviders,
  });
  const productLabel = !product ? '' : wizChannel === 'POSTAL'
    ? postalServiceTypeLabel(product)
    : (SEND_PRODUCT_LABEL[product] ?? product);

  const estimateQuery = buildEstimateQuery(wizChannel, product, split, {
    returnReceipt: wizPostalReturnReceipt, color: wizPostalColorPrint, duplex: wizPostalDuplex,
  });
  const [result, setResult] = useState<EstimateResult | null>(null);
  useEffect(() => {
    if (!estimateQuery) return;
    const ctrl = new AbortController();
    let cancelled = false;
    // Endpoint lento = "Stima non disponibile" dopo ESTIMATE_TIMEOUT_MS;
    // l'abort di smontaggio/cambio parametri invece resta muto.
    const timer = setTimeout(() => ctrl.abort(), ESTIMATE_TIMEOUT_MS);
    apiFetch(`/campaigns/estimates/cost?${estimateQuery}`, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json() as CostEstimateResponse;
        if (!cancelled) setResult({ key: estimateQuery, kind: 'ready', data });
      })
      .catch(() => {
        if (estimateFailureOutcome({ cancelled }) === 'error') setResult({ key: estimateQuery, kind: 'error' });
      })
      .finally(() => clearTimeout(timer));
    return () => { cancelled = true; clearTimeout(timer); ctrl.abort(); };
  }, [apiFetch, estimateQuery]);
  const estimate = result && result.key === estimateQuery ? result : { kind: 'loading' as const };

  const mailConfig = mailConfigs.find((c) => c.id === wizMailConfigId);
  const pecReserve = mailConfigs.find((c) => c.id === wizPecReserveMailConfigId);
  const ioService = ioServices.find((s) => s.id === wizAppIoServiceId);
  const postalProvider = postalProviders.find((p) => p.active);
  const appIoCoDelivery = (wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none';
  // INAD al lancio come in campaigns.service.ts (mai SEND né invio singolo);
  // su una campagna PEC il canale non cambia, la frase non avrebbe senso.
  const inadOnLaunch = inadCheckEnabled && !wizSingleMode && wizChannel !== 'SEND' && wizChannel !== 'PEC';

  const label = (text: string) => <div className="col-sm-4 text-muted">{text}</div>;

  return (
    <section className="border rounded p-3 mb-4 bg-white" style={{ fontSize: '0.9rem' }} aria-labelledby="launch-summary-title">
      <h5 id="launch-summary-title" className="h6 fw-bold mb-3">
        <ListChecks className="text-primary me-2" size={16} />Cosa succede al lancio
      </h5>
      <div className="row g-1">
        {label('Destinatari validi')}
        <div className="col-sm-8 fw-bold">{nf(split.total)}</div>

        {label('Canale principale')}
        <div className="col-sm-8">
          {channelLabel(wizChannel)}{productLabel ? ` — ${productLabel}` : ''}: <strong>{nf(split.total)}</strong>
          {wizChannel === 'POSTAL' && split.foreign > 0 && (
            <span className="text-muted"> ({nf(split.domestic)} Italia, {nf(split.foreign)} estero)</span>
          )}
        </div>

        {mailConfig && (wizChannel === 'EMAIL' || wizChannel === 'PEC') && (<>
          {label('Mittente')}
          <div className="col-sm-8">{mailConfig.name}{mailConfig.fromAddress ? ` (${mailConfig.fromAddress})` : ''}</div>
        </>)}

        {wizChannel === 'POSTAL' && postalProvider && (<>
          {label('Fornitore postale')}
          <div className="col-sm-8">{postalProvider.name}</div>
        </>)}

        {appIoCoDelivery && (<>
          {label('Co-consegna')}
          <div className="col-sm-8">
            App IO ({wizAppIoMode === 'exclusive' ? 'esclusiva' : 'parallela'}): a chi ha l'app attiva
            {ioService && <span className="text-muted"> — servizio {ioService.nome}</span>}
          </div>
        </>)}
        {wizChannel === 'APP_IO' && ioService && (<>
          {label('Servizio App IO')}
          <div className="col-sm-8">{ioService.nome}</div>
        </>)}

        {inadOnLaunch && (<>
          {label('Domicilio digitale')}
          <div className="col-sm-8">
            verifica INAD al lancio: chi ha un domicilio digitale passa a PEC
            {pecReserve && <span className="text-muted"> — server {pecReserve.name}</span>}
          </div>
        </>)}

        {product && (<>
          {label('Stima costo (netto IVA)')}
          <div className="col-sm-8" aria-live="polite">
            {split.total === 0 ? (
              <span className="text-muted">Stima non disponibile</span>
            ) : estimate.kind === 'loading' ? (
              <span className="text-muted">Calcolo della stima…</span>
            ) : estimate.kind === 'ready' && estimate.data.estimate ? (<>
              <strong>{formatEuroRange(estimate.data.estimate)}</strong>
              <div className="small text-muted">
                stima dagli invii di {productLabel} degli ultimi 6 mesi ({nf(estimate.data.estimate.samples)} spedizioni)
              </div>
              {estimate.data.estimate.maxCents === null && (
                <div className="small text-muted">negli ultimi 6 mesi solo recapiti digitali: il costo se si spedisce su carta non è stimabile</div>
              )}
              {estimateBasisNote(estimate.data.estimate, productLabel) && (
                <div className="small text-muted">{estimateBasisNote(estimate.data.estimate, productLabel)}</div>
              )}
            </>) : estimate.kind === 'ready' && estimate.data.reason === 'few-samples' ? (
              <span className="text-muted">Stima non disponibile: pochi invii simili negli ultimi 6 mesi</span>
            ) : (
              <span className="text-muted">Stima non disponibile</span>
            )}
          </div>
        </>)}
      </div>
    </section>
  );
}
