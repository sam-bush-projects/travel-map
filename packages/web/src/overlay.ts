import type { CustomLayerInterface, CustomRenderMethodInput, Map } from "maplibre-gl";
import { kmPerUnit, MAX_LAT, mercator, type Place } from "./domain/geo.js";
import { along, legsOf, positionAt, type Timeline } from "./domain/replay.js";
import type { Distances } from "./domain/rules.js";

const ARC_LEGS = 24; // straight pieces in a jump's drawn arc

// One leg of the path as a soft capsule, drawn only as far as the replay has got. For the ground
// it clears, the reach and the edges are in km. For the trail they are in Mercator units.
const EARTH = `
uniform bool ground;
uniform float north, around, least; // the origin's y, the equator in km, and units to a km at least
// Mercator units in a km of ground at a y from the origin. The cosine of its latitude is 1 / cosh.
float unit(float y) {
  return max(cosh(radians(180.0) * (1.0 - 2.0 * (y + north))) / around, least);
}`;
const LEG_VERTEX = `#version 300 es
in vec3 a, b; // x, y from the origin, and the replay second
uniform mat4 matrix;
uniform float now, reach;
out vec2 p, from, to;
flat out float done;
${EARTH}
void main() {
  from = a.xy;
  to = b.xy;
  // A leg whose ends share one time is whole as soon as it is reached.
  done = now >= b.z ? 1.0 : clamp((now - a.z) / max(b.z - a.z, 1e-6), 0.0, 1.0);
  float r = reach;
  if (ground) {
    // A km is longest at the end nearest a pole, and longer still as far again towards it.
    float end = abs(from.y + north - 0.5) > abs(to.y + north - 0.5) ? from.y : to.y;
    float pole = sign(end + north - 0.5);
    r = reach * unit(end);
    for (int i = 0; i < 2; i++) r = reach * unit(end + pole * r);
    r *= 1.05;
  }
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  p = mix(min(from, to) - r, max(from, to) + r, corner);
  gl_Position = now < a.z ? vec4(2.0, 2.0, 2.0, 1.0) : matrix * vec4(p, 0.0, 1.0);
}`;
// The ground: red falls evenly from 1 at the clearing's end to 0 at the edge's. The cover curves
// it, as `clearness()` does: an even slope stays true when the texture is enlarged.
// The trail: red and green are two soft edges, its line and its glow.
const LEG_FRAGMENT = `#version 300 es
precision highp float;
in vec2 p, from, to;
flat in float done;
uniform vec4 edges;
out vec4 color;
${EARTH}
void main() {
  vec2 d = to - from;
  float t = clamp(dot(p - from, d) / max(dot(d, d), 1e-20), 0.0, done);
  float far = distance(p, from + t * d);
  if (ground) {
    float km = far / unit(p.y); // at this point's own latitude
    color = vec4(clamp((edges.y - km) / (edges.y - edges.x), 0.0, 1.0), 0.0, 0.0, 1.0);
  } else color = vec4(1.0 - smoothstep(edges.xz, edges.yw, vec2(far)), 0.0, 1.0);
}`;
// A quad over the whole screen: first the dark with its clearing, then the trail.
const COVER_VERTEX = `#version 300 es
out vec2 screen;
void main() {
  screen = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(screen * 2.0 - 1.0, 0.0, 1.0);
}`;
const COVER_FRAGMENT = `#version 300 es
precision highp float;
in vec2 screen;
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
    float dark = 0.93 * (1.0 - smoothstep(0.0, 1.0, texture(image, screen).r));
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
  let size = "";
  /** Makes the texture this size, and empties it, ready to be drawn into. */
  const clear = (width: number, height: number) => {
    if (size !== `${width}x${height}`) {
      size = `${width}x${height}`;
      resize(width, height);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };
  const resize = (width: number, height: number) => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  };
  const free = () => (gl.deleteTexture(texture), gl.deleteFramebuffer(frame));
  return { texture, clear, free };
}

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
  leastPx: number, // the clearing is never narrower than this to each side, in the map's pixels
): CustomLayerInterface {
  const origin = mercator(timeline.points[0]!);
  const local = (place: Place) => mercator(place).map((v, i) => v - origin[i]!) as [number, number];
  const node = (p: Timeline["points"][number]) => [...local(p), p.at];
  const ground = legsOf(timeline);
  const legs = ground.flatMap(({ a, b }) => [...node(a), ...node(b)]);
  const leaves = ground.map(({ a }) => a.at); // when each leg starts: it only rises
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

  // How far the path spreads, from the origin in x, and in latitude. Some files are too long to
  // spread into one call.
  let [left, right, lat] = [0, 0, 0];
  for (const data of [legs, arcs])
    for (let i = 0; i < data.length; i += 3)
      [left, right] = [Math.min(left, data[i]!), Math.max(right, data[i]!)];
  for (const point of timeline.points) lat = Math.max(lat, Math.abs(point.lat));

  /** The map's matrix, moved to our origin here in double precision to avoid jitter. */
  const fromOrigin = (args: CustomRenderMethodInput, world: number) => {
    const m = Array.from(args.defaultProjectionData.mainMatrix);
    for (let i = 0; i < 4; i++) m[12 + i]! += m[i]! * (origin[0] + world) + m[4 + i]! * origin[1];
    return new Float32Array(m);
  };

  /**
   * A matrix for each copy of the world, side by side, whose path is on screen or within `room`
   * of it, in Mercator units. A copy out of view costs nothing.
   */
  const copies = (args: CustomRenderMethodInput, room: number) => {
    const middle = mercator({ lon: map.getCenter().lng, lat: 0 })[0] - origin[0];
    const half = map.getContainer().clientWidth / (1024 * 2 ** map.getZoom()) + room;
    const first = Math.ceil(middle - half - right);
    const count = Math.max(0, Math.floor(middle + half - left) - first + 1);
    return Array.from({ length: count }, (_, i) => fromOrigin(args, first + i));
  };

  let setUp: ReturnType<typeof create> | undefined; // stays so when the setup fails
  const create = (gl: WebGL2RenderingContext) => {
    const leg = program(gl, LEG_VERTEX, LEG_FRAGMENT);
    const cover = program(gl, COVER_VERTEX, COVER_FRAGMENT);
    const ends = ["a", "b"].map((name) => gl.getAttribLocation(leg.made, name));
    const upload = (data: number[]) => {
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      ends.forEach((location, i) => {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribDivisor(location, 1);
        gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 24, i * 12);
      });
      return { array, buffer, count: data.length / 6 };
    };
    const [path, jumps] = [upload(legs), upload(arcs)];
    const bare = gl.createVertexArray(); // no buffers: constant or generated vertices
    gl.bindVertexArray(null);
    return { leg, cover, path, jumps, bare, ends, cleared: canvas(gl), trail: canvas(gl) };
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
      const { leg, cover, path, jumps, bare, cleared, trail } = setUp;
      const gl = context as WebGL2RenderingContext;
      [path.array, jumps.array, bare].forEach((array) => gl.deleteVertexArray(array));
      [path.buffer, jumps.buffer].forEach((buffer) => gl.deleteBuffer(buffer));
      [leg, cover].forEach(({ made }) => gl.deleteProgram(made));
      [cleared, trail].forEach(({ free }) => free());
    },
    prerender(gl, args) {
      if (!setUp) return;
      const { leg, path, jumps, bare, ends, cleared, trail } = setUp;
      const now = second();
      const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
      const px = 1 / (512 * 2 ** map.getZoom()); // one pixel of the map in Mercator units
      const floor = (leastPx * px) / distances.clear; // Mercator units in a km, at least
      // The ground is drawn smaller: a wide clearing for each leg of a long path is too much to
      // fill. The size is halved until the edge is 12 to 24 texels from the path.
      const unit = Math.max(1 / kmPerUnit(map.getCenter().lat), floor);
      const texels = ((distances.edge * unit) / px) * map.getPixelRatio();
      const small = 2 ** Math.max(0, Math.floor(Math.log2(texels / 12)));
      const { clear, edge } = distances;
      // Room for the clearing, at its widest near a pole, and for the head's glow.
      const room = Math.max(edge / kmPerUnit(Math.min(MAX_LAT, lat + 1)), edge * floor, 16 * px);
      const matrices = copies(args, room);
      const draw = (reach: number, edges: number[], { array, count } = path) => {
        gl.bindVertexArray(array);
        gl.uniform1f(leg.at("reach"), reach);
        gl.uniform4fv(leg.at("edges"), edges);
        for (const matrix of matrices) {
          gl.uniformMatrix4fv(leg.at("matrix"), false, matrix);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
        }
      };
      gl.useProgram(leg.made);
      gl.uniform1f(leg.at("now"), now);
      gl.uniform1f(leg.at("north"), origin[1]);
      gl.uniform1f(leg.at("around"), kmPerUnit(0));
      gl.uniform1f(leg.at("least"), floor);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX); // overlapping legs don't add up
      cleared.clear(Math.ceil(width / small), Math.ceil(height / small));
      gl.uniform1i(leg.at("ground"), 1);
      draw(edge, [clear, edge, 0, 0], { ...path, count: firstOver(leaves, now) });
      gl.uniform1i(leg.at("ground"), 0);
      trail.clear(width, height);
      draw(9 * px, [1.6 * px, 2.6 * px, 0, 9 * px]);
      draw(3 * px, [-2, -1, -2.5 * px, 3 * px], jumps); // no solid line, a weak glow
      // The head: one leg of no length, at the current position.
      const head = local(positionAt(timeline, now));
      gl.bindVertexArray(bare);
      for (const location of ends) gl.vertexAttrib3f(location, head[0], head[1], 0);
      gl.uniform1f(leg.at("reach"), 16 * px);
      gl.uniform4f(leg.at("edges"), 3.5 * px, 5 * px, 0, 16 * px);
      for (const matrix of matrices) {
        gl.uniformMatrix4fv(leg.at("matrix"), false, matrix);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.blendEquation(gl.FUNC_ADD);
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    render(gl) {
      if (!setUp) return;
      const { cover, bare, cleared, trail } = setUp;
      gl.useProgram(cover.made);
      gl.bindVertexArray(bare);
      gl.activeTexture(gl.TEXTURE0);
      [cleared, trail].forEach(({ texture }, i) => {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(cover.at("trail"), i);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      });
      gl.bindVertexArray(null);
    },
  };
}
