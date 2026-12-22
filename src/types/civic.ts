export interface Citation {
  id: number;
  label: string;
  url: string;
  datasetName: string;
  lastUpdated: string;
}

export interface ZoningFacts {
  zoneCode: string | null;
  zoneCategory: string | null;
  zoneLabel: string;
  maxHeightM: number | null;
  maxStoreys: number | null;
  maxCoveragePct: number | null;
  fsiTotal: number | null;
  fsiCommercial: number | null;
  fsiResidential: number | null;
  exceptionNumber: string | null;
  bylawSection: string | null;
}

export interface DraftMtsaFacts {
  inMtsa: boolean;
  stationName: string | null;
  transitLine: string | null;
  mtsaType: string | null;
  draftMinFsi: number | null;
  draftMaxHeightM: number | null;
  draftMaxStoreys: number | null;
  effectiveStatus: string;
  summaryNote: string | null;
}

export interface EnvelopeGeometry {
  footprint: GeoJSON.Polygon | GeoJSON.MultiPolygon;
  inForceHeightM: number;
  draftHeightM: number | null;
  baseElevationM: number;
  center: [number, number];
}

export interface NeighbourhoodSummary {
  id: string;
  name: string;
  areaCode: string;
  centroid: [number, number];
  bbox: [number, number, number, number];
  dominantZones: string[];
  mtsaStations: string[];
  hasMtsa: boolean;
}

export interface ZbaAmendment {
  applicationNumber: string;
  address: string;
  dateSubmitted: string;
  status: string;
  statusGroup: 'approved' | 'closed' | 'active';
  storeys: number | null;
  heightM: number | null;
  heightExplicit: boolean;
  url: string;
  distanceM: number;
  description: string;
}

export interface LookupResult {
  kind: 'parcel' | 'neighbourhood' | 'park' | 'water' | 'outside_toronto';
  title: string;
  subtitle: string;
  coordinates: [number, number];
  neighbourhood: NeighbourhoodSummary | null;
  inForce: ZoningFacts | null;
  draftMtsa: DraftMtsaFacts | null;
  envelope: EnvelopeGeometry | null;
  existingHeightM?: number | null;
  blockTallestHeightM?: number | null;
  zbaAmendment?: ZbaAmendment | null;
  placardText: string;
  citations: Citation[];
  dataTimestamp: string;
}

export interface SearchResult {
  id: string;
  label: string;
  sublabel: string;
  kind: 'neighbourhood' | 'station' | 'address';
  coordinates: [number, number];
  bbox?: [number, number, number, number];
  neighbourhoodId?: string;
}
