import type { CustomLayerInterface, Map as MapLibre, Point } from 'maplibre-gl';
import {
  AmbientLight,
  Camera,
  DirectionalLight,
  type Light,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Raycaster,
  Scene,
  Vector3,
  WebGLRenderer,
  type MeshStandardMaterial
} from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import type { Downloads } from './downloads';
import type { Stop } from './highlights';
import { MONUMENTS, monumentOf, monumentsLoaded, type Monument } from './monuments';
import { towards, type Air, type Sun } from './sun';
import { EARTH_RADIUS, groundDistance, moved, project, WORLD, type Place } from './terrain';
import { Year } from './year';

const RANGE = 15_000;
const MIN_ZOOM = 12;
const HIDDEN = 0.35;
const CUTOUT = 0.3;
const RETRY = 10_000;
const LOWEST_SUN = 0.1;
export const ENTRANCE_TIME = 1000;

const overshoot = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
const bounce = (t: number) => Math.abs(Math.cos(1.5 * Math.PI * t)) * (1 - t) ** 3;

export const ENTRANCES = {
  none: { label: 'Always there', at: () => ({ wide: 1, tall: 1, lift: 0 }) },
  rise: { label: 'Rise from the ground', at: (t: number) => ({ wide: 1, tall: overshoot(t), lift: 0 }) },
  drop: { label: 'Drop from the sky', at: (t: number) => ({ wide: 1, tall: 1, lift: 3 * bounce(t) }) },
  pop: { label: 'Pop up', at: (t: number) => ({ wide: overshoot(t), tall: overshoot(t), lift: 0 }) }
};
export type Entrance = keyof typeof ENTRANCES;

interface Model {
  scene: Scene;
  sun: DirectionalLight;
  shade: Light[];
  materials: MeshLambertMaterial[];
  onScreen: Matrix4;
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

async function load(data: ArrayBuffer): Promise<Model> {
  const { scene: group } = await loader.parseAsync(data, '');
  const materials: MeshLambertMaterial[] = [];
  group.traverse(node => {
    if (node instanceof Mesh) {
      const { map, color, side, transparent, vertexColors }: MeshStandardMaterial = node.material;
      const material = new MeshLambertMaterial({ map, side, vertexColors });
      material.color.copy(color);
      material.alphaTest = transparent ? CUTOUT : 0;
      material.userData.color = color;
      node.material = material;
      materials.push(material);
    }
  });
  const sun = new DirectionalLight('#ffffff', 1.7);
  const sky = new DirectionalLight('#ffffff', 1.4);
  sky.position.set(1, 0.6, -0.5);
  const scene = new Scene();
  const ambient = new AmbientLight('#ffffff', 1.7);
  scene.add(group, sun, sky, ambient);
  return { scene, sun, shade: [sky, ambient], materials, onScreen: new Matrix4() };
}

export class Models {
  readonly layer: CustomLayerInterface = {
    id: 'jupytour-models',
    type: 'custom',
    renderingMode: '3d',
    onAdd: (map, gl) => {
      this.renderer = new WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl as WebGL2RenderingContext
      });
      this.renderer.autoClear = false;
      void monumentsLoaded.then(() => map.triggerRepaint());
    },
    onRemove: () => this.renderer.dispose(),
    render: (_, { defaultProjectionData }) => this.render(defaultProjectionData.fallbackMatrix)
  };
  readonly year: Year;
  private readonly map: MapLibre;
  private readonly downloads: Downloads;
  private readonly camera = new Camera();
  private readonly models = new Map<Monument, Model>();
  private readonly asked = new Set<Monument>();
  private renderer: WebGLRenderer;
  private hidden = new Set<string>();
  private style: Entrance = 'none';
  private readonly entering = new Map<Monument, { hasArrived: boolean; began?: number }>();
  private sun: Sun;
  private air: Air;

  constructor(map: MapLibre, downloads: Downloads) {
    this.map = map;
    this.year = new Year(map);
    this.downloads = downloads;
  }

  set entrance(entrance: Entrance) {
    this.style = entrance;
    this.near().forEach(monument => this.entering.set(monument, { hasArrived: true }));
    this.map.triggerRepaint();
  }

  // Hides the monument you go to until you arrive. Everything else stays where it is.
  goTo(stop: Stop): () => void {
    const monument = monumentOf(stop);
    if (!monument) {
      return () => {};
    }
    void this.load(monument);
    if (this.style === 'none') {
      return () => {};
    }
    const entrance = { hasArrived: false };
    this.entering.set(monument, entrance);
    return () => {
      entrance.hasArrived = true;
      this.map.triggerRepaint();
    };
  }

  shade(hidden: string[]): void {
    this.hidden = new Set(hidden);
    this.models.forEach(({ materials }, { name }) => {
      const light = this.hidden.has(name) ? HIDDEN : 1;
      materials.forEach(({ color, userData }) => color.copy(userData.color).multiplyScalar(light));
    });
    this.map.triggerRepaint();
  }

  light(sun: Sun, air: Air): void {
    this.sun = sun;
    this.air = air;
    const { x: east, y: north, z: up } = towards(sun);
    this.models.forEach(({ sun, shade }) => {
      sun.position.set(east, Math.max(LOWEST_SUN, up), -north);
      sun.color.copy(air.sun).convertSRGBToLinear();
      shade.forEach(({ color }) => color.copy(air.ground).convertSRGBToLinear());
    });
    this.map.triggerRepaint();
  }

  at({ x, y }: Point): { place: Place; name: string } | undefined {
    const { clientWidth, clientHeight } = this.map.getContainer();
    const hits = this.near().flatMap(monument => {
      const model = this.models.get(monument);
      if (!model) {
        return [];
      }
      const toModel = model.onScreen.clone().invert();
      const [from, to] = [-1, 1].map(depth =>
        new Vector3((x / clientWidth) * 2 - 1, 1 - (y / clientHeight) * 2, depth).applyMatrix4(toModel)
      );
      const [hit] = new Raycaster(from, to.sub(from).normalize()).intersectObject(model.scene);
      return hit ? [{ monument, hit }] : [];
    });
    const [nearest] = hits.sort((a, b) => a.hit.distance - b.hit.distance);
    if (!nearest) {
      return undefined;
    }
    const { monument, hit } = nearest;
    const place = moved(moved(monument, 90, hit.point.x), 180, hit.point.z);
    return { place, name: monument.name };
  }

  private near(): Monument[] {
    const centre = this.map.getCenter();
    return this.map.getZoom() < MIN_ZOOM
      ? []
      : MONUMENTS.filter(monument => groundDistance(centre, monument) < RANGE);
  }

  // The height map often includes the building itself, so its middle can be higher than the ground around it.
  private groundUnder(monument: Monument): number {
    const heightAt = (place: Place) => this.map.queryTerrainElevation(place) ?? 0;
    if (monument.followsLand) {
      return heightAt(monument);
    }
    const every = Math.ceil(monument.footprint.length / 8);
    const edges = monument.footprint
      .filter((_, i) => i % every === 0)
      .map(([east, north]) => heightAt(moved(moved(monument, 90, east), 0, north)))
      .sort((a, b) => a - b);
    return Math.min(heightAt(monument), edges[edges.length >> 1]);
  }

  private render(flat: ArrayLike<number>): void {
    this.year.render(this.renderer);
    const { lat } = this.map.getCenter();
    for (const monument of this.near()) {
      const model = this.models.get(monument);
      if (!model) {
        void this.load(monument);
        continue;
      }
      const { x, y } = project(monument);
      const across = 1 / (2 * Math.PI * EARTH_RADIUS * Math.cos((monument.lat * Math.PI) / 180));
      const up = 1 / (2 * Math.PI * EARTH_RADIUS * Math.cos((lat * Math.PI) / 180));
      const ground = this.groundUnder(monument);
      const put = (wide: number, tall: number, lift: number) =>
        model.onScreen
          .set(
            across * wide, 0, 0, x / WORLD,
            0, 0, across * wide, y / WORLD,
            0, up * tall, 0, (ground + lift * monument.height) * up,
            0, 0, 0, 1
          )
          .premultiply(new Matrix4().fromArray(flat));
      put(1, 1, 0);
      const entrance = this.entering.get(monument);
      if (entrance) {
        if (!entrance.hasArrived) {
          continue;
        }
        const now = performance.now();
        entrance.began ??= now;
        const progress = Math.min(1, (now - entrance.began) / ENTRANCE_TIME);
        const { wide, tall, lift } = ENTRANCES[this.style].at(progress);
        put(wide, tall, lift);
        if (progress === 1) {
          this.entering.delete(monument);
        }
        this.map.triggerRepaint();
      }
      this.camera.projectionMatrix.copy(model.onScreen);
      this.renderer.resetState();
      this.renderer.render(model.scene, this.camera);
    }
  }

  private async load(monument: Monument): Promise<void> {
    if (this.asked.has(monument)) {
      return;
    }
    this.asked.add(monument);
    try {
      this.models.set(monument, await load(await this.downloads.get(monument.model, project(monument))));
    } catch (error) {
      console.error(error);
      setTimeout(() => this.asked.delete(monument), RETRY);
      return;
    }
    this.shade([...this.hidden]);
    this.light(this.sun, this.air);
  }
}
