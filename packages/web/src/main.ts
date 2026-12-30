import { LngLat, Map, setWorkerUrl, type MapOptions } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerFile from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { keepAwake } from "./awake.js";
import { replayControls } from "./controls.js";
import { areasOf } from "./domain/areas.js";
import { camera, fitted, tour } from "./domain/camera.js";
import { fromMercator, mercator } from "./domain/geo.js";
import { parseJourney } from "./domain/journey.js";
import { pace } from "./domain/pace.js";
import { regionFrom } from "./domain/regions.js";
import { buildTimeline, positionAt, type Journey } from "./domain/replay.js";
import { CLOSEST_ZOOM, LEAST_CLEAR_PX } from "./domain/rules.js";
import { follower } from "./follow.js";
import { iconLayer, type Landmark } from "./icons.js";
import { fileChooser } from "./import.js";
import { overlay } from "./overlay.js";
import { baseStyle, worldStyle } from "./style.js";
import { serveWorld } from "./world.js";

const region = regionFrom(location.search);
document.title = region.title;
// As written, the links are the front page's. On another map's page, its own leads to the world.
const own = document.querySelector<HTMLAnchorElement>(`nav a[href="./?region=${region.id}"]`);
if (own) {
  own.href = "./";
  own.textContent = "World";
}
// Absolute URLs: the site sits under a sub-path, and the blob worker can't resolve relative ones.
const data = new URL(region.folder, document.baseURI).href;

const alert = document.querySelector<HTMLElement>('[role="alert"]')!;
let failed = false;
let player: ReturnType<typeof replayControls> | null = null; // made once there is a journey
let chooser: ReturnType<typeof fileChooser> | null = null; // its button is off until then

/** Says why there is no replay, and stops it. */
function show(error: unknown) {
  failed = true;
  player?.disable();
  chooser?.disable();
  const reason = error instanceof Error ? error.message : String(error);
  alert.textContent = `The replay can't be shown. ${reason}`;
  alert.hidden = false;
}

/** For a failure that leaves nothing to carry on with. */
function fail(error: unknown): never {
  show(error);
  throw error;
}

/** For a file whose loss leaves a gap: the replay carries on. */
function missing(error: unknown) {
  console.error(error);
  if (failed) return;
  alert.textContent = "Part of the map could not be loaded. Reload the page to try again.";
  alert.hidden = false;
}

async function download(url: string, what: string): Promise<Response> {
  const response = await fetch(url).catch((cause: unknown) => {
    throw new Error(`The ${what} could not be loaded. Check your connection.`, { cause });
  });
  if (!response.ok) throw new Error(`The ${what} could not be loaded (${response.status}).`);
  return response;
}

/** Runs a step that needs the graphics chip. */
function drawing<T>(step: () => T): T {
  try {
    return step();
  } catch (cause) {
    throw new Error("This browser could not draw the map. It needs WebGL 2.", { cause });
  }
}

async function loadLandmarks(): Promise<Landmark[]> {
  const response = await download(`${data}landmarks.json`, "landmarks");
  const { features } = (await response.json()) as {
    features: { properties: Omit<Landmark, "lon" | "lat">; geometry: { coordinates: number[] } }[];
  };
  return features.map(({ properties, geometry }) => {
    const [lon, lat] = geometry.coordinates as [number, number];
    return { ...properties, lon, lat };
  });
}

/** The whole packed map, before anything can be chosen: no part of it is asked for later. */
async function loadWorld(url: string) {
  const response = await download(url, "world map");
  await response
    .arrayBuffer()
    .then(serveWorld)
    .catch((cause: unknown) => {
      throw new Error("The world map could not be loaded. Check your connection.", { cause });
    });
}

async function load() {
  // The worker goes through a blob so it runs whatever type the host gives .mjs files.
  const worker = await (await download(workerFile, "map worker")).text();
  setWorkerUrl(URL.createObjectURL(new Blob([worker], { type: "text/javascript" })));
  const response = await download(`${data}journey.json`, "journey");
  const json: unknown = await response.json().catch(() => {
    throw new Error("The journey file is not valid JSON.");
  });
  const journey = parseJourney(json);
  if (region.map) await loadWorld(`${data}${region.map}`);
  return { timeline: buildTimeline(journey), stops: journey.stops };
}

// The export steps work at once, so this comes before anything is awaited.
const steps = document.querySelector<HTMLDialogElement>("#steps")!;
document.querySelector("#how")!.addEventListener("click", () => steps.showModal());
steps.querySelector("button")!.addEventListener("click", () => steps.close());
// Before anything is awaited too: a tap while the page loads counts for the screen's lock.
const awake = keepAwake();

// Asked for with the journey, but the map doesn't wait for it.
const landmarks = region.files.includes("landmarks") ? loadLandmarks() : Promise.resolve([]);
landmarks.catch(() => {}); // handled below, once there is a map
// The words are back before the file chooser reads them, as those about the travel on the map.
const status = document.querySelector<HTMLElement>('#import [role="status"]')!;
const words = status.textContent;
if (region.map) status.textContent = "Loading the world map…";
const loading = load().finally(() => (status.textContent = words));
let { timeline, stops } = await loading.catch(fail); // of the journey on screen
const options: MapOptions = {
  container: "map",
  bounds: region.bounds,
  fitBoundsOptions: { padding: region.padding },
  minZoom: region.minZoom,
  maxZoom: CLOSEST_ZOOM,
  pixelRatio: Math.min(devicePixelRatio, 2),
  fadeDuration: 0,
  // The world repeats sideways, so that travel on both sides of the date line is side by side.
  renderWorldCopies: Boolean(region.map),
  dragRotate: false,
  pitchWithRotate: false,
  touchPitch: false,
  attributionControl: {
    compact: false,
    customAttribution: region.credits.join(", "),
  },
  style: region.map ? worldStyle(region) : baseStyle(data, region),
};
let map: Map;
try {
  map = drawing(() => new Map(options));
} catch (error) {
  fail(error);
}
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
// MapLibre stops zooming out where the world fills the screen, which cuts off travel round the
// world on a phone. These limits, in place of all of its own, keep the view inside the world north
// and south, or the world inside the view when it is the smaller. A centre moved past 180° comes
// back round.
if (region.map) {
  const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
  map.setTransformConstrain(({ lng, lat }, zoom) => {
    const closest = within(zoom, map.getMinZoom(), map.getMaxZoom());
    // In Mercator units, from 0 to 1 north to south: the world is 512 px wide at zoom 0.
    const half = map.getContainer().clientHeight / (1024 * 2 ** closest);
    const [, y] = mercator({ lon: 0, lat }); // a latitude past the square is at its end
    const middle = within(y, Math.min(half, 1 - half), Math.max(half, 1 - half));
    return { center: new LngLat(lng, fromMercator(0, middle)[1]).wrap(), zoom: closest };
  });
}

const follow = follower(map, () => player!.second());
let distances = region.distances; // of the journey on screen
// The world's view goes to each part of the travel in turn. A region's only ever widens.
const views = region.map ? tour : camera;

player = replayControls(
  timeline,
  region.timeZone,
  (position) => {
    replay.position = position;
    follow.update();
    icons.update();
    map.triggerRepaint();
  },
  follow.resume,
  awake,
);
const replay = { position: positionAt(timeline, player.second()) };
Object.assign(globalThis, { travelMap: { map, replay } });
follow.load(views(timeline, distances.clear));

const icons = iconLayer(map, timeline, stops, player.second, region);
const marked = landmarks.then(icons.addLandmarks).catch(missing);

/** Puts the journey's dark on the map, under the icons, in place of any there. */
function darken() {
  if (map.getLayer("overlay")) map.removeLayer("overlay");
  const under = map.getLayer("icons") ? "icons" : undefined;
  const least = region.map ? LEAST_CLEAR_PX : 0;
  drawing(() => map.addLayer(overlay(map, timeline, player!.second, distances, least), under));
}

/** Changes what is on screen to another journey. */
function swap(journey: Journey) {
  const next = pace(journey, region);
  [timeline, stops] = [next, journey.stops];
  distances = fitted(region.distances, ...(region.map ? areasOf(next) : [next]));
  icons.load(timeline, stops, distances);
  // With the graphics lost, as behind a phone's file picker, there is no style: a new one brings the dark.
  if (map.getLayer("overlay")) darken();
  follow.load(views(timeline, distances.clear));
  player!.load(timeline);
  return next;
}

chooser = fileChooser(
  region,
  // All in one task, so no frame shows parts of two journeys.
  (journey) => {
    try {
      return drawing(() => swap(journey));
    } catch (error) {
      show(error);
      return undefined;
    }
  },
  () => player!.restartClock(),
);

// A map file that fails to load leaves a gap, and the replay carries on.
map.on("error", (event) => {
  if ("sourceId" in event) missing(event.error);
  else console.error(event.error);
});

// Dark before the first paint, and again when a lost graphics context brings a new style.
map.on("style.load", () => {
  try {
    darken();
    icons.add();
  } catch (error) {
    show(error);
  }
});
map.once("load", () => {
  if (failed) return;
  player.start();
  void marked.then(chooser!.enable);
});
