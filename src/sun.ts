import tzlookup from '@photostructure/tz-lookup';
import { Color, Vector3 } from 'three';

import type { Place } from './terrain';

const DAY = 86_400_000;
const NOON_IN_2000 = 10_957.5;
const RADIANS = Math.PI / 180;
const TILT = 23.439 * RADIANS;
const SUNRISE = -0.833;
const DARK = -8;
const SHORTEST = DAY / 24;

export interface Sun {
  bearing: number;
  altitude: number;
}

export interface Day {
  dawn: number;
  sunrise: number;
  sunset: number;
  dusk: number;
}

export interface Air {
  sky: Color;
  horizon: Color;
  fog: Color;
  glow: Color;
  sun: Color;
  ground: Color;
  night: number;
  low: number;
}

export function towards({ bearing, altitude }: Sun): Vector3 {
  const flat = Math.cos(altitude * RADIANS);
  return new Vector3(Math.sin(bearing * RADIANS) * flat, Math.cos(bearing * RADIANS) * flat, Math.sin(altitude * RADIANS));
}

export const colour = (value: string) => new Color().setStyle(value, '');

const air = (sky: string, horizon: string, fog: string, glow: string, sun: string, ground: string, night: number, low: number): Air => ({
  sky: colour(sky),
  horizon: colour(horizon),
  fog: colour(fog),
  glow: colour(glow),
  sun: colour(sun),
  ground: colour(ground),
  night,
  low
});

const AIRS: [altitude: number, air: Air][] = [
  [DARK, air('#0d1530', '#35406a', '#8b93ad', '#5a4a6e', '#4a5680', '#3d4766', 1, 0.3)],
  [-4, air('#26365f', '#8d6f8c', '#c9a5ad', '#e0704a', '#75749b', '#7a7596', 0.85, 1)],
  [0, air('#4f6d9f', '#eab08c', '#ffd2ab', '#ff8a3c', '#e8a27c', '#dbb8ae', 0.4, 1)],
  [5, air('#6795c9', '#f6dfbd', '#f4dfc4', '#ffc070', '#ffd9a6', '#ffecd6', 0, 0.8)],
  [12, air('#6ea6dc', '#dfeaf3', '#cbd9e6', '#ffffff', '#fffaf2', '#ffffff', 0, 0)]
];

export function css(colour: Color): string {
  return `#${colour.getHexString('')}`;
}

export function airAt({ altitude }: Sun): Air {
  const height = Math.min(AIRS.at(-1)![0], Math.max(DARK, altitude));
  const next = Math.max(1, AIRS.findIndex(([top]) => top >= height));
  const [[low, from], [high, to]] = [AIRS[next - 1], AIRS[next]];
  const part = (height - low) / (high - low);
  const mix = (key: 'sky' | 'horizon' | 'fog' | 'glow' | 'sun' | 'ground') => from[key].clone().lerp(to[key], part);
  return {
    sky: mix('sky'),
    horizon: mix('horizon'),
    fog: mix('fog'),
    glow: mix('glow'),
    sun: mix('sun'),
    ground: mix('ground'),
    night: from.night + (to.night - from.night) * part,
    low: from.low + (to.low - from.low) * part
  };
}

function position({ lng }: Place, time: number): { tilt: number; turn: number } {
  const days = time / DAY - NOON_IN_2000;
  const anomaly = (357.529 + 0.98560028 * days) * RADIANS;
  const along = (280.459 + 0.98564736 * days + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RADIANS;
  const ascension = Math.atan2(Math.cos(TILT) * Math.sin(along), Math.cos(along)) / RADIANS;
  const turn = 280.46062 + 360.98564737 * days + lng - ascension;
  return {
    tilt: Math.asin(Math.sin(TILT) * Math.sin(along)),
    turn: ((((turn + 180) % 360) + 360) % 360) - 180
  };
}

export function sunAt(place: Place, time: number): Sun {
  const { tilt, turn } = position(place, time);
  const lat = place.lat * RADIANS;
  const hour = turn * RADIANS;
  const height = Math.sin(lat) * Math.sin(tilt) + Math.cos(lat) * Math.cos(tilt) * Math.cos(hour);
  const bearing = Math.atan2(-Math.sin(hour), Math.tan(tilt) * Math.cos(lat) - Math.sin(lat) * Math.cos(hour));
  return { bearing: bearing / RADIANS, altitude: Math.asin(height) / RADIANS };
}

export function dayAt(place: Place, time: number): Day {
  const noon = time - (position(place, time).turn / 360) * DAY;
  const lat = place.lat * RADIANS;
  const { tilt } = position(place, noon);
  const until = (altitude: number) => {
    const turn =
      (Math.sin(altitude * RADIANS) - Math.sin(lat) * Math.sin(tilt)) / (Math.cos(lat) * Math.cos(tilt));
    return (Math.acos(Math.min(1, Math.max(-1, turn))) / (2 * Math.PI)) * DAY;
  };
  const light = until(SUNRISE);
  const all = Math.max(SHORTEST, until(DARK));
  return { dawn: noon - all, sunrise: noon - light, sunset: noon + light, dusk: noon + all };
}

export function clockAt({ lat, lng }: Place): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone: tzlookup(lat, lng) });
}
