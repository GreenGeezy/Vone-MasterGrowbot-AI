/**
 * Two reminders a grower can turn on after starting a free trial: re-check the plant
 * tomorrow, and a notice while there is still time to cancel. Never asked at launch.
 */
const HOUR = 3600 * 1000;
export const TRIAL_REMINDER_ID = 2201;
export const RECHECK_REMINDER_ID = 2202;
export const REMINDER_ASKED_KEY = 'mg_trial_reminder_asked_v1';

type Entitlement = { isActive?: boolean; periodType?: string; expirationDate?: string | null; willRenew?: boolean };
export type TrialInfo = { endsAt: number; willRenew: boolean };

/** Only a verified, active free trial counts. Dates come from the store receipt. */
export function activeTrial(info: any, now = Date.now()): TrialInfo | null {
  const active: Entitlement[] = Object.values(info?.entitlements?.active || {});
  for (const item of active) {
    const endsAt = Date.parse(item?.expirationDate || '');
    if (String(item?.periodType).toUpperCase() === 'TRIAL' && Number.isFinite(endsAt) && endsAt > now) return { endsAt, willRenew: item.willRenew !== false };
  }
  return null;
}

/**
 * 36 hours before the trial ends, or earlier to stay out of the night. The store asks people to
 * cancel at least 24 hours ahead, so a notice one day before would come too late.
 */
export function trialReminderAt(trial: TrialInfo | null, now = Date.now()): Date | null {
  if (!trial?.willRenew) return null;
  const at = new Date(trial.endsAt - 36 * HOUR);
  if (at.getHours() < 9) { at.setDate(at.getDate() - 1); at.setHours(20, 0, 0, 0); }
  else if (at.getHours() >= 21) at.setHours(20, 0, 0, 0);
  return at.getTime() - now >= HOUR ? at : null;
}

/** Tomorrow at the same time, moved out of the night. */
export function recheckAt(now = Date.now()): Date {
  const at = new Date(now + 24 * HOUR);
  if (at.getHours() < 9) at.setHours(9, 0, 0, 0);
  else if (at.getHours() >= 21) at.setHours(20, 0, 0, 0);
  return at;
}

export function reminderAsked(store: Pick<Storage, 'getItem'> = localStorage): boolean {
  try { return store.getItem(REMINDER_ASKED_KEY) === 'true'; } catch { return true; }
}
export function noteReminderAsked(store: Pick<Storage, 'setItem'> = localStorage): void {
  try { store.setItem(REMINDER_ASKED_KEY, 'true'); } catch { /* Asked again next time at most. */ }
}

async function plugin() { return (await import('@capacitor/local-notifications')).LocalNotifications; }

/** Returns true only when the trial reminder is really scheduled. */
export async function turnOnReminders(trial: TrialInfo): Promise<boolean> {
  const notifications = await plugin();
  const permission = await notifications.requestPermissions();
  if (permission.display !== 'granted') return false;
  const trialAt = trialReminderAt(trial);
  await notifications.schedule({ notifications: [
    { id: RECHECK_REMINDER_ID, title: 'Re-check your plant', body: 'Take a new photo of the same plant and see how its score changed.', schedule: { at: recheckAt() } },
    ...(trialAt ? [{ id: TRIAL_REMINDER_ID, title: 'Your free trial is ending soon', body: `Unless you’ve already cancelled, Pro renews on ${new Date(trial.endsAt).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}. To stop it, cancel in Apple Subscriptions at least 24 hours before.`, schedule: { at: trialAt } }] : []),
  ] });
  return Boolean(trialAt);
}

/** A cancelled or finished trial must not get a "renews" notice. */
export async function syncTrialReminder(info: any): Promise<void> {
  if (!reminderAsked()) return;
  if (trialReminderAt(activeTrial(info))) return;
  try { await (await plugin()).cancel({ notifications: [{ id: TRIAL_REMINDER_ID }] }); } catch { /* Nothing was scheduled. */ }
}
