import { Capacitor } from '@capacitor/core';
import { initializeSubscriptions, withTimeout } from './appInitializer';
import { trialDuration } from './planCopy';

/** The free trial Apple confirms for this person on the yearly plan, for example "3 days". Null when unknown. */
let request: Promise<string | null> | null = null;

export function readTrialOffer(): Promise<string | null> {
  if (!request) request = load().catch(() => null).then(value => { if (!value) request = null; return value; });
  return request;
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
  const eligibility = await withTimeout(Purchases.checkTrialOrIntroductoryPriceEligibility({ productIdentifiers: [id] }), 5000, 'Trial eligibility');
  return eligibility[id]?.status === 2 ? trialDuration(intro) : null;
}
