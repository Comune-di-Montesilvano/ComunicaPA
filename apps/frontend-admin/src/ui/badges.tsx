// Badge e celle di stato condivisi tra più viste del backoffice.
import type React from 'react';
import { HelpCircle, ExternalLink } from 'lucide-react';
import { getChannelMeta } from '../data/channels';
import { SEND_RECIPIENT_STATUS_META } from '../send-recipient-status';
import { STATUS_META, SEND_STATUS_META, POSTAL_DELIVERY_STATUS_META, sendLastCheckedLabel } from '../format';

export function ChannelBadge({ channel, extra }: { channel: string; extra?: string | null }): React.JSX.Element {
  const meta = getChannelMeta(channel);
  const Icon = meta.icon;
  return (
    <span className={`badge ${meta.badge} d-inline-flex align-items-center`} title={meta.logoUrl ? meta.label : undefined}>
      {meta.logoUrl ? (
        // Logo ufficiale già leggibile: niente nome ripetuto accanto (resta come alt e title).
        <span
          className={`d-inline-flex align-items-center justify-content-center bo-logo-plate${meta.key === 'SEND' ? ' is-send' : ''} rounded-1 px-1.5 py-0.5${extra ? ' me-1.5' : ''}`}
          style={{ height: 18, minWidth: 18 }}
        >
          <img src={meta.logoUrl} alt={meta.label} style={{ height: 14, width: 'auto', maxHeight: 14, display: 'block', objectFit: 'contain' }} />
        </span>
      ) : (
        <Icon className="me-1" size={14} />
      )}
      {meta.logoUrl ? (extra ? `(${extra})` : '') : <>{meta.label}{extra ? ` (${extra})` : ''}</>}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }): React.JSX.Element {
  const sendMeta = SEND_RECIPIENT_STATUS_META[status];
  if (sendMeta) return <span className={`badge ${sendMeta.badge}`} title={sendMeta.title}>{sendMeta.label}</span>;
  const meta = STATUS_META[status] ?? { label: status, badge: 'bg-light text-dark border' };
  return <span className={`badge ${meta.badge}`}>{meta.label}</span>;
}

export function SendStatusBadge({ status }: { status: string | null | undefined }): React.JSX.Element {
  if (!status) return <span className="text-muted">—</span>;
  const meta = SEND_STATUS_META[status] ?? { label: status, badge: 'bg-light text-dark border', icon: HelpCircle };
  const Icon = meta.icon;
  return (
    <span className={`badge ${meta.badge}`}>
      <Icon className="me-1" size={14} />{meta.label}
    </span>
  );
}

export function SendStatusSinceCell({ since, lastCheckedAt }: { since?: string | null; lastCheckedAt?: string | null }): React.JSX.Element {
  return (
    <td className="small text-muted text-nowrap" title={sendLastCheckedLabel(lastCheckedAt)}>
      {since ? new Date(since).toLocaleString('it-IT') : '—'}
    </td>
  );
}

export function PostalDeliveryStatusBadge({
  status,
  code,
  acceptanceId,
}: {
  status: string | null | undefined;
  code?: number | null;
  acceptanceId?: string | null;
}): React.JSX.Element {
  if (!status && !acceptanceId) return <span className="badge bg-light text-dark border">—</span>;
  const meta = status ? (POSTAL_DELIVERY_STATUS_META[status] ?? { label: status, badge: 'bg-light text-dark border', icon: HelpCircle }) : null;

  return (
    <div className="d-inline-flex flex-column align-items-start gap-1">
      {meta && (
        <span className={`badge ${meta.badge}`} title={code !== null && code !== undefined ? `Codice recapito Poste: ${code}` : undefined}>
          <meta.icon className="me-1" size={14} />{meta.label}
        </span>
      )}
      {acceptanceId && (
        <a
          href={`https://www.poste.it/cerca/#/risultati-spedizioni/${encodeURIComponent(acceptanceId)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="badge bg-light text-dark border text-decoration-none d-inline-flex align-items-center gap-1 font-monospace"
          style={{ fontSize: '0.7rem', padding: '3px 6px', fontWeight: 500 }}
          title="Apri tracking spedizione Poste Italiane"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="text-muted">ID:</span>
          <span className="text-primary text-decoration-underline me-1">{acceptanceId}</span>
          <ExternalLink size={10} className="text-primary" />
        </a>
      )}
    </div>
  );
}
