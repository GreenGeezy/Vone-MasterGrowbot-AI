/**
 * Room and feed targets for each growth stage. These are the usual published ranges for home grows,
 * the same for every grower, so they never change with the wording of an AI answer.
 * VPD is leaf VPD: it fits the temperature and humidity on the same line.
 */
export type StageKey = 'seedling' | 'vegetative' | 'early-flower' | 'late-flower' | 'harvest';
export type StageTargets = { key: StageKey; name: string; temp: string; humidity: string; vpd: string; light: string; ph: string };

export const STAGE_TARGETS: Record<StageKey, StageTargets> = {
  seedling: { key: 'seedling', name: 'Seedling', temp: '72–79°F', humidity: '65–75%', vpd: '0.4–0.8 kPa', light: '18 hours on, 6 off', ph: '6.0–6.8 soil · 5.5–6.2 coco or hydro' },
  vegetative: { key: 'vegetative', name: 'Vegetative', temp: '72–80°F', humidity: '55–65%', vpd: '0.8–1.2 kPa', light: '18 hours on, 6 off', ph: '6.0–6.8 soil · 5.5–6.2 coco or hydro' },
  'early-flower': { key: 'early-flower', name: 'Early Flower', temp: '70–78°F', humidity: '45–55%', vpd: '1.0–1.4 kPa', light: '12 hours on, 12 off', ph: '6.0–6.8 soil · 5.8–6.3 coco or hydro' },
  'late-flower': { key: 'late-flower', name: 'Late Flower', temp: '68–76°F', humidity: '40–45%', vpd: '1.2–1.5 kPa', light: '12 hours on, 12 off', ph: '6.0–6.8 soil · 5.8–6.3 coco or hydro' },
  harvest: { key: 'harvest', name: 'Harvest', temp: '68–75°F', humidity: '40–45%', vpd: '1.2–1.5 kPa', light: '12 hours on, 12 off', ph: '6.0–6.8 soil · 5.8–6.3 coco or hydro' },
};

/** Reads the stage words the report uses. Unknown words return null, so nothing is shown instead of a guess. */
export function stageKey(stage?: string | null): StageKey | null {
  const value = String(stage || '').toLowerCase();
  if (/seedling|germinat|sprout/.test(value)) return 'seedling';
  if (/late.*flower|ripen/.test(value)) return 'late-flower';
  if (/flower|bloom/.test(value)) return 'early-flower';
  if (/harvest/.test(value)) return 'harvest';
  if (/veg/.test(value)) return 'vegetative';
  return null;
}
export const targetsFor = (stage?: string | null): StageTargets | null => { const key = stageKey(stage); return key ? STAGE_TARGETS[key] : null; };
