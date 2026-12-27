import { groundDistance, type Place } from './terrain';

export interface Monument extends Place {
  name: string;
  footprint: [number, number][];
  height: number;
  model: string;
  view?: [number, number];
  followsLand?: boolean;
}

export const MODELS = 'https://arjxn-py.github.io/jupytour-models/';
const PATIENCE = [2000, 4000, 6000];

export const MONUMENTS: Monument[] = [];

async function load(): Promise<void> {
  for (const patience of PATIENCE) {
    try {
      const response = await fetch(`${MODELS}models.json`, { signal: AbortSignal.timeout(patience) });
      const monuments: Monument[] = await response.json();
      MONUMENTS.push(...monuments.map(monument => ({ ...monument, model: MODELS + monument.model })));
      return;
    } catch (error) {
      console.error(error);
    }
  }
}

export const monumentsLoaded = load();

export function monumentAt(place: Place): Monument | undefined {
  return MONUMENTS.find(monument => groundDistance(monument, place) < 70);
}
