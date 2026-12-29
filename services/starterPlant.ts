import type { Strain } from '../types';

/** The first plant before the grower has named a strain. It must not claim to be a strain they never picked. */
export const STARTER_PLANT = { id: 'starter', name: 'Plant', strain: 'Generic' } as unknown as Strain & { strain: string };
