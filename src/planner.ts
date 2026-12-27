import { highlightsAround, nameOf, type Stop } from './highlights';
import { locate } from './wikipedia';

export interface Plan {
  name: string;
  stops: { title: string; text?: string; kind?: string; hour?: number }[];
}

// A canyon or a park can be far from the point that Wikipedia gives for it.
const NEAR = 100_000;

export const PLAN = {
  type: 'object',
  required: ['name', 'stops'],
  properties: {
    name: { type: 'string', description: 'A short name for the tour, such as "Seven wonders of the world"' },
    stops: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      description: 'The places in the order of the visit. They can be anywhere on Earth.',
      items: {
        type: 'object',
        required: ['title'],
        properties: {
          title: {
            type: 'string',
            description: 'The exact title of the article about this place in the English Wikipedia, such as "Christ the Redeemer (statue)". The position comes from there.'
          },
          text: {
            type: 'string',
            maxLength: 600,
            description: 'One or two short sentences about why this place is in the tour. Only write facts that you are sure of. Without it, visitors read the start of the article.'
          },
          kind: {
            type: 'string',
            description: 'Only for a place that is not famous. "Landmark" is a building to look at, "Peak" a mountain, "Street" or "Square" a view along it, and "Viewpoint" the exact spot.'
          },
          hour: {
            type: 'number',
            minimum: 0,
            maximum: 1,
            description: 'Only when the light matters. 0 is sunrise, 0.5 is noon and 1 is sunset.'
          }
        }
      }
    }
  }
};

export async function findStops({ stops }: Plan): Promise<Stop[]> {
  const places = await locate(stops.map(({ title }) => title));
  const missing = stops.filter((_, i) => !places[i]).map(({ title }) => title);
  if (missing.length) {
    throw new Error(
      `No tour was made, because Wikipedia has no position for: ${missing.join('; ')}. Try the exact title of the article, or leave the place out and tell the user.`
    );
  }
  return Promise.all(
    stops.map(async ({ text, kind = 'Landmark', hour }, i) => {
      const place = places[i]!;
      const known = (await highlightsAround(place, NEAR)).find(({ title }) => title === place.title);
      const { title, lng, lat } = known ?? place;
      return { name: nameOf(title), kind: known?.kind ?? kind, title, text, lng, lat, hour };
    })
  );
}
