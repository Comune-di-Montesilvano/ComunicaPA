export type SettingValue = string | number | boolean;
export type SettingType = 'string' | 'number' | 'boolean';

export interface SettingDef {
  /** Variabile d'ambiente di fallback (installazioni pre-migrazione). */
  env?: string;
  type: SettingType;
  /** true = cifrato in DB e mascherato nelle risposte admin. */
  secret?: boolean;
  /** true = solo bootstrap: risolto da env/default, mai letto/scritto in DB né modificabile da UI. */
  bootstrapOnly?: boolean;
  default: SettingValue;
}

export const MASKED_VALUE = '••••••••';

export const SETTING_DEFS = {
  'brand.name': { env: 'BRAND_NAME', type: 'string', default: 'Ente' },
  'brand.subtitle': { type: 'string', default: '' },
  'brand.logo': { env: 'BRAND_LOGO', type: 'string', default: '' },
  'brand.favicon': { type: 'string', default: '' },
  'retention.maxDays': { env: 'RETENTION_MAX_DAYS', type: 'number', default: 90 },
  // Tabella abbreviazioni denominazione destinatario (JSON array
  // [{pattern, replacement}]), usata sia da POSTAL (Denominazione1/2 max 44
  // char ciascuna) sia da SEND (denomination max 88 char) quando il nome
  // completo eccede il limite — es. dicitura legale eredi. Cross-canale,
  // per questo in app_settings e non in postal_provider_configs (che è
  // audit/config per-provider, non wording generico).
  'notifiche.denominazioneAbbreviations': {
    type: 'string',
    default: JSON.stringify([
      { pattern: 'IMPERSONALMENTE E COLLETTIVAMENTE AGLI EREDI DI', replacement: 'EREDI DI' },
    ]),
  },
  'enrichment.retentionDays': { type: 'number', default: 30 },
  'domicileVerification.retentionDays': { type: 'number', default: 7 },
  'resendScan.retentionDays': { type: 'number', default: 30 },
  'resendScan.maxRecipients': { type: 'number', default: 5000 },
  'smtp.host': { env: 'SMTP_HOST', type: 'string', default: 'localhost' },
  'smtp.port': { env: 'SMTP_PORT', type: 'number', default: 587 },
  'smtp.secure': { env: 'SMTP_SECURE', type: 'boolean', default: false },
  'smtp.user': { env: 'SMTP_USER', type: 'string', default: '' },
  'smtp.password': { env: 'SMTP_PASSWORD', type: 'string', secret: true, default: '' },
  'smtp.from': { env: 'SMTP_FROM', type: 'string', default: 'noreply@comunicapa.local' },
  'pec.host': { env: 'PEC_HOST', type: 'string', default: 'localhost' },
  'pec.port': { env: 'PEC_PORT', type: 'number', default: 587 },
  'pec.secure': { env: 'PEC_SECURE', type: 'boolean', default: false },
  'pec.user': { env: 'PEC_USER', type: 'string', default: '' },
  'pec.password': { env: 'PEC_PASSWORD', type: 'string', secret: true, default: '' },
  'pec.from': { env: 'PEC_FROM', type: 'string', default: 'noreply@pec.comunicapa.local' },
  // Firma remota Aruba (ARSS): solo parametri di servizio. Credenziali e OTP
  // del firmatario si digitano al momento e non vengono mai salvati.
  'remoteSign.enabled': { type: 'boolean', default: false },
  'remoteSign.wsdlUrl': { type: 'string', default: 'https://arss.arubapec.it/ArubaSignService/ArubaSignService?wsdl' },
  'remoteSign.otpDomain': { type: 'string', default: 'firma' },
  'remoteSign.typeHsm': { type: 'string', default: 'COSIGN' },
  'remoteSign.certId': { type: 'string', default: 'AS0' },
  'send.environment': { env: 'SEND_ENVIRONMENT', type: 'string', default: 'collaudo' },
  'send.test.baseUrl': { type: 'string', default: 'https://api.uat.notifichedigitali.it' },
  // Autenticazione reale verso PN (api.notifichedigitali.it): OGNI chiamata
  // richiede ENTRAMBI gli header x-api-key (portale self-care PN) e
  // Authorization: Bearer <voucher PDND> — confermato dalla documentazione
  // ufficiale developer.pagopa.it (esempio curl verbatim). Lo spec OpenAPI
  // backend da solo documenta solo x-api-key perché non descrive il layer
  // di gateway PDND davanti al backend. purposeId (sotto) resta necessario:
  // usato per ottenere il voucher PDND via PdndAuthService.
  'send.test.apiKey': { type: 'string', secret: true, default: '' },
  'send.test.purposeId': { type: 'string', default: '' },
  // Alcuni account PN sono associati a più "cx_groups" (gruppi utenti ente
  // configurati sul portale self-care PN): in quel caso PN rifiuta la
  // richiesta di invio senza un group esplicito (errore reale riscontrato:
  // "Specify a group in cx_groups=[...]"). Facoltativo — se l'account ha un
  // solo gruppo, PN non lo richiede e questo campo può restare vuoto.
  'send.test.group': { type: 'string', default: '' },
  'send.prod.baseUrl': { type: 'string', default: 'https://api.notifichedigitali.it' },
  'send.prod.apiKey': { type: 'string', secret: true, default: '' },
  'send.prod.purposeId': { type: 'string', default: '' },
  'send.prod.group': { type: 'string', default: '' },
  // apiKey PN dedicata alla sola ricerca IUN per protocollo (menu "Ricerca IUN
  // SEND"), mai usata per gli invii: va creata in self-care SENZA gruppi per
  // vedere anche gli invii di altri uffici (portale SEND, altri gestionali).
  // Vuota = funzione assente. Vedi SendIunLookupService.
  'send.test.lookupApiKey': { type: 'string', secret: true, default: '' },
  'send.prod.lookupApiKey': { type: 'string', secret: true, default: '' },
  'send.senderTaxId': { type: 'string', default: '' },
  'send.entityType': { type: 'string', default: '' },
  'send.enabledTaxonomyCodes': { type: 'string', default: '[]' },
  // Costo base "gestione piattaforma" per ogni notifica SEND digitale
  // (~1€ nel contratto tipo, vedi gara nazionale PN) — fallback quando
  // GET price/{paTaxId}/{noticeCode} non è disponibile (nessun notice
  // pagoPA associato alla notifica, o chiamata fallita). Vedi
  // docs/superpowers/specs/2026-07-21-costo-notifiche-design.md.
  'send.digitalBaseFeeCents': { type: 'number', default: 100 },
  // Firma digitale valida obbligatoria sugli allegati SEND in ogni caso:
  // massivo senza "procedi comunque", Invio Manuale e API
  // esterne bloccati invece che solo avvisati.
  'send.requireSignedAttachments': { type: 'boolean', default: false },

  'pdnd.test.tokenUrl': { type: 'string', default: 'https://auth.uat.interop.pagopa.it/token.oauth2' },
  'pdnd.test.audience': { type: 'string', default: 'auth.uat.interop.pagopa.it/client-assertion' },
  'pdnd.test.clientId': { type: 'string', default: '' },
  'pdnd.test.kid': { type: 'string', default: '' },
  'pdnd.test.privateKey': { type: 'string', secret: true, default: '' },
  'pdnd.prod.tokenUrl': { type: 'string', default: 'https://auth.interop.pagopa.it/token.oauth2' },
  'pdnd.prod.audience': { type: 'string', default: 'auth.interop.pagopa.it/client-assertion' },
  'pdnd.prod.clientId': { type: 'string', default: '' },
  'pdnd.prod.kid': { type: 'string', default: '' },
  'pdnd.prod.privateKey': { type: 'string', secret: true, default: '' },

  // INAD: solo purposeId (client PDND condiviso via pdnd.*).
  'inad.checkEnabled': { type: 'boolean', default: false },
  // Verifica consegna POSTAL su tracking pubblico Poste Italiane per gli
  // invii che GlobalCom chiude come NonConsegnato — kill-switch se
  // l'endpoint (non documentato) di poste.it cambia o va giù.
  'postalPosteTracking.enabled': { type: 'boolean', default: true },
  // Pausa tra due chiamate a poste.it (+ variazione casuale fino al 30%):
  // a 2 s Poste blocca dopo ~20 richieste (risponde 400).
  'postalPosteTracking.intervalSeconds': { type: 'number', default: 15 },
  // Pausa iniziale quando Poste blocca; raddoppia a ogni nuovo blocco fino a 4 ore.
  'postalPosteTracking.cooldownMinutes': { type: 'number', default: 30 },
  // Invio "fermo": GlobalCom non lo dà consegnato e non lo aggiorna da N giorni → entra nella verifica Poste.
  'postalPosteTracking.staleDays': { type: 'number', default: 30 },
  // SEND: verifica su Poste solo quelle in consegna da N giorni (prima l'esito arriva di norma da PN).
  'postalPosteTracking.sendStaleDays': { type: 'number', default: 15 },
  // Ricontrollo di una raccomandata ancora senza esito ogni N giorni: Poste
  // regge circa 950 controlli al giorno (blocco dopo ~20 per ~30 minuti).
  'postalPosteTracking.recheckDays': { type: 'number', default: 1 },
  'inad.test.purposeId': { type: 'string', default: '' },
  'inad.prod.purposeId': { type: 'string', default: '' },
  // Registro Imprese (PCAD-PDND, Unioncamere) — fonte del domicilio digitale
  // d'impresa (INIPEC abbandonato e rimosso). Base URL fisse (vedi
  // RegistroImpreseService), solo purposeId configurabile.
  'registroImprese.test.purposeId': { type: 'string', default: '' },
  'registroImprese.prod.purposeId': { type: 'string', default: '' },
  'anpr.c002.purposeId': { type: 'string', default: '' },
  'anpr.c019.purposeId': { type: 'string', default: '' },
  // Elaborazioni massive ANPR della Verifica Domicili (opzioni facoltative,
  // nascoste finché il purposeId è vuoto): accertamento ID unico nazionale
  // (C030, CF presente in ANPR) e verifica esistenza in vita (C007).
  'anpr.massivoId.purposeId': { type: 'string', default: '' },
  'anpr.massivoVita.purposeId': { type: 'string', default: '' },
  'anpr.trackingUserLocation': { type: 'string', default: 'comunicapa-backend' },
  'anpr.trackingLoA': { type: 'string', default: 'SpidL2' },

  'protocollo.provider': { type: 'string', default: 'tinn' },
  'protocollo.baseUrl': { type: 'string', default: '' },
  'protocollo.codiceEnte': { type: 'string', default: '' },
  'protocollo.username': { type: 'string', default: '' },
  'protocollo.password': { type: 'string', secret: true, default: '' },
  'protocollo.codiceTitolario': { type: 'string', default: '6022' },
  'protocollo.codiceAmministrazione': { type: 'string', default: '1' },
  'protocollo.unitaOrganizzativa': { type: 'string', default: '1' },
  'protocollo.mittenteDenominazione': { type: 'string', default: '' },
  'protocollo.timeoutMs': { type: 'number', default: 120000 },

  // Postalizzazione (GlobalCom e futuri provider): NON qui — vive nella
  // tabella dedicata postal_provider_configs (multi-provider, come
  // mail_server_configs per EMAIL/PEC), gestita da PostalProvidersService.
  // Tipologie abilitate e codici contratto sono scoperti automaticamente dal
  // tasto "Test" (InformazioniUtenza), non configurabili a mano.

  'system.publicUrl': {
    env: 'PUBLIC_BACKEND_URL',
    type: 'string',
    bootstrapOnly: true,
    default: 'http://localhost:8080',
  },
  'system.citizenPublicUrl': {
    env: 'CITIZEN_ORIGIN',
    type: 'string',
    bootstrapOnly: true,
    default: '',
  },
  'oidc.issuer': { env: 'OIDC_ISSUER', type: 'string', default: '' },
  'oidc.audience': { env: 'OIDC_AUDIENCE', type: 'string', default: '' },
  'oidc.jwksUri': { env: 'OIDC_JWKS_URI', type: 'string', default: '' },
  'oidc.clientId': { env: 'OIDC_CLIENT_ID', type: 'string', default: '' },
  'oidc.clientSecret': { env: 'OIDC_CLIENT_SECRET', type: 'string', secret: true, default: '' },
  'oidc.logoutUrl': { env: 'OIDC_LOGOUT_URL', type: 'string', default: '' },
  // Accesso SPID "persona giuridica" (scope legal_entity del pa-sso-proxy):
  // spegnibile da UI senza deploy. Richiede la funzione attiva lato proxy e
  // lo scope consentito a questo client, altrimenti authorize → invalid_scope.
  'oidc.legalEntityEnabled': { type: 'boolean', default: false },
  'oidc.legalEntityScope': { type: 'string', default: 'legal_entity' },
} as const satisfies Record<string, SettingDef>;

export type SettingKey = keyof typeof SETTING_DEFS;

export function isSettingKey(k: string): k is SettingKey {
  return Object.prototype.hasOwnProperty.call(SETTING_DEFS, k);
}
