// Downloads the region's height tiles (AWS Terrain Tiles, terrarium PNG) into public/data/terrain.
// Run by hand, never in checks: node packages/web/fetch/terrain.mjs
// (behind a proxy, set NODE_USE_ENV_PROXY=1).
import { mkdir, writeFile } from "node:fs/promises";

const [west, south, east, north] = [-110.3, 38.1, -109.1, 39.0]; // REGION in src/main.ts
const SOURCE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
const out = new URL("../public/data/terrain/", import.meta.url);

const column = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const row = (lat, z) => {
  const sin = Math.sin((lat * Math.PI) / 180);
  return Math.floor((0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * 2 ** z);
};

let count = 0;
let bytes = 0;
for (let z = 8; z <= 11; z++) {
  for (let x = column(west, z); x <= column(east, z); x++) {
    await mkdir(new URL(`${z}/${x}/`, out), { recursive: true });
    for (let y = row(north, z); y <= row(south, z); y++) {
      const response = await fetch(`${SOURCE}/${z}/${x}/${y}.png`);
      if (!response.ok) throw new Error(`${response.status} for tile ${z}/${x}/${y}`);
      const tile = Buffer.from(await response.arrayBuffer());
      await writeFile(new URL(`${z}/${x}/${y}.png`, out), tile);
      count += 1;
      bytes += tile.length;
    }
  }
}
console.log(`${count} tiles, ${(bytes / 1e6).toFixed(1)} MB`);
