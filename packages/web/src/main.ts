import { Map, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerFile from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { buildTimeline, positionAt, type Journey } from "./domain/replay.js";
import { REPLAY_SECONDS } from "./domain/rules.js";
import { overlay } from "./overlay.js";

const REGION: [number, number, number, number] = [-110.3, 38.1, -109.1, 39.0];
// Absolute URLs: the site sits under a sub-path, and the blob worker can't resolve relative ones.
const data = new URL("data/", document.baseURI).href;

// The worker goes through a blob so it runs whatever type the host gives .mjs files.
const worker = await (await fetch(workerFile)).text();
setWorkerUrl(URL.createObjectURL(new Blob([worker], { type: "text/javascript" })));
const journey = (await (await fetch(`${data}journey.json`)).json()) as Journey;
const timeline = buildTimeline(journey);

const map = new Map({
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
});
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();

let second = 0;
const replay = { position: positionAt(timeline, 0) };
Object.assign(globalThis, { travelMap: { map, replay } });

// Dark before the first paint, and again when a lost graphics context brings a new style.
map.on("style.load", () => map.addLayer(overlay(map, timeline, () => second)));
map.once("load", () => {
  const start = performance.now();
  const frame = () => {
    second = Math.min(REPLAY_SECONDS, (performance.now() - start) / 1000);
    replay.position = positionAt(timeline, second);
    map.triggerRepaint();
    if (second < REPLAY_SECONDS) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
});
