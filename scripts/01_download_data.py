#!/usr/bin/env python3
"""
Download the essential City of Toronto Open Data datasets via CKAN API
and record exact dataset URLs, resource names, and last_modified timestamps
into data/metadata.json.
"""
import json
import os
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
RAW_DIR.mkdir(parents=True, exist_ok=True)
(ROOT / "data").mkdir(parents=True, exist_ok=True)
(ROOT / "public" / "data").mkdir(parents=True, exist_ok=True)

CKAN_BASE = "https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action"
OPEN_TORONTO_BASE = "https://open.toronto.ca/dataset"


def ckan_package(pkg_id: str) -> dict:
    url = f"{CKAN_BASE}/package_show?id={pkg_id}"
    req = urllib.request.Request(url, headers={"User-Agent": "TorontoInClay/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read())["result"]


def find_resource(pkg: dict, match_fn):
    for r in pkg["resources"]:
        if match_fn(r):
            return r
    raise RuntimeError(f"Could not find matching resource in {pkg['name']}")


def download_file(url: str, dest: Path) -> int:
    if dest.exists() and dest.stat().st_size > 1000:
        print(f"  [cached] {dest.name} ({dest.stat().st_size:,} bytes)")
        return dest.stat().st_size
    print(f"  [downloading] {dest.name} <- {url}")
    tmp = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": "TorontoInClay/1.0"})
    with urllib.request.urlopen(req, timeout=180) as resp, open(tmp, "wb") as f:
        while True:
            chunk = resp.read(1024 * 1024)
            if not chunk:
                break
            f.write(chunk)
    tmp.replace(dest)
    size = dest.stat().st_size
    print(f"  [done] {dest.name} ({size:,} bytes)")
    return size


def main():
    print("Querying City of Toronto Open Data CKAN API...")
    pkgs = {}
    pkg_ids = [
        "3d-massing",
        "neighbourhoods",
        "zoning-by-law",
        "minister-approved-major-transit-station-areas",
        "transit-oriented-communities",
        "ttc-subway-shapefiles",
        "green-spaces",
        "ravine-natural-feature-protection-area",
        "topographic-mapping-waterbodies-and-rivers",
    ]
    for pid in pkg_ids:
        pkgs[pid] = ckan_package(pid)

    targets = [
        (
            "massing_3d",
            "3d-massing",
            find_resource(pkgs["3d-massing"], lambda r: r["name"] == "3DMassingShapefile_2026_WGS84.zip"),
            RAW_DIR / "3DMassingShapefile_2026_WGS84.zip",
        ),
        (
            "neighbourhoods",
            "neighbourhoods",
            find_resource(pkgs["neighbourhoods"], lambda r: r["name"] == "Neighbourhoods - 4326.geojson"),
            RAW_DIR / "neighbourhoods-4326.geojson",
        ),
        (
            "zoning_area",
            "zoning-by-law",
            find_resource(pkgs["zoning-by-law"], lambda r: r["name"] == "Zoning Area - 4326.geojson"),
            RAW_DIR / "zoning-area-4326.geojson",
        ),
        (
            "zoning_height",
            "zoning-by-law",
            find_resource(pkgs["zoning-by-law"], lambda r: r["name"] == "Zoning Height Overlay - 4326.geojson"),
            RAW_DIR / "zoning-height-overlay-4326.geojson",
        ),
        (
            "zoning_lot_coverage",
            "zoning-by-law",
            find_resource(pkgs["zoning-by-law"], lambda r: r["name"] == "Zoning Lot Coverage Overlay - 4326.geojson"),
            RAW_DIR / "zoning-lot-coverage-overlay-4326.geojson",
        ),
        (
            "mtsa_delineations",
            "minister-approved-major-transit-station-areas",
            find_resource(
                pkgs["minister-approved-major-transit-station-areas"],
                lambda r: "shp.zip" in r["url"].lower() or r["format"].upper() == "ZIP",
            ),
            RAW_DIR / "mtsa_delineations_jan2026.zip",
        ),
        (
            "toc_stations",
            "transit-oriented-communities",
            find_resource(pkgs["transit-oriented-communities"], lambda r: r["name"] == "Stations - 4326.geojson"),
            RAW_DIR / "toc-stations-4326.geojson",
        ),
        (
            "toc_areas",
            "transit-oriented-communities",
            find_resource(pkgs["transit-oriented-communities"], lambda r: r["name"] == "Areas - 4326.geojson"),
            RAW_DIR / "toc-areas-4326.geojson",
        ),
        (
            "ttc_subway",
            "ttc-subway-shapefiles",
            find_resource(pkgs["ttc-subway-shapefiles"], lambda r: "wgs84" in r["name"].lower()),
            RAW_DIR / "ttc-subway-shapefile-wgs84.zip",
        ),
        (
            "green_spaces",
            "green-spaces",
            find_resource(pkgs["green-spaces"], lambda r: r["name"] == "Green Spaces - 4326.geojson"),
            RAW_DIR / "green-spaces-4326.geojson",
        ),
        (
            "ravines",
            "ravine-natural-feature-protection-area",
            find_resource(pkgs["ravine-natural-feature-protection-area"], lambda r: "wgs84" in r["name"].lower()),
            RAW_DIR / "ravine-wgs84.zip",
        ),
        (
            "waterbodies",
            "topographic-mapping-waterbodies-and-rivers",
            find_resource(pkgs["topographic-mapping-waterbodies-and-rivers"], lambda r: r["name"] == "Water Body - 4326.geojson"),
            RAW_DIR / "water-body-4326.geojson",
        ),
    ]

    metadata = {
        "generatedAt": None,
        "datasets": {},
    }
    import datetime
    metadata["generatedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat()

    for key, pkg_id, res, dest in targets:
        pkg = pkgs[pkg_id]
        metadata["datasets"][key] = {
            "packageId": pkg_id,
            "title": pkg["title"],
            "datasetPageUrl": f"{OPEN_TORONTO_BASE}/{pkg_id}/",
            "resourceName": res["name"],
            "resourceUrl": res["url"],
            "format": res["format"],
            "lastModified": res.get("last_modified") or pkg.get("last_refreshed") or pkg.get("metadata_modified"),
            "lastRefreshed": pkg.get("last_refreshed"),
            "localFile": str(dest.relative_to(ROOT)),
        }

    meta_path = ROOT / "data" / "metadata.json"
    meta_path.write_text(json.dumps(metadata, indent=2))
    print(f"Wrote {meta_path}")

    print("Downloading datasets in parallel...")
    with ThreadPoolExecutor(max_workers=6) as pool:
        futs = {pool.submit(download_file, res["url"], dest): key for key, _, res, dest in targets}
        for fut in as_completed(futs):
            key = futs[fut]
            try:
                fut.result()
            except Exception as e:
                print(f"ERROR downloading {key}: {e}")
                raise

    print("All downloads complete.")


if __name__ == "__main__":
    main()
