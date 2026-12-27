import { element } from './pin';
import { isStill } from './scene';
import { airAt, clockAt, colour, css, dayAt, sunAt, type Day, type Sun } from './sun';
import { groundDistance, type Place } from './terrain';

const AFTERNOON = 0.67;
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
    <input type="range" step="any" aria-label="Time of day" />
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

// An hour is a part of the day: 0 is sunrise and 1 is sunset, whatever the season.
export class Daylight {
  private readonly node = element('daylight');
  private readonly slider: HTMLInputElement;
  private readonly shine: (sun: Sun) => void;
  private place?: Place;
  private day: Day;
  private clock: Intl.DateTimeFormat;
  private sliding = 0;
  private shown: number;
  private picked = AFTERNOON;

  constructor(container: HTMLElement, shine: (sun: Sun) => void, hour = AFTERNOON) {
    this.shine = shine;
    this.shown = hour;
    this.node.innerHTML = TEMPLATE;
    this.slider = this.node.querySelector('input')!;
    this.slider.oninput = () => {
      cancelAnimationFrame(this.sliding);
      this.picked = this.slider.valueAsNumber;
      this.show(this.picked);
    };
    this.find('sunrise').onclick = () => this.slideTo((this.picked = 0));
    this.find('sunset').onclick = () => this.slideTo((this.picked = 1));
    container.prepend(this.node);
  }

  get hour(): number | undefined {
    return this.shown === AFTERNOON ? undefined : Number(this.shown.toFixed(3));
  }

  dispose(): void {
    cancelAnimationFrame(this.sliding);
  }

  follow(hour = this.picked): void {
    if (hour !== this.shown) {
      this.slideTo(hour);
    }
  }

  moveTo(place: Place): void {
    if (this.place && groundDistance(this.place, place) < FAR) {
      return;
    }
    this.place = place;
    this.day = dayAt(place, Date.now());
    this.clock = clockAt(place);
    const { dawn, sunrise, sunset } = this.day;
    const hours = (sunset - sunrise) / HOUR;
    this.find('ends').hidden = hours === 0 || hours === 24;
    this.find('polar').hidden = !this.find('ends').hidden;
    this.find('polar').textContent = `No ${hours ? 'sunset' : 'sunrise'} here today.`;
    for (const [name, time] of Object.entries({ sunrise, sunset })) {
      this.find(name).querySelector('b')!.textContent = this.clock.format(time);
    }
    const night = hours ? (sunrise - dawn) / (sunset - sunrise) : 0;
    this.slider.min = `${-night}`;
    this.slider.max = `${1 + night}`;
    this.show(this.shown);
  }

  private across(hour: number): number {
    const [min, max] = [this.slider.min, this.slider.max].map(Number);
    return CHART.edge + ((hour - min) / (max - min)) * (CHART.width - 2 * CHART.edge);
  }

  private heightAt(hour: number): number {
    return CHART.horizon - CHART.high * Math.sin(Math.PI * hour);
  }

  private curve(from: number, to: number): string {
    const points = Array.from({ length: POINTS + 1 }, (_, i) => {
      const hour = from + ((to - from) * i) / POINTS;
      return `${this.across(hour)} ${this.heightAt(hour)}`;
    });
    return `M${points.join('L')}`;
  }

  private show(hour: number): void {
    this.slider.valueAsNumber = hour;
    const at = this.slider.valueAsNumber;
    this.shown = at;
    const { dawn, sunrise, sunset, dusk } = this.day;
    const hasSun = sunrise < sunset;
    const time = hasSun ? sunrise + (sunset - sunrise) * at : dawn + (dusk - dawn) * at;
    const sun = sunAt(this.place!, time);
    const { sky, horizon, ground } = airAt(sun);
    const passed = Math.min(1, Math.max(0, at));
    this.node.querySelector('output')!.textContent = this.slider.ariaValueText = this.clock.format(time);
    this.find('passed').setAttribute('d', hasSun ? this.curve(0, passed) : '');
    this.find('ahead').setAttribute('d', hasSun ? this.curve(passed, 1) : '');
    this.find('sun').setAttribute('transform', `translate(${this.across(at)} ${this.heightAt(passed)})`);
    this.find('moon').setAttribute('transform', `translate(${this.across(at)} ${CHART.horizon})`);
    const path = this.find('path');
    path.classList.toggle('jp-mod-set', !hasSun || at < 0 || at > 1);
    path.style.background = `linear-gradient(${css(sky)}, ${css(horizon)} 78%)`;
    this.find('ground').style.fill = css(GRASS.clone().multiply(ground));
    this.shine(sun);
  }

  private slideTo(hour: number): void {
    cancelAnimationFrame(this.sliding);
    const from = this.slider.valueAsNumber;
    const start = performance.now();
    const length = isStill() ? 1 : Math.max(1, SLIDE * Math.sqrt(Math.abs(hour - from)));
    const step = (now: number) => {
      const part = Math.min(1, Math.max(0, now - start) / length);
      this.show(part < 1 ? from + (hour - from) * part * part * (3 - 2 * part) : hour);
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
