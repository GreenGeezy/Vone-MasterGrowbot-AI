import { describe, expect, it } from 'vitest';
import { canRunFirstCheck, FIRST_CHECK_KEY, isUsableReport, lockedParts, markFirstCheckOpened, MAX_TRIES, noteFirstCheckTry, readFirstCheck, saveFirstCheck } from './firstCheck';
import { journalPreview, plainNote } from './journalShare';
const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const good: any = { diagnosis: 'Magnesium deficiency', severity: 'medium', healthScore: 64, confidence: 80, growthStage: 'Vegetative', topAction: 'Check pH', fixSteps: ['a', 'b', 'c'], preventionTips: ['x'], harvestWindow: 'N/A' };
describe('free first plant check', () => {
  it('keeps the finished report until it is saved or closed, then never repeats', () => {
    const s = memory(); expect(canRunFirstCheck(s)).toBe(true);
    saveFirstCheck({ result: good, image: 'data:image/jpeg;base64,AA' }, s);
    expect(canRunFirstCheck(s)).toBe(false); expect(readFirstCheck(s)?.result.diagnosis).toBe('Magnesium deficiency');
    markFirstCheckOpened(s); expect(readFirstCheck(s)).toBeNull(); expect(canRunFirstCheck(s)).toBe(false);
  });
  it('never treats an unreadable photo as a report and limits retries', () => {
    for (const bad of [null, {}, { ...good, confidence: 0 }, { ...good, healthScore: undefined }, { ...good, diagnosis: 'Analysis Inconclusive' }]) expect(isUsableReport(bad)).toBe(false);
    expect(isUsableReport({ ...good, healthScore: 0 })).toBe(true);
    const s = memory(); for (let i = 0; i < MAX_TRIES; i++) { expect(canRunFirstCheck(s)).toBe(true); noteFirstCheckTry(s); } expect(canRunFirstCheck(s)).toBe(false);
  });
  it('survives damaged storage and lists only what the report contains', () => {
    const s = memory(); s.setItem(FIRST_CHECK_KEY, '{broken'); expect(readFirstCheck(s)).toBeNull();
    expect(lockedParts(good).join('|')).toMatch(/3-step care plan/); expect(lockedParts(good).join('|')).not.toMatch(/Harvest/);
  });
  it('shows saved reports as plain text in the journal', () => {
    const notes = '🌿 **MasterGrowbot Diagnosis**\n🩺 **Diagnosis**: Magnesium deficiency\n❤️ **Health Score**: 64/100';
    expect(journalPreview({ notes })).toBe('Magnesium deficiency\nHealth score 64/100'); expect(plainNote(notes)).not.toMatch(/\*\*/); expect(journalPreview({ notes: 'Watered today' })).toBe('Watered today');
  });
});
