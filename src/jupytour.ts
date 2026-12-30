import type { IJupyterGISModel, IStorySegmentLayer } from '@jupytergis/schema';
import { Clipboard } from '@jupyterlab/apputils';
import type { IRenderMimeRegistry } from '@jupyterlab/rendermime';
import type { ServerConnection } from '@jupyterlab/services';
import type { CameraOptions, Map as MapLibre } from 'maplibre-gl';

import { BUILT_RANGE } from './buildings';
import { Compass } from './compass';
import { Connection } from './connection';
import { showCredits } from './credits';
import { Daylight } from './daylight';
import { edit } from './editor';
import { Heights } from './heights';
import { climbFor, highlightsAround, highlightsAt, type Climb, type Highlight, type Stop } from './highlights';
import { away } from './horizon';
import type { Footing, LightRequest, LightResult, LoadRequest } from './light.worker';
import { Menus } from './menus';
import { Message } from './message';
import { monumentOf } from './monuments';
import { KEEPS_PLACES, PARIS, isSame, isTour, nearestDestination, savePlaces, savedPlaces, type Destination } from './places';
import { element } from './pin';
import { hidePosition } from './privacy';
import type { FromServer, Person } from './protocol';
import { isStill, Scene } from './scene';
import { hasImagery, type Imagery } from './scenery';
import { linkTo, takeSharedView } from './share';
import { EYE, MAX_LATITUDE, RANGE, bearing, groundDistance, keyOf, metresPerPixel, moved, ZOOM, type Place } from './terrain';
import { stayAboveToasts } from './toasts';
import { Tour } from './tour';
import { Tray, type Empty } from './tray';
import type { Spot } from './view';

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const SLOW = 700;
const TURN_INTERVAL = 100;
const CLOSE_ZOOM = 8;
const RESUME_ZOOM = 14;
const SETTLE = 400;
const NEAREST = 4000;
const WIDER = 4;
const FARTHEST = 200_000;
const MANY = 40;
const READING = 6000;
const FIRST_SENTENCE = /^.{20,}?[.!?](?=\s|$)/;
const NEARBY = 3000;
const BESIDE = 50;
const CHECKED = 29_000;
const FACE_FROM = 300;
const FACE_WITHIN = 12_000;
const WORLD_ZOOM = 2;
const LEARNED = 'jupytour:learned';
const SHARP = 1;
const MOVING = 3;

type Standing = Place & { name: string | null; bearing?: number };
type Start = Standing & { zoom: number; climb?: Climb; lift?: number; pitch?: number; hour?: number };
type Asked = Omit<LightRequest, 'id' | 'lift' | 'bearing' | 'targets'> & { name: string | null };

export interface JupytourOptions {
  map: MapLibre;
  model: IJupyterGISModel;
  path: string;
  rendermime: IRenderMimeRegistry;
  serverSettings: ServerConnection.ISettings;
  imagery: Imagery;
  resume: boolean;
  inView: boolean;
  isReading: boolean;
  inNotebook: boolean;
  toggleJupyter?(): void;
  touring(): void;
  stopped(): void;
}

export class Jupytour {
  private readonly worker = new Worker(new URL('./light.worker.js', import.meta.url), {
    type: 'module'
  });
  private readonly map: MapLibre;
  private readonly camera: CameraOptions;
  private readonly listeners: { unsubscribe(): void }[];
  private readonly model: IJupyterGISModel;
  private readonly showPosition: () => void;
  private readonly showPanels: () => void;
  private readonly stopped: () => void;
  private readonly inNotebook: boolean;
  private readonly story: number;
  private segment?: string;
  private readonly storageKey: string;
  readonly menus: Menus;
  private readonly heights: Heights;
  private readonly daylight: Daylight;
  private readonly tray: Tray;
  private readonly controls = element('controls');
  private readonly message = new Message(this.controls);
  private readonly hideCredits: () => void;
  private readonly scene: Scene;
  private readonly connection: Connection;
  private readonly tour: Tour;
  private place: Place;
  private placeName: string | null;
  private going: Spot & { bearing?: number };
  private people: Person[] = [];
  private asked: Asked | null = null;
  private answering: Asked;
  private highlights: Highlight[] = [];
  private empty: Empty = 'loading';
  private inSight = new Map<string, Spot | undefined>();
  private hasBuildings = false;
  private isEmpty = false;
  private answered?: Place;
  private area?: { centre: Place; radius: number };
  private arriving = false;
  private lookNext = false;
  private facing?: number;
  private settling = 0;
  private working = false;
  private posted = 0;
  private slow = 0;
  private turning = 0;
  private isTitled = false;
  private fading = 0;
  private readonly title = element('title');

  constructor(options: JupytourOptions) {
    const { map, model, path, rendermime, serverSettings, imagery, resume, inView, isReading, inNotebook, toggleJupyter, touring, stopped } = options;
    this.map = map;
    this.model = model;
    this.camera = {
      center: map.getCenter(),
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch()
    };
    this.listeners = [
      map.on('remove', () => this.dispose()),
      map.on('movestart', () => clearTimeout(this.settling)),
      map.on('moveend', () => {
        clearTimeout(this.settling);
        this.settling = window.setTimeout(() => void this.findHighlights(), SETTLE);
      })
    ];
    this.showPosition = hidePosition(model);
    const { leftPanelOpen = true, rightPanelOpen = true } = model.getUIState();
    model.setUIState({ leftPanelOpen: false, rightPanelOpen: false });
    this.showPanels = () => model.setUIState({ leftPanelOpen, rightPanelOpen });
    this.stopped = stopped;
    this.story = isReading || !isTour(model) ? this.storyIndex() : -1;
    this.controls.classList.toggle('jp-mod-story', isReading);
    this.inNotebook = inNotebook;
    this.storageKey = `jupytour:${path}`;
    const isNew = !localStorage.getItem(this.storageKey);
    const start = this.start(resume, inView);
    this.place = this.going = start;
    this.placeName = start.name;

    const bar = element('bar');
    this.controls.append(this.title);
    const compass = new Compass(this.controls, {
      faceNorth: () => void this.scene.faceNorth(),
      flatten: flat => void this.scene.flatten(flat)
    });
    this.controls.append(bar);
    map.getContainer().append(this.controls);
    this.listeners.push(stayAboveToasts(this.controls));
    this.heights = new Heights(bar, {
      climb: climb => void this.standAt({ ...this.going, lift: EYE }, this.placeName, climb),
      raise: (lift, moving) => {
        this.scene.raise(lift, moving);
        this.light({ place: this.place, name: this.placeName, cell: moving ? MOVING : SHARP });
      }
    });
    this.tray = new Tray(bar, {
      look: () => this.look(),
      tour: () => this.startTour(),
      visit: (stop, isMine) => this.visit(stop, isMine),
      save: stop => this.toggleSaved(stop),
      move: (stop, position) => this.put(stop, position),
      editPlace: stop => void this.editPlace(stop)
    });
    this.tray.hint = !localStorage.getItem(LEARNED);
    this.menus = new Menus(this.controls, {
      goTo: destination => this.goTo(destination),
      lookAt: id => this.scene.look(this.people.find(person => person.id === id)),
      send: (type, text) => this.send(type, text),
      share: () => this.share(),
      showSatellite: shown => (this.scene.satellite = shown),
      showSight: shown => (this.scene.shaded = shown),
      showEntrance: entrance => (this.scene.entrance = entrance),
      showTitles: shown => {
        this.isTitled = shown;
        this.showTitle();
      },
      toggleJupyter
    });
    const showBearing = () => (compass.bearing = map.getBearing());
    showBearing();
    this.listeners.push(map.on('rotate', showBearing));

    const satellite = !hasImagery(map);
    this.scene = new Scene(map, start, imagery, {
      canStand: () => model.currentMode === 'panning',
      isGlobe: () => model.getUIState().mapView === 'globe',
      isTouring: () => this.tour.isOpen,
      step: by => this.step(by),
      stand: (target, name = null, climb) => {
        if (!isReading) {
          this.tour.pause();
        }
        void this.standAt(target, name, climb);
      },
      open: (place, name) => void this.openAt(place, name),
      drag: target => {
        this.lookNext = false;
        this.light({ place: target, name: null, cell: MOVING });
      },
      turn: () => {
        this.turning ||= window.setTimeout(() => {
          this.turning = 0;
          this.stand();
        }, TURN_INTERVAL);
      },
      removeNote: id => void this.connection.send({ type: 'remove', id }),
      arrive: stop => {
        if (stop === this.tour.stop) {
          this.showTitle();
        }
      },
      leave: isReading ? () => this.stop() : undefined,
      look: looking => {
        this.lookNext &&= looking;
        this.tray.looking = looking;
        this.tour.looking = looking;
      },
      lookAround: () => {
        if (!localStorage.getItem(LEARNED)) {
          localStorage.setItem(LEARNED, 'yes');
          this.tray.hint = false;
          if (matchMedia('(hover: hover)').matches) {
            this.message.show('Scroll to zoom in, and walk with W A S D or the arrow keys. Hold Shift to run.');
          }
        }
      }
    });
    this.daylight = new Daylight(this.heights.node, sun => (this.scene.sun = sun), start.hour);
    this.daylight.moveTo(start);
    this.tour = new Tour(bar, rendermime, isReading, {
      opened: touring,
      visit: (stop, stops, standing) => {
        this.lookNext = false;
        this.segment = stop.segment;
        this.hideTitle();
        this.tour.looking = this.scene.isLooking;
        this.tray.mark(stop, stops);
        this.scene.visit(stop, standing ? () => this.lookFrom(stop) : undefined);
        this.prepare(stop);
        this.daylight.moveTo(stop);
        this.menus.showPlace(stop);
        this.answer(stop);
        this.daylight.follow(stop.hour);
        if (stops.some(other => this.isInRange(other) && !this.inSight.has(keyOf(other)))) {
          this.relight();
        }
      },
      ended: () => {
        this.hideTitle();
        if (isReading) {
          this.stop();
        }
      },
      unfolded: () => {
        this.hideTitle();
        this.tray.showCurrent();
      },
      look: stop => (isReading ? this.stop() : this.lookFrom(stop)),
      goTo: destination => this.goTo(destination),
      closed: () => {
        this.hideTitle();
        this.daylight.follow();
        this.tray.mark();
        this.tray.paused = this.tour.isPaused;
        void this.findHighlights();
      }
    });
    this.hideCredits = showCredits(this.controls, map);
    this.scene.satellite = this.menus.satellite = satellite;
    this.scene.entrance = this.menus.entrance = isStill() ? 'none' : 'rise';
    model.sharedMetadataChanged.connect(this.showSaved, this);
    model.sharedLayersChanged.connect(this.showSaved, this);
    model.sharedModel.storyMapsChanged.connect(this.showSaved, this);
    this.tray.isMine = this.story >= 0 || this.saved().length > 1;
    this.showSaved();
    this.connection = new Connection(
      serverSettings,
      path,
      message => this.receive(message),
      online => {
        this.tray.online = online;
        this.menus.company.show();
      }
    );
    this.worker.onmessage = ({ data }: MessageEvent<LightResult>) => this.lit(data);
    this.scene.travel(start, start.zoom);
    void this.standAt(start, start.name, start.climb);
    if (start.pitch !== undefined) {
      this.scene.look(undefined, 0, start.pitch);
    }
    if (this.story >= 0) {
      this.tour.open(this.saved, this.story, isReading);
    } else if (isNew && inView) {
      this.tray.welcome();
    } else if (isNew && this.camera.zoom! < CLOSE_ZOOM) {
      this.message.show('Your map was zoomed out, so this starts at a famous place. To stand on your own map, zoom in first.');
    }
  }

  stop(): void {
    const { model, segment } = this;
    const layer = segment && model.getLayer(segment);
    this.scene.restoreMap();
    this.dispose();
    this.map.jumpTo(this.camera);
    if (layer) {
      const { longitude: lng, latitude: lat, zoom, bearing = 0 } = layer.parameters as IStorySegmentLayer;
      this.map.jumpTo({ center: { lng, lat }, zoom, bearing });
      const index = model.getSelectedStory().story!.storySegments!.indexOf(segment);
      const row = this.map.getContainer().querySelector(`.jgis-story-virtualizer-scroll [data-index="${index}"]`);
      // In a scrolling story, the scroll position decides which stop is the current one.
      if (row) {
        row.scrollIntoView();
      } else {
        model.setCurrentSegmentIndex(index);
      }
    }
  }

  private storyIndex(): number {
    const segment = this.model.getSelectedStorySegmentId();
    return this.saved().findIndex(stop => stop.segment && stop.segment === segment);
  }

  private dispose(): void {
    clearTimeout(this.slow);
    clearTimeout(this.turning);
    clearTimeout(this.settling);
    clearTimeout(this.fading);
    this.listeners.forEach(listener => listener.unsubscribe());
    this.model.sharedMetadataChanged.disconnect(this.showSaved, this);
    this.model.sharedLayersChanged.disconnect(this.showSaved, this);
    this.model.sharedModel.storyMapsChanged.disconnect(this.showSaved, this);
    this.tour.dispose();
    this.daylight.dispose();
    this.hideCredits();
    this.controls.remove();
    this.worker.terminate();
    this.connection.close();
    this.scene.dispose();
    this.showPosition();
    this.showPanels();
    this.stopped();
  }

  private start(resume: boolean, inView: boolean): Start {
    const shared = inView && takeSharedView();
    if (shared) {
      return { ...shared, name: null, zoom: RESUME_ZOOM };
    }
    const stop = this.saved()[this.story];
    if (stop) {
      return { ...stop, zoom: stop.zoom ?? RESUME_ZOOM, climb: climbFor(stop) };
    }
    const zoom = this.map.getZoom();
    const { lng, lat } = this.map.getCenter();
    const saved = localStorage.getItem(this.storageKey);
    if (saved && (resume || zoom < CLOSE_ZOOM)) {
      return { zoom: zoom < CLOSE_ZOOM ? RESUME_ZOOM : zoom, ...JSON.parse(saved) };
    }
    const [first] = this.saved();
    const metres = first && groundDistance({ lng, lat }, first);
    if (resume && first && (metres > RANGE || metres < 1)) {
      return { ...first, zoom: RESUME_ZOOM, climb: climbFor(first) };
    }
    return zoom < WORLD_ZOOM ? PARIS
      : zoom < CLOSE_ZOOM ? nearestDestination({ lng, lat })
      : {
          lng,
          lat,
          zoom,
          name: null,
          bearing: inView ? this.map.getBearing() : undefined,
          climb: resume ? undefined : 'roof'
        };
  }

  private async standAt(
    place: Spot & { bearing?: number },
    known: string | null,
    climb?: Climb
  ): Promise<void> {
    if (groundDistance(this.place, place) > RANGE) {
      this.area = undefined;
      this.empty = 'loading';
      this.highlights = [];
      this.listHighlights();
    }
    this.arriving = true;
    this.facing = place.bearing;
    this.going = place;
    this.scene.raise(place.lift ?? EYE, false);
    this.tray.hideHeight();
    const name = known ?? (await highlightsAt(place))[0]?.name ?? null;
    if (this.going !== place) {
      return;
    }
    this.working = false;
    this.light({ place, name, climb, cell: SHARP });
  }

  private goTo(destination: Destination, climb?: Climb): void {
    this.tour.end();
    void highlightsAt(destination);
    this.scene.travel({ bearing: 0, ...destination }, destination.zoom, true);
    void this.standAt(destination, destination.name, climb);
  }

  private share(): void {
    const { bearing, lift, pitch } = this.scene;
    Clipboard.copyToSystem(linkTo({ ...this.place, lift, bearing, pitch, hour: this.daylight.hour }));
    this.message.show('Link copied. It opens this view in the online demo.');
  }

  private look(): void {
    if (this.scene.isLooking) {
      this.scene.leaveLook();
    } else if (this.arriving) {
      this.lookNext = true;
      if (this.scene.isAt(this.place)) {
        this.scene.look();
      }
    } else if (!this.scene.isInPicture(this.place)) {
      this.lookNext = true;
      void this.standAt(this.map.getCenter().wrap(), null, 'roof');
    } else {
      this.scene.look(this.bestView());
    }
  }

  private startTour(): void {
    const { highlights } = this;
    this.tour.open(this.tray.isMine ? this.saved : () => highlights);
  }

  private lookFrom(stop: Stop): void {
    if (this.scene.isLooking) {
      this.scene.leaveLook();
      return;
    }
    this.lookNext = true;
    void this.standAt(stop, stop.name, climbFor(stop));
  }

  private bestView(): Place | undefined {
    if (this.facing !== undefined) {
      return moved(this.place, this.facing, FACE_WITHIN);
    }
    return this.highlights.find(highlight => {
      const distance = groundDistance(this.place, highlight);
      return distance > FACE_FROM && distance < FACE_WITHIN;
    });
  }

  private hideTitle(): void {
    clearTimeout(this.fading);
    this.title.classList.remove('jp-mod-shown');
    this.scene.year = undefined;
  }

  private showTitle(): void {
    const { stop, isTouring, panel } = this.tour;
    this.hideTitle();
    if (!this.isTitled || !stop || !isTouring || panel) {
      return;
    }
    const name = document.createElement('h2');
    const line = document.createElement('p');
    name.textContent = stop.name;
    line.textContent = stop.text?.match(FIRST_SENTENCE)?.[0] ?? stop.text ?? '';
    this.title.replaceChildren(name, line);
    this.title.classList.add('jp-mod-shown');
    this.scene.year = stop.year ?? monumentOf(stop)?.year;
    this.fading = window.setTimeout(() => this.hideTitle(), READING);
  }

  private visit(stop: Stop, isMine: boolean): void {
    if (this.tour.goTo(stop)) {
      return;
    }
    const saved = this.saved();
    const index = saved.findIndex(place => isSame(place, stop));
    if (isMine) {
      this.tour.open(this.saved, index);
    } else {
      this.tour.open(() => [saved[index] ?? stop]);
    }
  }

  private step(by: number): void {
    const { stop, stops } = this.tour;
    if (stops.length > 1) {
      this.tour.move(by);
      return;
    }
    const index = this.highlights.findIndex(highlight => isSame(highlight, stop!));
    const next = this.highlights[index + by];
    if (next) {
      this.visit(next, false);
    }
  }

  private async openAt(place: Place, name: string): Promise<void> {
    const near = await highlightsAt(place);
    const stop = near.find(highlight => highlight.name === name) ?? near[0];
    this.tour.open(() => [stop ?? { ...place, name, kind: 'Monument' }]);
  }

  private async findHighlights(): Promise<void> {
    const { isLooking } = this.scene;
    if (this.tour.isOpen && !isLooking) {
      return;
    }
    const zoom = this.map.getZoom();
    const centre = isLooking ? this.place : this.map.getCenter().wrap();
    const metres = metresPerPixel(centre.lat) * 2 ** (ZOOM - zoom);
    const { clientWidth, clientHeight } = this.map.getContainer();
    const radius = Math.max(NEAREST, clientWidth * metres, clientHeight * metres);
    if (radius > FARTHEST) {
      this.area = undefined;
      this.empty = 'far';
      this.highlights = [];
      this.listHighlights();
      return;
    }
    if (!isLooking && !this.scene.isInPicture(this.place)) {
      void this.standAt(centre, null, 'roof');
    }
    const { area } = this;
    if (area && radius * 6 > area.radius && groundDistance(area.centre, centre) + radius < area.radius * 1.2) {
      return;
    }
    this.area = { centre, radius: isLooking ? radius * WIDER : radius };
    const found = await highlightsAround(centre, this.area.radius).catch(error => console.error(error));
    if (this.area?.centre !== centre) {
      return;
    }
    if (!found) {
      this.area = undefined;
      this.empty = 'failed';
      this.listHighlights();
      return;
    }
    this.empty = 'none';
    this.highlights = found.slice(0, MANY);
    this.listHighlights();
    this.showPlace();
    this.relight();
  }

  private relight(): void {
    if (!this.asked) {
      const climb = this.arriving ? this.answering?.climb : undefined;
      this.light({ place: this.place, name: this.placeName, climb, cell: SHARP });
    }
  }

  private isInRange(stop: Stop): boolean {
    return groundDistance(this.place, stop) < CHECKED;
  }

  private answer(stop: Stop): void {
    const metres = groundDistance(this.place, stop);
    if (stop.name === this.placeName || metres < BESIDE || !this.isInRange(stop)) {
      this.tour.answer('');
      return;
    }
    const key = keyOf(stop);
    const isKnown = this.answered === this.place && this.inSight.has(key);
    const seen = !!this.inSight.get(key);
    const answer =
      !isKnown || (seen && !this.hasBuildings) ? []
      : seen ? [`Yes, ${away(metres)} away.`, `Trees${metres > BUILT_RANGE ? ' and far buildings' : ''} are not counted.`]
      : ['No.', 'Land or buildings are in the way.'];
    const height = this.scene.lift > EYE ? `${Math.round(this.scene.lift)} m above ` : '';
    this.tour.answer(`Can you see it from ${height}${this.placeName ?? 'where you stand'}?`, ...answer);
  }

  private listHighlights(): void {
    this.scene.showHighlights(this.highlights);
    this.scene.showSeen(
      this.highlights.flatMap(stop => {
        const spot = this.inSight.get(keyOf(stop));
        return spot ? [{ ...stop, ...spot }] : [];
      })
    );
    this.tray.showHighlights(
      this.highlights.map(stop => ({ ...stop, inSight: !!this.inSight.get(keyOf(stop)) })),
      this.empty
    );
  }

  private readonly saved = (): Stop[] => savedPlaces(this.model);

  private showSaved(): void {
    const stops = this.saved();
    this.tray.showMine(stops);
    this.tour.refresh();
    if (this.tour.stop) {
      this.tray.mark(this.tour.stop, this.tour.stops);
    }
    const [first] = stops;
    // In a notebook, the stops of an open tour can come from the next cell.
    if (this.inNotebook && this.isEmpty && first && groundDistance(this.place, first) > RANGE) {
      this.goTo({ ...first, zoom: RESUME_ZOOM }, climbFor(first));
      this.lookNext = true;
    }
    this.isEmpty = !first;
  }

  private toggleSaved({ name, kind, title, lng, lat }: Stop): void {
    const places = savedPlaces(this.model);
    const stop = { name, kind, title, lng, lat };
    const index = places.findIndex(place => isSame(place, stop));
    if (index < 0) {
      savePlaces(this.model, [...places, stop]);
      this.warn();
      return;
    }
    const { segment } = places[index];
    const layer = segment && this.model.getLayer(segment);
    savePlaces(this.model, places.toSpliced(index, 1));
    this.message.show(`Removed ${name} from your tour.`, () => {
      this.put(places[index], index);
      if (layer) {
        this.model.sharedModel.updateLayer(segment, layer);
      }
    });
  }

  private async editPlace(stop?: Stop): Promise<void> {
    const { lng, lat } = this.place;
    const bearing = this.scene.isLooking ? Math.round(this.scene.bearing) : undefined;
    const { hour } = this.daylight;
    const spot = stop ?? { name: this.placeName ?? '', kind: 'My place', lng, lat, bearing, hour };
    const before = savedPlaces(this.model);
    const edited = await edit(
      stop ? 'Edit this stop' : 'Add this spot to your tour',
      spot,
      stop ? before.findIndex(place => isSame(place, stop)) : before.length,
      stop ? before.length : before.length + 1
    );
    if (edited) {
      const { position, ...changes } = edited;
      this.put(spot, position, { ...spot, ...changes });
      this.warn();
    }
  }

  private put(stop: Stop, position: number, changed = stop): void {
    const others = savedPlaces(this.model).filter(place => !isSame(place, stop));
    savePlaces(this.model, others.toSpliced(position, 0, changed));
  }

  private warn(): void {
    if (!KEEPS_PLACES) {
      this.message.show('Your tour will be gone when you close this page.');
    }
  }

  private light(request: Asked): void {
    if (Math.abs(request.place.lat) > MAX_LATITUDE) {
      this.message.show('That is too close to the pole. Pick somewhere further away.');
      return;
    }
    this.asked = request;
    this.place = request.place;
    this.placeName = request.name;
    this.showPlace();
    if (!this.working) {
      this.working = true;
      clearTimeout(this.slow);
      this.slow = window.setTimeout(() => {
        this.tray.loading = true;
        if (this.lookNext) {
          this.tour.wait();
        }
      }, SLOW);
      const targets = [...this.highlights, ...this.tour.stops].map(stop => ({ ...stop, climb: climbFor(stop) }));
      const { name: _, ...asked } = this.asked;
      this.answering = this.asked;
      const id = ++this.posted;
      const { bearing, lift } = this.scene;
      this.worker.postMessage({ id, ...asked, lift, bearing, targets } satisfies LightRequest);
      this.asked = null;
    }
  }

  private showPlace(): void {
    const distance = (highlight: Highlight) => groundDistance(this.place, highlight);
    const [nearest] = [...this.highlights].sort((a, b) => distance(a) - distance(b));
    const near = nearest && distance(nearest) < NEARBY ? `Near ${nearest.name}` : 'Open ground';
    this.tray.showPlace(this.placeName ?? near);
    this.menus.showPlace(this.tour.stop ?? this.place);
  }

  private standOn(footing: Footing): void {
    this.arriving = false;
    this.place = footing.place;
    this.placeName = this.answering.name;
    this.showPlace();
    this.tray.showHeight(footing.height + footing.roof);
    this.heights.show(footing, this.scene.lift);
    this.daylight.moveTo(this.tour.stop ?? this.place);
    this.stand();
    this.showPeople();
  }

  private lit(result: LightResult): void {
    if (result.id !== this.posted) {
      return;
    }
    if ('place' in result && !('near' in result)) {
      const isBetter = this.scene.isLooking && !!result.towards && groundDistance(this.place, result.place) > 1;
      this.facing = this.going.bearing ?? result.bearing ?? this.facing;
      this.standOn(result);
      this.scene.stand(result);
      if (isBetter || (this.lookNext && !this.asked)) {
        this.lookNext = false;
        this.scene.look(result.towards ?? this.bestView());
      }
      return;
    }
    this.working = false;
    clearTimeout(this.slow);
    this.tray.loading = false;
    if (this.asked) {
      this.light(this.asked);
    }
    if ('missing' in result) {
      this.arriving = false;
      this.lookNext = false;
      this.tour.looking = this.scene.isLooking;
      this.message.show(
        result.missing === 'terrain'
          ? 'The terrain here did not load. Check your internet and try again.'
          : 'The buildings here did not load, so you can see through them.'
      );
      return;
    }
    this.standOn(result);
    this.scene.light(result);
    this.inSight = result.inSight;
    this.hasBuildings = result.hasBuildings;
    this.answered = this.place;
    this.listHighlights();
    const { stop, next } = this.tour;
    if (stop) {
      this.answer(stop);
    }
    if (next && result.hasBuildings) {
      this.prepare(next);
    }
  }

  private prepare(stop: Stop): void {
    this.worker.postMessage({ soon: stop } satisfies LoadRequest);
  }

  private stand(): void {
    const { place: { lng, lat }, scene: { bearing, lift } } = this;
    const standing: Standing = { lng, lat, name: this.placeName, bearing: this.facing };
    localStorage.setItem(this.storageKey, JSON.stringify(standing));
    this.connection.send({ type: 'stand', lng, lat, bearing, lift });
  }

  private send(type: 'say' | 'leave', text: string): boolean {
    const { company } = this.menus;
    const sent = this.connection.send({ type, text });
    if (!sent) {
      company.log('You are offline, so nothing was sent.');
    } else if (type === 'leave') {
      company.log('You left a note here. Only places that can see this spot can read it.');
    }
    return sent;
  }

  private receive(message: FromServer): void {
    const { company } = this.menus;
    if (message.type === 'failed') {
      company.log(message.reason);
      return;
    }
    if (message.type === 'said') {
      company.log(message.text, message.name);
      if (message.heardBy === 0) {
        company.log('Nobody is in sight to hear that.');
      }
      this.scene.speak(message.heardBy === undefined ? message.id : null, message.text);
      return;
    }
    const { people, notes, hiddenPeople, hiddenNotes } = message.sight;
    const before = this.people;
    this.people = people;
    for (const person of people) {
      if (!before.some(({ id }) => id === person.id)) {
        company.logSighting(person.id, `${person.name} came into view, ${this.where(person)}.`);
      }
    }
    for (const person of before) {
      if (!people.some(({ id }) => id === person.id)) {
        company.logSighting(person.id, `${person.name} is out of sight.`);
      }
    }
    this.showPeople();
    company.showHidden(hiddenPeople, hiddenNotes, people.length);
    this.scene.showPeople(people);
    this.scene.showNotes(notes);
  }

  private showPeople(): void {
    this.menus.company.showPeople(
      this.people.map(person => ({ id: person.id, name: person.name, where: this.where(person) }))
    );
  }

  private where(person: Place): string {
    const metres = groundDistance(this.place, person);
    if (metres < BESIDE) {
      return 'next to you';
    }
    return `${(metres / 1000).toFixed(1)} km ${COMPASS[Math.round(bearing(this.place, person) / 45) % 8]}`;
  }
}
