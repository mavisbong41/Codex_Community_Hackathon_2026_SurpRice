import { describeApiError } from '../../services/apiErrors';
import { Button, Callout } from './kit';

// One consistent explanation for API failures, with a manual retry. Never shows substitute data.
export default function ApiErrorCallout({ error, onRetry, retrying = false, nextRetryAt = null, compact = false }) {
  const info = describeApiError(error);
  if (!info) return null;
  const tone = info.kind === 'starting' ? 'info' : info.kind === 'auth' ? 'warning' : 'danger';
  return (
    <Callout tone={tone} title={info.title} role="alert">
      {!compact && <span>{info.message}</span>}
      {onRetry && info.kind !== 'auth' && (
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: compact ? 0 : 8, flexWrap: 'wrap' }}>
          <Button $size="sm" onClick={onRetry} disabled={retrying}>{retrying ? 'Retrying…' : 'Retry now'}</Button>
          {nextRetryAt && !retrying && <span style={{ fontSize: 12 }}>Retrying automatically.</span>}
        </span>
      )}
    </Callout>
  );
}
