import type { IJGISLayer, IJGISStoryMap, IJupyterGISModel, IStorySegmentLayer } from '@jupytergis/schema';
import { PageConfig } from '@jupyterlab/coreutils';
import { UUID } from '@lumino/coreutils';

import { usualZoom, type Stop } from './highlights';
import { RANGE, groundDistance, type Place } from './terrain';

export type Destination = Place & { name: string; zoom: number; bearing?: number };

export const PARIS: Destination = { name: 'Paris', lng: 2.30333, lat: 48.85259, zoom: 14, bearing: 313 };

export const DESTINATIONS: Destination[] = [
  { name: 'Agra', lng: 78.0419, lat: 27.1797, zoom: 14, bearing: 180 },
  PARIS,
  { name: 'Mount Everest', lng: 86.8286, lat: 27.9957, zoom: 11.8, bearing: 95 },
  { name: 'Istanbul', lng: 28.97878, lat: 41.01308, zoom: 14, bearing: 172 },
  { name: 'New York', lng: -73.9855, lat: 40.7484, zoom: 13.8, bearing: 65 },
  { name: 'Yosemite', lng: -119.6774, lat: 37.7157, zoom: 11.4, bearing: 75 },
  { name: 'London', lng: -0.1196, lat: 51.501, zoom: 13.8, bearing: 262 },
  { name: 'Rome', lng: 12.48899, lat: 41.89118, zoom: 14, bearing: 110 },
  { name: 'Matterhorn', lng: 7.7606, lat: 45.9838, zoom: 12, bearing: 264 },
  { name: 'Sydney', lng: 151.2222, lat: -33.8594, zoom: 14, bearing: 294 },
  { name: 'Delhi', lng: 77.2245, lat: 28.613, zoom: 12, bearing: 91 },
  { name: 'Grand Canyon', lng: -112.1077, lat: 36.0617, zoom: 12.4, bearing: 13 },
  { name: 'Mont Blanc', lng: 6.8376, lat: 45.9339, zoom: 11.3, bearing: 169 },
  { name: 'Geirangerfjord', lng: 7.218, lat: 62.0915, zoom: 11.6, bearing: 318 },
  { name: 'Jaipur', lng: 75.8541, lat: 26.9839, zoom: 12.4, bearing: 298 },
  { name: 'Tokyo', lng: 139.8097, lat: 35.7305, zoom: 12.8, bearing: 177 }
];

export function nearestDestination(place: Place): Destination {
  return DESTINATIONS.reduce((nearest, destination) =>
    groundDistance(place, destination) < groundDistance(place, nearest) ? destination : nearest
  );
}

export function destinationAt(place: Place): Destination | undefined {
  const nearest = nearestDestination(place);
  return groundDistance(place, nearest) < RANGE ? nearest : undefined;
}

export const KEEPS_PLACES = !PageConfig.getOption('contentsStorageDrivers').includes('memoryStorageDriver');

// A map with this key is a tour, and starts as one. Its stops are in the story, but older tours have them here.
export const KEY = 'jupytourPlaces';

const NEW_STORY: IJGISStoryMap = { title: 'My tour', storyType: 'guided', overlayContentWidth: '100%' };

// The parts of a stop that a story has no field for.
type Segment = IStorySegmentLayer & { jupytour?: Pick<Stop, 'kind' | 'title' | 'year' | 'hour' | 'zoom'> };

export function isSame(a: Stop, b: Stop): boolean {
  return a.segment && b.segment ? a.segment === b.segment : a.name === b.name && a.lng === b.lng;
}

function isStop(value: unknown): value is Stop {
  const { name, kind, lng, lat } = (value ?? {}) as Stop;
  return typeof name === 'string' && typeof kind === 'string' && Number.isFinite(lng) && Number.isFinite(lat);
}

export function storyStops(model: IJupyterGISModel): Stop[] {
  return (model.getSelectedStory().story?.storySegments ?? []).flatMap(segment => {
    const layer = model.getLayer(segment);
    const { latitude: lat, longitude: lng, zoom, bearing, content, jupytour } = (layer?.parameters ?? {}) as Segment;
    if (!layer || content?.contentMode === 'markdown') {
      return [];
    }
    return [
      {
        kind: 'Story',
        ...jupytour,
        name: layer.name,
        lng,
        lat,
        bearing,
        // Jupytour fits a stop to the screen, unless someone chose the zoom in the story.
        zoom: zoom === jupytour?.zoom ? undefined : zoom,
        text: content?.markdown || undefined,
        photo: content?.image || undefined,
        segment
      }
    ];
  });
}

export function savedPlaces(model: IJupyterGISModel): Stop[] {
  try {
    const saved: unknown = JSON.parse(model.sharedModel.metadata[KEY] || '[]');
    if (Array.isArray(saved) && saved.length) {
      return saved.filter(isStop);
    }
  } catch (error) {
    console.error('The saved places in this map are damaged.', error);
  }
  return storyStops(model);
}

export function isTour({ sharedModel }: IJupyterGISModel): boolean {
  return KEY in sharedModel.metadata;
}

function toLayer(stop: Stop, before?: IJGISLayer): IJGISLayer {
  const { name, kind, title, year, hour, lng: longitude, lat: latitude, bearing, text = '' } = stop;
  const old = before?.parameters as Segment | undefined;
  const zoom = stop.zoom ?? old?.zoom ?? usualZoom(stop);
  const parameters = {
    pitch: 58,
    transition: { type: 'smooth', time: 3 },
    ...old,
    longitude,
    latitude,
    bearing,
    zoom,
    content: { contentMode: 'map', ...old?.content, markdown: text },
    jupytour: { kind, title, year, hour, zoom: stop.zoom === undefined ? zoom : undefined }
  };
  // Empty fields would come back as null, and JSON leaves them out.
  return JSON.parse(JSON.stringify({ type: 'StorySegmentLayer', visible: true, ...before, name, parameters }));
}

export function newStory(title: string, stops: Stop[]) {
  const layers = Object.fromEntries(stops.map(stop => [UUID.uuid4(), toLayer(stop)]));
  const storySegments = Object.keys(layers);
  return { layers, layerTree: storySegments, stories: { [UUID.uuid4()]: { ...NEW_STORY, title, storySegments } } };
}

export function savePlaces(model: IJupyterGISModel, places: Stop[]): void {
  const { sharedModel } = model;
  const before = savedPlaces(model);
  const stops = places.map(place => ({ ...place, segment: place.segment ?? UUID.uuid4() }));
  const ids = stops.map(({ segment }) => segment);
  sharedModel.transact(() => {
    for (const { segment } of before) {
      if (segment && !ids.includes(segment)) {
        model.removeLayer(segment);
      }
    }
    for (const stop of stops) {
      const layer = model.getLayer(stop.segment);
      if (!layer) {
        model.addLayer(stop.segment, toLayer(stop));
      } else if (JSON.stringify(stop) !== JSON.stringify(before.find(({ segment }) => segment === stop.segment))) {
        sharedModel.updateLayer(stop.segment, toLayer(stop, layer));
      }
    }
    const { storyId, story } = model.getSelectedStory();
    const rest = [...ids];
    // Slides with only text are not stops, so they stay where they are.
    const storySegments = (story?.storySegments ?? [])
      .flatMap(id => (ids.includes(id) ? rest.splice(0, 1) : [id]))
      .concat(rest);
    sharedModel.updateStoryMap(storyId || UUID.uuid4(), { ...(story ?? NEW_STORY), storySegments });
    if (!story || isTour(model)) {
      sharedModel.metadata = { ...sharedModel.metadata, [KEY]: '[]' };
    }
  });
}
