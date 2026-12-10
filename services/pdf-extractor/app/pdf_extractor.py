import io
import logging
import re
import unicodedata
from typing import Optional

import pdfplumber

from app.models import AddressData, PaymentData

logger = logging.getLogger("pdf-extractor")


class AddressExtractionError(Exception):
    pass


# Sottoclassi per tipo di errore: la risposta HTTP usa un messaggio fisso per tipo, mai il
# testo dell'eccezione (contiene un estratto della pagina, cioe' l'indirizzo del destinatario).
class EmptyPdfError(AddressExtractionError):
    pass


class AddressNotFoundError(AddressExtractionError):
    pass


# Elenco paesi (denominazione italiana) — copia di COUNTRIES in
# packages/shared-types/src/index.ts (usato da matchCountry() lato
# TS/frontend). Duplicato qui perché pdf-extractor è un microservizio
# Python separato, nessun runtime condiviso col backend Node — mantenere
# allineato se la lista TS cambia.
_COUNTRIES = [
    'Italia',
    'Afghanistan', 'Albania', 'Algeria', 'Andorra', 'Angola', 'Antigua e Barbuda',
    'Arabia Saudita', 'Argentina', 'Armenia', 'Australia', 'Austria', 'Azerbaigian',
    'Bahamas', 'Bahrein', 'Bangladesh', 'Barbados', 'Belgio', 'Belize', 'Benin',
    'Bhutan', 'Bielorussia', 'Birmania', 'Bolivia', 'Bosnia ed Erzegovina',
    'Botswana', 'Brasile', 'Brunei', 'Bulgaria', 'Burkina Faso', 'Burundi',
    'Cambogia', 'Camerun', 'Canada', 'Capo Verde', 'Ciad', 'Cile', 'Cina',
    'Cipro', 'Città del Vaticano', 'Colombia', 'Comore', 'Corea del Nord',
    'Corea del Sud', "Costa d'Avorio", 'Costa Rica', 'Croazia', 'Cuba',
    'Danimarca', 'Dominica', 'Ecuador', 'Egitto', 'El Salvador',
    'Emirati Arabi Uniti', 'Eritrea', 'Estonia', 'Eswatini', 'Etiopia', 'Figi',
    'Filippine', 'Finlandia', 'Francia', 'Gabon', 'Gambia', 'Georgia',
    'Germania', 'Ghana', 'Giamaica', 'Giappone', 'Gibuti', 'Giordania',
    'Grecia', 'Grenada', 'Guatemala', 'Guinea', 'Guinea-Bissau',
    'Guinea Equatoriale', 'Guyana', 'Haiti', 'Honduras', 'India', 'Indonesia',
    'Iran', 'Iraq', 'Irlanda', 'Islanda', 'Isole Marshall', 'Isole Salomone',
    'Israele', 'Kazakistan', 'Kenya', 'Kirghizistan', 'Kiribati', 'Kosovo',
    'Kuwait', 'Laos', 'Lesotho', 'Lettonia', 'Libano', 'Liberia', 'Libia',
    'Liechtenstein', 'Lituania', 'Lussemburgo', 'Macedonia del Nord',
    'Madagascar', 'Malawi', 'Malaysia', 'Maldive', 'Mali', 'Malta', 'Marocco',
    'Mauritania', 'Mauritius', 'Messico', 'Micronesia', 'Moldavia', 'Monaco',
    'Mongolia', 'Montenegro', 'Mozambico', 'Namibia', 'Nauru', 'Nepal',
    'Nicaragua', 'Niger', 'Nigeria', 'Norvegia', 'Nuova Zelanda', 'Oman',
    'Paesi Bassi', 'Pakistan', 'Palau', 'Panama', 'Papua Nuova Guinea',
    'Paraguay', 'Perù', 'Polonia', 'Portogallo', 'Qatar', 'Regno Unito',
    'Repubblica Ceca', 'Repubblica Centrafricana', 'Repubblica del Congo',
    'Repubblica Democratica del Congo', 'Repubblica Dominicana', 'Romania',
    'Ruanda', 'Russia', 'Saint Kitts e Nevis', 'Saint Vincent e Grenadine',
    'Samoa', 'San Marino', "Sant'Elena", 'Santa Lucia',
    'São Tomé e Príncipe', 'Senegal', 'Serbia', 'Seychelles', 'Sierra Leone',
    'Singapore', 'Siria', 'Slovacchia', 'Slovenia', 'Somalia', 'Spagna',
    'Sri Lanka', "Stati Uniti d'America", 'Sudafrica', 'Sudan',
    'Sudan del Sud', 'Suriname', 'Svezia', 'Svizzera', 'Tagikistan', 'Taiwan',
    'Tanzania', 'Thailandia', 'Timor Est', 'Togo', 'Tonga',
    'Trinidad e Tobago', 'Tunisia', 'Turchia', 'Turkmenistan', 'Tuvalu',
    'Ucraina', 'Uganda', 'Ungheria', 'Uruguay', 'Uzbekistan', 'Vanuatu',
    'Venezuela', 'Vietnam', 'Yemen', 'Zambia', 'Zimbabwe',
]


def _normalize_country(value: str) -> str:
    """Stessa normalizzazione di normalizeCountryName() in index.ts —
    lowercase, apostrofi rimossi, diacritici rimossi, spazi rimossi."""
    s = value.strip().lower()
    s = s.replace("'", "").replace("’", "")
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", "", s)


_COUNTRY_INDEX = {_normalize_country(c): c for c in _COUNTRIES}


def _match_country_suffix(line: str) -> Optional[tuple[str, str]]:
    """Cerca il più lungo suffisso (per parole) di `line` che combacia con
    un paese noto. Ritorna (comune, stato_canonico) o None se nessun paese
    riconosciuto — usato per "Residenza:<comune> <stato>" senza CAP, dove
    comune e stato sono scritti per intero sulla stessa riga senza un
    separatore univoco tra i due."""
    words = line.split()
    for k in range(len(words), 0, -1):
        candidate = " ".join(words[len(words) - k:])
        norm = _normalize_country(candidate)
        canonical = _COUNTRY_INDEX.get(norm)
        if canonical:
            comune = " ".join(words[: len(words) - k]).strip()
            if comune:
                return comune, canonical
    return None


class PdfExtractor:
    # Regex indirizzo domestico:
    # "Residente in:VIA ESEMPIO 10 - 65015 MONTESILVANO PE" oppure senza provincia a 2 lettere / provincia tronca
    _RE_DOMESTIC = re.compile(
        r"Residente\s+in\s*:\s*(.+?)\s*[-–]\s*(\d{5})\s+(.+?)\s*(?:\n|$)",
        re.MULTILINE | re.IGNORECASE,
    )
    # Regex generica: cattura tutto il contenuto dopo "Residente in:" fino a
    # newline — il parsing del contenuto (domestico vs estero) è delegato
    # rispettivamente a _RE_DOMESTIC (provato per primo) e a
    # _parse_foreign_address (fallback quando _RE_DOMESTIC non matcha).
    _RE_RESIDENTE_IN_LINE = re.compile(
        r"Residente\s+in\s*:\s*(.+?)\s*(?:\n|$)",
        re.MULTILINE | re.IGNORECASE,
    )

    # Template TARI alternativo:
    # "Residenza:65015 MONTESILVANO PE\nVIA DEI TEATINI 3\nMail:..."
    # (CAP comune provincia sulla riga della label, via sulla/e riga/e dopo)
    _RE_RESIDENZA_LABEL = re.compile(
        r"Residenza\s*:\s*(\d{5})\s+(.+?)\s+([A-Z]{2})\s*\n(.*?)\n\s*Mail\s*:",
        re.IGNORECASE | re.DOTALL,
    )

    # Template avviso PG (es. Sede legale ditta/società):
    # "Sede:65126 PESCARA PE VIA MARCO POLO 12" — CAP comune provincia PRIMA
    # della via (ordine opposto a "Residente in:"), tutto su una riga.
    # CAP a {4,5} cifre: bug reale (DOC_745021_149206.pdf, "Sede:6034 FOLIGNO
    # PG...") — CAP italiano vero 06034, lo zero iniziale si perde a monte
    # (probabile campo numerico nel sistema sorgente) — vedi _pad_cap.
    _RE_SEDE_LABEL = re.compile(
        r"Sede\s*:\s*(\d{4,5})\s+(.+?)\s+([A-Z]{2})\s+(.+?)\s*(?:Oggetto\s*:|\n|$)",
        re.IGNORECASE,
    )

    # Blocco intestazione (sempre presente in cima al documento, PF e PG):
    # "NOME\nCodice Utente NNN\nVIA ... N\nCAP COMUNE PROV\nContribuente:..."
    # Fallback usato quando l'etichetta specifica (Residenza:/Sede:) è vuota
    # — bug reale: "Residenza:\nMail:..." senza valore, indirizzo comunque
    # presente in intestazione. CAP a {4,5} cifre, vedi _RE_SEDE_LABEL sopra.
    _RE_HEADER_BLOCK = re.compile(
        r"(.+?)\n(\d{4,5})\s+(.+?)\s+([A-Z]{2})\s*\n\s*Contribuente\s*:",
        re.IGNORECASE,
    )

    # Variante del blocco intestazione con via/CAP DOPO "Contribuente:NOME"
    # invece che prima — bug reale (documento PG reale, dati anonimizzati):
    # "Sede:" presente ma vuota, _RE_HEADER_BLOCK non matcha perché in questo
    # documento l'ordine è invertito: "Contribuente:NOME\nVIA...\n
    # CAP COMUNE PROV\nC.F.:...".
    _RE_HEADER_BLOCK_AFTER_CONTRIBUENTE = re.compile(
        r"Contribuente\s*:[^\n]*\n(.+?)\n(\d{4,5})\s+(.+?)\s+([A-Z]{2})\s*\n\s*C\.F\.\s*:",
        re.IGNORECASE,
    )

    # Template TARI saldo persona fisica: "Residenza:65010 SPOLTORE PE VIA
    # SANTA LUCIA 42 Oggetto:..." — stessa struttura one-line di _RE_SEDE_LABEL
    # (CAP comune provincia PRIMA della via) ma con label "Residenza" invece
    # di "Sede" e nessun "Mail:" a chiudere la riga (a differenza della
    # variante multi-riga già coperta da _RE_RESIDENZA_LABEL) — verificato dal
    # vivo, DOC_733465_147355.pdf.
    _RE_RESIDENZA_INLINE_LABEL = re.compile(
        r"Residenza\s*:\s*(\d{4,5})\s+(.+?)\s+([A-Z]{2})\s+(.+?)\s*(?:Oggetto\s*:|\n|$)",
        re.IGNORECASE,
    )

    # "Residenza:<comune> <stato estero>\n<via, 1+ righe>\nOggetto:"/"Mail:" —
    # variante ESTERA di _RE_RESIDENZA_INLINE_LABEL/_RE_RESIDENZA_LABEL: nessun
    # CAP a inizio riga (le due sopra richiedono \d, non matchano), comune e
    # stato scritti per intero sulla prima riga, via su 1+ righe successive.
    # Verificato dal vivo su 6 documenti reali (Regno Unito, Stati Uniti
    # d'America, Svizzera, Giappone, Malta, Germania) — vedi
    # _match_country_suffix per il parsing comune/stato.
    _RE_RESIDENZA_ESTERO_BLOCK = re.compile(
        r"Residenza\s*:\s*(.+?)\s*\n(.*?)\n\s*(?:Oggetto\s*:|Mail\s*:)",
        re.IGNORECASE | re.DOTALL,
    )

    # Etichetta CF/PIVA: "C.F.:<CF16>" (persona fisica) oppure
    # "C.F.: P.Iva:<piva11>" (persona giuridica, label P.Iva subito dopo
    # C.F. sulla stessa riga) — verificato dal vivo su documento reale.
    # Il gruppo "P.Iva:" opzionale copre entrambi i formati con la stessa
    # regex: se assente, il valore catturato è comunque quello dopo "C.F.:".
    _RE_CF_LABEL = re.compile(
        r"C\.F\.\s*:\s*(?:P\.?\s*Iva\s*:\s*)?([A-Z0-9]{11,16})",
        re.IGNORECASE,
    )

    # Regex testo per fallback (quando il QR non è leggibile)
    _RE_CBILL = re.compile(
        r"[A-Z0-9]{5}\s+((?:\d[\d ]{16,20}\d))\s+(\d{11})",
        re.MULTILINE,
    )
    _RE_IMPORTO = re.compile(
        r"(\d[\d\.]*[,\.]\d{2})\s*[Ee]uro\s*\(?(?:rata\s+unica|unica)\)?",
        re.IGNORECASE,
    )
    _RE_SCADENZA = re.compile(
        r"entro\s+(?:il\s+)?(\d{1,2}/\d{1,2}/\d{4})",
        re.IGNORECASE,
    )

    # Regex per classificazione pagina pagamento
    _RE_RATA_UNICA = re.compile(r"RATA\s+UNICA", re.IGNORECASE)
    _RE_RATA_N = re.compile(r"(\d+)\s*°?\s*RATA", re.IGNORECASE)

    # Etichetta + scadenza abbinate (usata SOLO quando una pagina contiene più
    # di un QR — es. "1° RATA"/"2° RATA" affiancate sulla stessa pagina): la
    # data nella stessa etichetta evita di doverla recuperare a parte da un
    # match "entro" generico sull'intera pagina, che con più rate sulla
    # stessa pagina non è più univoco.
    _RE_RATA_LABEL_WITH_DATE = re.compile(
        r"(RATA\s+UNICA|(\d+)\s*°?\s*RATA)\b(?:\s*di\s*[\d.,]+\s*€?)?\s*entro\s+(?:il\s+)?(\d{1,2}/\d{1,2}/\d{4})",
        re.IGNORECASE,
    )

    def __init__(self, pdf_bytes: bytes):
        self._pdf_bytes = pdf_bytes

    def _open(self):
        return pdfplumber.open(io.BytesIO(self._pdf_bytes))

    @staticmethod
    def _pad_cap(cap: str) -> str:
        """CAP italiano sempre 5 cifre — un CAP a 4 cifre letto dal PDF ha
        quasi certamente perso lo zero iniziale a monte (campo numerico nel
        sistema sorgente, bug reale: 'FOLIGNO PG' CAP vero 06034, letto
        '6034'). Zero-pad, non tocca CAP già a 5 cifre o non numerici."""
        return cap.zfill(5) if cap.isdigit() and len(cap) < 5 else cap

    # ------------------------------------------------------------------
    # Indirizzo
    # ------------------------------------------------------------------

    def extract_address(self) -> AddressData:
        with self._open() as pdf:
            if not pdf.pages:
                raise EmptyPdfError("PDF vuoto")
            text = pdf.pages[0].extract_text() or ""

        m = self._RE_DOMESTIC.search(text)
        if m:
            indirizzo = m.group(1).strip()
            cap = m.group(2).strip()
            rest = m.group(3).strip()
            prov_match = re.search(r"^(.*?)\s+([A-Z]{2})$", rest)
            if prov_match:
                comune = prov_match.group(1).strip()
                provincia = prov_match.group(2).strip()
            else:
                comune = rest
                provincia = ""
            return AddressData(
                indirizzo=indirizzo,
                cap=cap,
                comune=comune,
                provincia=provincia,
                stato_estero="",
            )

        m = self._RE_RESIDENTE_IN_LINE.search(text)
        if m:
            foreign = self._parse_foreign_address(m.group(1))
            if foreign:
                return foreign

        m = self._RE_RESIDENZA_LABEL.search(text)
        if m:
            indirizzo = re.sub(r"\s+", " ", m.group(4)).strip()
            return AddressData(
                indirizzo=indirizzo,
                cap=m.group(1).strip(),
                comune=m.group(2).strip(),
                provincia=m.group(3).strip(),
                stato_estero="",
            )

        m = self._RE_SEDE_LABEL.search(text)
        if m:
            return AddressData(
                indirizzo=re.sub(r"\s+", " ", m.group(4)).strip(),
                cap=self._pad_cap(m.group(1).strip()),
                comune=m.group(2).strip(),
                provincia=m.group(3).strip(),
                stato_estero="",
            )

        m = self._RE_RESIDENZA_INLINE_LABEL.search(text)
        if m:
            return AddressData(
                indirizzo=re.sub(r"\s+", " ", m.group(4)).strip(),
                cap=self._pad_cap(m.group(1).strip()),
                comune=m.group(2).strip(),
                provincia=m.group(3).strip(),
                stato_estero="",
            )

        m = self._RE_RESIDENZA_ESTERO_BLOCK.search(text)
        if m:
            match = _match_country_suffix(re.sub(r"\s+", " ", m.group(1)).strip())
            if match:
                comune, stato = match
                indirizzo = re.sub(r"\s+", " ", m.group(2)).strip()
                if indirizzo:
                    return AddressData(
                        indirizzo=indirizzo,
                        cap="",
                        comune=comune,
                        provincia="",
                        stato_estero=stato,
                    )

        m = self._RE_HEADER_BLOCK.search(text)
        if m:
            return AddressData(
                indirizzo=re.sub(r"\s+", " ", m.group(1)).strip(),
                cap=self._pad_cap(m.group(2).strip()),
                comune=m.group(3).strip(),
                provincia=m.group(4).strip(),
                stato_estero="",
            )

        m = self._RE_HEADER_BLOCK_AFTER_CONTRIBUENTE.search(text)
        if m:
            return AddressData(
                indirizzo=re.sub(r"\s+", " ", m.group(1)).strip(),
                cap=self._pad_cap(m.group(2).strip()),
                comune=m.group(3).strip(),
                provincia=m.group(4).strip(),
                stato_estero="",
            )

        window = self._extract_address_window()
        if window:
            return window

        raise AddressNotFoundError(
            f"Pattern 'Residente in:' non trovato. Testo pagina 0:\n{text[:500]}"
        )

    # Riga finale del blocco destinatario in finestra busta: "CAP COMUNE PROV".
    _RE_WINDOW_CAP_LINE = re.compile(r"^(\d{4,5})\s+(.+?)\s+([A-Z]{2})$")

    def _extract_address_window(self) -> Optional[AddressData]:
        """Blocco destinatario nella colonna destra della pagina 0 (finestra
        busta), senza etichette: "NOMINATIVO (1+ righe)\\nVIA ...\\nCAP COMUNE
        PROV". Template "Sollecito con notifica" Maggioli (verificato dal vivo,
        tracciato PEC IMU senza colonne indirizzo nel CSV): a sinistra sulla
        stessa altezza ci sono "Data sollecito:"/"Pos. Contabile:", quindi il
        testo pagina mescola le due colonne — si leggono le sole parole a
        destra di metà pagina, sopra "OGGETTO". Ultimo fallback: i template
        con etichetta restano prioritari. La via è la riga subito sopra
        quella col CAP; sopra deve esserci almeno una riga di nominativo."""
        with self._open() as pdf:
            if not pdf.pages:
                return None
            page = pdf.pages[0]
            words = page.extract_words()
            mid = page.width * 0.45
        oggetto_top = min(
            (w["top"] for w in words if w["text"].upper().startswith("OGGETTO")),
            default=None,
        )
        right = [
            w for w in words
            if w["x0"] >= mid and (oggetto_top is None or w["top"] < oggetto_top)
        ]
        lines: list[list[dict]] = []
        for w in sorted(right, key=lambda w: (w["top"], w["x0"])):
            if lines and abs(lines[-1][0]["top"] - w["top"]) <= 3:
                lines[-1].append(w)
            else:
                lines.append([w])
        texts = [
            " ".join(w["text"] for w in sorted(line, key=lambda w: w["x0"]))
            for line in lines
        ]
        for i in range(len(texts) - 1, 1, -1):
            m = self._RE_WINDOW_CAP_LINE.match(texts[i])
            if m:
                return AddressData(
                    indirizzo=re.sub(r"\s+", " ", texts[i - 1]).strip(),
                    cap=self._pad_cap(m.group(1)),
                    comune=m.group(2).strip(),
                    provincia=m.group(3),
                    stato_estero="",
                )
            # Estero: "VIA\n[CAP] COMUNE\nSTATO" (verificato dal vivo,
            # Venezuela). Stato riconosciuto solo se è un paese noto per
            # intero, CAP numerico iniziale separato come in
            # _parse_foreign_address.
            stato = _COUNTRY_INDEX.get(_normalize_country(texts[i]))
            if stato and stato != "Italia" and i >= 3:
                cm = re.match(r"^(\d{3,6})\s+(.+)$", texts[i - 1])
                cap, comune = (cm.group(1), cm.group(2)) if cm else ("", texts[i - 1])
                return AddressData(
                    indirizzo=re.sub(r"\s+", " ", texts[i - 2]).strip(),
                    cap=cap,
                    comune=comune.strip(),
                    provincia="",
                    stato_estero=stato,
                )
        return None

    def extract_fiscal_code(self) -> Optional[str]:
        """Estrae CF/PIVA dal testo pagina 0 — fallback per righe dove il CSV
        del tracciato riporta un CF/PIVA malformato in modo non recuperabile
        dal solo zero-pad (vedi normalizeCodiceFiscale lato Node)."""
        with self._open() as pdf:
            if not pdf.pages:
                return None
            text = pdf.pages[0].extract_text() or ""
        m = self._RE_CF_LABEL.search(text)
        return m.group(1).upper() if m else None

    @staticmethod
    def _parse_foreign_address(line: str) -> Optional["AddressData"]:
        """Parsing indirizzo estero per segmenti (non una singola regex): il
        formato reale varia troppo (CAP 4/5 cifre, CAP alfanumerico, CAP
        assente, CAP incorporato nella via, nome stato ripetuto tra
        parentesi) per una regex unica — verificato su 10 documenti reali
        Maggioli (Belgio/Svizzera/Germania/Canada), vedi design doc
        2026-07-28-indirizzo-estero-design.md Sezione 5.

        1. Split su " - " (normalizzato da en-dash).
        2. Ultimo segmento = stato.
        3. Penultimo segmento = "[CAP] comune": primo token numerico
           3-6 cifre -> CAP guess, resto -> comune; altrimenti CAP vuoto e
           l'intero segmento è comune (limite noto: CAP alfanumerici tipo
           Canada restano dentro il comune).
        4. Segmenti restanti = indirizzo grezzo, ripulito da una keyword
           esplicita "CAP <valore>" (CAP autoritativo, sovrascrive il guess
           del punto 3) e da una parentetica finale tipo "(Svizzera)".
        """
        normalized = line.replace("–", "-").strip()
        parts = [p.strip() for p in normalized.split(" - ") if p.strip()]
        if len(parts) < 3:
            return None

        stato = parts[-1]
        capcomune = parts[-2]
        indirizzo_raw = " - ".join(parts[:-2])

        # Sanity check: uno "stato" che inizia con un CAP (3-6 cifre seguite
        # da spazio) non è un nome di stato estero ma un frammento "CAP
        # comune" — sintomo di un indirizzo domestico malformato (es. manca
        # la provincia a 2 lettere richiesta da _RE_DOMESTIC) che senza
        # questo controllo verrebbe silenziosamente interpretato come
        # estero, perdendo il CAP e producendo un indirizzo bogus. Meglio
        # fallire rumorosamente (fallback a _RE_RESIDENZA_LABEL o
        # AddressExtractionError) che un dato sbagliato.
        if re.match(r"^\d{3,6}\s", stato):
            return None

        cap_match = re.search(r"CAP\.?\s*(\w+)", indirizzo_raw, re.IGNORECASE)
        cap_explicit = cap_match.group(1) if cap_match else None
        if cap_explicit:
            indirizzo = re.sub(
                r"\s*-?\s*CAP\.?\s*\w+\s*(\([^)]*\))?", "", indirizzo_raw, flags=re.IGNORECASE
            ).strip()
        else:
            indirizzo = indirizzo_raw
        indirizzo = re.sub(r"\s*\([^)]*\)\s*$", "", indirizzo).strip()

        cm = re.match(r"^(\d{3,6})\s+(.+)$", capcomune)
        if cm:
            cap_guess, comune = cm.group(1), cm.group(2)
        else:
            cap_guess, comune = None, capcomune

        cap = cap_explicit or cap_guess or ""

        if not indirizzo or not comune or not stato:
            return None

        return AddressData(
            indirizzo=indirizzo,
            cap=cap,
            comune=comune,
            provincia="",
            stato_estero=stato,
        )

    # ------------------------------------------------------------------
    # Pagamento — QR code (primario) + testo (fallback / scadenza)
    # ------------------------------------------------------------------

    @staticmethod
    def _parse_pagopa_qr(text: str) -> Optional["PaymentData"]:
        """Parsa PAGOPA|002|<numero>|<cf_ente>|<centesimi> → PaymentData."""
        parts = text.split("|")
        if len(parts) < 5 or parts[0] != "PAGOPA":
            return None
        try:
            centesimi = int(parts[4])
            importo = f"{centesimi // 100},{centesimi % 100:02d}"
        except ValueError:
            importo = ""
        return PaymentData(numero_avviso=parts[2], cf_ente=parts[3], importo=importo)

    @staticmethod
    def _classify_payment_page(text: str) -> tuple[str, Optional[int]]:
        """Ritorna ('unica', None) | ('rata', N) | ('unknown', None) in base
        all'etichetta testuale della pagina. MAI l'ordine di pagina: alcuni
        documenti hanno solo rate, altri solo rata unica, altri entrambe le
        opzioni (stesso importo, due modalità di pagamento alternative)."""
        if PdfExtractor._RE_RATA_UNICA.search(text):
            return "unica", None
        m = PdfExtractor._RE_RATA_N.search(text)
        if m:
            return "rata", int(m.group(1))
        return "unknown", None

    @staticmethod
    def _find_cbill_pages(doc) -> list[int]:
        """Tutte le pagine con dicitura CBILL (QR pagamento reale), in ordine
        di apparizione nel documento — non ci si ferma più alla prima."""
        pages = []
        for i in range(len(doc)):
            text = (doc[i].get_text() or "").upper()
            if "CBILL" in text:
                pages.append(i)
        return pages

    @staticmethod
    def _importo_to_cents(importo: str) -> Optional[int]:
        try:
            euro, _, cents = importo.partition(",")
            cents = (cents + "00")[:2]
            return int(euro) * 100 + int(cents)
        except (ValueError, AttributeError):
            return None

    @staticmethod
    def _parse_scadenza(s: str):
        from datetime import datetime
        try:
            return datetime.strptime(s, "%d/%m/%Y").date()
        except (ValueError, TypeError):
            return None

    @staticmethod
    def _decode_qr(img: "Image.Image"):
        """Decodifica QR con preprocessing grayscale + autocontrast."""
        from PIL import ImageOps
        from pyzbar.pyzbar import decode as qr_decode

        gray = ImageOps.autocontrast(ImageOps.grayscale(img))
        codes = qr_decode(gray)
        if not codes:
            codes = qr_decode(img)
        return codes

    def extract_qr_texts(self, max_pages: int = 1) -> list[str]:
        """Testo di tutti i QR delle prime `max_pages` pagine, nell'ordine in
        cui compaiono, senza interpretarli (es. il link di accesso rapido
        dell'avviso di avvenuta ricezione SEND). Prima le immagini embedded,
        poi il rendering della pagina se nessuna immagine contiene un QR."""
        from PIL import Image
        import pymupdf

        texts: list[str] = []
        doc = pymupdf.open(stream=self._pdf_bytes, filetype="pdf")
        try:
            for page in list(doc)[:max_pages]:
                found: list[str] = []
                for img_info in page.get_images(full=True):
                    try:
                        img = Image.open(io.BytesIO(doc.extract_image(img_info[0])["image"]))
                        if img.width < 50 or img.height < 50:
                            continue
                        found.extend(c.data.decode("utf-8") for c in self._decode_qr(img))
                    except Exception:
                        continue
                if not found:
                    # Il QR dell'AAR SEND è vettoriale: si legge solo dal rendering.
                    for zoom in (2, 3):
                        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom))
                        img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                        found = [c.data.decode("utf-8") for c in self._decode_qr(img)]
                        if found:
                            break
                texts.extend(t for t in found if t not in texts)
        finally:
            doc.close()
        return texts

    def _extract_payment_from_page_qr(
        self, doc, page_idx: int, max_results: Optional[int] = 1
    ) -> tuple[list["PaymentData"], list[str]]:
        """QR di una pagina: immagini embedded poi rendering 3x/4x.

        `max_results=1` (default, comportamento storico): si ferma al primo
        QR valido trovato tra le immagini embedded, poi fallback rendering
        se nessuna ha funzionato. `max_results=None`: raccoglie TUTTI i QR
        embedded della pagina (una pagina con più rate affiancate, es.
        "1° RATA"/"2° RATA", ne contiene più di uno) — nessun fallback
        rendering in questo caso (il rendering intero pagina non permette
        di isolare QR multipli)."""
        from PIL import Image
        import pymupdf

        warnings: list[str] = []
        page = doc[page_idx]
        results: list[PaymentData] = []

        images = page.get_images(full=True)
        try:
            images = sorted(
                images,
                key=lambda info: (
                    round(page.get_image_bbox(info).y0),
                    round(page.get_image_bbox(info).x0),
                ),
            )
        except Exception:
            warnings.append(f"Pagina {page_idx}: ordinamento immagini per bbox fallito, uso ordine nativo")

        for img_info in images:
            try:
                base = doc.extract_image(img_info[0])
                img = Image.open(io.BytesIO(base["image"]))
                if img.width < 50 or img.height < 50:
                    continue
                for code in self._decode_qr(img):
                    result = self._parse_pagopa_qr(code.data.decode("utf-8"))
                    if result:
                        results.append(result)
                        break
            except Exception:
                continue
            if max_results is not None and len(results) >= max_results:
                return results, warnings

        if results:
            return results, warnings

        for zoom in (3, 4):
            try:
                pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom))
                img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                for code in self._decode_qr(img):
                    result = self._parse_pagopa_qr(code.data.decode("utf-8"))
                    if result:
                        results.append(result)
                        if max_results is not None and len(results) >= max_results:
                            return results, warnings
            except Exception:
                # Dettaglio dell'eccezione nel log, nella risposta solo il messaggio fisso.
                logger.exception("Pagina %s: rendering %sx fallito", page_idx, zoom)
                warnings.append(f"Pagina {page_idx}: rendering {zoom}x fallito")

        if not results:
            warnings.append(f"Pagina {page_idx}: QR PagoPA non decodificato")
        return results, warnings

    def _extract_payment_from_text(self) -> Optional[PaymentData]:
        """Fallback: estrae dati PagoPA via regex sul testo del PDF."""
        with self._open() as pdf:
            full_text = "\n".join((p.extract_text() or "") for p in pdf.pages)

        m_cbill = self._RE_CBILL.search(full_text)
        if not m_cbill:
            return None

        numero_avviso = re.sub(r"\s+", "", m_cbill.group(1))
        cf_ente = m_cbill.group(2)

        importo = ""
        m_imp = self._RE_IMPORTO.search(full_text)
        if m_imp:
            raw = m_imp.group(1)
            if "," in raw:
                importo = raw.replace(".", "")
            else:
                importo = raw.replace(".", ",")

        scadenza = ""
        m_sc = self._RE_SCADENZA.search(full_text)
        if m_sc:
            scadenza = m_sc.group(1)

        return PaymentData(
            numero_avviso=numero_avviso,
            cf_ente=cf_ente,
            importo=importo,
            scadenza=scadenza,
        )

    def extract_payment(self) -> tuple[Optional[PaymentData], list[PaymentData], list[str]]:
        """
        Scansiona TUTTO il documento per pagine CBILL (non più solo la
        prima), classifica ciascuna via etichetta testuale ("RATA UNICA" ->
        totale, "N RATA" -> rata N — il numero nell'etichetta determina
        l'indice, non la posizione pagina), estrae il QR di ciascuna.
        Ritorna (totale, rate, warnings): rate ordinate per indice
        riconosciuto. Controlli di coerenza (somma, scadenze consecutive,
        unica~=prima rata) producono warning, mai bloccanti.
        """
        warnings: list[str] = []
        totale: Optional[PaymentData] = None
        rate_by_index: dict[int, PaymentData] = {}
        unknown_rate: list[PaymentData] = []

        try:
            import pymupdf

            doc = pymupdf.open(stream=self._pdf_bytes, filetype="pdf")
            cbill_pages = self._find_cbill_pages(doc)

            if not cbill_pages:
                warnings.append("Nessuna pagina PagoPA (CBILL) individuata")
            else:
                for page_idx in cbill_pages:
                    payments, page_warnings = self._extract_payment_from_page_qr(doc, page_idx, max_results=None)
                    warnings.extend(page_warnings)
                    if not payments:
                        continue

                    if len(payments) == 1:
                        # Percorso storico: una rata/etichetta per pagina.
                        text = doc[page_idx].get_text() or ""
                        kind, n = self._classify_payment_page(text)
                        payment = payments[0]
                        if not payment.scadenza:
                            # Il QR PagoPA non porta la scadenza: recuperata dal
                            # testo della STESSA pagina (non dal testo globale,
                            # che confonderebbe le scadenze di rate diverse).
                            m_sc = self._RE_SCADENZA.search(text)
                            if m_sc:
                                payment.scadenza = m_sc.group(1)
                        if kind == "unica":
                            totale = payment
                        elif kind == "rata" and n is not None:
                            rate_by_index[n] = payment
                        else:
                            # Indice non numerabile in modo affidabile (nessuna
                            # etichetta "N RATA"): tenuta in una lista separata,
                            # sempre accodata in fondo a `rate` — non può mai
                            # collidere con l'indice di una rata numerata reale
                            # trovata prima o dopo nel loop.
                            unknown_rate.append(payment)
                            warnings.append(f"Pagina {page_idx}: etichetta rata non riconosciuta, aggiunta in coda a rate")
                        continue

                    # Più QR sulla stessa pagina (es. "1° RATA"/"2° RATA"
                    # affiancate): il testo non sortato scrambla l'ordine di
                    # lettura su layout multi-colonna (bug reale verificato:
                    # get_text() senza sort=True restituiva la 2° RATA PRIMA
                    # della 1°) — sort=True ripristina l'ordine visivo, e
                    # ogni etichetta porta con sé la propria scadenza (niente
                    # più un unico match "entro" per l'intera pagina, non più
                    # univoco con più rate sulla stessa pagina). Abbinamento
                    # posizionale: N-esimo QR (ordinato per bbox) <-> N-esima
                    # etichetta (ordinata per posizione nel testo).
                    sorted_text = doc[page_idx].get_text(sort=True) or ""
                    labels = self._RE_RATA_LABEL_WITH_DATE.findall(sorted_text)
                    if len(labels) != len(payments):
                        warnings.append(
                            f"Pagina {page_idx}: {len(payments)} QR ma {len(labels)} etichette rata — "
                            "abbinamento non affidabile, rate aggiunte in coda senza scadenza/indice"
                        )
                        unknown_rate.extend(payments)
                        continue
                    for payment, (label, n_str, scadenza) in zip(payments, labels):
                        payment.scadenza = scadenza
                        if label.strip().upper().startswith("RATA UNICA"):
                            totale = payment
                        elif n_str:
                            rate_by_index[int(n_str)] = payment
                        else:
                            unknown_rate.append(payment)
        except Exception:
            logger.exception("Estrazione QR fallita")
            warnings.append("Estrazione QR fallita")

        rate = [rate_by_index[k] for k in sorted(rate_by_index.keys())] + unknown_rate

        text_fallback = self._extract_payment_from_text()
        if totale is None and not rate and text_fallback:
            warnings.append("QR non leggibile: dati PagoPA estratti dal testo (fallback)")
            totale = text_fallback
        elif totale and text_fallback and text_fallback.scadenza and not totale.scadenza:
            totale.scadenza = text_fallback.scadenza

        if totale and rate:
            totale_cents = self._importo_to_cents(totale.importo)
            rate_cents_list = [self._importo_to_cents(r.importo) for r in rate]
            if totale_cents is not None and all(c is not None for c in rate_cents_list):
                if totale_cents != sum(rate_cents_list):
                    warnings.append(
                        f"Somma rate ({sum(rate_cents_list) / 100:.2f}) diversa dal totale ({totale_cents / 100:.2f})"
                    )
            if totale.scadenza and rate[0].scadenza and totale.scadenza != rate[0].scadenza:
                warnings.append("Scadenza rata unica diversa dalla scadenza della prima rata")

        if len(rate) > 1:
            date_objs = [self._parse_scadenza(r.scadenza) for r in rate]
            if all(d is not None for d in date_objs) and date_objs != sorted(date_objs):
                warnings.append("Scadenze delle rate non in ordine crescente")

        return totale, rate, warnings
