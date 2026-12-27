/**
 * Google's reviewers must be able to open Pro without paying. The code lives only in Play Console.
 * The app holds a one-way fingerprint of it, and access ends on the date below.
 */
const KEY = 'mg_review_access';
const FINGERPRINT = '5610c68bf54b18f5060ab40193a078ca8304fe046bf062865930a85c2b9b0dd6';
const ENDS = Date.UTC(2027, 11, 31);
type Store = Pick<Storage, 'getItem' | 'setItem'>;

export async function reviewFingerprint(code: string): Promise<string> {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', text.encode(code.toUpperCase().replace(/[^A-Z0-9]/g, '')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text.encode('mastergrowbot-play-review'), iterations: 150_000 }, key, 256);
  return Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function hasReviewAccess(store: Store = localStorage, now = Date.now(), fingerprint = FINGERPRINT): boolean {
  try { return now < ENDS && store.getItem(KEY) === fingerprint; } catch { return false; }
}

export async function openReviewAccess(code: string, store: Store = localStorage, now = Date.now(), fingerprint = FINGERPRINT): Promise<boolean> {
  if (now >= ENDS || !code.trim() || await reviewFingerprint(code) !== fingerprint) return false;
  store.setItem(KEY, fingerprint);
  return true;
}
