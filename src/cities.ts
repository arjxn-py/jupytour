import { RANGE, groundDistance, type Place } from './terrain';

export interface Look {
  walls: string[];
  roof: string;
  glass: string;
  frame: string;
  window: [width: number, height: number];
  spacing: [across: number, up: number];
  modernFrom: number;
  towersFrom: number;
  arched?: boolean;
  attic?: boolean;
}

type City = Place & { name: string; look: Partial<Look> };

const DEFAULT: Look = {
  walls: ['#e2dcd2', '#c9a98c', '#ebe7df', '#b7a596', '#dcc9a8', '#bfc0bf', '#b98d76', '#d9d3c6', '#cfc0a6'],
  roof: '#b3ada4',
  glass: '#5b6b78',
  frame: '#f3efe8',
  window: [1.2, 1.5],
  spacing: [2.9, 3.2],
  modernFrom: 22,
  towersFrom: 70
};

const CITIES: City[] = [
  {
    name: 'Agra',
    lng: 78.02,
    lat: 27.18,
    look: {
      walls: ['#c98d6e', '#d9b594', '#b9785c', '#e0cdb4', '#cfa283', '#d8c3a6'],
      roof: '#c9b59c',
      glass: '#51453d',
      frame: '#ead9c3',
      window: [1, 1.4],
      modernFrom: 16
    }
  },
  {
    name: 'Delhi',
    lng: 77.22,
    lat: 28.63,
    look: {
      walls: ['#d8c7ab', '#c9a07e', '#e2d6c2', '#b98a6c', '#cdbfa8', '#d6b594'],
      roof: '#bdb0a0',
      glass: '#54524f',
      window: [1.3, 1.4],
      modernFrom: 15
    }
  },
  {
    name: 'Istanbul',
    lng: 28.97,
    lat: 41.02,
    look: {
      walls: ['#d9b89a', '#e6d3b8', '#c98f74', '#d8c5a8', '#b9a58c', '#e3c7a2'],
      roof: '#ad7560',
      window: [1.1, 1.7],
      spacing: [2.5, 3.1],
      modernFrom: 24
    }
  },
  {
    name: 'Jaipur',
    lng: 75.82,
    lat: 26.92,
    look: {
      walls: ['#d8917a', '#c97b62', '#e8c9ae', '#cf8068', '#eadcc6', '#d99a80', '#bd6f58', '#e0a68c', '#d9bfa0'],
      roof: '#cfb9a2',
      glass: '#5a3f38',
      frame: '#f1dfcf',
      window: [1, 1.7],
      spacing: [2.4, 3],
      modernFrom: 16,
      arched: true
    }
  },
  {
    name: 'London',
    lng: -0.12,
    lat: 51.51,
    look: {
      walls: ['#b08a68', '#9b6b52', '#c9b697', '#d8cbb4', '#a87c60', '#bfae98'],
      roof: '#73777c',
      window: [1.1, 1.8],
      spacing: [2.6, 3.2],
      modernFrom: 28,
      towersFrom: 55
    }
  },
  {
    name: 'New York',
    lng: -73.98,
    lat: 40.75,
    look: {
      walls: ['#b28473', '#d5c8b4', '#a08375', '#ddd4c6', '#bfa896', '#b9b4ac'],
      roof: '#a5a19b',
      glass: '#5f7382',
      frame: '#d8cfc2',
      window: [1.3, 1.8],
      spacing: [2.9, 3.4],
      modernFrom: 45,
      towersFrom: 90
    }
  },
  {
    name: 'Paris',
    lng: 2.34,
    lat: 48.86,
    look: {
      walls: ['#f0e8d8', '#e8ddca', '#f4eee2', '#e2d7c5', '#ede4d4', '#e5dccd'],
      roof: '#98a2ab',
      window: [1.1, 2.1],
      spacing: [2.4, 3.1],
      modernFrom: 48,
      towersFrom: 90,
      attic: true
    }
  },
  {
    name: 'Rio de Janeiro',
    lng: -43.2,
    lat: -22.93,
    look: {
      walls: ['#e8d9bd', '#d9a382', '#f0e8da', '#c98a68', '#dfc6a0', '#e6cfc0'],
      roof: '#b98a72',
      window: [1.5, 1.5],
      modernFrom: 20
    }
  },
  {
    name: 'Rome',
    lng: 12.49,
    lat: 41.9,
    look: {
      walls: ['#deb58c', '#d3a07c', '#e8d0ab', '#c98f70', '#e2bf98', '#dcc7ac'],
      roof: '#b0765c',
      frame: '#efe3cd',
      window: [1.1, 1.9],
      spacing: [3, 3.6],
      modernFrom: 44
    }
  },
  {
    name: 'San Francisco',
    lng: -122.43,
    lat: 37.78,
    look: {
      walls: ['#e3cfae', '#cfd8d3', '#e6bfa6', '#d8cfe0', '#f0e6d2', '#bcd0d8'],
      roof: '#96918b',
      frame: '#ffffff',
      window: [1.3, 1.8],
      spacing: [2.7, 3.2],
      modernFrom: 30
    }
  },
  {
    name: 'Sydney',
    lng: 151.21,
    lat: -33.87,
    look: {
      walls: ['#c9a98a', '#d9cbb5', '#a9765c', '#e3ddd1', '#bdb3a4', '#cdb596'],
      roof: '#a3786a',
      modernFrom: 20,
      towersFrom: 60
    }
  },
  {
    name: 'Tokyo',
    lng: 139.75,
    lat: 35.68,
    look: {
      walls: ['#dcdad5', '#c9c7c2', '#e8e6e1', '#b9b6b0', '#d3cbc0', '#c2c7ca'],
      roof: '#a3a7a9',
      window: [1.7, 1.3],
      spacing: [2.6, 3.1],
      modernFrom: 14,
      towersFrom: 60
    }
  }
];

const looks = new Map(CITIES.map(city => [city, { ...DEFAULT, ...city.look }]));

export function lookAt(place: Place): Look {
  const city = CITIES.find(city => groundDistance(city, place) < RANGE);
  return city ? looks.get(city)! : DEFAULT;
}
