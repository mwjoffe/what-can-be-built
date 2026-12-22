#!/usr/bin/env python3
"""
Exports compact static lookup artifacts into `public/data/` so the entire
"Toronto in Clay" app runs 100% statically on GitHub Pages with zero backend:

- `public/data/stations.json` — 120 MTSA/PMTSA station centroids & metadata
- `public/data/zba-index.json` — 1,578 Zoning By-law Amendment (OZ) records
- `public/data/zoning-grid/{ix}_{iy}.json` — 0.025° (~2.5 km) spatial shards of
  Zoning Areas, Height Overlays, and Lot Coverage Overlays from `data/civic.sqlite`
  (coordinates rounded to 5 decimals / ~1.1 m for compact on-demand loading).
"""
import json
import math
import shutil
import sqlite3
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
PUB_DATA = ROOT / "public" / "data"
GRID_DIR = PUB_DATA / "zoning-grid"
STEP = 0.025  # ~2.5 km cells across Toronto

# Toronto bounding origin for clean non-negative integer grid keys
ORIGIN_LNG = -79.68
ORIGIN_LAT = 43.55


def round_coords(obj):
    if isinstance(obj, float):
        return round(obj, 5)
    if isinstance(obj, list):
        return [round_coords(x) for x in obj]
    return obj


def geom_bbox(geom):
    xs, ys = [], []

    def walk(c):
        if isinstance(c[0], (int, float)):
            xs.append(c[0])
            ys.append(c[1])
        else:
            for item in c:
                walk(item)

    walk(geom["coordinates"])
    return min(xs), min(ys), max(xs), max(ys)


def cells_for_bbox(min_lng, min_lat, max_lng, max_lat):
    ix0 = max(0, int(math.floor((min_lng - ORIGIN_LNG) / STEP)))
    ix1 = max(0, int(math.floor((max_lng - ORIGIN_LNG) / STEP)))
    iy0 = max(0, int(math.floor((min_lat - ORIGIN_LAT) / STEP)))
    iy1 = max(0, int(math.floor((max_lat - ORIGIN_LAT) / STEP)))
    # Cap anomalous city-spanning polygons to avoid blowing up every cell
    if (ix1 - ix0 + 1) * (iy1 - iy0 + 1) > 120:
        return []
    out = []
    for ix in range(ix0, ix1 + 1):
        for iy in range(iy0, iy1 + 1):
            out.append((ix, iy))
    return out


def main():
    PUB_DATA.mkdir(parents=True, exist_ok=True)
    if GRID_DIR.exists():
        shutil.rmtree(GRID_DIR)
    GRID_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Copy zba-index.json
    shutil.copy2(DATA_DIR / "zba-index.json", PUB_DATA / "zba-index.json")

    # 2. Export lightweight stations.json
    mtsa_raw = json.loads((DATA_DIR / "mtsa-index.json").read_text(encoding="utf-8"))
    stations = [
        {
            "id": m["id"],
            "name": m["stationName"],
            "transitLine": m["transitLine"],
            "mtsaType": m["mtsaType"],
            "coordinates": m["centroid"],
            "draftMinFsi": m.get("draftMinFsi"),
            "draftMaxHeightM": m.get("draftMaxHeightM"),
            "draftMaxStoreys": m.get("draftMaxStoreys"),
            "summaryNote": m.get("summaryNote"),
        }
        for m in mtsa_raw.get("mtsas", [])
    ]
    (PUB_DATA / "stations.json").write_text(
        json.dumps(stations, separators=(",", ":")), encoding="utf-8"
    )

    # 3. Export neighbourhoods-index.json copy for instant client search
    shutil.copy2(
        DATA_DIR / "neighbourhoods-index.json", PUB_DATA / "neighbourhoods-index.json"
    )

    # 4. Shard civic.sqlite zoning layers into 0.025° grid JSON files
    con = sqlite3.connect(DATA_DIR / "civic.sqlite")
    cur = con.cursor()

    grid = defaultdict(lambda: {"z": [], "h": [], "c": []})

    # Zoning areas: [zone, zn_string, fsi_total, fsi_comm, fsi_res, coverage, excptn_no, zbl_sectn, geom]
    cur.execute(
        """SELECT zn_zone, zn_string, fsi_total, fsi_comm, fsi_res, coverage, excptn_no, zbl_sectn, geom_json
           FROM zoning_areas"""
    )
    z_count = 0
    for row in cur.fetchall():
        geom = json.loads(row[8])
        min_lng, min_lat, max_lng, max_lat = geom_bbox(geom)
        compact_geom = {"t": geom["type"][0], "c": round_coords(geom["coordinates"])}
        item = [row[0], row[1], row[2], row[3], row[4], row[5], row[6], row[7], compact_geom]
        for cell in cells_for_bbox(min_lng, min_lat, max_lng, max_lat):
            grid[cell]["z"].append(item)
        z_count += 1

    # Height overlays: [ht_label, ht_stories, geom]
    cur.execute("SELECT ht_label, ht_stories, geom_json FROM zoning_heights")
    h_count = 0
    for row in cur.fetchall():
        geom = json.loads(row[2])
        min_lng, min_lat, max_lng, max_lat = geom_bbox(geom)
        compact_geom = {"t": geom["type"][0], "c": round_coords(geom["coordinates"])}
        item = [row[0], row[1], compact_geom]
        for cell in cells_for_bbox(min_lng, min_lat, max_lng, max_lat):
            grid[cell]["h"].append(item)
        h_count += 1

    # Lot coverage overlays: [prcnt_cver, geom]
    cur.execute("SELECT prcnt_cver, geom_json FROM zoning_coverage")
    c_count = 0
    for row in cur.fetchall():
        geom = json.loads(row[1])
        min_lng, min_lat, max_lng, max_lat = geom_bbox(geom)
        compact_geom = {"t": geom["type"][0], "c": round_coords(geom["coordinates"])}
        item = [row[0], compact_geom]
        for cell in cells_for_bbox(min_lng, min_lat, max_lng, max_lat):
            grid[cell]["c"].append(item)
        c_count += 1

    con.close()

    total_bytes = 0
    max_bytes = 0
    for (ix, iy), payload in grid.items():
        path = GRID_DIR / f"{ix}_{iy}.json"
        text = json.dumps(payload, separators=(",", ":"))
        path.write_text(text, encoding="utf-8")
        sz = len(text.encode("utf-8"))
        total_bytes += sz
        if sz > max_bytes:
            max_bytes = sz

    meta = {
        "originLng": ORIGIN_LNG,
        "originLat": ORIGIN_LAT,
        "step": STEP,
        "cellCount": len(grid),
    }
    (GRID_DIR / "meta.json").write_text(json.dumps(meta), encoding="utf-8")

    print(
        f"Exported {z_count} zones, {h_count} heights, {c_count} coverages into "
        f"{len(grid)} grid cells ({total_bytes/1024/1024:.1f} MB total, largest cell {max_bytes/1024:.0f} KB)"
    )


if __name__ == "__main__":
    main()
