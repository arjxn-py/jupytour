import { Sanitizer } from '@jupyterlab/apputils';
import type { Map as MapLibre } from 'maplibre-gl';

import { MODELS } from './monuments';
import { element } from './pin';

const sanitizer = new Sanitizer();
const MODEL_CREDIT = `<a href="${MODELS}" target="_blank">3D models</a>`;

export function showCredits(container: HTMLElement, map: MapLibre): () => void {
  const node = element('credits');
  container.append(node);
  const write = () => {
    const { layers, terrain } = map.getStyle();
    const shown = layers.flatMap(layer =>
      'source' in layer && layer.layout?.visibility !== 'none' ? [layer.source] : []
    );
    const credits = [...shown, terrain?.source].flatMap(id => {
      const { attribution } = (id && map.getSource(id)) || {};
      return attribution ? [sanitizer.sanitize(attribution)] : [];
    });
    node.innerHTML = [...new Set(credits), MODEL_CREDIT].join(' | ');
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
    node.remove();
  };
}
