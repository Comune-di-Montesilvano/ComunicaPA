import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import * as Sentry from '@sentry/react'
import './assets/css/fonts.css'
import './assets/css/theme.css'
import './assets/css/tokens.css'
import './assets/css/no-bootstrap-compat.css'
import './assets/css/backoffice-shell.css'
import './assets/css/app.css'
import './assets/css/statistics.css'
import './assets/css/motion.css'
import { App } from './App'
import { ErrorBoundary } from './ErrorBoundary'
import { ApiAuthError } from './api'

// Attivo SOLO se sentryDsn è valorizzata in window.__COMUNICAPA_CONFIG__
// (config runtime generata da nginx/20-runtime-config.sh da SENTRY_DSN_ADMIN
// — mai VITE_*, l'immagine è generica e condivisa da tutte le istanze).
const sentryDsn = window.__COMUNICAPA_CONFIG__?.sentryDsn
if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    environment: window.__COMUNICAPA_CONFIG__?.sentryEnvironment || 'unknown',
    tracesSampleRate: 0,
    // Sentry v11: dataCollection sostituisce sendDefaultPii (default false)
    // con default quasi tutti attivi — spento tutto, stesso comportamento di v10.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    // Sessione scaduta (401): apiFetch ha già riportato al login. I clic che
    // non la intercettano la lasciano come promise rifiutata: non è un errore.
    beforeSend: (event, hint) => (hint.originalException instanceof ApiAuthError ? null : event),
  })
}

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Root element not found')

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
