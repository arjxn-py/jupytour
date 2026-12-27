import type { Point } from './terrain';

const AT_ONCE = 4;
const STUCK = 20_000;

// Slow internet may take as long as it needs. Only a file that stops arriving is given up.
async function download(url: string, stop?: AbortSignal): Promise<ArrayBuffer> {
  const stuck = new AbortController();
  const watch = () => setTimeout(() => stuck.abort(), STUCK);
  let timer = watch();
  try {
    const response = await fetch(url, { signal: stop ? AbortSignal.any([stop, stuck.signal]) : stuck.signal });
    if (!response.ok) {
      throw new Error(`${url} failed with ${response.status}`);
    }
    const arriving = new TransformStream<Uint8Array, Uint8Array>({
      transform(part, file) {
        clearTimeout(timer);
        timer = watch();
        file.enqueue(part);
      }
    });
    return await new Response(response.body!.pipeThrough(arriving)).arrayBuffer();
  } finally {
    clearTimeout(timer);
  }
}

// All files at once would share the internet and arrive together, at the end. So the closest ones go first.
export class Downloads {
  private readonly here: () => Point;
  private readonly waiting: { spot: Point; start: () => void }[] = [];
  private free = AT_ONCE;

  constructor(here: () => Point) {
    this.here = here;
  }

  async get(url: string, spot: Point, stop?: AbortSignal): Promise<ArrayBuffer> {
    await new Promise<void>(start => {
      this.waiting.push({ spot, start });
      queueMicrotask(() => this.next());
    });
    try {
      return await download(url, stop);
    } finally {
      this.free++;
      this.next();
    }
  }

  private next(): void {
    if (!this.free || !this.waiting.length) {
      return;
    }
    const { x, y } = this.here();
    const distances = this.waiting.map(({ spot }) => Math.hypot(spot.x - x, spot.y - y));
    const [closest] = this.waiting.splice(distances.indexOf(Math.min(...distances)), 1);
    this.free--;
    closest.start();
  }
}
