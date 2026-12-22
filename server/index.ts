import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import { PMTiles, type Source } from 'pmtiles';
import type { Citation, LookupResult } from '../src/types/civic.ts';
import {
  getMetadata,
  getNeighbourhoodById,
  getNeighbourhoods,
  lookupPoint,
  searchPlaces,
} from './data-lookup.ts';
import { generatePlacard } from './placard-generator.ts';
import {
  buildDraftMtsaFacts,
  buildEnvelopeGeometry,
  isOpenSpaceZone,
  resolveZoningFacts,
} from './zoning-rules.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DATA_DIR = path.join(ROOT_DIR, 'public', 'data');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

function readMetadataSummary(): {
  generatedAt: string | null;
  datasets: Record<
    string,
    { title: string; lastModified: string | null; url: string }
  >;
} {
  try {
    const raw = getMetadata();
    const datasets: Record<
      string,
      { title: string; lastModified: string | null; url: string }
    > = {};
    for (const [key, entry] of Object.entries(raw.datasets ?? {})) {
      datasets[key] = {
        title: entry.title ?? key,
        lastModified: entry.lastModified ?? null,
        url: entry.datasetPageUrl ?? '',
      };
    }
    return { generatedAt: raw.generatedAt ?? null, datasets };
  } catch {
    return { generatedAt: null, datasets: {} };
  }
}

function buildMetadataCitations(keys: string[]): Citation[] {
  const meta = readMetadataSummary();
  const out: Citation[] = [];
  for (const key of keys) {
    const ds = meta.datasets[key];
    if (!ds || !ds.url) continue;
    out.push({
      id: out.length + 1,
      label: ds.title,
      url: ds.url,
      datasetName: ds.title,
      lastUpdated: ds.lastModified?.slice(0, 10) ?? '2026-12',
    });
  }
  return out;
}

function formatDataTimestamp(raw: string | null | undefined): string {
  if (raw) {
    const match = raw.match(/^\d{4}-\d{2}-\d{2}/);
    if (match) return match[0];
    return raw;
  }
  const meta = readMetadataSummary();
  const dates = Object.values(meta.datasets)
    .map((d) => d.lastModified?.slice(0, 10))
    .filter((d): d is string => Boolean(d))
    .sort();
  return dates[dates.length - 1] ?? '2026-12-09';
}

function extractParamString(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

const app = express();
app.use(cors());
app.use(express.json());

// Serve static GeoJSON and zoom-tiered PMTiles with HTTP Range support
app.use(
  '/data',
  (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Accept-Ranges, Content-Range, Content-Length, Content-Type, ETag'
    );
    res.setHeader('Accept-Ranges', 'bytes');
    if (req.path.endsWith('.pmtiles')) {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Cache-Control', 'public, max-age=86400');
    } else if (req.path.endsWith('.geojson')) {
      res.setHeader('Content-Type', 'application/geo+json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
    next();
  },
  express.static(PUBLIC_DATA_DIR, {
    acceptRanges: true,
    etag: true,
    lastModified: true,
  })
);

const BUILDINGS_PMTILES_PATH = path.join(
  PUBLIC_DATA_DIR,
  'toronto-buildings.pmtiles'
);

let buildingsArchive: PMTiles | null = null;
let buildingsFd: number | null = null;

function getBuildingsArchive(): PMTiles | null {
  if (buildingsArchive) return buildingsArchive;
  if (!fs.existsSync(BUILDINGS_PMTILES_PATH)) return null;

  const fd = fs.openSync(BUILDINGS_PMTILES_PATH, 'r');
  buildingsFd = fd;
  const fileSource: Source = {
    getKey: () => BUILDINGS_PMTILES_PATH,
    async getBytes(offset: number, length: number) {
      const buf = Buffer.alloc(length);
      const { bytesRead } = await new Promise<{ bytesRead: number }>(
        (resolve, reject) => {
          fs.read(fd, buf, 0, length, offset, (err, read) => {
            if (err) reject(err);
            else resolve({ bytesRead: read });
          });
        }
      );
      return {
        data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + bytesRead),
      };
    },
  };

  buildingsArchive = new PMTiles(fileSource);
  return buildingsArchive;
}

process.on('exit', () => {
  if (buildingsFd !== null) {
    try {
      fs.closeSync(buildingsFd);
    } catch {
      // ignore
    }
  }
});

app.get('/api/health', (_req: Request, res: Response) => {
  const meta = readMetadataSummary();
  res.json({
    ok: true,
    timestamp: new Date().toISOString(),
    buildingsPmtilesReady: fs.existsSync(BUILDINGS_PMTILES_PATH),
    datasets: meta.datasets,
    generatedAt: meta.generatedAt,
  });
});

app.get('/api/tiles/buildings/metadata', async (_req: Request, res: Response) => {
  try {
    const archive = getBuildingsArchive();
    if (!archive) {
      res.status(404).json({ error: 'Buildings PMTiles archive not found.' });
      return;
    }
    const header = await archive.getHeader();
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json({
      ready: true,
      minZoom: Number.isFinite(header.minZoom) ? header.minZoom : 10,
      maxZoom: Number.isFinite(header.maxZoom) ? header.maxZoom : 15,
    });
  } catch (err) {
    console.error('GET /api/tiles/buildings/metadata error:', err);
    res.status(500).json({ error: 'Failed to read buildings tile metadata.' });
  }
});

app.get(
  '/api/tiles/buildings/:z/:x/:y.mvt',
  async (req: Request, res: Response) => {
    const z = Number.parseInt(extractParamString(req.params.z), 10);
    const x = Number.parseInt(extractParamString(req.params.x), 10);
    const y = Number.parseInt(extractParamString(req.params.y), 10);

    if (
      !Number.isInteger(z) ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      z < 0 ||
      z > 22 ||
      x < 0 ||
      y < 0
    ) {
      res.status(400).end();
      return;
    }

    try {
      const archive = getBuildingsArchive();
      if (!archive) {
        res.status(404).end();
        return;
      }

      const tile = await archive.getZxy(z, x, y);
      if (!tile?.data || tile.data.byteLength === 0) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.status(204).end();
        return;
      }

      res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.status(200).send(Buffer.from(tile.data));
    } catch (err) {
      console.error(`GET /api/tiles/buildings/${z}/${x}/${y}.mvt error:`, err);
      res.status(500).end();
    }
  }
);

app.get('/api/neighbourhoods', (_req: Request, res: Response) => {
  try {
    res.json(getNeighbourhoods());
  } catch (err) {
    console.error('GET /api/neighbourhoods error:', err);
    res.status(500).json({ error: 'Failed to load Toronto neighbourhoods.' });
  }
});

app.get('/api/stations', (_req: Request, res: Response) => {
  try {
    const mtsaPath = path.resolve(process.cwd(), 'data', 'mtsa-index.json');
    if (!fs.existsSync(mtsaPath)) {
      res.json([]);
      return;
    }
    const raw = JSON.parse(fs.readFileSync(mtsaPath, 'utf8')) as {
      mtsas?: Array<{
        id: string;
        stationName: string;
        transitLine: string;
        mtsaType: string;
        centroid: [number, number];
      }>;
    };
    const stations = (raw.mtsas ?? []).map((m) => ({
      id: m.id,
      name: m.stationName,
      transitLine: m.transitLine,
      mtsaType: m.mtsaType,
      coordinates: m.centroid,
    }));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json(stations);
  } catch (err) {
    console.error('GET /api/stations error:', err);
    res.status(500).json({ error: 'Failed to load transit stations.' });
  }
});

app.get('/api/neighbourhood/:id', async (req: Request, res: Response) => {
  try {
    const rawId = decodeURIComponent(extractParamString(req.params.id)).trim();
    const target =
      getNeighbourhoodById(rawId) ??
      getNeighbourhoods().find(
        (n) => n.name.toLowerCase() === rawId.toLowerCase()
      ) ??
      null;

    if (!target) {
      res.status(404).json({ error: `Neighbourhood "${rawId}" not found.` });
      return;
    }

    const baseCitations = buildMetadataCitations([
      'neighbourhoods',
      'zoning_area',
      'mtsa_delineations',
    ]);

    const placard = await generatePlacard({
      kind: 'neighbourhood',
      title: target.name,
      neighbourhood: target,
      zoning: null,
      draftMtsa: null,
      citations: baseCitations,
    });

    const result: LookupResult = {
      kind: 'neighbourhood',
      title: target.name,
      subtitle: target.areaCode
        ? `Toronto Neighbourhood · Area ${target.areaCode}`
        : 'Toronto Neighbourhood',
      coordinates: target.centroid,
      neighbourhood: target,
      inForce: null,
      draftMtsa: null,
      envelope: null,
      placardText: placard.text,
      citations: placard.citations,
      dataTimestamp: formatDataTimestamp(null),
    };

    res.json(result);
  } catch (err) {
    console.error('GET /api/neighbourhood/:id error:', err);
    res.status(500).json({ error: 'Failed to load neighbourhood details.' });
  }
});

app.get('/api/lookup', async (req: Request, res: Response) => {
  const lat = Number.parseFloat(String(req.query.lat ?? ''));
  const lng = Number.parseFloat(String(req.query.lng ?? ''));

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    res
      .status(400)
      .json({ error: 'Valid numeric lat and lng query parameters are required.' });
    return;
  }

  try {
    const raw = lookupPoint(lat, lng);
    const dataTimestamp = formatDataTimestamp(raw.dataTimestamp);

    // Case 1: Outside City of Toronto municipal boundary
    if (raw.kind === 'outside_toronto') {
      const placard = await generatePlacard({
        kind: 'outside_toronto',
        title: raw.title,
        neighbourhood: null,
        zoning: null,
        draftMtsa: null,
        citations: raw.citations,
      });
      res.json({
        ...raw,
        placardText: placard.text,
        citations: placard.citations,
        dataTimestamp,
      } satisfies LookupResult);
      return;
    }

    // Case 2: Lake Ontario or mapped waterbody
    if (raw.kind === 'water') {
      const placard = await generatePlacard({
        kind: 'water',
        title: raw.title,
        neighbourhood: raw.neighbourhood,
        zoning: null,
        draftMtsa: null,
        waterName: raw.title,
        citations: raw.citations,
      });
      res.json({
        ...raw,
        placardText: placard.text,
        citations: placard.citations,
        dataTimestamp,
      } satisfies LookupResult);
      return;
    }

    // Normalize zoning and MTSA facts through the deterministic rules engine
    const resolvedZoning = resolveZoningFacts(raw.inForce);
    const isParkOrRavine =
      raw.kind === 'park' ||
      resolvedZoning.isOpenSpace ||
      isOpenSpaceZone(resolvedZoning.facts.zoneCategory);

    const draftMtsa = buildDraftMtsaFacts(
      raw.draftMtsa?.inMtsa ? raw.draftMtsa : null,
      resolvedZoning,
      isParkOrRavine
    );

    // Case 3: Park, Open Space, or Ravine & Natural Feature Protection
    if (isParkOrRavine) {
      const isRavine =
        /ravine|natural/i.test(raw.subtitle) ||
        resolvedZoning.facts.zoneCategory === 'ON';
      const letters = raw.title.replace(/[^A-Za-z]/g, '');
      const cleanTitle =
        letters && letters === letters.toUpperCase()
          ? raw.title
              .toLowerCase()
              .replace(/\b[a-z]/g, (ch) => ch.toUpperCase())
          : raw.title;

      const placard = await generatePlacard({
        kind: 'park',
        title: cleanTitle,
        neighbourhood: raw.neighbourhood,
        zoning: resolvedZoning.facts.zoneCode ? resolvedZoning : null,
        draftMtsa,
        citations: raw.citations,
        parkName: cleanTitle,
        isRavine,
      });

      res.json({
        ...raw,
        kind: 'park',
        title: cleanTitle,
        inForce: resolvedZoning.facts.zoneCode ? resolvedZoning.facts : null,
        draftMtsa,
        envelope: null,
        placardText: placard.text,
        citations: placard.citations,
        dataTimestamp,
      } satisfies LookupResult);
      return;
    }

    // Case 4: Standard parcel lookup
    const baseEnvelope = raw.envelope
      ? buildEnvelopeGeometry(
          raw.envelope.footprint,
          resolvedZoning,
          draftMtsa,
          raw.envelope.center,
          raw.envelope.baseElevationM
        ) ?? raw.envelope
      : null;

    const zba = raw.zbaAmendment ?? null;
    const envelope =
      baseEnvelope &&
      zba?.heightM &&
      zba.heightM > baseEnvelope.inForceHeightM + 1.5 &&
      (baseEnvelope.draftHeightM === null || zba.heightM > baseEnvelope.draftHeightM)
        ? { ...baseEnvelope, draftHeightM: Math.round(zba.heightM) }
        : baseEnvelope;

    const placard = await generatePlacard({
      kind: 'parcel',
      title: resolvedZoning.facts.zoneCode
        ? `${resolvedZoning.facts.zoneLabel} (${resolvedZoning.facts.zoneCategory})`
        : raw.title,
      neighbourhood: raw.neighbourhood,
      zoning: resolvedZoning,
      draftMtsa,
      existingHeightM: raw.existingHeightM ?? null,
      zbaAmendment: zba,
      citations: raw.citations,
    });

    const title = resolvedZoning.facts.zoneCode
      ? `${resolvedZoning.facts.zoneLabel}`
      : raw.title;

    const subtitleParts: string[] = [];
    if (raw.neighbourhood?.name) subtitleParts.push(raw.neighbourhood.name);
    if (resolvedZoning.facts.zoneCode) {
      subtitleParts.push(resolvedZoning.facts.zoneCode);
    }

    res.json({
      kind: 'parcel',
      title,
      subtitle:
        subtitleParts.length > 0 ? subtitleParts.join(' · ') : raw.subtitle,
      coordinates: raw.coordinates,
      neighbourhood: raw.neighbourhood,
      inForce: resolvedZoning.facts,
      draftMtsa,
      envelope,
      existingHeightM: raw.existingHeightM ?? null,
      blockTallestHeightM: raw.blockTallestHeightM ?? null,
      zbaAmendment: zba,
      placardText: placard.text,
      citations: placard.citations,
      dataTimestamp,
    } satisfies LookupResult);
  } catch (err) {
    console.error('GET /api/lookup error:', err);
    res.status(500).json({ error: 'Failed to look up coordinates.' });
  }
});

app.get('/api/search', async (req: Request, res: Response) => {
  const query = String(req.query.q ?? '').trim();
  try {
    const results = await searchPlaces(query);
    res.json(results);
  } catch (err) {
    console.error('GET /api/search error:', err);
    res.status(500).json({ error: 'Failed to search places.' });
  }
});

// Serve built frontend bundle when `dist/` is present
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req: Request, res: Response, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/data/')) {
      next();
      return;
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

const PORT = Number.parseInt(process.env.PORT ?? '3001', 10) || 3001;

app.listen(PORT, () => {
  console.log(`Toronto in Clay server listening on http://localhost:${PORT}`);
});
