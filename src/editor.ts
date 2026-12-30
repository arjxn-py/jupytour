import { Dialog, showDialog } from '@jupyterlab/apputils';
import { Widget } from '@lumino/widgets';

import type { Stop } from './highlights';
import { monumentOf } from './monuments';

const MAX_TEXT = 600;
const TEMPLATE = `
  <label>Name <input class="jp-Jupytour-editName jp-mod-styled" maxlength="80" /></label>
  <label>What should visitors know? <textarea class="jp-Jupytour-editText jp-mod-styled" rows="4" maxlength="${MAX_TEXT}"></textarea></label>
  <label>Year <input type="number" class="jp-Jupytour-editYear jp-mod-styled" min="1" max="9999" /></label>
  <label>Stop number <select class="jp-Jupytour-editPosition jp-mod-styled"></select></label>
`;

interface Edit {
  name: string;
  text?: string;
  year?: number;
  position: number;
}

class Editor extends Widget implements Dialog.IBodyWidget<Edit> {
  constructor(stop: Stop, position: number, count: number) {
    super();
    const { name, text = '' } = stop;
    this.addClass('jp-Jupytour-editor');
    this.node.innerHTML = TEMPLATE;
    this.find<HTMLInputElement>('editName').value = name;
    this.find<HTMLTextAreaElement>('editText').value = text;
    const year = this.find<HTMLInputElement>('editYear');
    year.value = `${stop.year ?? ''}`;
    year.placeholder = `${monumentOf(stop)?.year ?? ''}`;
    const positions = this.find<HTMLSelectElement>('editPosition');
    positions.append(...Array.from({ length: count }, (_, i) => new Option(`${i + 1}`)));
    positions.selectedIndex = position;
  }

  getValue(): Edit {
    return {
      name: this.find<HTMLInputElement>('editName').value.trim(),
      text: this.find<HTMLTextAreaElement>('editText').value.trim() || undefined,
      year: this.find<HTMLInputElement>('editYear').valueAsNumber || undefined,
      position: this.find<HTMLSelectElement>('editPosition').selectedIndex
    };
  }

  private find<T extends HTMLElement>(name: string): T {
    return this.node.querySelector<T>(`.jp-Jupytour-${name}`)!;
  }
}

export async function edit(title: string, stop: Stop, position: number, count: number): Promise<Edit | undefined> {
  const { button, value } = await showDialog({
    title,
    body: new Editor(stop, position, count),
    buttons: [Dialog.cancelButton(), Dialog.okButton({ label: 'Save' })],
    focusNodeSelector: '.jp-Jupytour-editName'
  });
  return button.accept && value?.name ? value : undefined;
}
