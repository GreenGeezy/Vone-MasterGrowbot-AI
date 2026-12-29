import fs from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ platform: 'android', permission: 'granted', log: [] as any[] }));
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => native.platform, isNativePlatform: () => native.platform !== 'web' }, registerPlugin: () => ({}) }));
vi.mock('./conversionEvents', () => ({ recordEvent: vi.fn() }));
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: {
  requestPermissions: async () => ({ display: native.permission }), schedule: async (x: any) => { native.log.push(x); }, cancel: async (x: any) => { native.log.push(x); },
} }));
import { AUTOFLOWERS } from '../data/autoflowers';
import { STRAIN_LIBRARY } from '../data/library';
import { GROW_GUIDE } from '../data/growGuide';
import { STAGE_TARGETS, stageKey } from './stageTargets';
import { clearRecheck, pendingRecheck, recheckAt, remindRecheck } from './recheckReminder';

const source = (file: string) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };

describe('strain library', () => {
  it('has complete autoflowers and no repeated strain', () => {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    expect(new Set(STRAIN_LIBRARY.map(s => norm(s.name))).size).toBe(STRAIN_LIBRARY.length);
    expect(new Set(STRAIN_LIBRARY.map(s => s.id)).size).toBe(STRAIN_LIBRARY.length); expect(AUTOFLOWERS).toHaveLength(29);
    for (const s of AUTOFLOWERS as any[]) {
      expect(s.autoflower).toBe(true); expect(s.thc_level).toMatch(/^(Up to )?\d+%$/); expect(s.days_to_harvest).toMatch(/^\d+–\d+ days from (seed|germination)$/);
      expect(s.classification.match(/\d+(?=%)/g).map(Number).reduce((x: number, y: number) => x + y), s.name).toBe(100);
    }
  });
  it('is counted from the library on every screen', () => {
    for (const file of ['screens/Paywall.tsx', 'screens/GetStartedTutorial.tsx', 'screens/PlanReady.tsx', 'screens/Onboarding.tsx']) expect(source(file), file).not.toMatch(/\b(300|600) (strain|profile)/i);
  });
});

describe('seed-to-harvest guide', () => {
  it('covers every stage and agrees with the targets in the report', () => {
    expect(GROW_GUIDE.map(s => s.id)).toEqual(['setup', 'seed', 'seedling', 'vegetative', 'early-flower', 'late-flower', 'harvest', 'dry-cure']);
    for (const s of GROW_GUIDE) expect(JSON.stringify(s), s.id).not.toMatch(/smok|vape|edible|get high|dose|sell/i);
    for (const id of ['seedling', 'vegetative', 'early-flower', 'late-flower'] as const) {
      const facts = Object.fromEntries(GROW_GUIDE.find(s => s.id === id)!.facts); expect(facts.VPD).toBe(STAGE_TARGETS[id]!.vpd); expect(facts.Humidity).toBe(STAGE_TARGETS[id]!.humidity);
    }
    expect(stageKey('Something else')).toBeNull();
  });
});

describe('the reminder a grower asks for', () => {
  beforeEach(() => { native.platform = 'android'; native.permission = 'granted'; native.log.length = 0; });
  it('never lands at night', () => {
    for (let h = 0; h < 24; h++) { const now = new Date(2026, 11, 29, h, 30).getTime(), at = recheckAt(1, now); expect(at.getHours()).toBeGreaterThanOrEqual(9); expect(at.getHours()).toBeLessThan(21); expect(at.getTime()).toBeGreaterThan(now); }
  });
  it('is set only on a phone that allows it, and is removed after the next check', async () => {
    const s = memory(); native.platform = 'web'; expect(await remindRecheck('My plant', 1, s)).toBeNull();
    native.platform = 'android'; native.permission = 'denied'; expect(await remindRecheck('My plant', 1, s)).toBeNull(); expect(native.log).toHaveLength(0); expect(pendingRecheck(s)).toBeNull();
    native.permission = 'granted'; expect(await remindRecheck('My plant', 1, s)).toBeTruthy(); expect(native.log).toHaveLength(1); expect(pendingRecheck(s)).toBeTruthy();
    await clearRecheck(s); expect(native.log).toHaveLength(2); expect(pendingRecheck(s)).toBeNull();
  });
});

describe('saved reports', () => {
  it('save themselves, and an unreadable photo is never shown as a sick plant', () => {
    const screen = source('screens/Diagnose.tsx');
    expect(screen).toMatch(/isUsableReport\(diagnosis\)/); expect(screen).toMatch(/void saveReport\(diagnosis, dataUrl\)/); expect(screen).toMatch(/startedInitial/); expect(screen).not.toMatch(/video|premium/i);
  });
  it('use the same photo instructions as the iPhone app', () => {
    const prompt = source('services/geminiService.ts'); for (const part of ['STEP 1', 'STEP 5', 'Tell look-alikes apart', '"alsoCheck"', '"goodSign"', '"recheckDays"']) expect(prompt).toContain(part);
  });
});
