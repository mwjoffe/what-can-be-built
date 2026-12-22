# Toronto in Clay

A museum-quality 3D architectural clay model of the City of Toronto grounded in City of Toronto Open Data (`2026` 3D Massing, `158` Neighbourhoods, Zoning By-law 569-2013, and `120` MTSA station walksheds).

## Quick Start (Local)

```bash
git clone https://github.com/mwjoffe/what-can-be-built.git
cd what-can-be-built
npm install
npm run build && npm start
```

Then open **http://localhost:3001** in your browser.

For development with hot reload:

```bash
npm run dev
```

- Press `/` to search any address, transit station, or all **158 neighbourhoods**.
- Click any parcel on the map to inspect **In-Force (By-law 569-2013)** vs. **Draft Transit-Area Rules (Dec 2026)** and toggle **Show Permitted Envelope**.
- Use the bottom-right **Sun** slider to inspect shadow impact across the day, **2D/3D** toggle, and North compass reset.
- Press `H` for **Exhibit Mode** (hides all UI chrome).

## Data Pipeline

Pre-built vector tiles and spatial indexes are included in the repository:
- `public/data/toronto-buildings.pmtiles` — 459,445 real 2026 Toronto building footprints (z10–z15)
- `public/data/neighbourhoods.geojson`, `parks.geojson`, `water.geojson`, `transit-lines.geojson`, `mtsa-walksheds.geojson`
- `data/civic.sqlite`, `data/neighbourhoods-index.json`, `data/mtsa-index.json`, `data/metadata.json`

`data/buildings.sqlite` (150 MB, used for exact nearest-building footprint lookup) exceeds GitHub's 100 MB file limit and is excluded from git. To rebuild it locally from City of Toronto Open Data:

```bash
python3 scripts/01_download_data.py
python3 scripts/02_build_massing.py
```

The other reproducible pipeline scripts are `scripts/03_build_base_and_civic.py` and `scripts/04_verify_lookup.ts`.

## License

Code is released under the [MIT License](LICENSE). Underlying municipal datasets are provided by the City of Toronto Open Data Portal under the Open Government Licence – Toronto.