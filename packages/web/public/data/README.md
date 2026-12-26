# Region data

The region is Utah: longitude -114.1 to -109.0, latitude 36.95 to 42.05.

- `journey.json`: **made-up** travel along real roads, never a real export. Times are milliseconds. It has stays, listed as `stops`, and one flight.
- `landmarks.json`: one point each for well-known peaks, parks and sights (`name`, `kind`), from the same Overture release.
- `state`, `parks`, `water`, `roads` and `towns` `.json`: GeoJSON from [Overture Maps](https://overturemaps.org), about 2 MB. It includes [OpenStreetMap](https://www.openstreetmap.org/copyright) data, and TomTom data on some roads ([attribution](https://docs.overturemaps.org/attribution/)).

All seven files are generated. Make them again with `uv run packages/web/fetch/utah.py`.
