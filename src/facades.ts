import type { Map as MapLibre } from 'maplibre-gl';
import { Color } from 'three';

import type { Look } from './cities';

const WALL_VARYINGS = `
  highp vec4 jupytour_wall;
  DIRECTION highp float jupytour_square;
  flat DIRECTION highp vec4 jupytour_part;
  flat DIRECTION highp vec4 jupytour_grid;
  DIRECTION highp vec3 jupytour_light;`;

const DECLARED = (direction: 'in' | 'out') =>
  `${direction}${WALL_VARYINGS.replaceAll('DIRECTION', direction)}
  uniform highp float jupytour_on;
  uniform highp vec3 jupytour_roof;
  uniform highp vec4 jupytour_window;
  uniform highp vec4 jupytour_rules;
  const float STREET = 0.0, HOUSE = 1.0, HALL = 2.0, OFFICES = 3.0, FLATS = 4.0, GLASS = 5.0;`;

const VERTEX_START = `
  float jupytour_base = max(0.0, base);
  float jupytour_height = max(0.0, height);
  float jupytour_code = floor(fract(jupytour_height) * 10000.0 + 0.5);
  float jupytour_width = floor(jupytour_code / 10.0);
  float jupytour_seed = (mod(jupytour_code, 10.0) + 0.5) / 10.0;
  float jupytour_other = fract(jupytour_seed * 3.7 + jupytour_width * 0.37);
  float jupytour_tall = jupytour_height * (0.85 + 0.3 * jupytour_other);
  float jupytour_type =
    jupytour_height < 14.0 && jupytour_width > 32.0 ? HALL
    : jupytour_height < 10.0 && jupytour_width < 20.0 ? HOUSE
    : jupytour_tall < jupytour_rules.y || jupytour_seed < 0.25 ? STREET
    : jupytour_tall > jupytour_rules.z && jupytour_width > 40.0 * jupytour_other ? GLASS
    : jupytour_height > 1.5 * jupytour_width ? FLATS
    : OFFICES;
  if (jupytour_on > 0.0) {
    bool isPlain = jupytour_type >= HALL;
    vec3 concrete = mix(vec3(0.7, 0.69, 0.67), vec3(0.94, 0.94, 0.92), jupytour_other);
    if (normal.z != 0.0) {
      color.rgb = mix(color.rgb, mix(jupytour_roof, concrete, isPlain ? 0.65 : 0.0), 0.8) * (0.82 + 0.3 * jupytour_other);
    } else {
      color.rgb = mix(color.rgb, concrete, isPlain ? 0.5 : 0.0) * (0.88 + 0.2 * jupytour_other);
    }
  }`;

const VERTEX_END = `
  highp vec4 jupytour_tile = u_projection_tile_mercator_coords;
  float jupytour_metres = jupytour_tile.z * 40075016.7 / cosh(3.14159265 * (1.0 - 2.0 * jupytour_tile.y));
  float jupytour_along = float(a_normal_ed.w);
  jupytour_square = jupytour_along * jupytour_along;
  float jupytour_up = (a_normal_ed.x & 1) == 1 ? jupytour_height - jupytour_base : jupytour_base > 0.0 ? 0.0 : -10.0;
  jupytour_wall = vec4(jupytour_along, jupytour_up, normal.z == 0.0 ? jupytour_height - jupytour_base : 0.0, jupytour_base);
  jupytour_part = vec4(jupytour_seed, jupytour_along, jupytour_type, jupytour_metres);
  vec2 jupytour_size = jupytour_window.xy * vec2(0.88 + 0.3 * jupytour_other, 0.9 + 0.2 * jupytour_seed);
  vec2 jupytour_cell = jupytour_window.zw * vec2(0.88 + 0.24 * jupytour_seed, 1.0);
  jupytour_grid =
    jupytour_type == HOUSE ? vec4(jupytour_cell * vec2(1.3, 0.95), jupytour_size * vec2(1.0, 0.8))
    : jupytour_type == HALL ? vec4(6.5, 40.0, 4.8, 1.7)
    : jupytour_type == OFFICES ? vec4(3.0 + 1.6 * jupytour_other, 3.5, 5.0, 1.5 + 0.5 * jupytour_seed)
    : jupytour_type == FLATS ? vec4(3.6 + jupytour_other, 3.1, 2.4 + 0.7 * jupytour_other, 2.2)
    : jupytour_type == GLASS ? vec4(1.7, 3.8, 1.52, 3.1)
    : jupytour_width < 11.0 ? vec4(jupytour_cell * vec2(0.86, 1.0), jupytour_size * vec2(0.92, 1.12))
    : jupytour_width > 30.0 ? vec4(jupytour_cell * vec2(1.2, 1.06), jupytour_size * vec2(1.25, 1.0))
    : vec4(jupytour_cell, jupytour_size);
  jupytour_light = v_color.rgb / max(color.rgb, vec3(0.05));`;

const FRAGMENT = `
  uniform highp vec3 jupytour_glass;
  uniform highp vec3 jupytour_frame;
  uniform highp float jupytour_night;

  float jupytour_random(vec2 at) {
    return fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453);
  }

  float jupytour_opening(vec2 at, vec2 size, float arch, vec2 soft) {
    float top = size.y - arch * (size.x - sqrt(max(0.0, size.x * size.x - at.x * at.x)));
    vec2 inside = smoothstep(-soft, soft, vec2(size.x - abs(at.x), min(at.y + size.y, top - at.y)));
    return inside.x * inside.y;
  }

  // The corners of a triangle only know their own distance along the wall. Its square is mixed between them
  // in another way than the distance, and that gives away where the other end of the wall is.
  vec2 jupytour_ends() {
    float along = jupytour_wall.x - jupytour_part.y;
    float other = (jupytour_square - jupytour_part.y * jupytour_part.y) / (abs(along) < 0.5 ? 0.5 : along);
    float end = floor(other - jupytour_part.y + 0.5);
    return vec2(min(end, jupytour_part.y), max(end, jupytour_part.y)) * jupytour_part.w;
  }

  vec3 jupytour_facade(vec3 plain) {
    float seed = jupytour_part.x;
    float type = jupytour_part.z;
    float tall = jupytour_wall.z;
    bool isTower = type == GLASS;
    vec2 cell = jupytour_grid.xy;
    vec2 ends = jupytour_ends();
    float corner = isTower ? 0.1 : 0.5;
    float wide = ends.y - ends.x - 2.0 * corner;
    vec2 place = vec2(jupytour_wall.x * jupytour_part.w - ends.x - corner, jupytour_wall.y);
    cell = vec2(wide / max(1.0, floor(wide / cell.x + 0.3)), tall / max(1.0, floor(tall / cell.y + 0.5)));
    vec2 id = floor(place / cell);
    vec2 at = place - (id + 0.5) * cell;
    vec2 soft = fwidth(vec2(jupytour_wall.x * jupytour_part.w, jupytour_wall.y)) * 0.6;
    vec2 size = jupytour_grid.zw * 0.5;
    float arch = type < HALL ? jupytour_rules.x : 0.0;
    bool isShop = id.y == 0.0 && jupytour_wall.w == 0.0 && tall > 11.0 && !isTower;
    if (isShop) {
      size = vec2(cell.x * 0.4, cell.y * 0.38);
    }
    size.y = min(size.y, cell.y * 0.42);
    size.x = min(size.x, cell.x * (type == OFFICES ? 0.49 : 0.45));
    float isBuilt = step(0.0, id.y) * step(2.4, tall) * step(0.0, place.x) * step(place.x, wide) * step(1.2, wide);
    float far = smoothstep(0.25, 0.7, max(soft.x / cell.x, soft.y / cell.y));
    float cover = 4.0 * size.x * size.y / (cell.x * cell.y);
    float opening = mix(jupytour_opening(at, size, arch, soft), cover, far) * isBuilt;
    float frame = jupytour_opening(at, size + 0.16, arch, soft) * (1.0 - far) * isBuilt;

    if (jupytour_rules.w > 0.0 && jupytour_wall.w == 0.0 && tall > 9.0 && type == STREET && place.y > tall - cell.y) {
      plain = jupytour_roof * jupytour_light * 0.9;
    }
    vec3 wall = plain * mix(0.82, 1.03, smoothstep(0.0, 8.0, jupytour_wall.y + jupytour_wall.w));
    wall *= 1.0 - 0.1 * (1.0 - smoothstep(0.1, 0.1 + soft.y, cell.y * 0.5 - abs(at.y))) * (1.0 - far) * isBuilt;
    float light = mix(jupytour_random(id + seed * 91.0), 0.5, far);
    vec3 tint = seed < 0.45 ? vec3(0.36, 0.5, 0.6) : seed < 0.65 ? vec3(0.4, 0.52, 0.5) : seed < 0.9 ? vec3(0.55, 0.6, 0.64) : vec3(0.47, 0.41, 0.36);
    vec3 glass = isTower ? tint : jupytour_glass;
    glass *= 0.75 + 0.6 * light + 0.25 * at.y / cell.y * (1.0 - far);
    if (type == FLATS && !isShop) {
      vec3 balcony = mix(plain / max(jupytour_light, 0.05), vec3(0.95), 0.4);
      glass = mix(glass, balcony, mix(1.0 - smoothstep(-soft.y, soft.y, at.y + size.y * 0.3), 0.35, far));
    }
    if (type < HALL) {
      wall = mix(wall, jupytour_frame * jupytour_light, frame * 0.75);
    }
    float awake = jupytour_random(id * 1.7 + seed * 37.0 + 5.0);
    float lamp = mix(step(1.0 - 0.45 * jupytour_night, isShop ? 1.0 : awake), 0.7 * jupytour_night, far) * step(0.01, jupytour_night);
    vec3 lit = mix(vec3(1.0, 0.7, 0.36), vec3(1.0, 0.88, 0.66), light);
    return mix(wall, mix(glass * jupytour_light, lit, lamp * min(1.0, jupytour_night * 1.4)), opening);
  }`;

interface Facades {
  programs: Set<WebGLProgram>;
  look?: Look;
  night?: number;
}

const contexts = new WeakMap<WebGL2RenderingContext, Facades>();

function withWindows(vertex: string, fragment: string): [string, string] | undefined {
  const start = /vec3 normal\s*=\s*vec3\(a_normal_ed\.xyz\);/;
  const colour = /(?:in|out) vec4 v_color;/;
  const output = /fragColor\s*=\s*v_color;/;
  if (![start, colour].every(part => part.test(vertex)) || ![colour, output].every(part => part.test(fragment))) {
    return undefined;
  }
  const end = vertex.lastIndexOf('}');
  return [
    `${vertex.slice(0, end)}${VERTEX_END}\n}`
      .replace(start, found => found + VERTEX_START)
      .replace(colour, found => found + DECLARED('out')),
    fragment
      .replace(colour, found => found + DECLARED('in') + FRAGMENT)
      .replace(/\}\s*$/, `
        if (jupytour_on > 0.0 && jupytour_wall.z > 0.0) {
          float sunny = smoothstep(0.55, 0.95, jupytour_light.g / max(fragColor.a, 0.01));
          vec3 warmth = mix(vec3(1.05, 1.1, 1.2), vec3(1.2, 1.13, 1.02), sunny);
          fragColor.rgb = min(jupytour_facade(fragColor.rgb) * warmth, vec3(fragColor.a));
        }
      }`)
  ];
}

function paint(gl: WebGL2RenderingContext, program: WebGLProgram, { look, night = 0 }: Facades): void {
  const before = gl.getParameter(gl.CURRENT_PROGRAM);
  const at = (name: string) => gl.getUniformLocation(program, `jupytour_${name}`);
  const colour = (name: string, value: string) =>
    gl.uniform3fv(at(name), new Color().setStyle(value, '').toArray());
  gl.useProgram(program);
  gl.uniform1f(at('on'), look ? 1 : 0);
  gl.uniform1f(at('night'), night);
  if (look) {
    colour('roof', look.roof);
    colour('glass', look.glass);
    colour('frame', look.frame);
    gl.uniform4f(at('window'), ...look.window, ...look.spacing);
    gl.uniform4f(at('rules'), look.arched ? 1 : 0, look.modernFrom, look.towersFrom, look.attic ? 1 : 0);
  }
  gl.useProgram(before);
}

function prepare(gl: WebGL2RenderingContext): Facades {
  const facades: Facades = { programs: new Set() };
  const link = gl.linkProgram;
  const write = (shaders: WebGLShader[], sources: string[]) =>
    shaders.forEach((shader, i) => {
      gl.shaderSource(shader, sources[i]);
      gl.compileShader(shader);
    });
  gl.linkProgram = program => {
    const shaders = [...(gl.getAttachedShaders(program) ?? [])].sort(
      (a, b) => gl.getShaderParameter(b, gl.SHADER_TYPE) - gl.getShaderParameter(a, gl.SHADER_TYPE)
    );
    const plain = shaders.map(shader => gl.getShaderSource(shader) ?? '');
    const windows = withWindows(plain[0] ?? '', plain[1] ?? '');
    if (!windows) {
      link.call(gl, program);
      return;
    }
    write(shaders, windows);
    link.call(gl, program);
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
      facades.programs.add(program);
      paint(gl, program, facades);
    } else {
      console.warn('Buildings are drawn without windows.', gl.getProgramInfoLog(program), ...shaders.map(shader => gl.getShaderInfoLog(shader)));
      write(shaders, plain);
      link.call(gl, program);
    }
  };
  return facades;
}

export function dress(map: MapLibre, change: Pick<Facades, 'look'> | Pick<Facades, 'night'>): void {
  const gl = map.getCanvas().getContext('webgl2');
  if (!gl) {
    return;
  }
  const facades = contexts.get(gl) ?? prepare(gl);
  contexts.set(gl, facades);
  Object.assign(facades, change);
  facades.programs.forEach(program => {
    if (gl.isProgram(program)) {
      paint(gl, program, facades);
    } else {
      facades.programs.delete(program);
    }
  });
  map.triggerRepaint();
}
