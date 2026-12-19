import { useEffect, useState } from 'react';
import MDEditor from '@uiw/react-md-editor';
import { Loader2 } from 'lucide-react';
import { useApp } from '../app-context';
import { GUIDA_URL, guidaSections } from '../guida';
import { useEffectiveTheme } from '../lib/theme';

// Guida operatori (public/guida/guida.md): scaricata alla prima apertura,
// poi tenuta in memoria per tutta la vita dell'app (anche a vista smontata).
let guidaMdCache: string | null = null;

/**
 * Vista Guida. L'ancora (/aiuto#<slug>) viene dall'indirizzo: sezione mostrata
 * dopo il caricamento, all'ingresso e con Indietro/Avanti (link "?" della
 * topbar e link contestuali).
 */
export function GuidaView() {
  const { route } = useApp();
  const theme = useEffectiveTheme();
  const [guidaMd, setGuidaMd] = useState<string | null>(guidaMdCache);
  const [guidaError, setGuidaError] = useState(false);
  const [guidaActiveId, setGuidaActiveId] = useState<string | null>(null);
  const guidaAnchor = route.view === 'guida' ? route.guidaAnchor : null;

  useEffect(() => {
    if (guidaMd !== null || guidaError) return;
    let cancelled = false;
    fetch(GUIDA_URL, { cache: 'no-cache' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((md) => {
        guidaMdCache = md;
        if (!cancelled) setGuidaMd(md);
      })
      .catch(() => { if (!cancelled) setGuidaError(true); });
    return () => { cancelled = true; };
  }, [guidaMd, guidaError]);

  useEffect(() => {
    if (guidaMd === null || !guidaAnchor) return;
    // Al frame successivo: la vista appena montata ha già l'altezza finale.
    const id = guidaAnchor;
    const raf = requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(raf);
  }, [guidaMd, guidaAnchor]);

  // Indice laterale: evidenzia il titolo appena sotto la topbar mentre si
  // scorre (scroll della finestra, la topbar è fixed).
  useEffect(() => {
    if (guidaMd === null) return;
    const update = () => {
      const top = (document.querySelector('.bo-topbar')?.getBoundingClientRect().bottom ?? 0) + 24;
      let current: string | null = null;
      for (const h of document.querySelectorAll<HTMLElement>('.bo-guida .wmde-markdown :is(h2, h3)[id]')) {
        if (h.getBoundingClientRect().top <= top) current = h.id;
        else break;
      }
      setGuidaActiveId(current);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, [guidaMd]);

  if (guidaError) {
    return (
      <div className="alert alert-warning d-flex align-items-center gap-2">
        Impossibile caricare la guida.
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setGuidaError(false)}>
          Riprova
        </button>
      </div>
    );
  }
  if (guidaMd === null) {
    return (
      <div className="text-center text-muted small py-5">
        <Loader2 className="icon-spin me-1" size={16} /> Caricamento guida...
      </div>
    );
  }

  return (
    <div className="bo-guida-layout">
      <nav className="card shadow-sm border-0 rounded-3 bo-guida-toc" aria-label="Indice della guida">
        <div className="card-body p-3">
          <h5 className="h6 fw-bold text-secondary text-uppercase tracking-wider mb-2">Indice</h5>
          <ul className="list-unstyled mb-0">
            {guidaSections(guidaMd).map((s) => (
              <li key={s.id} className={s.level === 2 ? 'bo-guida-toc-l2' : 'bo-guida-toc-l3'}>
                <a
                  href={`#${s.id}`}
                  className={guidaActiveId === s.id ? 'is-active' : undefined}
                  aria-current={guidaActiveId === s.id ? 'location' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById(s.id)?.scrollIntoView({ block: 'start' });
                    setGuidaActiveId(s.id);
                  }}
                >
                  {s.title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>

      <div className="card shadow-sm border-0 rounded-3 bo-guida-body">
        <div className="card-body p-4 bo-guida" data-color-mode={theme}>
          {/* skipHtml={false} = HTML grezzo scartato: per react-markdown-preview
              il default (true) significa "rendi l'HTML" (vedi preview.js). */}
          <MDEditor.Markdown
            source={guidaMd}
            skipHtml={false}
            rehypeRewrite={(node) => {
              if (node.type !== 'element' || node.tagName !== 'a') return;
              const href = String(node.properties?.href ?? '');
              if (/^https?:\/\//.test(href)) {
                node.properties = { ...node.properties, target: '_blank', rel: ['noopener', 'noreferrer'] };
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}
