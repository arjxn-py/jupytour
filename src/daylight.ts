import { element } from './pin';
import { isStill } from './scene';
import { airAt, clockAt, colour, css, dayAt, sunAt, type Day, type Sun } from './sun';
import { groundDistance, type Place } from './terrain';

const START = 0.65;
const FAR = 1000;
const HOUR = 3_600_000;
const SLIDE = 2500;
const CHART = { width: 196, edge: 16, horizon: 44, high: 27 };
const POINTS = 40;
const GRASS = colour('#7aa56c');
const TEMPLATE = `
  <label class="jp-Jupytour-path" title="Time of day">
    <svg viewBox="0 0 196 56">
      <path class="jp-Jupytour-ahead" />
      <path class="jp-Jupytour-passed" />
      <g class="jp-Jupytour-sun"><circle r="7" /></g>
      <g class="jp-Jupytour-moon"><path d="M7 2.2A7.4 7.4 0 0 1-2.2-7 7.4 7.4 0 1 0 7 2.2z" /></g>
      <path class="jp-Jupytour-ground" d="M0 45C40 40 70 47 110 43S170 40 196 44V56H0z" />
    </svg>
    <output></output>
    <input type="range" min="0" max="1" step="any" value="${START}" aria-label="Time of day" />
  </label>
  <p class="jp-Jupytour-polar" hidden></p>
  <div class="jp-Jupytour-ends">
    <button type="button" class="jp-Jupytour-sunrise" title="Go to sunrise">
      <svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 9V3M9 6l3-3 3 3M3 20h18M7 20a5 5 0 0 1 10 0M5.5 12.5 4 11M18.5 12.5 20 11" /></svg>
      <span>Sunrise<b></b></span>
    </button>
    <button type="button" class="jp-Jupytour-sunset" title="Go to sunset">
      <svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 3v6M9 6l3 3 3-3M3 20h18M7 20a5 5 0 0 1 10 0M5.5 12.5 4 11M18.5 12.5 20 11" /></svg>
      <span>Sunset<b></b></span>
    </button>
  </div>
`;

export class Daylight {
  private readonly node = element('daylight');
  private readonly slider: HTMLInputElement;
  private readonly shine: (sun: Sun) => void;
  private place?: Place;
  private day: Day;
  private clock: Intl.DateTimeFormat;
  private sliding = 0;

  constructor(container: HTMLElement, shine: (sun: Sun) => void) {
    this.shine = shine;
    this.node.innerHTML = TEMPLATE;
    this.slider = this.node.querySelector('input')!;
    this.slider.oninput = () => {
      cancelAnimationFrame(this.sliding);
      this.show();
    };
    this.find('sunrise').onclick = () => this.slideTo(this.day.sunrise);
    this.find('sunset').onclick = () => this.slideTo(this.day.sunset);
    container.prepend(this.node);
  }

  dispose(): void {
    cancelAnimationFrame(this.sliding);
  }

  moveTo(place: Place): void {
    if (this.place && groundDistance(this.place, place) < FAR) {
      return;
    }
    this.place = place;
    this.day = dayAt(place, Date.now());
    this.clock = clockAt(place);
    const { sunrise, sunset } = this.day;
    const hours = (sunset - sunrise) / HOUR;
    this.find('ends').hidden = hours === 0 || hours === 24;
    this.find('polar').hidden = !this.find('ends').hidden;
    this.find('polar').textContent = `No ${hours ? 'sunset' : 'sunrise'} here today.`;
    for (const [name, time] of Object.entries({ sunrise, sunset })) {
      this.find(name).querySelector('b')!.textContent = this.clock.format(time);
    }
    this.show();
  }

  private curve(from: number, to: number): string {
    const { dawn, sunrise, sunset, dusk } = this.day;
    if (sunrise === sunset) {
      return '';
    }
    const points = Array.from({ length: POINTS + 1 }, (_, i) => {
      const part = from + ((to - from) * i) / POINTS;
      const time = sunrise + (sunset - sunrise) * part;
      return `${this.across((time - dawn) / (dusk - dawn))} ${CHART.horizon - CHART.high * Math.sin(Math.PI * part)}`;
    });
    return `M${points.join('L')}`;
  }

  private across(part: number): number {
    return CHART.edge + part * (CHART.width - 2 * CHART.edge);
  }

  private show(): void {
    const at = this.slider.valueAsNumber;
    const { dawn, sunrise, sunset, dusk } = this.day;
    const time = dawn + (dusk - dawn) * at;
    const sun = sunAt(this.place!, time);
    const { sky, horizon, ground } = airAt(sun);
    const passed = sunrise < sunset ? Math.min(1, Math.max(0, (time - sunrise) / (sunset - sunrise))) : 0;
    const height = CHART.high * Math.sin(Math.PI * passed);
    this.node.querySelector('output')!.textContent = this.slider.ariaValueText = this.clock.format(time);
    this.find('passed').setAttribute('d', this.curve(0, passed));
    this.find('ahead').setAttribute('d', this.curve(passed, 1));
    this.find('sun').setAttribute('transform', `translate(${this.across(at)} ${CHART.horizon - height})`);
    this.find('moon').setAttribute('transform', `translate(${this.across(at)} ${CHART.horizon})`);
    const path = this.find('path');
    path.classList.toggle('jp-mod-set', time < sunrise || time > sunset || sunrise === sunset);
    path.style.background = `linear-gradient(${css(sky)}, ${css(horizon)} 78%)`;
    this.find('ground').style.fill = css(GRASS.clone().multiply(ground));
    this.shine(sun);
  }

  private slideTo(time: number): void {
    cancelAnimationFrame(this.sliding);
    const { dawn, dusk } = this.day;
    const from = this.slider.valueAsNumber;
    const to = (time - dawn) / (dusk - dawn);
    const start = performance.now();
    const length = isStill() ? 1 : SLIDE * Math.sqrt(Math.abs(to - from));
    const step = (now: number) => {
      const part = Math.min(1, Math.max(0, now - start) / length);
      this.slider.valueAsNumber = from + (to - from) * part * part * (3 - 2 * part);
      this.show();
      if (part < 1) {
        this.sliding = requestAnimationFrame(step);
      }
    };
    this.sliding = requestAnimationFrame(step);
  }

  private find(name: string): HTMLElement {
    return this.node.querySelector<HTMLElement>(`.jp-Jupytour-${name}`)!;
  }
}
