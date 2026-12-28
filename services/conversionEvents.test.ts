import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyticsVersion, eventId } from './conversionEvents';

describe('existing conversion-events version contract', () => {
  it('allows Android 2.0 events without changing the app or server version contract', () => {
    expect(analyticsVersion('2.0')).toBe('2.0.0');
    expect(analyticsVersion('1.0.157')).toBe('1.0.157');
    expect(analyticsVersion('2.0-beta')).toBeNull();
  });
});

describe('event ids on older phones', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('makes a valid, different id when crypto.randomUUID is missing', () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array) => real.getRandomValues(a) });
    const ids = Array.from({ length: 50 }, eventId);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(new Set(ids).size).toBe(50);
  });
});
