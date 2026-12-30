import type { LngLat, Map as MapLibre, MapGeoJSONFeature, MapMouseEvent } from 'maplibre-gl';

import type { Note, Person } from './protocol';
import {
  EYE,
  MIN_LIFT,
  ZOOM,
  bearing as bearingTo,
  groundDistance,
  metresPerPixel,
  moved,
  project,
  unproject,
  type Place
} from './terrain';
import { covers } from './buildings';
import { Downloads } from './downloads';
import { frame, type Climb, type Stop } from './highlights';
import { Horizon, type Seen } from './horizon';
import { Inset } from './inset';
import type { Footing, LightResult } from './light.worker';
import { ENTRANCE_TIME, Models, type Entrance } from './models';
import { People } from './people';
import { Pin, element, sync } from './pin';
import {
  BUILDINGS,
  COARSER,
  LANDMARKS,
  NAMES,
  PEAKS,
  addScenery,
  preload,
  shine,
  showHighlights,
  showLight,
  showNames,
  showSatellite,
  showSun,
  type Imagery,
  type Lights
} from './scenery';
import { Sky } from './sky';
import { airAt, type Sun } from './sun';
import { View, type Spot } from './view';

const WALKING_SPEED = 25;
const RUNNING = 4;
const EASING = 9;
const STANDSTILL = 1;
const SPIN = { fades: 220, slowest: 0.003, held: 60 };
const CAMERA_LIFT = 4;
const FLIGHT = 2400;
const SHORTEST_FLIGHT = 1500;
const LONGEST_FLIGHT = 4000;
const ORBIT = { degrees: 70, duration: 24_000 };
const CLIMB = 6;
const LEVEL = 88;
const TILT = 8;
const WIDEST = 60;
const NARROWEST = 8;
const LOOK_ZOOM = 17;
const OVERVIEW = { zoom: 11.3, pitch: 58 };

// MapLibre looks for tiles forever, until the tab crashes, when the camera points exactly at the horizon.
const HORIZON = 90;
const BESIDE_HORIZON = 90.01;

export function isStill(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// The farther, the higher the map flies. So the time only has to grow a little.
function flightTime(from: Place, to: Place): number {
  const time = SHORTEST_FLIGHT + 600 * Math.log10(groundDistance(from, to) / 500);
  return Math.min(LONGEST_FLIGHT, Math.max(SHORTEST_FLIGHT, time));
}

interface Camera {
  place: Place;
  altitude: number;
  bearing: number;
  pitch: number;
  zoom: number;
}

function isInside({ geometry }: MapGeoJSONFeature, { lng, lat }: Place): boolean {
  const polygons =
    geometry.type === 'Polygon' ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon' ? geometry.coordinates
    : [];
  const rings = polygons.flat().map(ring => ring.map(([x, y]) => ({ x, y })));
  return covers(rings, lng, lat);
}

type Lit = Extract<LightResult, Lights>;

function metresPerPixelAt(lat: number, zoom: number): number {
  return metresPerPixel(lat) * 2 ** (ZOOM - zoom);
}

export interface SceneEvents {
  canStand(): boolean;
  isGlobe(): boolean;
  isTouring(): boolean;
  step(by: number): void;
  stand(place: Spot, name?: string | null, climb?: Climb): void;
  open(place: Place, name: string): void;
  drag(place: Place): void;
  turn(): void;
  removeNote(id: string): void;
  look(looking: boolean): void;
  leave?(): void;
  arrive(stop: Stop): void;
  lookAround(): void;
}

export class Scene {
  private readonly map: MapLibre;
  private readonly view: View;
  private readonly models: Models;
  private readonly imagery: Imagery;
  private readonly sky = new Sky();
  private readonly people: People;
  private readonly notes = new Map<string, Pin>();
  private readonly events: SceneEvents;
  private readonly held = new Set<string>();
  private running = false;
  private walking = false;
  private readonly maxPitch: number;
  private readonly fieldOfView: number;
  private readonly removeScenery: () => void;
  private readonly listeners: { unsubscribe(): void }[];
  private readonly disposed = new AbortController();
  private place: Place;
  private height = 0;
  private roof = 0;
  private roofBelow = 0;
  lift = EYE;
  private looking = false;
  private shading = false;
  private before = OVERVIEW;
  private dragging = false;
  private flight = 0;
  private flying = 0;
  private landing?: { place: Place; finestPhotos: number; cruisingZoom: number; isCruising: boolean };
  private arrival?: Promise<unknown>;
  private isFlat = false;
  private inset?: Inset;
  private horizon?: Horizon;
  private seen: Seen[] = [];
  private inSight: Person[] = [];
  private lit?: Lit;
  private heading: { bearing: number; pitch: number };

  constructor(map: MapLibre, place: Place, imagery: Imagery, events: SceneEvents) {
    this.map = map;
    this.place = place;
    this.imagery = imagery;
    this.events = events;
    this.maxPitch = map.getMaxPitch();
    this.fieldOfView = map.getVerticalFieldOfView();
    this.heading = { bearing: map.getBearing(), pitch: LEVEL };
    this.view = new View(map);
    const here = () => project(this.landing?.place ?? map.getCenter());
    this.models = new Models(map, new Downloads(here));
    this.removeScenery = addScenery(this.view, this.models, this.sky, {
      imagery,
      downloads: new Downloads(here),
      canRaise: events.canStand,
      isGlobe: events.isGlobe,
      isFlat: () => this.isFlat,
      finestPhotos: () => this.finestPhotos()
    });
    showLight(map, false);
    this.people = new People(this.view, place, this.heading.bearing, this.isBehind);
    this.people.me.onDrag({
      start: () => (this.dragging = true),
      move: target => events.drag(target),
      end: target => {
        this.dragging = false;
        events.stand({ ...target, lift: this.lift });
      }
    });
    const stand = (event: MapMouseEvent) => {
      if (this.looking || !events.canStand()) {
        return;
      }
      const [target] = map.queryRenderedFeatures(event.point, {
        layers: [...NAMES, BUILDINGS]
      });
      const roof = target?.layer.id === BUILDINGS && this.roofAt(event.lngLat.wrap(), target);
      const monument = this.models.at(event.point);
      const from = this.camera().place;
      if (target?.geometry.type === 'Point') {
        const [lng, lat] = target.geometry.coordinates;
        const { name, name_en, 'name:latin': latin } = target.properties;
        if (target.layer.id === LANDMARKS) {
          events.open({ lng, lat }, name);
          return;
        }
        const climb = target.layer.id === PEAKS ? 'peak' : undefined;
        events.stand({ lng, lat }, name_en ?? latin ?? name, climb);
      } else if (
        monument &&
        (!roof || groundDistance(from, monument.place) < groundDistance(from, roof))
      ) {
        events.open(monument.place, monument.name);
      } else if (roof) {
        events.stand(roof);
      } else {
        events.stand(event.lngLat.wrap());
      }
    };
    const resize = () => {
      if (this.looking) {
        this.aim();
      }
    };
    this.listeners = [
      map.on('click', stand),
      map.on('resize', resize)
    ];
    const interrupt = () => {
      if (!this.looking) {
        this.flight++;
      }
    };
    for (const type of ['pointerdown', 'wheel']) {
      map.getCanvasContainer().addEventListener(type, interrupt, { signal: this.disposed.signal, passive: true });
    }
    this.turnWithCone();
    this.lookWithPointer();
    this.walkWithKeys();
    this.stepWithKeys();
  }

  dispose(): void {
    this.flight++;
    this.held.clear();
    this.walking = false;
    this.disposed.abort();
    this.listeners.forEach(listener => listener.unsubscribe());
    this.inset?.dispose();
    this.horizon?.dispose();
    this.people.dispose();
    this.notes.forEach(pin => pin.remove());
  }

  restoreMap(): void {
    if (this.looking) {
      this.setLooking(false);
    }
    this.map.setCenterClampedToGround(true);
    this.removeScenery();
  }

  stand({ place, bearing = this.bearing, height, roof }: Footing): void {
    if (this.dragging || this.walking) {
      return;
    }
    const isHere = groundDistance(this.place, place) < 1 && this.roof === roof && this.bearing === bearing;
    if (this.lit && groundDistance(this.place, place) < 1) {
      this.move(place, height, roof);
    } else {
      Object.assign(this, { place, height, roof });
    }
    this.roofBelow = roof;
    this.moveMe();
    if (this.looking && !(isHere && this.flying === this.flight)) {
      this.turn(bearing, this.heading.pitch);
      void this.fly(this.camera(), () => this.eye(), this.lit ? FLIGHT : 0);
    }
  }

  light(result: Lit): void {
    const moving = this.dragging || this.walking;
    const isNewRoof = this.roof !== result.roof;
    this.roofBelow = result.roof;
    if (!this.walking) {
      this.roof = result.roof;
    }
    if (this.dragging) {
      this.people.me.moveTo({ ...this.people.me.place, roof: this.roof });
    }
    if (!moving) {
      this.place = result.place;
      this.height = result.height;
      this.moveMe();
    }
    this.lit = result;
    shine(this.map, result);
    this.inset?.light(result);
    this.shade();
    if (this.looking && !moving) {
      if (isNewRoof) {
        void this.fly(this.camera(), () => this.eye());
      } else if (this.flying !== this.flight) {
        this.aim();
      }
    }
  }

  set sun(sun: Sun) {
    const air = airAt(sun);
    this.sky.show(sun, air);
    this.models.light(sun, air);
    showSun(this.map, sun, air);
  }

  showPeople(people: Person[]): void {
    this.inSight = people;
    this.people.show(people);
    this.inset?.show(people);
    this.map.triggerRepaint();
  }

  showNotes(notes: Note[]): void {
    sync(this.notes, notes, note => {
      const node = element('note');
      node.append(element('flag'));
      const card = element('card', note.text);
      card.append(element('by', note.name));
      if (note.mine) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remove';
        remove.onclick = () => this.events.removeNote(note.id);
        card.append(remove);
      }
      node.append(card);
      node.tabIndex = 0;
      node.role = 'button';
      node.ariaLabel = `Note from ${note.name}`;
      node.addEventListener('click', event => {
        event.stopPropagation();
        node.classList.toggle('jp-mod-open');
      });
      node.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
          node.classList.toggle('jp-mod-open');
        }
      });
      return new Pin(this.view, node, note, this.isBehind);
    });
  }

  speak(id: string | null, text: string): void {
    const pin = id ? this.people.find(id) : this.people.me;
    if (!pin) {
      return;
    }
    const node = pin.element;
    node.querySelector('.jp-Jupytour-bubble')?.remove();
    const bubble = element('bubble', text);
    node.append(bubble);
    this.map.triggerRepaint();
    setTimeout(() => bubble.remove(), 7000);
  }

  get isLooking(): boolean {
    return this.looking;
  }

  get bearing(): number {
    return ((this.heading.bearing % 360) + 360) % 360;
  }

  get pitch(): number {
    return this.heading.pitch;
  }

  raise(lift: number, moving: boolean): void {
    if (lift === this.lift) {
      return;
    }
    const tilt = Math.sign(this.lift - lift) * TILT;
    this.lift = lift;
    this.moveMe();
    if (this.looking && moving) {
      this.aim();
    } else if (this.looking) {
      this.turn(this.heading.bearing, this.heading.pitch + tilt);
      void this.fly(this.camera(), () => this.eye());
    }
  }

  set shaded(shaded: boolean) {
    this.shading = shaded;
    this.shade();
  }

  set entrance(entrance: Entrance) {
    this.models.entrance = entrance;
  }

  set year(year: number | undefined) {
    this.models.year.show(year);
  }

  set satellite(shown: boolean) {
    showSatellite(this.map, shown);
  }

  showHighlights(highlights: Stop[]): void {
    showHighlights(this.map, highlights);
  }

  showSeen(seen: Seen[]): void {
    this.seen = seen;
    this.horizon?.show(this.place, seen);
  }

  isAt(place: Place): boolean {
    return groundDistance(this.place, place) === 0;
  }

  isInPicture(place: Place): boolean {
    const { clientWidth, clientHeight } = this.map.getContainer();
    const { x, y, shown } = this.view.onScreen(place);
    return shown && x >= 0 && x <= clientWidth && y >= 0 && y <= clientHeight;
  }

  look(towards?: Spot, duration = FLIGHT, pitch = LEVEL): void {
    const from = this.camera();
    if (!this.looking) {
      this.before = {
        zoom: Math.max(this.map.getZoom(), OVERVIEW.zoom),
        pitch: Math.min(this.map.getPitch(), OVERVIEW.pitch)
      };
    }
    this.setLooking(true);
    this.map.setCenterClampedToGround(false);
    if (towards && groundDistance(this.place, towards) > 0) {
      this.face(towards);
    } else {
      this.turn(this.heading.bearing, pitch);
    }
    void this.fly(from, () => this.eye(), duration);
  }

  leaveLook(): void {
    if (this.events.leave) {
      this.events.leave();
      return;
    }
    const from = this.camera();
    this.setLooking(false);
    const { before } = this;
    const bearing = this.isFlat ? 0 : this.heading.bearing;
    const camera = this.overview(this.place, before, bearing);
    this.arrival = this.fly(from, () => camera).then(arrived => {
      if (arrived) {
        this.map.setCenterClampedToGround(true);
        this.map.jumpTo({ center: this.place, ...before, bearing });
      }
    });
  }

  travel(place: Place & { bearing?: number }, zoom = OVERVIEW.zoom, flies = false): void {
    if (this.looking) {
      this.setLooking(false);
    }
    this.flight++;
    this.map.setCenterClampedToGround(true);
    const { bearing = this.map.getBearing() } = place;
    const camera = { center: place, zoom, ...this.angle(bearing) };
    if (flies && !isStill()) {
      this.flyOver(camera);
    } else {
      this.map.jumpTo(camera);
      this.map.once('idle', () => {
        if (!this.disposed.signal.aborted) {
          preload(this.map, this.imagery, place, zoom);
        }
      });
    }
    this.turn(bearing, LEVEL);
  }

  faceNorth(): Promise<void> {
    return this.afterArrival(() => this.map.resetNorth());
  }

  flatten(flat: boolean): Promise<void> {
    this.isFlat = flat;
    return this.afterArrival(() => this.map.easeTo(this.angle()));
  }

  private angle(bearing = this.map.getBearing()): { pitch: number; bearing: number } {
    return this.isFlat ? { pitch: 0, bearing: 0 } : { pitch: OVERVIEW.pitch, bearing };
  }

  private async afterArrival(move: () => void): Promise<void> {
    const { flight } = this;
    await this.arrival;
    if (flight === this.flight) {
      this.flight++;
      move();
    }
  }

  visit(stop: Stop, landed?: () => void): void {
    const { map } = this;
    if (this.looking) {
      this.setLooking(false);
    }
    const flight = ++this.flight;
    const enter = this.models.goTo(stop);
    const arrive = () => {
      enter();
      this.events.arrive(stop);
    };
    map.setCenterClampedToGround(true);
    const camera = {
      ...frame(stop, map.getContainer()),
      ...this.angle(stop.bearing)
    };
    // A turn that starts before the ground is there ends up under it, so it waits until the map is idle.
    const orbit = () => {
      if (flight === this.flight && !this.isFlat) {
        const bearing = map.getBearing() + ORBIT.degrees;
        map.easeTo({ bearing, duration: ORBIT.duration, easing: t => t });
      }
    };
    if (isStill()) {
      map.jumpTo(camera);
      arrive();
      landed?.();
    } else {
      setTimeout(arrive, this.flyOver(camera) - ENTRANCE_TIME);
      const resized = map.on('resize', () => {
        if (flight === this.flight) {
          this.visit(stop, landed);
        }
      });
      map.once('moveend', () => {
        resized.unsubscribe();
        if (!landed) {
          map.once('idle', orbit);
        } else if (flight === this.flight) {
          landed();
        }
      });
    }
  }

  private flyOver(camera: { center: Place; zoom: number; pitch: number; bearing: number }): number {
    const { map } = this;
    const duration = flightTime(map.getCenter(), camera.center);
    map.flyTo({ ...camera, duration, easing: t => (1 - Math.cos(Math.PI * t)) / 2 });
    this.landing = {
      place: camera.center,
      finestPhotos: preload(map, this.imagery, camera.center, camera.zoom),
      cruisingZoom: Math.max(map.getZoom(), camera.zoom) - COARSER,
      isCruising: false
    };
    map.once('moveend', () => (this.landing = undefined));
    this.arrival = map.once('moveend');
    return duration;
  }

  private finestPhotos(): number {
    const { landing } = this;
    if (!landing) {
      return Infinity;
    }
    landing.isCruising ||= this.map.getZoom() <= landing.cruisingZoom;
    return landing.isCruising ? landing.finestPhotos : Infinity;
  }

  private shade(): void {
    const shown = this.shading && !this.looking;
    showLight(this.map, shown);
    this.models.shade(shown ? (this.lit?.hiddenMonuments ?? []) : []);
  }

  private setLooking(looking: boolean): void {
    if (looking !== this.looking) {
      this.inset?.dispose();
      this.inset = looking ? this.openInset() : undefined;
      this.horizon?.dispose();
      this.horizon = this.inset && new Horizon(this.view, this.inset.node, this.people, place => this.look(place));
      this.horizon?.show(this.place, this.seen);
      showNames(this.map, !looking);
    }
    this.looking = looking;
    this.models.year.isInSky = looking;
    this.shade();
    this.held.clear();
    this.walking = false;
    const handlers = [
      this.map.dragPan, this.map.dragRotate, this.map.scrollZoom, this.map.doubleClickZoom,
      this.map.touchZoomRotate, this.map.touchPitch, this.map.keyboard, this.map.boxZoom
    ];
    handlers.forEach(handler => (looking ? handler.disable() : handler.enable()));
    this.map.setMaxPitch(looking ? 179 : this.maxPitch);
    this.map.setVerticalFieldOfView(this.fieldOfView);
    const container = this.map.getContainer();
    container.classList.toggle('jp-Jupytour-looking', looking);
    // In a notebook, running a cell moves on to the next one, and the keyboard stays there.
    if (looking && (!container.closest('.jp-OutputArea') || container.contains(document.activeElement))) {
      this.map.getCanvas().focus();
    }
    this.events.look(looking);
  }

  private openInset(): Inset {
    const inset = new Inset(this.map, this.place, this.heading.bearing, () => this.leaveLook());
    inset.show(this.inSight);
    if (this.lit) {
      inset.light(this.lit);
    }
    return inset;
  }

  private move(place: Place, height: number, roof: number): void {
    const { altitude } = this.eye();
    Object.assign(this, { place, height, roof });
    if (this.lift > EYE) {
      this.lift = Math.max(MIN_LIFT, this.lift + altitude - this.eye().altitude);
    }
  }

  private moveMe(): void {
    this.people.me.moveTo({ ...this.place, roof: this.roof, lift: this.lift });
    this.inset?.moveTo(this.place);
  }

  private face(target: Spot): void {
    const { ground = this.map.queryTerrainElevation(target) ?? this.height, roof = 0, lift = EYE } = target;
    const rise = ground + roof + lift - this.eye().altitude;
    const tilt = Math.atan2(rise, groundDistance(this.place, target));
    this.turn(bearingTo(this.place, target), 90 + (tilt * 180) / Math.PI);
  }

  private turn(bearing: number, pitch: number): void {
    this.heading = { bearing, pitch };
    this.people.face(bearing);
    this.inset?.face(bearing);
    this.events.turn();
  }

  private aim(): void {
    this.flight++;
    this.put(this.eye());
  }

  private eye(): Camera {
    const ground = Math.max(this.height, this.map.queryTerrainElevation(this.place) ?? 0);
    const altitude = ground + this.roof + this.lift + CAMERA_LIFT;
    return { place: this.place, altitude, zoom: LOOK_ZOOM, ...this.heading };
  }

  private camera(): Camera {
    const { map } = this;
    const view = { zoom: map.getZoom(), pitch: map.getPitch() };
    return this.overview(map.getCenter(), view, map.getBearing(), map.getCenterElevation());
  }

  private roofAt(clicked: LngLat, building: MapGeoJSONFeature): Place {
    const camera = this.camera();
    const ground = this.map.queryTerrainElevation(clicked) ?? 0;
    const behind = project(clicked);
    const above = project(camera.place);
    const roof = building.properties.render_height / (camera.altitude - ground);
    const steps = 50;
    for (let step = steps; step > 0; step--) {
      const t = (roof * step) / steps;
      const place = unproject({
        x: behind.x + (above.x - behind.x) * t,
        y: behind.y + (above.y - behind.y) * t
      });
      if (isInside(building, place)) {
        return place;
      }
    }
    return clicked;
  }

  private overview(
    centre: Place,
    { zoom, pitch }: typeof OVERVIEW,
    bearing: number,
    ground = this.map.queryTerrainElevation(centre) ?? this.height
  ): Camera {
    const metres = this.distance(centre, zoom);
    const tilt = (pitch * Math.PI) / 180;
    return {
      place: moved(centre, bearing + 180, metres * Math.sin(tilt)),
      altitude: ground + metres * Math.cos(tilt),
      bearing,
      pitch,
      zoom
    };
  }

  private distance({ lat }: Place, zoom: number): number {
    const fov = (this.map.getVerticalFieldOfView() * Math.PI) / 180;
    const pixels = this.map.getContainer().clientHeight / 2 / Math.tan(fov / 2);
    return pixels * metresPerPixelAt(lat, zoom);
  }

  private put({ place, altitude, bearing, zoom, ...camera }: Camera): void {
    const metres = this.distance(place, zoom);
    const pitch = Math.abs(camera.pitch - HORIZON) < 0.01 ? BESIDE_HORIZON : camera.pitch;
    const tilt = (pitch * Math.PI) / 180;
    this.map.jumpTo({
      center: moved(place, bearing, metres * Math.sin(tilt)),
      elevation: altitude - metres * Math.cos(tilt),
      zoom,
      bearing,
      pitch
    });
  }

  private fly(from: Camera, target: () => Camera, time = FLIGHT): Promise<boolean> {
    const flight = ++this.flight;
    this.flying = flight;
    const duration = isStill() ? 0 : time;
    const start = project(from.place);
    const began = performance.now();
    return new Promise(resolve => {
      const step = (now: number) => {
        if (flight !== this.flight) {
          resolve(false);
          return;
        }
        const t = duration ? Math.min(1, Math.max(0, (now - began) / duration)) : 1;
        const eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
        const mix = (a: number, b: number) => a + (b - a) * eased;
        const to = target();
        const end = project(to.place);
        const turn = ((to.bearing - from.bearing + 540) % 360) - 180;
        this.put({
          place: unproject({ x: mix(start.x, end.x), y: mix(start.y, end.y) }),
          altitude: mix(from.altitude, to.altitude),
          bearing: from.bearing + turn * eased,
          pitch: mix(from.pitch, to.pitch),
          zoom: mix(from.zoom, to.zoom)
        });
        if (t < 1) {
          requestAnimationFrame(step);
        } else {
          this.flying = 0;
          resolve(true);
        }
      };
      step(began);
    });
  }

  private turnWithCone(): void {
    const { me } = this.people;
    const cone = me.element.querySelector<HTMLElement>('.jp-Jupytour-cone')!;
    const angle = ({ clientX, clientY }: PointerEvent) => {
      const { x, y, width, height } = me.element.getBoundingClientRect();
      const ahead = (y + height / 2 - clientY) / Math.cos((this.people.tilt * Math.PI) / 180);
      return (Math.atan2(clientX - x - width / 2, ahead) * 180) / Math.PI;
    };
    cone.addEventListener('pointerdown', down => {
      down.stopPropagation();
      cone.setPointerCapture(down.pointerId);
      const grabbed = this.heading.bearing - angle(down);
      const move = (event: PointerEvent) => this.turn(grabbed + angle(event), LEVEL);
      cone.addEventListener('pointermove', move);
      cone.addEventListener(
        'lostpointercapture',
        () => cone.removeEventListener('pointermove', move),
        { once: true }
      );
    });
  }

  private lookWithPointer(): void {
    const canvas = this.map.getCanvasContainer();
    let last = 0;
    let across = 0;
    let down = 0;
    const turnBy = (bearing: number, pitch: number) => {
      this.turn(this.heading.bearing + bearing, Math.min(130, Math.max(40, this.heading.pitch + pitch)));
      this.aim();
    };
    const look = (event: PointerEvent) => {
      if (!this.looking || event.buttons !== 1) {
        return;
      }
      const speed = this.map.getVerticalFieldOfView() / this.fieldOfView;
      const bearing = -event.movementX * 0.15 * speed;
      const pitch = event.movementY * 0.1 * speed;
      const time = Math.max(1, event.timeStamp - last);
      last = event.timeStamp;
      across += (bearing / time - across) / 3;
      down += (pitch / time - down) / 3;
      turnBy(bearing, pitch);
      this.events.lookAround();
    };
    const letGo = (event: PointerEvent) => {
      if (!this.looking || isStill() || event.timeStamp - last > SPIN.held) {
        return;
      }
      let before = performance.now();
      let { flight } = this;
      const coast = (now: number) => {
        if (flight !== this.flight || Math.hypot(across, down) < SPIN.slowest) {
          return;
        }
        const time = Math.min(50, now - before);
        before = now;
        turnBy(across * time, down * time);
        ({ flight } = this);
        across *= Math.exp(-time / SPIN.fades);
        down *= Math.exp(-time / SPIN.fades);
        requestAnimationFrame(coast);
      };
      requestAnimationFrame(coast);
    };
    const zoom = (event: WheelEvent) => {
      if (this.looking) {
        event.preventDefault();
        const field = this.map.getVerticalFieldOfView() * Math.exp(event.deltaY / 1000);
        this.map.setVerticalFieldOfView(Math.min(WIDEST, Math.max(NARROWEST, field)));
        this.aim();
      }
    };
    canvas.addEventListener('pointerdown', () => (across = down = 0), { signal: this.disposed.signal });
    canvas.addEventListener('pointermove', look, { signal: this.disposed.signal });
    canvas.addEventListener('pointerup', letGo, { signal: this.disposed.signal });
    canvas.addEventListener('wheel', zoom, { signal: this.disposed.signal, passive: false });
  }

  private stepWithKeys(): void {
    const container = this.map.getContainer();
    const press = (event: KeyboardEvent) => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      const isTaken = event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || container.querySelector(':popover-open');
      if (!by || isTaken || this.looking || !this.events.isTouring()) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        this.events.step(by);
      }
    };
    // The map moves with the same keys, so this has to come first.
    container.addEventListener('keydown', press, { signal: this.disposed.signal, capture: true });
  }

  private walkWithKeys(): void {
    const turns: Record<string, number> = {
      ArrowUp: 0, KeyW: 0, ArrowRight: 90, KeyD: 90, ArrowDown: 180, KeyS: 180, ArrowLeft: 270, KeyA: 270
    };
    let last = 0;
    let stepping = false;
    let east = 0;
    let north = 0;
    const step = (now: number) => {
      if (!this.walking || (!this.held.size && Math.hypot(east, north) < STANDSTILL)) {
        this.walking = stepping = false;
        this.events.stand({ ...this.place, lift: this.lift });
        return;
      }
      const seconds = Math.min(0.1, (now - last) / 1000);
      const speed = (WALKING_SPEED + this.lift / 4) * (this.running ? RUNNING : 1);
      const change = isStill() ? 1 : 1 - Math.exp(-EASING * seconds);
      last = now;
      east -= east * change;
      north -= north * change;
      for (const key of this.held) {
        const side = ((this.heading.bearing + turns[key]) * Math.PI) / 180;
        east += speed * Math.sin(side) * change;
        north += speed * Math.cos(side) * change;
      }
      const place = moved(moved(this.place, 90, east * seconds), 0, north * seconds);
      const roof = this.roof + (this.roofBelow - this.roof) * Math.min(1, CLIMB * seconds);
      this.move(place, this.map.queryTerrainElevation(place) ?? this.height, roof);
      this.moveMe();
      this.aim();
      this.events.drag(this.place);
      requestAnimationFrame(step);
    };
    const { signal } = this.disposed;
    const container = this.map.getContainer();
    const press = (event: KeyboardEvent) => {
      const inMenu = container.querySelector(':popover-open');
      const isSliding = event.target instanceof HTMLInputElement && event.key.startsWith('Arrow');
      if (!this.looking || event.metaKey || event.ctrlKey || inMenu || isSliding) {
        return;
      }
      if (event.key === 'Escape') {
        event.stopPropagation();
        this.leaveLook();
        return;
      }
      this.running = event.shiftKey;
      if (!(event.code in turns)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.held.add(event.code);
      this.walking = true;
      if (!stepping) {
        stepping = true;
        east = north = 0;
        last = performance.now();
        requestAnimationFrame(step);
      }
    };
    container.addEventListener('keydown', press, { signal });
    const release = (event: KeyboardEvent) => {
      this.held.delete(event.code);
      this.running = event.shiftKey;
    };
    window.addEventListener('keyup', release, { signal });
    window.addEventListener('blur', () => this.held.clear(), { signal });
  }

  private readonly isBehind = (target: Place): boolean => {
    const turn = bearingTo(this.place, target) - this.map.getBearing();
    return this.looking && Math.cos((turn * Math.PI) / 180) < 0;
  };
}
