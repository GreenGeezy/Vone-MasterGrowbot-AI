import { Capacitor } from '@capacitor/core';
import { recordEvent } from './premiumLibrary';

/**
 * Asks for an App Store rating when a grower closes a saved report: a moment of finished work,
 * never mid-reading, in onboarding, or on a paywall. Counted by saved reports only.
 * Never selected by plant health, score, or sentiment. Apple decides whether the sheet appears.
 */
export const REVIEW_KEY = 'mg_ios_review_v2';
const DAY = 24 * 3600 * 1000;
/** Ask after the 1st, 4th and 10th saved report, with days between. Apple shows at most three a year. */
const ASKS = [{ saves: 1, wait: 0 }, { saves: 4, wait: 3 * DAY }, { saves: 10, wait: 21 * DAY }];
type Store = Pick<Storage, 'getItem' | 'setItem'>;
type State = { saves: number; asks: number; askedAt: number };

function read(store: Store): State {
  const raw = JSON.parse(store.getItem(REVIEW_KEY) || '{}');
  const whole = (value: unknown) => Number.isSafeInteger(value) && (value as number) > 0 ? value as number : 0;
  // Before 2.4 there was a single request per install, stored as requested: true.
  return { saves: whole(raw.saves), asks: whole(raw.asks) || (raw.requested === true ? 1 : 0), askedAt: whole(raw.askedAt) };
}
export function noteSavedReport(store: Store = localStorage): void {
  try { const state = read(store); store.setItem(REVIEW_KEY, JSON.stringify({ ...state, saves: state.saves + 1 })); } catch { /* A rating request is never worth an error. */ }
}
export function reviewDue(store: Store = localStorage, now = Date.now()): boolean {
  try { const state = read(store), next = ASKS[state.asks]; return Boolean(next) && state.saves >= next.saves && now - state.askedAt >= next.wait; } catch { return false; }
}
export async function requestSavedReportReview(store: Store = localStorage, platform = Capacitor.getPlatform()): Promise<void> {
  if (platform !== 'ios' || !reviewDue(store)) return;
  try {
    const state = read(store);
    // Claim first, so a second screen closing at the same moment cannot ask twice.
    store.setItem(REVIEW_KEY, JSON.stringify({ ...state, asks: state.asks + 1, askedAt: Date.now() }));
    const { InAppReview } = await import('@capacitor-community/in-app-review');
    await InAppReview.requestReview();
    recordEvent('review_prompt_requested', 'journal');
  } catch { /* The saved report stays usable whatever the store does. */ }
}
