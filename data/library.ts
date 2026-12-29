import type { Strain } from '../types';
import { STRAIN_DATABASE } from './strains';
import { AUTOFLOWERS } from './autoflowers';

/** Every strain included with Pro. Counts shown in the app come from here, so they are always true. */
export const STRAIN_LIBRARY: Strain[] = [...STRAIN_DATABASE, ...AUTOFLOWERS];
export const PREMIUM_EXTRA_STRAINS = 300;
