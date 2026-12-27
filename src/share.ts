import { MAX_LIFT, type Place } from './terrain';

const DEMO = 'https://arjxn-py.github.io/jupytour/';
const KEY = 'view';

export interface SharedView extends Place {
  lift: number;
  bearing: number;
  pitch: number;
  hour?: number;
}

export function linkTo({ lat, lng, lift, bearing, pitch, hour }: SharedView): string {
  const view = [lat.toFixed(5), lng.toFixed(5), Math.round(lift), Math.round(bearing), Math.round(pitch)];
  if (hour !== undefined) {
    view.push(hour);
  }
  return `${DEMO}?${KEY}=${view.join(',')}`;
}

export function takeSharedView(): SharedView | undefined {
  const url = new URL(window.location.href);
  const view = url.searchParams.get(KEY)?.split(',').map(Number) ?? [];
  url.searchParams.delete(KEY);
  window.history.replaceState(null, '', url);
  if (![5, 6].includes(view.length) || !view.every(Number.isFinite)) {
    return undefined;
  }
  const [lat, lng, lift, bearing, pitch, hour] = view;
  return { lat, lng, lift: Math.min(MAX_LIFT, Math.max(0, lift)), bearing, pitch, hour };
}
