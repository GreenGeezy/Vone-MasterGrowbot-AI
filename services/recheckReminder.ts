import { Capacitor } from '@capacitor/core';
import { recordEvent } from './conversionEvents';

/**
 * One reminder to take the next photo of the same plant. It exists only when the grower taps
 * the button for it. It never mentions a trial, a price, or a subscription.
 */
export const RECHECK_ID = 2202;
export const RECHECK_KEY = 'mg_recheck_at_v1';
const HOUR = 3600 * 1000;
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Days from now at the same time, moved out of the night. */
export function recheckAt(days = 1, now = Date.now()): Date {
  const at = new Date(now + Math.max(1, days) * 24 * HOUR);
  if (at.getHours() < 9) at.setHours(9, 0, 0, 0);
  else if (at.getHours() >= 21) at.setHours(20, 0, 0, 0);
  return at;
}
export function pendingRecheck(store: Store = localStorage, now = Date.now()): Date | null {
  try { const at = Number(store.getItem(RECHECK_KEY)); return Number.isFinite(at) && at > now ? new Date(at) : null; } catch { return null; }
}
export const remindersAvailable = (platform = Capacitor.getPlatform()): boolean => platform === 'android';

/** Returns the date only when the phone really accepted the reminder. A new one replaces the last one. */
export async function remindRecheck(plantName: string, days = 1, store: Store = localStorage): Promise<Date | null> {
  if (!remindersAvailable()) return null;
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  const permission = await LocalNotifications.requestPermissions();
  if (permission.display !== 'granted') return null;
  const at = recheckAt(days);
  const name = plantName.trim().slice(0, 40);
  await LocalNotifications.schedule({ notifications: [{ id: RECHECK_ID, title: 'Time to re-check your plant', body: `Take a new photo${name ? ` of ${name}` : ''} and see how its score changed.`, schedule: { at } }] });
  try { store.setItem(RECHECK_KEY, String(at.getTime())); } catch { /* The reminder itself is already set. */ }
  recordEvent('checklist_step', 'home', { step: 'recheck_reminder' });
  return at;
}
/** The plant was checked again, so the old reminder has done its job. */
export async function clearRecheck(store: Store = localStorage): Promise<void> {
  if (!pendingRecheck(store)) return;
  try {
    store.setItem(RECHECK_KEY, '0');
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    await LocalNotifications.cancel({ notifications: [{ id: RECHECK_ID }] });
  } catch { /* Nothing was waiting. */ }
}
