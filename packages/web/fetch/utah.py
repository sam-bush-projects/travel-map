# /// script
# requires-python = "==3.13.*"
# dependencies = ["networkx==3.7", "numpy==2.5.5", "pyarrow==27.0.0", "shapely==2.2.0"]
# ///
"""Writes Utah's map data and a made-up journey along its roads into public/data, from the
Overture Maps release on S3. Run by hand, never in checks: uv run packages/web/fetch/utah.py"""
import json, math
from pathlib import Path
import networkx as nx, pyarrow.compute as pc, pyarrow.dataset as ds, shapely
from pyarrow import fs
from shapely.ops import linemerge

# Overture keeps only its latest releases: a later run may need a newer one.
RELEASE = "overturemaps-us-west-2/release/2026-12-16.0"
OUT = Path(__file__).parent.parent / "public" / "data"
WEST, SOUTH, EAST, NORTH = -114.5, 36.6, -108.6, 42.4  # UTAH in src/domain/regions.ts and 25 km of cleared ground
BOX, KM2 = shapely.box(WEST, SOUTH, EAST, NORTH), 9600  # square km in a square degree, roughly
S3 = fs.S3FileSystem(anonymous=True, region="us-west-2")
CLASS, SUBTYPE = pc.field("class"), pc.field("subtype")

def rows(theme, kind, columns, where):
    """The features of one Overture type that touch the box and match `where`."""
    x = (pc.field("bbox", "xmin") < EAST) & (pc.field("bbox", "xmax") > WEST)
    y = (pc.field("bbox", "ymin") < NORTH) & (pc.field("bbox", "ymax") > SOUTH)
    data = ds.dataset(f"{RELEASE}/theme={theme}/type={kind}/", filesystem=S3, format="parquet")
    found = data.to_table(filter=x & y & where, columns=[*columns, "geometry"]).to_pylist()
    if not found:
        raise RuntimeError(f"no {kind} rows")
    for row in found:
        row["shape"] = shapely.from_wkb(row["geometry"])
        row["name"] = (row.get("names") or {}).get("primary")
    return found

def feature(geometry, **properties):
    rounded = shapely.set_precision(geometry, 1e-4, mode="pointwise")
    geometry = json.loads(shapely.to_geojson(rounded))
    return {"type": "Feature", "properties": properties, "geometry": geometry}

def state():
    areas = rows("divisions", "division_area", ["region", "is_land"], SUBTYPE == "region")
    land = [r["shape"] for r in areas if r["region"] == "US-UT" and r["is_land"] is not False]
    return [feature(g.simplify(0.001)) for g in land]

def roads(segments):
    """One merged line set for each road class."""
    for kind in dict.fromkeys(r["class"] for r in segments):
        shapes = [r["shape"].intersection(BOX) for r in segments if r["class"] == kind]
        lines = [p for p in shapely.get_parts(shapes) if p.geom_type == "LineString"]
        merged = linemerge(shapely.MultiLineString(lines))
        yield feature(merged.simplify(0.0008), **{"class": kind})

def water():
    wide = pc.field("bbox", "xmax") - pc.field("bbox", "xmin") > 0.01
    tall = pc.field("bbox", "ymax") - pc.field("bbox", "ymin") > 0.01
    kinds = SUBTYPE.isin(["lake", "reservoir", "river", "water"])
    for r in rows("base", "water", ["names", "subtype"], (wide | tall) & kinds):
        g = r["shape"].intersection(BOX)
        area, line = g.area * KM2, g.geom_type.endswith("LineString")
        pond = area < 0.6 and g.geom_type.endswith("Polygon")
        minor = line and (r["subtype"] != "river" or not r["name"])
        if not (g.is_empty or g.geom_type == "Point" or pond or minor):
            named = {"name": r["name"]} if area > 150 else {}
            yield feature(g.simplify(0.001), kind=r["subtype"], **named)

def parks():
    kinds = CLASS.isin(["national_park", "state_park", "forest", "national_forest"])
    for r in rows("base", "land_use", ["names", "class"], kinds):
        g = r["shape"].intersection(BOX)
        if g.area * KM2 >= 8 and "Polygon" in g.geom_type:
            yield feature(g.simplify(0.0015), kind=r["class"], name=r["name"])

def towns():
    columns = ["names", "region", "population"]
    places = rows("divisions", "division", columns, SUBTYPE == "locality")
    big = [r for r in places if r["region"] == "US-UT" and (r["population"] or 0) > 1500]
    for r in sorted(big, key=lambda r: -r["population"]):
        yield feature(r["shape"], name=r["name"], population=r["population"])

# Well-known places, looked up by their exact names: (icon kind, Overture type, classes, names).
LANDMARKS = [
    ("peak", "land", ["peak"], ["Kings Peak", "Mount Timpanogos", "Mount Nebo", "Delano Peak",
                                "Ben Lomond", "Notch Peak", "Factory Butte"]),
    ("park", "land_use", ["national_park", "state_park"], [
        "Arches National Park", "Bryce Canyon National Park", "Canyonlands National Park",
        "Capitol Reef National Park", "Zion National Park", "Natural Bridges National Monument",
        "Antelope Island State Park", "Goblin Valley State Park", "Dead Horse Point State Park",
        "Snow Canyon State Park"]),
    ("sight", "infrastructure", ["artwork"], ["Spiral Jetty"]),
    ("sight", "water", ["waterfall", "lake"], ["Bridal Veil Falls", "Bear Lake"]),
    ("sight", "land", ["bare_rock", "valley"], ["Rainbow Bridge", "Monument Valley"]),
]

def landmarks():
    """One point for each place; of those sharing a name, the largest."""
    for kind, type_, classes, names in LANDMARKS:
        found = rows("base", type_, ["names"], CLASS.isin(classes))
        for name in names:
            same = [r["shape"] for r in found if r["name"] == name]
            if not same:
                raise RuntimeError(f"no {type_} called {name}")
            point = max(same, key=lambda g: g.area).representative_point()
            yield feature(point, name=name, kind=kind)

CITIES = dict(
    slc=(-111.89, 40.76, "Salt Lake City"), logan=(-111.83, 41.73, "Logan"),
    ogden=(-111.97, 41.22, "Ogden"), provo=(-111.66, 40.23, "Provo"),
    vernal=(-109.53, 40.455, "Vernal"), moab=(-109.55, 38.57, "Moab"),
    price=(-110.81, 39.6, "Price"), blanding=(-109.48, 37.62, "Blanding"),
    torrey=(-111.42, 38.30, "Torrey"), bryce=(-112.16, 37.67, "Bryce Canyon City"),
    kanab=(-112.53, 37.05, "Kanab"), stg=(-113.58, 37.1, "St. George"),
    cedar=(-113.06, 37.68, "Cedar City"), delta=(-112.58, 39.35, "Delta"),
    wendover=(-114.03, 40.737, "Wendover"), park=(-111.5, 40.65, "Park City"),
)
HOUR, DAY = 3600e3, 24 * 3600e3  # times are in milliseconds

def km(a, b):
    return math.hypot((a[0] - b[0]) * 86, (a[1] - b[1]) * 111)

def journey(segments):
    """Made-up travel: trips from Salt Lake City along the fastest roads, and one flight home."""
    graph = nx.Graph()
    for r in segments:
        line = [(round(x, 4), round(y, 4)) for x, y in r["shape"].simplify(0.001).coords]
        slow = 1 if r["class"] in ("motorway", "trunk") else 1.25
        graph.add_edges_from((a, b, {"cost": km(a, b) * slow}) for a, b in zip(line, line[1:]))
    graph = graph.subgraph(max(nx.connected_components(graph), key=len))
    nodes, points, stops, time = list(graph), [], [], 1741600800000.0

    def near(city):
        node = min(nodes, key=lambda n: km(n, CITIES[city]))
        assert km(node, CITIES[city]) < 10, f"no connected road near {city}"
        return node

    def add(place):
        points.append(dict(time=round(time), lon=round(place[0], 4), lat=round(place[1], 4)))

    def stay(city, duration):
        nonlocal time
        lon, lat = near(city)
        stops.append(dict(start=round(time), end=round(time + duration), lon=lon, lat=lat,
                          label=CITIES[city][2]))
        time += duration

    def drive(*cities, days):
        """Drives through the cities at 80 km/h, and stays `days` at each one."""
        nonlocal time
        for start, end in zip(cities, cities[1:]):
            path = nx.shortest_path(graph, near(start), near(end), weight="cost")
            road = shapely.LineString(path).simplify(0.006)
            line = list(shapely.segmentize(road, 0.2).coords)
            for before, place in zip([None, *line], line):
                leg = km(before, place) if before else 0
                assert leg <= 50, f"a road leg of {leg:.0f} km would be drawn as a jump"
                time += leg / 80 * HOUR if before else 60e3
                add(place)
            stay(end, days * DAY)

    drive("slc", "ogden", "logan", days=2)
    drive("logan", "ogden", "slc", days=12)
    drive("slc", "wendover", "slc", days=3)
    drive("slc", "park", "vernal", "price", "moab", days=2)
    drive("moab", "blanding", "torrey", "bryce", "kanab", "stg", days=2)
    time += 6 * DAY
    stops[-1]["end"] = round(time)
    add(near("stg"))  # leaves here, so the flight takes hours, not days
    time += 1.2 * HOUR
    add(near("slc"))
    stay("slc", 9 * DAY)
    drive("slc", "provo", "delta", "cedar", "stg", days=2)
    return {"points": points, "stops": stops}

kinds = CLASS.isin(["motorway", "trunk", "primary", "secondary"])
segments = rows("transportation", "segment", ["class"], kinds)
layers = dict(state=state(), parks=parks(), water=water(), roads=roads(segments), towns=towns(), landmarks=landmarks())
files = {n: {"type": "FeatureCollection", "features": list(f)} for n, f in layers.items()}
texts = {}
for name, value in {**files, "journey": journey(segments)}.items():
    if not value.get("features", value.get("points")):
        raise RuntimeError(f"{name}.json would be empty")
    texts[name] = json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode()
assert sum(map(len, texts.values())) < 4e6, "the map data must stay under 4 MB"
for name, text in texts.items():
    (OUT / f"{name}.json").write_bytes(text)
    print(f"{name}.json: {len(text) / 1e6:.2f} MB")
