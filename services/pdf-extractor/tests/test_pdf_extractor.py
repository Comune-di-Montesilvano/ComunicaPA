import pytest

from app.models import AddressData
from app.pdf_extractor import AddressExtractionError, PdfExtractor


def test_extract_address_domestic(pdf_domestic_address):
    addr = PdfExtractor(pdf_domestic_address).extract_address()
    assert addr.indirizzo == "VIA ESEMPIO 10"
    assert addr.cap == "65015"
    assert addr.comune == "MONTESILVANO"
    assert addr.provincia == "PE"
    assert addr.stato_estero == ""


def test_extract_address_residenza_label(pdf_residenza_label):
    addr = PdfExtractor(pdf_residenza_label).extract_address()
    assert addr.cap == "65015"
    assert addr.indirizzo == "VIA DEI TEATINI 3"


def test_extract_address_sede_label(pdf_sede_label):
    addr = PdfExtractor(pdf_sede_label).extract_address()
    assert addr.indirizzo == "VIA MARCO POLO 12"
    assert addr.cap == "65126"
    assert addr.comune == "PESCARA"
    assert addr.provincia == "PE"


def test_extract_address_residenza_inline_label(pdf_residenza_inline_label):
    addr = PdfExtractor(pdf_residenza_inline_label).extract_address()
    assert addr.indirizzo == "VIA SANTA LUCIA 42"
    assert addr.cap == "65010"
    assert addr.comune == "SPOLTORE"
    assert addr.provincia == "PE"


def test_extract_address_residenza_vuota_fallback_header(pdf_residenza_vuota_fallback_header):
    addr = PdfExtractor(pdf_residenza_vuota_fallback_header).extract_address()
    assert addr.indirizzo == "VIA VALLE D'AOSTA 9"
    assert addr.cap == "65015"
    assert addr.comune == "MONTESILVANO"
    assert addr.provincia == "PE"


def test_extract_address_sede_label_cap_4_cifre(pdf_sede_label_cap_4_cifre):
    addr = PdfExtractor(pdf_sede_label_cap_4_cifre).extract_address()
    assert addr.cap == "06034"
    assert addr.comune == "FOLIGNO"
    assert addr.provincia == "PG"
    assert addr.indirizzo == "VIA FEDELI 2/A"


def test_extract_address_header_block_after_contribuente(pdf_header_block_after_contribuente):
    addr = PdfExtractor(pdf_header_block_after_contribuente).extract_address()
    assert addr.indirizzo == "VIA SILVINO DI GIOVANNI 12/16"
    assert addr.cap == "65015"
    assert addr.comune == "MONTESILVANO"
    assert addr.provincia == "PE"


def test_extract_address_residenza_estero_block(pdf_residenza_estero_block):
    addr = PdfExtractor(pdf_residenza_estero_block).extract_address()
    assert addr.comune == "LONDRA"
    assert addr.stato_estero == "Regno Unito"
    assert addr.cap == ""
    assert addr.provincia == ""
    assert "TEST HOUSE" in addr.indirizzo


def test_extract_address_missing_raises(pdf_no_address):
    with pytest.raises(AddressExtractionError):
        PdfExtractor(pdf_no_address).extract_address()


def test_extract_address_foreign_clean(pdf_foreign_address_clean):
    addr = PdfExtractor(pdf_foreign_address_clean).extract_address()
    assert addr.indirizzo == "Rue Test 132"
    assert addr.cap == "1180"
    assert addr.comune == "Uccle"
    assert addr.provincia == ""
    assert addr.stato_estero == "Belgio"


@pytest.mark.xfail(
    strict=True,
    reason="Bug aperto: lo pseudocodice a 5 cifre prima del comune viene ancora preso come CAP",
)
def test_extract_address_foreign_cap_embedded_in_street(pdf_foreign_address_cap_embedded):
    """Regressione bug reale: il CAP vero (8802) è dentro la via dopo la
    keyword 'CAP', lo pseudocodice a 5 cifre (86078) prima del comune NON va
    scambiato per il CAP."""
    addr = PdfExtractor(pdf_foreign_address_cap_embedded).extract_address()
    assert addr.indirizzo == "Bahnhofplatz 2"
    assert addr.cap == "8802"
    assert addr.comune == "Testdorf"
    assert addr.stato_estero == "Svizzera"


def test_extract_address_foreign_no_cap(pdf_foreign_address_no_cap):
    addr = PdfExtractor(pdf_foreign_address_no_cap).extract_address()
    assert addr.indirizzo == "Teststrasse 11"
    assert addr.cap == ""
    assert addr.comune == "Testort"
    assert addr.stato_estero == "Svizzera"


def test_extract_address_foreign_parenthetical_state(pdf_foreign_address_parenthetical):
    addr = PdfExtractor(pdf_foreign_address_parenthetical).extract_address()
    assert addr.indirizzo == "Teststrasse 67"
    assert addr.comune == "Testcity"
    assert addr.stato_estero == "Svizzera"


def test_extract_address_foreign_alphanumeric_zip_stays_in_comune(pdf_foreign_address_alphanumeric_zip):
    addr = PdfExtractor(pdf_foreign_address_alphanumeric_zip).extract_address()
    assert addr.indirizzo == "732 Test Blvd. Testregion"
    assert addr.cap == ""
    assert addr.comune == "Testcity R2Y 1M8"
    assert addr.stato_estero == "Canada"


def test_extract_address_foreign_extra_segment(pdf_foreign_address_extra_segment):
    addr = PdfExtractor(pdf_foreign_address_extra_segment).extract_address()
    assert addr.cap == "5030"
    assert addr.comune == "Testville"
    assert addr.stato_estero == "Belgio"


def test_extract_address_domestic_single_letter_province(pdf_domestic_address_malformed_no_province):
    """Un indirizzo domestico con provincia tronca ad 1 lettera o assente estrae comunque via, cap, comune e provincia=""."""
    addr = PdfExtractor(pdf_domestic_address_malformed_no_province).extract_address()
    assert addr.cap == "65015"
    assert addr.comune == "MONTESILVANO"
    assert addr.provincia == ""
    assert addr.stato_estero == ""


def test_extract_payment_from_qr(pdf_with_qr):
    totale, rate, warnings = PdfExtractor(pdf_with_qr).extract_payment()
    assert totale is not None
    assert totale.numero_avviso == "301000000000000000"
    assert totale.cf_ente == "00123456789"
    assert totale.importo == "761,00"
    assert totale.scadenza == "31/12/2026"
    assert rate == []


def test_extract_payment_absent_returns_none_with_warnings(pdf_no_address):
    totale, rate, warnings = PdfExtractor(pdf_no_address).extract_payment()
    assert totale is None
    assert rate == []
    assert len(warnings) >= 1


def test_extract_payment_unica_e_rate_classificate_da_etichetta(pdf_unica_e_due_rate):
    """Pagine in ordine 2°rata-1°rata-unica: la classificazione usa l'etichetta,
    non la posizione — rate[0] deve essere la 1° rata, rate[1] la 2°."""
    totale, rate, warnings = PdfExtractor(pdf_unica_e_due_rate).extract_payment()
    assert totale is not None
    assert totale.importo == "761,00"
    assert totale.numero_avviso == "301000000000000000"
    assert len(rate) == 2
    assert rate[0].numero_avviso == "301000000000000001"
    assert rate[0].importo == "380,50"
    assert rate[1].numero_avviso == "301000000000000002"
    assert rate[1].importo == "380,50"
    # Somma == totale, scadenze consecutive, unica ~= prima rata: nessun warning di coerenza
    assert not any("diversa dal totale" in w for w in warnings)
    assert not any("non in ordine crescente" in w for w in warnings)
    assert not any("diversa dalla scadenza della prima rata" in w for w in warnings)


def test_extract_payment_solo_rate_senza_unica(pdf_solo_rate_senza_unica):
    totale, rate, warnings = PdfExtractor(pdf_solo_rate_senza_unica).extract_payment()
    assert totale is None
    assert len(rate) == 2
    assert rate[0].numero_avviso == "301000000000000001"
    assert rate[1].numero_avviso == "301000000000000002"


def test_extract_payment_somma_rate_diversa_da_totale_warning(pdf_rata_somma_diversa):
    totale, rate, warnings = PdfExtractor(pdf_rata_somma_diversa).extract_payment()
    assert totale is not None
    assert len(rate) == 1
    assert any("diversa dal totale" in w for w in warnings)


def test_extract_payment_etichetta_non_riconosciuta_warning(pdf_rata_senza_etichetta):
    totale, rate, warnings = PdfExtractor(pdf_rata_senza_etichetta).extract_payment()
    # Nessuna etichetta "RATA UNICA" né "N RATA": la pagina finisce come rata
    # non classificabile, MAI scartata.
    assert totale is None
    assert len(rate) == 1
    assert rate[0].numero_avviso == "301000000000000000"
    assert any("etichetta rata non riconosciuta" in w for w in warnings)


def test_extract_payment_etichetta_non_riconosciuta_non_sovrascrive_rata_numerata(
    pdf_rata_senza_etichetta_e_prima_rata,
):
    """Regressione: una pagina non classificabile NON deve mai far perdere
    una rata numerata reale (né viceversa) per collisione d'indice."""
    totale, rate, warnings = PdfExtractor(pdf_rata_senza_etichetta_e_prima_rata).extract_payment()
    assert totale is None
    assert len(rate) == 2
    numeri_avviso = {r.numero_avviso for r in rate}
    assert numeri_avviso == {"301000000000000099", "301000000000000001"}
    assert any("etichetta rata non riconosciuta" in w for w in warnings)
    # Effetto collaterale atteso (non un difetto della fix collisione): la
    # pagina non classificabile è sempre accodata in FONDO a `rate` (per
    # indice, non per data), quindi qui finisce dopo la 1° RATA pur avendo
    # scadenza cronologicamente precedente — il check "ordine crescente"
    # scatta correttamente su questo scostamento.
    assert any("non in ordine crescente" in w for w in warnings)


def test_extract_payment_unica_scadenza_diversa_da_prima_rata_warning(
    pdf_unica_scadenza_diversa_da_prima_rata,
):
    totale, rate, warnings = PdfExtractor(pdf_unica_scadenza_diversa_da_prima_rata).extract_payment()
    assert totale is not None
    assert len(rate) == 1
    assert any("diversa dalla scadenza della prima rata" in w for w in warnings)
    # Importi identici: la somma torna, isolando il warning di scadenza.
    assert not any("diversa dal totale" in w for w in warnings)


def test_extract_payment_rate_scadenze_non_ordinate_warning(pdf_rate_scadenze_non_ordinate):
    totale, rate, warnings = PdfExtractor(pdf_rate_scadenze_non_ordinate).extract_payment()
    assert totale is None
    assert len(rate) == 2
    assert any("non in ordine crescente" in w for w in warnings)


def test_extract_payment_due_rate_stessa_pagina(pdf_due_rate_stessa_pagina):
    """Bug reale: 2 QR/etichette sulla stessa pagina — entrambe le rate vanno
    estratte e abbinate correttamente nonostante il reading-order scramblato
    (prima del fix: solo 1 rata estratta, warning falsi di incoerenza)."""
    totale, rate, warnings = PdfExtractor(pdf_due_rate_stessa_pagina).extract_payment()
    assert totale is None
    assert len(rate) == 2
    assert rate[0].numero_avviso == "301000000000000001"
    assert rate[0].scadenza == "31/10/2026"
    assert rate[1].numero_avviso == "301000000000000002"
    assert rate[1].scadenza == "30/11/2026"
    assert not any("QR ma" in w and "etichette rata" in w for w in warnings)


def test_extract_fiscal_code_persona_fisica(pdf_residenza_inline_label):
    cf = PdfExtractor(pdf_residenza_inline_label).extract_fiscal_code()
    assert cf == "RSSMRA70A01G482X"


def test_extract_fiscal_code_persona_giuridica(pdf_cf_persona_giuridica):
    cf = PdfExtractor(pdf_cf_persona_giuridica).extract_fiscal_code()
    assert cf == "01234567890"


def test_extract_fiscal_code_assente(pdf_no_address):
    cf = PdfExtractor(pdf_no_address).extract_fiscal_code()
    assert cf is None


def _make_sollecito_pdf(right_lines: list[str]) -> bytes:
    """Template "Sollecito con notifica" (verificato dal vivo, dati fittizi):
    colonna sinistra con etichette, blocco destinatario senza etichetta nella
    colonna destra (finestra busta) alla stessa altezza, poi OGGETTO."""
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page()
    left = [
        "Sollecito con notifica N.1234 / 2026",
        "Data sollecito: 09/12/2026",
        "Pos. Contabile: 9000000000000001",
        "Codice Fiscale: RSSMRA80A01H501U",
    ]
    for i, text in enumerate(left):
        page.insert_text((56, 180 + i * 13), text, fontsize=9)
    for i, text in enumerate(right_lines):
        page.insert_text((327, 176 + i * 10), text, fontsize=9)
    page.insert_text((56, 270), "OGGETTO: SOLLECITO DI PAGAMENTO IMU", fontsize=9)
    page.insert_text((56, 290), "Spese di spedizione 2,00", fontsize=9)
    out = doc.tobytes()
    doc.close()
    return out


def test_extract_address_window_nominativo_su_due_righe():
    pdf = _make_sollecito_pdf([
        "ACME SAS DI ROSSI MARIO",
        "& F.LLI",
        "VIA ROMA 17",
        "22015 GRAVEDONA ED UNITI CO",
    ])
    addr = PdfExtractor(pdf).extract_address()
    assert addr.indirizzo == "VIA ROMA 17"
    assert addr.cap == "22015"
    assert addr.comune == "GRAVEDONA ED UNITI"
    assert addr.provincia == "CO"
    assert addr.stato_estero == ""


def test_extract_address_window_estero():
    pdf = _make_sollecito_pdf([
        "ROSSI MARIO",
        "CALLE EJEMPLO AP 11",
        "1204 CARACAS",
        "VENEZUELA",
    ])
    addr = PdfExtractor(pdf).extract_address()
    assert addr.indirizzo == "CALLE EJEMPLO AP 11"
    assert addr.cap == "1204"
    assert addr.comune == "CARACAS"
    assert addr.provincia == ""
    assert addr.stato_estero == "Venezuela"


def test_extract_address_window_senza_nominativo_non_estrae():
    # Una riga "CAP COMUNE PROV" isolata a destra non basta: serve via + nominativo.
    pdf = _make_sollecito_pdf(["VIA ROMA 17", "65015 MONTESILVANO PE"])
    with pytest.raises(AddressExtractionError):
        PdfExtractor(pdf).extract_address()
