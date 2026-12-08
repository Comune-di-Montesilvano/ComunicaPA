import logging
import os
from dataclasses import asdict

import sentry_sdk
from fastapi import FastAPI, UploadFile
from sentry_sdk.integrations.logging import LoggingIntegration

from app.pdf_extractor import AddressExtractionError, EmptyPdfError, PdfExtractor

logger = logging.getLogger("pdf-extractor")

# Attivo SOLO se SENTRY_DSN_PDF_EXTRACTOR è valorizzata — stesso principio
# opt-in del backend Node (sentry.util.ts): nessun invio di default,
# specialmente in dev locale.
_sentry_dsn = os.environ.get("SENTRY_DSN_PDF_EXTRACTOR")
# Termini di send_default_pii=False (guida di migrazione sentry-sdk 3.0).
_PII_TERMS = ["forwarded", "-ip", "remote-", "via", "-user"]
if _sentry_dsn:
    sentry_sdk.init(
        dsn=_sentry_dsn,
        environment=os.environ.get("SENTRY_ENVIRONMENT") or "unknown",
        traces_sample_rate=0,
        # sentry-sdk 3: LoggingIntegration non è più attiva di default. Gli
        # errori arrivano quasi tutti da logger.exception (eccezioni catturate
        # e loggate negli endpoint): senza questa riga nessun evento su
        # GlitchTip. event_level=ERROR come in 2.x, niente Sentry Logs.
        integrations=[LoggingIntegration(event_level=logging.ERROR, level=None)],
        # sentry-sdk 3: send_default_pii sostituito da data_collection, con
        # default più larghi (body, utente, header). I PDF contengono CF e
        # indirizzi: stessa raccolta di send_default_pii=False in 2.x.
        data_collection={
            "user_info": False,
            "http_bodies": [],
            "database_query_data": False,
            "queues": False,
            "stack_frame_variables": {"mode": "denylist"},
            "http_headers": {"request": {"mode": "denylist", "terms": _PII_TERMS}},
            "cookies": {"mode": "denylist", "terms": _PII_TERMS},
            "url_query_params": {"mode": "denylist", "terms": _PII_TERMS},
        },
    )

app = FastAPI(title="ComunicaPA PDF Extractor")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/qr-codes")
async def qr_codes(file: UploadFile):
    """Testo dei QR della prima pagina, senza interpretarli."""
    try:
        return {"codes": PdfExtractor(await file.read()).extract_qr_texts()}
    except Exception:
        logger.exception("QR non estratti")
        return {"codes": []}


@app.post("/extract")
async def extract(file: UploadFile, search_payments: bool = True):
    pdf_bytes = await file.read()
    warnings: list[str] = []
    address = None
    payment_body = None
    fiscal_code = None

    try:
        extractor = PdfExtractor(pdf_bytes)
        try:
            address = extractor.extract_address()
        except EmptyPdfError:
            warnings.append("Indirizzo non estratto: PDF senza pagine")
        except AddressExtractionError:
            # Il testo dell'eccezione contiene un estratto della pagina (dati del
            # destinatario): solo nel log di debug, nella risposta il messaggio fisso.
            logger.debug("Indirizzo non estratto", exc_info=True)
            warnings.append("Indirizzo non estratto: riga 'Residente in:' non trovata nella prima pagina")

        try:
            fiscal_code = extractor.extract_fiscal_code()
        except Exception:
            # Messaggio di un'eccezione qualsiasi: resta nel log, non nella risposta.
            logger.exception("Estrazione CF/PIVA fallita")
            warnings.append("Estrazione CF/PIVA fallita")

        if search_payments:
            totale, rate, pay_warnings = extractor.extract_payment()
            warnings.extend(pay_warnings)
            if totale is None and not rate:
                warnings.append("Dati PagoPA non trovati nel PDF")
            else:
                payment_body = {
                    "totale": asdict(totale) if totale else None,
                    "rate": [asdict(r) for r in rate],
                }
    except Exception:
        # Il dettaglio resta nel log del servizio, non nella risposta.
        logger.exception("PDF non elaborabile")
        warnings.append("PDF non elaborabile: file danneggiato o formato non supportato")

    return {
        "address": asdict(address) if address else None,
        "payment": payment_body,
        "fiscalCode": fiscal_code,
        "warnings": warnings,
    }
