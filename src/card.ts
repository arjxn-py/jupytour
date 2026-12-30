import type { IRenderMimeRegistry } from '@jupyterlab/rendermime';
import { closeIcon } from '@jupyterlab/ui-components';

import { wayBack, type Stop } from './highlights';
import { element } from './pin';
import { DESTINATIONS, destinationAt, type Destination } from './places';
import { POSTCARDS } from './postcards';
import { read, type Article } from './wikipedia';

export interface CardEvents {
  again(): void;
  look(): void;
  goTo(destination: Destination): void;
  close(): void;
}

const TEMPLATE = `
  <a class="jp-Jupytour-cardPhoto" target="_blank" rel="noopener" title="Who took this photo?" aria-label="Who took this photo?"></a>
  <div class="jp-Jupytour-cardBody">
    <div class="jp-Jupytour-story">
      <h2></h2>
      <button type="button" class="jp-Jupytour-unfold"></button>
      <small></small>
      <p class="jp-Jupytour-verdict" role="status"></p>
      <div class="jp-Jupytour-cardText"></div>
      <a class="jp-Jupytour-article" target="_blank" rel="noopener">Read more on Wikipedia</a>
    </div>
    <div class="jp-Jupytour-cardActions">
      <button type="button" class="jp-Jupytour-cardLook jp-mod-main">Stand here</button>
    </div>
  </div>
  <button type="button" class="jp-Jupytour-close" title="Close" aria-label="Close">${closeIcon.svgstr}</button>
  <section class="jp-Jupytour-ending" tabindex="-1">
    <h2></h2>
    <ul class="jp-Jupytour-destinations"></ul>
    <button type="button" class="jp-Jupytour-again">Start again</button>
    <button type="button" class="jp-Jupytour-stay">Stay and explore</button>
  </section>
`;

export class Card {
  private readonly node = element('visitCard');
  private readonly events: CardEvents;
  private readonly rendermime: IRenderMimeRegistry;
  private readonly isReading: boolean;
  private stop?: Stop;

  constructor(container: HTMLElement, rendermime: IRenderMimeRegistry, isReading: boolean, events: CardEvents) {
    this.isReading = isReading;
    this.rendermime = rendermime;
    this.events = events;
    this.node.innerHTML = TEMPLATE;
    this.node.hidden = true;
    this.find('close').onclick = () => events.close();
    this.find('again').onclick = () => events.again();
    this.find('stay').onclick = () => events.close();
    this.find('cardLook').onclick = () => events.look();
    this.find('unfold').onclick = () => (this.unfolded = !this.unfolded);
    container.append(this.node);
  }

  show(stop: Stop, isAlone: boolean): void {
    this.stop = stop;
    this.unfolded = false;
    this.node.hidden = false;
    this.node.classList.remove('jp-mod-ending');
    this.node.querySelector('h2')!.textContent = stop.name;
    this.node.querySelector('small')!.textContent = stop.kind;
    this.node.classList.toggle('jp-mod-stop', !isAlone);
    this.fill(stop);
    void read([stop])[0].then(article => {
      if (this.stop === stop && article) {
        this.fill(stop, article);
      }
    });
  }

  answer(question: string, answer: string, reason: string): void {
    const node = this.find('verdict');
    const bold = document.createElement('b');
    bold.textContent = answer;
    node.hidden = !question;
    node.replaceChildren(question, ' ', bold, ' ', reason);
  }

  end(last: Stop): void {
    const here = destinationAt(last);
    const first = here ? DESTINATIONS.indexOf(here) + 1 : 0;
    const next = [0, 1, 2].map(i => (first + i) % DESTINATIONS.length);
    const ending = this.find('ending');
    const isFocused = this.node.contains(document.activeElement);
    this.stop = undefined;
    this.node.classList.add('jp-mod-ending');
    ending.querySelector('h2')!.textContent = `That was ${here?.name ?? 'the tour'}. Where next?`;
    this.find('destinations').innerHTML = next.map(i => POSTCARDS[i]).join('');
    ending.querySelectorAll<HTMLElement>('.jp-Jupytour-visit').forEach((postcard, i) => {
      postcard.onclick = () => this.events.goTo(DESTINATIONS[next[i]]);
    });
    if (isFocused) {
      ending.focus({ preventScroll: true });
    }
  }

  focus(): void {
    this.find('cardLook').focus({ preventScroll: true });
  }

  hide(): void {
    this.stop = undefined;
    this.node.hidden = true;
  }

  dispose(): void {
    this.node.remove();
  }

  private get unfolded(): boolean {
    return this.node.classList.contains('jp-mod-unfolded');
  }

  private set unfolded(unfolded: boolean) {
    this.node.classList.toggle('jp-mod-unfolded', unfolded);
    this.find('unfold').textContent = unfolded ? 'Less' : 'More';
  }

  wait(): void {
    this.find('cardLook').textContent = 'Loading…';
  }

  set looking(looking: boolean) {
    this.find('cardLook').textContent = looking ? wayBack(this.isReading) : 'Stand here';
  }

  private fill(stop: Stop, article?: Partial<Article>): void {
    const photo = this.find('cardPhoto') as HTMLAnchorElement;
    const link = this.find('article') as HTMLAnchorElement;
    if (stop.segment && stop.text) {
      this.write(stop.text);
    } else {
      this.find('cardText').textContent = stop.text ?? article?.text ?? '';
    }
    link.href = article?.url ?? '';
    link.hidden = !article?.url;
    photo.href = article?.photo?.credit ?? '';
    photo.hidden = !article?.photo;
    photo.style.backgroundImage = article?.photo ? `url("${article.photo.url}")` : '';
  }

  private write(markdown: string): void {
    const renderer = this.rendermime.createRenderer('text/markdown');
    void renderer.renderModel(this.rendermime.createModel({ data: { 'text/markdown': markdown } }));
    this.find('cardText').replaceChildren(renderer.node);
  }

  private find(name: string): HTMLElement {
    return this.node.querySelector<HTMLElement>(`.jp-Jupytour-${name}`)!;
  }
}
