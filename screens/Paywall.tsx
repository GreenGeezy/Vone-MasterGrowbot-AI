import React, { useState, useEffect, useCallback, useRef, memo } from 'react';
import {
  Check, Star, ArrowRight, Lock, RotateCcw, Sparkles
} from 'lucide-react';
import type { PurchasesPackage } from '@revenuecat/purchases-capacitor';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import Growbot from '../components/Growbot';
import PaywallTestimonials from '../components/PaywallTestimonials';
import {proFirstRelease} from '../services/releaseFeatures';
import {recordEvent,setAnalyticsReceipt} from '../services/premiumLibrary';

import {hasVerifiedPaidAccess} from '../services/paidAccess';
import {pendingProPurchase,markProPurchasePending} from '../services/proPurchaseRecovery';
import { initializeSubscriptions, withTimeout } from '../services/appInitializer';
import { planBenefit, trialDuration, proPurchaseLabel, trialButton } from '../services/planCopy';
import { trialStatuses } from '../services/trialOffer';

import type { UserProfile } from '../types';
import { growerBenefits } from '../services/growerBenefits';
import { readOnboarding } from '../services/onboardingState';
import { lockedParts, type FirstCheck } from '../services/firstCheck';

interface PaywallProps {
  profile?: Partial<UserProfile> | null;
  onClose: () => void;
  onPurchase: () => void;
  onSkip: () => void;
  /** The grower's own free check. Shown so the plan choice is about their plant. */
  firstCheck?: FirstCheck | null;
  entryPoint?: 'first_check' | 'example' | 'plan_growing' | 'plan_first_grow' | 'returning';
}

// RevenueCat product IDs for reference (not entitlement checks):
// - mastergrowbot_pro_yearly_v3
// - monthly_pro_v2
// - weekly_pro_v2

const TESTIMONIALS = [
  { name: 'Jake M.', text: 'Caught a magnesium deficiency before it wrecked my whole crop.' },
  { name: 'Sarah K.', text: 'As a first-time grower I was totally lost. MasterGrowbot walked me through everything.' },
  { name: 'Tom R.', text: 'My best harvests have been since using this app. The AI is spot-on.' },
  { name: 'Alex D.', text: 'I caught early nutrient burn before it spread through my tent. Saved me a ton of stress.' },
];

const FEATURES = [
  { icon: '📸', title: 'AI Plant Health Analysis', desc: 'Review visible signs in photos' },
  { icon: '🧬', title: '300 Strain Profiles', desc: 'Detailed strain reference library' },
  { icon: '🌱', title: 'Personalized Grow Guidance', desc: 'Adapted to your setup' },
  { icon: '🪴', title: 'Smart Grow Journal', desc: 'Track each grow cycle' },
  { icon: '⏰', title: 'Daily Reminders & Tasks', desc: 'Keep care on schedule' },
  ...(!proFirstRelease?[{ icon: '🎥', title: 'Premium Video Analysis Available', desc: 'MasterGrowbot AI Premium upgrade' }]:[]),
];

const TestimonialCard = memo(({ testimonial, index }: { testimonial: typeof TESTIMONIALS[0]; index: number }) => (
  <div
    key={index}
    className="bg-white/80 backdrop-blur-sm rounded-2xl p-5 shadow-sm border border-white/60 flex-shrink-0 w-[260px]"
  >
    <div className="flex gap-0.5 mb-3">
      {Array.from({ length: 5 }).map((_, i) => (
        <Star key={i} size={14} className="text-yellow-400 fill-yellow-400" />
      ))}
    </div>
    <p className="text-sm text-gray-700 font-medium leading-relaxed mb-3">
      &ldquo;{testimonial.text}&rdquo;
    </p>
    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">
      {testimonial.name}
    </p>
  </div>
));
TestimonialCard.displayName = 'TestimonialCard';

function hasActivePaidAccess(customerInfo: any): boolean {
  if (!customerInfo) return false;
  const hasProEntitlement = Boolean(customerInfo.entitlements?.active?.pro);
  const hasSubscriptions = (customerInfo.activeSubscriptions || []).some((id: string) => ["weekly_pro_v2", "monthly_pro_v2", "yearly_pro_v2", "mastergrowbot_pro_weekly_v3", "mastergrowbot_pro_yearly_v3", "com.mastergrowbot.ai.sub.weekly", "com.mastergrowbot.ai.sub.monthly"].includes(id));
  return hasVerifiedPaidAccess(customerInfo);
}

async function waitForPurchasesConfiguration(Purchases: any, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const { isConfigured } = await withTimeout<{ isConfigured: boolean }>(Purchases.isConfigured(), 1500, "Subscription configuration check");
      if (isConfigured) return;
    } catch {
      // The background initializer may still be loading the native plugin.
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Subscription service is still starting. Please try again.');
}

function parsePackagePrice(pkg?: PurchasesPackage): number | null {
  if (!pkg) return null;
  const product = pkg.product as any;
  if (typeof product.price === 'number' && Number.isFinite(product.price)) {
    return product.price;
  }
  return null; // Localized formatted strings are not safe numeric input.
}

const Paywall: React.FC<PaywallProps> = ({ onClose, onPurchase, profile, firstCheck, entryPoint = 'returning' }) => {
  const benefits = growerBenefits(profile || readOnboarding().profile);
  useEffect(()=>{recordEvent('paywall_view','pro',{entry_point:entryPoint});},[]);
  const [selectedPkgIdentifier, setSelectedPkgIdentifier] = useState<string | null>(null);
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [isPurchasing, setIsPurchasing] = useState(false);
  const purchaseOperation = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [trialEligibleProductIds, setTrialEligibleProductIds] = useState<string[]>([]);
  const [pending,setPending] = useState(false);
  /** This Apple account already pays for a plan, for example after reinstalling or using an offer code. */
  const [owned,setOwned] = useState(false);
  const [weeklyOffer,setWeeklyOffer] = useState(false);
  const weeklyOffered = useRef(false);
  const [testimonialIndex, setTestimonialIndex] = useState(0);

  useEffect(() => {
    if (proFirstRelease) return;
    const timer = setInterval(() => {
      setTestimonialIndex(prev => (prev + 1) % TESTIMONIALS.length);
    }, 4000);
    return () => clearInterval(timer);
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    setTrialEligibleProductIds([]);
    try {
      if (!Capacitor.isNativePlatform()) {
        const mockPackages = [
          { identifier: 'mg_weekly', packageType: 'WEEKLY', product: { price: 7.99, currencyCode: 'USD', priceString: '$7.99' } } as any,
          { identifier: 'mg_monthly', packageType: 'MONTHLY', product: { price: 29.99, currencyCode: 'USD', priceString: '$29.99' } } as any,
          { identifier: 'mg_annual', packageType: 'ANNUAL', product: { price: 99.99, currencyCode: 'USD', priceString: '$99.99' } } as any,
        ];
        // Only the isolated design gallery simulates trial eligibility. Native offers remain StoreKit-driven.
        if (import.meta.env.DEV && location.pathname.startsWith('/review')) {
          mockPackages.forEach(pkg => {
            pkg.product.identifier = pkg.identifier;
            pkg.product.introPrice = { price: 0, priceString: '$0.00', period: 'P3D', periodUnit: 'DAY', periodNumberOfUnits: 3, cycles: 1 };
          });
          const previewTrial = new URLSearchParams(location.search).get('trial');
          if (!['ineligible', 'unknown'].includes(previewTrial || '')) setTrialEligibleProductIds(mockPackages.map(pkg => pkg.product.identifier));
        }
        setPackages(mockPackages);
        setSelectedPkgIdentifier('mg_annual');
        setLoading(false);
        return;
      }

      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      setPending(await pendingProPurchase());
      if (!(await Purchases.isConfigured()).isConfigured) await initializeSubscriptions();
      await waitForPurchasesConfiguration(Purchases);
      const offerings = await withTimeout(Purchases.getOfferings(), 8000, 'Store plans');

      if (offerings.current?.availablePackages?.length > 0) {
        const pkgs = offerings.current.availablePackages;
        setPackages(pkgs);
        const annual = pkgs.find((p: any) => p.packageType === 'ANNUAL');
        const defaultPkg = annual || pkgs[0];
        setSelectedPkgIdentifier(defaultPkg.identifier);

        try {
          const freeTrialProductIds = pkgs
            .filter((pkg: any) => pkg.product?.introPrice?.price === 0)
            .map((pkg: any) => pkg.product.identifier);
          const statuses = await trialStatuses(Purchases, freeTrialProductIds);
          setTrialEligibleProductIds(freeTrialProductIds.filter((productId: string) => statuses[productId] === 2));
          const mine = statuses[String(defaultPkg.product.identifier)];
          recordEvent('plan_selected','pro',{entry_point:'default',outcome:mine===2?'trial_offered':mine===1?'trial_used':mine===0?'trial_unknown':'no_trial'});
          if (mine === 1) void findExistingPlan();
        } catch {
          setTrialEligibleProductIds([]);
        }
      } else {
        setError('No subscription plans found at this time.');
      }
    } catch (e: any) {
      console.error('RevenueCat Error:', e);
      setError(e.message || 'Could not connect to the App Store.');
    } finally {
      setLoading(false);
    }
  }, []);

  /** No trial left can mean an active plan. Look quietly before asking anyone to pay again. No Apple sign-in appears. */
  const findExistingPlan = async () => {
    try {
      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      await withTimeout(Purchases.syncPurchases(), 8000, 'Subscription refresh');
      const { customerInfo } = await withTimeout(Purchases.getCustomerInfo(), 8000, 'Subscription status');
      if (!purchaseOperation.current && hasActivePaidAccess(customerInfo)) setOwned(true);
    } catch { /* Restore Purchases stays available. */ }
  };

  useEffect(() => { loadProducts(); }, [loadProducts]);

  const handleStartTrial = async (packageId: string | null = selectedPkgIdentifier) => {
    if (!packageId || purchaseOperation.current || pending) return;
    purchaseOperation.current = true;
    setIsPurchasing(true);
    setError(null);
    try {
      if (!Capacitor.isNativePlatform()) {
        setError('Subscriptions are purchased through Apple in the iOS app.');
        return;
      }

      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      const pkg = packages.find(p => p.identifier === packageId);
      if (!pkg) { setError('Selected plan unavailable'); return; }

      const productId = String(pkg.product.identifier || '');
      recordEvent('purchase_attempt','pro',{product_id:productId});
      await markProPurchasePending(true);setPending(true);
      const purchaseResult = await Purchases.purchasePackage({ aPackage: pkg });


      if (hasActivePaidAccess(purchaseResult.customerInfo)) {
        await markProPurchasePending(false);setPending(false);
        setAnalyticsReceipt(purchaseResult.customerInfo);
        recordEvent('purchase_success','pro',{outcome:'entitlement_verified',product_id:productId});
        onPurchase();
        return;
      }

      await withTimeout(Purchases.invalidateCustomerInfoCache(), 3000, "Subscription refresh");

      const { customerInfo: freshInfo } = await withTimeout(Purchases.getCustomerInfo(), 8000, "Subscription verification");
      if (hasActivePaidAccess(freshInfo)) {
        await markProPurchasePending(false);setPending(false);
        setAnalyticsReceipt(freshInfo);
        recordEvent('purchase_success','pro',{outcome:'entitlement_verified',product_id:productId});
        onPurchase();
        return;
      }

      for (let attempt = 1; attempt <= 3; attempt++) {
        setError(`Activating your subscription... (${attempt}/3)`);
        await new Promise(r => setTimeout(r, 2000));
        await withTimeout(Purchases.invalidateCustomerInfoCache(), 3000, "Subscription refresh");
        const { customerInfo: retryInfo } = await withTimeout(Purchases.getCustomerInfo(), 8000, "Subscription verification");
        if (hasActivePaidAccess(retryInfo)) {
          await markProPurchasePending(false);setPending(false);
          setAnalyticsReceipt(retryInfo);
          setError(null);
          recordEvent('purchase_success','pro',{outcome:'entitlement_verified',product_id:productId});
          onPurchase();
          return;
        }
      }

      setError('Subscription activation is taking longer than expected. Please tap "Restore Purchases" or try again later.');
    } catch (e: any) {
      const cancelled=e.userCancelled===true||Number(e.code)===1;
      recordEvent(cancelled?'purchase_cancelled':'purchase_failed','pro',{error_category:cancelled?'cancelled':String(e.code||'unknown')});
      if(cancelled||[3,4,5].includes(Number(e.code))){await markProPurchasePending(false);setPending(false);}
      // Closing the yearly sheet often means the yearly price, not the app. Offer the smaller plan once.
      if(cancelled&&!weeklyOffered.current&&packages.find(p=>p.identifier===packageId)?.packageType==='ANNUAL'&&packages.some(p=>p.packageType==='WEEKLY')){
        weeklyOffered.current=true;setWeeklyOffer(true);recordEvent('paywall_view','pro',{entry_point:'weekly_offer'});
      }
      if (!cancelled) {
        console.error('Purchase Error:', e);
        setError(e.message || 'Purchase failed. Please try again.');
      }
    } finally {
      purchaseOperation.current = false;
      setIsPurchasing(false);
    }
  };

  const handleRestore = async () => {
    if (purchaseOperation.current) return;
    purchaseOperation.current = true;
    setIsPurchasing(true);
    setError(null);
    try {
      if (Capacitor.isNativePlatform()) {
        const { Purchases } = await import('@revenuecat/purchases-capacitor');
        const restored = await Purchases.restorePurchases();
        if (hasActivePaidAccess(restored.customerInfo)) { await markProPurchasePending(false);setPending(false);setAnalyticsReceipt(restored.customerInfo);onPurchase(); return; }
        await withTimeout(Purchases.invalidateCustomerInfoCache(), 3000, "Subscription refresh");
        const { customerInfo } = await withTimeout(Purchases.getCustomerInfo(), 8000, "Subscription verification");
        if (hasActivePaidAccess(customerInfo)) {
          await markProPurchasePending(false);setPending(false);setAnalyticsReceipt(customerInfo);
          onPurchase();
        } else {
          setError('No active subscription was found. Check Apple Subscriptions before starting another purchase.');
        }
      }
    } catch (e) {
      setError('Could not restore purchases. Your saved data has been kept. Please retry.');
    } finally {
      purchaseOperation.current = false;
      setIsPurchasing(false);
    }
  };

  const checkPending = async () => {
    if(purchaseOperation.current)return;
    purchaseOperation.current=true;setIsPurchasing(true);setError(null);
    try {
      const {Purchases}=await import('@revenuecat/purchases-capacitor');
      await withTimeout(Purchases.invalidateCustomerInfoCache(),3000,'Subscription refresh');
      const {customerInfo}=await withTimeout(Purchases.getCustomerInfo(),8000,'Subscription status');
      if(hasActivePaidAccess(customerInfo)){await markProPurchasePending(false);setPending(false);setAnalyticsReceipt(customerInfo);onPurchase();}
      else setError('Apple has not confirmed active access yet. Check Apple Subscriptions or use Restore Purchases.');
    }catch{setError('Could not check your subscription. Please retry; no new purchase was started.');}
    finally{purchaseOperation.current=false;setIsPurchasing(false);}
  };

  const openLink = async (url: string) => {
    try { await Browser.open({ url }); } catch { window.open(url, '_blank'); }
  };

  const selectedPkg = packages.find(p => p.identifier === selectedPkgIdentifier);
  const trialEligible = Boolean(
    selectedPkg && selectedPkg.product.introPrice?.price === 0 &&
    trialDuration(selectedPkg.product.introPrice) &&
    trialEligibleProductIds.includes(selectedPkg.product.identifier)
  );
  const annualPkg = packages.find((p: any) => p.packageType === 'ANNUAL');
  const weeklyPkg = packages.find((p: any) => p.packageType === 'WEEKLY');
  const weeklyTrial = weeklyPkg && weeklyPkg.product.introPrice?.price === 0 && trialEligibleProductIds.includes(weeklyPkg.product.identifier) ? trialDuration(weeklyPkg.product.introPrice) : null;
  const takeWeekly = () => {
    if (!weeklyPkg) return;
    setWeeklyOffer(false);setSelectedPkgIdentifier(weeklyPkg.identifier);
    recordEvent('plan_selected','pro',{entry_point:'weekly_offer',product_id:String(weeklyPkg.product.identifier||'')});
    void handleStartTrial(weeklyPkg.identifier);
  };
  const monthlyPkg = packages.find((p: any) => p.packageType === 'MONTHLY');

  const getAnnualValueText = () => {
    const annualPrice = parsePackagePrice(annualPkg);
    const monthlyPrice = parsePackagePrice(monthlyPkg);

    if (annualPrice && monthlyPrice) {
      const savings = Math.round((1 - annualPrice / (monthlyPrice * 12)) * 100);
      const weeklyEquivalent = annualPrice / 52;
      if (Number.isFinite(savings) && savings > 0 && Number.isFinite(weeklyEquivalent)) {
        return {
          badge: `Save ${savings}% vs monthly`,
          subtext: planBenefit('annual', annualPkg!.product),
        };
      }
    }

    const weeklyPrice = parsePackagePrice(packages.find((p: any) => p.packageType === 'WEEKLY'));
    if (annualPrice && weeklyPrice) {
      const savings = Math.round((1 - annualPrice / (weeklyPrice * 52)) * 100);
      if (Number.isFinite(savings) && savings > 0) return { badge: `Save ${savings}% vs weekly`, subtext: planBenefit('annual', annualPkg!.product) };
    }

    return {
      badge: 'Yearly plan',
      subtext: annualPkg ? planBenefit('annual', annualPkg.product) : 'Support your full grow cycle',
    };
  };

  const getSubtext = () => {
    if (!selectedPkg) return '';
    const price = selectedPkg.product.priceString;
    let period = 'month';
    if (selectedPkg.packageType === 'WEEKLY') period = 'week';
    if (selectedPkg.packageType === 'ANNUAL') period = 'year';
    if (trialEligible) {
      const duration=trialDuration(selectedPkg.product.introPrice);
      return `${duration ? duration+' free' : 'Free trial'}, then ${price}/${period}. Auto-renews unless canceled.`;
    }
    return `Auto-renews at ${price}/${period} unless canceled.`;
  };

  const periodOf = (pkg: any) => pkg.packageType === 'WEEKLY' ? 'week' : pkg.packageType === 'ANNUAL' ? 'year' : 'month';

  const getPlanMeta = (pkg: any) => {
    if (pkg.packageType === 'ANNUAL') {
      const annualValue = getAnnualValueText();
      return {
        badge: annualValue.badge,
        badgeColor: 'bg-gradient-to-r from-green-600 to-emerald-500',
        subtext: annualValue.subtext,
        emphasis: true,
      };
    }
    if (pkg.packageType === 'MONTHLY') {
      return {
      badge: proFirstRelease ? null : 'MOST POPULAR',
        badgeColor: 'bg-gradient-to-r from-amber-500 to-orange-400',
        subtext: planBenefit('monthly', pkg.product),
        emphasis: false,
      };
    }
    return {
      badge: null,
      badgeColor: '',
      subtext: planBenefit('weekly', pkg.product),
      emphasis: false,
    };
  };

  if (loading) {
    return (
      <div className="fixed inset-0 bg-white z-[60] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-bold text-gray-600">Loading Plans...</p>
        </div>
      </div>
    );
  }

  if (error && !packages.length) {
    return (
      <div className="fixed inset-0 bg-white z-[60] flex flex-col items-center justify-center p-8 text-center">
        <Growbot size="xl" mood="alert" className="mb-6 opacity-80" />
        <h2 className="text-xl font-black text-gray-900 mb-2">Connection Issues</h2>
        <p className="text-sm text-gray-500 mb-8 max-w-xs">{error}</p>
        <button onClick={onClose} className="min-h-11 mb-3 underline">Back</button>
        <button onClick={loadProducts} className="bg-green-600 text-white font-bold px-8 py-3 rounded-xl shadow-lg hover:bg-green-700 active:scale-95 transition-all">
          Retry Connection
        </button>
      </div>
    );
  }

  if (proFirstRelease) return (
    <div className="fixed inset-0 bg-white z-[60] flex flex-col overflow-hidden" data-testid="pro-paywall">
      <div className="flex-1 min-h-0 overflow-y-auto">
        <header className="subscription-hero bg-gradient-to-br from-green-950 to-emerald-800 text-white px-5 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-4">
          <button aria-label="Back" disabled={isPurchasing} onClick={onClose} className="mb-3 min-h-11 px-3 rounded-full border border-white/30 text-sm">Back</button>
          <p className="text-xs font-bold tracking-widest text-emerald-200 mb-2">MASTERGROWBOT AI PRO</p>
          <h1 className="text-2xl font-black leading-tight">{firstCheck ? 'Open your full care plan.' : benefits.headline}</h1>
          {firstCheck ? <div className="paywall-plant" data-testid="paywall-plant"><img src={firstCheck.image} alt="Your plant"/><div><strong>{firstCheck.result.diagnosis}</strong><span>Health score {Math.round(firstCheck.result.healthScore)}/100 · {firstCheck.result.growthStage}</span></div></div>
            : <p className="text-xs text-emerald-100 mt-2">{benefits.description}</p>}
        </header>
        <div className="subscription-content px-5 py-4">
          {firstCheck ? <ul className="paywall-unlocks" aria-label="What opens now">{lockedParts(firstCheck.result).slice(0,3).map(part => <li key={part}><Check size={17} aria-hidden="true"/>{part}</li>)}</ul>
            : <ul className="paywall-unlocks" aria-label="Included with Pro">{[benefits.photo, benefits.journal, benefits.references].map(part => <li key={part}><Check size={17} aria-hidden="true"/>{part}</li>)}</ul>}<h2 className="text-sm font-bold text-slate-900 mb-3">Choose your Pro plan</h2>
          <div className="space-y-3" aria-label="Pro billing period">
            {[...packages].sort((a, b) => Number(b.packageType === 'ANNUAL') - Number(a.packageType === 'ANNUAL')).map(pkg => {
              const selected = pkg.identifier === selectedPkgIdentifier;
              const period = pkg.packageType === 'WEEKLY' ? 'week' : pkg.packageType === 'ANNUAL' ? 'year' : 'month';
              const meta = getPlanMeta(pkg);
              return <button type="button" key={pkg.identifier} aria-pressed={selected} disabled={isPurchasing} onClick={() => {setSelectedPkgIdentifier(pkg.identifier);recordEvent('plan_selected','pro');}} className={`subscription-plan w-full text-left rounded-2xl border-2 px-4 py-3 flex items-center gap-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${selected ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 bg-white'}`}>
                <div className="flex-1 min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="font-bold text-sm">{period === 'year' ? 'Yearly' : period === 'week' ? 'Weekly' : 'Monthly'}</span>{meta.badge && <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 rounded-full px-2 py-1">{meta.badge}</span>}</div><p className="subscription-price text-sm text-slate-700 mt-1"><strong className="text-lg">{pkg.product.priceString}</strong> / {period}</p><p className="text-xs text-emerald-800 mt-1">{meta.subtext}</p></div>
                <span className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 ${selected ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300'}`}>{selected && <Check size={16}/>}</span>
              </button>;
            })}
          </div>
          {trialEligible && selectedPkg && <ol className="trial-timeline" aria-label="How your free trial works">
            <li><span aria-hidden="true">1</span><p><strong>Today</strong>Full Pro access. No payment due.</p></li>
            <li><span aria-hidden="true">2</span><p><strong>During your trial</strong>{profile?.notStartedYet ? 'Pick your strain and set up your first plant.' : 'Check your plant, then check it again to see its score change.'}</p></li>
            <li><span aria-hidden="true">3</span><p><strong>After {trialDuration(selectedPkg.product.introPrice)}</strong>{selectedPkg.product.priceString} per {selectedPkg.packageType === 'WEEKLY' ? 'week' : selectedPkg.packageType === 'ANNUAL' ? 'year' : 'month'} unless you cancel at least 24 hours before the trial ends.</p></li>
          </ol>}

          <div className="mt-5"><ul className="pro-benefits">
            {[...(firstCheck ? [{icon:'📓',label:benefits.journal}, {icon:'🧬',label:benefits.references}] : []), {icon:'📈',label:'A 7-day grow plan with score re-checks'}, {icon:'📅',label:'Tasks and follow-ups for every plant'}, {icon:'📤',label:'Shareable plant health reports'}].map(({icon,label}) => <li key={label} className="flex items-center gap-2"><span aria-hidden="true" className="text-base shrink-0">{icon}</span>{label}</li>)}
          </ul>
          <p className="text-xs text-slate-600 mb-4">Video analysis requires Premium and is not included in Pro.</p></div>
          {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 text-red-800 p-3 text-sm">{error}</p>}
          <PaywallTestimonials newGrower={Boolean(profile?.notStartedYet)}/>
        </div>
      </div>
      <footer className="shrink-0 border-t border-slate-200 bg-white px-5 pt-3 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]">
        {/* Apple guideline 3.1.2(c): the billed amount stays larger than any mention of the trial. */}
        {owned && !pending ? <p className="paywall-owned" role="status" data-testid="paywall-owned"><strong>You already have an active plan.</strong> It’s on this Apple account, so there’s nothing to buy.</p>
          : selectedPkg && <p className="paywall-price" data-testid="paywall-price"><strong>{selectedPkg.product.priceString} per {periodOf(selectedPkg)}</strong>{trialEligible && <span>after {trialDuration(selectedPkg.product.introPrice)} free</span>}</p>}
        {owned && !pending ? <button disabled={isPurchasing} onClick={handleRestore} className="w-full min-h-12 rounded-2xl bg-emerald-800 text-white font-bold flex items-center justify-center gap-2 disabled:opacity-50">{isPurchasing ? 'Opening your plan…' : 'Continue with My Plan'}{!isPurchasing && <ArrowRight size={18}/>}</button> : <button disabled={isPurchasing || (!pending&&!selectedPkgIdentifier)} onClick={()=>pending?checkPending():handleStartTrial()} className="w-full min-h-12 rounded-2xl bg-emerald-800 text-white font-bold flex items-center justify-center gap-2 disabled:opacity-50">{isPurchasing ? 'Confirming your subscription…' : pending ? 'Check subscription status' : proPurchaseLabel(trialEligible, selectedPkg?.product.introPrice)}{!isPurchasing && <ArrowRight size={18}/>}</button>}
        {pending&&<button onClick={()=>openLink('https://apps.apple.com/account/subscriptions')} className="journey-text-button">Open Apple Subscriptions</button>}
        {pending&&error&&<button className="block min-h-11 text-xs underline mx-auto" onClick={async()=>{await markProPurchasePending(false);setPending(false);setError('Before purchasing again, confirm Apple Subscriptions shows no active or pending Pro plan.');}}>Apple shows no plan? Choose a plan again</button>}
        <p className="text-xs text-center text-slate-600 mt-2">{!owned && trialEligible && 'No payment due today. '}{!owned && 'Renews automatically. '}Cancel anytime in Apple Subscriptions.</p>
        <div className="flex flex-wrap justify-center gap-x-3 text-xs text-slate-600">
          <button disabled={isPurchasing} onClick={handleRestore} className="min-h-11 underline">Restore Purchases</button>
          <button onClick={() => openLink('https://www.mastergrowbot.com/terms-of-service')} className="min-h-11 underline">Terms</button>
          <button onClick={() => openLink('https://www.mastergrowbot.com/privacy-policy')} className="min-h-11 underline">Privacy</button>
        </div>
      </footer>
      {weeklyOffer && weeklyPkg && <div className="reminder-scrim" role="dialog" aria-modal="true" aria-labelledby="weekly-offer-title" data-testid="weekly-offer"><div className="reminder-sheet">
        <h2 id="weekly-offer-title">Not ready for a year? Start with a week.</h2>
        <p className="paywall-price"><strong>{weeklyPkg.product.priceString} per week</strong>{weeklyTrial && <span>after {weeklyTrial} free</span>}</p>
        <p>You get the same Pro tools. {weeklyTrial ? 'No payment due today. ' : ''}Renews automatically until you cancel in Apple Subscriptions.</p>
        <button type="button" className="journey-primary" onClick={takeWeekly}>{weeklyTrial ? trialButton(weeklyTrial) : 'Start with One Week'}</button>
        <button type="button" className="journey-text-button" onClick={()=>setWeeklyOffer(false)}>Back to all plans</button>
      </div></div>}
    </div>
  );

  return (
    <div className="fixed inset-0 bg-white z-[60] flex flex-col overflow-hidden">

      {/* ===== HERO ===== */}
      <div className="relative flex-shrink-0 overflow-hidden">
        {/* Gradient background */}
        <div className="absolute inset-0 bg-gradient-to-br from-green-900 via-emerald-800 to-green-950" />
        {/* Subtle glow orbs */}
        <div className="absolute top-[-20%] right-[-10%] w-[300px] h-[300px] bg-emerald-400/20 rounded-full blur-[100px]" />
        <div className="absolute bottom-[-10%] left-[-10%] w-[250px] h-[250px] bg-green-300/10 rounded-full blur-[80px]" />
        {/* Grid pattern overlay */}
        <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: 'radial-gradient(circle, #fff 1px, transparent 1px)', backgroundSize: '24px 24px' }} />

        <div className="relative px-6 pt-10 pb-8">
          <div className="flex items-center gap-2 mb-5">
            <div className="bg-white/10 backdrop-blur-md border border-white/20 rounded-full p-2">
              <Sparkles size={18} className="text-emerald-300" />
            </div>
            <span className="bg-white/10 backdrop-blur-md border border-white/20 text-white text-[10px] font-black uppercase tracking-widest px-3 py-1.5 rounded-full">
              AI-Powered Grow Assistant
            </span>
          </div>
          <h1 className="text-[2rem] sm:text-[2.5rem] font-black leading-[1.1] mb-3 tracking-tight text-white">
            Grow Like a Pro.<br />
            <span className="text-emerald-300">Starting Today.</span>
          </h1>
          <p className="text-sm font-medium text-green-100/80 max-w-sm leading-relaxed">
            {proFirstRelease?'Turn a plant photo into a useful check-in. Save your observations, organize your next steps, and keep your progress in one place.':'AI plant health analysis, personalized guidance, and a smart grow journal. MasterGrowbot AI Premium video analysis is available as an upgrade.'}
          </p>
        </div>
      </div>

      {/* ===== SCROLLABLE CONTENT ===== */}
      <div className="flex-1 overflow-y-auto bg-gradient-to-b from-gray-50 to-white">

        {/* Features Grid */}
        <div className="px-5 pt-6 pb-2">
          <div className="bg-white rounded-2xl p-5 shadow-[0_2px_20px_rgba(0,0,0,0.06)] border border-gray-100">
            <p className="text-[11px] font-black text-gray-400 uppercase tracking-widest mb-4 text-center">
              Everything You Get
            </p>
            <div className="grid grid-cols-2 gap-3">
              {FEATURES.map((f, i) => (
                <div key={i} className="flex items-start gap-2.5 p-2.5 rounded-xl hover:bg-gray-50 transition-colors">
                  <span className="text-lg leading-none mt-0.5">{f.icon}</span>
                  <div>
                    <p className="text-[11px] font-bold text-gray-800 leading-tight">{f.title}</p>
                    <p className="text-[10px] text-gray-400 font-medium mt-0.5">{f.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Testimonials */}
        <div className="px-5 py-5">
          <p className="text-[11px] font-black text-gray-400 uppercase tracking-widest mb-3">
            What growers are saying
          </p>
          <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-hide">
            <TestimonialCard testimonial={TESTIMONIALS[testimonialIndex]} index={testimonialIndex} />
            <TestimonialCard testimonial={TESTIMONIALS[(testimonialIndex + 1) % TESTIMONIALS.length]} index={(testimonialIndex + 1) % TESTIMONIALS.length} />
          </div>
          <div className="flex justify-center gap-1.5 mt-2">
            {TESTIMONIALS.map((_, i) => (
              <div
                key={i}
                className={`h-1.5 rounded-full transition-all ${i === testimonialIndex ? 'bg-green-600 w-4' : 'bg-gray-300 w-1.5'}`}
              />
            ))}
          </div>
        </div>

        {/* Pricing Cards */}
        <div className="px-5 pb-4 space-y-3">
          <p className="text-[11px] font-black text-gray-400 uppercase tracking-widest mb-1 text-center">
            Choose Your Plan
          </p>
          {packages.map((pkg) => {
            const isSelected = selectedPkgIdentifier === pkg.identifier;
            const meta = getPlanMeta(pkg);
            const displayPrice = pkg.product.priceString;

            return (
              <div
                key={pkg.identifier}
                onClick={() => {setSelectedPkgIdentifier(pkg.identifier);recordEvent('plan_selected','pro');}}
                className={`relative rounded-2xl border-2 p-4 transition-all duration-200 cursor-pointer ${
                  isSelected
                    ? meta.emphasis
                      ? 'border-green-500 bg-gradient-to-br from-green-50 to-emerald-50/50 shadow-lg shadow-green-100/80'
                      : 'border-green-400 bg-green-50/40 shadow-md'
                    : 'border-gray-200 bg-white hover:border-gray-300 hover:shadow-sm'
                }`}
              >
                {meta.badge && (
                  <div className={`absolute -top-3 left-5 ${meta.badgeColor} text-white text-[9px] font-black uppercase tracking-wider px-3 py-1 rounded-full shadow-md`}>
                    {meta.badge}
                  </div>
                )}
                <div className="flex justify-between items-center">
                  <div className="flex-1">
                    <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-0.5">
                      {pkg.packageType === 'WEEKLY' ? 'Weekly' : pkg.packageType === 'MONTHLY' ? 'Monthly' : 'Yearly'}
                    </p>
                    <p className={`font-black text-3xl tracking-tight ${isSelected ? 'text-green-700' : 'text-gray-900'}`}>
                      {displayPrice}
                    </p>
                    <p className="text-[11px] text-gray-500 font-semibold mt-0.5">
                      {meta.subtext}
                    </p>
                  </div>
                  <div className={`w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all ${
                    isSelected ? 'border-green-600 bg-green-600' : 'border-gray-250 bg-gray-50'
                  }`}>
                    {isSelected && <Check size={15} className="text-white" strokeWidth={3} />}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Trust elements */}
        <div className="px-5 pb-2 flex flex-col items-center gap-2">
          <div className="flex items-center gap-5 text-[11px] text-gray-500 font-medium">
            <span className="flex items-center gap-1">
              <Lock size={11} className="text-gray-400" /> Secure payment via Apple
            </span>
            <span className="flex items-center gap-1">
              <RotateCcw size={11} className="text-gray-400" /> Cancel anytime
            </span>
          </div>
          <div className="flex items-center gap-1 text-[11px] text-gray-500 font-medium">
            <Star size={11} className="text-amber-400 fill-amber-400" /> Premium AI grow guidance
          </div>
        </div>
      </div>

      {/* ===== STICKY BOTTOM CTA ===== */}
      <div className="flex-shrink-0 bg-white/90 backdrop-blur-md border-t border-gray-100 p-5 pb-8 z-50">
        <button
          onClick={() => handleStartTrial()}
          disabled={isPurchasing || !selectedPkgIdentifier}
          className="w-full bg-gradient-to-r from-green-600 to-emerald-600 text-white font-black text-[17px] py-4 rounded-2xl shadow-lg shadow-green-200/50 flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50 disabled:shadow-none"
        >
          {isPurchasing && error?.includes('Activating') ? (
            <span className="animate-pulse">{error}</span>
          ) : isPurchasing ? (
            <span className="animate-pulse">Processing...</span>
          ) : trialEligible ? (
            <>{proPurchaseLabel(trialEligible, selectedPkg?.product.introPrice)} <ArrowRight strokeWidth={3} size={20} /></>
          ) : (
            <>Subscribe Now <ArrowRight strokeWidth={3} size={20} /></>
          )}
        </button>

        <p className="text-center text-[12px] text-gray-600 font-semibold mt-3 leading-snug">
          {getSubtext()}
        </p>

        <div className="flex justify-center items-center gap-2 mt-3 text-[10px] text-gray-400 font-bold uppercase tracking-wider">
          <button onClick={() => openLink('https://www.apple.com/legal/internet-services/itunes/dev/stdeula/')} className="hover:text-green-600 transition-colors px-1 py-0.5">
            Terms
          </button>
          <span className="text-gray-300">•</span>
          <button onClick={() => openLink('https://www.mastergrowbot.com/privacy-policy')} className="hover:text-green-600 transition-colors px-1 py-0.5">
            Privacy
          </button>
          <span className="text-gray-300">•</span>
          <button onClick={handleRestore} className="hover:text-green-600 transition-colors px-1 py-0.5">
            Restore Purchases
          </button>
        </div>
      </div>

      {/* Error toast */}
      {error && !error.includes('Activating') && (
        <div className="absolute top-4 left-4 right-4 bg-red-500 text-white p-3.5 rounded-xl text-center text-xs font-bold shadow-xl z-[70]">
          {error}
        </div>
      )}
    </div>
  );
};

export default Paywall;
