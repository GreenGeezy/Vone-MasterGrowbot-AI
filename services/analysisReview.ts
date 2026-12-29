import { Capacitor } from '@capacitor/core';

/**
 * Asks Google Play for a rating when a grower closes a saved report: a moment of finished work,
 * never mid-reading, in onboarding, or on a paywall. Counted by saved reports only.
 * Never selected by plant health, score, or sentiment. Google decides whether the sheet appears.
 */
type ReviewStorage = Pick<Storage, 'getItem' | 'setItem'>;
interface ReviewState { saves: number; asks: number; askedAt: number }
export const REVIEW_STATE_KEY = 'android_saved_report_review_v2';
/** Builds up to 2.0 asked after the third completed analysis. */
export const LEGACY_REVIEW_STATE_KEY = 'android_analysis_review_v1';
export const REVIEW_SAVE_DELAY_MS = 1_200;
const DAY = 24 * 3600 * 1000;
/** After the 1st, 4th and 10th saved report, with days between. Three requests per install at most. */
const ASKS = [{ saves: 1, wait: 0 }, { saves: 4, wait: 3 * DAY }, { saves: 10, wait: 21 * DAY }];

function readState(storage: ReviewStorage): ReviewState {
  const whole = (value: unknown) => {
    if (value === undefined) return 0;
    if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error('Invalid review state');
    return value as number;
  };
  const raw = storage.getItem(REVIEW_STATE_KEY);
  if (raw) {
    const state = JSON.parse(raw);
    // Before 2.4 there was a single request per install, stored as requested: true.
    return { saves: whole(state.saves), asks: whole(state.asks) || (state.requested === true ? 1 : 0), askedAt: whole(state.askedAt) };
  }
  const legacy = storage.getItem(LEGACY_REVIEW_STATE_KEY);
  return { saves: 0, asks: legacy && JSON.parse(legacy).requested === true ? 1 : 0, askedAt: 0 };
}

export function noteSavedReport(storage?: ReviewStorage, platform = Capacitor.getPlatform()): void {
  if (platform !== 'android') return;
  try {
    const store = storage ?? localStorage;
    const state = readState(store);
    store.setItem(REVIEW_STATE_KEY, JSON.stringify({ ...state, saves: state.saves + 1 }));
  } catch { /* Storage failure must never affect saving or cause repeated prompts. */ }
}

export function reviewDue(storage?: ReviewStorage, now = Date.now()): boolean {
  try {
    const state = readState(storage ?? localStorage), next = ASKS[state.asks];
    return Boolean(next) && state.saves >= next.saves && now - state.askedAt >= next.wait;
  } catch { return false; }
}

export async function requestSavedReportReview(
  storage?: ReviewStorage,
  platform = Capacitor.getPlatform(),
  request = async () => {
    const { InAppReview } = await import('@capacitor-community/in-app-review');
    await InAppReview.requestReview();
  },
  now = Date.now(),
): Promise<boolean> {
  if (platform !== 'android' || !reviewDue(storage, now)) return false;
  try {
    const store = storage ?? localStorage;
    const state = readState(store);
    // Claim before awaiting the native bridge, so two screens closing at once cannot ask twice.
    store.setItem(REVIEW_STATE_KEY, JSON.stringify({ ...state, asks: state.asks + 1, askedAt: now }));
    await request();
    // The API cannot tell us whether a dialog appeared or a review was submitted.
    return true;
  } catch {
    // Keep the saved report usable regardless of Play Store availability or review errors.
    return false;
  }
}
