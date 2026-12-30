import type { Map as MapLibre } from 'maplibre-gl';
import { Camera, CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, Scene, type WebGLRenderer } from 'three';

const PIXELS = 400;
const MARGIN = 60;
const HEIGHT = 0.32;
const WIDEST = 0.6;
const BELOW_BUTTONS = 50;
const BELOW_SMALL_MAP = 136;
const FADE = 600;
const FARTHEST = 0.999999;

export class Year {
  private readonly map: MapLibre;
  private readonly material = new MeshBasicMaterial({ transparent: true, depthWrite: false });
  private readonly mesh = new Mesh(new PlaneGeometry(2, 2), this.material);
  private readonly scene = new Scene();
  private readonly camera = new Camera();
  private year?: number;
  private changed = 0;
  isInSky = false;

  constructor(map: MapLibre) {
    this.map = map;
    this.mesh.frustumCulled = false;
    this.mesh.position.z = FARTHEST;
    this.scene.add(this.mesh);
  }

  show(year?: number): void {
    if (year === this.year) {
      return;
    }
    this.year = year;
    this.changed = performance.now();
    if (year !== undefined) {
      this.material.map?.dispose();
      this.material.map = this.write(`${year}`);
      this.material.needsUpdate = true;
    }
    this.map.triggerRepaint();
  }

  render(renderer: WebGLRenderer): void {
    const done = Math.min(1, (performance.now() - this.changed) / FADE);
    const opacity = this.year === undefined ? 1 - done : done;
    if (!opacity || !this.material.map) {
      return;
    }
    const { width, height } = this.material.map.image as HTMLCanvasElement;
    const { clientWidth, clientHeight } = this.map.getContainer();
    const ratio = ((width / height) * clientHeight) / clientWidth;
    const tall = Math.min(HEIGHT, WIDEST / ratio);
    this.mesh.scale.set(tall * ratio, tall, 1);
    const isUpright = clientWidth < 760 && clientHeight >= 500;
    const top = isUpright && this.isInSky ? BELOW_SMALL_MAP : BELOW_BUTTONS;
    this.mesh.position.y = 1 - (2 * top) / clientHeight - tall;
    this.material.depthTest = this.isInSky;
    this.material.opacity = opacity;
    renderer.resetState();
    renderer.render(this.scene, this.camera);
    if (done < 1) {
      this.map.triggerRepaint();
    }
  }

  private write(text: string): CanvasTexture {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    const font = `800 ${PIXELS}px ${getComputedStyle(this.map.getContainer()).getPropertyValue('--jp-ui-font-family')}`;
    context.font = font;
    const { width, actualBoundingBoxAscent: ascent } = context.measureText(text);
    canvas.width = width + 2 * MARGIN;
    canvas.height = ascent + 2 * MARGIN;
    context.font = font;
    context.fillStyle = '#fff';
    context.shadowColor = 'rgb(5 12 24 / 0.55)';
    context.shadowBlur = MARGIN / 2;
    context.fillText(text, MARGIN, MARGIN + ascent);
    return new CanvasTexture(canvas);
  }
}
