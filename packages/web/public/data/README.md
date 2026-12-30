# Region data

## Utah

The files here, but for the folders. Longitude -114.1 to -109.0, latitude 36.95 to 42.05.

- `journey.json`: **made-up** travel along real roads, never a real export. Times are milliseconds. It has stays, listed as `stops`, and one flight.
- `landmarks.json`: one point each for well-known peaks, parks and sights (`name`, `kind`), from the same Overture release.
- `state`, `parks`, `water`, `roads` and `towns` `.json`: GeoJSON from [Overture Maps](https://overturemaps.org), about 2 MB. It includes [OpenStreetMap](https://www.openstreetmap.org/copyright) data, and TomTom data on some roads ([attribution](https://docs.overturemaps.org/attribution/)).

All seven files are generated. Make them again with `uv run packages/web/fetch/utah.py`.

## Japan

The files in `japan/`. Longitude 128.6 to 146.0, latitude 30.9 to 45.6.

- `journey.json`: **made-up** travel, never a real export: a flight from Tokyo to Kagoshima, then north by train along real railways to Asahikawa, from March to May.
- `landmarks.json`: one point each for well-known peaks, parks and sights (`name` in English, `kind`), from the same Overture release.
- `state`, `parks`, `water`, `roads`, `rail` and `towns` `.json`: GeoJSON from the same release, about 1.9 MB. `state` holds Japan's prefectures (`kind: prefecture`) and the neighbouring countries (`kind: land`). `rail` is the Shinkansen lines. `towns` are cities of more than 60,000 people, by their English names. Overture has few of Japan's national parks as areas, so `parks` shows none between longitude 131.6 and 138.5.
- All of it is OpenStreetMap data, and TomTom data where Overture uses it on roads and railways. The script fails if a kept feature, position, population or English name comes from another provider.

All eight files are generated. Make them again with `uv run packages/web/fetch/japan.py`.

## World

`world/world.pmtiles`: the whole world as one file of vector tiles, at most 10 MB, from [Natural Earth](https://www.naturalearthdata.com) v5.1.2 (public domain). Layers `ground`, `borders`, `water`, `areas`, `roads` and `towns`, with detail for zoom 6. The front page downloads all of it.

`world/journey.json`: **made-up** travel along Natural Earth's roads, never a real export: a drive on each of six continents, with a flight between them.

Both are generated. Make them again with `uv run packages/web/fetch/world.py` and `uv run packages/web/fetch/world_journey.py`.
