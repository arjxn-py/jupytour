import type { IRenderMimeRegistry } from '@jupyterlab/rendermime';

import { Card } from './card';
import type { Stop } from './highlights';
import { isSame, type Destination } from './places';
import { Player, type Panel } from './player';

const PAUSE = 12_000;

type Stops = () => Stop[];

export interface TourEvents {
  opened(): void;
  visit(stop: Stop, stops: Stop[], standing: boolean): void;
  ended(): void;
  unfolded(): void;
  look(stop: Stop): void;
  goTo(destination: Destination): void;
  closed(): void;
}

export class Tour {
  private readonly container: HTMLElement;
  private readonly card: Card;
  private readonly player: Player;
  private readonly events: TourEvents;
  stops: Stop[] = [];
  private index = 0;
  private source: Stops = () => [];
  private paused?: { source: Stops; index: number };
  private timer = 0;
  panel?: Panel;
  private isLooking = false;
  private keepsStanding = false;

  constructor(container: HTMLElement, rendermime: IRenderMimeRegistry, isReading: boolean, events: TourEvents) {
    this.container = container;
    this.events = events;
    const look = () => {
      this.play(false);
      events.look(this.stops[this.index]);
    };
    this.card = new Card(container, rendermime, isReading, {
      again: () => {
        this.step(1);
        this.player.focus();
      },
      look,
      goTo: events.goTo,
      close: () => this.pause()
    });
    this.player = new Player(container, isReading, {
      unfold: panel => {
        this.panel = panel === this.panel ? undefined : panel;
        this.player.panel = this.panel;
        this.fold();
        events.unfolded();
      },
      previous: () => this.step(-1),
      play: () => this.play(!this.timer),
      next: () => this.step(1),
      look,
      resume: () => this.resume(),
      close: () => (this.isTouring ? this.pause() : this.end())
    });
  }

  get stop(): Stop | undefined {
    return this.stops[this.index];
  }

  get next(): Stop | undefined {
    return this.stops[this.index + 1];
  }

  get isOpen(): boolean {
    return this.stops.length > 0;
  }

  get isTouring(): boolean {
    return this.stops.length > 1;
  }

  private get isOver(): boolean {
    return this.isOpen && this.index === this.stops.length;
  }

  get isPaused(): boolean {
    return !!this.paused?.source().length;
  }

  set looking(looking: boolean) {
    if (looking && !this.isLooking) {
      this.keepsStanding = false;
    }
    this.isLooking = looking;
    this.card.looking = looking;
    this.player.looking = looking;
    this.fold();
  }

  wait(): void {
    this.card.wait();
    this.player.wait();
  }

  answer(question: string, answer = '', reason = ''): void {
    this.card.answer(question, answer, reason);
  }

  open(source: Stops, index = 0, standing = false): void {
    this.play(false);
    this.keepsStanding = standing;
    this.keep();
    this.source = source;
    this.stops = source();
    this.index = Math.min(index, this.stops.length - 1);
    if (this.stops.length > 1) {
      this.paused = undefined;
    }
    this.events.opened();
    this.visit();
    this.focus();
  }

  // Someone changed the stops, here or in the story.
  refresh(): void {
    const { stop } = this;
    const stops = this.source();
    const index = stops.findIndex(other => !!stop && isSame(other, stop));
    if (stop?.segment && index >= 0) {
      this.stops = stops;
      this.index = index;
      this.card.show(this.stops[index], !this.isTouring);
      this.showPlayer();
    }
  }

  goTo(stop: Stop): boolean {
    const index = this.stops.findIndex(other => isSame(other, stop));
    if (index >= 0) {
      this.step(index - this.index);
      this.focus();
    }
    return index >= 0;
  }

  move(by: number): void {
    const index = this.index + by;
    if (index >= 0 && index <= this.stops.length) {
      this.step(by);
    }
  }

  pause(): void {
    if (this.isOpen) {
      this.keep();
      this.close();
    }
  }

  resume(): void {
    if (this.paused) {
      this.open(this.paused.source, this.paused.index);
    }
  }

  end(): void {
    this.paused = undefined;
    this.close();
  }

  dispose(): void {
    clearInterval(this.timer);
    this.card.dispose();
    this.player.dispose();
  }

  private keep(): void {
    if (this.isOver) {
      this.paused = undefined;
    } else if (this.stops.length > 1) {
      this.paused = { source: this.source, index: this.index };
    }
  }

  private close(): void {
    this.play(false);
    this.stops = [];
    this.card.hide();
    this.showPlayer();
    this.events.closed();
  }

  private step(by: number): void {
    const playing = !!this.timer;
    this.index = (this.index + by) % (this.stops.length + 1);
    this.play(playing);
    this.keepsStanding ||= this.isLooking;
    this.visit();
  }

  private visit(): void {
    if (this.isOver) {
      this.play(false);
      this.card.end(this.stops.at(-1)!);
      this.player.hide();
      this.fold();
      this.events.ended();
      return;
    }
    const stop = this.stops[this.index];
    this.card.show(stop, !this.isTouring);
    this.showPlayer();
    this.events.visit(stop, this.stops, this.keepsStanding);
  }

  private play(playing: boolean): void {
    clearInterval(this.timer);
    this.timer = playing ? window.setInterval(() => this.step(1), PAUSE) : 0;
    this.player.playing = playing;
  }

  private focus(): void {
    (this.isTouring ? this.player : this.card).focus();
  }

  private fold(): void {
    const { classList } = this.container;
    classList.toggle('jp-mod-tour', this.isTouring && !this.isOver && !this.isLooking);
    classList.toggle('jp-mod-details', this.panel === 'details');
    classList.toggle('jp-mod-list', this.panel === 'list');
  }

  private showPlayer(): void {
    const { isTouring, paused } = this;
    this.fold();
    const stops = isTouring ? this.stops : (paused?.source() ?? []);
    if (!stops.length) {
      this.player.hide();
      return;
    }
    const index = isTouring ? this.index : Math.min(paused!.index, stops.length - 1);
    this.player.show(stops[index], index, stops.length, !isTouring);
  }
}
