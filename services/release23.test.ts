import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerOnboarding, goalDetails } from './onboardingState';
import { proPurchaseLabel, trialButton } from './planCopy';
import { fitPhoto } from './photoSize';
import { hasReviewAccess, openReviewAccess, reviewFingerprint } from './reviewAccess';
import { forgetPlans, readTrialOffer, sharedPlans } from './trialOffer';
import { growerBenefits } from './growerBenefits';

const plans = (trialDays: number | null) => ({ packages: [{ packageType: 'WEEKLY', trialDays: 3 }, { packageType: 'ANNUAL', trialDays }], currentOfferingIdentifier: 'x', source: 'google_play_products' as const });
const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const source = (file: string) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');

describe('free trial wording follows Google Play', () => {
  afterEach(forgetPlans);
  it('mentions the trial only when Google Play offers three free days on the yearly plan', async () => {
    expect(await readTrialOffer(async () => plans(3))).toBe('3 days'); forgetPlans();
    expect(await readTrialOffer(async () => plans(null))).toBeNull(); forgetPlans();
    expect(await readTrialOffer(async () => { throw new Error('offline'); })).toBeNull();
    expect(trialButton('3 days')).toBe('Start My 3-Day Free Trial'); expect(trialButton(null)).toBe('Unlock My Grow Plan');
    expect(proPurchaseLabel(true, { price: 0, period: 'P3D' })).toBe('Start My 3-Day Free Trial'); expect(proPurchaseLabel(false, null)).toBe('Start Growing with Pro');
  });
  it('asks Google Play once, again after a failure, and again when the answer is old', async () => {
    let asked = 0; const good = async () => { asked++; return plans(3); };
    await Promise.all([sharedPlans(good, 0), sharedPlans(good, 1000)]); expect(asked).toBe(1);
    await sharedPlans(good, 11 * 60_000); expect(asked).toBe(2); forgetPlans();
    await expect(sharedPlans(async () => { asked++; throw new Error('busy'); }, 0)).rejects.toThrow('busy');
    await sharedPlans(good, 1); expect(asked).toBe(4);
  });
});

describe('people who have not started growing', () => {
  it('get their own goal, plan words and no plant assumptions', () => {
    let profile = answerOnboarding({}, 'experience', 'not_started'); expect(profile.notStartedYet).toBe(true);
    profile = answerOnboarding(profile, 'onboardingGoal', 'strain'); profile = answerOnboarding(profile, 'grow_mode', 'Indoor');
    expect(profile.notStartedYet).toBe(true); expect(profile.grow_mode).toBe('Indoor'); expect(goalDetails(profile)?.title).toBeTruthy();
    expect(growerBenefits(profile).headline).toBe('Start your first grow with a plan.');
    expect(answerOnboarding(profile, 'experience', 'Intermediate').notStartedYet).toBeFalsy();
  });
});

describe('photos leave the phone small and without their location', () => {
  const page = (width: number, height: number, result: string, broken = false) => {
    const drawn: number[][] = [];
    vi.stubGlobal('Image', class { naturalWidth = 0; naturalHeight = 0; onload = () => {}; onerror = () => {}; set src(_: string) { setTimeout(() => { if (broken) this.onerror(); else { this.naturalWidth = width; this.naturalHeight = height; this.onload(); } }); } });
    vi.stubGlobal('document', { createElement: () => { const canvas: any = { getContext: () => ({ fillRect() {}, drawImage: () => drawn.push([canvas.width, canvas.height]) }), toDataURL: () => result }; return canvas; } });
    return drawn;
  };
  afterEach(() => vi.unstubAllGlobals());
  const big = 'data:image/jpeg;base64,' + 'A'.repeat(2_000_000);
  it('reduces a full-size photo to 1440 px and keeps its shape', async () => {
    const drawn = page(3024, 4032, 'data:image/jpeg;base64,small'); expect(await fitPhoto(big)).toBe('data:image/jpeg;base64,small'); expect(drawn).toEqual([[1080, 1440]]);
  });
  it('redraws a small photo that carries hidden details, and leaves other small photos alone', async () => {
    const drawn = page(1080, 1440, 'data:image/jpeg;base64,' + 'B'.repeat(40_000));
    const marked = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 40]), Buffer.from('Exif\0\0MM GPS'), Buffer.alloc(3000, 1)]).toString('base64');
    expect(await fitPhoto(marked)).toMatch(/B{100}/); expect(await fitPhoto('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo='); expect(drawn).toHaveLength(1);
  });
  it('still uses the original when a photo cannot be opened', async () => { page(0, 0, '', true); expect(await fitPhoto(big)).toBe(big); });
  it('asks the phone for a reduced photo on every screen that takes one', () => {
    for (const file of ['screens/Diagnose.tsx', 'screens/FirstCheck.tsx', 'screens/Chat.tsx', 'components/NoteCreator.tsx', 'screens/StrainSearch.tsx']) expect(source(file).split('Camera.getPhoto(').length, file).toBe(source(file).split('...PHOTO_SETTINGS').length);
  });
});

describe('reviewer access', () => {
  it('opens only with the exact code, in any spacing, and ends on its date', async () => {
    const fingerprint = await reviewFingerprint('TEST-CODE-1234'), store = memory(), now = Date.UTC(2027, 0, 1);
    expect(await openReviewAccess('WRONG', store, now, fingerprint)).toBe(false); expect(await openReviewAccess('', store, now, fingerprint)).toBe(false); expect(hasReviewAccess(store, now, fingerprint)).toBe(false);
    expect(await openReviewAccess('test code 1234', store, now, fingerprint)).toBe(true); expect(hasReviewAccess(store, now, fingerprint)).toBe(true); expect(hasReviewAccess(store, Date.UTC(2028, 0, 1), fingerprint)).toBe(false);
  });
});

describe('Android store rules', () => {
  it('shows no Premium, video or iPhone wording and keeps the price larger than the trial', () => {
    for (const file of ['screens/Onboarding.tsx', 'screens/PlanReady.tsx', 'screens/FirstCheck.tsx', 'screens/Paywall.tsx', 'screens/GetStartedTutorial.tsx', 'components/ProCheckIn.tsx', 'services/growerBenefits.ts', 'services/planCopy.ts']) expect(source(file), file).not.toMatch(/premium|video|apple|iphone|600 strain/i);
    const size = (rule: string) => Number(new RegExp(rule + ' \\{[^}]*font-size:([.\\d]+)rem').exec(source('styles.css'))![1]);
    expect(size('\\.paywall-price strong')).toBeGreaterThan(1); expect(size('\\.paywall-price strong')).toBeGreaterThan(size('\\.paywall-price'));
  });
  it('sends no push messages, and only one reminder a grower asked for', () => {
    expect(source('package.json')).not.toMatch(/push-notifications|firebase-messaging/);
    const files = ['App.tsx', 'screens', 'components', 'services'].flatMap(place => place.endsWith('.tsx') ? [place] : fs.readdirSync(new URL('../' + place, import.meta.url)).filter(name => /\.tsx?$/.test(name) && !name.includes('.test.')).map(name => place + '/' + name));
    expect(files.filter(file => source(file).includes('@capacitor/local-notifications'))).toEqual(['services/recheckReminder.ts']);
    expect(source('services/recheckReminder.ts').replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/trial|price|subscri|\bpro\b/i);
  });
});
