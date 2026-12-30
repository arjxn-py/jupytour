import { Sanitizer } from '@jupyterlab/apputils';
import type { Map as MapLibre } from 'maplibre-gl';

import { MODELS } from './monuments';
import { element } from './pin';

const sanitizer = new Sanitizer();
const PHONE = '(width < 760px) or (height < 500px)';
const MODEL_CREDIT = `<a href="${MODELS}" target="_blank">3D models</a>`;

export function showCredits(container: HTMLElement, map: MapLibre): () => void {
  const node = document.createElement('details');
  const text = element('creditsText');
  node.className = 'jp-Jupytour-credits';
  node.innerHTML = '<summary title="Map credits" aria-label="Map credits">ⓘ</summary>';
  node.open = true;
  node.append(text);
  container.append(node);
  // The map providers want their names to be seen first, so they fold away when someone uses the map.
  const fold = ({ target }: Event) => {
    if (matchMedia(PHONE).matches && !node.contains(target as Node)) {
      node.open = false;
    }
  };
  const uses = ['click', 'touchmove'];
  uses.forEach(use => map.getContainer().addEventListener(use, fold, true));
  const write = () => {
    const { layers, terrain } = map.getStyle();
    const shown = layers.flatMap(layer =>
      'source' in layer && layer.layout?.visibility !== 'none' ? [layer.source] : []
    );
    const credits = [...shown, terrain?.source].flatMap(id => {
      const { attribution } = (id && map.getSource(id)) || {};
      return attribution ? [sanitizer.sanitize(attribution)] : [];
    });
    text.innerHTML = [...new Set(credits), MODEL_CREDIT].join(' | ');
  };
  const listeners = [
    map.on('styledata', write),
    map.on('sourcedata', event => {
      if (event.sourceDataType === 'metadata') {
        write();
      }
    })
  ];
  write();
  return () => {
    listeners.forEach(listener => listener.unsubscribe());
    uses.forEach(use => map.getContainer().removeEventListener(use, fold, true));
    node.remove();
  };
}
