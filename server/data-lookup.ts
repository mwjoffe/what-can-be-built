import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import { point } from '@turf/helpers';
import type {
  Citation,
  DraftMtsaFacts,
  EnvelopeGeometry,
  LookupResult,
  NeighbourhoodSummary,
  SearchResult,
  ZbaAmendment,
  ZoningFacts,
} from '../src/types/civic.js';

const ROOT_DIR = path.resolve(process.cwd());
const DATA_DIR = path.join(ROOT_DIR, 'data');

interface MetadataDataset {
  packageId: string;
  title: string;
  datasetPageUrl: string;
  resourceName: string;
  resourceUrl: string;
  format: string;
  lastModified: string;
  lastRefreshed?: string;
}

interface MetadataFile {
  generatedAt: string;
  datasets: Record<string, MetadataDataset>;
}

interface MtsaIndexRecord {
  id: string;
  stationName: string;
  transitLine: string;
  mtsaType: string;
  saspNo: number | null;
  centroid: [number, number];
  bbox: [number, number, number, number];
  draftMinFsi: number;
  draftMaxHeightM: number;
  draftMaxStoreys: number;
  effectiveStatus: string;
  summaryNote: string;
}

interface TocStationRecord {
  id: string;
  stationName: string;
  transitLine: string;
  status: string;
  centroid: [number, number];
}

interface MtsaIndexFile {
  mtsaCount: number;
  mtsas: MtsaIndexRecord[];
  tocStations: TocStationRecord[];
}

const ZONE_LABELS: Record<string, string> = {
  RD: 'Residential Detached',
  RS: 'Residential Semi-Detached',
  RT: 'Residential Townhouse',
  RM: 'Residential Multiple',
  R: 'Residential',
  RA: 'Residential Apartment',
  RAC: 'Residential Apartment Commercial',
  CR: 'Commercial Residential',
  CL: 'Commercial Local',
  CRE: 'Commercial Residential Employment',
  E: 'Employment Industrial',
  EL: 'Employment Light Industrial',
  EH: 'Employment Heavy Industrial',
  EO: 'Employment Industrial Office',
  O: 'Open Space',
  ON: 'Open Space Natural',
  OR: 'Open Space Recreation',
  OG: 'Open Space Golf Course',
  OC: 'Open Space Cemetery',
  OM: 'Open Space Marina',
  I: 'Institutional General',
  IH: 'Institutional Hospital',
  IE: 'Institutional Education',
  IS: 'Institutional School',
  IPW: 'Institutional Place of Worship',
  UT: 'Utility & Transportation',
};

const OPEN_SPACE_ZONES = new Set(['O', 'ON', 'OR', 'OG', 'OC', 'OM']);
const LOW_RISE_RES_ZONES = new Set(['RD', 'RS', 'RT', 'RM', 'R']);

let civicDb: Database.Database | null = null;
let buildingsDb: Database.Database | null = null;
let cachedMetadata: MetadataFile | null = null;
let cachedNeighbourhoods: NeighbourhoodSummary[] | null = null;
let cachedMtsaIndex: MtsaIndexFile | null = null;

function getCivicDb(): Database.Database {
  if (!civicDb) {
    const dbPath = path.join(DATA_DIR, 'civic.sqlite');
    civicDb = new Database(dbPath, { readonly: true });
  }
  return civicDb;
}

function getBuildingsDb(): Database.Database | null {
  if (!buildingsDb) {
    const dbPath = path.join(DATA_DIR, 'buildings.sqlite');
    if (fs.existsSync(dbPath)) {
      buildingsDb = new Database(dbPath, { readonly: true });
    }
  }
  return buildingsDb;
}

export function getMetadata(): MetadataFile {
  if (!cachedMetadata) {
    const metaPath = path.join(DATA_DIR, 'metadata.json');
    cachedMetadata = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as MetadataFile;
  }
  return cachedMetadata;
}

export function getNeighbourhoods(): NeighbourhoodSummary[] {
  if (!cachedNeighbourhoods) {
    const idxPath = path.join(DATA_DIR, 'neighbourhoods-index.json');
    cachedNeighbourhoods = JSON.parse(fs.readFileSync(idxPath, 'utf-8')) as NeighbourhoodSummary[];
  }
  return cachedNeighbourhoods;
}

export function getNeighbourhoodById(id: string): NeighbourhoodSummary | null {
  return getNeighbourhoods().find((n) => n.id === id || n.areaCode === id) ?? null;
}

function getMtsaIndex(): MtsaIndexFile {
  if (!cachedMtsaIndex) {
    const idxPath = path.join(DATA_DIR, 'mtsa-index.json');
    cachedMtsaIndex = JSON.parse(fs.readFileSync(idxPath, 'utf-8')) as MtsaIndexFile;
  }
  return cachedMtsaIndex;
}

function formatDate(iso: string | undefined | null): string {
  if (!iso) return '2026';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function buildCitations(keys: string[]): Citation[] {
  const meta = getMetadata();
  const out: Citation[] = [];
  let id = 1;
  for (const key of keys) {
    const ds = meta.datasets[key];
    if (!ds) continue;
    out.push({
      id: id++,
      label: ds.title,
      url: ds.datasetPageUrl,
      datasetName: ds.resourceName,
      lastUpdated: formatDate(ds.lastModified),
    });
  }
  return out;
}

function findContainingRow<T extends { geom_json: string }>(
  db: Database.Database,
  table: string,
  rtree: string,
  lng: number,
  lat: number
): T | null {
  const rows = db
    .prepare(
      `SELECT t.* FROM ${table} t
       JOIN ${rtree} r ON t.id = r.id
       WHERE r.min_lng <= ? AND r.max_lng >= ?
         AND r.min_lat <= ? AND r.max_lat >= ?`
    )
    .all(lng, lng, lat, lat) as T[];

  if (!rows.length) return null;
  const pt = point([lng, lat]);
  for (const row of rows) {
    try {
      const geom = JSON.parse(row.geom_json) as GeoJSON.Polygon | GeoJSON.MultiPolygon;
      if (booleanPointInPolygon(pt, geom)) {
        return row;
      }
    } catch {
      // skip malformed geometry
    }
  }
  return null;
}

function findBuildingFootprint(
  lng: number,
  lat: number
): { footprint: GeoJSON.Polygon | GeoJSON.MultiPolygon; heightM: number; baseElevM: number } | null {
  const db = getBuildingsDb();
  if (!db) return null;

  // 1. Exact point-in-polygon match
  const exact = findContainingRow<{
    height_m: number;
    base_elev_m: number;
    geom_json: string;
  }>(db, 'buildings', 'buildings_rtree', lng, lat);

  if (exact) {
    return {
      footprint: JSON.parse(exact.geom_json) as GeoJSON.Polygon | GeoJSON.MultiPolygon,
      heightM: exact.height_m,
      baseElevM: exact.base_elev_m,
    };
  }

  // 2. Nearest building within ~45m (0.00045 deg) for front-yard / sidewalk clicks,
  // excluding any anomalous city-spanning multi-part polygons (> ~400m bbox).
  const pad = 0.00045;
  const maxSpan = 0.0045;
  const nearby = db
    .prepare(
      `SELECT b.height_m, b.base_elev_m, b.geom_json,
              (r.min_lng + r.max_lng) * 0.5 AS cx,
              (r.min_lat + r.max_lat) * 0.5 AS cy
       FROM buildings b
       JOIN buildings_rtree r ON b.id = r.id
       WHERE r.min_lng <= ? AND r.max_lng >= ?
         AND r.min_lat <= ? AND r.max_lat >= ?
         AND (r.max_lng - r.min_lng) < ?
         AND (r.max_lat - r.min_lat) < ?
       LIMIT 25`
    )
    .all(lng + pad, lng - pad, lat + pad, lat - pad, maxSpan, maxSpan) as Array<{
    height_m: number;
    base_elev_m: number;
    geom_json: string;
    cx: number;
    cy: number;
  }>;

  if (!nearby.length) return null;

  let best = nearby[0];
  let bestDist = Infinity;
  for (const row of nearby) {
    const dx = (row.cx - lng) * 0.72; // cos(43.7 deg)
    const dy = row.cy - lat;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDist) {
      bestDist = d2;
      best = row;
    }
  }

  if (bestDist > 0.0006 * 0.0006) return null;

  return {
    footprint: JSON.parse(best.geom_json) as GeoJSON.Polygon | GeoJSON.MultiPolygon,
    heightM: best.height_m,
    baseElevM: best.base_elev_m,
  };
}

function findBlockTallestHeightM(lng: number, lat: number): number | null {
  const db = getBuildingsDb();
  if (!db) return null;

  // ~120m search radius around the parcel, ignoring anomalous >400m bbox polygons
  const dLng = 0.00145;
  const dLat = 0.00105;
  const maxSpan = 0.0045;
  try {
    const row = db
      .prepare(
        `SELECT MAX(b.height_m) AS max_h
         FROM buildings b
         JOIN buildings_rtree r ON b.id = r.id
         WHERE r.min_lng <= ? AND r.max_lng >= ?
           AND r.min_lat <= ? AND r.max_lat >= ?
           AND (r.max_lng - r.min_lng) < ?
           AND (r.max_lat - r.min_lat) < ?
           AND b.height_m > 0 AND b.height_m < 450`
      )
      .get(lng + dLng, lng - dLng, lat + dLat, lat - dLat, maxSpan, maxSpan) as
      | { max_h: number | null }
      | undefined;
    if (row && typeof row.max_h === 'number' && Number.isFinite(row.max_h) && row.max_h > 0) {
      return Math.round(row.max_h);
    }
    return null;
  } catch {
    return null;
  }
}

interface RawZbaRecord {
  app: string;
  addr: string;
  date: string;
  status: string;
  statusGroup: 'approved' | 'closed' | 'active';
  storeys: number | null;
  heightM: number | null;
  heightExplicit: boolean;
  lng: number;
  lat: number;
  url: string;
  desc: string;
}

let cachedZbaRecords: RawZbaRecord[] | null = null;

function getZbaRecords(): RawZbaRecord[] {
  if (cachedZbaRecords) return cachedZbaRecords;
  const zbaPath = path.join(DATA_DIR, 'zba-index.json');
  if (!fs.existsSync(zbaPath)) {
    cachedZbaRecords = [];
    return cachedZbaRecords;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(zbaPath, 'utf8')) as {
      records?: RawZbaRecord[];
    };
    cachedZbaRecords = Array.isArray(parsed.records) ? parsed.records : [];
  } catch {
    cachedZbaRecords = [];
  }
  return cachedZbaRecords;
}

function findNearestZba(lng: number, lat: number, maxDistM = 55): ZbaAmendment | null {
  const records = getZbaRecords();
  if (!records.length) return null;

  const cosLat = Math.cos((43.6532 * Math.PI) / 180);
  const rank = (g: RawZbaRecord['statusGroup']) =>
    g === 'approved' ? 0 : g === 'closed' ? 1 : 2;

  let best: RawZbaRecord | null = null;
  let bestDist = Infinity;

  for (const r of records) {
    const dx = (r.lng - lng) * 111320 * cosLat;
    if (Math.abs(dx) > maxDistM) continue;
    const dy = (r.lat - lat) * 110540;
    if (Math.abs(dy) > maxDistM) continue;
    const dist = Math.hypot(dx, dy);
    if (dist > maxDistM) continue;

    if (!best) {
      best = r;
      bestDist = dist;
      continue;
    }
    // Prefer closest match; break near-ties (within 18m) by approval status then recency
    if (dist < bestDist - 18) {
      best = r;
      bestDist = dist;
    } else if (Math.abs(dist - bestDist) <= 18) {
      if (
        rank(r.statusGroup) < rank(best.statusGroup) ||
        (rank(r.statusGroup) === rank(best.statusGroup) && r.date > best.date)
      ) {
        best = r;
        bestDist = dist;
      }
    }
  }

  if (!best) return null;
  return {
    applicationNumber: best.app,
    address: best.addr,
    dateSubmitted: best.date,
    status: best.status,
    statusGroup: best.statusGroup,
    storeys: best.storeys,
    heightM: best.heightM,
    heightExplicit: best.heightExplicit,
    url: best.url,
    distanceM: Math.round(bestDist),
    description: best.desc,
  };
}

function makeDefaultParcelFootprint(lng: number, lat: number): GeoJSON.Polygon {
  // ~18m x 22m urban lot footprint aligned to Toronto's historic Concession grid
  // (~16.5° counterclockwise from true East/North; e.g. Queen, Gerrard, Bloor, Yonge, Marjory).
  const halfW = 9; // metres along E-W street axis
  const halfD = 11; // metres along N-S avenue axis
  const theta = (16.5 * Math.PI) / 180;
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const mPerDegLng = 111320 * Math.cos((lat * Math.PI) / 180);
  const mPerDegLat = 110540;

  const toLngLat = (u: number, v: number): [number, number] => {
    const eastM = u * cosT - v * sinT;
    const northM = u * sinT + v * cosT;
    return [
      Number((lng + eastM / mPerDegLng).toFixed(6)),
      Number((lat + northM / mPerDegLat).toFixed(6)),
    ];
  };

  const c1 = toLngLat(-halfW, -halfD);
  const c2 = toLngLat(halfW, -halfD);
  const c3 = toLngLat(halfW, halfD);
  const c4 = toLngLat(-halfW, halfD);

  return {
    type: 'Polygon',
    coordinates: [[c1, c2, c3, c4, c1]],
  };
}

export function lookupPoint(lat: number, lng: number): LookupResult {
  const db = getCivicDb();
  const meta = getMetadata();
  const dataTimestamp = formatDate(meta.datasets.zoning_area?.lastModified || meta.generatedAt);

  // 1. Neighbourhood
  const nbRow = findContainingRow<{
    area_code: string;
    name: string;
    centroid_lng: number;
    centroid_lat: number;
    min_lng: number;
    min_lat: number;
    max_lng: number;
    max_lat: number;
    dominant_zones_json: string;
    mtsa_stations_json: string;
    has_mtsa: number;
    geom_json: string;
  }>(db, 'neighbourhoods', 'neighbourhoods_rtree', lng, lat);

  const neighbourhood: NeighbourhoodSummary | null = nbRow
    ? {
        id: nbRow.area_code,
        name: nbRow.name,
        areaCode: nbRow.area_code,
        centroid: [nbRow.centroid_lng, nbRow.centroid_lat],
        bbox: [nbRow.min_lng, nbRow.min_lat, nbRow.max_lng, nbRow.max_lat],
        dominantZones: JSON.parse(nbRow.dominant_zones_json) as string[],
        mtsaStations: JSON.parse(nbRow.mtsa_stations_json) as string[],
        hasMtsa: Boolean(nbRow.has_mtsa),
      }
    : null;

  // 2. Water check
  const waterRow = findContainingRow<{
    name: string;
    subtype: string;
    geom_json: string;
  }>(db, 'water', 'water_rtree', lng, lat);

  if (!neighbourhood) {
    if (waterRow) {
      return {
        kind: 'water',
        title: waterRow.name || 'Lake Ontario',
        subtitle: 'Toronto Waterfront · Open Water',
        coordinates: [lng, lat],
        neighbourhood: null,
        inForce: null,
        draftMtsa: null,
        envelope: null,
        placardText: `${waterRow.name || 'Lake Ontario'} lies outside developable municipal land. No Zoning By-law 569-2013 building envelope applies.`,
        citations: buildCitations(['waterbodies', 'neighbourhoods']),
        dataTimestamp,
      };
    }

    return {
      kind: 'outside_toronto',
      title: 'Outside City of Toronto',
      subtitle: 'Beyond Municipal Boundary',
      coordinates: [lng, lat],
      neighbourhood: null,
      inForce: null,
      draftMtsa: null,
      envelope: null,
      placardText:
        'This point lies outside the City of Toronto municipal boundary. Click anywhere within Toronto’s 158 neighbourhoods to inspect in-force Zoning By-law 569-2013 and draft Dec 2026 MTSA rules.',
      citations: buildCitations(['neighbourhoods']),
      dataTimestamp,
    };
  }

  // 3. Park / Ravine check (run before road-gap zoning snap so parks don't snap to adjacent zones)
  const parkRow = findContainingRow<{
    name: string;
    kind: string;
    area_class: string;
    geom_json: string;
  }>(db, 'parks_ravines', 'parks_ravines_rtree', lng, lat);

  // 4. Zoning By-law 569-2013 (Area + Height Overlay + Coverage Overlay)
  type ZoningAreaRow = {
    zn_zone: string | null;
    zn_string: string | null;
    fsi_total: number | null;
    fsi_comm: number | null;
    fsi_res: number | null;
    coverage: number | null;
    excptn_no: string | null;
    zbl_sectn: string | null;
    zbl_chapt: string | null;
    geom_json: string;
  };
  let zaRow = findContainingRow<ZoningAreaRow>(db, 'zoning_areas', 'zoning_areas_rtree', lng, lat);

  // If clicked on a road right-of-way gap (outside water & parks), snap to nearest adjacent zoning polygon within ~40m
  if (!zaRow && !waterRow && !parkRow) {
    const pad = 0.0004;
    const nearby = db
      .prepare(
        `SELECT t.*, (r.min_lng + r.max_lng) * 0.5 AS cx, (r.min_lat + r.max_lat) * 0.5 AS cy
         FROM zoning_areas t
         JOIN zoning_areas_rtree r ON t.id = r.id
         WHERE r.min_lng <= ? AND r.max_lng >= ?
           AND r.min_lat <= ? AND r.max_lat >= ?
         LIMIT 15`
      )
      .all(lng + pad, lng - pad, lat + pad, lat - pad) as Array<ZoningAreaRow & { cx: number; cy: number }>;
    if (nearby.length) {
      // Prefer non-UT/non-open-space adjacent zoning when snapping from a road right-of-way
      const preferred = nearby.filter((r) => r.zn_zone && r.zn_zone !== 'UT' && !OPEN_SPACE_ZONES.has(r.zn_zone));
      const pool = preferred.length ? preferred : nearby;
      pool.sort((a, b) => {
        const da = Math.hypot((a.cx - lng) * 0.72, a.cy - lat);
        const db2 = Math.hypot((b.cx - lng) * 0.72, b.cy - lat);
        return da - db2;
      });
      zaRow = pool[0];
    }
  }

  let zhRow = findContainingRow<{
    ht_label: number | null;
    ht_stories: number | null;
    ht_string: string | null;
    geom_json: string;
  }>(db, 'zoning_heights', 'zoning_heights_rtree', lng, lat);

  if (!zhRow && zaRow && !waterRow && !parkRow) {
    const pad = 0.0004;
    const nearbyH = db
      .prepare(
        `SELECT t.* FROM zoning_heights t
         JOIN zoning_heights_rtree r ON t.id = r.id
         WHERE r.min_lng <= ? AND r.max_lng >= ?
           AND r.min_lat <= ? AND r.max_lat >= ?
         LIMIT 5`
      )
      .all(lng + pad, lng - pad, lat + pad, lat - pad) as Array<{
      ht_label: number | null;
      ht_stories: number | null;
      ht_string: string | null;
      geom_json: string;
    }>;
    if (nearbyH.length) zhRow = nearbyH[0];
  }

  const zcRow = findContainingRow<{
    prcnt_cver: number | null;
    geom_json: string;
  }>(db, 'zoning_coverage', 'zoning_coverage_rtree', lng, lat);

  const zoneCategory = zaRow?.zn_zone ?? null;
  const zoneLabel = (zoneCategory && ZONE_LABELS[zoneCategory]) || zoneCategory || 'Zoning By-law 569-2013';

  let maxHeightM = zhRow?.ht_label ?? null;
  let maxStoreys = zhRow?.ht_stories ?? null;
  if (maxHeightM === null && zoneCategory && LOW_RISE_RES_ZONES.has(zoneCategory)) {
    maxHeightM = 10.0;
    if (maxStoreys === null) maxStoreys = 3;
  }
  if (maxStoreys === null && maxHeightM !== null) {
    maxStoreys = Math.max(1, Math.round(maxHeightM / 3.3));
  }

  const maxCoveragePct = zcRow?.prcnt_cver ?? zaRow?.coverage ?? null;

  const inForce: ZoningFacts | null = zaRow
    ? {
        zoneCode: zaRow.zn_string || zaRow.zn_zone,
        zoneCategory,
        zoneLabel,
        maxHeightM,
        maxStoreys,
        maxCoveragePct,
        fsiTotal: zaRow.fsi_total,
        fsiCommercial: zaRow.fsi_comm,
        fsiResidential: zaRow.fsi_res,
        exceptionNumber: zaRow.excptn_no,
        bylawSection: zaRow.zbl_sectn ? `By-law 569-2013 § ${zaRow.zbl_sectn}` : 'By-law 569-2013',
      }
    : null;

  // 4. MTSA / PMTSA check
  const mtsaRow = findContainingRow<{
    station_name: string;
    transit_line: string;
    mtsa_type: string;
    sasp_no: number | null;
    draft_min_fsi: number;
    draft_max_height_m: number;
    draft_max_storeys: number;
    summary_note: string;
    geom_json: string;
  }>(db, 'mtsa', 'mtsa_rtree', lng, lat);

  const draftMtsa: DraftMtsaFacts = mtsaRow
    ? {
        inMtsa: true,
        stationName: mtsaRow.station_name,
        transitLine: mtsaRow.transit_line,
        mtsaType: mtsaRow.mtsa_type,
        draftMinFsi: mtsaRow.draft_min_fsi,
        draftMaxHeightM: mtsaRow.draft_max_height_m,
        draftMaxStoreys: mtsaRow.draft_max_storeys,
        effectiveStatus: 'Draft Dec 2026 MTSA / Minister-Approved Official Plan SASP',
        summaryNote: mtsaRow.summary_note,
      }
    : {
        inMtsa: false,
        stationName: null,
        transitLine: null,
        mtsaType: null,
        draftMinFsi: null,
        draftMaxHeightM: null,
        draftMaxStoreys: null,
        effectiveStatus: 'Outside Major Transit Station Area',
        summaryNote: null,
      };

  // 5. Building footprint for envelope extrusion
  const bldg = findBuildingFootprint(lng, lat);

  // 6. Water inside municipal boundary (e.g. harbour / river without zoning/building)
  if (waterRow && !zaRow && !bldg) {
    return {
      kind: 'water',
      title: waterRow.name || 'Toronto Waterbody',
      subtitle: `${neighbourhood.name} · Waterbody`,
      coordinates: [lng, lat],
      neighbourhood,
      inForce: null,
      draftMtsa,
      envelope: null,
      placardText: `${waterRow.name || 'This waterbody'} in ${neighbourhood.name} is open water with no developable zoning envelope.`,
      citations: buildCitations(['waterbodies', 'neighbourhoods']),
      dataTimestamp,
    };
  }

  // 7. Park / Ravine classification
  const isOpenSpaceZone = zoneCategory !== null && OPEN_SPACE_ZONES.has(zoneCategory);
  if ((parkRow && (isOpenSpaceZone || !zaRow)) || isOpenSpaceZone) {
    const parkTitle = parkRow?.name || (zoneCategory === 'ON' ? 'Protected Natural Area' : 'Toronto Park & Open Space');
    const isRavine = parkRow?.kind === 'ravine' || zoneCategory === 'ON';
    const parkSub = `${neighbourhood.name} · ${isRavine ? 'Protected Ravine & Natural Feature' : 'Public Park / Open Space'}`;
    const placardText = `${parkTitle} is designated ${inForce?.zoneLabel || 'Open Space'}${
      inForce?.zoneCode ? ` (${inForce.zoneCode})` : ''
    } under City of Toronto Zoning By-law 569-2013${
      isRavine ? ' and Ravine & Natural Feature Protection' : ''
    }. Residential or commercial intensification is not permitted here.`;

    return {
      kind: 'park',
      title: parkTitle,
      subtitle: parkSub,
      coordinates: [lng, lat],
      neighbourhood,
      inForce,
      draftMtsa,
      envelope: null,
      placardText,
      citations: buildCitations(['zoning_area', 'green_spaces', 'ravines', 'neighbourhoods']),
      dataTimestamp,
    };
  }

  // 8. Standard developable parcel
  const footprint = bldg?.footprint ?? makeDefaultParcelFootprint(lng, lat);
  const inForceHeightM =
    inForce?.maxHeightM ??
    (bldg?.heightM && bldg.heightM > 3 ? Math.round(bldg.heightM) : zoneCategory === 'CR' ? 14 : 10);

  const draftHeightM =
    draftMtsa.inMtsa && draftMtsa.draftMaxHeightM && draftMtsa.draftMaxHeightM > inForceHeightM
      ? draftMtsa.draftMaxHeightM
      : null;

  const envelope: EnvelopeGeometry = {
    footprint,
    inForceHeightM,
    draftHeightM,
    baseElevationM: 0,
    center: [lng, lat],
  };

  const parts: string[] = [];
  if (inForce) {
    parts.push(`In-force ${inForce.zoneLabel} (${inForce.zoneCode || inForce.zoneCategory})`);
    if (inForce.maxHeightM) {
      parts.push(`up to ${inForce.maxHeightM} m (${inForce.maxStoreys ?? Math.round(inForce.maxHeightM / 3.3)} storeys)`);
    }
    if (inForce.fsiTotal) {
      parts.push(`max ${inForce.fsiTotal}× FSI`);
    }
    if (inForce.maxCoveragePct) {
      parts.push(`${inForce.maxCoveragePct}% lot coverage`);
    }
  } else {
    parts.push(`Located in ${neighbourhood.name}`);
  }
  let placardText = `${parts.join(', ')} under Zoning By-law 569-2013.`;
  if (draftMtsa.inMtsa && draftMtsa.stationName) {
    placardText += ` Inside the ${draftMtsa.stationName} ${draftMtsa.mtsaType} (${draftMtsa.transitLine}), where draft Dec 2026 MTSA policy supports transit-oriented heights up to ~${draftMtsa.draftMaxStoreys} storeys (${draftMtsa.draftMaxHeightM} m) and min ${draftMtsa.draftMinFsi?.toFixed(1)} FSI.`;
  }

  const citationKeys = ['zoning_area', 'zoning_height', 'massing_3d', 'neighbourhoods'];
  if (draftMtsa.inMtsa) citationKeys.push('mtsa_delineations');

  const existingHeightM =
    bldg?.heightM && bldg.heightM > 1 ? Math.round(bldg.heightM) : null;
  const blockTallestHeightM = findBlockTallestHeightM(lng, lat);
  const zbaAmendment = findNearestZba(lng, lat);

  return {
    kind: 'parcel',
    title: inForce?.zoneCode ? `${inForce.zoneLabel} (${inForce.zoneCategory})` : neighbourhood.name,
    subtitle: `${neighbourhood.name}${draftMtsa.inMtsa && draftMtsa.stationName ? ` · ${draftMtsa.stationName} MTSA` : ''}`,
    coordinates: [lng, lat],
    neighbourhood,
    inForce,
    draftMtsa,
    envelope,
    existingHeightM,
    blockTallestHeightM,
    zbaAmendment,
    placardText,
    citations: buildCitations(citationKeys),
    dataTimestamp,
  };
}

export async function searchPlaces(query: string): Promise<SearchResult[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const results: Array<{ score: number; item: SearchResult }> = [];

  // 1. Search all 158 Toronto Neighbourhoods
  for (const nb of getNeighbourhoods()) {
    const nameL = nb.name.toLowerCase();
    const idx = nameL.indexOf(q);
    if (idx !== -1) {
      const score = idx === 0 ? 100 : 80 - idx * 0.1;
      results.push({
        score,
        item: {
          id: `nb-${nb.id}`,
          label: nb.name,
          sublabel: `Neighbourhood${nb.hasMtsa ? ` · ${nb.mtsaStations.length} MTSA` : ''}`,
          kind: 'neighbourhood',
          coordinates: nb.centroid,
          bbox: nb.bbox,
          neighbourhoodId: nb.id,
        },
      });
    }
  }

  // 2. Search 120 MTSA & 37 TOC Transit Stations
  const seenStations = new Set<string>();
  const mtsaIdx = getMtsaIndex();
  for (const m of mtsaIdx.mtsas) {
    const sL = m.stationName.toLowerCase();
    const lL = m.transitLine.toLowerCase();
    const idx = sL.indexOf(q);
    const lIdx = lL.indexOf(q);
    if (idx !== -1 || lIdx !== -1) {
      seenStations.add(sL);
      const score = idx === 0 ? 95 : idx !== -1 ? 75 : 50;
      results.push({
        score,
        item: {
          id: m.id,
          label: m.stationName,
          sublabel: `${m.transitLine} · ${m.mtsaType === 'Protected Major Transit Station Area' ? 'PMTSA' : 'MTSA'}`,
          kind: 'station',
          coordinates: m.centroid,
          bbox: m.bbox,
        },
      });
    }
  }
  for (const t of mtsaIdx.tocStations) {
    const sL = t.stationName.toLowerCase();
    if (seenStations.has(sL)) continue;
    const idx = sL.indexOf(q);
    if (idx !== -1) {
      results.push({
        score: idx === 0 ? 90 : 70,
        item: {
          id: t.id,
          label: t.stationName,
          sublabel: `${t.transitLine} · Transit-Oriented Community`,
          kind: 'station',
          coordinates: t.centroid,
        },
      });
    }
  }

  results.sort((a, b) => b.score - a.score);
  const topLocal = results.slice(0, 8).map((r) => r.item);

  // 3. Address fallback via Nominatim restricted strictly to Toronto bbox
  if (topLocal.length < 5 && q.length >= 3) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const params = new URLSearchParams({
        q: `${query.trim()}, Toronto, ON, Canada`,
        format: 'json',
        limit: '5',
        viewbox: '-79.6393,43.8555,-79.1152,43.5810',
        bounded: '1',
      });
      const resp = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
        headers: { 'User-Agent': 'TorontoInClay/1.0 (civic-zoning-explorer)' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (resp.ok) {
        const nom = (await resp.json()) as Array<{
          place_id: number;
          display_name: string;
          lat: string;
          lon: string;
        }>;
        for (const row of nom) {
          const lat = Number(row.lat);
          const lon = Number(row.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          const shortLabel = row.display_name.split(',').slice(0, 2).join(',').trim();
          topLocal.push({
            id: `addr-${row.place_id}`,
            label: shortLabel,
            sublabel: 'Toronto Address',
            kind: 'address',
            coordinates: [Number(lon.toFixed(5)), Number(lat.toFixed(5))],
          });
        }
      }
    } catch {
      // Graceful offline / timeout fallback
    }
  }

  return topLocal.slice(0, 10);
}
