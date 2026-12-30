# /// script
# requires-python = "==3.13.*"
# dependencies = ["tippecanoe==2.72.0"]
# ///
"""Packs the map of the whole world into public/data/world/world.pmtiles, from Natural Earth.
Run by hand, never in checks: uv run packages/web/fetch/world.py"""
import json, shutil, subprocess, tempfile, urllib.request
from pathlib import Path

SOURCE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/"
OUT = Path(__file__).parent.parent / "public" / "data" / "world" / "world.pmtiles"
LIMIT = 10_000_000  # bytes: every visitor downloads the whole file

def rounded(c):
    if isinstance(c[0], (int, float)):
        return [round(c[0], 3), round(c[1], 3)]
    return [rounded(x) for x in c]

def features(name, properties=lambda found: {}):
    """One Natural Earth file's features, with only the properties that the style reads."""
    with urllib.request.urlopen(f"{SOURCE}ne_10m_{name}.geojson") as response:
        found = json.load(response)["features"]
    for each in found:
        shape = each["geometry"]
        if shape and shape["coordinates"]:
            geometry = {"type": shape["type"], "coordinates": rounded(shape["coordinates"])}
            made = properties(each["properties"])
            if made is not None:
                yield {"type": "Feature", "properties": made, "geometry": geometry}

def road(found):
    if "Ferry" in (found["type"] or ""):
        return None
    major = found["type"] in ("Major Highway", "Beltway")
    return {"class": "motorway" if major else "trunk"}

def town(found):
    return {"name": found["NAME_EN"] or found["NAME"], "population": found["POP_MAX"] or 0}

LAYERS = {
    "ground": [*features("land"), *features("minor_islands")],
    "borders": [*features("admin_0_boundary_lines_land", lambda f: {"kind": "country"}),
                *features("admin_1_states_provinces_lines", lambda f: {"kind": "state"})],
    "water": [*features("lakes"), *features("rivers_lake_centerlines")],
    "areas": [*features("urban_areas", lambda f: {"kind": "urban"}),
              *features("glaciated_areas", lambda f: {"kind": "ice"})],
    "roads": [*features("roads", road)],
    "towns": [*features("populated_places", town)],
}

with tempfile.TemporaryDirectory() as work:  # the downloads are never kept
    for layer, found in LAYERS.items():
        collection = {"type": "FeatureCollection", "features": found}
        Path(work, f"{layer}.json").write_text(json.dumps(collection), encoding="utf-8")
    # Detail for zoom 6, and every feature kept: closer views stretch it.
    subprocess.run(
        ["tippecanoe", "-o", "world.pmtiles", "-n", "world", "-Z0", "-z6", "-D10", "-d11", "-S4",
         "--coalesce", "--reorder", "--no-tile-size-limit", "--no-feature-limit", "-r1",
         *(arg for layer in LAYERS for arg in ("-L", f"{layer}:{layer}.json"))],
        cwd=work, check=True)
    size = Path(work, "world.pmtiles").stat().st_size
    if size > LIMIT:
        raise RuntimeError(f"the map is {size} bytes, over {LIMIT}")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(Path(work, "world.pmtiles"), OUT)
print(f"{OUT.name}: {size} bytes")
