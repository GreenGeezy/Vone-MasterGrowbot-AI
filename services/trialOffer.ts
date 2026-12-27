import { Capacitor } from '@capacitor/core';
import { initializeSubscriptions, withTimeout } from './appInitializer';
import { trialDuration } from './planCopy';

/** The free trial Apple confirms for this person on the yearly plan, for example "3 days". Null when unknown. */
let request: Promise<string | null> | null = null;

export function readTrialOffer(): Promise<string | null> {
  if (!request) request = load().catch(() => null).then(value => { if (!value) request = null; return value; });
  return request;
}

/** Apple's answer per plan: 1 used before, 2 can have the trial, 3 no trial exists. 0 means Apple has not answered yet, so ask again. */
export async function trialStatuses(Purchases: any, productIdentifiers: string[]): Promise<Record<string, number>> {
  if (!productIdentifiers.length) return {};
  const giveUpAt = Date.now() + 5000; // The plans never wait longer than this for an answer.
  for (let attempt = 0; ; attempt++) {
    const found: any = await withTimeout(Purchases.checkTrialOrIntroductoryPriceEligibility({ productIdentifiers }), Math.max(500, giveUpAt - Date.now()), 'Trial eligibility');
    const statuses = Object.fromEntries(productIdentifiers.map(id => [id, Number(found?.[id]?.status ?? 0)]));
    if (attempt === 2 || Date.now() > giveUpAt - 1500 || !Object.values(statuses).includes(0)) return statuses;
    await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
  }
}

async function load(): Promise<string | null> {
  // The local design gallery is the only place that shows a sample trial.
  if (!Capacitor.isNativePlatform()) return import.meta.env.DEV && location.pathname.startsWith('/review') ? '3 days' : null;
  const { Purchases } = await import('@revenuecat/purchases-capacitor');
  if (!(await Purchases.isConfigured()).isConfigured) await initializeSubscriptions();
  const offerings = await withTimeout(Purchases.getOfferings(), 8000, 'Store plans');
  const annual = offerings.current?.availablePackages?.find((pkg: any) => pkg.packageType === 'ANNUAL');
  const intro = annual?.product.introPrice;
  if (!annual || !intro || intro.price !== 0) return null;
  const id = annual.product.identifier;
  return (await trialStatuses(Purchases, [id]))[id] === 2 ? trialDuration(intro) : null;
}
