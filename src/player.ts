import { caretDownEmptyIcon, closeIcon } from '@jupyterlab/ui-components';

import { wayBack, type Stop } from './highlights';
import { element } from './pin';
import { read } from './wikipedia';

export type Panel = 'details' | 'list';

export interface PlayerEvents {
  unfold(panel: Panel): void;
  previous(): void;
  play(): void;
  next(): void;
  look(): void;
  resume(): void;
  close(): void;
}

const icon = (path: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="${path}" /></svg>`;
export const PLAY = icon('M8 5v14l11-7z');
const PAUSE = icon('M6 5h4v14H6zM14 5h4v14h-4z');
const TEMPLATE = `
  <span class="jp-Jupytour-photo"></span>
  <span class="jp-Jupytour-now"><b></b><small></small></span>
  <span class="jp-Jupytour-steps">
    <button type="button" class="jp-Jupytour-previous" title="Previous stop" aria-label="Previous stop">${caretDownEmptyIcon.svgstr}</button>
    <button type="button" class="jp-Jupytour-play"></button>
    <button type="button" class="jp-Jupytour-next"></button>
  </span>
  <span class="jp-Jupytour-panels">
    <button type="button" class="jp-Jupytour-details" aria-pressed="false" title="About this place">Details</button>
    <button type="button" class="jp-Jupytour-list" aria-pressed="false" title="All stops of the tour">List</button>
  </span>
  <button type="button" class="jp-Jupytour-playerLook jp-mod-main"></button>
  <button type="button" class="jp-Jupytour-leave">${closeIcon.svgstr}</button>
  <span class="jp-Jupytour-progress"></span>
`;

export class Player {
  private readonly node = element('player');
  private readonly isReading: boolean;
  private stop?: Stop;
  private isPaused = false;
  private isLooking = false;

  constructor(container: HTMLElement, isReading: boolean, events: PlayerEvents) {
    this.isReading = isReading;
    this.node.innerHTML = TEMPLATE;
    this.node.role = 'region';
    this.node.ariaLabel = 'Tour';
    this.node.hidden = true;
    for (const name of ['previous', 'play', 'next'] as const) {
      this.find(name).onclick = () => events[name]();
    }
    for (const panel of ['details', 'list'] as const) {
      this.find(panel).onclick = () => events.unfold(panel);
    }
    this.find('playerLook').onclick = () => (this.isPaused ? events.resume() : events.look());
    this.find('leave').onclick = () => events.close();
    this.playing = false;
    container.append(this.node);
  }

  show(stop: Stop, index: number, count: number, isPaused = false): void {
    this.stop = stop;
    this.isPaused = isPaused;
    this.node.hidden = false;
    this.node.classList.toggle('jp-mod-paused', isPaused);
    this.node.querySelector('b')!.textContent = stop.name;
    this.node.querySelector('small')!.textContent = `${index + 1} of ${count}`;
    this.find('progress').style.width = `${(100 * (index + 1)) / count}%`;
    (this.find('previous') as HTMLButtonElement).disabled = index === 0;
    const isLast = index === count - 1;
    const next = this.find('next');
    next.innerHTML = isLast ? 'Finish' : caretDownEmptyIcon.svgstr;
    next.title = next.ariaLabel = isLast ? 'Finish the tour' : 'Next stop';
    const leave = this.find('leave');
    leave.title = leave.ariaLabel = isPaused ? 'End the tour' : 'Leave the tour';
    this.label();
    const photo = this.find('photo');
    photo.style.backgroundImage = '';
    void read([stop])[0].then(article => {
      if (this.stop === stop && article?.photo) {
        photo.style.backgroundImage = `url("${article.photo.url}")`;
      }
    });
  }

  hide(): void {
    this.stop = undefined;
    this.node.hidden = true;
  }

  focus(): void {
    this.find('playerLook').focus({ preventScroll: true });
  }

  wait(): void {
    this.find('playerLook').textContent = 'Loading…';
  }

  dispose(): void {
    this.node.remove();
  }

  set looking(looking: boolean) {
    this.isLooking = looking;
    this.label();
  }

  set panel(panel: Panel | undefined) {
    this.find('details').ariaPressed = `${panel === 'details'}`;
    this.find('list').ariaPressed = `${panel === 'list'}`;
  }

  set playing(playing: boolean) {
    const play = this.find('play');
    play.innerHTML = playing ? PAUSE : PLAY;
    play.title = play.ariaLabel = playing ? 'Pause' : 'Play';
  }

  private label(): void {
    this.find('playerLook').textContent =
      this.isPaused ? 'Continue the tour'
      : this.isLooking || this.isReading ? wayBack(this.isReading)
      : 'Stand here';
  }

  private find(name: string): HTMLElement {
    return this.node.querySelector<HTMLElement>(`.jp-Jupytour-${name}`)!;
  }
}
