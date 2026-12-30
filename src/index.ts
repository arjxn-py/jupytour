import type {} from '@jupytergis/base';
import {
  IJupyterGISDocTracker,
  type IJupyterGISModel,
  type IJupyterGISTracker,
  type IJupyterGISWidget
} from '@jupytergis/schema';
import { ILabShell, IRouter, type JupyterFrontEnd, type JupyterFrontEndPlugin } from '@jupyterlab/application';
import { Dialog, ICommandPalette, Notification, showDialog } from '@jupyterlab/apputils';
import { PathExt } from '@jupyterlab/coreutils';
import { ILauncher } from '@jupyterlab/launcher';
import { IRenderMimeRegistry } from '@jupyterlab/rendermime';
import type { Contents } from '@jupyterlab/services';
import { ISettingRegistry } from '@jupyterlab/settingregistry';
import { IStateDB } from '@jupyterlab/statedb';
import { CommandToolbarButton, LabIcon } from '@jupyterlab/ui-components';
import { UUID, type ReadonlyPartialJSONObject } from '@lumino/coreutils';
import { Widget } from '@lumino/widgets';
import type { Map as MapLibre } from 'maplibre-gl';

import logo from '../docs/logo.svg';
import { icon } from './icon';
import { Jupyter } from './jupyter';
import type { Jupytour } from './jupytour';
import { KEY, PARIS, isTour, newStory, storyStops } from './places';
import { PLAN, findStops, type Plan } from './planner';
import type { Imagery } from './scenery';
import { skill } from './skill';

const PLUGIN = 'jupytour:plugin';
const TOGGLE = 'jupytour:toggle';
const STAND = 'jupytour:stand';
const CREATE = 'jupytour:create';
const MAKE = 'jupytour:make-tour';
const PANELS = 'jupytergis:togglePanel';
const PATIENCE = 20_000;
const SMALL_SCREEN = '(width < 760px) or (height < 500px)';

const logoIcon = new LabIcon({
  name: 'jupytour:logo',
  svgstr: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
    <image width="512" height="512" href="data:image/svg+xml;base64,${btoa(logo)}" />
  </svg>`
});

const IMAGERY: Imagery = {
  url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false',
  attribution: 'Powered by Esri. Sources: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
  maxZoom: 19
};

const NEW_MAP = {
  schemaVersion: '0.6.0',
  layers: {},
  sources: {},
  stories: {},
  viewState: {},
  layerTree: [] as string[],
  metadata: { [KEY]: '[]' },
  options: {
    mapAdapter: 'maplibre',
    latitude: PARIS.lat,
    longitude: PARIS.lng,
    zoom: PARIS.zoom,
    bearing: PARIS.bearing,
    pitch: 58,
    extent: null,
    projection: 'EPSG:3857'
  }
};

type AnyMap = (typeof window.jupytergisMaps)[string];

function mapOf(widget: IJupyterGISWidget): AnyMap | undefined {
  const key = widget.node.querySelector('[data-jgis-map]')?.getAttribute('data-jgis-map');
  return key ? window.jupytergisMaps[key] : undefined;
}

async function waitFor<T extends AnyMap>(
  widget: IJupyterGISWidget,
  isReady: (map: AnyMap) => map is T
): Promise<T | undefined> {
  const giveUp = Date.now() + PATIENCE;
  while (Date.now() < giveUp && !widget.isDisposed) {
    const map = mapOf(widget);
    if (map && isReady(map)) {
      return map;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return undefined;
}

const isAny = (map: AnyMap): map is AnyMap => true;
const isLoaded = (map: AnyMap): map is MapLibre => 'getStyle' in map && !!map.isStyleLoaded();

const plugin: JupyterFrontEndPlugin<void> = {
  id: PLUGIN,
  description: 'Tour famous places in 3D, and meet the people you can see across the terrain.',
  autoStart: true,
  requires: [IJupyterGISDocTracker, IRenderMimeRegistry],
  optional: [ILauncher, ICommandPalette, ISettingRegistry, ILabShell, IRouter, IStateDB],
  activate: (
    app: JupyterFrontEnd,
    tracker: IJupyterGISTracker,
    rendermime: IRenderMimeRegistry,
    launcher: ILauncher | null,
    palette: ICommandPalette | null,
    settings: ISettingRegistry | null,
    labShell: ILabShell | null,
    router: IRouter | null,
    state: IStateDB | null
  ): void => {
    // JupyterGIS only lists its maps here when this object exists.
    window.jupytergisMaps ??= {};

    const { commands, serviceManager } = app;
    const { contents } = serviceManager;
    const running = new Map<IJupyterGISWidget, Jupytour>();
    const starting = new Set<IJupyterGISWidget>();
    const made = new Set<string>();
    const refresh = () => {
      commands.notifyCommandChanged(TOGGLE);
      commands.notifyCommandChanged(STAND);
    };
    const current = () => tracker.currentWidget?.model;
    const isMapLibre = (model: IJupyterGISModel) => model.getOptions().mapAdapter === 'maplibre';
    const loadedSettings = settings?.load(PLUGIN).catch(error => {
      console.error('The Jupytour settings did not load.', error);
    });

    const jupyter =
      labShell &&
      state &&
      new Jupyter(commands, labShell, state, isHidden => {
        running.forEach(({ menus }) => menus.showJupyter(isHidden));
      });

    const isInNotebook = ({ node }: IJupyterGISWidget) => !!node.closest('.jp-OutputArea');

    const makeRoom = () => {
      if (matchMedia(SMALL_SCREEN).matches) {
        labShell?.collapseLeft();
      }
    };

    const switchRenderer = async (model: IJupyterGISModel): Promise<boolean> => {
      const { button } = await showDialog({
        title: 'This map is flat',
        body: 'Show it in 3D? You can switch back from the bottom bar of the map.',
        buttons: [Dialog.cancelButton(), Dialog.okButton({ label: 'Show in 3D' })]
      });
      if (button.accept) {
        model.setOptions({ ...model.getOptions(), mapAdapter: 'maplibre' });
      }
      return button.accept;
    };

    const start = async (
      widget: IJupyterGISWidget,
      resume: boolean,
      inView: boolean,
      isReading: boolean
    ): Promise<void> => {
      const { model } = widget;
      const [{ Jupytour }, map, custom] = await Promise.all([
        import('./jupytour'),
        waitFor(widget, isLoaded),
        loadedSettings
      ]);
      if (!map) {
        Notification.warning('The map did not load, so Jupytour could not start. Try again.', {
          autoClose: 6000
        });
        return;
      }
      const inNotebook = isInNotebook(widget);
      if (inNotebook) {
        map.getContainer().dataset.lmSuppressShortcuts = 'true';
      }
      const started = new Jupytour({
        map,
        model,
        // JupyterGIS gives all maps without a file the same name.
        path: PathExt.extname(model.filePath) ? contents.localPath(model.filePath) : UUID.uuid4(),
        rendermime,
        serverSettings: serviceManager.serverSettings,
        imagery: { ...IMAGERY, ...(custom?.get('imagery').composite as Partial<Imagery>) },
        resume,
        inView,
        isReading,
        inNotebook,
        toggleJupyter:
          jupyter && !inNotebook ?
            () => {
              if (jupyter.isHidden) {
                jupyter.show();
              } else {
                jupyter.hide(widget);
              }
              void custom?.set('hideJupyter', jupyter.isHidden);
            }
          : undefined,
        touring: makeRoom,
        stopped: () => {
          jupyter?.show();
          running.delete(widget);
          refresh();
          commands.notifyCommandChanged(PANELS);
        }
      });
      running.set(widget, started);
      started.menus.showJupyter(!!jupyter?.isHidden);
      commands.notifyCommandChanged(PANELS);
    };

    const hideJupyter = async (widget: IJupyterGISWidget): Promise<void> => {
      const custom = await loadedSettings;
      await jupyter?.ready;
      const isMade = made.has(contents.localPath(widget.model.filePath));
      const isShown = tracker.currentWidget === widget && !isInNotebook(widget);
      if (custom?.get('hideJupyter').composite && !isMade && isShown) {
        jupyter?.hide(widget);
      }
    };

    const open = async (widget: IJupyterGISWidget, resume = false, isReading = false): Promise<void> => {
      const { model } = widget;
      if (starting.has(widget)) {
        return;
      }
      starting.add(widget);
      refresh();
      try {
        await waitFor(widget, isAny);
        if (resume ? isTour(model) && isMapLibre(model) : isMapLibre(model) || (await switchRenderer(model))) {
          makeRoom();
          const inView = resume && Object.values(model.getLayers()).every(({ type }) => type === 'StorySegmentLayer');
          if (inView) {
            await hideJupyter(widget);
          }
          await start(widget, resume, inView, isReading);
        }
      } finally {
        starting.delete(widget);
        if (!running.has(widget)) {
          jupyter?.show();
        }
        refresh();
      }
    };

    const seen = new WeakSet<IJupyterGISWidget>();
    const resume = () => {
      const widget = tracker.currentWidget;
      if (widget && !seen.has(widget)) {
        seen.add(widget);
        void open(widget, true);
      }
    };

    // JupyterLite drops the file from the address once it is open.
    const keepAddress = () => {
      const model = current();
      if (model && document.querySelector('[data-jupyter-lite-root]')) {
        const url = new URL(window.location.href);
        url.searchParams.set('path', contents.localPath(model.filePath));
        window.history.replaceState(null, '', url);
      }
    };

    const openNew = async (path: string, map: typeof NEW_MAP): Promise<void> => {
      await contents.save(path, { type: 'file', format: 'text', content: JSON.stringify(map, null, 2) });
      await commands.execute('docmanager:open', { path });
    };

    const freePath = async (name: string): Promise<string> => {
      const { content } = await contents.get('');
      const taken = (content as Contents.IModel[]).map(file => file.name.toLowerCase());
      const base = name.replace(/\s*[/\\:]\s*/g, ' ');
      let path = `${base}.jGIS`;
      for (let i = 2; taken.includes(path.toLowerCase()); i++) {
        path = `${base} ${i}.jGIS`;
      }
      return path;
    };

    commands.addCommand(TOGGLE, {
      label: 'Jupytour',
      icon,
      caption: 'Tour this place in 3D',
      isEnabled: () => !!current(),
      isToggleable: true,
      isToggled: () => !!tracker.currentWidget && running.has(tracker.currentWidget),
      execute: async () => {
        const widget = tracker.currentWidget;
        const jupytour = widget && running.get(widget);
        if (jupytour) {
          jupytour.stop();
        } else if (widget) {
          await open(widget);
        }
      }
    });

    const withId = ({ id }: ReadonlyPartialJSONObject) => tracker.find(widget => widget.id === id);

    commands.addCommand(STAND, {
      label: 'Stand here',
      isVisible: args => {
        const widget = withId(args);
        if (!widget || running.has(widget) || starting.has(widget)) {
          return false;
        }
        const segment = widget.model.getSelectedStorySegmentId();
        return storyStops(widget.model).some(stop => stop.segment === segment);
      },
      execute: args => open(withId(args)!, false, true)
    });

    commands.addCommand(CREATE, {
      label: args => (args.isPalette ? 'New Jupytour' : 'Jupytour'),
      caption: 'Tour famous places in 3D',
      icon: logoIcon,
      execute: async ({ cwd }) => {
        const { path } = await contents.newUntitled({
          path: (cwd as string) ?? '',
          type: 'file',
          ext: '.jGIS'
        });
        await openNew(path, NEW_MAP);
      }
    });

    commands.addCommand(MAKE, {
      label: 'Make a Tour',
      caption: 'Make a 3D tour of real places anywhere on Earth, and open it',
      usage:
        'Use this when someone asks for a tour, a trip or a story about places, such as the seven wonders of the world. It makes a new map, so nothing that is open changes.',
      describedBy: { args: PLAN },
      execute: async args => {
        const plan = args as unknown as Plan;
        const stops = await findStops(plan);
        const [{ lat: latitude, lng: longitude }] = stops;
        const path = await freePath(plan.name);
        made.add(path);
        await openNew(path, {
          ...NEW_MAP,
          ...newStory(plan.name, stops),
          options: { ...NEW_MAP.options, latitude, longitude, bearing: 0 }
        });
        return { path, stops: stops.map(({ name, kind }) => ({ name, kind })) };
      }
    });

    launcher?.add({ command: CREATE, category: 'Other', rank: 1 });
    palette?.addItem({ command: CREATE, category: 'JupyterGIS', args: { isPalette: true } });
    palette?.addItem({ command: TOGGLE, category: 'JupyterGIS' });

    tracker.currentChanged.connect(refresh);
    tracker.currentChanged.connect(resume);
    tracker.currentChanged.connect(keepAddress);
    router?.routed.connect(keepAddress);
    tracker.widgetAdded.connect((_, widget) => {
      widget.model.sharedOptionsChanged.connect(refresh);
      const button = new CommandToolbarButton({ commands, id: TOGGLE, label: 'Jupytour' });
      widget.toolbar.insertBefore('separator2', 'jupytour', button);
      widget.model.sharedModel.storyMapsChanged.connect(refresh);
      widget.model.currentSegmentIndexChanged.connect(refresh);
      void waitFor(widget, isAny).then(map => {
        if (map) {
          const stand = new CommandToolbarButton({ commands, id: STAND, args: { id: widget.id } });
          stand.addClass('jp-Jupytour-stand');
          Widget.attach(stand, widget.node.querySelector<HTMLElement>('[data-jgis-map]')!);
          widget.disposed.connect(() => stand.dispose());
        }
      });
    });
  }
};

export default [plugin, skill];
