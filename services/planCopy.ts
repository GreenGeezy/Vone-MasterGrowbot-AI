type StoreProduct = { price?: number; currencyCode?: string; priceString: string };

/** Actual charge is shown separately on the paywall; this is only a comparison. */
export function weeklyEquivalent(product: StoreProduct, weeks: number): string | null {
  if (!Number.isFinite(product.price) || !product.price || product.price <= 0 || !product.currencyCode) return null;
  try {
    const display = new Intl.NumberFormat(undefined, {
      style: 'currency', currency: product.currencyCode,
      minimumFractionDigits: 2, maximumFractionDigits: 2,
    }).format(product.price / weeks);
    return `Just ${display}/week equivalent`;
  } catch { return null; }
}

/** A comparison only. The full charge always stays the main price. */
export function monthlyEquivalent(product: StoreProduct): string | null {
  return weeklyEquivalent(product, 12)?.replace('Just ', 'About ').replace('/week equivalent', ' a month') ?? null;
}

export function planBenefit(period: 'weekly' | 'monthly' | 'annual', product: StoreProduct): string {
  if (period === 'weekly') return 'Pay week by week';
  if (period === 'monthly') return weeklyEquivalent(product, 52 / 12) || 'Stay on top of each grow';
  return weeklyEquivalent(product, 52) || 'Support your full grow cycle';
}

export function trialDuration(intro: { periodUnit?: string; periodNumberOfUnits?: number; period?: string } | null | undefined): string | null {
  if (!intro) return null;
  let count = intro.periodNumberOfUnits;
  let unit = intro.periodUnit?.toLowerCase();
  if ((!count || !unit) && intro.period) {
    const match = /^P(\d+)([DWMY])$/.exec(intro.period);
    if (match) {
      count = Number(match[1]);
      unit = ({ D: 'day', W: 'week', M: 'month', Y: 'year' } as Record<string, string>)[match[2]];
    }
  }
  if (!Number.isSafeInteger(count) || !count || count < 1 || count > 365 || !['day', 'week', 'month', 'year'].includes(unit || '')) return null;
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}

/** Never promise a trial from eligibility alone or from a configured paid intro offer. */
export function proPurchaseLabel(eligible: boolean, intro?: { price?: number; periodUnit?: string; periodNumberOfUnits?: number; period?: string } | null): string {
  if (!eligible || intro?.price !== 0) return 'Continue';
  const duration = trialDuration(intro);
  if (!duration) return 'Continue';
  const [count, unit] = duration.split(' ');
  return `Start ${count}-${unit.replace(/s$/, '').replace(/^./, char => char.toUpperCase())} Free Trial`;
}

/** "3 days" becomes "Start 3-Day Free Trial". Without a confirmed trial the button promises nothing. */
export function trialButton(duration: string | null): string {
  const match = /^(\d+) (day|week|month|year)s?$/.exec(duration || '');
  return match ? `Start ${match[1]}-${match[2][0].toUpperCase()}${match[2].slice(1)} Free Trial` : 'See my plan options';
}
