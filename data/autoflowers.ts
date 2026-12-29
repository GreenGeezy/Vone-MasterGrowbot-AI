import type { Strain } from '../types';

/**
 * Autoflowering strains. Type, THC, CBD and days to harvest are what each breeder publishes on the
 * strain's own page (read 29 December 2026). Nothing here is estimated by the app.
 */
type Auto = [name: string, breeder: 'Barney’s Farm' | 'Royal Queen Seeds', lean: string, type: Strain['type'], thc: string, days: string, cbd?: string];
const LIST: Auto[] = [
  ['Runtz Auto', 'Barney’s Farm', '70% indica, 30% sativa', 'Indica', '27%', '65–70'],
  ['Wedding Cake Auto', 'Barney’s Farm', '65% indica, 35% sativa', 'Indica', '26%', '70–75'],
  ['Glue Gelato Auto', 'Barney’s Farm', '60% indica, 40% sativa', 'Hybrid', '26%', '65–70'],
  ['Bruce Banner Auto', 'Barney’s Farm', '60% sativa, 40% indica', 'Hybrid', '25%', '80–90'],
  ['Cherry Cola Auto', 'Barney’s Farm', '65% indica, 35% sativa', 'Indica', '25%', '70–80'],
  ['Gorilla Z Auto', 'Barney’s Farm', '75% indica, 25% sativa', 'Indica', '25%', '75–80'],
  ['Original Z OG Auto', 'Barney’s Farm', '50% indica, 50% sativa', 'Hybrid', '24%', '70–75'],
  ['Pineapple Express Auto', 'Barney’s Farm', '70% indica, 30% sativa', 'Indica', '24%', '65–70'],
  ['LSD Auto', 'Barney’s Farm', '70% indica, 30% sativa', 'Indica', '24%', '65–70'],
  ['Skywalker OG Auto', 'Barney’s Farm', '75% indica, 25% sativa', 'Indica', '24%', '70–75'],
  ['Mimosa x Orange Punch Auto', 'Barney’s Farm', '60% indica, 40% sativa', 'Hybrid', '24%', '65–70'],
  ['Moby Dick Auto', 'Barney’s Farm', '70% sativa, 30% indica', 'Sativa', '23%', '65–70'],
  ['Dos Si Dos Auto', 'Barney’s Farm', '65% indica, 35% sativa', 'Indica', '23%', '70–75'],
  ['Purple Punch Auto', 'Barney’s Farm', '80% indica, 20% sativa', 'Indica', '22%', '65–70', '1%'],
  ['Tangerine Dream Auto', 'Barney’s Farm', '60% sativa, 40% indica', 'Hybrid', '21%', '70–75'],
  ['Green Gelato Automatic', 'Royal Queen Seeds', '55% sativa, 40% indica, 5% ruderalis', 'Hybrid', 'Up to 24%', '65–70', 'Low'],
  ['HulkBerry Automatic', 'Royal Queen Seeds', '65% sativa, 30% indica, 5% ruderalis', 'Sativa', 'Up to 21%', '55–65', 'Low'],
  ['Mimosa Automatic', 'Royal Queen Seeds', '65% sativa, 30% indica, 5% ruderalis', 'Sativa', 'Up to 21%', '65–70', 'Low'],
  ['Royal Gorilla Automatic', 'Royal Queen Seeds', '50% indica, 30% sativa, 20% ruderalis', 'Hybrid', 'Up to 20%', '70–85', 'Low'],
  ['Triple G Automatic', 'Royal Queen Seeds', '80% indica, 15% sativa, 5% ruderalis', 'Indica', 'Up to 20%', '70–85', 'Low'],
  ['Sherbet Queen Automatic', 'Royal Queen Seeds', '60% indica, 35% sativa, 5% ruderalis', 'Hybrid', 'Up to 20%', '55–65', 'Low'],
  ['Amnesia Haze Automatic', 'Royal Queen Seeds', '50% sativa, 20% indica, 30% ruderalis', 'Sativa', 'Up to 18%', '75–85', 'Medium'],
  ['Purple Queen Automatic', 'Royal Queen Seeds', '80% indica, 15% sativa, 5% ruderalis', 'Indica', 'Up to 16%', '55–65', 'Low'],
  ['Blue Cheese Automatic', 'Royal Queen Seeds', '40% indica, 35% sativa, 25% ruderalis', 'Hybrid', 'Up to 16%', '70–80', 'Low'],
  ['Royal Haze Automatic', 'Royal Queen Seeds', '50% sativa, 20% indica, 30% ruderalis', 'Sativa', 'Up to 14%', '85–95', 'Medium'],
  ['Northern Light Automatic', 'Royal Queen Seeds', '80% indica, 20% ruderalis', 'Indica', 'Up to 14%', '70–85', 'Low'],
  ['White Widow Automatic', 'Royal Queen Seeds', '40% indica, 40% sativa, 20% ruderalis', 'Hybrid', 'Up to 14%', '70–85', 'Medium'],
  ['Blue Dream Automatic', 'Royal Queen Seeds', '65% sativa, 30% indica, 5% ruderalis', 'Sativa', 'Up to 13%', '70–75', 'Low'],
  ['Quick One', 'Royal Queen Seeds', '60% indica, 10% sativa, 30% ruderalis', 'Indica', 'Up to 13%', '65–70', 'Low'],
];

export const AUTOFLOWERS: Strain[] = LIST.map(([name, breeder, lean, type, thc, days, cbd]) => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  name, type, thc_level: thc, cbd_level: cbd || '', most_common_terpene: '',
  autoflower: true, breeder, classification: lean, days_to_harvest: `${days} days from ${breeder === 'Royal Queen Seeds' ? 'germination' : 'seed'}`,
  description: 'Autoflower. It starts to flower by age, so there is no switch to a 12-hour light schedule.',
}));
