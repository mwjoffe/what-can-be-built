import type {
  Citation,
  DraftMtsaFacts,
  LookupResult,
  NeighbourhoodSummary,
  ZbaAmendment,
} from '../src/types/civic.ts';
import {
  BYLAW_569_2013_URL,
  getZoneLabel,
  type ResolvedZoningResult,
} from './zoning-rules.ts';

export interface PlacardInput {
  kind: LookupResult['kind'];
  title: string;
  neighbourhood: NeighbourhoodSummary | null;
  zoning: ResolvedZoningResult | null;
  draftMtsa: DraftMtsaFacts | null;
  citations: Citation[];
  existingHeightM?: number | null;
  zbaAmendment?: ZbaAmendment | null;
  parkName?: string | null;
  isRavine?: boolean;
  waterName?: string | null;
}

const DEFAULT_URLS = {
  zoning: 'https://open.toronto.ca/dataset/zoning-by-law/',
  bylaw: BYLAW_569_2013_URL,
  mtsa: 'https://open.toronto.ca/dataset/minister-approved-major-transit-station-areas/',
  neighbourhoods: 'https://open.toronto.ca/dataset/neighbourhoods/',
  massing: 'https://open.toronto.ca/dataset/3d-massing/',
  greenSpaces: 'https://open.toronto.ca/dataset/green-spaces/',
  ravines:
    'https://open.toronto.ca/dataset/ravine-natural-feature-protection-area/',
  waterbodies:
    'https://open.toronto.ca/dataset/topographic-mapping-waterbodies-and-rivers/',
};

function normalizeDate(raw: string | null | undefined): string {
  if (!raw) return '2026-12';
  const match = raw.match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : raw.slice(0, 10);
}

/**
 * Find an existing citation by matching dataset name / URL keyword,
 * or append a real open.toronto.ca / By-law 569-2013 fallback entry if absent.
 */
function ensureCitation(
  list: Citation[],
  matchFn: (c: Citation) => boolean,
  fallback: Omit<Citation, 'id'>
): number {
  const existing = list.find(matchFn);
  if (existing) return existing.id;
  const nextId =
    list.length > 0 ? Math.max(...list.map((c) => c.id)) + 1 : 1;
  list.push({
    id: nextId,
    label: fallback.label,
    url: fallback.url,
    datasetName: fallback.datasetName,
    lastUpdated: normalizeDate(fallback.lastUpdated),
  });
  return nextId;
}

/**
 * Re-index citations cleanly to contiguous 1..N IDs and return a copy
 * paired with helper lookup indices for inline `[n]` markers.
 */
function cloneCitations(raw: Citation[]): Citation[] {
  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const c of raw) {
    const key = c.url.trim().toLowerCase().replace(/\/+$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: out.length + 1,
      label: c.label,
      url: c.url,
      datasetName: c.datasetName,
      lastUpdated: normalizeDate(c.lastUpdated),
    });
  }
  return out;
}

/**
 * Keep only citations actually referenced in the text and re-index markers
 * contiguously as [1], [2], [3] so there are never skipped or orphan rows.
 */
function compactCitations(
  text: string,
  citations: Citation[]
): { text: string; citations: Citation[] } {
  const byOldId = new Map<number, Citation>();
  for (const c of citations) byOldId.set(c.id, c);

  const oldToNew = new Map<number, number>();
  const compacted: Citation[] = [];

  const updatedText = text.replace(/\[(\d+)\]/g, (full, numStr: string) => {
    const oldId = Number.parseInt(numStr, 10);
    const citation = byOldId.get(oldId);
    if (!citation) return full;
    let newId = oldToNew.get(oldId);
    if (newId === undefined) {
      newId = compacted.length + 1;
      oldToNew.set(oldId, newId);
      compacted.push({ ...citation, id: newId });
    }
    return `[${newId}]`;
  });

  return { text: updatedText, citations: compacted };
}

function toEditorialTitleCase(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return trimmed;
  // Only convert ALL-CAPS strings so mixed-case official names stay untouched.
  const letters = trimmed.replace(/[^A-Za-z]/g, '');
  if (!letters || letters !== letters.toUpperCase()) return trimmed;
  const minor = new Set(['of', 'and', 'the', 'in', 'on', 'at', 'by', 'for']);
  return trimmed
    .toLowerCase()
    .split(/\s+/)
    .map((word, idx) => {
      if (idx > 0 && minor.has(word)) return word;
      return word.replace(/(^|[-/(])([a-z])/g, (_, p: string, ch: string) => p + ch.toUpperCase());
    })
    .join(' ');
}

function formatExceptionCode(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d/.test(trimmed)) return `x${trimmed}`;
  return trimmed;
}

function formatNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

function buildParcelPlacard(
  input: PlacardInput,
  citations: Citation[]
): string {
  const zoning = input.zoning;
  const draftMtsa = input.draftMtsa;
  const neighbourhoodName = input.neighbourhood?.name;

  const zoningCiteId = ensureCitation(
    citations,
    (c) =>
      c.url.includes('zoning-by-law') ||
      c.datasetName.toLowerCase().includes('zoning'),
    {
      label: 'City of Toronto Zoning By-law 569-2013',
      url: DEFAULT_URLS.zoning,
      datasetName: 'Zoning By-law',
      lastUpdated: '2026-11-23',
    }
  );

  const mtsaCiteId = ensureCitation(
    citations,
    (c) =>
      c.url.includes('major-transit-station-areas') ||
      c.url.includes('transit-oriented-communities') ||
      c.datasetName.toLowerCase().includes('transit station') ||
      c.datasetName.toLowerCase().includes('mtsa'),
    {
      label: 'Minister-Approved Major Transit Station Areas',
      url: DEFAULT_URLS.mtsa,
      datasetName: 'Minister-Approved Major Transit Station Areas',
      lastUpdated: '2026-02-03',
    }
  );

  const sentences: string[] = [];

  // Sentence 1: Location & designation
  const locationClause = neighbourhoodName
    ? `This parcel in ${neighbourhoodName}`
    : 'This parcel';

  if (zoning?.facts.zoneCode) {
    const label = zoning.facts.zoneLabel;
    const code = zoning.facts.zoneCode;
    const section = zoning.bylawChapter
      ? `, ${zoning.bylawChapter}`
      : '';
    sentences.push(
      `${locationClause} is zoned ${label} (${code}) under City of Toronto Zoning By-law 569-2013${section} [${zoningCiteId}].`
    );
  } else {
    sentences.push(
      `${locationClause} falls outside the mapped Zoning By-law 569-2013 polygons and may remain subject to a former municipal zoning by-law or site-specific instrument [${zoningCiteId}].`
    );
  }

  // Sentence 2: In-force numeric envelope with explicit provenance
  if (zoning?.facts.zoneCode) {
    const parts: string[] = [];
    if (zoning.facts.maxHeightM !== null) {
      const h = formatNumber(zoning.facts.maxHeightM);
      const storeyClause =
        zoning.facts.maxStoreys !== null
          ? ` (approximately ${zoning.facts.maxStoreys} ${zoning.facts.maxStoreys === 1 ? 'storey' : 'storeys'})`
          : '';
      if (zoning.provenance.heightSource === 'overlay') {
        if (zoning.facts.exceptionNumber) {
          parts.push(`a base mapped height of ${h} m${storeyClause}`);
        } else {
          parts.push(`a maximum height of ${h} m${storeyClause}`);
        }
      } else {
        parts.push(
          `a general zone baseline of ${h} m${storeyClause} (no parcel height overlay mapped)`
        );
      }
    }
    if (zoning.facts.fsiTotal !== null) {
      parts.push(`a floor space index of ${formatNumber(zoning.facts.fsiTotal)}`);
    }
    if (zoning.facts.maxCoveragePct !== null) {
      const covLabel =
        zoning.provenance.coverageSource === 'overlay'
          ? `maximum lot coverage of ${zoning.facts.maxCoveragePct}%`
          : `baseline lot coverage of ${zoning.facts.maxCoveragePct}%`;
      parts.push(covLabel);
    }

    if (parts.length > 0) {
      const joined =
        parts.length === 1
          ? parts[0]
          : parts.length === 2
            ? `${parts[0]} and ${parts[1]}`
            : `${parts[0]}, ${parts[1]}, and ${parts[2]}`;
      const exceptionClause = zoning.facts.exceptionNumber
        ? `; site-specific exception ${formatExceptionCode(zoning.facts.exceptionNumber)} may modify these limits`
        : '';
      if (
        input.zbaAmendment &&
        zoning.facts.maxHeightM !== null &&
        input.zbaAmendment.heightM !== null &&
        input.zbaAmendment.heightM > zoning.facts.maxHeightM + 1.5
      ) {
        sentences.push(
          `The older base zoning overlay still lists ${joined}${exceptionClause}, which is lower than the site-specific amendment below.`
        );
      } else {
        sentences.push(`In-force rules permit ${joined}${exceptionClause}.`);
      }
      if (
        typeof input.existingHeightM === 'number' &&
        zoning.facts.maxHeightM !== null &&
        input.existingHeightM > zoning.facts.maxHeightM + 1.5
      ) {
        sentences.push(
          `The existing 2026 building (${formatNumber(Math.round(input.existingHeightM))} m) exceeds this base overlay (${formatNumber(zoning.facts.maxHeightM)} m), indicating a legal non-conforming form, site-specific exception, or Council/OLT zoning amendment not yet reflected in the City's base GIS map.`
        );
      }
    } else if (zoning.isNonDevelopable) {
      sentences.push(
        `This designation restricts general residential and commercial development to infrastructure or utility uses${zoning.facts.exceptionNumber ? ` under exception ${formatExceptionCode(zoning.facts.exceptionNumber)}` : ''}.`
      );
    } else {
      sentences.push(
        'No explicit height or lot-coverage overlay is recorded in this dataset; development limits depend on the governing zone text and any site-specific exceptions.'
      );
    }
  }

  // Sentence 2b: Site-specific Zoning By-law Amendment (OZ) from Development Applications
  if (input.zbaAmendment) {
    const zba = input.zbaAmendment;
    const zbaCiteId = ensureCitation(
      citations,
      (c) =>
        c.url.includes('development-applications') ||
        c.url.includes('app.toronto.ca/AIC'),
      {
        label: `Development Application ${zba.applicationNumber}`,
        url: zba.url || 'https://open.toronto.ca/dataset/development-applications/',
        datasetName: 'Development Applications (OZ)',
        lastUpdated: '2026-12-22',
      }
    );
    const htParts: string[] = [];
    if (zba.storeys !== null) htParts.push(`${zba.storeys} storeys`);
    if (zba.heightM !== null) {
      htParts.push(
        zba.heightExplicit
          ? `${formatNumber(zba.heightM)} m`
          : `~${formatNumber(zba.heightM)} m`
      );
    }
    const statusLabel =
      zba.statusGroup === 'approved'
        ? zba.status
        : zba.statusGroup === 'closed'
          ? 'closed (check final by-law status)'
          : zba.status.toLowerCase();
    sentences.push(
      `A nearby Zoning By-law Amendment file (${zba.applicationNumber} at ${zba.address}, ${zba.dateSubmitted}) records a ${htParts.join(' / ')} proposal — status: ${statusLabel} [${zbaCiteId}].`
    );
  }

  // Sentence 3: In-force vs Draft Dec 2026 MTSA / PMTSA transit-area rules
  if (draftMtsa?.inMtsa && draftMtsa.stationName) {
    const rawType = draftMtsa.mtsaType || 'MTSA';
    const typeLabel = /protected/i.test(rawType)
      ? 'PMTSA'
      : /major transit station area/i.test(rawType)
        ? 'MTSA'
        : rawType;
    const stationClean = draftMtsa.stationName.replace(/\s+(MTSA|PMTSA)$/i, '');
    const lineClause = draftMtsa.transitLine
      ? ` on ${draftMtsa.transitLine}`
      : '';
    const hasDraftHeight =
      draftMtsa.draftMaxHeightM !== null &&
      zoning?.facts.maxHeightM !== null &&
      draftMtsa.draftMaxHeightM > (zoning?.facts.maxHeightM ?? 0);

    if (draftMtsa.draftMinFsi !== null && hasDraftHeight && draftMtsa.draftMaxHeightM !== null) {
      sentences.push(
        `Within the ${stationClean} ${typeLabel} walkshed${lineClause}, draft transit-area policy sets a minimum density target of ${formatNumber(draftMtsa.draftMinFsi)} FSI and an envelope up to approximately ${formatNumber(draftMtsa.draftMaxHeightM)} m [${mtsaCiteId}].`
      );
    } else if (draftMtsa.draftMinFsi !== null) {
      const cat = (zoning?.facts.zoneCategory || '').toUpperCase();
      if (['R', 'RD', 'RS', 'RT', 'RM'].includes(cat)) {
        sentences.push(
          `Although this lot sits inside the ${stationClean} ${typeLabel} walkshed${lineClause} (area-wide ${formatNumber(draftMtsa.draftMinFsi)} FSI target), low-rise Residential (${cat}) Neighbourhoods do not receive automatic tower heights; intensification is focused along Mixed Use corridors and station cores [${mtsaCiteId}].`
        );
      } else if (['E', 'EL', 'EH', 'EO'].includes(cat)) {
        sentences.push(
          `Although this lot sits inside the ${stationClean} ${typeLabel} walkshed${lineClause} (area-wide ${formatNumber(draftMtsa.draftMinFsi)} FSI target), Employment (${cat}) lands restrict residential intensification without an Official Plan conversion [${mtsaCiteId}].`
        );
      } else {
        sentences.push(
          `Within the ${stationClean} ${typeLabel} walkshed${lineClause}, draft transit-area policy establishes an area-wide minimum density target of ${formatNumber(draftMtsa.draftMinFsi)} FSI [${mtsaCiteId}].`
        );
      }
    } else if (hasDraftHeight && draftMtsa.draftMaxHeightM !== null) {
      sentences.push(
        `Within the ${stationClean} ${typeLabel} walkshed${lineClause}, draft transit-area policy contemplates an envelope up to approximately ${formatNumber(draftMtsa.draftMaxHeightM)} m [${mtsaCiteId}].`
      );
    } else {
      sentences.push(
        `The parcel falls within the ${stationClean} ${typeLabel} transit-area walkshed${lineClause} [${mtsaCiteId}].`
      );
    }
  } else {
    sentences.push(
      `The site lies outside Toronto’s delineated Major Transit Station Area walksheds, so current By-law 569-2013 standards remain the primary density framework [${mtsaCiteId}].`
    );
  }

  // Sentence 4: Existing massing context or quiet caveat
  if (
    typeof input.existingHeightM === 'number' &&
    Number.isFinite(input.existingHeightM) &&
    input.existingHeightM >= 3
  ) {
    const massingCiteId = ensureCitation(
      citations,
      (c) =>
        c.url.includes('3d-massing') ||
        c.datasetName.toLowerCase().includes('massing'),
      {
        label: 'City of Toronto 3D Massing (2026)',
        url: DEFAULT_URLS.massing,
        datasetName: '3D Massing',
        lastUpdated: '2026-12-09',
      }
    );
    sentences.push(
      `The existing structure in Toronto’s 2026 3D massing model stands at approximately ${formatNumber(input.existingHeightM)} m [${massingCiteId}].`
    );
  } else if (draftMtsa?.inMtsa) {
    sentences.push(
      'Minister-approved transit-area delineations set minimum density floors rather than as-of-right permits; approvals remain subject to zoning amendments, lot geometry, and angular-plane review.'
    );
  } else {
    sentences.push(
      'Lot dimensions, setbacks, heritage listings, and site-specific exceptions should be confirmed through the City’s official zoning map prior to any application.'
    );
  }

  return sentences.slice(0, 4).join(' ');
}

function buildNeighbourhoodPlacard(
  input: PlacardInput,
  citations: Citation[]
): string {
  const n = input.neighbourhood;
  const nCiteId = ensureCitation(
    citations,
    (c) =>
      c.url.includes('/neighbourhoods') ||
      c.datasetName.toLowerCase().includes('neighbourhood'),
    {
      label: 'City of Toronto Neighbourhoods (158)',
      url: DEFAULT_URLS.neighbourhoods,
      datasetName: 'Neighbourhoods',
      lastUpdated: '2026-12-17',
    }
  );
  const zCiteId = ensureCitation(
    citations,
    (c) =>
      c.url.includes('zoning-by-law') ||
      c.datasetName.toLowerCase().includes('zoning'),
    {
      label: 'City of Toronto Zoning By-law 569-2013',
      url: DEFAULT_URLS.zoning,
      datasetName: 'Zoning By-law',
      lastUpdated: '2026-11-23',
    }
  );
  const mCiteId = ensureCitation(
    citations,
    (c) =>
      c.url.includes('major-transit-station-areas') ||
      c.url.includes('transit-oriented-communities') ||
      c.datasetName.toLowerCase().includes('transit station'),
    {
      label: 'Minister-Approved Major Transit Station Areas',
      url: DEFAULT_URLS.mtsa,
      datasetName: 'Minister-Approved Major Transit Station Areas',
      lastUpdated: '2026-02-03',
    }
  );

  const name = n?.name ?? input.title;
  const areaLabel = n?.areaCode ? ` (Area ${n.areaCode})` : '';

  const sentences: string[] = [];
  sentences.push(
    `${name}${areaLabel} is one of Toronto’s 158 official municipal neighbourhoods [${nCiteId}].`
  );

  const dominantZones = n?.dominantZones ?? [];
  if (dominantZones.length > 0) {
    const readable = dominantZones
      .slice(0, 3)
      .map((code) => `${getZoneLabel(code)} (${code})`);
    const listText =
      readable.length === 1
        ? readable[0]
        : readable.length === 2
          ? `${readable[0]} and ${readable[1]}`
          : `${readable[0]}, ${readable[1]}, and ${readable[2]}`;
    sentences.push(
      `Under Zoning By-law 569-2013, the neighbourhood is characterized primarily by ${listText} designations [${zCiteId}].`
    );
  } else {
    sentences.push(
      `Zoning By-law 569-2013 establishes parcel-by-parcel height, coverage, and land-use controls across this area [${zCiteId}].`
    );
  }

  const stations = n?.mtsaStations ?? [];
  if (stations.length > 0) {
    const listed = stations.slice(0, 3).join(', ');
    const more = stations.length > 3 ? `, and ${stations.length - 3} more` : '';
    sentences.push(
      `Portions of the neighbourhood fall within delineated Major Transit Station Area walksheds served by ${listed}${more} [${mCiteId}].`
    );
  } else {
    sentences.push(
      `No delineated Major Transit Station Area walkshed covers this neighbourhood, keeping in-force By-law 569-2013 zoning as the primary framework [${mCiteId}].`
    );
  }

  sentences.push(
    'Select any parcel on the map to inspect its specific height limit, coverage standard, and transit-area envelope comparison.'
  );

  return sentences.join(' ');
}

function buildParkPlacard(
  input: PlacardInput,
  citations: Citation[]
): string {
  const parkCiteId = input.isRavine
    ? ensureCitation(
        citations,
        (c) =>
          c.url.includes('ravine') ||
          c.datasetName.toLowerCase().includes('ravine'),
        {
          label: 'Ravine & Natural Feature Protection Area',
          url: DEFAULT_URLS.ravines,
          datasetName: 'Ravine & Natural Feature Protection area',
          lastUpdated: '2019-07-23',
        }
      )
    : ensureCitation(
        citations,
        (c) =>
          c.url.includes('green-spaces') ||
          c.datasetName.toLowerCase().includes('green'),
        {
          label: 'City of Toronto Green Spaces',
          url: DEFAULT_URLS.greenSpaces,
          datasetName: 'Green Spaces',
          lastUpdated: '2026-12-17',
        }
      );

  const zCiteId = ensureCitation(
    citations,
    (c) =>
      c.url.includes('zoning-by-law') ||
      c.datasetName.toLowerCase().includes('zoning'),
    {
      label: 'City of Toronto Zoning By-law 569-2013',
      url: DEFAULT_URLS.zoning,
      datasetName: 'Zoning By-law',
      lastUpdated: '2026-11-23',
    }
  );

  const rawLabel = input.parkName?.trim() || input.title || 'This green space';
  const label = toEditorialTitleCase(rawLabel);
  const neighbourhoodClause = input.neighbourhood?.name
    ? ` in ${input.neighbourhood.name}`
    : '';
  const zoneNote = input.zoning?.facts.zoneCode
    ? `${input.zoning.facts.zoneLabel} (${input.zoning.facts.zoneCode})`
    : input.isRavine
      ? 'Ravine and Natural Feature Protection'
      : 'Open Space / Parkland';

  const sentences: string[] = [
    `${label}${neighbourhoodClause} is mapped as protected ${zoneNote} land [${parkCiteId}].`,
    `No general residential or commercial development is permitted here under City of Toronto Zoning By-law 569-2013 and applicable natural heritage protections [${zCiteId}].`,
  ];

  if (input.draftMtsa?.inMtsa && input.draftMtsa.stationName) {
    const mCiteId = ensureCitation(
      citations,
      (c) =>
        c.url.includes('major-transit-station-areas') ||
        c.url.includes('transit-oriented-communities'),
      {
        label: 'Minister-Approved Major Transit Station Areas',
        url: DEFAULT_URLS.mtsa,
        datasetName: 'Minister-Approved Major Transit Station Areas',
        lastUpdated: '2026-02-03',
      }
    );
    sentences.push(
      `Although this site overlaps the ${input.draftMtsa.stationName} transit-area walkshed, open space and ravine protections supersede transit-area density targets [${mCiteId}].`
    );
  } else {
    sentences.push(
      'Permitted activity is generally restricted to ecological conservation, trails, passive recreation, and public parkland stewardship.'
    );
  }

  return sentences.slice(0, 4).join(' ');
}

function buildWaterPlacard(
  input: PlacardInput,
  citations: Citation[]
): string {
  const wCiteId = ensureCitation(
    citations,
    (c) =>
      c.url.includes('waterbodies') ||
      c.datasetName.toLowerCase().includes('water'),
    {
      label: 'Topographic Mapping – Waterbodies & Rivers',
      url: DEFAULT_URLS.waterbodies,
      datasetName: 'Topographic Mapping – Waterbodies & Rivers',
      lastUpdated: '2026-09-22',
    }
  );
  const zCiteId = ensureCitation(
    citations,
    (c) =>
      c.url.includes('zoning-by-law') ||
      c.datasetName.toLowerCase().includes('zoning'),
    {
      label: 'City of Toronto Zoning By-law 569-2013',
      url: DEFAULT_URLS.zoning,
      datasetName: 'Zoning By-law',
      lastUpdated: '2026-11-23',
    }
  );

  const waterName = input.waterName?.trim() || 'Lake Ontario';
  return [
    `This point lies within the mapped waterbody boundary of ${waterName} [${wCiteId}].`,
    `Municipal land-development standards under City of Toronto Zoning By-law 569-2013 do not apply to open water [${zCiteId}].`,
    'Adjacent shoreline parcels and harbourfront lands carry separate waterfront zoning, park, and conservation designations on shore.',
  ].join(' ');
}

function buildOutsideTorontoPlacard(citations: Citation[]): string {
  const nCiteId = ensureCitation(
    citations,
    (c) =>
      c.url.includes('/neighbourhoods') ||
      c.datasetName.toLowerCase().includes('neighbourhood'),
    {
      label: 'City of Toronto Neighbourhoods Boundary',
      url: DEFAULT_URLS.neighbourhoods,
      datasetName: 'Neighbourhoods',
      lastUpdated: '2026-12-17',
    }
  );

  return [
    `This location lies outside the City of Toronto municipal boundary [${nCiteId}].`,
    'City of Toronto Zoning By-law 569-2013 and Toronto’s Major Transit Station Area delineations do not apply here.',
    'Planning permissions, permitted heights, and official plan policies are governed by the adjacent municipality and regional authority.',
  ].join(' ');
}

function hasInventedNumbers(candidate: string, baseline: string): boolean {
  const extract = (text: string) => {
    const withoutFootnotes = text.replace(/\[\d+\]/g, '');
    return new Set(withoutFootnotes.match(/\b\d+(?:\.\d+)?\b/g) ?? []);
  };
  const baseNums = extract(baseline);
  for (const num of extract(candidate)) {
    if (!baseNums.has(num)) return true;
  }
  return false;
}

function hasEmoji(text: string): boolean {
  return /\p{Extended_Pictographic}/u.test(text);
}

function preservesFootnotes(candidate: string, baseline: string): boolean {
  const markers = baseline.match(/\[\d+\]/g) ?? [];
  return markers.every((m) => candidate.includes(m));
}

async function tryRefineWithLlm(
  deterministicText: string
): Promise<string | null> {
  const env = typeof process !== 'undefined' ? process.env : undefined;
  const geminiKey = env?.GEMINI_API_KEY?.trim();
  const openaiKey = env?.OPENAI_API_KEY?.trim();
  if (!geminiKey && !openaiKey) return null;

  const systemPrompt =
    'You are an architectural museum curator writing a wall placard. Polish the provided text into 3 to 4 calm, authoritative plain-English sentences. Preserve EVERY number and EVERY bracketed footnote marker ([1], [2], etc.) verbatim. Do NOT add any new numbers, claims, URLs, emojis, exclamation marks, or conversational filler. Output only the placard paragraph.';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);

  try {
    let raw: string | null = null;

    if (geminiKey) {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [{ text: `${systemPrompt}\n\nTEXT:\n${deterministicText}` }],
              },
            ],
            generationConfig: { temperature: 0.1, maxOutputTokens: 260 },
          }),
        }
      );
      if (!resp.ok) return null;
      const json = (await resp.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      raw = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? null;
    } else if (openaiKey) {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.1,
          max_tokens: 260,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: deterministicText },
          ],
        }),
      });
      if (!resp.ok) return null;
      const json = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      raw = json.choices?.[0]?.message?.content?.trim() ?? null;
    }

    if (!raw) return null;
    if (raw.length < 80 || raw.length > 900) return null;
    if (raw.includes('!') || hasEmoji(raw)) return null;
    if (!preservesFootnotes(raw, deterministicText)) return null;
    if (hasInventedNumbers(raw, deterministicText)) return null;

    return raw.replace(/\s+/g, ' ').trim();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export interface GeneratedPlacard {
  text: string;
  citations: Citation[];
}

/**
 * Generates calm 3–4 sentence museum-placard prose strictly grounded in
 * deterministic facts, with exact inline footnote markers matching `citations`.
 */
export async function generatePlacard(
  input: PlacardInput
): Promise<GeneratedPlacard> {
  const citations = cloneCitations(input.citations);
  let text: string;

  switch (input.kind) {
    case 'neighbourhood':
      text = buildNeighbourhoodPlacard(input, citations);
      break;
    case 'park':
      text = buildParkPlacard(input, citations);
      break;
    case 'water':
      text = buildWaterPlacard(input, citations);
      break;
    case 'outside_toronto':
      text = buildOutsideTorontoPlacard(citations);
      break;
    case 'parcel':
    default:
      text = buildParcelPlacard(input, citations);
      break;
  }

  const compacted = compactCitations(text, citations);

  // Optional LLM polish ONLY when an API key is configured; zero-latency
  // deterministic output is always the default and fallback.
  const refined = await tryRefineWithLlm(compacted.text);
  return {
    text: refined ?? compacted.text,
    citations: compacted.citations,
  };
}
