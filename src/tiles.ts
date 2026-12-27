import { VectorTile, classifyRings } from '@mapbox/vector-tile';
import { fromVectorTileJs } from '@maplibre/vt-pbf';
import { PbfReader } from 'pbf';
import type { Map as MapLibre, RequestTransformFunction } from 'maplibre-gl';

import { covers, OSM_URL, OSM_ZOOM, type Ring } from './buildings';
import type { Downloads } from './downloads';
import { MONUMENTS, monumentsLoaded, type Monument } from './monuments';
import { metresPerPixel, project, tileMiddle, tileUrl, unproject, WORLD, type Point } from './terrain';

const TILE_PATH = /\/planet\/latest\/(\d+)\/(\d+)\/(\d+)\.pbf$/;
const LAYERS = 3;
const TRIES = 5;
const PAUSE = 2000;
const WIDEST = 99;
const EDGE_WIDTH = 15;

function footprint(monument: Monument, z: number, x: number, y: number, extent: number): Ring {
  const centre = project(monument);
  const scale = metresPerPixel(monument.lat);
  const tile = 2 ** z / WORLD;
  return monument.footprint.map(([east, north]) => ({
    x: ((centre.x + east / scale) * tile - x) * extent,
    y: ((centre.y - north / scale) * tile - y) * extent
  }));
}

function mostlyInside(polygon: Ring, footprints: Ring[]): boolean {
  const inside = polygon.filter(({ x, y }) => footprints.some(ring => covers([ring], x, y)));
  return inside.length * 2 > polygon.length;
}

function middle(ring: Ring): Point {
  const sum = ring.reduce((sum, { x, y }) => ({ x: sum.x + x, y: sum.y + y }), { x: 0, y: 0 });
  return { x: sum.x / ring.length, y: sum.y / ring.length };
}

function area(ring: Ring): number {
  return Math.abs(ring.reduce((sum, { x, y }, i) => sum + ring.at(i - 1)!.x * y - x * ring.at(i - 1)!.y, 0)) / 2;
}

interface Style {
  width: number;
  seed: number;
}

interface Block {
  outline: Ring;
  box: { left: number; right: number; top: number; bottom: number };
  style: Style;
  isWhole: boolean;
  isRaised: boolean;
}

function boxOf(ring: Ring): Block['box'] {
  const xs = ring.map(({ x }) => x);
  const ys = ring.map(({ y }) => y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

function isInTile({ left, right, top, bottom }: Block['box'], extent: number): boolean {
  return right >= 0 && left <= extent && bottom >= 0 && top <= extent;
}

// A building on the edge is in two tiles, cut in different places, so there it may only depend on the height.
function styleOf(outline: Ring, height: number, extent: number, metres: number): Style {
  const { left, right, top, bottom } = boxOf(outline);
  const isCut = left < 0 || top < 0 || right > extent || bottom > extent;
  const { x, y } = middle(outline);
  return {
    width: isCut ? EDGE_WIDTH : Math.min(WIDEST, Math.round(Math.sqrt(area(outline)) * metres)),
    seed: isCut ? height : Math.round(x * 7 + y * 13)
  };
}

function around({ outline }: Block, blocks: Block[]): Block | undefined {
  const { x, y } = middle(outline);
  return blocks.find(
    ({ outline, box: { left, right, top, bottom } }) =>
      x > left && x < right && y > top && y < bottom && covers([outline], x, y)
  );
}

// All parts of a building look like the whole, or like the part they stand on.
function matchParts(blocks: Block[]): void {
  const whole = blocks.filter(({ isWhole }) => isWhole);
  const standing = blocks.filter(({ isWhole, isRaised }) => !isWhole && !isRaised);
  const raised = blocks.filter(({ isWhole, isRaised }) => !isWhole && isRaised);
  standing.forEach(block => (block.style = (around(block, whole) ?? block).style));
  raised.forEach(block => (block.style = (around(block, whole) ?? around(block, standing) ?? block).style));
}

// The tiles join all buildings of the same height into one, so they are taken apart to give each its own look.
function restyle(data: ArrayBuffer, z: number, x: number, y: number): BlobPart[] {
  const { building } = new VectorTile(new PbfReader(data)).layers;
  if (!building) {
    return [data];
  }
  const { version, name, extent, length } = building;
  const footprints = MONUMENTS.map(monument => footprint(monument, z, x, y, extent)).filter(
    ring => ring.some(point => Math.max(Math.abs(point.x), Math.abs(point.y)) < extent * 2)
  );
  const size = WORLD / 2 ** z / extent;
  const metres = size * metresPerPixel(unproject({ x: 0, y: (y + 0.5) * extent * size }).lat);
  const blocks = Array.from({ length }, (_, i) => building.feature(i)).flatMap(feature => {
    const { type, id, properties } = feature;
    return classifyRings(feature.loadGeometry())
      .filter(([outline]) => isInTile(boxOf(outline), extent) && !mostlyInside(outline, footprints))
      .map(rings => ({
        type,
        id,
        properties,
        rings,
        outline: rings[0],
        box: boxOf(rings[0]),
        isWhole: !!properties.hide_3d,
        isRaised: Number(properties.render_min_height ?? 0) > 0,
        style: styleOf(rings[0], Number(properties.render_height), extent, metres)
      }));
  });
  matchParts(blocks);
  const features = blocks.map(({ type, id, properties, rings, style }) => ({
    type, id, extent, properties: { ...properties, ...style }, loadGeometry: () => rings
  }));
  const kept = { version, name, extent, length: features.length, feature: (i: number) => features[i] };
  const layers: BlobPart[] = [];
  const reader = new PbfReader(data);
  while (reader.pos < reader.length) {
    const start = reader.pos;
    const tag = reader.readVarint();
    const end = reader.readVarint() + reader.pos;
    if (tag >> 3 === LAYERS && new VectorTile(new PbfReader(data.slice(start, end))).layers.building) {
      layers.push(new Uint8Array(fromVectorTileJs({ layers: { building: kept } })));
    } else {
      layers.push(data.slice(start, end));
    }
    reader.pos = end;
  }
  return layers;
}

interface File {
  edited: Promise<string>;
  stop: AbortController;
  wanted: number;
  isReady?: boolean;
}

export function restyleBuildings(map: MapLibre, source: string, downloads: Downloads): () => void {
  const before = map.getTransformRequest();
  const files = new Map<string, File>();
  const download = async (url: string, spot: Point, stop: AbortSignal) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await downloads.get(url, spot, stop);
      } catch (error) {
        if (attempt === TRIES || stop.aborted) {
          throw error;
        }
        await new Promise(resolve => setTimeout(resolve, PAUSE));
      }
    }
  };
  const edit = async (url: string, stop: AbortSignal, z: number, x: number, y: number) => {
    const [data] = await Promise.all([download(url, tileMiddle(z, x, y), stop), monumentsLoaded]);
    stop.throwIfAborted();
    return URL.createObjectURL(new Blob(restyle(data, z, x, y)));
  };
  const open = (url: string, z: number, x: number, y: number) => {
    const stop = new AbortController();
    const file: File = { edited: edit(url, stop.signal, z, x, y), stop, wanted: 0 };
    file.edited.then(() => (file.isReady = true), () => stop.signal.aborted || files.delete(url));
    files.set(url, file);
    return file;
  };
  const transform: RequestTransformFunction = (url, type) => {
    const [z, x, y] = TILE_PATH.exec(url)?.slice(1).map(Number) ?? [];
    if (!(z <= OSM_ZOOM)) {
      return before?.(url, type);
    }
    const file = files.get(url) ?? open(url, z, x, y);
    file.wanted++;
    return file.edited.then(
      url => ({ url }),
      error => {
        if (file.stop.signal.aborted) {
          return { url };
        }
        throw error;
      }
    );
  };
  const leaving = map.on('sourcedataabort', ({ sourceId, coord }) => {
    if (sourceId !== source) {
      return;
    }
    const { z, x, y } = coord.canonical;
    const url = tileUrl(OSM_URL, z, x, y);
    const file = files.get(url);
    if (file && !file.isReady && --file.wanted === 0) {
      files.delete(url);
      file.stop.abort();
    }
  });
  map.setTransformRequest(transform);
  return () => {
    leaving.unsubscribe();
    map.setTransformRequest(before);
    files.forEach(({ edited }) => edited.then(URL.revokeObjectURL).catch(() => {}));
  };
}
