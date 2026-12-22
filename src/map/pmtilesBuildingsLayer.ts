import type { Layer } from '@deck.gl/core';
import { MVTLayer } from '@deck.gl/geo-layers';
import { PolygonLayer } from '@deck.gl/layers';
import { MVTLoader } from '@loaders.gl/mvt';
import type { Feature, Geometry } from 'geojson';
import { PMTiles } from 'pmtiles';
import { CLAY_BUILDING_MATERIAL, CLAY_PALETTE, getClayBuildingColor } from './palette';

export interface BuildingTileBounds {
  minZoom: number;
  maxZoom: number;
}

interface BuildingProperties {
  h?: number;
  height?: number;
  max_height?: number;
  avg_height?: number;
  elevation?: number;
  id?: string | number;
  layerName?: string;
}

/** Ground plinth polygon covering Greater Toronto for Deck.gl directional shadow reception. */
const TORONTO_SHADOW_CATCHER_DATA = [
  {
    polygon: [
      [-79.92, 43.42],
      [-78.88, 43.42],
      [-78.88, 44.02],
      [-79.92, 44.02],
      [-79.92, 43.42],
    ] as [number, number][],
  },
];

const TILE_URL_RE = /\/api\/tiles\/buildings\/(\d+)\/(\d+)\/(\d+)\.mvt$/;

/**
 * Creates a transparent shadow-receiving ground plinth covering Greater Toronto.
 *
 * Deck.gl's LightingEffect casts shadows onto Deck.gl layers underneath the
 * extruded buildings. Keeping this plinth nearly transparent (alpha = 1/255)
 * lets MapLibre's travertine ground, sage parks, slate water, roads, and
 * transit traces show through crisply while still receiving soft real shadows.
 */
export function createShadowCatcherLayer(enabled: boolean): Layer {
  return new PolygonLayer({
    id: 'toronto-shadow-catcher',
    data: TORONTO_SHADOW_CATCHER_DATA,
    visible: enabled,
    pickable: false,
    extruded: false,
    filled: true,
    stroked: false,
    material: false,
    getPolygon: (d: { polygon: [number, number][] }) => d.polygon,
    getFillColor: CLAY_PALETTE.shadowCatcher,
  });
}

interface BinaryPolygonData {
  startIndices?: ArrayLike<number>;
  numericProps?: {
    h?: { value: ArrayLike<number> };
    height?: { value: ArrayLike<number> };
  };
  featureIds?: { value: ArrayLike<number> };
}

interface AccessorInfo {
  index?: number;
  data?: BinaryPolygonData;
}

function getFeatureHeight(
  feature: Feature<Geometry, BuildingProperties> | undefined,
  info?: AccessorInfo
): number {
  const idx = info?.index;
  const binData = info?.data;
  if (typeof idx === 'number' && binData?.numericProps) {
    const vertexIdx = binData.startIndices ? binData.startIndices[idx] : idx;
    if (typeof vertexIdx === 'number') {
      const hVal =
        binData.numericProps.h?.value?.[vertexIdx] ??
        binData.numericProps.height?.value?.[vertexIdx];
      if (typeof hVal === 'number' && Number.isFinite(hVal) && hVal > 0.5) {
        return hVal;
      }
    }
  }

  const props = feature?.properties;
  if (!props) return 7.5;

  const raw =
    props.h ??
    props.height ??
    props.max_height ??
    props.avg_height ??
    props.elevation;

  const n = typeof raw === 'number' ? raw : Number(raw);
  if (Number.isFinite(n) && n > 0.5) {
    return n;
  }
  return 7.5;
}

function getFeatureColorSeed(
  feature: Feature<Geometry, BuildingProperties> | undefined,
  info?: AccessorInfo
): number {
  const idx = info?.index;
  const binData = info?.data;
  if (typeof idx === 'number' && binData?.featureIds?.value) {
    const vertexIdx = binData.startIndices ? binData.startIndices[idx] : idx;
    if (typeof vertexIdx === 'number') {
      const fid = binData.featureIds.value[vertexIdx];
      const hVal = binData.numericProps?.h?.value?.[vertexIdx] ?? 0;
      if (typeof fid === 'number' && Number.isFinite(fid)) {
        return fid * 17 + hVal * 31;
      }
    }
  }

  if (typeof feature?.id === 'number' && Number.isFinite(feature.id)) {
    return feature.id;
  }
  if (typeof feature?.properties?.id === 'number') {
    return feature.properties.id;
  }
  if (typeof feature?.properties?.id === 'string') {
    let hash = 0;
    for (let i = 0; i < feature.properties.id.length; i++) {
      hash = (hash * 31 + feature.properties.id.charCodeAt(i)) | 0;
    }
    return hash;
  }
  return (idx ?? 17) * 13;
}

const getBuildingElevation = (
  f: Feature<Geometry, BuildingProperties>,
  info: unknown
) => getFeatureHeight(f, info as AccessorInfo);

const getBuildingFillColor = (
  f: Feature<Geometry, BuildingProperties>,
  info: unknown
) => getClayBuildingColor(getFeatureColorSeed(f, info as AccessorInfo));

const IS_STATIC = import.meta.env.VITE_STATIC === 'true';
const BASE_URL = import.meta.env.BASE_URL || '/';
const PMTILES_URL = `${BASE_URL}data/toronto-buildings.pmtiles`;

let staticArchive: PMTiles | null = null;
export function getStaticPmtilesArchive(): PMTiles {
  if (!staticArchive) {
    staticArchive = new PMTiles(PMTILES_URL);
  }
  return staticArchive;
}

async function fetchBuildingTile(
  url: string,
  context: {
    signal?: AbortSignal;
    loadOptions?: Record<string, unknown>;
  }
) {
  const match = TILE_URL_RE.exec(url);
  if (!match) return null;

  const z = Number(match[1]);
  const x = Number(match[2]);
  const y = Number(match[3]);

  try {
    let buffer: ArrayBuffer | null = null;
    if (IS_STATIC) {
      const tile = await getStaticPmtilesArchive().getZxy(z, x, y, context.signal);
      if (tile?.data && tile.data.byteLength > 0) {
        buffer = tile.data;
      }
    } else {
      const res = await fetch(url, { signal: context.signal });
      if (res.status !== 204 && res.ok) {
        buffer = await res.arrayBuffer();
      }
    }
    if (!buffer || buffer.byteLength === 0) {
      return null;
    }

    const parsed = MVTLoader.parseSync(buffer, {
      ...context.loadOptions,
      mvt: {
        ...(context.loadOptions?.mvt as Record<string, unknown> | undefined),
        shape: 'binary',
        coordinates: 'local',
        tileIndex: { x, y, z },
      },
    });

    return parsed;
  } catch (err) {
    if (context.signal?.aborted) {
      return null;
    }
    console.debug('[ClayMap] Tile fetch skipped:', z, x, y, err);
    return null;
  }
}

/**
 * Builds the 3D architectural clay building layer streamed from the server's
 * PMTiles-backed MVT endpoint `/api/tiles/buildings/{z}/{x}/{y}.mvt`.
 *
 * Uses binary MVT parsing (`shape: 'binary'`) + local `@loaders.gl/mvt`
 * (`MVTLoader.parseSync`) and stable module-level accessors/fetcher so
 * parcel selection, envelope toggles, and sun scrubbing never purge the
 * tile cache.
 */
export function createClayBuildingsLayer(options: {
  bounds: BuildingTileBounds;
  elevationScale: number;
}): Layer {
  const { bounds, elevationScale } = options;

  return new MVTLayer<BuildingProperties>({
    id: 'toronto-clay-buildings',
    data: '/api/tiles/buildings/{z}/{x}/{y}.mvt',
    minZoom: bounds.minZoom,
    maxZoom: bounds.maxZoom,
    maxCacheSize: 48,
    maxRequests: 10,
    refinementStrategy: 'no-overlap',
    binary: true,
    extruded: true,
    wireframe: false,
    filled: true,
    stroked: false,
    pickable: false,
    elevationScale,
    material: CLAY_BUILDING_MATERIAL,
    getElevation: getBuildingElevation,
    getFillColor: getBuildingFillColor,
    updateTriggers: {
      elevationScale,
    },
    fetch: fetchBuildingTile,
  });
}
