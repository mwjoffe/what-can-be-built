import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import { point } from '@turf/helpers';
import { generatePlacard } from '../../server/placard-generator';
import {
  buildDraftMtsaFacts,
  buildEnvelopeGeometry,
  isOpenSpaceZone,
  resolveZoningFacts,
} from '../../server/zoning-rules';
import type {
  Citation,
  LookupResult,
  NeighbourhoodSummary,
  SearchResult,
  ZbaAmendment,
} from '../types/civic';

const BASE_URL = import.meta.env.BASE_URL || '/';
const DATA_BASE = `${BASE_URL}data/`;

interface CompactGeom {
  t: 'P' | 'M'; // Polygon | MultiPolygon
  c: GeoJSON.Position[][] | GeoJSON.Position[][][];
}

function expandGeom(g: CompactGeom): GeoJSON.Polygon | GeoJSON.MultiPolygon {
  return {
    type: g.t === 'P' ? 'Polygon' : 'MultiPolygon',
    coordinates: g.c,
  } as GeoJSON.Polygon | GeoJSON.MultiPolygon;
}

interface GridShard {
  z: Array<
    [
      string | null,
      string | null,
      number | null,
      number | null,
      number | null,
      number | null,
      string | null,
      string | null,
      CompactGeom,
    ]
  >;
  h: Array<[number | null, number | null, CompactGeom]>;
  c: Array<[number | null, CompactGeom]>;
}

interface GridMeta {
  originLng: number;
  originLat: number;
  step: number;
}

interface StaticStation {
  id: string;
  name: string;
  transitLine: string;
  mtsaType: string;
  coordinates: [number, number];
  draftMinFsi?: number | null;
  draftMaxHeightM?: number | null;
  draftMaxStoreys?: number | null;
  summaryNote?: string | null;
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

const DEFAULT_CITATIONS: Record<string, Citation> = {
  zoning: {
    id: 1,
    label: 'Zoning By-law',
    url: 'https://open.toronto.ca/dataset/zoning-by-law/',
    datasetName: 'Zoning By-law',
    lastUpdated: '2026-11-23',
  },
  mtsa: {
    id: 2,
    label: 'Minister-Approved Major Transit Station Areas',
    url: 'https://open.toronto.ca/dataset/minister-approved-major-transit-station-areas/',
    datasetName: 'Minister-Approved Major Transit Station Areas',
    lastUpdated: '2026-02-03',
  },
  neighbourhoods: {
    id: 3,
    label: 'Neighbourhoods',
    url: 'https://open.toronto.ca/dataset/neighbourhoods/',
    datasetName: 'Neighbourhoods',
    lastUpdated: '2026-12-17',
  },
  parks: {
    id: 4,
    label: 'Green Spaces',
    url: 'https://open.toronto.ca/dataset/green-spaces/',
    datasetName: 'Green Spaces',
    lastUpdated: '2026-12-17',
  },
  water: {
    id: 5,
    label: 'Waterbodies & Rivers',
    url: 'https://open.toronto.ca/dataset/topographic-mapping-waterbodies-and-rivers/',
    datasetName: 'Topographic Mapping – Waterbodies & Rivers',
    lastUpdated: '2026-09-22',
  },
};

const DATA_TIMESTAMP = '2026-12-22';

// Module-level caches for instant repeat lookups
let neighbourhoodsPromise: Promise<GeoJSON.FeatureCollection> | null = null;
let stationsPromise: Promise<StaticStation[]> | null = null;
let mtsaWalkshedsPromise: Promise<GeoJSON.FeatureCollection> | null = null;
let zbaPromise: Promise<RawZbaRecord[]> | null = null;
let parksPromise: Promise<GeoJSON.FeatureCollection> | null = null;
let waterPromise: Promise<GeoJSON.FeatureCollection> | null = null;
let gridMetaPromise: Promise<GridMeta> | null = null;
const shardCache = new Map<string, Promise<GridShard | null>>();

function getJson<T>(url: string): Promise<T> {
  return fetch(url).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
    return r.json() as Promise<T>;
  });
}

function loadNeighbourhoodsFc(): Promise<GeoJSON.FeatureCollection> {
  if (!neighbourhoodsPromise) {
    neighbourhoodsPromise = getJson<GeoJSON.FeatureCollection>(
      `${DATA_BASE}neighbourhoods.geojson`
    );
  }
  return neighbourhoodsPromise;
}

export function loadStaticStations(): Promise<StaticStation[]> {
  if (!stationsPromise) {
    stationsPromise = getJson<StaticStation[]>(`${DATA_BASE}stations.json`).catch(
      () => []
    );
  }
  return stationsPromise;
}

function loadMtsaWalksheds(): Promise<GeoJSON.FeatureCollection> {
  if (!mtsaWalkshedsPromise) {
    mtsaWalkshedsPromise = getJson<GeoJSON.FeatureCollection>(
      `${DATA_BASE}mtsa-walksheds.geojson`
    );
  }
  return mtsaWalkshedsPromise;
}

function loadZbas(): Promise<RawZbaRecord[]> {
  if (!zbaPromise) {
    zbaPromise = getJson<{ records?: RawZbaRecord[] }>(
      `${DATA_BASE}zba-index.json`
    )
      .then((d) => (Array.isArray(d.records) ? d.records : []))
      .catch(() => []);
  }
  return zbaPromise;
}

function loadParks(): Promise<GeoJSON.FeatureCollection> {
  if (!parksPromise) {
    parksPromise = getJson<GeoJSON.FeatureCollection>(
      `${DATA_BASE}parks.geojson`
    );
  }
  return parksPromise;
}

function loadWater(): Promise<GeoJSON.FeatureCollection> {
  if (!waterPromise) {
    waterPromise = getJson<GeoJSON.FeatureCollection>(
      `${DATA_BASE}water.geojson`
    );
  }
  return waterPromise;
}

function loadGridMeta(): Promise<GridMeta> {
  if (!gridMetaPromise) {
    gridMetaPromise = getJson<GridMeta>(`${DATA_BASE}zoning-grid/meta.json`);
  }
  return gridMetaPromise;
}

function loadGridShard(ix: number, iy: number): Promise<GridShard | null> {
  const key = `${ix}_${iy}`;
  let p = shardCache.get(key);
  if (!p) {
    p = fetch(`${DATA_BASE}zoning-grid/${key}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<GridShard>) : null))
      .catch(() => null);
    shardCache.set(key, p);
  }
  return p;
}

function featureToSummary(f: GeoJSON.Feature): NeighbourhoodSummary {
  const p = (f.properties ?? {}) as Record<string, unknown>;
  return {
    id: String(p.id ?? p.areaCode ?? ''),
    name: String(p.name ?? ''),
    areaCode: String(p.areaCode ?? p.id ?? ''),
    centroid: (p.centroid as [number, number]) ?? [-79.3832, 43.6532],
    bbox: (p.bbox as [number, number, number, number]) ?? [
      -79.4, 43.64, -79.36, 43.67,
    ],
    dominantZones: Array.isArray(p.dominantZones) ? (p.dominantZones as string[]) : [],
    mtsaStations: Array.isArray(p.mtsaStations) ? (p.mtsaStations as string[]) : [],
    hasMtsa: Boolean(p.hasMtsa),
  };
}

function makeDefaultParcelFootprint(lng: number, lat: number): GeoJSON.Polygon {
  const halfW = 9;
  const halfD = 11;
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
  return { type: 'Polygon', coordinates: [[c1, c2, c3, c4, c1]] };
}

function findNearestZba(
  records: RawZbaRecord[],
  lng: number,
  lat: number,
  maxDistM = 55
): ZbaAmendment | null {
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
    if (!best || dist < bestDist - 18) {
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

export async function staticFetchNeighbourhoods(): Promise<NeighbourhoodSummary[]> {
  const fc = await loadNeighbourhoodsFc();
  return fc.features
    .map(featureToSummary)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function staticFetchNeighbourhoodDetail(id: string): Promise<LookupResult> {
  const list = await staticFetchNeighbourhoods();
  const target =
    list.find((n) => n.id === id || n.areaCode === id) ??
    list.find((n) => n.name.toLowerCase() === id.toLowerCase());
  if (!target) {
    throw new Error(`Neighbourhood "${id}" not found.`);
  }
  const placard = await generatePlacard({
    kind: 'neighbourhood',
    title: target.name,
    neighbourhood: target,
    zoning: null,
    draftMtsa: null,
    citations: [DEFAULT_CITATIONS.neighbourhoods, DEFAULT_CITATIONS.zoning, DEFAULT_CITATIONS.mtsa],
  });
  return {
    kind: 'neighbourhood',
    title: target.name,
    subtitle: `Toronto Neighbourhood · Area ${target.areaCode}`,
    coordinates: target.centroid,
    neighbourhood: target,
    inForce: null,
    draftMtsa: null,
    envelope: null,
    placardText: placard.text,
    citations: placard.citations,
    dataTimestamp: DATA_TIMESTAMP,
  };
}

export async function staticLookupPoint(lat: number, lng: number): Promise<LookupResult> {
  const pt = point([lng, lat]);
  const [nbFc, mtsaFc, stations, zbas, parksFc, waterFc, meta] = await Promise.all([
    loadNeighbourhoodsFc(),
    loadMtsaWalksheds(),
    loadStaticStations(),
    loadZbas(),
    loadParks(),
    loadWater(),
    loadGridMeta(),
  ]);

  // 1. Neighbourhood check (outside Toronto if none)
  let nbFeature: GeoJSON.Feature | null = null;
  for (const f of nbFc.features) {
    const geom = f.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon | null;
    if (!geom) continue;
    const bbox = (f.properties?.bbox as [number, number, number, number]) ?? null;
    if (bbox && (lng < bbox[0] || lng > bbox[2] || lat < bbox[1] || lat > bbox[3])) continue;
    if (booleanPointInPolygon(pt, geom)) {
      nbFeature = f;
      break;
    }
  }

  if (!nbFeature) {
    // Check Lake Ontario water
    for (const f of waterFc.features) {
      const geom = f.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon | null;
      if (geom && booleanPointInPolygon(pt, geom)) {
        const wName = String(f.properties?.name || 'Lake Ontario');
        const placard = await generatePlacard({
          kind: 'water',
          title: wName,
          neighbourhood: null,
          zoning: null,
          draftMtsa: null,
          waterName: wName,
          citations: [DEFAULT_CITATIONS.water],
        });
        return {
          kind: 'water',
          title: wName,
          subtitle: 'Waterbody · Outside municipal zoning',
          coordinates: [lng, lat],
          neighbourhood: null,
          inForce: null,
          draftMtsa: null,
          envelope: null,
          placardText: placard.text,
          citations: placard.citations,
          dataTimestamp: DATA_TIMESTAMP,
        };
      }
    }
    const placard = await generatePlacard({
      kind: 'outside_toronto',
      title: 'Outside City of Toronto',
      neighbourhood: null,
      zoning: null,
      draftMtsa: null,
      citations: [DEFAULT_CITATIONS.neighbourhoods],
    });
    return {
      kind: 'outside_toronto',
      title: 'Outside City of Toronto',
      subtitle: 'By-law 569-2013 applies only within Toronto',
      coordinates: [lng, lat],
      neighbourhood: null,
      inForce: null,
      draftMtsa: null,
      envelope: null,
      placardText: placard.text,
      citations: placard.citations,
      dataTimestamp: DATA_TIMESTAMP,
    };
  }

  const neighbourhood = featureToSummary(nbFeature);

  // 2. Load the single zoning grid shard containing (lng, lat)
  const ix = Math.floor((lng - meta.originLng) / meta.step);
  const iy = Math.floor((lat - meta.originLat) / meta.step);
  const shard = await loadGridShard(ix, iy);

  let matchedZone: GridShard['z'][number] | null = null;
  let matchedHeight: number | null = null;
  let matchedStoreys: number | null = null;
  let matchedCoverage: number | null = null;

  if (shard) {
    for (const z of shard.z) {
      if (booleanPointInPolygon(pt, expandGeom(z[8]))) {
        matchedZone = z;
        break;
      }
    }
    for (const h of shard.h) {
      if (booleanPointInPolygon(pt, expandGeom(h[2]))) {
        matchedHeight = h[0];
        matchedStoreys = h[1];
        break;
      }
    }
    for (const c of shard.c) {
      if (booleanPointInPolygon(pt, expandGeom(c[1]))) {
        matchedCoverage = c[0];
        break;
      }
    }
  }

  const resolvedZoning = resolveZoningFacts(
    matchedZone
      ? {
          zoneCategory: matchedZone[0],
          zoneCode: matchedZone[1],
          fsiTotal: matchedZone[2],
          fsiCommercial: matchedZone[3],
          fsiResidential: matchedZone[4],
          maxCoveragePct: matchedCoverage ?? matchedZone[5],
          exceptionNumber: matchedZone[6],
          bylawSection: matchedZone[7] ? `By-law 569-2013 § ${matchedZone[7]}` : 'By-law 569-2013',
          maxHeightM: matchedHeight,
          maxStoreys: matchedStoreys,
        }
      : null
  );

  // 3. MTSA walkshed check
  let rawMtsa = null;
  for (const f of mtsaFc.features) {
    const geom = f.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon | null;
    if (geom && booleanPointInPolygon(pt, geom)) {
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const stName = String(p.stationName ?? '');
      const stMeta = stations.find((s) => s.name === stName);
      rawMtsa = {
        stationName: stName,
        transitLine: String(p.transitLine ?? stMeta?.transitLine ?? ''),
        mtsaType: String(p.mtsaType ?? stMeta?.mtsaType ?? 'MTSA'),
        draftMinFsi: (p.draftMinFsi as number) ?? stMeta?.draftMinFsi ?? null,
        draftMaxHeightM: stMeta?.draftMaxHeightM ?? null,
        draftMaxStoreys: (p.draftMaxStoreys as number) ?? stMeta?.draftMaxStoreys ?? null,
        summaryNote: stMeta?.summaryNote ?? null,
      };
      break;
    }
  }

  // 4. Water / Park check inside Toronto
  let waterName: string | null = null;
  if (!matchedZone) {
    for (const f of waterFc.features) {
      const geom = f.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon | null;
      if (geom && booleanPointInPolygon(pt, geom)) {
        waterName = String(f.properties?.name || 'Toronto Waterbody');
        break;
      }
    }
  }
  if (waterName) {
    const placard = await generatePlacard({
      kind: 'water',
      title: waterName,
      neighbourhood,
      zoning: null,
      draftMtsa: null,
      waterName,
      citations: [DEFAULT_CITATIONS.water, DEFAULT_CITATIONS.neighbourhoods],
    });
    return {
      kind: 'water',
      title: waterName,
      subtitle: `${neighbourhood.name} · Waterbody`,
      coordinates: [lng, lat],
      neighbourhood,
      inForce: null,
      draftMtsa: null,
      envelope: null,
      placardText: placard.text,
      citations: placard.citations,
      dataTimestamp: DATA_TIMESTAMP,
    };
  }

  let parkFeat: GeoJSON.Feature | null = null;
  for (const f of parksFc.features) {
    const geom = f.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon | null;
    if (geom && booleanPointInPolygon(pt, geom)) {
      parkFeat = f;
      break;
    }
  }

  const isOpen =
    resolvedZoning.isOpenSpace || isOpenSpaceZone(resolvedZoning.facts.zoneCategory);
  const isParkOrRavine = (Boolean(parkFeat) && (isOpen || !matchedZone)) || isOpen;

  const draftMtsa = buildDraftMtsaFacts(rawMtsa, resolvedZoning, isParkOrRavine);

  if (isParkOrRavine) {
    const rawTitle = String(
      parkFeat?.properties?.name ||
        (resolvedZoning.facts.zoneCategory === 'ON'
          ? 'Protected Natural Area'
          : 'Toronto Park & Open Space')
    );
    const letters = rawTitle.replace(/[^A-Za-z]/g, '');
    const cleanTitle =
      letters && letters === letters.toUpperCase()
        ? rawTitle.toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase())
        : rawTitle;
    const isRavine =
      parkFeat?.properties?.kind === 'ravine' ||
      resolvedZoning.facts.zoneCategory === 'ON';
    const placard = await generatePlacard({
      kind: 'park',
      title: cleanTitle,
      neighbourhood,
      zoning: resolvedZoning.facts.zoneCode ? resolvedZoning : null,
      draftMtsa,
      parkName: cleanTitle,
      isRavine,
      citations: [DEFAULT_CITATIONS.zoning, DEFAULT_CITATIONS.parks, DEFAULT_CITATIONS.neighbourhoods],
    });
    return {
      kind: 'park',
      title: cleanTitle,
      subtitle: `${neighbourhood.name} · ${isRavine ? 'Protected Ravine & Natural Feature' : 'Public Park / Open Space'}`,
      coordinates: [lng, lat],
      neighbourhood,
      inForce: resolvedZoning.facts.zoneCode ? resolvedZoning.facts : null,
      draftMtsa,
      envelope: null,
      placardText: placard.text,
      citations: placard.citations,
      dataTimestamp: DATA_TIMESTAMP,
    };
  }

  // 5. Standard parcel lookup + OZ ZBA match
  const zba = findNearestZba(zbas, lng, lat);
  const baseEnvelope = buildEnvelopeGeometry(
    makeDefaultParcelFootprint(lng, lat),
    resolvedZoning,
    draftMtsa,
    [lng, lat],
    0
  );
  const envelope =
    baseEnvelope &&
    zba?.heightM &&
    zba.heightM > baseEnvelope.inForceHeightM + 1.5 &&
    (baseEnvelope.draftHeightM === null || zba.heightM > baseEnvelope.draftHeightM)
      ? { ...baseEnvelope, draftHeightM: Math.round(zba.heightM) }
      : baseEnvelope;

  const citations = [DEFAULT_CITATIONS.zoning, DEFAULT_CITATIONS.neighbourhoods];
  if (draftMtsa.inMtsa) citations.push(DEFAULT_CITATIONS.mtsa);

  const placard = await generatePlacard({
    kind: 'parcel',
    title: resolvedZoning.facts.zoneLabel,
    neighbourhood,
    zoning: resolvedZoning,
    draftMtsa,
    zbaAmendment: zba,
    citations,
  });

  const subtitleParts: string[] = [neighbourhood.name];
  if (resolvedZoning.facts.zoneCode) subtitleParts.push(resolvedZoning.facts.zoneCode);

  return {
    kind: 'parcel',
    title: resolvedZoning.facts.zoneLabel,
    subtitle: subtitleParts.join(' · '),
    coordinates: [lng, lat],
    neighbourhood,
    inForce: resolvedZoning.facts,
    draftMtsa,
    envelope,
    zbaAmendment: zba,
    placardText: placard.text,
    citations: placard.citations,
    dataTimestamp: DATA_TIMESTAMP,
  };
}

export async function staticSearchPlaces(query: string): Promise<SearchResult[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const [nbs, stations] = await Promise.all([
    staticFetchNeighbourhoods(),
    loadStaticStations(),
  ]);

  const results: SearchResult[] = [];

  for (const n of nbs) {
    if (n.name.toLowerCase().includes(q)) {
      results.push({
        id: `nb-${n.id}`,
        label: n.name,
        sublabel: `Neighbourhood · Area ${n.areaCode}`,
        kind: 'neighbourhood',
        coordinates: n.centroid,
        bbox: n.bbox,
        neighbourhoodId: n.id,
      });
    }
    if (results.length >= 6) break;
  }

  for (const s of stations) {
    if (s.name.toLowerCase().includes(q) || s.transitLine.toLowerCase().includes(q)) {
      results.push({
        id: `st-${s.id}`,
        label: s.name,
        sublabel: `${s.transitLine} · ${s.mtsaType.replace('Protected Major Transit Station Area', 'PMTSA')}`,
        kind: 'station',
        coordinates: s.coordinates,
      });
    }
    if (results.length >= 12) break;
  }

  // Live Toronto-bounded Nominatim address search for street addresses
  if (results.length < 10 && q.length >= 4) {
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&viewbox=-79.64,43.86,-79.11,43.58&bounded=1&q=${encodeURIComponent(`${query}, Toronto, ON`)}`;
      const res = await fetch(url);
      if (res.ok) {
        const rows = (await res.json()) as Array<{
          place_id: number;
          display_name: string;
          lat: string;
          lon: string;
        }>;
        for (const row of rows) {
          const short = row.display_name.split(',').slice(0, 2).join(', ');
          results.push({
            id: `addr-${row.place_id}`,
            label: short,
            sublabel: 'Toronto Address',
            kind: 'address',
            coordinates: [Number(row.lon), Number(row.lat)],
          });
        }
      }
    } catch {
      // Offline / rate-limited: keep local matches
    }
  }

  return results;
}
