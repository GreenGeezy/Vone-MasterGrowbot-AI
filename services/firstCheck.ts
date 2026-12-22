import type { ExtendedDiagnosisResult } from './geminiService';

/**
 * One free check of the grower's own plant, before the subscription screen.
 * The score and main finding are free. The care plan opens with Pro.
 * The finished report is kept so the same report opens in full after subscribing.
 */
export const FIRST_CHECK_KEY = 'mg_first_check_v1';
export const MAX_TRIES = 3;
export type FirstCheck = { result: ExtendedDiagnosisResult; image: string };
type Saved = { tries: number; opened: boolean; check: FirstCheck | null };
type Store = Pick<Storage, 'getItem' | 'setItem'>;

const EMPTY: Saved = { tries: 0, opened: false, check: null };
let memory: FirstCheck | null = null; // Covers a photo too large for device storage.

function read(store: Store): Saved {
  try {
    const value = JSON.parse(store.getItem(FIRST_CHECK_KEY) || 'null');
    if (!value || typeof value !== 'object') return EMPTY;
    const check = value.check && isUsableReport(value.check.result) && typeof value.check.image === 'string' ? value.check : null;
    return { tries: Number.isSafeInteger(value.tries) && value.tries > 0 ? value.tries : 0, opened: value.opened === true, check };
  } catch { return EMPTY; }
}
function write(store: Store, value: Saved): boolean {
  try { store.setItem(FIRST_CHECK_KEY, JSON.stringify(value)); return true; } catch { return false; }
}

/** An unreadable photo must never be shown as a health report or use up the free check. */
export function isUsableReport(result?: Partial<ExtendedDiagnosisResult> | null): boolean {
  if (!result?.diagnosis || !(Number(result.confidence) > 0) || typeof result.healthScore !== 'number' || !Number.isFinite(result.healthScore)) return false;
  return !/inconclusive|not a (cannabis )?plant|no (cannabis )?plant|unable to|cannot (be )?(identif|determin|assess)|insufficient/i.test(result.diagnosis);
}

export function readFirstCheck(store: Store = localStorage): FirstCheck | null {
  const saved = read(store);
  return saved.opened ? null : saved.check || memory;
}
export function canRunFirstCheck(store: Store = localStorage): boolean {
  const saved = read(store);
  return !saved.opened && !saved.check && !memory && saved.tries < MAX_TRIES;
}
export function noteFirstCheckTry(store: Store = localStorage): void {
  const saved = read(store);
  write(store, { ...saved, tries: saved.tries + 1 });
}
export function saveFirstCheck(check: FirstCheck, store: Store = localStorage): void {
  memory = check;
  const saved = read(store);
  // Without room for the photo, still remember that the free check was used.
  if (!write(store, { ...saved, check })) write(store, { ...saved, tries: MAX_TRIES });
}
/** The full report was saved, closed, or replaced. Until then it reopens, even after a restart. */
export function markFirstCheckOpened(store: Store = localStorage): void {
  memory = null;
  write(store, { tries: MAX_TRIES, opened: true, check: null });
}

/** What Pro adds to this exact report. Every line is counted from the report itself. */
export function lockedParts(result: ExtendedDiagnosisResult): string[] {
  const steps = (result.fixSteps || []).filter(Boolean).length;
  const tips = (result.preventionTips || []).filter(Boolean).length;
  const known = (value?: string) => Boolean(value && !/^(n\/?a|unknown|insufficient)/i.test(value.trim()));
  return [
    result.topAction ? 'The first thing to do for this plant' : '',
    steps ? `${steps}-step care plan for this plant` : '',
    tips ? `${tips} prevention ${tips === 1 ? 'tip' : 'tips'} for your setup` : '',
    known(result.harvestWindow) ? 'Harvest window estimate' : '',
    '7-day plan with score re-checks',
  ].filter(Boolean);
}
