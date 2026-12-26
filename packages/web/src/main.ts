import { Map, setWorkerUrl, type MapOptions } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerFile from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { parseJourney } from "./domain/journey.js";
import { buildTimeline, positionAt } from "./domain/replay.js";
import { REPLAY_SECONDS } from "./domain/rules.js";
import { overlay } from "./overlay.js";

const REGION: [number, number, number, number] = [-110.3, 38.1, -109.1, 39.0];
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

async function load() {
  // The worker goes through a blob so it runs whatever type the host gives .mjs files.
  const worker = await (await download(workerFile, "map worker")).text();
  setWorkerUrl(URL.createObjectURL(new Blob([worker], { type: "text/javascript" })));
  const response = await download(`${data}journey.json`, "journey");
  const json: unknown = await response.json().catch(() => {
    throw new Error("The journey file is not valid JSON.");
  });
  return buildTimeline(parseJourney(json));
}

const timeline = await load().catch(fail);
const options: MapOptions = {
  container: "map",
  bounds: REGION,
  fitBoundsOptions: { padding: 16 },
  minZoom: 7,
  maxZoom: 13,
  pixelRatio: Math.min(devicePixelRatio, 2),
  fadeDuration: 0,
  renderWorldCopies: false,
  dragRotate: false,
  pitchWithRotate: false,
  touchPitch: false,
  attributionControl: {
    compact: false,
    customAttribution:
      '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain: Mapzen, USGS</a>',
  },
  style: {
    version: 8,
    sources: {
      terrain: {
        type: "raster-dem",
        encoding: "terrarium",
        tiles: [`${data}terrain/{z}/{x}/{y}.png`],
        tileSize: 256,
        minzoom: 8,
        maxzoom: 11,
        bounds: REGION,
      },
    },
    layers: [
      { id: "ground", type: "background", paint: { "background-color": "#8a7f68" } },
      {
        id: "hills",
        type: "hillshade",
        source: "terrain",
        paint: {
          "hillshade-exaggeration": 0.6,
          "hillshade-shadow-color": "#3f3328",
          "hillshade-highlight-color": "#d8c7a0",
          "hillshade-accent-color": "#5a4a38",
        },
      },
    ],
  },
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

// Dark before the first paint, and again when a lost graphics context brings a new style.
map.on("style.load", () => {
  try {
    drawing(() => map.addLayer(overlay(map, timeline, () => second)));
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
    map.triggerRepaint();
    if (second < REPLAY_SECONDS) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
});
