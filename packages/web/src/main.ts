import { Map, setWorkerUrl, type MapOptions } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerFile from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { parseJourney } from "./domain/journey.js";
import { buildTimeline, positionAt } from "./domain/replay.js";
import { REPLAY_SECONDS } from "./domain/rules.js";
import { iconLayer, type Landmark } from "./icons.js";
import { overlay } from "./overlay.js";
import { baseStyle } from "./style.js";

const REGION: [number, number, number, number] = [-114.1, 36.95, -109.0, 42.05];
// Absolute URLs: the site sits under a sub-path, and the blob worker can't resolve relative ones.
const data = new URL("data/", document.baseURI).href;

const alert = document.querySelector<HTMLElement>('[role="alert"]')!;
let failed = false;

/** Says why there is no replay, and stops it. */
function show(error: unknown) {
  failed = true;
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

async function load() {
  // The worker goes through a blob so it runs whatever type the host gives .mjs files.
  const worker = await (await download(workerFile, "map worker")).text();
  setWorkerUrl(URL.createObjectURL(new Blob([worker], { type: "text/javascript" })));
  const response = await download(`${data}journey.json`, "journey");
  const json: unknown = await response.json().catch(() => {
    throw new Error("The journey file is not valid JSON.");
  });
  const journey = parseJourney(json);
  return { timeline: buildTimeline(journey), stops: journey.stops };
}

// Asked for with the journey, but the map doesn't wait for it.
const landmarks = loadLandmarks();
landmarks.catch(() => {}); // handled below, once there is a map
const { timeline, stops } = await load().catch(fail);
const options: MapOptions = {
  container: "map",
  bounds: REGION,
  fitBoundsOptions: { padding: 24 }, // room for a name at the edge
  minZoom: 5,
  maxZoom: 11,
  pixelRatio: Math.min(devicePixelRatio, 2),
  fadeDuration: 0,
  renderWorldCopies: false,
  dragRotate: false,
  pitchWithRotate: false,
  touchPitch: false,
  attributionControl: {
    compact: false,
    customAttribution: [
      '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
      '<a href="https://overturemaps.org">Overture Maps Foundation</a>',
      '<a href="https://docs.overturemaps.org/attribution/">TomTom</a>',
    ].join(", "),
  },
  style: baseStyle(data),
};
let map: Map;
try {
  map = drawing(() => new Map(options));
} catch (error) {
  fail(error);
}
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();

let second = 0;
const replay = { position: positionAt(timeline, 0) };
Object.assign(globalThis, { travelMap: { map, replay } });

const icons = iconLayer(map, timeline, stops, () => second);
landmarks.then(icons.addLandmarks).catch(missing);

// A map file that fails to load leaves a gap, and the replay carries on.
map.on("error", (event) => {
  if ("sourceId" in event) missing(event.error);
  else console.error(event.error);
});

// Dark before the first paint, and again when a lost graphics context brings a new style.
map.on("style.load", () => {
  try {
    drawing(() => map.addLayer(overlay(map, timeline, () => second)));
    icons.add();
  } catch (error) {
    show(error);
  }
});
map.once("load", () => {
  const start = performance.now();
  const frame = () => {
    if (failed) return;
    second = Math.min(REPLAY_SECONDS, (performance.now() - start) / 1000);
    replay.position = positionAt(timeline, second);
    icons.update();
    map.triggerRepaint();
    if (second < REPLAY_SECONDS) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
});
