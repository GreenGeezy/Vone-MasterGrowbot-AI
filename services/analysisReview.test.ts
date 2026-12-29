import { describe, expect, it, vi } from 'vitest';
import { noteSavedReport, requestSavedReportReview, reviewDue, REVIEW_STATE_KEY, LEGACY_REVIEW_STATE_KEY } from './analysisReview';

const DAY = 86400000, START = Date.UTC(2027, 0, 1);
function storage(seed: Record<string, string> = {}) {
  const values = new Map(Object.entries(seed));
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
}
const save = (s: any, times = 1) => { for (let i = 0; i < times; i++) noteSavedReport(s, 'android'); };
const ask = (s: any, request: any, now = START) => requestSavedReportReview(s, 'android', request, now);

describe('Google Play review request after saved reports', () => {
  it('asks after the 1st, 4th and 10th saved report, with days between, and never more', async () => {
    const s = storage(), request = vi.fn().mockResolvedValue(undefined);
    expect(await ask(s, request)).toBe(false); save(s); expect(await ask(s, request)).toBe(true);
    save(s, 2); expect(await ask(s, request, START + 9 * DAY)).toBe(false);
    save(s); expect(await ask(s, request, START + DAY)).toBe(false); expect(await ask(s, request, START + 4 * DAY)).toBe(true);
    save(s, 6); expect(await ask(s, request, START + 10 * DAY)).toBe(false); expect(await ask(s, request, START + 30 * DAY)).toBe(true);
    save(s, 50); expect(await ask(s, request, START + 900 * DAY)).toBe(false); expect(request).toHaveBeenCalledTimes(3);
  });
  it('never counts web or iOS use or invokes their review bridge', async () => {
    const s = storage(), request = vi.fn();
    for (const platform of ['web', 'ios']) { noteSavedReport(s, platform); expect(await requestSavedReportReview(s, platform, request)).toBe(false); }
    expect(s.getItem(REVIEW_STATE_KEY)).toBeNull(); expect(request).not.toHaveBeenCalled();
  });
  it('asks once when two screens close together', async () => {
    const s = storage(), request = vi.fn().mockResolvedValue(undefined); save(s);
    await Promise.all([ask(s, request), ask(s, request)]); expect(request).toHaveBeenCalledTimes(1);
  });
  it('contains a native failure and does not nag on the next save', async () => {
    const s = storage(); save(s);
    expect(await ask(s, vi.fn().mockRejectedValue(new Error('Play unavailable')))).toBe(false);
    save(s); expect(reviewDue(s, START + 60 * DAY)).toBe(false);
  });
  it('counts a request from an earlier build', () => {
    for (const seed of [{ [LEGACY_REVIEW_STATE_KEY]: '{"successCount":3,"requested":true}' }, { [REVIEW_STATE_KEY]: '{"saves":1,"requested":true}' }]) {
      const s = storage(seed as any); save(s); expect(reviewDue(s, START)).toBe(false); save(s, 3); expect(reviewDue(s, START)).toBe(true);
    }
    const notAsked = storage({ [LEGACY_REVIEW_STATE_KEY]: '{"successCount":1,"requested":false}' }); save(notAsked); expect(reviewDue(notAsked, START)).toBe(true);
  });
  it('contains corrupt or unavailable storage and never calls the bridge', async () => {
    for (const s of [storage({ [REVIEW_STATE_KEY]: '{broken' }), storage({ [LEGACY_REVIEW_STATE_KEY]: '{broken' }), { getItem: () => { throw Error('Denied'); }, setItem: () => {} }, { getItem: () => null, setItem: () => { throw Error('Full'); } }]) {
      const request = vi.fn(); expect(() => save(s)).not.toThrow(); await ask(s, request); expect(request).not.toHaveBeenCalled();
    }
  });
});
