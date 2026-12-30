import type {
  ExpressionSpecification,
  GeoJSONSource,
  ImageSource,
  LayerSpecification,
  LightSpecification,
  Map as MapLibre,
  Source
} from 'maplibre-gl';

import { OSM_URL, OSM_ZOOM } from './buildings';
import { lookAt, type Look } from './cities';
import type { Downloads } from './downloads';
import { dress } from './facades';
import type { Stop } from './highlights';
import type { Models } from './models';
import type { Sky } from './sky';
import { css, type Air, type Sun } from './sun';
import { TILE, TILE_URL, WORLD, project, tileUrl, type Place } from './terrain';
import { restyleBuildings } from './tiles';
import type { View } from './view';

const PREFIX = 'jupytour-';
const GROUND = `${PREFIX}ground`;
const SHADE = `${PREFIX}shade`;
const OSM = `${PREFIX}osm`;
const NEAR = `${PREFIX}near`;
const FAR = `${PREFIX}far`;
export const BUILDINGS = `${PREFIX}buildings`;
export const LANDMARKS = `${PREFIX}landmarks`;
const SATELLITE = `${PREFIX}satellite`;
const PLANET = `${PREFIX}planet`;
const SEA = `${PREFIX}sea`;
const BRIDGES = `${PREFIX}bridges`;
const CONTACT = `${PREFIX}contact`;
export const PEAKS = `${PREFIX}peaks`;
export const NAMES = [LANDMARKS, PEAKS];

const TOWNS = `${PREFIX}towns`;
const MODELS = `${PREFIX}models`;
const SKY = `${PREFIX}sky`;
const DUSK = `${PREFIX}dusk`;

const TOP = [FAR, NEAR, SHADE, DUSK, BUILDINGS, MODELS, SKY, TOWNS, PEAKS, LANDMARKS];

export interface Light {
  image: ImageBitmap;
  coordinates: [[number, number], [number, number], [number, number], [number, number]];
}

export interface Lights {
  near: Light;
  far: Light;
}

export interface Imagery {
  url: string;
  attribution: string;
  maxZoom: number;
}

// MapLibre's globe centres the map at sea level instead of on the terrain, so it is only used from far away.
const FLAT_ZOOM = 8;

// JupyterGIS keeps raster tiles at one zoom level, which asks for 100,000 of them when looking at the horizon.
const ZOOM_LEVELS_ON_SCREEN = 9;

// MapLibre skips a tile when you look up from above its highest point, which is averaged away in less detailed tiles.
const LOWEST_DETAIL = 5;

// From this zoom level on, Esri has other photos with other colours, so the two should not meet close by.
// The distance is a part of the world's width: up to the horizon would take thousands of tiles.
const DETAILED = 12;
const CLOSE_BY = 0.002;

// Only the most detailed tiles have buildings, so a skyline would vanish while you turn. This is about 6 km.
const SKYLINE = 0.0002;

// On the map, the light on the ground shows through the buildings.
const SEE_THROUGH = 0.6;

// How much brighter a wall in the sun is than one in the shade.
const SUNSHINE = 0.35;
const LOWEST_SUN = 6;
const DEFAULT_LIGHT: LightSpecification = { anchor: 'viewport', position: [1.15, 210, 30], color: '#ffffff', intensity: 0.5 };

// New light on the hills draws the whole ground again, so it moves in steps of a few degrees.
const HILL_STEP = 4;

const OSM_ATTRIBUTION =
  '<a href="https://openfreemap.org">OpenFreeMap</a> <a href="https://www.openmaptiles.org/">© OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const IMAGERY_TILE = 256;
export const COARSER = 2;
const SKIPPED = 3;
// MapLibre cannot draw a photo on ground that is 14 zoom levels sharper, so close to the ground it needs the second one.
const PLANET_ZOOMS = [3, 6];
const HIGH_UP = 9;
const COLOURFUL = 0.35;
const EMPTY = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const NAME: ExpressionSpecification = [
  'coalesce', ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']
];

const wallColour = ({ walls }: Look): ExpressionSpecification => {
  const wall: ExpressionSpecification = [
    'to-color', ['at', ['%', ['get', 'seed'], walls.length], ['literal', walls]]
  ];
  return ['interpolate', ['linear'], COLOURFUL, 0, wall, 1, ['to-color', ['get', 'colour'], wall]];
};

// The shader needs the width and the seed too, so they travel as the last centimetres of the height.
const HEIGHT: ExpressionSpecification = [
  '+',
  ['coalesce', ['get', 'render_height'], 0],
  ['/', ['+', ['*', ['get', 'width'], 10], ['%', ['get', 'seed'], 10]], 10000]
];

const dem = {
  type: 'raster-dem' as const,
  tiles: [TILE_URL],
  tileSize: TILE,
  maxzoom: 12,
  encoding: 'terrarium' as const,
  attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>'
};

const label = {
  'text-color': '#f4ecf3',
  'text-halo-color': '#232a50',
  'text-halo-width': 1.4
};

// On terrain, MapLibre keeps the first frame of an opacity change, so the change cannot be gradual.
const INSTANT = { 'raster-fade-duration': 0, 'raster-opacity-transition': { duration: 0 } };

const PHOTO = { 'raster-brightness-min': 0.06, 'raster-saturation': 0.1 };

const LAYERS: LayerSpecification[] = [
  { id: `${PREFIX}night`, type: 'background', paint: { 'background-color': '#b9c6cf' } },
  {
    id: `${PREFIX}relief`,
    type: 'color-relief',
    source: SHADE,
    paint: {
      'color-relief-color': [
        'interpolate', ['linear'], ['elevation'],
        0, '#8fae7b', 900, '#7f9e69', 1700, '#97a272', 2300, '#a89f86', 2900, '#a29c97', 3400, '#e6eaef', 4800, '#ffffff'
      ]
    }
  },
  {
    id: `${PREFIX}water`,
    type: 'fill',
    source: OSM,
    'source-layer': 'water',
    paint: { 'fill-color': '#5f93bf' }
  },
  {
    id: PLANET,
    type: 'raster',
    source: PLANET,
    layout: { visibility: 'none' },
    paint: { 'raster-fade-duration': 0, ...PHOTO }
  },
  {
    id: SATELLITE,
    type: 'raster',
    source: SATELLITE,
    layout: { visibility: 'none' },
    paint: { 'raster-fade-duration': 150, ...PHOTO }
  },
  {
    id: SEA,
    type: 'fill',
    source: OSM,
    'source-layer': 'water',
    layout: { visibility: 'none' },
    paint: { 'fill-color': '#4b83a3', 'fill-opacity': 0.72, 'fill-antialias': false }
  },
  {
    id: BRIDGES,
    type: 'line',
    source: OSM,
    'source-layer': 'transportation',
    minzoom: 12,
    filter: ['all', ['==', ['get', 'brunnel'], 'bridge'], ['!', ['in', ['get', 'class'], ['literal', ['rail', 'transit', 'ferry']]]]],
    layout: { visibility: 'none' },
    paint: {
      'line-color': '#c9c2b6',
      'line-width': [
        'interpolate', ['exponential', 2], ['zoom'],
        12, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary'], 0.65, ['path', 'track'], 0.15, 0.4],
        22, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary'], 660, ['path', 'track'], 150, 400]
      ]
    }
  },
  {
    id: CONTACT,
    type: 'line',
    source: OSM,
    'source-layer': 'building',
    minzoom: 14,
    filter: ['!', ['to-boolean', ['get', 'hide_3d']]],
    paint: {
      'line-color': '#10141c',
      'line-opacity': 0.28,
      'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 1.6, 22, 410],
      'line-blur': ['interpolate', ['exponential', 2], ['zoom'], 14, 1.2, 22, 300]
    }
  },
  { id: FAR, type: 'raster', source: FAR, paint: INSTANT },
  { id: NEAR, type: 'raster', source: NEAR, paint: INSTANT },
  {
    id: SHADE,
    type: 'hillshade',
    source: SHADE,
    paint: {
      'hillshade-exaggeration-transition': { duration: 0 },
      'hillshade-highlight-color-transition': { duration: 0 },
      'hillshade-illumination-anchor': 'map',
      'hillshade-shadow-color': '#1f2430',
      'hillshade-accent-color': '#1f2430'
    }
  },
  {
    id: BUILDINGS,
    type: 'fill-extrusion',
    source: OSM,
    'source-layer': 'building',
    minzoom: 13,
    filter: ['!', ['to-boolean', ['get', 'hide_3d']]],
    paint: {
      'fill-extrusion-opacity': SEE_THROUGH,
      'fill-extrusion-height': HEIGHT,
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0]
    }
  },
  {
    id: TOWNS,
    type: 'symbol',
    source: OSM,
    'source-layer': 'place',
    filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village']]],
    layout: {
      'text-field': NAME,
      'text-font': ['Noto Sans Regular'],
      'text-size': 12
    },
    paint: { ...label, 'text-opacity': 0.75 }
  },
  {
    id: PEAKS,
    type: 'symbol',
    source: OSM,
    'source-layer': 'mountain_peak',
    filter: ['has', 'name'],
    layout: {
      'text-field': ['concat', '▲\n', NAME],
      'text-font': ['Noto Sans Italic'],
      'text-size': 13,
      'text-anchor': 'top',
      'text-padding': 10,
      'text-offset': [0, -0.6],
      'symbol-sort-key': ['get', 'rank']
    },
    paint: label
  },
  {
    id: LANDMARKS,
    type: 'symbol',
    source: LANDMARKS,
    layout: {
      'text-field': ['get', 'name'],
      'text-font': ['Noto Sans Regular'],
      'text-size': 15,
      'text-max-width': 8,
      'text-padding': 6,
      'symbol-sort-key': ['get', 'order']
    },
    paint: label
  }
];

export function shine(map: MapLibre, { near, far }: Lights): void {
  map.getSource<ImageSource>(NEAR)?.updateImage(near);
  map.getSource<ImageSource>(FAR)?.updateImage(far);
}

export function showLight(map: MapLibre, shown: boolean): void {
  [NEAR, FAR].forEach(id => map.setPaintProperty(id, 'raster-opacity', shown ? 1 : 0));
  map.setPaintProperty(BUILDINGS, 'fill-extrusion-opacity', shown ? SEE_THROUGH : 1);
}

export function showSun(map: MapLibre, { bearing, altitude }: Sun, air: Air): void {
  const direction = Math.round(bearing + 360) % 360;
  map.setLight({
    anchor: 'map',
    position: [1.5, direction, 90 - Math.max(LOWEST_SUN, altitude)],
    color: css(air.sun),
    intensity: SUNSHINE
  });
  map.setSky({
    'sky-color': css(air.sky),
    'horizon-color': css(air.horizon),
    'fog-color': css(air.fog),
    'fog-ground-blend': 0.75,
    'horizon-fog-blend': 0.6,
    'sky-horizon-blend': 0.7,
    'atmosphere-blend': 0.8
  });
  const step = direction - (direction % HILL_STEP);
  if (map.getPaintProperty(SHADE, 'hillshade-illumination-direction') !== step) {
    map.setPaintProperty(SHADE, 'hillshade-illumination-direction', step);
    map.setPaintProperty(SHADE, 'hillshade-highlight-color', `${css(air.sun)}80`);
    map.setPaintProperty(SHADE, 'hillshade-exaggeration', 0.25 + 0.2 * air.low);
  }
  dress(map, { night: air.night });
}

export function showNames(map: MapLibre, shown: boolean): void {
  [TOWNS, ...NAMES].forEach(id => map.setLayoutProperty(id, 'visibility', shown ? 'visible' : 'none'));
}

function photoSize(): number {
  return IMAGERY_TILE / Math.min(2, Math.max(1, window.devicePixelRatio));
}

function fetchAround(url: string, place: Place, zoom: number, reach: number): void {
  const tiles = 2 ** zoom;
  const { x, y } = project(place);
  const [column, row] = [x, y].map(position => Math.floor((position * tiles) / WORLD));
  for (let dy = Math.max(-reach, -row); dy <= Math.min(reach, tiles - 1 - row); dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      fetch(tileUrl(url, zoom, (column + dx + tiles) % tiles, row + dy)).catch(() => {});
    }
  }
}

// Puts the files for a flight to a place, or away from it, in the cache of the browser.
// Sharp photos would be too many to arrive in time, so it returns the zoom of the finest photos to fly with.
export function preload(map: MapLibre, { url, maxZoom }: Imagery, place: Place, zoom: number): number {
  const finest = Math.min(maxZoom, Math.round(zoom + Math.log2(TILE / photoSize()))) - COARSER;
  if (map.getLayoutProperty(SATELLITE, 'visibility') !== 'none') {
    PLANET_ZOOMS.forEach(level => fetchAround(url, place, level, 1));
    for (let level = finest % SKIPPED; level <= finest; level += SKIPPED) {
      fetchAround(url, place, level, level === finest ? 2 : 1);
    }
  }
  fetchAround(TILE_URL, place, dem.maxzoom, 1);
  fetchAround(OSM_URL, place, OSM_ZOOM, 1);
  return finest;
}

export function showHighlights(map: MapLibre, highlights: Stop[]): void {
  map.getSource<GeoJSONSource>(LANDMARKS)?.setData({
    type: 'FeatureCollection',
    features: highlights.map(({ name, lng, lat }, order) => ({
      type: 'Feature',
      properties: { name, order },
      geometry: { type: 'Point', coordinates: [lng, lat] }
    }))
  });
}

function isRaster(map: MapLibre, id: string): boolean {
  return !id.startsWith(PREFIX) && map.getLayer(id)!.type === 'raster';
}

export function hasImagery(map: MapLibre): boolean {
  return map.getLayersOrder().some(id => isRaster(map, id) && !map.getLayer(id)!.isHidden(map.getZoom()));
}

export function showSatellite(map: MapLibre, shown: boolean): void {
  const photo = [PLANET, SATELLITE, SEA, BRIDGES];
  const order = map.getLayersOrder().filter(id => !photo.includes(id));
  const highest = order.findLastIndex(id => isRaster(map, id));
  for (const id of photo) {
    if (highest >= 0) {
      map.moveLayer(id, order[highest + 1]);
    }
    map.setLayoutProperty(id, 'visibility', shown ? 'visible' : 'none');
  }
}

export interface SceneryOptions {
  imagery: Imagery;
  downloads: Downloads;
  canRaise(): boolean;
  isGlobe(): boolean;
  isFlat(): boolean;
  finestPhotos(): number;
}

export function addScenery(
  { map, layer }: View,
  models: Models,
  sky: Sky,
  { imagery, downloads, canRaise, isGlobe, isFlat, finestPhotos }: SceneryOptions
): () => void {
  const restoreBuildings = restyleBuildings(map, OSM, downloads);
  const before = { glyphs: map.getGlyphs(), sky: map.getSky(), light: map.getLight(), terrain: map.getTerrain() };
  const tileZooms = new Map<Source, Source['calculateTileZoom']>();
  const [lowest] = map.getLayersOrder();

  const ground = () => {
    if (!map.getTerrain()) {
      map.setTerrain({ source: GROUND, exaggeration: 1 });
    }
  };
  const bend = (globe: boolean) => {
    const type = globe ? 'globe' : 'mercator';
    if ((map.getProjection()?.type ?? 'mercator') !== type) {
      map.setProjection({ type });
    }
  };
  const flatten = () => bend((isGlobe() || !isFlat()) && map.getZoom() < FLAT_ZOOM);
  let look: Look | undefined;
  const decorate = () => {
    const here = lookAt(map.getCenter());
    if (here !== look) {
      look = here;
      dress(map, { look });
      map.setPaintProperty(BUILDINGS, 'fill-extrusion-color', wallColour(look));
    }
  };
  const settle = () => {
    const order = map.getLayersOrder();
    if (canRaise() && order.slice(-TOP.length).join() !== TOP.join()) {
      TOP.forEach(id => map.moveLayer(id));
    }
    for (const id of order) {
      const source = map.getSource(map.getLayer(id)!.source);
      if (source?.type === 'raster' && !tileZooms.has(source)) {
        tileZooms.set(source, source.calculateTileZoom);
        map.setSourceTileLodParams(ZOOM_LEVELS_ON_SCREEN, 3, source.id);
      }
    }
  };

  map.setGlyphs('https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf');
  map.addSource(GROUND, { ...dem, minzoom: LOWEST_DETAIL });
  map.addSource(SHADE, dem);
  for (const id of [NEAR, FAR]) {
    map.addSource(id, {
      type: 'image',
      url: EMPTY,
      coordinates: [[0, 1], [1, 1], [1, 0], [0, 0]]
    });
  }
  map.addSource(OSM, {
    type: 'vector',
    tiles: [OSM_URL],
    maxzoom: OSM_ZOOM,
    attribution: OSM_ATTRIBUTION
  });
  map.addSource(LANDMARKS, {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: []
    }
  });
  const photos = { type: 'raster' as const, tiles: [imagery.url], attribution: imagery.attribution };
  map.addSource(SATELLITE, { ...photos, tileSize: photoSize(), maxzoom: imagery.maxZoom });
  // It lies under the sharp photos, so that there is something to see while they load.
  map.addSource(PLANET, photos);
  map.addLayer(layer, lowest);
  LAYERS.forEach(layer => map.addLayer(layer, TOP.includes(layer.id) ? undefined : lowest));
  map.addLayer(models.layer, TOWNS);
  map.addLayer(sky.layer, TOWNS);
  map.addLayer(sky.ground, BUILDINGS);
  decorate();
  settle();
  const satellite = map.getSource(SATELLITE)!;
  const tileZoom = satellite.calculateTileZoom!;
  satellite.calculateTileZoom = (centre, distance, ...rest) => {
    const finest = finestPhotos();
    const ideal = tileZoom(centre, distance, ...rest);
    const zoom = finest === Infinity ? ideal : finest - SKIPPED * Math.max(0, Math.ceil((finest - ideal) / SKIPPED));
    return Math.round(centre) < DETAILED ? Math.min(zoom, DETAILED - 1)
      : distance < CLOSE_BY ? Math.max(zoom, DETAILED)
      : zoom;
  };
  map.getSource(PLANET)!.calculateTileZoom = zoom => PLANET_ZOOMS[zoom < HIGH_UP ? 0 : 1];
  map.setSourceTileLodParams(ZOOM_LEVELS_ON_SCREEN, 3, OSM);
  const buildings = map.getSource(OSM)!;
  const buildingZoom = buildings.calculateTileZoom!;
  buildings.calculateTileZoom = (centre, distance, ...rest) => {
    const zoom = buildingZoom(centre, distance, ...rest);
    return centre >= OSM_ZOOM && distance < SKYLINE ? Math.max(zoom, OSM_ZOOM) : zoom;
  };
  flatten();
  map.setTerrain({ source: GROUND, exaggeration: 1 });
  const listeners = [
    map.on('terrain', ground),
    map.on('styledata', settle),
    map.on('move', decorate),
    map.on('move', flatten),
    map.on('projectiontransition', flatten)
  ];

  return () => {
    listeners.forEach(listener => listener.unsubscribe());
    if (map.getTerrain()?.source === GROUND) {
      const { terrain } = before;
      map.setTerrain(terrain && map.getSource(terrain.source) ? terrain : null);
    }
    bend(isGlobe());
    dress(map, { look: undefined });
    [...LAYERS.map(({ id }) => id), layer.id, MODELS, SKY, DUSK].forEach(id => map.removeLayer(id));
    [GROUND, SHADE, NEAR, FAR, OSM, LANDMARKS, SATELLITE, PLANET].forEach(id => map.removeSource(id));
    restoreBuildings();
    map.setGlyphs(before.glyphs);
    map.setSky(before.sky);
    map.setLight({ ...DEFAULT_LIGHT, ...before.light });
    tileZooms.forEach((tileZoom, source) => (source.calculateTileZoom = tileZoom));
  };
}
