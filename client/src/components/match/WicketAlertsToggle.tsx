import { useState } from 'react';
import {
  getNotificationPermission,
  getWicketAlertsEnabled,
  requestNotificationPermission,
  setWicketAlertsEnabled,
  showAlertsEnabledConfirmation,
  type BrowserNotificationPermission,
} from '../../services/wicketNotifications.service';

export function WicketAlertsToggle() {
  const [permission, setPermission] = useState<BrowserNotificationPermission>(() =>
    getNotificationPermission(),
  );
  const [enabled, setEnabled] = useState<boolean>(
    () => getNotificationPermission() === 'granted' && getWicketAlertsEnabled(),
  );

  if (permission === 'unsupported') {
    return null;
  }

  const handleToggle = async () => {
    if (permission === 'denied') {
      return;
    }

    if (enabled) {
      setWicketAlertsEnabled(false);
      setEnabled(false);
      return;
    }

    let nextPermission: BrowserNotificationPermission = permission;
    if (permission !== 'granted') {
      nextPermission = await requestNotificationPermission();
      setPermission(nextPermission);
    }

    if (nextPermission === 'granted') {
      setWicketAlertsEnabled(true);
      setEnabled(true);
      showAlertsEnabledConfirmation();
    }
  };

  if (permission === 'denied') {
    return (
      <span
        title="Enable notifications in browser site settings"
        className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-500"
      >
        Alerts blocked
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void handleToggle()}
      aria-pressed={enabled}
      aria-label={enabled ? 'Disable wicket notifications' : 'Enable wicket notifications'}
      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
        enabled
          ? 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
          : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:bg-slate-700 hover:text-white'
      }`}
    >
      {enabled ? 'Wicket alerts: On' : 'Wicket alerts: Off'}
    </button>
  );
}
