import type { Stop } from './highlights';
import type { Place } from './terrain';

export interface Article {
  text: string;
  url: string;
  photo?: { url: string; credit: string };
}

interface Page {
  title: string;
  extract?: string;
  fullurl: string;
  thumbnail?: { source: string };
  pageimage?: string;
}

interface Renamed {
  from: string;
  to: string;
}

interface Located {
  normalized?: Renamed[];
  redirects?: Renamed[];
  pages: { title: string; coordinates?: { lat: number; lon: number; primary: boolean }[] }[];
}

const BATCH = 20;
const PRONUNCIATION = / ?\([^()]*(\([^()]*\)[^()]*)*\)/;
const API = 'https://en.wikipedia.org/w/api.php?';
const articles = new Map<string, Promise<Article | undefined>>();

async function query<T>(titles: string[], options: Record<string, string>): Promise<T> {
  const response = await fetch(
    API +
      new URLSearchParams({
        action: 'query',
        format: 'json',
        formatversion: '2',
        origin: '*',
        titles: titles.join('|'),
        ...options
      })
  );
  return (await response.json()).query;
}

async function fetchArticles(titles: string[]): Promise<Map<string, Article>> {
  const { pages } = await query<{ pages: Page[] }>(titles, {
    prop: 'extracts|pageimages|info',
    inprop: 'url',
    exintro: '1',
    explaintext: '1',
    exsentences: '3',
    exlimit: `${BATCH}`,
    pilimit: `${BATCH}`,
    pithumbsize: '330',
    piprop: 'thumbnail|name'
  });
  return new Map(
    pages.map(({ title, extract, fullurl, thumbnail, pageimage }) => [
      title,
      {
        text: (extract ?? '').replace(PRONUNCIATION, ''),
        url: fullurl,
        photo: thumbnail && {
          url: thumbnail.source,
          credit: `https://en.wikipedia.org/wiki/File:${encodeURIComponent(pageimage!)}`
        }
      }
    ])
  );
}

export function read(stops: Pick<Stop, 'title' | 'photo'>[]): Promise<Partial<Article> | undefined>[] {
  const wanted = stops.map(({ title }) => title).filter(title => title !== undefined);
  const missing = [...new Set(wanted)].filter(title => !articles.has(title));
  for (let i = 0; i < missing.length; i += BATCH) {
    const batch = missing.slice(i, i + BATCH);
    const answer = fetchArticles(batch);
    for (const title of batch) {
      const article = answer.then(found => found.get(title));
      article.catch(() => articles.delete(title));
      articles.set(title, article);
    }
  }
  return stops.map(async ({ title, photo }) => {
    const own = photo ? { photo: { url: photo, credit: photo } } : undefined;
    try {
      const article = title && (await articles.get(title));
      return article ? { ...article, ...own } : own;
    } catch {
      return own;
    }
  });
}

export async function locate(titles: string[]): Promise<((Place & { title: string }) | undefined)[]> {
  const { normalized = [], redirects = [], pages } = await query<Located>(titles, {
    prop: 'coordinates',
    coprimary: 'all',
    colimit: 'max',
    redirects: '1'
  });
  const follow = (title: string, renamed: Renamed[]) => renamed.find(({ from }) => from === title)?.to ?? title;
  return titles.map(asked => {
    const title = follow(follow(asked, normalized), redirects);
    const spots = pages.find(page => page.title === title)?.coordinates ?? [];
    const spot = spots.find(({ primary }) => primary) ?? (spots.length === 1 ? spots[0] : undefined);
    return spot && { title, lng: spot.lon, lat: spot.lat };
  });
}
