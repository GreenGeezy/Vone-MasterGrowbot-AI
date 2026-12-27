import { Capacitor } from '@capacitor/core';
import { loadRevenueCatPlans, type RevenueCatPlansResult } from './revenueCatService';

/** Plans stay fresh long enough to reach the plans page. Google Play is asked again after that, or after any failure. */
const FRESH_MS = 10 * 60_000;
let request: { at: number; plans: Promise<RevenueCatPlansResult> } | null = null;

/** One question to Google Play at a time. The plans page reuses the answer the onboarding already asked for. */
export function sharedPlans(load: () => Promise<RevenueCatPlansResult> = loadRevenueCatPlans, now = Date.now()): Promise<RevenueCatPlansResult> {
  if (request && now - request.at < FRESH_MS) return request.plans;
  const plans = load();
  const mine = { at: now, plans };
  request = mine;
  plans.catch(() => { if (request === mine) request = null; });
  return plans;
}

/** After a purchase attempt the offer can change, so the next look asks Google Play again. */
export function forgetPlans(): void { request = null; }

/** The free trial Google Play offers this person on the yearly plan: "3 days", or null when there is none or it is unknown. */
export async function readTrialOffer(load?: () => Promise<RevenueCatPlansResult>): Promise<string | null> {
  try {
    if (!load && !Capacitor.isNativePlatform()) {
      if (!import.meta.env.DEV) return null;
      return ['ineligible', 'unknown'].includes(new URLSearchParams(location.search).get('trial') || '') ? null : '3 days';
    }
    const { packages } = await sharedPlans(load);
    return packages.find(plan => plan.packageType === 'ANNUAL')?.trialDays === 3 ? '3 days' : null;
  } catch { return null; }
}
