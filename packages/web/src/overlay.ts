import type { CustomLayerInterface, CustomRenderMethodInput, Map } from "maplibre-gl";
import { kmPerUnit, mercator, type Place } from "./domain/geo.js";
import { along, legsOf, positionAt, type Timeline } from "./domain/replay.js";
import type { Distances } from "./domain/rules.js";

const MASK_SIZE = 1024;
const ARC_LEGS = 24; // straight pieces in a jump's drawn arc

// One leg of the path as a soft capsule, drawn only as far as the replay has got.
const LEG_VERTEX = `#version 300 es
in vec3 a, b; // x, y from the origin, and the replay second
uniform mat4 matrix;
uniform float now, reach;
out vec2 p, from, to;
flat out float done;
void main() {
  // The whole leg's quad, however much is done: the mask keeps the highest value of each pixel,
  // so a part must round as the whole does.
  from = a.xy;
  to = b.xy;
  // A leg whose ends share one time is whole as soon as it is reached.
  done = now >= b.z ? 1.0 : clamp((now - a.z) / max(b.z - a.z, 1e-6), 0.0, 1.0);
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  p = mix(min(from, to) - reach, max(from, to) + reach, corner);
  gl_Position = now < a.z ? vec4(2.0, 2.0, 2.0, 1.0) : matrix * vec4(p, 0.0, 1.0);
}`;
// Red and green are two soft edges: the clearing, or the trail's line and glow.
const LEG_FRAGMENT = `#version 300 es
precision highp float;
in vec2 p, from, to;
flat in float done;
uniform vec4 edges;
out vec4 color;
void main() {
  vec2 d = to - from;
  float t = clamp(dot(p - from, d) / max(dot(d, d), 1e-20), 0.0, done);
  float far = distance(p, from + t * d);
  color = vec4(1.0 - smoothstep(edges.xz, edges.yw, vec2(far)), 0.0, 1.0);
}`;
// A quad over the whole world: first the dark with its clearing, then the trail.
const COVER_VERTEX = `#version 300 es
uniform mat4 matrix;
uniform vec2 origin;
uniform vec4 area; // the mask's corner and size
out vec2 uv, screen;
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 3.0 - 1.0 - origin;
  uv = (p - area.xy) / area.zw;
  gl_Position = matrix * vec4(p, 0.0, 1.0);
  screen = gl_Position.xy / gl_Position.w * 0.5 + 0.5;
}`;
const COVER_FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv, screen;
uniform sampler2D image;
uniform bool trail;
out vec4 color; // premultiplied
void main() {
  if (trail) {
    vec2 line = texture(image, screen).rg;
    float glow = line.g * line.g * 0.75;
    vec4 halo = vec4(vec3(0.35, 0.62, 1.0) * glow, glow);
    color = vec4(vec3(0.10, 0.45, 0.91) * line.r, line.r) + halo * (1.0 - line.r);
  } else {
    bool inside = uv == clamp(uv, 0.0, 1.0);
    float dark = 0.93 * (1.0 - (inside ? texture(image, uv).r : 0.0));
    color = vec4(vec3(0.03, 0.045, 0.095) * dark, dark);
  }
}`;

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const made = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
  }
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS))
    throw new Error(`Overlay shader failed: ${gl.getProgramInfoLog(made)}`);
  return { made, at: (name: string) => gl.getUniformLocation(made, name) };
}

/** A texture that can be drawn into. */
function canvas(gl: WebGL2RenderingContext) {
  const texture = gl.createTexture();
  const frame = gl.createFramebuffer();
  const resize = (width: number, height: number) => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  };
  const bind = (width: number, height: number) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, width, height);
  };
  const clear = (width: number, height: number) => {
    bind(width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };
  const free = () => (gl.deleteTexture(texture), gl.deleteFramebuffer(frame));
  return { texture, resize, bind, clear, free };
}

// A long path has too many points to pass to Math.min.
const least = (values: number[]) => values.reduce((a, b) => Math.min(a, b));
const most = (values: number[]) => values.reduce((a, b) => Math.max(a, b));

/** The index of the first value over a limit, in values that only rise. */
function firstOver(values: number[], limit: number) {
  let [low, high] = [0, values.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (values[middle]! > limit) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** The dark, the clearing and the glowing path, as one layer inside the map's own frame. */
export function overlay(
  map: Map,
  timeline: Timeline,
  second: () => number,
  distances: Distances,
): CustomLayerInterface {
  const origin = mercator(timeline.points[0]!);
  const local = (place: Place) => mercator(place).map((v, i) => v - origin[i]!) as [number, number];
  // One scale for the whole map, taken at the path's middle latitude. At the north and south ends the
  // drawn clearing is off by about 4% over Utah's 5 degrees, and 9% over Japan's journey.
  const lats = timeline.points.map((p) => p.lat);
  const kmUnit = kmPerUnit((least(lats) + most(lats)) / 2);
  const node = (p: Timeline["points"][number]) => [...local(p), p.at];
  const nodes = timeline.points.map(node);
  const ground = legsOf(timeline);
  const legs = ground.flatMap(({ a, b }) => [...node(a), ...node(b)]);
  // When each leg starts and ends. Both only rise.
  const leaves = ground.map(({ a }) => a.at);
  const arrives = ground.map(({ b }) => b.at);
  // Jumps are drawn apart, on the trail only.
  const arcs = timeline.points.flatMap((b, i) => {
    if (!b.jump) return [];
    const a = timeline.points[i - 1]!;
    const bend = (k: number) => {
      const t = k / ARC_LEGS;
      return [...local(along(a, b, t)), a.at + (b.at - a.at) * t];
    };
    return Array.from({ length: ARC_LEGS }, (_, k) => [...bend(k), ...bend(k + 1)]).flat();
  });

  // The mask covers the path and everything it can clear.
  const xs = nodes.map((n) => n[0]!);
  const ys = nodes.map((n) => n[1]!);
  const pad = distances.edge / kmUnit;
  const [left, top] = [least(xs) - pad, least(ys) - pad];
  const area = [left, top, most(xs) + pad - left, most(ys) + pad - top] as const;
  // Maps the mask's area onto the whole texture (column-major).
  const toMask = new Float32Array([
    2 / area[2],
    0,
    0,
    0,
    0,
    2 / area[3],
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    1,
  ]);
  toMask.set([(-2 * left) / area[2] - 1, (-2 * top) / area[3] - 1], 12);

  /** The map's matrix, moved to our origin here in double precision to avoid jitter. */
  const fromOrigin = (args: CustomRenderMethodInput) => {
    const m = Array.from(args.defaultProjectionData.mainMatrix);
    for (let i = 0; i < 4; i++) m[12 + i]! += m[i]! * origin[0] + m[4 + i]! * origin[1];
    return new Float32Array(m);
  };

  let setUp: ReturnType<typeof create> | undefined; // stays so when the setup fails
  let maskedAt = -1;
  let size = "";
  const create = (gl: WebGL2RenderingContext) => {
    const leg = program(gl, LEG_VERTEX, LEG_FRAGMENT);
    const cover = program(gl, COVER_VERTEX, COVER_FRAGMENT);
    const ends = ["a", "b"].map((name) => gl.getAttribLocation(leg.made, name));
    /** Points the bound array's two ends at its buffer, from the leg `first` on. */
    const point = (first: number) =>
      ends.forEach((location, i) =>
        gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 24, first * 24 + i * 12),
      );
    const upload = (data: number[]) => {
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      ends.forEach((location) => {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribDivisor(location, 1);
      });
      point(0);
      return { array, buffer, count: data.length / 6 };
    };
    const [path, jumps] = [upload(legs), upload(arcs)];
    const bare = gl.createVertexArray(); // no buffers: constant or generated vertices
    gl.bindVertexArray(null);
    const mask = canvas(gl);
    mask.resize(MASK_SIZE, MASK_SIZE);
    return { leg, cover, path, jumps, bare, ends, point, mask, trail: canvas(gl) };
  };

  return {
    id: "overlay",
    type: "custom",
    onAdd(_map, gl) {
      setUp = create(gl as WebGL2RenderingContext);
    },
    // MapLibre keeps a layer whose onAdd threw, and goes on calling it.
    onRemove(_map, context) {
      if (!setUp) return;
      const { leg, cover, path, jumps, bare, mask, trail } = setUp;
      const gl = context as WebGL2RenderingContext;
      [path.array, jumps.array, bare].forEach((array) => gl.deleteVertexArray(array));
      [path.buffer, jumps.buffer].forEach((buffer) => gl.deleteBuffer(buffer));
      [leg, cover].forEach(({ made }) => gl.deleteProgram(made));
      [mask, trail].forEach(({ free }) => free());
    },
    prerender(gl, args) {
      if (!setUp) return;
      const { leg, path, jumps, bare, ends, point, mask, trail } = setUp;
      const now = second();
      const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
      const draw = (
        matrix: Float32Array,
        reach: number,
        edges: number[],
        { array, count } = path,
      ) => {
        gl.bindVertexArray(array);
        gl.uniformMatrix4fv(leg.at("matrix"), false, matrix);
        gl.uniform1f(leg.at("reach"), reach);
        gl.uniform4fv(leg.at("edges"), edges);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      };
      gl.useProgram(leg.made);
      gl.uniform1f(leg.at("now"), now);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX); // overlapping legs don't add up
      if (now !== maskedAt) {
        // Forward, the mask keeps what it has and gains the legs since: a long path has too many
        // to draw again in every frame. WebGL 2 has no first instance, so the pointers move.
        const back = now < maskedAt;
        const first = back ? 0 : firstOver(arrives, maskedAt);
        maskedAt = now;
        mask[back ? "clear" : "bind"](MASK_SIZE, MASK_SIZE);
        const [clear, edge] = [distances.clear / kmUnit, distances.edge / kmUnit];
        const added = { ...path, count: firstOver(leaves, now) - first };
        gl.bindVertexArray(path.array);
        gl.bindBuffer(gl.ARRAY_BUFFER, path.buffer);
        point(first);
        draw(toMask, edge, [clear, edge, clear, edge], added);
        point(0); // the trail is drawn whole
      }
      if (size !== `${width}x${height}`) {
        size = `${width}x${height}`;
        trail.resize(width, height);
      }
      trail.clear(width, height);
      const px = 1 / (512 * 2 ** map.getZoom()); // one screen pixel in Mercator units
      const matrix = fromOrigin(args);
      draw(matrix, 9 * px, [1.6 * px, 2.6 * px, 0, 9 * px]);
      draw(matrix, 3 * px, [-2, -1, -2.5 * px, 3 * px], jumps); // no solid line, a weak glow
      // The head: one leg of no length, at the current position.
      const head = local(positionAt(timeline, now));
      gl.bindVertexArray(bare);
      for (const location of ends) gl.vertexAttrib3f(location, head[0], head[1], 0);
      gl.uniformMatrix4fv(leg.at("matrix"), false, matrix);
      gl.uniform1f(leg.at("reach"), 16 * px);
      gl.uniform4f(leg.at("edges"), 3.5 * px, 5 * px, 0, 16 * px);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.blendEquation(gl.FUNC_ADD);
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    render(gl, args) {
      if (!setUp) return;
      const { cover, bare, mask, trail } = setUp;
      gl.useProgram(cover.made);
      gl.bindVertexArray(bare);
      gl.uniformMatrix4fv(cover.at("matrix"), false, fromOrigin(args));
      gl.uniform2f(cover.at("origin"), ...origin);
      gl.uniform4f(cover.at("area"), ...area);
      gl.activeTexture(gl.TEXTURE0);
      [mask, trail].forEach(({ texture }, i) => {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(cover.at("trail"), i);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      });
      gl.bindVertexArray(null);
    },
  };
}
