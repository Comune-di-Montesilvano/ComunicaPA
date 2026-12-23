#!/bin/sh
# apps/frontend-citizen/nginx/20-runtime-config.sh
# Genera la config runtime del frontend da API_BASE/SENTRY_DSN/SENTRY_ENVIRONMENT.
set -eu
# Default: /api — il nginx del container proxya verso il backend sulla rete
# Docker (stesso dominio, niente CORS). Override solo per topologie particolari.
: "${API_BASE:=/api}"
case "$API_BASE" in
  *[!A-Za-z0-9_.:/-]*)
    echo "API_BASE contiene caratteri non ammessi: $API_BASE" >&2
    exit 1
    ;;
esac
# SENTRY_DSN/SENTRY_ENVIRONMENT sono opzionali (SDK disattivato se vuote).
: "${SENTRY_DSN:=}"
: "${SENTRY_ENVIRONMENT:=}"
case "$SENTRY_DSN" in
  *[!A-Za-z0-9_.:/@?-]*)
    echo "SENTRY_DSN contiene caratteri non ammessi: $SENTRY_DSN" >&2
    exit 1
    ;;
esac
# SENTRY_ENVIRONMENT è per design un nome di istanza/ente scelto liberamente
# dall'operatore (es. "Comune di Montesilvano", con spazio) — il charset
# ammesso include lo spazio, escludendo solo i caratteri pericolosi per
# l'interpolazione shell nell'heredoc sotto (apice singolo, dollaro,
# backtick, backslash).
case "$SENTRY_ENVIRONMENT" in
  *[!A-Za-z0-9_.\ -]*)
    echo "SENTRY_ENVIRONMENT contiene caratteri non ammessi: $SENTRY_ENVIRONMENT" >&2
    exit 1
    ;;
esac
# In /tmp (tmpfs) e non nella root html: il container gira con filesystem in sola
# lettura (read_only nel docker-compose.yml). default.conf serve /config.js da qui.
# RUNTIME_CONFIG_DIR serve solo ai test: default.conf legge il percorso fisso.
: "${RUNTIME_CONFIG_DIR:=/tmp/runtime-config}"
mkdir -p "$RUNTIME_CONFIG_DIR"
# Resolver di nginx per il nome `backend` (default.conf): il DNS della rete dei container,
# cioe' il primo nameserver di /etc/resolv.conf (Docker 127.0.0.11, podman aardvark-dns sul
# gateway della rete). Gli eventuali successivi sono DNS dell'host, che non conoscono i nomi
# dei servizi: nginx li userebbe a turno e `backend` risulterebbe a tratti inesistente.
ns=$(awk '$1 == "nameserver" { print $2; exit }' /etc/resolv.conf)
case "$ns" in
  '' | *[!0-9A-Fa-f.:]*)
    echo "nameserver non valido in /etc/resolv.conf: '$ns'" >&2
    exit 1
    ;;
  *:*) ns="[$ns]" ;;
esac
echo "resolver $ns valid=10s;" > "$RUNTIME_CONFIG_DIR/resolver.conf"
cat > "$RUNTIME_CONFIG_DIR/config.js" <<EOF
window.__COMUNICAPA_CONFIG__ = { apiBase: '${API_BASE}', sentryDsn: '${SENTRY_DSN}', sentryEnvironment: '${SENTRY_ENVIRONMENT}' };
EOF

# Header di sicurezza, inclusi da default.conf. Generati qui perche' connect-src dipende
# da SENTRY_DSN e API_BASE.
# Origine (schema://host[:porta]) di un URL assoluto, senza credenziali; vuota se relativo.
origin_of() {
  case "$1" in
    http://* | https://*) ;;
    *) return 0 ;;
  esac
  hostport=${1#*://}
  hostport=${hostport%%[/?]*}
  echo " ${1%%://*}://${hostport##*@}"
}
connect_src="'self'$(origin_of "$SENTRY_DSN")$(origin_of "$API_BASE")"
# img-src https: = logo dell'ente a URL configurabile; style 'unsafe-inline' = attributi style
# di React; blob: = anteprime PDF.
csp="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'"
csp="$csp; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src $connect_src"
csp="$csp; frame-src 'self' blob:; object-src 'self' blob:; base-uri 'self'; form-action 'self'"
csp="$csp; frame-ancestors 'self'"
cat > "$RUNTIME_CONFIG_DIR/security-headers.conf" <<EOF
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "SAMEORIGIN" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;
add_header Strict-Transport-Security "max-age=31536000" always;
add_header Content-Security-Policy "$csp" always;
EOF
