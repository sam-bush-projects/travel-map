# /// script
# requires-python = "==3.13.*"
# dependencies = ["networkx==3.7", "numpy==2.5.5", "pyarrow==27.0.0", "shapely==2.2.0"]
# ///
"""Writes Japan's map data and a made-up journey by plane and train into public/data/japan, from
the Overture Maps release on S3. Run by hand, never in checks: uv run packages/web/fetch/japan.py"""
import json, math, os
from pathlib import Path
import networkx as nx, pyarrow as pa, pyarrow.compute as pc, pyarrow.dataset as ds, shapely
from pyarrow import fs
from shapely.ops import linemerge

# Overture keeps only its latest releases: a later run may need a newer one.
RELEASE = "overturemaps-us-west-2/release/2026-12-16.0"
OUT = Path(__file__).parent.parent / "public" / "data" / "japan"
# Kyushu to Hokkaido, with room around them: (west, south, east, north).
JAPAN = (127.5, 29.5, 147.5, 46.5)
# How much of the neighbouring countries the map can show when zoomed out.
ASIA = (105, 12, 170, 62)
KM2 = 10000  # square km in a square degree, roughly
PROXY = os.environ.get("HTTPS_PROXY")
S3 = fs.S3FileSystem(anonymous=True, region="us-west-2",
                     **({"proxy_options": PROXY} if PROXY else {}))
CLASS, SUBTYPE, COUNTRY = pc.field("class"), pc.field("subtype"), pc.field("country")

# The data providers the page credits.
CREDITED = pa.array(["OpenStreetMap", "TomTom"])
# The parts of a feature that are kept, and the parts they sit in. "" is the feature as a whole.
KEPT = pa.array(["", "/properties", "/properties/geometry", "/properties/population",
                 "/properties/class", "/properties/subtype", "/properties/names",
                 "/properties/names/primary", "/properties/names/common",
                 "/properties/names/common/en"])

def credited(sources):
    """Fails if a kept part of a feature comes from a provider the page doesn't credit."""
    each = pc.list_flatten(sources)
    parts = pc.fill_null(pc.struct_field(each, "property"), "")
    kept = each.filter(pc.is_in(parts, value_set=KEPT))
    others = pc.unique(pc.struct_field(kept, "dataset"))
    others = others.filter(pc.invert(pc.is_in(others, value_set=CREDITED))).to_pylist()
    if others:
        raise RuntimeError(f"the page does not credit {others}")

def rows(theme, kind, columns, where, box=JAPAN):
    """The features of one Overture type that touch the box and match `where`."""
    west, south, east, north = box
    x = (pc.field("bbox", "xmin") < east) & (pc.field("bbox", "xmax") > west)
    y = (pc.field("bbox", "ymin") < north) & (pc.field("bbox", "ymax") > south)
    data = ds.dataset(f"{RELEASE}/theme={theme}/type={kind}/", filesystem=S3, format="parquet")
    table = data.to_table(filter=x & y & where, columns=[*columns, "sources", "geometry"])
    credited(table["sources"])
    found = table.drop_columns("sources").to_pylist()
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

def islands(geometry, smallest):
    """The polygons of at least `smallest` square km."""
    parts = shapely.get_parts(shapely.make_valid(geometry))
    return shapely.MultiPolygon(
        [p for p in parts if p.geom_type == "Polygon" and p.area * KM2 >= smallest])

def prefectures():
    """Japan's land, one row for each prefecture."""
    return rows("divisions", "division_area", [],
                (SUBTYPE == "region") & (COUNTRY == "JP") & (pc.field("is_land") == True))

def state(areas):
    """Plain land for the neighbouring countries, then Japan's prefectures."""
    land = pc.field("is_land") == True
    others = rows("divisions", "division_area", [],
                  (SUBTYPE == "country") & (COUNTRY != "JP") & land, box=ASIA)
    for r in others:
        shape = shapely.make_valid(r["shape"].simplify(0.02))
        shape = islands(shape.intersection(shapely.box(*ASIA)), 20)
        if not shape.is_empty:
            yield feature(shape, kind="land")
    # Simplified together, so that neighbours still share their borders.
    clipped = [r["shape"].intersection(shapely.box(*JAPAN)) for r in areas]
    for shape in shapely.coverage_simplify(clipped, 0.004):
        shape = islands(shape, 0.6)
        if not shape.is_empty:
            yield feature(shape, kind="prefecture")

def water(japan):
    """Japan's lakes, reservoirs and wide rivers of at least 3 square km."""
    wide = pc.field("bbox", "xmax") - pc.field("bbox", "xmin") > 0.015
    tall = pc.field("bbox", "ymax") - pc.field("bbox", "ymin") > 0.015
    kinds = SUBTYPE.isin(["lake", "reservoir", "river", "water"])
    for r in rows("base", "water", ["subtype"], (wide | tall) & kinds):
        shape = r["shape"]
        if "Polygon" in shape.geom_type and shape.area * KM2 >= 3 and japan.intersects(shape):
            yield feature(shape.simplify(0.003), kind=r["subtype"])

def parks(japan):
    kinds = CLASS.isin(["national_park", "state_park", "protected", "nature_reserve"])
    for r in rows("base", "land_use", ["class"], kinds):
        shape = r["shape"]
        if "Polygon" in shape.geom_type and shape.area * KM2 >= 25 and japan.intersects(shape):
            yield feature(shape.simplify(0.004), kind=r["class"])

def one_of_each_pair(lines):
    """A divided road is two lines side by side, and at this scale one is enough. Longest first,
    only the parts of a line that are away from the longer ones are kept."""
    tree = shapely.STRtree(lines)
    around = {}  # the ground each line covers
    kept = []
    for i in sorted(range(len(lines)), key=lambda i: -lines[i].length):
        near = tree.query(lines[i], predicate="dwithin", distance=0.003)
        covered = shapely.union_all([around[j] for j in near if j in around])
        kept += [p for p in shapely.get_parts(lines[i].difference(covered)) if p.length > 0.003]
        around[i] = lines[i].buffer(0.0025)
    return kept

def roads(japan):
    """One line set for the motorways and one for the trunk roads."""
    kinds = (SUBTYPE == "road") & CLASS.isin(["motorway", "trunk"])
    segments = rows("transportation", "segment", ["class"], kinds)
    for kind, tolerance in (("motorway", 0.002), ("trunk", 0.003)):
        shapes = [r["shape"] for r in segments
                  if r["class"] == kind and r["shape"].geom_type == "LineString"]
        inside = [s for s, keep in zip(shapes, shapely.intersects(japan, shapes)) if keep]
        merged = shapely.get_parts(linemerge(shapely.MultiLineString(inside)))
        # Short lines join longer ones: without them, a road is drawn as dashes.
        lines = [p.simplify(tolerance) for p in merged if p.length > 0.004]
        yield feature(shapely.MultiLineString(one_of_each_pair(lines)), **{"class": kind})

# South of Shinjo, no name in Overture's rows says that the Yamagata Shinkansen runs here.
SHINJO_GAP = (140.31, 38.65, 140.37, 38.70)

def shinkansen(row):
    """Whether a railway is drawn as part of a Shinkansen line."""
    names = row.get("names") or {}
    others = [*dict(names.get("common") or []).values(),
              *(rule["value"] for rule in names.get("rules") or [])]
    # "shinkansen" counts only in the primary name: one commuter line's other names have it too.
    return (any("新幹線" in (name or "") for name in [row["name"], *others])
            or "shinkansen" in (row["name"] or "").lower()
            or row["shape"].within(shapely.box(*SHINJO_GAP)))

def rail(segments):
    """The Shinkansen lines."""
    shapes = [r["shape"] for r in segments
              if r["shape"].geom_type == "LineString" and shinkansen(r)]
    merged = shapely.get_parts(linemerge(shapely.MultiLineString(shapes)))
    lines = [p.simplify(0.004) for p in merged if p.length > 0.005]
    yield feature(shapely.MultiLineString(lines))

def towns():
    """Cities of more than 60,000 people, by their English names. A city's wards are left out."""
    places = rows("divisions", "division", ["names", "population"],
                  (SUBTYPE == "locality") & (COUNTRY == "JP"))
    big = [r for r in places
           if (r["population"] or 0) > 60000 and not r["name"].endswith("区")]
    for r in sorted(big, key=lambda r: -r["population"]):
        english = dict(r["names"]["common"] or []).get("en")
        assert english, f"no English name for {r['name']}"
        yield feature(r["shape"], name=english, population=r["population"])

# Well-known places: the icon kind, the English label, the Overture type, the exact name there,
# and roughly where it is: (longitude, latitude).
LANDMARKS = [
    ("peak", "Mount Fuji", "land", "富士山", (138.727, 35.361)),
    ("peak", "Sakurajima", "land", "桜島", (130.657, 31.593)),
    ("peak", "Mount Aso", "land", "阿蘇山", (131.104, 32.884)),
    ("peak", "Mount Iwate", "land", "岩手山", (141.001, 39.853)),
    ("peak", "Mount Asahi", "land", "旭岳", (142.854, 43.664)),
    ("peak", "Mount Yotei", "land", "羊蹄山", (140.811, 42.827)),
    ("peak", "Mount Yari", "land", "槍ヶ岳", (137.648, 36.342)),
    ("park", "Shiretoko", "land_use", "知床国立公園", (145.22, 44.18)),
    ("park", "Daisetsuzan", "land_use", "大雪山国立公園", (142.99, 43.53)),
    ("park", "Unzen-Amakusa", "land_use", "雲仙天草国立公園", (130.28, 32.75)),
    ("park", "Tottori Sand Dunes", "land_use", "鳥取砂丘", (134.23, 35.54)),
    ("sight", "Itsukushima Shrine", "land_use", "厳島神社", (132.320, 34.296)),
    ("sight", "Himeji Castle", "land_use", "姫路公園", (134.694, 34.839)),
    ("sight", "Matsumoto Castle", "land_use", "松本城公園", (137.969, 36.239)),
    ("sight", "Todai-ji", "land_use", "東大寺", (135.840, 34.688)),
    ("sight", "Goryokaku", "land_use", "五稜郭公園", (140.757, 41.797)),
    ("sight", "Matsushima", "land", "松島", (141.070, 38.368)),
    ("sight", "Seto Ohashi Bridge", "infrastructure", "瀬戸大橋", (133.81, 34.40)),
    ("sight", "Lake Biwa", "water", "琵琶湖", (136.08, 35.25)),
    ("sight", "Lake Toya", "water", "洞爺湖", (140.85, 42.60)),
]

def landmarks():
    """One point for each place: of those with its name, the nearest to where it should be."""
    for type_ in dict.fromkeys(place[2] for place in LANDMARKS):
        wanted = [place for place in LANDMARKS if place[2] == type_]
        names = pc.field("names", "primary").isin([place[3] for place in wanted])
        found = rows("base", type_, ["names"], names)
        for kind, label, _, name, rough in wanted:
            points = [r["shape"].representative_point() for r in found if r["name"] == name]
            near = [p for p in points if km((p.x, p.y), rough) < 10]
            if not near:
                raise RuntimeError(f"no {type_} called {name} within 10 km of {label}")
            point = min(near, key=lambda p: km((p.x, p.y), rough))
            yield feature(point, name=label, kind=kind)

# Where each city's main station roughly is: (longitude, latitude, label).
CITIES = dict(
    tokyo=(139.7671, 35.6812, "Tokyo"), kagoshima=(130.5415, 31.5838, "Kagoshima"),
    kumamoto=(130.6885, 32.7898, "Kumamoto"), nagasaki=(129.8690, 32.7524, "Nagasaki"),
    fukuoka=(130.4207, 33.5897, "Fukuoka"), hiroshima=(132.4757, 34.3975, "Hiroshima"),
    okayama=(133.9177, 34.6664, "Okayama"), takamatsu=(134.0469, 34.3508, "Takamatsu"),
    osaka=(135.4959, 34.7025, "Osaka"), nara=(135.8186, 34.6809, "Nara"),
    kyoto=(135.7588, 34.9858, "Kyoto"), kanazawa=(136.6480, 36.5780, "Kanazawa"),
    takayama=(137.2510, 36.1408, "Takayama"), nagoya=(136.8816, 35.1709, "Nagoya"),
    nagano=(138.1886, 36.6433, "Nagano"), nikko=(139.6192, 36.7472, "Nikko"),
    sendai=(140.8824, 38.2601, "Sendai"), aomori=(140.7347, 40.8283, "Aomori"),
    hakodate=(140.7265, 41.7737, "Hakodate"), sapporo=(141.3508, 43.0687, "Sapporo"),
    asahikawa=(142.3583, 43.7630, "Asahikawa"),
)
# The train journey after the flight: each city in turn, and the days spent there.
ROUTE = [
    ("kagoshima", 2), ("kumamoto", 2), ("nagasaki", 2), ("fukuoka", 2), ("hiroshima", 3),
    ("okayama", 1.2), ("takamatsu", 2), ("osaka", 3), ("nara", 1.2), ("kyoto", 4),
    ("kanazawa", 2), ("takayama", 2), ("nagoya", 1.2), ("tokyo", 3), ("nagano", 2),
    ("nikko", 1.2), ("sendai", 2), ("aomori", 3), ("hakodate", 2), ("sapporo", 3),
    ("asahikawa", 2),
]
START = 1742342400000  # 19 March 2025, 09:00 in Japan
HOUR, DAY = 3600e3, 24 * 3600e3  # times are in milliseconds

def km(a, b):
    east = 111.3 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((a[0] - b[0]) * east, (a[1] - b[1]) * 111.2)

def rail_graph(segments):
    """The connected standard-gauge network, preferring the Shinkansen."""
    graph = nx.Graph()
    for r in segments:
        if r["shape"].geom_type != "LineString":
            continue
        line = [(round(x, 5), round(y, 5)) for x, y in r["shape"].coords]
        factor = 0.45 if "新幹線" in (r["name"] or "") else 1
        graph.add_edges_from(
            (a, b, {"cost": km(a, b) * factor}) for a, b in zip(line, line[1:]) if a != b)
    # Some tracks stop just short of the next one: join ends less than 130 m apart, at a price.
    nodes = list(graph)
    tree = shapely.STRtree(shapely.points(nodes))
    for end in [n for n in nodes if graph.degree(n) == 1]:
        x, y = end
        for i in tree.query(shapely.box(x - 0.0015, y - 0.0015, x + 0.0015, y + 0.0015)):
            other = nodes[i]
            if other != end and not graph.has_edge(end, other) and km(end, other) < 0.13:
                graph.add_edge(end, other, cost=km(end, other) * 3 + 0.05)
    return graph.subgraph(max(nx.connected_components(graph), key=len))

def journey(segments):
    """Made-up travel: a flight from Tokyo to Kagoshima, then north by train."""
    graph = rail_graph(segments)
    nodes, points, stops, time = list(graph), [], [], START

    def near(city):
        node = min(nodes, key=lambda n: km(n, CITIES[city]))
        assert km(node, CITIES[city]) < 10, f"no connected railway near {city}"
        return node

    def add(place):
        points.append(dict(time=round(time), lon=round(place[0], 4), lat=round(place[1], 4)))

    def stay(city, days):
        nonlocal time
        lon, lat = near(city)
        stops.append(dict(start=round(time), end=round(time + days * DAY), lon=round(lon, 4),
                          lat=round(lat, 4), label=CITIES[city][2]))
        time += days * DAY

    def ride(start, end):
        """Takes the train at 140 km/h."""
        nonlocal time
        path = nx.shortest_path(graph, near(start), near(end), weight="cost")
        track = shapely.LineString(path).simplify(0.008)
        line = list(shapely.segmentize(track, 0.25).coords)
        for before, place in zip([None, *line], line):
            leg = km(before, place) if before else 0
            assert leg <= 50, f"a train leg of {leg:.0f} km would be drawn as a jump"
            time += leg / 140 * HOUR if before else 60e3
            add(place)

    add(near("tokyo"))
    stay("tokyo", 3)
    time += 60e3
    add(near("tokyo"))  # leaves here, so the flight takes hours, not days
    time += 1.8 * HOUR
    first, days = ROUTE[0]
    add(near(first))
    stay(first, days)
    for (start, _), (end, days) in zip(ROUTE, ROUTE[1:]):
        ride(start, end)
        stay(end, days)
    return {"points": points, "stops": stops}

standard = (SUBTYPE == "rail") & (CLASS == "standard_gauge")
segments = rows("transportation", "segment", ["names"], standard)
areas = prefectures()
# Water, parks and roads are kept where they touch Japan, coast included.
japan = shapely.union_all([r["shape"].simplify(0.01) for r in areas]).buffer(0.03)
shapely.prepare(japan)
layers = dict(state=state(areas), parks=parks(japan), water=water(japan), roads=roads(japan),
              rail=rail(segments), towns=towns(), landmarks=landmarks())
files = {n: {"type": "FeatureCollection", "features": list(f)} for n, f in layers.items()}
texts = {}
for name, value in {**files, "journey": journey(segments)}.items():
    if not value.get("features", value.get("points")):
        raise RuntimeError(f"{name}.json would be empty")
    texts[name] = json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode()
assert sum(map(len, texts.values())) < 4e6, "the map data must stay under 4 MB"
OUT.mkdir(parents=True, exist_ok=True)
for name, text in texts.items():
    (OUT / f"{name}.json").write_bytes(text)
    print(f"{name}.json: {len(text) / 1e6:.2f} MB")
