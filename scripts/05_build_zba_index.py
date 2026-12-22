#!/usr/bin/env python3
"""
Builds a compact, city-wide Zoning By-law Amendment (OZ) index from City of
Toronto Open Data `development-applications` (CSV) at `data/zba-index.json`.

Converts MTM Zone 10 (EPSG:2952 / EPSG:2019) X/Y coordinates to WGS84 (lat/lng),
filters to Zoning By-law Amendments (`OZ`) from 2015 onward with parseable
height/storey proposals (excluding Refused/Inactive), and records exact
`toronto.ca` AIC application links for museum-placard transparency.
"""
import csv
import json
import math
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CSV_PATH = ROOT / "data" / "raw" / "development-applications.csv"
OUT_PATH = ROOT / "data" / "zba-index.json"
METADATA_PATH = ROOT / "data" / "metadata.json"

EXCLUDED_STATUSES = {"refused", "inactive", "appeal dismissed"}

APPROVED_STATUSES = {
    "council approved",
    "approved",
    "approved w/conditions at council",
    "omb approved",
    "omb partially approved",
    "final approval completed",
    "noac issued",
}

# Storeys patterns: "14-storey", "14 storeys", "14 storey", "two 25-storey", "14- and 22-storey"
STOREYS_RE = re.compile(
    r"\b(\d{1,3})\s*[-\s]?\s*(?:storeys?|stories?|sty)\b", re.IGNORECASE
)
HEIGHT_M_RE = re.compile(
    r"\b(\d{1,3}(?:\.\d{1,2})?)\s*(?:metres?|meters?|m)\b", re.IGNORECASE
)
# Avoid matching "112 m2" / "square metres" / "m²"
SQ_M_BEFORE_RE = re.compile(
    r"(?:square|sq\.?|gfa|area|parking|loading|setback|separation|frontage|width|depth)\s*$",
    re.IGNORECASE,
)


def make_mtm10_to_wgs84():
    try:
        from pyproj import Transformer

        # City of Toronto development-applications.csv X/Y is NAD27 / MTM Zone 10 (EPSG:2019)
        transformer = Transformer.from_crs("EPSG:2019", "EPSG:4326", always_xy=True)
        return lambda x, y: transformer.transform(x, y)
    except Exception:
        # Pure-Python Transverse Mercator inverse for NAD83 / MTM Zone 10 (EPSG:2952)
        # Central meridian = -79.5 deg, k0 = 0.9999, FE = 304800, FN = 0
        a = 6378137.0
        f = 1.0 / 298.257222101
        e2 = 2 * f - f * f
        ep2 = e2 / (1 - e2)
        k0 = 0.9999
        fe = 304800.0
        lon0 = math.radians(-79.5)
        e1 = (1 - math.sqrt(1 - e2)) / (1 + math.sqrt(1 - e2))

        def convert(x: float, y: float):
            m = y / k0
            mu = m / (
                a
                * (
                    1
                    - e2 / 4
                    - 3 * e2 * e2 / 64
                    - 5 * e2 * e2 * e2 / 256
                )
            )
            phi1 = (
                mu
                + (3 * e1 / 2 - 27 * e1**3 / 32) * math.sin(2 * mu)
                + (21 * e1**2 / 16 - 55 * e1**4 / 32) * math.sin(4 * mu)
                + (151 * e1**3 / 96) * math.sin(6 * mu)
            )
            c1 = ep2 * math.cos(phi1) ** 2
            t1 = math.tan(phi1) ** 2
            n1 = a / math.sqrt(1 - e2 * math.sin(phi1) ** 2)
            r1 = a * (1 - e2) / ((1 - e2 * math.sin(phi1) ** 2) ** 1.5)
            d = (x - fe) / (n1 * k0)
            lat = phi1 - (n1 * math.tan(phi1) / r1) * (
                d * d / 2
                - (5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * ep2) * d**4 / 24
                + (61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * ep2 - 3 * c1 * c1)
                * d**6
                / 720
            )
            lon = lon0 + (
                d
                - (1 + 2 * t1 + c1) * d**3 / 6
                + (5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * ep2 + 24 * t1 * t1)
                * d**5
                / 120
            ) / math.cos(phi1)
            return math.degrees(lon), math.degrees(lat)

        return convert


def parse_storeys(desc: str):
    if not desc:
        return None
    matches = [int(m.group(1)) for m in STOREYS_RE.finditer(desc)]
    valid = [s for s in matches if 2 <= s <= 120]
    return max(valid) if valid else None


def parse_height_m(desc: str):
    if not desc:
        return None
    candidates = []
    for m in HEIGHT_M_RE.finditer(desc):
        start = max(0, m.start() - 20)
        before = desc[start : m.start()]
        after = desc[m.end() : m.end() + 4].lower()
        if after.startswith("2") or after.startswith("²") or after.startswith("sq"):
            continue
        if SQ_M_BEFORE_RE.search(before):
            continue
        val = float(m.group(1))
        if 8.0 <= val <= 400.0:
            candidates.append(val)
    return round(max(candidates), 1) if candidates else None


def format_address(row: dict) -> str:
    parts = [
        (row.get("STREET_NUM") or "").strip(),
        (row.get("STREET_NAME") or "").strip().title(),
        (row.get("STREET_TYPE") or "").strip().title(),
        (row.get("STREET_DIRECTION") or "").strip().upper(),
    ]
    return " ".join(p for p in parts if p)


def main():
    if not CSV_PATH.exists():
        raise SystemExit(f"Missing {CSV_PATH}; download development-applications.csv first.")

    to_wgs84 = make_mtm10_to_wgs84()
    records = []
    seen_apps = set()

    with open(CSV_PATH, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for row in reader:
            app_type = (row.get("APPLICATION_TYPE") or "").strip().upper()
            if app_type != "OZ":
                continue

            status_raw = (row.get("STATUS") or "").strip()
            status_lc = status_raw.lower()
            if status_lc in EXCLUDED_STATUSES:
                continue

            date_raw = (row.get("DATE_SUBMITTED") or "").strip()[:10]
            if not date_raw or date_raw < "2014-01-01":
                continue

            x_str = (row.get("X") or "").strip()
            y_str = (row.get("Y") or "").strip()
            if not x_str or not y_str:
                continue
            try:
                x = float(x_str)
                y = float(y_str)
            except ValueError:
                continue
            if x < 280000 or x > 350000 or y < 4820000 or y > 4870000:
                continue

            desc = re.sub(r"\s+", " ", (row.get("DESCRIPTION") or "").strip())
            storeys = parse_storeys(desc)
            height_m = parse_height_m(desc)
            if storeys is None and height_m is None:
                continue

            if height_m is None and storeys is not None:
                # Standard Toronto mixed-use floor-to-floor estimate: ~4.5m ground + ~3.1m upper
                est_height_m = round(4.5 + max(0, storeys - 1) * 3.1, 1)
            else:
                est_height_m = height_m

            if storeys is None and height_m is not None:
                storeys = max(1, round((height_m - 1.4) / 3.2))

            app_num = (row.get("APPLICATION#") or "").strip()
            if app_num in seen_apps:
                continue
            seen_apps.add(app_num)

            lng, lat = to_wgs84(x, y)
            if not (-79.70 <= lng <= -79.05 and 43.55 <= lat <= 43.88):
                continue

            url = (row.get("APPLICATION_URL") or "").strip()
            if url.startswith("http://app.toronto.ca"):
                url = url.replace("http://", "https://", 1)

            status_group = (
                "approved"
                if status_lc in APPROVED_STATUSES
                else "closed"
                if status_lc == "closed"
                else "active"
            )

            records.append(
                {
                    "app": app_num,
                    "addr": format_address(row),
                    "date": date_raw,
                    "status": status_raw,
                    "statusGroup": status_group,
                    "storeys": storeys,
                    "heightM": est_height_m,
                    "heightExplicit": height_m is not None,
                    "lng": round(lng, 6),
                    "lat": round(lat, 6),
                    "url": url,
                    "desc": desc[:260],
                }
            )

    # Sort newest first so latest ZBA always wins ties
    records.sort(key=lambda r: r["date"], reverse=True)

    payload = {
        "source": "City of Toronto Open Data — Development Applications (OZ / Zoning By-law Amendments)",
        "url": "https://open.toronto.ca/dataset/development-applications/",
        "count": len(records),
        "records": records,
    }

    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))

    size_kb = os.path.getsize(OUT_PATH) / 1024
    print(f"Wrote {len(records)} city-wide OZ records to {OUT_PATH} ({size_kb:.1f} KB)")

    gerrard = [r for r in records if "1012 Gerrard" in r["addr"]]
    print("1012 Gerrard check:", json.dumps(gerrard, indent=2))

    # Register dataset metadata if present
    if METADATA_PATH.exists():
        with open(METADATA_PATH, encoding="utf-8") as f:
            meta = json.load(f)
        if "datasets" in meta and isinstance(meta["datasets"], dict):
            meta["datasets"]["development_applications"] = {
                "title": "Development Applications (Zoning By-law Amendments)",
                "url": "https://open.toronto.ca/dataset/development-applications/",
                "resource": "Development Applications.csv",
                "last_modified": "2026-12-22T07:25:46",
                "oz_record_count": len(records),
            }
            with open(METADATA_PATH, "w", encoding="utf-8") as f:
                json.dump(meta, f, indent=2)
            print("Updated data/metadata.json")


if __name__ == "__main__":
    main()
