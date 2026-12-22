#!/usr/bin/env python3
"""
Process City of Toronto 2026 3D Massing Shapefile into:
1. public/data/toronto-buildings.pmtiles (zoom-tiered z10-z15 vector tiles, layer="buildings", props: h, min_h)
2. data/buildings.sqlite (SQLite R-tree index of building footprints for <2ms envelope lookup)

Handles the two sources in 3DMassingShapefile_2026_WGS84.shp:
- 'Geospatial Competency Centre': ~477k clean 2D building footprints
- 'City Planning': ~2.74M 3D mesh faces belonging to ~3,132 detailed downtown/midtown towers,
  which are dissolved by buildingid into crisp solid tower footprints.
"""
import json
import math
import sqlite3
import subprocess
import time
from collections import defaultdict
from pathlib import Path

import shapefile
from shapely.geometry import Polygon, MultiPolygon, mapping
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
SHP_PATH = ROOT / "data" / "raw" / "massing" / "3DMassingShapefile_2026_WGS84.shp"
PROC_DIR = ROOT / "data" / "processed"
PROC_DIR.mkdir(parents=True, exist_ok=True)
GEOJSONL_PATH = PROC_DIR / "buildings.geojsonl"
PMTILES_PATH = ROOT / "public" / "data" / "toronto-buildings.pmtiles"
DB_PATH = ROOT / "data" / "buildings.sqlite"

ORIGIN_SHIFT = 20037508.342789244
RAD2DEG = 180.0 / math.pi
PI_OVER_SHIFT = math.pi / ORIGIN_SHIFT
DEG_OVER_SHIFT = 180.0 / ORIGIN_SHIFT


def merc_to_wgs84_pt(x: float, y: float):
    lon = round(x * DEG_OVER_SHIFT, 6)
    lat = round(math.atan(math.sinh(y * PI_OVER_SHIFT)) * RAD2DEG, 6)
    return [lon, lat]


def shape_parts_to_rings_merc(shp):
    pts = shp.points
    parts = list(shp.parts) + [len(pts)]
    rings = []
    for i in range(len(parts) - 1):
        ring = pts[parts[i] : parts[i + 1]]
        if len(ring) >= 4:
            rings.append(ring)
    return rings


def merc_rings_to_wgs84_geom(rings):
    if not rings:
        return None
    wgs_rings = [[merc_to_wgs84_pt(x, y) for x, y in r] for r in rings]
    # Ensure closed
    for r in wgs_rings:
        if r[0] != r[-1]:
            r.append(r[0])
    # Single polygon with optional holes (first ring outer)
    if len(wgs_rings) == 1:
        return {"type": "Polygon", "coordinates": wgs_rings}
    return {"type": "Polygon", "coordinates": wgs_rings}


def shapely_merc_to_wgs84_geojson(geom):
    def conv_ring(coords):
        ring = [merc_to_wgs84_pt(x, y) for x, y in coords]
        if ring and ring[0] != ring[-1]:
            ring.append(ring[0])
        return ring

    if isinstance(geom, Polygon):
        rings = [conv_ring(geom.exterior.coords)]
        for interior in geom.interiors:
            rings.append(conv_ring(interior.coords))
        return {"type": "Polygon", "coordinates": rings}
    elif isinstance(geom, MultiPolygon):
        polys = []
        for p in geom.geoms:
            if p.area < 4.0:
                continue
            rings = [conv_ring(p.exterior.coords)]
            for interior in p.interiors:
                rings.append(conv_ring(interior.coords))
            polys.append(rings)
        if not polys:
            return None
        if len(polys) == 1:
            return {"type": "Polygon", "coordinates": polys[0]}
        return {"type": "MultiPolygon", "coordinates": polys}
    return None


def geom_bbox(geom):
    minx = 180.0
    miny = 90.0
    maxx = -180.0
    maxy = -90.0
    if geom["type"] == "Polygon":
        for x, y in geom["coordinates"][0]:
            if x < minx: minx = x
            if x > maxx: maxx = x
            if y < miny: miny = y
            if y > maxy: maxy = y
    else:
        for poly in geom["coordinates"]:
            for x, y in poly[0]:
                if x < minx: minx = x
                if x > maxx: maxx = x
                if y < miny: miny = y
                if y > maxy: maxy = y
    return minx, maxx, miny, maxy


def init_db(db_path: Path):
    if db_path.exists():
        db_path.unlink()
    conn = sqlite3.connect(str(db_path))
    conn.execute("PRAGMA journal_mode = OFF")
    conn.execute("PRAGMA synchronous = OFF")
    conn.execute("PRAGMA temp_store = MEMORY")
    conn.execute(
        """
        CREATE TABLE buildings (
            id INTEGER PRIMARY KEY,
            building_id INTEGER,
            height_m REAL,
            base_elev_m REAL,
            area_m2 REAL,
            geom_json TEXT
        )
        """
    )
    conn.execute(
        """
        CREATE VIRTUAL TABLE buildings_rtree USING rtree(
            id, min_lng, max_lng, min_lat, max_lat
        )
        """
    )
    return conn


def main():
    t0 = time.time()
    print(f"Reading {SHP_PATH} ...")
    sf = shapefile.Reader(str(SHP_PATH))
    total = len(sf)
    print(f"Total raw features: {total:,}")

    conn = init_db(DB_PATH)
    cur = conn.cursor()

    cp_polys = defaultdict(list)
    cp_meta = {}  # buildingid -> [max_h, base_elev]

    emitted = 0
    row_id = 0
    batch_b = []
    batch_r = []

    def flush_batches():
        nonlocal batch_b, batch_r
        if batch_b:
            cur.executemany(
                "INSERT INTO buildings (id, building_id, height_m, base_elev_m, area_m2, geom_json) VALUES (?, ?, ?, ?, ?, ?)",
                batch_b,
            )
            cur.executemany(
                "INSERT INTO buildings_rtree (id, min_lng, max_lng, min_lat, max_lat) VALUES (?, ?, ?, ?, ?)",
                batch_r,
            )
            batch_b = []
            batch_r = []

    with open(GEOJSONL_PATH, "w") as out:
        for idx, sr in enumerate(sf.iterShapeRecords()):
            if idx and idx % 500000 == 0:
                print(f"  scanned {idx:,}/{total:,} ({time.time()-t0:.1f}s), emitted={emitted:,}, cp_ids={len(cp_polys):,}")
            rec = sr.record
            bid = rec[0]
            src = rec[1]
            base_elev = rec[2] or 0.0
            h = rec[3] or 0.0
            area = rec[6] or 0.0

            if h < 1.8:
                continue

            if src == "City Planning":
                # Collect non-vertical facets to dissolve per buildingid
                if area < 0.15:
                    continue
                shp = sr.shape
                rings = shape_parts_to_rings_merc(shp)
                if not rings:
                    continue
                try:
                    poly = Polygon(rings[0], rings[1:] if len(rings) > 1 else None)
                    if not poly.is_valid:
                        poly = poly.buffer(0)
                    if not poly.is_empty:
                        cp_polys[bid].append(poly)
                        prev = cp_meta.get(bid)
                        if prev is None or h > prev[0]:
                            cp_meta[bid] = (h, base_elev)
                except Exception:
                    continue
            else:
                # Geospatial Competency Centre: already clean footprints
                if area < 10.0:
                    continue
                shp = sr.shape
                rings = shape_parts_to_rings_merc(shp)
                geom = merc_rings_to_wgs84_geom(rings)
                if not geom:
                    continue
                h_round = round(float(h), 1)
                feat = {
                    "type": "Feature",
                    "properties": {"h": h_round, "min_h": 0},
                    "geometry": geom,
                }
                out.write(json.dumps(feat, separators=(",", ":")) + "\n")
                emitted += 1
                row_id += 1
                minx, maxx, miny, maxy = geom_bbox(geom)
                batch_b.append((row_id, int(bid or 0), h_round, round(float(base_elev), 1), round(float(area), 1), json.dumps(geom, separators=(",", ":"))))
                batch_r.append((row_id, minx, maxx, miny, maxy))
                if len(batch_b) >= 10000:
                    flush_batches()

        print(f"Dissolving {len(cp_polys):,} City Planning 3D mesh buildings...")
        cp_emitted = 0
        for bid, polys in cp_polys.items():
            try:
                # Small positive/negative buffer closes tiny mesh gaps between triangles
                merged = unary_union(polys)
                if merged.is_empty:
                    continue
                merged = merged.buffer(0.25).buffer(-0.25).simplify(0.4, preserve_topology=True)
                if merged.is_empty or merged.area < 10.0:
                    continue
                geom = shapely_merc_to_wgs84_geojson(merged)
                if not geom:
                    continue
                h, base_elev = cp_meta[bid]
                h_round = round(float(h), 1)
                feat = {
                    "type": "Feature",
                    "properties": {"h": h_round, "min_h": 0},
                    "geometry": geom,
                }
                out.write(json.dumps(feat, separators=(",", ":")) + "\n")
                emitted += 1
                cp_emitted += 1
                row_id += 1
                minx, maxx, miny, maxy = geom_bbox(geom)
                batch_b.append((row_id, int(bid or 0), h_round, round(float(base_elev), 1), round(float(merged.area), 1), json.dumps(geom, separators=(",", ":"))))
                batch_r.append((row_id, minx, maxx, miny, maxy))
                if len(batch_b) >= 2000:
                    flush_batches()
            except Exception:
                continue

        flush_batches()
        conn.commit()
        conn.close()
        print(f"Dissolved {cp_emitted:,} City Planning buildings. Total emitted: {emitted:,} ({time.time()-t0:.1f}s)")

    print(f"Building PMTiles archive at {PMTILES_PATH} with tippecanoe...")
    t1 = time.time()
    cmd = [
        "tippecanoe",
        "-o", str(PMTILES_PATH),
        "--force",
        "-l", "buildings",
        "-Z", "10",
        "-z", "15",
        "--drop-smallest-as-needed",
        "--coalesce-smallest-as-needed",
        "--extend-zooms-if-still-dropping",
        "--read-parallel",
        str(GEOJSONL_PATH),
    ]
    subprocess.run(cmd, check=True)
    size_mb = PMTILES_PATH.stat().st_size / (1024 * 1024)
    db_mb = DB_PATH.stat().st_size / (1024 * 1024)
    print(f"DONE! PMTiles: {PMTILES_PATH} ({size_mb:.2f} MB) in {time.time()-t1:.1f}s | Buildings SQLite: {db_mb:.2f} MB | Total: {time.time()-t0:.1f}s")


if __name__ == "__main__":
    main()
