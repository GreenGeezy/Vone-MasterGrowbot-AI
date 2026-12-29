import { STAGE_TARGETS, type StageKey } from '../services/stageTargets';

/**
 * Seed to harvest, one stage at a time. General home-growing knowledge in plain words.
 * Ranges describe common practice for soil and coco grows. They are not a promise about any plant.
 */
export type GuideStage = {
  id: 'setup' | 'seed' | 'seedling' | 'vegetative' | 'early-flower' | 'late-flower' | 'harvest' | 'dry-cure';
  name: string; length: string; goal: string;
  facts: [label: string, value: string][];
  steps: string[]; watch: string[]; next: string;
};
const room = (key: StageKey): [string, string][] => {
  const t = STAGE_TARGETS[key];
  return [['Light', t.light], ['Temperature', t.temp], ['Humidity', t.humidity], ['VPD', t.vpd], ['Water pH', t.ph]];
};

export const GROW_GUIDE: GuideStage[] = [
  {
    id: 'setup', name: 'Before you start', length: 'A weekend', goal: 'Get the space right first. It makes every later stage easier.',
    facts: [['Space', 'A 2 × 2 or 2 × 4 ft tent fits 1 to 4 plants'], ['First plant', 'An autoflower or an easy hybrid'], ['Medium', 'Light potting soil is the most forgiving']],
    steps: [
      'Check your local rules. Home growing is only legal in some places, for adults, with a limit on plants.',
      'Set up a tent or closet you can keep dark, with a full-spectrum LED light.',
      'Add an exhaust fan with a carbon filter, and a small fan that keeps the air moving.',
      'Get fabric pots with drainage holes, light soil, a pH test kit, and a thermometer that also shows humidity.',
      'Run everything for a day with no plant. Fix the temperature and humidity before you plant a seed.',
    ],
    watch: ['Strong, already-fed soil can burn a tiny seedling.', 'Light leaks at night can stress photoperiod plants in flower.'],
    next: 'Your empty space holds a steady temperature and humidity for a full day.',
  },
  {
    id: 'seed', name: 'Seed', length: '2 to 7 days', goal: 'Warm, moist, and dark until the root shows.',
    facts: [['Temperature', '72–79°F'], ['Humidity', '65–75%'], ['Light', 'Dark until it sprouts'], ['Depth', 'About half an inch']],
    steps: [
      'Place the seed in moist soil or a damp paper towel. Keep it warm.',
      'If you use a paper towel, move the seed to soil when the root is about half an inch long, root pointing down.',
      'Cover it loosely and keep the top of the soil moist, never soaked.',
      'Turn the light on low as soon as you see green.',
    ],
    watch: ['Too much water is the most common reason a seed fails.', 'Do not dig up the seed to check on it.'],
    next: 'The first two round leaves are open.',
  },
  {
    id: 'seedling', name: 'Seedling', length: '2 to 3 weeks', goal: 'Grow roots. Keep it gentle.',
    facts: room('seedling'),
    steps: [
      'Water a small circle around the stem. Let the top inch of soil dry before you water again.',
      'Skip feeding for the first two weeks if you use potting soil.',
      'Keep the light high and gentle. Lower it a little if the stem stretches.',
      'Give it a soft breeze so the stem gets stronger.',
    ],
    watch: ['Droopy, puffy leaves usually mean too much water.', 'A long, thin stem means the light is too weak or too far away.'],
    next: 'It has 3 to 4 sets of real leaves and grows a little every day.',
  },
  {
    id: 'vegetative', name: 'Vegetative', length: '3 to 8 weeks', goal: 'Build a strong frame with lots of healthy leaves.',
    facts: room('vegetative'),
    steps: [
      'Move to the final pot before the roots fill the small one. Start autoflowers in their final pot.',
      'Water until a little runs out of the bottom, then wait until the pot feels light.',
      'Start a vegetative feed at half strength and raise it slowly.',
      'Bend and tie branches down so every top gets light. Go easy on training with autoflowers.',
      'Look under the leaves every few days for pests.',
    ],
    watch: ['Yellow leaves at the bottom that spread upward can mean it needs nitrogen.', 'Burnt tips on dark green leaves mean too much feed.'],
    next: 'It is about half the height you have room for. Photoperiod plants flower when you switch to 12 hours of light. Autoflowers start on their own.',
  },
  {
    id: 'early-flower', name: 'Early Flower', length: 'Weeks 1 to 4 of flower', goal: 'Support the stretch and the first buds.',
    facts: room('early-flower'),
    steps: [
      'Switch photoperiod plants to 12 hours of light and 12 hours of full darkness. Autoflowers can stay at 18 hours.',
      'Expect the plant to grow up to twice as tall. Keep the light at a safe distance.',
      'Move from vegetative feed to a bloom feed over a week.',
      'Check the joints for pollen sacs. Remove male plants before they open.',
      'Bring humidity down a little each week.',
    ],
    watch: ['White or pale tops can mean the light is too close.', 'Yellow between green veins on older leaves can mean magnesium is low.'],
    next: 'The buds are getting thicker and the stretch has stopped.',
  },
  {
    id: 'late-flower', name: 'Late Flower', length: 'Week 5 to the end of flower', goal: 'Ripen the buds and keep them dry.',
    facts: room('late-flower'),
    steps: [
      'Keep humidity low and air moving around the buds.',
      'Hold up heavy branches with ties or a net.',
      'Ease off the feed as the plant finishes. Older leaves turning yellow is normal now.',
      'Look inside the thickest buds every few days for grey or brown spots.',
      'Start checking the trichomes with a loupe.',
    ],
    watch: ['Grey fuzz or a brown patch inside a bud is bud rot. Cut it out well below the damage right away.', 'A sudden smell of ammonia or rot means a bud needs a closer look.'],
    next: 'Most hairs have turned orange and curled in, and the trichomes are turning cloudy.',
  },
  {
    id: 'harvest', name: 'Harvest', length: '1 to 2 days', goal: 'Cut when the trichomes say so, not the calendar.',
    facts: [['Look at', 'Trichomes on the buds, not the small leaves'], ['Too early', 'Mostly clear'], ['Ready', 'Mostly cloudy, a few amber'], ['Tools', 'Loupe, clean scissors, gloves']],
    steps: [
      'Check trichomes on a few buds from the top and the middle of the plant.',
      'Harvest when most are cloudy and a few are amber.',
      'Cut whole branches and remove the big fan leaves.',
      'Throw away any part with mold. Do not try to save it.',
    ],
    watch: ['Top buds often finish before the lower ones. You can harvest in two rounds.'],
    next: 'The branches are cut and ready to hang.',
  },
  {
    id: 'dry-cure', name: 'Dry & Cure', length: '3 to 6 weeks', goal: 'Slow drying keeps the smell and stops mold.',
    facts: [['Temperature', '60–68°F'], ['Humidity', '55–62%'], ['Light', 'Dark'], ['Drying', '7 to 14 days'], ['Curing', '2 to 4 weeks or longer']],
    steps: [
      'Hang the branches in a dark room with gentle air. Never point a fan at the buds.',
      'They are ready for jars when small stems snap instead of bend.',
      'Trim the buds and fill clean glass jars about three quarters full.',
      'Open the jars for a few minutes every day in the first week, then once or twice a week.',
    ],
    watch: ['If a jar smells like ammonia or the buds feel wet, take them out and dry them longer.', 'Store jars somewhere cool, dark, and locked away from children and pets.'],
    next: 'The buds feel dry outside, springy inside, and smell the way they should.',
  },
];
