import type { ConnectionStatus } from '../../services/ballSocket.service';

interface ConnectionStatusBadgeProps {
  status: ConnectionStatus;
}

export function ConnectionStatusBadge({ status }: ConnectionStatusBadgeProps) {
  if (status === 'open') {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300"
      >
        <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
        Live connection
      </span>
    );
  }

  if (status === 'reconnecting' || status === 'connecting') {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300"
      >
        <span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
        {status === 'connecting' ? 'Connecting...' : 'Reconnecting...'}
      </span>
    );
  }

  return (
    <span
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-300"
    >
      <span className="h-2 w-2 rounded-full bg-rose-400" aria-hidden="true" />
      Disconnected
    </span>
  );
}
