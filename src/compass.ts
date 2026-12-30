import { element } from './pin';

export interface CompassEvents {
  faceNorth(): void;
  flatten(flat: boolean): void;
}

const FACING_NORTH = 0.5;

const TEMPLATE = `
  <button type="button" class="jp-Jupytour-north" title="Face north" aria-label="Face north">
    <svg width="28" viewBox="0 0 24 24">
      <path class="jp-Jupytour-needle" d="M12 1 17 12H7z" />
      <path class="jp-icon3" fill="#616161" d="M12 23 7 12h10z" />
    </svg>
  </button>
  <button type="button" class="jp-Jupytour-flat"></button>
`;

export class Compass {
  private readonly node = element('compass');
  private isFlat = false;

  constructor(parent: HTMLElement, events: CompassEvents) {
    this.node.innerHTML = TEMPLATE;
    this.find('north').onclick = () => events.faceNorth();
    this.find('flat').onclick = () => {
      this.isFlat = !this.isFlat;
      this.label();
      events.flatten(this.isFlat);
    };
    this.label();
    parent.append(this.node);
  }

  set bearing(bearing: number) {
    const north = this.find('north');
    north.classList.toggle('jp-mod-turned', Math.abs(bearing) >= FACING_NORTH);
    north.querySelector('svg')!.style.rotate = `${-bearing}deg`;
  }

  private label(): void {
    const flat = this.find('flat');
    flat.textContent = this.isFlat ? '3D' : '2D';
    flat.title = this.isFlat ? 'Tilt the map' : 'See the map from above';
  }

  private find(name: string): HTMLElement {
    return this.node.querySelector<HTMLElement>(`.jp-Jupytour-${name}`)!;
  }
}
