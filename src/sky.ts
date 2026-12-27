import type { CustomLayerInterface } from 'maplibre-gl';
import { Matrix4, Vector4, type Vector3 } from 'three';

import { towards, type Air, type Sun } from './sun';

const FROM_ZOOM = 9;
const CORNERS = [[-1, -1], [3, -1], [-1, 3]];

const VERTEX = `#version 300 es
  in vec2 corner;
  in vec3 ray;
  out vec3 way;
  void main() {
    way = ray;
    gl_Position = vec4(corner, 0.999999, 1.0);
  }`;

const FRAGMENT = `#version 300 es
  precision highp float;
  in vec3 way;
  out vec4 colour;
  uniform vec3 sun;
  uniform vec3 glow;
  uniform vec3 light;
  uniform float low;

  float random(vec2 at) {
    vec3 mixed = fract(vec3(at.xyx) * 0.1031);
    mixed += dot(mixed, mixed.yzx + 33.33);
    return fract((mixed.x + mixed.y) * mixed.z);
  }

  float noise(vec2 at) {
    vec2 cell = floor(at);
    vec2 part = fract(at);
    part = part * part * (3.0 - 2.0 * part);
    return mix(
      mix(random(cell), random(cell + vec2(1.0, 0.0)), part.x),
      mix(random(cell + vec2(0.0, 1.0)), random(cell + 1.0), part.x),
      part.y
    );
  }

  float clouds(vec2 at) {
    float total = 0.0;
    float weight = 0.5;
    for (int i = 0; i < 5; i++) {
      total += weight * noise(at);
      at = mat2(1.6, 1.2, -1.2, 1.6) * at + 7.1;
      weight *= 0.5;
    }
    return total;
  }

  void main() {
    vec3 look = normalize(way);
    vec2 above = look.xy / (max(look.z, 0.0) + 0.12) * vec2(1.3, 1.7);
    float cover = smoothstep(0.5, 0.78, clouds(above)) * smoothstep(0.02, 0.2, look.z) * 0.8;
    float shade = clouds(above + sun.xy * 0.18);
    float close = max(0.0, dot(look, sun));
    vec3 cloud = mix(vec3(1.0), vec3(0.78, 0.83, 0.9), smoothstep(0.45, 0.85, shade)) * light;
    cloud = mix(cloud, glow, low * pow(close, 3.0) * 0.8);
    float shine = pow(close, 60.0) * 0.35 + pow(close, 900.0) * 0.6 + smoothstep(0.99985, 0.99992, close);
    shine += low * pow(close, 5.0) * 0.75 * exp(-5.0 * max(0.0, look.z));
    shine = min(1.0, shine) * smoothstep(-0.02, 0.0, look.z);
    float alpha = cover + shine * (1.0 - cover);
    vec3 disc = mix(glow, vec3(1.0, 0.97, 0.88), smoothstep(0.9994, 0.9999, close));
    colour = vec4(cloud * cover + disc * shine * (1.0 - cover), alpha);
  }`;

const GROUND = `#version 300 es
  precision highp float;
  uniform vec3 light;
  out vec4 colour;
  void main() {
    colour = vec4(light, 1.0);
  }`;

function programOf(gl: WebGL2RenderingContext, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, 'corner');
  gl.bindAttribLocation(program, 1, 'ray');
  gl.linkProgram(program);
  return program;
}

type Paint = (gl: WebGL2RenderingContext, at: (name: string) => WebGLUniformLocation | null) => void;

function layerOf(id: string, fragment: string, paint: Paint): CustomLayerInterface {
  let program: WebGLProgram;
  let buffer: WebGLBuffer;
  let vertices: WebGLVertexArrayObject;
  let zoom: () => number;

  return {
    id,
    type: 'custom',
    renderingMode: '3d',
    onAdd: (map, context) => {
      const gl = context as WebGL2RenderingContext;
      zoom = () => map.getZoom();
      program = programOf(gl, fragment);
      buffer = gl.createBuffer();
      vertices = gl.createVertexArray();
      gl.bindVertexArray(vertices);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 20, 0);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 20, 8);
      gl.bindVertexArray(null);
    },
    onRemove: (_, context) => {
      const gl = context as WebGL2RenderingContext;
      gl.deleteProgram(program);
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vertices);
    },
    render: (context, { defaultProjectionData }) => {
      if (zoom() < FROM_ZOOM) {
        return;
      }
      const gl = context as WebGL2RenderingContext;
      const back = new Matrix4().fromArray(defaultProjectionData.fallbackMatrix).invert();
      const rays = CORNERS.map(([x, y]) => {
        const [near, far] = [-1, 1].map(depth => {
          const { x: east, y: south, z: up, w } = new Vector4(x, y, depth, 1).applyMatrix4(back);
          return [east / w, -south / w, up / w];
        });
        return far.map((value, i) => value - near[i]);
      });
      const longest = Math.max(...rays.flat().map(Math.abs));
      const data = CORNERS.flatMap((corner, i) => [...corner, ...rays[i].map(value => value / longest)]);
      gl.useProgram(program);
      gl.bindVertexArray(vertices);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);
      paint(gl, name => gl.getUniformLocation(program, name));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    }
  };
}

export class Sky {
  readonly layer = layerOf('jupytour-sky', FRAGMENT, (gl, at) => {
    gl.uniform3fv(at('sun'), this.sun.toArray());
    gl.uniform3fv(at('glow'), this.air.glow.toArray());
    gl.uniform3fv(at('light'), this.air.ground.toArray());
    gl.uniform1f(at('low'), this.air.low);
  });
  // The photos of the ground were taken by day, so this darkens and colours everything that is drawn before it.
  readonly ground = layerOf('jupytour-dusk', GROUND, (gl, at) => {
    gl.depthFunc(gl.GREATER);
    gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    gl.uniform3fv(at('light'), this.air.ground.toArray());
  });
  private sun: Vector3;
  private air: Air;

  show(sun: Sun, air: Air): void {
    this.sun = towards(sun);
    this.air = air;
  }
}
