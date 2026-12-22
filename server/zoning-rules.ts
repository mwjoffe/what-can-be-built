import type {
  DraftMtsaFacts,
  EnvelopeGeometry,
  ZoningFacts,
} from '../src/types/civic.ts';

export const BYLAW_569_2013_URL =
  'https://www.toronto.ca/city-government/planning-development/zoning-by-law-preliminary-zoning-reviews/zoning-by-law-569-2013-2/';

export type ValueSource = 'overlay' | 'zone_standard' | 'derived' | 'none';

export interface ZoneDefinition {
  code: string;
  label: string;
  family:
    | 'residential'
    | 'residential_apartment'
    | 'commercial_residential'
    | 'commercial'
    | 'employment'
    | 'institutional'
    | 'open_space'
    | 'utility';
  bylawChapter: string;
  defaultMaxHeightM: number | null;
  defaultMaxStoreys: number | null;
  defaultMaxCoveragePct: number | null;
  groundFloorHeightM: number;
  typicalFloorHeightM: number;
  isOpenSpace: boolean;
  isNonDevelopable: boolean;
  standardNote: string;
}

/**
 * Deterministic Toronto Zoning By-law 569-2013 zone catalogue.
 * Defaults reflect general baseline standards where explicit height or
 * lot-coverage overlays are absent; overlay values always take precedence.
 */
export const ZONE_DEFINITIONS: Record<string, ZoneDefinition> = {
  RD: {
    code: 'RD',
    label: 'Residential Detached',
    family: 'residential',
    bylawChapter: 'Chapter 10.20',
    defaultMaxHeightM: 10,
    defaultMaxStoreys: 3,
    defaultMaxCoveragePct: 35,
    groundFloorHeightM: 3.3,
    typicalFloorHeightM: 3.2,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'General By-law 569-2013 RD baseline permits detached houses up to 10.0 m unless an overlay specifies otherwise.',
  },
  RS: {
    code: 'RS',
    label: 'Residential Semi-Detached',
    family: 'residential',
    bylawChapter: 'Chapter 10.40',
    defaultMaxHeightM: 10,
    defaultMaxStoreys: 3,
    defaultMaxCoveragePct: 35,
    groundFloorHeightM: 3.3,
    typicalFloorHeightM: 3.2,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'General By-law 569-2013 RS baseline permits detached and semi-detached houses up to 10.0 m unless an overlay specifies otherwise.',
  },
  RT: {
    code: 'RT',
    label: 'Residential Townhouse',
    family: 'residential',
    bylawChapter: 'Chapter 10.60',
    defaultMaxHeightM: 10,
    defaultMaxStoreys: 3,
    defaultMaxCoveragePct: 45,
    groundFloorHeightM: 3.3,
    typicalFloorHeightM: 3.2,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'General By-law 569-2013 RT baseline permits townhouse forms up to 10.0 m unless an overlay specifies otherwise.',
  },
  RM: {
    code: 'RM',
    label: 'Residential Multiple',
    family: 'residential',
    bylawChapter: 'Chapter 10.80',
    defaultMaxHeightM: 10,
    defaultMaxStoreys: 3,
    defaultMaxCoveragePct: 45,
    groundFloorHeightM: 3.3,
    typicalFloorHeightM: 3.2,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'General By-law 569-2013 RM baseline permits low-rise multi-unit dwellings up to 10.0 m unless an overlay specifies otherwise.',
  },
  R: {
    code: 'R',
    label: 'Residential',
    family: 'residential',
    bylawChapter: 'Chapter 10.10',
    defaultMaxHeightM: 10,
    defaultMaxStoreys: 3,
    defaultMaxCoveragePct: 35,
    groundFloorHeightM: 3.3,
    typicalFloorHeightM: 3.2,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'General By-law 569-2013 R baseline permits low-rise residential buildings up to 10.0 m unless an overlay specifies otherwise.',
  },
  RA: {
    code: 'RA',
    label: 'Residential Apartment',
    family: 'residential_apartment',
    bylawChapter: 'Chapter 15.10',
    defaultMaxHeightM: 24,
    defaultMaxStoreys: 8,
    defaultMaxCoveragePct: 45,
    groundFloorHeightM: 3.8,
    typicalFloorHeightM: 3.0,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'RA zones permit apartment buildings; where no height overlay is recorded, a conservative 24.0 m baseline is shown.',
  },
  RAC: {
    code: 'RAC',
    label: 'Residential Apartment Commercial',
    family: 'residential_apartment',
    bylawChapter: 'Chapter 15.20',
    defaultMaxHeightM: 24,
    defaultMaxStoreys: 8,
    defaultMaxCoveragePct: 45,
    groundFloorHeightM: 4.5,
    typicalFloorHeightM: 3.0,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'RAC zones permit apartment buildings with limited ground-floor commercial uses.',
  },
  CR: {
    code: 'CR',
    label: 'Commercial Residential',
    family: 'commercial_residential',
    bylawChapter: 'Chapter 40.10',
    defaultMaxHeightM: 14,
    defaultMaxStoreys: 4,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 4.5,
    typicalFloorHeightM: 3.2,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'CR zones permit mixed-use commercial and residential buildings governed by development standard sets and angular-plane rules.',
  },
  CL: {
    code: 'CL',
    label: 'Commercial Local',
    family: 'commercial',
    bylawChapter: 'Chapter 30.20',
    defaultMaxHeightM: 12,
    defaultMaxStoreys: 3,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 4.5,
    typicalFloorHeightM: 3.5,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'CL zones permit local retail and service uses at a low-rise neighbourhood scale.',
  },
  C: {
    code: 'C',
    label: 'Commercial',
    family: 'commercial',
    bylawChapter: 'Chapter 30.10',
    defaultMaxHeightM: 12,
    defaultMaxStoreys: 3,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 4.5,
    typicalFloorHeightM: 3.5,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote: 'C zones permit general commercial uses.',
  },
  CRE: {
    code: 'CRE',
    label: 'Commercial Residential Employment',
    family: 'commercial_residential',
    bylawChapter: 'Chapter 50.10',
    defaultMaxHeightM: 14,
    defaultMaxStoreys: 4,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 4.5,
    typicalFloorHeightM: 3.2,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'CRE zones permit a mix of commercial, residential, and compatible employment uses.',
  },
  EL: {
    code: 'EL',
    label: 'Employment Light Industrial',
    family: 'employment',
    bylawChapter: 'Chapter 60.10',
    defaultMaxHeightM: 15,
    defaultMaxStoreys: 3,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 5.0,
    typicalFloorHeightM: 4.2,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'EL zones reserve lands for light industrial, warehousing, and compatible employment uses.',
  },
  E: {
    code: 'E',
    label: 'Employment Industrial',
    family: 'employment',
    bylawChapter: 'Chapter 60.20',
    defaultMaxHeightM: 15,
    defaultMaxStoreys: 3,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 5.0,
    typicalFloorHeightM: 4.2,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'E zones reserve lands for manufacturing, logistics, and employment uses; residential uses are generally not permitted.',
  },
  EH: {
    code: 'EH',
    label: 'Employment Heavy Industrial',
    family: 'employment',
    bylawChapter: 'Chapter 60.30',
    defaultMaxHeightM: 18,
    defaultMaxStoreys: 4,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 5.0,
    typicalFloorHeightM: 4.2,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'EH zones accommodate heavier industrial and manufacturing operations.',
  },
  EO: {
    code: 'EO',
    label: 'Employment Industrial Office',
    family: 'employment',
    bylawChapter: 'Chapter 60.40',
    defaultMaxHeightM: 18,
    defaultMaxStoreys: 4,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 4.5,
    typicalFloorHeightM: 3.8,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'EO zones permit office, business park, and light industrial employment uses.',
  },
  I: {
    code: 'I',
    label: 'Institutional General',
    family: 'institutional',
    bylawChapter: 'Chapter 80.10',
    defaultMaxHeightM: 14,
    defaultMaxStoreys: 4,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 4.2,
    typicalFloorHeightM: 3.4,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'I zones accommodate civic, community, and institutional facilities.',
  },
  IH: {
    code: 'IH',
    label: 'Institutional Hospital',
    family: 'institutional',
    bylawChapter: 'Chapter 80.20',
    defaultMaxHeightM: 20,
    defaultMaxStoreys: 5,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 4.5,
    typicalFloorHeightM: 3.8,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote: 'IH zones accommodate hospital and health-care facilities.',
  },
  IE: {
    code: 'IE',
    label: 'Institutional Education',
    family: 'institutional',
    bylawChapter: 'Chapter 80.30',
    defaultMaxHeightM: 16,
    defaultMaxStoreys: 4,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 4.2,
    typicalFloorHeightM: 3.6,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote:
      'IE zones accommodate post-secondary and educational campuses.',
  },
  IS: {
    code: 'IS',
    label: 'Institutional School',
    family: 'institutional',
    bylawChapter: 'Chapter 80.40',
    defaultMaxHeightM: 12,
    defaultMaxStoreys: 3,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 4.0,
    typicalFloorHeightM: 3.6,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote: 'IS zones accommodate elementary and secondary schools.',
  },
  IPW: {
    code: 'IPW',
    label: 'Institutional Place of Worship',
    family: 'institutional',
    bylawChapter: 'Chapter 80.50',
    defaultMaxHeightM: 14,
    defaultMaxStoreys: 3,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 4.2,
    typicalFloorHeightM: 3.4,
    isOpenSpace: false,
    isNonDevelopable: false,
    standardNote: 'IPW zones accommodate places of worship and accessory uses.',
  },
  O: {
    code: 'O',
    label: 'Open Space',
    family: 'open_space',
    bylawChapter: 'Chapter 90.10',
    defaultMaxHeightM: null,
    defaultMaxStoreys: null,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 3.5,
    typicalFloorHeightM: 3.2,
    isOpenSpace: true,
    isNonDevelopable: true,
    standardNote:
      'Open Space zones protect parks and public lands; general residential and commercial development is not permitted.',
  },
  ON: {
    code: 'ON',
    label: 'Open Space – Natural',
    family: 'open_space',
    bylawChapter: 'Chapter 90.20',
    defaultMaxHeightM: null,
    defaultMaxStoreys: null,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 3.5,
    typicalFloorHeightM: 3.2,
    isOpenSpace: true,
    isNonDevelopable: true,
    standardNote:
      'Open Space – Natural zones protect ravines, valleys, and natural heritage features; general development is not permitted.',
  },
  OR: {
    code: 'OR',
    label: 'Open Space – Recreation',
    family: 'open_space',
    bylawChapter: 'Chapter 90.30',
    defaultMaxHeightM: null,
    defaultMaxStoreys: null,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 3.5,
    typicalFloorHeightM: 3.2,
    isOpenSpace: true,
    isNonDevelopable: true,
    standardNote:
      'Open Space – Recreation zones restrict use to parks, trails, and public recreation facilities.',
  },
  OG: {
    code: 'OG',
    label: 'Open Space – Golf Course',
    family: 'open_space',
    bylawChapter: 'Chapter 90.40',
    defaultMaxHeightM: null,
    defaultMaxStoreys: null,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 3.5,
    typicalFloorHeightM: 3.2,
    isOpenSpace: true,
    isNonDevelopable: true,
    standardNote:
      'Open Space – Golf Course zones preserve open recreational lands.',
  },
  OM: {
    code: 'OM',
    label: 'Open Space – Marina',
    family: 'open_space',
    bylawChapter: 'Chapter 90.50',
    defaultMaxHeightM: null,
    defaultMaxStoreys: null,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 3.5,
    typicalFloorHeightM: 3.2,
    isOpenSpace: true,
    isNonDevelopable: true,
    standardNote:
      'Open Space – Marina zones accommodate waterfront marina and accessory uses.',
  },
  OC: {
    code: 'OC',
    label: 'Open Space – Cemetery',
    family: 'open_space',
    bylawChapter: 'Chapter 90.60',
    defaultMaxHeightM: null,
    defaultMaxStoreys: null,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 3.5,
    typicalFloorHeightM: 3.2,
    isOpenSpace: true,
    isNonDevelopable: true,
    standardNote: 'Open Space – Cemetery zones protect cemetery lands.',
  },
  UT: {
    code: 'UT',
    label: 'Utility and Transportation',
    family: 'utility',
    bylawChapter: 'Chapter 100.10',
    defaultMaxHeightM: null,
    defaultMaxStoreys: null,
    defaultMaxCoveragePct: null,
    groundFloorHeightM: 4.0,
    typicalFloorHeightM: 3.5,
    isOpenSpace: false,
    isNonDevelopable: true,
    standardNote:
      'Utility and Transportation zones cover rail, transit, hydro, and infrastructure corridors rather than general development lots.',
  },
};

export interface ParsedZoneCode {
  zoneCode: string | null;
  zoneCategory: string | null;
  definition: ZoneDefinition | null;
  fsiTotal: number | null;
  fsiCommercial: number | null;
  fsiResidential: number | null;
  exceptionNumber: string | null;
  developmentStandardSet: string | null;
}

export interface RawZoningInput {
  zoneCode?: string | null;
  zoneCategory?: string | null;
  maxHeightM?: number | null;
  maxStoreys?: number | null;
  maxCoveragePct?: number | null;
  fsiTotal?: number | null;
  fsiCommercial?: number | null;
  fsiResidential?: number | null;
  exceptionNumber?: string | null;
  bylawSection?: string | null;
}

export interface ZoningProvenance {
  heightSource: ValueSource;
  storeysSource: ValueSource;
  coverageSource: ValueSource;
  fsiSource: ValueSource;
}

export interface ResolvedZoningResult {
  facts: ZoningFacts;
  provenance: ZoningProvenance;
  definition: ZoneDefinition | null;
  bylawChapter: string | null;
  bylawUrl: string;
  isOpenSpace: boolean;
  isNonDevelopable: boolean;
  developmentStandardSet: string | null;
}

export interface RawMtsaInput {
  stationName?: string | null;
  transitLine?: string | null;
  mtsaType?: string | null;
  opaNumber?: string | null;
  draftMinFsi?: number | null;
  draftMaxHeightM?: number | null;
  draftMaxStoreys?: number | null;
  effectiveStatus?: string | null;
  summaryNote?: string | null;
  walkshedRadiusM?: number | null;
}

const KNOWN_ZONE_CODES_SORTED = Object.keys(ZONE_DEFINITIONS).sort(
  (a, b) => b.length - a.length
);

function parsePositiveNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.round(value * 100) / 100;
  }
  if (typeof value === 'string') {
    const num = Number.parseFloat(value.trim());
    if (Number.isFinite(num) && num > 0) {
      return Math.round(num * 100) / 100;
    }
  }
  return null;
}

function parseNonNegativeNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.round(value * 100) / 100;
  }
  if (typeof value === 'string') {
    const num = Number.parseFloat(value.trim());
    if (Number.isFinite(num) && num >= 0) {
      return Math.round(num * 100) / 100;
    }
  }
  return null;
}

export function getZoneDefinition(
  zoneCategory: string | null | undefined
): ZoneDefinition | null {
  if (!zoneCategory) return null;
  const normalized = zoneCategory.trim().toUpperCase();
  if (ZONE_DEFINITIONS[normalized]) return ZONE_DEFINITIONS[normalized];
  const match = KNOWN_ZONE_CODES_SORTED.find((code) =>
    normalized.startsWith(code)
  );
  return match ? ZONE_DEFINITIONS[match] : null;
}

export function getZoneLabel(zoneCategory: string | null | undefined): string {
  const def = getZoneDefinition(zoneCategory);
  if (def) return def.label;
  if (zoneCategory && zoneCategory.trim()) return zoneCategory.trim();
  return 'Unclassified / Not under By-law 569-2013';
}

export function isOpenSpaceZone(
  zoneCategory: string | null | undefined
): boolean {
  const def = getZoneDefinition(zoneCategory);
  return Boolean(def?.isOpenSpace);
}

/**
 * Parse a raw Toronto Zoning By-law 569-2013 string such as:
 * - "CR 2.5 (c2.0; r2.0) SS2 (x2419)"
 * - "RD (f12.0; a370) (x142)"
 * - "RA 2.0 (au90)"
 * - "E1.0"
 */
export function parseZoneCode(
  rawZoneCode: string | null | undefined,
  explicitCategory?: string | null
): ParsedZoneCode {
  const cleaned = rawZoneCode ? rawZoneCode.trim().replace(/\s+/g, ' ') : null;

  let zoneCategory: string | null = explicitCategory
    ? explicitCategory.trim().toUpperCase()
    : null;

  if (!zoneCategory && cleaned) {
    const leadingLetters = cleaned.match(/^([A-Za-z]+)/)?.[1]?.toUpperCase();
    if (leadingLetters) {
      zoneCategory =
        ZONE_DEFINITIONS[leadingLetters]?.code ??
        KNOWN_ZONE_CODES_SORTED.find((code) =>
          leadingLetters.startsWith(code)
        ) ??
        leadingLetters;
    }
  }

  const definition = getZoneDefinition(zoneCategory);
  if (definition) {
    zoneCategory = definition.code;
  }

  let fsiTotal: number | null = null;
  let fsiCommercial: number | null = null;
  let fsiResidential: number | null = null;
  let exceptionNumber: string | null = null;
  let developmentStandardSet: string | null = null;

  if (cleaned) {
    // Match total density right after the leading zone symbol, e.g. "CR 2.5", "E1.0", "RA 2.0"
    const totalMatch = cleaned.match(
      /^[A-Za-z]+\s*(\d+(?:\.\d+)?)(?=\s|$|\()/
    );
    if (totalMatch) {
      fsiTotal = parsePositiveNumber(totalMatch[1]);
    }

    const commMatch = cleaned.match(/(?:^|[\s(;])c(\d+(?:\.\d+)?)(?=[\s);]|$)/i);
    if (commMatch) {
      fsiCommercial = parsePositiveNumber(commMatch[1]);
    }

    const resMatch = cleaned.match(/(?:^|[\s(;])r(\d+(?:\.\d+)?)(?=[\s);]|$)/i);
    if (resMatch) {
      fsiResidential = parsePositiveNumber(resMatch[1]);
    }

    const exMatch = cleaned.match(/\(x(\d+[A-Za-z]?)\)|\bx(\d+[A-Za-z]?)\b/i);
    if (exMatch) {
      const id = exMatch[1] ?? exMatch[2];
      if (id) exceptionNumber = `x${id}`;
    }

    const ssMatch = cleaned.match(/\b(SS[123]|AU\d*)\b/i);
    if (ssMatch) {
      developmentStandardSet = ssMatch[1].toUpperCase();
    }
  }

  return {
    zoneCode: cleaned || null,
    zoneCategory,
    definition,
    fsiTotal,
    fsiCommercial,
    fsiResidential,
    exceptionNumber,
    developmentStandardSet,
  };
}

/**
 * Derive approximate storey count from building height using Toronto typologies.
 */
export function estimateStoreysFromHeight(
  heightM: number,
  zoneCategory: string | null | undefined
): number {
  if (!Number.isFinite(heightM) || heightM <= 0) return 1;
  const def = getZoneDefinition(zoneCategory);
  const groundH = def?.groundFloorHeightM ?? 3.5;
  const floorH = def?.typicalFloorHeightM ?? 3.2;

  if (heightM <= groundH + 1.5) return 1;
  return Math.max(1, Math.round(1 + (heightM - groundH) / floorH));
}

export function resolveZoningFacts(
  input: RawZoningInput | null | undefined
): ResolvedZoningResult {
  if (!input || (!input.zoneCode && !input.zoneCategory)) {
    return {
      facts: {
        zoneCode: null,
        zoneCategory: null,
        zoneLabel: 'Former By-law / Unmapped Area',
        maxHeightM: null,
        maxStoreys: null,
        maxCoveragePct: null,
        fsiTotal: null,
        fsiCommercial: null,
        fsiResidential: null,
        exceptionNumber: null,
        bylawSection: null,
      },
      provenance: {
        heightSource: 'none',
        storeysSource: 'none',
        coverageSource: 'none',
        fsiSource: 'none',
      },
      definition: null,
      bylawChapter: null,
      bylawUrl: BYLAW_569_2013_URL,
      isOpenSpace: false,
      isNonDevelopable: false,
      developmentStandardSet: null,
    };
  }

  const parsed = parseZoneCode(input.zoneCode, input.zoneCategory);
  const def = parsed.definition;

  const overlayHeight = parsePositiveNumber(input.maxHeightM);
  let maxHeightM: number | null = null;
  let heightSource: ValueSource = 'none';

  if (overlayHeight !== null) {
    maxHeightM = Math.round(overlayHeight * 10) / 10;
    heightSource = 'overlay';
  } else if (def && def.defaultMaxHeightM !== null) {
    maxHeightM = def.defaultMaxHeightM;
    heightSource = 'zone_standard';
  }

  const overlayStoreys = parsePositiveNumber(input.maxStoreys);
  let maxStoreys: number | null = null;
  let storeysSource: ValueSource = 'none';

  if (overlayStoreys !== null) {
    maxStoreys = Math.round(overlayStoreys);
    storeysSource = 'overlay';
  } else if (
    heightSource === 'zone_standard' &&
    def?.defaultMaxStoreys !== null &&
    def?.defaultMaxStoreys !== undefined
  ) {
    maxStoreys = def.defaultMaxStoreys;
    storeysSource = 'zone_standard';
  } else if (maxHeightM !== null && !def?.isNonDevelopable) {
    maxStoreys = estimateStoreysFromHeight(maxHeightM, parsed.zoneCategory);
    storeysSource = 'derived';
  }

  const overlayCoverage = parsePositiveNumber(input.maxCoveragePct);
  let maxCoveragePct: number | null = null;
  let coverageSource: ValueSource = 'none';

  if (overlayCoverage !== null && overlayCoverage <= 100) {
    maxCoveragePct = Math.round(overlayCoverage);
    coverageSource = 'overlay';
  } else if (def && def.defaultMaxCoveragePct !== null) {
    maxCoveragePct = def.defaultMaxCoveragePct;
    coverageSource = 'zone_standard';
  }

  const rawFsiTotal = parseNonNegativeNumber(input.fsiTotal);
  const fsiTotal =
    rawFsiTotal !== null && rawFsiTotal > 0 ? rawFsiTotal : parsed.fsiTotal;
  const rawFsiComm = parseNonNegativeNumber(input.fsiCommercial);
  const fsiCommercial =
    rawFsiComm !== null && rawFsiComm > 0 ? rawFsiComm : parsed.fsiCommercial;
  const rawFsiRes = parseNonNegativeNumber(input.fsiResidential);
  const fsiResidential =
    rawFsiRes !== null && rawFsiRes > 0 ? rawFsiRes : parsed.fsiResidential;

  const fsiSource: ValueSource =
    rawFsiTotal !== null && rawFsiTotal > 0
      ? 'overlay'
      : parsed.fsiTotal !== null
        ? 'derived'
        : 'none';

  const exceptionNumber =
    input.exceptionNumber?.trim() || parsed.exceptionNumber || null;

  const bylawChapter = def?.bylawChapter ?? null;
  const bylawSection =
    input.bylawSection?.trim() ||
    (bylawChapter ? `By-law 569-2013, ${bylawChapter}` : 'By-law 569-2013');

  const zoneLabel = def
    ? def.label
    : parsed.zoneCategory
      ? `Zone ${parsed.zoneCategory}`
      : 'Unclassified Zone';

  return {
    facts: {
      zoneCode: parsed.zoneCode ?? parsed.zoneCategory,
      zoneCategory: parsed.zoneCategory,
      zoneLabel,
      maxHeightM,
      maxStoreys,
      maxCoveragePct,
      fsiTotal,
      fsiCommercial,
      fsiResidential,
      exceptionNumber,
      bylawSection,
    },
    provenance: {
      heightSource,
      storeysSource,
      coverageSource,
      fsiSource,
    },
    definition: def,
    bylawChapter,
    bylawUrl: BYLAW_569_2013_URL,
    isOpenSpace: Boolean(def?.isOpenSpace),
    isNonDevelopable: Boolean(def?.isNonDevelopable),
    developmentStandardSet: parsed.developmentStandardSet,
  };
}

/**
 * Compute Draft / Minister-Approved Transit-Area (MTSA / PMTSA) rules
 * grounded strictly in the real City of Toronto dataset fields returned by
 * `data-lookup.ts`.
 */
export function buildDraftMtsaFacts(
  mtsa: RawMtsaInput | null | undefined,
  zoning: ResolvedZoningResult,
  isParkOrRavine: boolean
): DraftMtsaFacts {
  if (!mtsa || !mtsa.stationName) {
    return {
      inMtsa: false,
      stationName: null,
      transitLine: null,
      mtsaType: null,
      draftMinFsi: null,
      draftMaxHeightM: null,
      draftMaxStoreys: null,
      effectiveStatus: 'Outside MTSA walkshed',
      summaryNote:
        'Outside Toronto’s delineated Major Transit Station Area walksheds. Current By-law 569-2013 zoning remains the governing density framework.',
    };
  }

  const stationName = mtsa.stationName.trim();
  const transitLine = mtsa.transitLine?.trim() || null;
  const mtsaType = mtsa.mtsaType?.trim() || 'MTSA';
  const opaNumber = mtsa.opaNumber?.trim() || null;
  const draftMinFsi = parsePositiveNumber(mtsa.draftMinFsi);
  const explicitDraftHeight = parsePositiveNumber(mtsa.draftMaxHeightM);
  const explicitDraftStoreys = parsePositiveNumber(mtsa.draftMaxStoreys);

  const effectiveStatus =
    mtsa.effectiveStatus?.trim() ||
    (opaNumber
      ? `Minister-approved delineation (${opaNumber}); zoning implementation ongoing`
      : 'Minister-approved MTSA delineation; zoning implementation ongoing');

  // Protected parks, ravines, and utilities are not treated as upzoned sites.
  if (isParkOrRavine || zoning.isOpenSpace || zoning.isNonDevelopable) {
    const protectionLabel =
      isParkOrRavine || zoning.isOpenSpace
        ? 'Open Space or ravine protections'
        : 'Utility and transportation corridor rules';
    return {
      inMtsa: true,
      stationName,
      transitLine,
      mtsaType,
      draftMinFsi,
      draftMaxHeightM: null,
      draftMaxStoreys: null,
      effectiveStatus,
      summaryNote: `Located within the ${stationName} ${mtsaType} walkshed, though ${protectionLabel} supersede transit-area density targets.`,
    };
  }

  // Low-rise Residential ("Neighbourhoods": R, RD, RS, RT, RM) inside an MTSA/PMTSA
  // do NOT receive automatic station-core tower heights. Area-wide minimum FSI is
  // measured across the entire walkshed and concentrated on CR/Mixed-Use/RA corridors.
  const zoneCat = (zoning.facts.zoneCategory || '').toUpperCase();
  const isLowRiseResidential =
    zoneCat === 'R' ||
    zoneCat === 'RD' ||
    zoneCat === 'RS' ||
    zoneCat === 'RT' ||
    zoneCat === 'RM';
  if (isLowRiseResidential) {
    return {
      inMtsa: true,
      stationName,
      transitLine,
      mtsaType,
      draftMinFsi,
      draftMaxHeightM: null,
      draftMaxStoreys: null,
      effectiveStatus: `${mtsaType} walkshed (low-rise Neighbourhoods)`,
      summaryNote: `Inside the ${stationName} ${mtsaType} walkshed (area-wide ${draftMinFsi ? `${draftMinFsi} FSI` : 'density'} target), but low-rise Residential (${zoneCat}) lots do not automatically receive station-core tower heights. Intensification is focused along Mixed Use corridors, Avenues, and apartment sites; individual house lots remain governed by By-law 569-2013 low-rise standards unless amended.`,
    };
  }

  // Employment zones (E, EL, EH, EO) require an Official Plan conversion before residential towers apply.
  const isEmploymentZone =
    zoneCat === 'E' || zoneCat === 'EL' || zoneCat === 'EH' || zoneCat === 'EO';
  if (isEmploymentZone) {
    return {
      inMtsa: true,
      stationName,
      transitLine,
      mtsaType,
      draftMinFsi,
      draftMaxHeightM: null,
      draftMaxStoreys: null,
      effectiveStatus: `${mtsaType} walkshed (Employment Area)`,
      summaryNote: `Inside the ${stationName} ${mtsaType} walkshed, but Employment (${zoneCat}) lands generally restrict residential uses unless redesignated through an Official Plan conversion.`,
    };
  }

  let draftMaxHeightM: number | null = null;
  let draftMaxStoreys: number | null = null;
  let heightIsDerivedFromFsi = false;

  if (explicitDraftHeight !== null) {
    draftMaxHeightM = Math.round(explicitDraftHeight * 10) / 10;
    draftMaxStoreys =
      explicitDraftStoreys !== null
        ? Math.round(explicitDraftStoreys)
        : estimateStoreysFromHeight(draftMaxHeightM, zoning.facts.zoneCategory);
  } else if (draftMinFsi !== null) {
    // Derive an indicative transit-area envelope ONLY from the official minimum
    // FSI target, representing a conservative built form assuming ~55% coverage
    // for mid-rise targets or ~45% for higher-density station targets.
    const coverageAssumption = draftMinFsi >= 5 ? 0.42 : 0.55;
    const minStoreys = Math.max(
      zoning.facts.maxStoreys ?? 0,
      Math.round(draftMinFsi / coverageAssumption)
    );
    const clampedStoreys = Math.min(Math.max(minStoreys, 3), 60);
    const groundH = zoning.definition?.groundFloorHeightM ?? 4.2;
    const floorH = zoning.definition?.typicalFloorHeightM ?? 3.1;
    const computedHeight = Math.round((groundH + (clampedStoreys - 1) * floorH) * 10) / 10;

    if (
      zoning.facts.maxHeightM === null ||
      computedHeight > zoning.facts.maxHeightM
    ) {
      draftMaxHeightM = computedHeight;
      draftMaxStoreys = clampedStoreys;
      heightIsDerivedFromFsi = true;
    }
  }

  let summaryNote: string;
  if (mtsa.summaryNote?.trim()) {
    summaryNote = mtsa.summaryNote.trim();
  } else if (draftMinFsi !== null && heightIsDerivedFromFsi) {
    summaryNote = `Official ${mtsaType} policy sets a minimum density target of ${draftMinFsi} FSI${opaNumber ? ` (${opaNumber})` : ''}, not a site-specific height cap. Envelope height shown is an indicative massing estimate; actual height depends on zoning amendments, lot size, shadow, and angular-plane review.`;
  } else if (draftMinFsi !== null) {
    summaryNote = `Official ${mtsaType} policy sets a minimum density target of ${draftMinFsi} FSI${opaNumber ? ` (${opaNumber})` : ''}. Actual site-specific permissions remain subject to zoning amendments and technical review.`;
  } else {
    summaryNote = `Located within the ${stationName} ${mtsaType} walkshed${opaNumber ? ` (${opaNumber})` : ''}. Site-specific draft height and density limits are subject to ongoing zoning implementation.`;
  }

  return {
    inMtsa: true,
    stationName,
    transitLine,
    mtsaType,
    draftMinFsi,
    draftMaxHeightM,
    draftMaxStoreys,
    effectiveStatus,
    summaryNote,
  };
}

/**
 * Assemble an EnvelopeGeometry when we have a valid footprint and in-force height.
 */
export function buildEnvelopeGeometry(
  footprint: GeoJSON.Polygon | GeoJSON.MultiPolygon | null | undefined,
  zoning: ResolvedZoningResult,
  draftMtsa: DraftMtsaFacts,
  center: [number, number],
  baseElevationM = 0
): EnvelopeGeometry | null {
  if (!footprint || zoning.isNonDevelopable || zoning.isOpenSpace) {
    return null;
  }

  const inForceHeightM = zoning.facts.maxHeightM;
  if (inForceHeightM === null || inForceHeightM <= 0) {
    return null;
  }

  const draftHeightM =
    draftMtsa.inMtsa &&
    draftMtsa.draftMaxHeightM !== null &&
    draftMtsa.draftMaxHeightM > inForceHeightM
      ? draftMtsa.draftMaxHeightM
      : null;

  return {
    footprint,
    inForceHeightM,
    draftHeightM,
    baseElevationM,
    center,
  };
}
