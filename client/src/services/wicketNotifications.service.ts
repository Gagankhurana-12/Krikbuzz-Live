import type { WsBallEvent } from '../types/realtime';

const PREF_STORAGE_KEY = 'krikbuzz_wicket_alerts';

export type BrowserNotificationPermission = NotificationPermission | 'unsupported';

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): BrowserNotificationPermission {
  if (!isNotificationSupported()) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<BrowserNotificationPermission> {
  if (!isNotificationSupported()) {
    return 'unsupported';
  }
  return Notification.requestPermission();
}

export function getWicketAlertsEnabled(): boolean {
  try {
    return window.localStorage.getItem(PREF_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setWicketAlertsEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(PREF_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage errors in restricted browser contexts.
  }
}

export function showAlertsEnabledConfirmation(): void {
  if (!isNotificationSupported() || Notification.permission !== 'granted') {
    return;
  }

  try {
    const notification = new Notification('Krikbuzz Live — Wicket alerts enabled', {
      body: 'You will be notified whenever a wicket falls live.',
      tag: 'krikbuzz-wicket-alerts-enabled',
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // Ignore OS notification errors.
  }
}

export function showWicketNotification(event: WsBallEvent): boolean {
  if (
    !isNotificationSupported() ||
    Notification.permission !== 'granted' ||
    !getWicketAlertsEnabled() ||
    !event.ball.wicket
  ) {
    return false;
  }

  const dismissalLabel = event.ball.wicketType
    ? event.ball.wicketType.replace('_', ' ')
    : 'out';

  try {
    const notification = new Notification(`WICKET! ${event.ball.batsman}`, {
      body: `${dismissalLabel} off ${event.ball.bowler} (Inn ${event.ball.innings} · ${event.ball.over}.${event.ball.ball} ov)`,
      tag: `wicket-${event.matchId}-${event.seq}`,
    });

    notification.onclick = () => {
      window.focus();
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}
