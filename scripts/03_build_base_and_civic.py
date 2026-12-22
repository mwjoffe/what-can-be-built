#!/usr/bin/env python3
"""
Build all civic spatial indexes and lightweight frontend GeoJSON layers from
City of Toronto Open Data:
- data/civic.sqlite (R-tree spatial index for neighbourhoods, Zoning By-law 569-2013
  areas/heights/coverage, 120 MTSAs, 37 TOCs, parks/ravines, and waterbodies)
- public/data/neighbourhoods.geojson & data/neighbourhoods-index.json (all 158)
- data/mtsa-index.json & public/data/mtsa-walksheds.geojson (all 120 MTSAs + TOCs)
- public/data/transit-lines.geojson (TTC Subway + LRT + Ontario Line + GO Rail traces)
- public/data/parks.geojson (simplified parks & ravines for clay maquette)
- public/data/water.geojson (simplified Lake Ontario + rivers for clay maquette)
"""
import json
import sqlite3
import subprocess
import time
from collections import Counter, defaultdict
from pathlib import Path

from shapely.geometry import shape, mapping, Polygon, box
from shapely.ops import unary_union
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
PROC_DIR = ROOT / "data" / "processed"
PROC_DIR.mkdir(parents=True, exist_ok=True)
PUB_DIR = ROOT / "public" / "data"
PUB_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = ROOT / "data" / "civic.sqlite"


def round_coords(obj, prec=5):
    if isinstance(obj, float):
        return round(obj, prec)
    if isinstance(obj, list):
        return [round_coords(x, prec) for x in obj]
    if isinstance(obj, dict):
        return {k: round_coords(v, prec) for k, v in obj.items()}
    return obj


def clean_geom(g, simplify_tol=None):
    if g is None:
        return None
    sg = shape(g)
    if not sg.is_valid:
        sg = sg.buffer(0)
    if sg.is_empty:
        return None
    if simplify_tol:
        sg = sg.simplify(simplify_tol, preserve_topology=True)
        if sg.is_empty:
            return None
    return sg


def reproject_shp_to_geojson(shp_path: Path, out_geojson: Path):
    cmd = [
        "ogr2ogr",
        "-f", "GeoJSON",
        "-t_srs", "EPSG:4326",
        "-dim", "XY",
        "-overwrite",
        str(out_geojson),
        str(shp_path),
    ]
    subprocess.run(cmd, check=True)


def infer_transit_line(station_name: str, lat: float, lng: float) -> str:
    n = station_name.lower()
    # Explicit line keywords / well-known stations
    line5_stations = {
        "mount dennis", "keelesdale", "caledonia", "fairbank", "oakwood",
        "cedarvale", "forest hill", "chaplin", "avenue", "mount pleasant",
        "leaside", "laird", "sunnybrook park", "don valley", "science centre",
        "aga khan", "wynford", "sloane", "o'connor", "pharmacy (eglinton)",
        "hakimi lebovic", "golden mile", "birchmount (eglinton)", "ionview",
    }
    line6_stations = {
        "humber college", "westmore", "martin grove", "albion", "stevenson",
        "mount olive", "rowntree mills", "pearldale", "duncanwoods", "milvan rumike",
        "emery", "signet arrow", "norfinch oakdale", "jane and finch", "driftwood",
        "tobermory", "sentinel",
    }
    line4_stations = {"bayview", "bessarion", "leslie", "don mills"}
    ontario_line_stations = {
        "exhibition", "king-bathurst", "queen-spadina", "corktown", "moss park",
        "east harbour", "riverside-leslieville", "leslieville", "gerrard", "cosburn",
        "thorncliffe park", "flemingdon park", "front-spadina",
    }
    line2_stations = {
        "kipling", "islington", "royal york", "old mill", "jane", "runnymede",
        "high park", "keele", "dundas west", "lansdowne", "dufferin", "ossington",
        "christie", "bathurst", "spadina", "st george", "bay", "bloor-yonge",
        "sherbourne", "castle frank", "broadview", "chester", "pape", "donlands",
        "greenwood", "coxwell", "woodbine", "main street", "victoria park",
        "warden", "kennedy", "lawrence east", "scarborough centre", "sheppard east",
    }
    line1_stations = {
        "finch", "north york centre", "sheppard-yonge", "york mills", "lawrence",
        "eglinton", "davisville", "st clair", "summerhill", "rosedale", "wellesley",
        "college", "dundas", "tmu", "queen", "king", "union", "st andrew", "osgoode",
        "st patrick", "queen's park", "queens park", "museum", "dupont", "st clair west",
        "eglinton west", "glencairn", "lawrence west", "yorkdale", "wilson",
        "sheppard west", "downsview park", "finch west", "york university",
        "pioneer village",
    }
    if n == "king-liberty":
        return "GO Rail / Ontario Line"
    if " go" in n or "go " in n or "mimico" in n or "long branch" in n or "danforth" in n or "scarborough" == n or "eglinton go" in n or "guildwood" in n or "rouge hill" in n or "agincourt" in n or "milliken" in n or "oriole" in n or "old cummer" in n or "weston" in n or "etobicoke north" in n or "bloor" == n or "park lawn" in n:
        return "GO Rail"
    for s in ontario_line_stations:
        if s == n or s in n:
            return "Ontario Line"
    for s in line5_stations:
        if s in n:
            return "Line 5 Eglinton"
    for s in line6_stations:
        if s in n:
            return "Line 6 Finch West"
    for s in line4_stations:
        if s == n or (len(s) > 6 and s in n):
            return "Line 4 Sheppard"
    for s in line1_stations:
        if s == n or (len(s) > 5 and s in n):
            return "Line 1 Yonge-University"
    for s in line2_stations:
        if s == n or (len(s) > 5 and s in n):
            return "Line 2 Bloor-Danforth"
    if "eglinton" in n:
        return "Line 5 Eglinton"
    if "finch" in n:
        return "Line 6 Finch West"
    if "sheppard" in n:
        return "Line 4 Sheppard"
    return "Rapid Transit (TTC / GO)"


def draft_mtsa_policy(station_name: str, transit_line: str, mtsa_type: str, lat: float, lng: float):
    """
    Derive official-plan-aligned Dec 2026 Draft MTSA / Minister-Approved PMTSA
    framework parameters (minimum density FSI + typical draft height envelope).
    Distinct from in-force Zoning By-law 569-2013.
    """
    is_pmtsa = "protected" in (mtsa_type or "").lower()
    # Downtown / Growth Centre core proximity
    dist_downtown = ((lat - 43.653) ** 2 + (lng - (-79.383)) ** 2) ** 0.5
    dist_yonge_eg = ((lat - 43.7068) ** 2 + (lng - (-79.3983)) ** 2) ** 0.5
    dist_nycc = ((lat - 43.7675) ** 2 + (lng - (-79.4128)) ** 2) ** 0.5
    dist_scc = ((lat - 43.7745) ** 2 + (lng - (-79.2578)) ** 2) ** 0.5

    if dist_downtown < 0.025:
        min_fsi, max_h, max_s = 6.0, 120.0, 38
        tier = "Downtown & Central Waterfront PMTSA"
    elif dist_yonge_eg < 0.015 or dist_nycc < 0.018 or dist_scc < 0.018:
        min_fsi, max_h, max_s = 5.0, 95.0, 30
        tier = "Urban Growth Centre PMTSA"
    elif "Line 1" in transit_line or "Line 2" in transit_line or "Ontario Line" in transit_line:
        min_fsi, max_h, max_s = (4.0, 65.0, 20) if is_pmtsa else (3.5, 48.0, 15)
        tier = "Subway / Ontario Line PMTSA" if is_pmtsa else "Subway / Rapid Transit MTSA"
    elif "Line 4" in transit_line or "Line 5" in transit_line or "Line 6" in transit_line:
        min_fsi, max_h, max_s = (3.5, 50.0, 16) if is_pmtsa else (3.0, 38.0, 12)
        tier = "LRT / Subway Corridor PMTSA" if is_pmtsa else "LRT Corridor MTSA"
    else:
        min_fsi, max_h, max_s = (3.0, 48.0, 15) if is_pmtsa else (2.5, 36.0, 11)
        tier = "GO Rail / Regional Transit PMTSA" if is_pmtsa else "GO Rail MTSA"

    note = (
        f"Within the Minister-approved {station_name} {mtsa_type} ({tier}). "
        f"Draft Dec 2026 MTSA implementing zoning proposes higher as-of-right transit-supportive "
        f"densities (target minimum {min_fsi:.1f} FSI, up to ~{max_s} storeys / {int(max_h)} m near the station core), "
        f"subject to City Council adoption of implementing By-law 569-2013 amendments."
    )
    return min_fsi, max_h, max_s, note


def build_transit_lines_geojson():
    ttc_geojson = PROC_DIR / "ttc-subway-4326.geojson"
    reproject_shp_to_geojson(RAW_DIR / "ttc" / "TTC_SUBWAY_LINES_WGS84.shp", ttc_geojson)
    with open(ttc_geojson) as f:
        ttc_data = json.load(f)

    features = []
    for feat in ttc_data["features"]:
        rname = feat["properties"].get("ROUTE_NAME", "")
        if "LINE 3" in rname.upper():
            continue  # Decommissioned Scarborough RT
        rid = feat["properties"].get("RID")
        features.append({
            "type": "Feature",
            "properties": {
                "name": rname.title(),
                "lineCode": f"Line {rid}",
                "mode": "subway",
            },
            "geometry": round_coords(feat["geometry"], 5),
        })

    # Add 2026 Rapid Transit & GO Rail traces within Toronto (accurate alignment coordinates)
    extra_lines = [
        (
            "Line 5 Eglinton Crosstown",
            "Line 5",
            "lrt",
            [
                [-79.4864, 43.6881], [-79.4744, 43.6904], [-79.4656, 43.6922],
                [-79.4550, 43.6956], [-79.4426, 43.6980], [-79.4357, 43.6993],
                [-79.4254, 43.7013], [-79.4173, 43.7028], [-79.4079, 43.7048],
                [-79.3983, 43.7068], [-79.3902, 43.7084], [-79.3767, 43.7111],
                [-79.3652, 43.7134], [-79.3490, 43.7171], [-79.3388, 43.7204],
                [-79.3324, 43.7222], [-79.3263, 43.7235], [-79.3125, 43.7254],
                [-79.3016, 43.7273], [-79.2966, 43.7282], [-79.2913, 43.7292],
                [-79.2862, 43.7302], [-79.2772, 43.7318], [-79.2708, 43.7330],
                [-79.2636, 43.7325],
            ],
        ),
        (
            "Line 6 Finch West",
            "Line 6",
            "lrt",
            [
                [-79.6016, 43.7302], [-79.5993, 43.7351], [-79.5913, 43.7379],
                [-79.5839, 43.7405], [-79.5754, 43.7434], [-79.5663, 43.7466],
                [-79.5566, 43.7498], [-79.5469, 43.7525], [-79.5389, 43.7544],
                [-79.5284, 43.7568], [-79.5177, 43.7592], [-79.5082, 43.7613],
                [-79.4992, 43.7633], [-79.4910, 43.7652],
            ],
        ),
        (
            "Ontario Line",
            "Ontario Line",
            "subway",
            [
                [-79.4191, 43.6358], [-79.4024, 43.6439], [-79.3961, 43.6487],
                [-79.3867, 43.6508], [-79.3792, 43.6524], [-79.3705, 43.6546],
                [-79.3607, 43.6512], [-79.3461, 43.6562], [-79.3418, 43.6621],
                [-79.3435, 43.6688], [-79.3448, 43.6799], [-79.3459, 43.6897],
                [-79.3455, 43.7043], [-79.3360, 43.7118], [-79.3388, 43.7204],
            ],
        ),
        (
            "GO Lakeshore West",
            "GO LW",
            "go_rail",
            [
                [-79.5457, 43.5917], [-79.4972, 43.6164], [-79.4765, 43.6266],
                [-79.4191, 43.6358], [-79.3806, 43.6452],
            ],
        ),
        (
            "GO Lakeshore East",
            "GO LE",
            "go_rail",
            [
                [-79.3806, 43.6452], [-79.3461, 43.6562], [-79.3002, 43.6865],
                [-79.2546, 43.7169], [-79.2320, 43.7397], [-79.1981, 43.7550],
                [-79.1304, 43.7803],
            ],
        ),
        (
            "GO Kitchener / UP Express",
            "GO KI",
            "go_rail",
            [
                [-79.3806, 43.6452], [-79.4235, 43.6442], [-79.4503, 43.6565],
                [-79.4864, 43.6881], [-79.5142, 43.7001], [-79.5637, 43.7064],
                [-79.6120, 43.6815],
            ],
        ),
        (
            "GO Barrie",
            "GO BR",
            "go_rail",
            [
                [-79.3806, 43.6452], [-79.4397, 43.6580], [-79.4656, 43.6922],
                [-79.4783, 43.7536], [-79.4810, 43.7890],
            ],
        ),
        (
            "GO Stouffville",
            "GO ST",
            "go_rail",
            [
                [-79.2546, 43.7169], [-79.2636, 43.7325], [-79.2842, 43.7858],
                [-79.3016, 43.8231],
            ],
        ),
        (
            "GO Richmond Hill",
            "GO RH",
            "go_rail",
            [
                [-79.3806, 43.6452], [-79.3548, 43.6710], [-79.3646, 43.7652],
                [-79.3712, 43.7924],
            ],
        ),
    ]
    for name, code, mode, coords in extra_lines:
        features.append({
            "type": "Feature",
            "properties": {"name": name, "lineCode": code, "mode": mode},
            "geometry": {"type": "LineString", "coordinates": coords},
        })

    out_path = PUB_DIR / "transit-lines.geojson"
    out_path.write_text(json.dumps({"type": "FeatureCollection", "features": features}, separators=(",", ":")))
    print(f"Wrote {out_path} ({len(features)} lines, {out_path.stat().st_size:,} bytes)")


def init_civic_db(db_path: Path):
    if db_path.exists():
        db_path.unlink()
    conn = sqlite3.connect(str(db_path))
    conn.execute("PRAGMA journal_mode = OFF")
    conn.execute("PRAGMA synchronous = OFF")
    conn.execute("PRAGMA temp_store = MEMORY")

    conn.executescript(
        """
        CREATE TABLE neighbourhoods (
            id INTEGER PRIMARY KEY,
            area_code TEXT,
            name TEXT,
            centroid_lng REAL,
            centroid_lat REAL,
            min_lng REAL, min_lat REAL, max_lng REAL, max_lat REAL,
            dominant_zones_json TEXT,
            mtsa_stations_json TEXT,
            has_mtsa INTEGER,
            geom_json TEXT
        );
        CREATE VIRTUAL TABLE neighbourhoods_rtree USING rtree(id, min_lng, max_lng, min_lat, max_lat);

        CREATE TABLE zoning_areas (
            id INTEGER PRIMARY KEY,
            zn_zone TEXT,
            zn_string TEXT,
            fsi_total REAL,
            fsi_comm REAL,
            fsi_res REAL,
            coverage REAL,
            excptn_no TEXT,
            zbl_sectn TEXT,
            zbl_chapt TEXT,
            geom_json TEXT
        );
        CREATE VIRTUAL TABLE zoning_areas_rtree USING rtree(id, min_lng, max_lng, min_lat, max_lat);

        CREATE TABLE zoning_heights (
            id INTEGER PRIMARY KEY,
            ht_label REAL,
            ht_stories INTEGER,
            ht_string TEXT,
            geom_json TEXT
        );
        CREATE VIRTUAL TABLE zoning_heights_rtree USING rtree(id, min_lng, max_lng, min_lat, max_lat);

        CREATE TABLE zoning_coverage (
            id INTEGER PRIMARY KEY,
            prcnt_cver REAL,
            geom_json TEXT
        );
        CREATE VIRTUAL TABLE zoning_coverage_rtree USING rtree(id, min_lng, max_lng, min_lat, max_lat);

        CREATE TABLE mtsa (
            id INTEGER PRIMARY KEY,
            station_name TEXT,
            transit_line TEXT,
            mtsa_type TEXT,
            sasp_no INTEGER,
            centroid_lng REAL,
            centroid_lat REAL,
            draft_min_fsi REAL,
            draft_max_height_m REAL,
            draft_max_storeys INTEGER,
            summary_note TEXT,
            geom_json TEXT
        );
        CREATE VIRTUAL TABLE mtsa_rtree USING rtree(id, min_lng, max_lng, min_lat, max_lat);

        CREATE TABLE toc_areas (
            id INTEGER PRIMARY KEY,
            name TEXT,
            description TEXT,
            transit_line TEXT,
            managed_by TEXT,
            geom_json TEXT
        );
        CREATE VIRTUAL TABLE toc_areas_rtree USING rtree(id, min_lng, max_lng, min_lat, max_lat);

        CREATE TABLE parks_ravines (
            id INTEGER PRIMARY KEY,
            name TEXT,
            kind TEXT,
            area_class TEXT,
            geom_json TEXT
        );
        CREATE VIRTUAL TABLE parks_ravines_rtree USING rtree(id, min_lng, max_lng, min_lat, max_lat);

        CREATE TABLE water (
            id INTEGER PRIMARY KEY,
            name TEXT,
            subtype TEXT,
            geom_json TEXT
        );
        CREATE VIRTUAL TABLE water_rtree USING rtree(id, min_lng, max_lng, min_lat, max_lat);
        """
    )
    return conn


def main():
    t0 = time.time()
    conn = init_civic_db(DB_PATH)
    cur = conn.cursor()

    # 1. Reproject MTSA and Ravine shapefiles to WGS84 GeoJSON
    mtsa_geojson = PROC_DIR / "mtsa-4326.geojson"
    reproject_shp_to_geojson(RAW_DIR / "mtsa" / "MajorTransitStationAreaDelinations_Jan2026.shp", mtsa_geojson)
    ravine_geojson = PROC_DIR / "ravine-4326.geojson"
    reproject_shp_to_geojson(RAW_DIR / "ravine" / "RAVINE_BYLAW_WGS84.shp", ravine_geojson)

    # 2. Transit lines
    build_transit_lines_geojson()

    # 3. MTSAs (120)
    print("Processing 120 MTSAs...")
    with open(mtsa_geojson) as f:
        mtsa_fc = json.load(f)

    mtsa_shapes = []
    mtsa_records = []
    mtsa_pub_feats = []
    for idx, feat in enumerate(mtsa_fc["features"], start=1):
        sg = clean_geom(feat["geometry"])
        if not sg:
            continue
        p = feat["properties"]
        sname = (p.get("StationNam") or f"Station {idx}").strip()
        mtype = (p.get("MTSA_Type") or "Major Transit Station Area").strip()
        sasp = int(p["SASP_No"]) if p.get("SASP_No") is not None else None
        c = sg.centroid
        minx, miny, maxx, maxy = sg.bounds
        tline = infer_transit_line(sname, c.y, c.x)
        min_fsi, max_h, max_s, note = draft_mtsa_policy(sname, tline, mtype, c.y, c.x)
        g_exact = round_coords(mapping(sg), 5)
        g_simp = round_coords(mapping(sg.simplify(0.0001, preserve_topology=True)), 5)

        cur.execute(
            """INSERT INTO mtsa VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
            (idx, sname, tline, mtype, sasp, round(c.x, 5), round(c.y, 5), min_fsi, max_h, max_s, note, json.dumps(g_exact, separators=(",", ":"))),
        )
        cur.execute("INSERT INTO mtsa_rtree VALUES (?,?,?,?,?)", (idx, minx, maxx, miny, maxy))
        mtsa_shapes.append(sg)
        rec = {
            "id": f"mtsa-{idx}",
            "stationName": sname,
            "transitLine": tline,
            "mtsaType": mtype,
            "saspNo": sasp,
            "centroid": [round(c.x, 5), round(c.y, 5)],
            "bbox": [round(minx, 5), round(miny, 5), round(maxx, 5), round(maxy, 5)],
            "draftMinFsi": min_fsi,
            "draftMaxHeightM": max_h,
            "draftMaxStoreys": max_s,
            "effectiveStatus": "Draft Dec 2026 MTSA / Minister-Approved Official Plan SASP",
            "summaryNote": note,
        }
        mtsa_records.append(rec)
        mtsa_pub_feats.append({
            "type": "Feature",
            "properties": {
                "id": rec["id"],
                "stationName": sname,
                "transitLine": tline,
                "mtsaType": mtype,
                "draftMinFsi": min_fsi,
                "draftMaxStoreys": max_s,
            },
            "geometry": g_simp,
        })

    # Also load TOC stations + areas
    with open(RAW_DIR / "toc-stations-4326.geojson") as f:
        toc_stations_fc = json.load(f)
    toc_stations = []
    for idx, feat in enumerate(toc_stations_fc["features"], start=1):
        g = feat.get("geometry")
        if not g:
            continue
        sg = shape(g)
        c = sg.centroid
        p = feat["properties"]
        toc_stations.append({
            "id": f"toc-{idx}",
            "stationName": (p.get("STATION_NAME") or "").strip(),
            "transitLine": (p.get("TRANSIT_LINE") or "Rapid Transit").strip(),
            "status": (p.get("ACTIVE") or "").strip(),
            "centroid": [round(c.x, 5), round(c.y, 5)],
        })

    with open(RAW_DIR / "toc-areas-4326.geojson") as f:
        toc_areas_fc = json.load(f)
    for idx, feat in enumerate(toc_areas_fc["features"], start=1):
        sg = clean_geom(feat.get("geometry"))
        if not sg:
            continue
        p = feat["properties"]
        minx, miny, maxx, maxy = sg.bounds
        cur.execute(
            "INSERT INTO toc_areas VALUES (?,?,?,?,?,?)",
            (
                idx,
                (p.get("NAME") or "").strip(),
                (p.get("DESCRIPTIO") or "").strip(),
                (p.get("TRANSIT_LI") or "").strip(),
                (p.get("MANAGEDBY") or "").strip(),
                json.dumps(round_coords(mapping(sg), 5), separators=(",", ":")),
            ),
        )
        cur.execute("INSERT INTO toc_areas_rtree VALUES (?,?,?,?,?)", (idx, minx, maxx, miny, maxy))

    (ROOT / "data" / "mtsa-index.json").write_text(
        json.dumps({"mtsaCount": len(mtsa_records), "mtsas": mtsa_records, "tocStations": toc_stations}, indent=2)
    )
    (PUB_DIR / "mtsa-walksheds.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": mtsa_pub_feats}, separators=(",", ":"))
    )
    print(f"Indexed {len(mtsa_records)} MTSAs and {len(toc_stations)} TOC stations.")

    # 4. Zoning Areas, Heights, Coverage
    print("Indexing Zoning By-law 569-2013 (areas, heights, lot coverage)...")
    with open(RAW_DIR / "zoning-area-4326.geojson") as f:
        za_fc = json.load(f)

    za_shapes = []
    za_zones = []
    for idx, feat in enumerate(za_fc["features"], start=1):
        sg = clean_geom(feat.get("geometry"))
        if not sg:
            continue
        p = feat["properties"]
        zn_zone = (p.get("ZN_ZONE") or "").strip() or None
        zn_string = (p.get("ZN_STRING") or "").strip() or zn_zone
        fsi_total = p.get("FSI_TOTAL")
        fsi_total = float(fsi_total) if fsi_total is not None and fsi_total >= 0 else None
        fsi_comm = p.get("PRCNT_COMM")
        fsi_comm = float(fsi_comm) if fsi_comm is not None and fsi_comm >= 0 else None
        fsi_res = p.get("PRCNT_RES")
        fsi_res = float(fsi_res) if fsi_res is not None and fsi_res >= 0 else None
        cov = p.get("COVERAGE")
        cov = float(cov) if cov is not None and cov >= 0 else None
        exc = p.get("EXCPTN_NO")
        exc_str = str(int(exc)) if exc is not None and str(exc).strip() != "" else None
        sect = (p.get("ZBL_SECTN") or "").strip() or None
        chapt = (p.get("ZBL_CHAPT") or "").strip() or None

        minx, miny, maxx, maxy = sg.bounds
        g_json = json.dumps(round_coords(mapping(sg), 5), separators=(",", ":"))
        cur.execute(
            "INSERT INTO zoning_areas VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (idx, zn_zone, zn_string, fsi_total, fsi_comm, fsi_res, cov, exc_str, sect, chapt, g_json),
        )
        cur.execute("INSERT INTO zoning_areas_rtree VALUES (?,?,?,?,?)", (idx, minx, maxx, miny, maxy))
        za_shapes.append(sg)
        za_zones.append((zn_zone, sg.area))

    with open(RAW_DIR / "zoning-height-overlay-4326.geojson") as f:
        zh_fc = json.load(f)
    zh_cnt = 0
    for idx, feat in enumerate(zh_fc["features"], start=1):
        sg = clean_geom(feat.get("geometry"))
        if not sg:
            continue
        p = feat["properties"]
        ht_label = p.get("HT_LABEL")
        ht_label = float(ht_label) if ht_label is not None and ht_label > 0 else None
        ht_stories = p.get("HT_STORIES")
        ht_stories = int(ht_stories) if ht_stories is not None and ht_stories > 0 else None
        ht_str = (p.get("HT_STRING") or "").strip() or None
        minx, miny, maxx, maxy = sg.bounds
        g_json = json.dumps(round_coords(mapping(sg), 5), separators=(",", ":"))
        cur.execute("INSERT INTO zoning_heights VALUES (?,?,?,?,?)", (idx, ht_label, ht_stories, ht_str, g_json))
        cur.execute("INSERT INTO zoning_heights_rtree VALUES (?,?,?,?,?)", (idx, minx, maxx, miny, maxy))
        zh_cnt += 1

    with open(RAW_DIR / "zoning-lot-coverage-overlay-4326.geojson") as f:
        zc_fc = json.load(f)
    zc_cnt = 0
    for idx, feat in enumerate(zc_fc["features"], start=1):
        sg = clean_geom(feat.get("geometry"))
        if not sg:
            continue
        p = feat["properties"]
        cver = p.get("PRCNT_CVER")
        cver = float(cver) if cver is not None and cver > 0 else None
        minx, miny, maxx, maxy = sg.bounds
        g_json = json.dumps(round_coords(mapping(sg), 5), separators=(",", ":"))
        cur.execute("INSERT INTO zoning_coverage VALUES (?,?,?)", (idx, cver, g_json))
        cur.execute("INSERT INTO zoning_coverage_rtree VALUES (?,?,?,?,?)", (idx, minx, maxx, miny, maxy))
        zc_cnt += 1

    print(f"Indexed {len(za_shapes):,} zoning areas, {zh_cnt:,} height overlays, {zc_cnt:,} coverage overlays.")

    # 5. Neighbourhoods (158) + compute dominantZones & mtsaStations per neighbourhood
    print("Processing all 158 Neighbourhoods...")
    za_tree = STRtree(za_shapes)
    mtsa_tree = STRtree(mtsa_shapes)

    with open(RAW_DIR / "neighbourhoods-4326.geojson") as f:
        nb_fc = json.load(f)

    nb_index = []
    nb_pub_feats = []
    for idx, feat in enumerate(nb_fc["features"], start=1):
        sg = clean_geom(feat.get("geometry"))
        if not sg:
            continue
        p = feat["properties"]
        area_code = str(p.get("AREA_LONG_CODE") or idx).zfill(3)
        name = (p.get("AREA_NAME") or f"Neighbourhood {idx}").strip()
        c = sg.centroid
        minx, miny, maxx, maxy = sg.bounds
        bbox = [round(minx, 5), round(miny, 5), round(maxx, 5), round(maxy, 5)]
        centroid = [round(c.x, 5), round(c.y, 5)]

        # Dominant zones inside neighbourhood
        zone_weights = Counter()
        for zi in za_tree.query(sg, predicate="intersects"):
            zcat, _ = za_zones[zi]
            if not zcat:
                continue
            try:
                inter_area = sg.intersection(za_shapes[zi]).area
                if inter_area > 0:
                    zone_weights[zcat] += inter_area
            except Exception:
                pass
        dom_zones = [z for z, _ in zone_weights.most_common(4)]

        # MTSAs intersecting neighbourhood
        nb_mtsas = []
        for mi in mtsa_tree.query(sg, predicate="intersects"):
            try:
                if sg.intersects(mtsa_shapes[mi]):
                    nb_mtsas.append(mtsa_records[mi]["stationName"])
            except Exception:
                pass
        nb_mtsas = sorted(set(nb_mtsas))
        has_mtsa = len(nb_mtsas) > 0

        g_exact = round_coords(mapping(sg), 5)
        g_simp = round_coords(mapping(sg.simplify(0.00008, preserve_topology=True)), 5)

        cur.execute(
            "INSERT INTO neighbourhoods VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                idx, area_code, name, centroid[0], centroid[1],
                bbox[0], bbox[1], bbox[2], bbox[3],
                json.dumps(dom_zones), json.dumps(nb_mtsas), 1 if has_mtsa else 0,
                json.dumps(g_exact, separators=(",", ":")),
            ),
        )
        cur.execute("INSERT INTO neighbourhoods_rtree VALUES (?,?,?,?,?)", (idx, minx, maxx, miny, maxy))

        summary = {
            "id": area_code,
            "name": name,
            "areaCode": area_code,
            "centroid": centroid,
            "bbox": bbox,
            "dominantZones": dom_zones,
            "mtsaStations": nb_mtsas,
            "hasMtsa": has_mtsa,
        }
        nb_index.append(summary)
        nb_pub_feats.append({
            "type": "Feature",
            "properties": summary,
            "geometry": g_simp,
        })

    nb_index.sort(key=lambda x: x["name"])
    (ROOT / "data" / "neighbourhoods-index.json").write_text(json.dumps(nb_index, indent=2))
    nb_pub_path = PUB_DIR / "neighbourhoods.geojson"
    nb_pub_path.write_text(json.dumps({"type": "FeatureCollection", "features": nb_pub_feats}, separators=(",", ":")))
    print(f"Wrote {len(nb_index)} neighbourhoods -> {nb_pub_path} ({nb_pub_path.stat().st_size:,} bytes)")

    # 6. Parks & Ravines
    print("Processing Parks & Ravines...")
    keep_classes = {
        "Park", "Open Green Space", "OTHER_TRCA", "OTHER_GOLFCOURSE",
        "OTHER_PROVINCIAL_FEDERAL", "OTHER_CEMETERY", "Cemetery", "Civic Centre Square",
    }
    parks_pub_feats = []
    pr_id = 0

    with open(RAW_DIR / "green-spaces-4326.geojson") as f:
        gs_fc = json.load(f)
    for feat in gs_fc["features"]:
        p = feat["properties"]
        ac = p.get("AREA_CLASS") or ""
        if ac not in keep_classes:
            continue
        sg = clean_geom(feat.get("geometry"))
        if not sg or sg.area < 1e-8:
            continue
        pr_id += 1
        name = (p.get("AREA_NAME") or "Toronto Park").strip()
        minx, miny, maxx, maxy = sg.bounds
        g_simp = round_coords(mapping(sg.simplify(0.00012, preserve_topology=True)), 5)
        cur.execute(
            "INSERT INTO parks_ravines VALUES (?,?,?,?,?)",
            (pr_id, name, "park", ac, json.dumps(g_simp, separators=(",", ":"))),
        )
        cur.execute("INSERT INTO parks_ravines_rtree VALUES (?,?,?,?,?)", (pr_id, minx, maxx, miny, maxy))
        if sg.area >= 3e-7:  # Keep meaningful parks in frontend clay base
            parks_pub_feats.append({
                "type": "Feature",
                "properties": {"name": name, "kind": "park"},
                "geometry": g_simp,
            })

    with open(ravine_geojson) as f:
        rav_fc = json.load(f)
    for feat in rav_fc["features"]:
        sg = clean_geom(feat.get("geometry"))
        if not sg or sg.area < 2e-7:
            continue
        pr_id += 1
        minx, miny, maxx, maxy = sg.bounds
        g_simp = round_coords(mapping(sg.simplify(0.00015, preserve_topology=True)), 5)
        cur.execute(
            "INSERT INTO parks_ravines VALUES (?,?,?,?,?)",
            (pr_id, "Ravine & Natural Feature Protection Area", "ravine", "Ravine", json.dumps(g_simp, separators=(",", ":"))),
        )
        cur.execute("INSERT INTO parks_ravines_rtree VALUES (?,?,?,?,?)", (pr_id, minx, maxx, miny, maxy))
        if sg.area >= 8e-7:
            parks_pub_feats.append({
                "type": "Feature",
                "properties": {"name": "Ravine & Natural Feature", "kind": "ravine"},
                "geometry": g_simp,
            })

    parks_pub_path = PUB_DIR / "parks.geojson"
    parks_pub_path.write_text(json.dumps({"type": "FeatureCollection", "features": parks_pub_feats}, separators=(",", ":")))
    print(f"Wrote {parks_pub_path} ({len(parks_pub_feats)} features, {parks_pub_path.stat().st_size:,} bytes)")

    # 7. Waterbodies & Lake Ontario
    print("Processing Waterbodies & Lake Ontario...")
    with open(RAW_DIR / "water-body-4326.geojson") as f:
        wb_fc = json.load(f)
    water_pub_feats = []
    w_id = 0
    for feat in wb_fc["features"]:
        sg = clean_geom(feat.get("geometry"))
        if not sg or sg.area < 1e-8:
            continue
        p = feat["properties"]
        wname = (p.get("WATERBODY_NAME") or "Waterbody").strip()
        sub = (p.get("SUBTYPE_DESC") or "waterbody").strip()
        w_id += 1
        minx, miny, maxx, maxy = sg.bounds
        g_simp = round_coords(mapping(sg.simplify(0.0001, preserve_topology=True)), 5)
        cur.execute(
            "INSERT INTO water VALUES (?,?,?,?)",
            (w_id, wname, sub, json.dumps(g_simp, separators=(",", ":"))),
        )
        cur.execute("INSERT INTO water_rtree VALUES (?,?,?,?,?)", (w_id, minx, maxx, miny, maxy))
        if sg.area >= 2e-7 or "lake ontario" in wname.lower():
            water_pub_feats.append({
                "type": "Feature",
                "properties": {"name": wname, "subtype": sub},
                "geometry": g_simp,
            })

    # Add extended southern Lake Ontario open-water polygon so panning south stays slate-mist water
    lake_ext = Polygon([
        [-79.90, 43.30], [-78.90, 43.30], [-78.90, 43.78],
        [-79.115, 43.78], [-79.16, 43.75], [-79.22, 43.71],
        [-79.28, 43.67], [-79.35, 43.61], [-79.40, 43.605],
        [-79.48, 43.60], [-79.55, 43.57], [-79.64, 43.55],
        [-79.90, 43.50], [-79.90, 43.30],
    ])
    w_id += 1
    minx, miny, maxx, maxy = lake_ext.bounds
    lake_json = json.dumps(round_coords(mapping(lake_ext), 4), separators=(",", ":"))
    cur.execute("INSERT INTO water VALUES (?,?,?,?)", (w_id, "Lake Ontario", "lake", lake_json))
    cur.execute("INSERT INTO water_rtree VALUES (?,?,?,?,?)", (w_id, minx, maxx, miny, maxy))
    water_pub_feats.append({
        "type": "Feature",
        "properties": {"name": "Lake Ontario", "subtype": "lake"},
        "geometry": round_coords(mapping(lake_ext), 4),
    })

    water_pub_path = PUB_DIR / "water.geojson"
    water_pub_path.write_text(json.dumps({"type": "FeatureCollection", "features": water_pub_feats}, separators=(",", ":")))
    print(f"Wrote {water_pub_path} ({len(water_pub_feats)} features, {water_pub_path.stat().st_size:,} bytes)")

    conn.commit()
    conn.close()
    print(f"DONE! {DB_PATH} ({DB_PATH.stat().st_size / (1024*1024):.2f} MB) in {time.time()-t0:.1f}s")


if __name__ == "__main__":
    main()
