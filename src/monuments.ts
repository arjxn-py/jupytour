import { covers } from './buildings';
import { groundDistance, moved, project, type Place } from './terrain';

export interface Monument extends Place {
  name: string;
  year?: number;
  footprint: [number, number][];
  height: number;
  size?: number;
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

function isOn(monument: Monument, place: Place): boolean {
  const outline = monument.footprint.map(([east, north]) => project(moved(moved(monument, 90, east), 0, north)));
  const { x, y } = project(place);
  return covers([outline], x, y);
}

// The monument that a stop is about: the one with its name, or else the one it stands on.
export function monumentOf(stop: Place & { name: string }): Monument | undefined {
  const near = MONUMENTS.filter(monument => groundDistance(monument, stop) < 1000).sort(
    (a, b) => groundDistance(a, stop) - groundDistance(b, stop)
  );
  const [named] = near
    .filter(({ name }) => stop.name.toLowerCase().includes(name.toLowerCase()))
    .sort((a, b) => b.name.length - a.name.length);
  return named ?? near.find(monument => isOn(monument, stop));
}
