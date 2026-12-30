# /// script
# requires-python = "==3.13.*"
# dependencies = ["networkx==3.7", "numpy==2.5.5", "shapely==2.2.0"]
# ///
"""Writes the world's made-up journey into public/data/world, along Natural Earth's roads.
Run by hand, never in checks: uv run packages/web/fetch/world_journey.py"""
import json, math, urllib.request
from pathlib import Path
import networkx as nx, shapely

SOURCE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/"
OUT = Path(__file__).parent.parent / "public" / "data" / "world" / "journey.json"
# One drive on each continent, with a flight from each to the next: (longitude, latitude).
TRIPS = [
    {"San Francisco": (-122.42, 37.77), "Denver": (-104.99, 39.74)},
    {"Buenos Aires": (-58.38, -34.6), "Santiago": (-70.65, -33.45)},
    {"Lisbon": (-9.14, 38.72), "Rome": (12.5, 41.9)},
    {"Cape Town": (18.42, -33.92), "Victoria Falls": (25.84, -17.93)},
    {"Bangkok": (100.5, 13.75), "Singapore": (103.82, 1.35)},
    {"Sydney": (151.21, -33.87), "Cairns": (145.77, -16.92)},
]
HOUR, DAY = 3600e3, 24 * 3600e3  # times are in milliseconds

def km(a, b):
    east = 111.3 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((a[0] - b[0]) * east, (a[1] - b[1]) * 111.2)

def road_graph(lines, cities):
    """The roads round a trip. Some stop just short of the next one: ends less than 8 km from
    another road are joined to it, at a price."""
    xs, ys = zip(*cities)
    box = shapely.box(min(xs) - 8, min(ys) - 8, max(xs) + 8, max(ys) + 8)
    graph = nx.Graph()
    for line in lines:
        if box.intersects(shapely.LineString(line)):
            graph.add_edges_from((a, b, {"cost": km(a, b)}) for a, b in zip(line, line[1:]))
    nodes = list(graph)
    tree = shapely.STRtree(shapely.points(nodes))
    for end in [n for n in nodes if graph.degree(n) == 1]:
        for i in tree.query(shapely.Point(end), predicate="dwithin", distance=0.1):
            other = nodes[i]
            if other != end and not graph.has_edge(end, other) and km(end, other) < 8:
                graph.add_edge(end, other, cost=km(end, other) * 3)
    return graph.subgraph(max(nx.connected_components(graph), key=len))

def journey(lines):
    points, stops, time = [], [], 1741600800000.0

    def add(place):
        points.append(dict(time=round(time), lon=round(place[0], 3), lat=round(place[1], 3)))

    for trip in TRIPS:
        graph = road_graph(lines, trip.values())
        ends = [min(graph, key=lambda n: km(n, city)) for city in trip.values()]
        for name, city, node in zip(trip, trip.values(), ends):
            assert km(node, city) < 15, f"no connected road near {name}"
        path = nx.shortest_path(graph, *ends, weight="cost")
        road = shapely.LineString(path).simplify(0.02)
        line = list(shapely.segmentize(road, 0.3).coords)
        time += 12 * HOUR  # the flight here
        add(line[0])
        for before, place in zip(line, line[1:]):
            leg = km(before, place)
            assert leg <= 50, f"a road leg of {leg:.0f} km would be drawn as a jump"
            time += leg / 80 * HOUR
            add(place)
        lon, lat = points[-1]["lon"], points[-1]["lat"]
        stops.append(dict(start=round(time), end=round(time + 2 * DAY), lon=lon, lat=lat,
                          label=list(trip)[-1]))
        time += 2 * DAY
        add(line[-1])
    return {"points": points, "stops": stops}

with urllib.request.urlopen(f"{SOURCE}ne_10m_roads.geojson") as response:
    found = json.load(response)["features"]  # the download is never kept
lines = []
for each in found:
    shape = each["geometry"]
    if shape and "Ferry" not in (each["properties"]["type"] or ""):
        parts = shape["coordinates"]
        for part in [parts] if shape["type"] == "LineString" else parts:
            lines.append([(round(x, 3), round(y, 3)) for x, y in part])
text = json.dumps(journey(lines), separators=(",", ":"))
assert len(text) < 150_000, f"the journey is {len(text)} bytes"
OUT.write_text(text, encoding="utf-8")
print(f"{OUT.name}: {len(text)} bytes")
