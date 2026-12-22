import type { SkySpecification, StyleSpecification } from 'maplibre-gl';
import { CLAY_PALETTE } from './palette';

export const TORONTO_INITIAL_VIEW = {
  center: [-79.383, 43.651] as [number, number],
  zoom: 13.05,
  pitch: 58,
  bearing: -16,
};

/** Loose camera pan bounds around Greater Toronto so users never get lost in empty space. */
export const TORONTO_MAX_BOUNDS: [[number, number], [number, number]] = [
  [-79.82, 43.46],
  [-78.96, 43.96],
];

/** Warm atmospheric horizon sky/fog blending the travertine plinth into gallery mist. */
export const CLAY_SKY_SPEC: SkySpecification = {
  'sky-color': CLAY_PALETTE.skyWarm,
  'horizon-color': CLAY_PALETTE.horizonMist,
  'fog-color': CLAY_PALETTE.plinth,
  'sky-horizon-blend': 0.6,
  'horizon-fog-blend': 0.88,
  'fog-ground-blend': 0.55,
};

const EMPTY_FEATURE_COLLECTION: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

/**
 * Offline-safe architectural maquette base style for MapLibre GL JS v5.
 *
 * GeoJSON sources start empty and are hydrated safely via fetch so a missing
 * or in-progress file never crashes the map. Optional hairline vector roads
 * can also be attached asynchronously if an online OpenMapTiles endpoint is
 * reachable.
 */
export function createClayMapStyle(): StyleSpecification {
  return {
    version: 8,
    name: 'Toronto Architectural Clay Maquette',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      water: {
        type: 'geojson',
        data: EMPTY_FEATURE_COLLECTION,
      },
      parks: {
        type: 'geojson',
        data: EMPTY_FEATURE_COLLECTION,
      },
      'transit-lines': {
        type: 'geojson',
        data: EMPTY_FEATURE_COLLECTION,
      },
      'mtsa-walksheds': {
        type: 'geojson',
        data: EMPTY_FEATURE_COLLECTION,
      },
      neighbourhoods: {
        type: 'geojson',
        data: EMPTY_FEATURE_COLLECTION,
        generateId: true,
      },
    },
    layers: [
      {
        id: 'plinth-background',
        type: 'background',
        paint: {
          'background-color': CLAY_PALETTE.plinth,
        },
      },
      {
        id: 'parks-fill',
        type: 'fill',
        source: 'parks',
        paint: {
          'fill-color': CLAY_PALETTE.parks,
          'fill-opacity': 0.92,
        },
      },
      {
        id: 'parks-outline',
        type: 'line',
        source: 'parks',
        paint: {
          'line-color': CLAY_PALETTE.parksEdge,
          'line-width': 0.6,
          'line-opacity': 0.55,
        },
      },
      {
        id: 'water-fill',
        type: 'fill',
        source: 'water',
        paint: {
          'fill-color': CLAY_PALETTE.water,
          'fill-opacity': 1,
        },
      },
      {
        id: 'water-shoreline',
        type: 'line',
        source: 'water',
        paint: {
          'line-color': CLAY_PALETTE.waterEdge,
          'line-width': 0.9,
          'line-opacity': 0.85,
        },
      },
      {
        id: 'transit-lines-casing',
        type: 'line',
        source: 'transit-lines',
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#EBE5DB',
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            10,
            1.6,
            14,
            2.6,
            17,
            3.6,
          ],
          'line-opacity': 0.65,
        },
      },
      {
        id: 'transit-lines-trace',
        type: 'line',
        source: 'transit-lines',
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': [
            'match',
            ['get', 'mode'],
            'subway',
            CLAY_PALETTE.transitSubway,
            'lrt',
            CLAY_PALETTE.transitLrt,
            'go_rail',
            CLAY_PALETTE.transitRail,
            CLAY_PALETTE.transitSubway,
          ],
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            10,
            ['match', ['get', 'mode'], 'subway', 0.9, 0.65],
            13,
            ['match', ['get', 'mode'], 'subway', 1.35, 1.0],
            16,
            ['match', ['get', 'mode'], 'subway', 2.0, 1.45],
          ],
          'line-opacity': 0.52,
        },
      },
      {
        id: 'transit-stations-dot',
        type: 'circle',
        source: 'transit-lines',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            10,
            1.6,
            13,
            2.4,
            16,
            3.8,
          ],
          'circle-color': '#F2EEE7',
          'circle-stroke-color': '#9E9689',
          'circle-stroke-width': 1,
          'circle-opacity': 0.78,
        },
      },
      {
        id: 'neighbourhood-hit-fill',
        type: 'fill',
        source: 'neighbourhoods',
        paint: {
          'fill-color': '#E5DFD5',
          'fill-opacity': [
            'case',
            ['boolean', ['feature-state', 'selected'], false],
            0.07,
            ['boolean', ['feature-state', 'hover'], false],
            0.04,
            0,
          ],
        },
      },
      {
        id: 'neighbourhood-outline-subtle',
        type: 'line',
        source: 'neighbourhoods',
        paint: {
          'line-color': CLAY_PALETTE.neighbourhoodStroke,
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            10,
            0.5,
            14,
            0.75,
          ],
          'line-opacity': [
            'interpolate',
            ['linear'],
            ['zoom'],
            10,
            0.22,
            13,
            0.16,
            16,
            0.08,
          ],
        },
      },
      {
        id: 'neighbourhood-outline-highlight',
        type: 'line',
        source: 'neighbourhoods',
        paint: {
          'line-color': [
            'case',
            ['boolean', ['feature-state', 'selected'], false],
            CLAY_PALETTE.neighbourhoodActive,
            CLAY_PALETTE.neighbourhoodHover,
          ],
          'line-width': [
            'case',
            ['boolean', ['feature-state', 'selected'], false],
            1.6,
            ['boolean', ['feature-state', 'hover'], false],
            1.15,
            0,
          ],
          'line-dasharray': [4, 2.5],
          'line-opacity': [
            'case',
            ['boolean', ['feature-state', 'selected'], false],
            0.85,
            ['boolean', ['feature-state', 'hover'], false],
            0.65,
            0,
          ],
        },
      },
      {
        id: 'mtsa-walkshed-active-fill',
        type: 'fill',
        source: 'mtsa-walksheds',
        filter: ['==', ['get', 'stationName'], '__none__'],
        paint: {
          'fill-color': CLAY_PALETTE.terracottaHex,
          'fill-opacity': 0.045,
        },
      },
      {
        id: 'mtsa-walkshed-active-ring',
        type: 'line',
        source: 'mtsa-walksheds',
        filter: ['==', ['get', 'stationName'], '__none__'],
        paint: {
          'line-color': CLAY_PALETTE.terracottaEdgeHex,
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            11,
            1.1,
            15,
            1.6,
          ],
          'line-dasharray': [5, 3],
          'line-opacity': 0.62,
        },
      },
    ],
  };
}
