# Region data

The region is Moab, Utah: longitude -110.3 to -109.1, latitude 38.1 to 39.0.

- `journey.json`: **made-up** travel, never a real export. Times are milliseconds. It has a 10-day stay and, near the end, a flight.
- `terrain/{z}/{x}/{y}.png`: height tiles, zoom 8 to 11, terrarium encoding, about 10 MB. From [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), made by Mapzen with USGS and other data. [Attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Fetch again with `node packages/web/fetch/terrain.mjs`.
