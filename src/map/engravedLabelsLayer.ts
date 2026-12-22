import type { Layer } from '@deck.gl/core';
import { ScatterplotLayer, TextLayer } from '@deck.gl/layers';

export interface StationLabelDatum {
  id: string;
  name: string;
  transitLine: string;
  mtsaType: string;
  coordinates: [number, number];
}

export interface NeighbourhoodLabelDatum {
  id: string;
  name: string;
  coordinates: [number, number];
}

interface LandmarkLabelDatum {
  name: string;
  coordinates: [number, number];
  kind: 'water' | 'valley' | 'park';
  minZoom: number;
  maxZoom: number;
}

const ENGRAVED_LANDMARKS: LandmarkLabelDatum[] = [
  { name: 'LAKE ONTARIO', coordinates: [-79.355, 43.612], kind: 'water', minZoom: 10, maxZoom: 15.8 },
  { name: 'TORONTO ISLANDS', coordinates: [-79.373, 43.621], kind: 'park', minZoom: 11.4, maxZoom: 15.5 },
  { name: 'DON VALLEY', coordinates: [-79.360, 43.686], kind: 'valley', minZoom: 11.2, maxZoom: 15.2 },
  { name: 'HIGH PARK', coordinates: [-79.463, 43.647], kind: 'park', minZoom: 11.6, maxZoom: 16.5 },
  { name: 'TRINITY BELLWOODS', coordinates: [-79.413, 43.647], kind: 'park', minZoom: 12.8, maxZoom: 17.5 },
  { name: "QUEEN'S PARK", coordinates: [-79.392, 43.663], kind: 'park', minZoom: 13.0, maxZoom: 17.5 },
  { name: 'RIVERDALE PARK', coordinates: [-79.359, 43.667], kind: 'park', minZoom: 12.6, maxZoom: 17.2 },
  { name: 'SUNNYBROOK PARK', coordinates: [-79.361, 43.723], kind: 'park', minZoom: 12.2, maxZoom: 16.5 },
  { name: 'HUMBER BAY', coordinates: [-79.483, 43.623], kind: 'water', minZoom: 11.8, maxZoom: 16.0 },
  { name: 'DOWNSVIEW PARK', coordinates: [-79.476, 43.743], kind: 'park', minZoom: 12.0, maxZoom: 16.0 },
  { name: 'ROUGE VALLEY', coordinates: [-79.165, 43.805], kind: 'valley', minZoom: 11.2, maxZoom: 15.5 },
];

const HALO_COLOR: [number, number, number, number] = [237, 232, 223, 215]; // #EDE8DF soft plaster halo

/**
 * Builds zoom-gated engraved baseboard labels rendered via Deck.gl TextLayer
 * (Canvas 2D SDF — works identically both online and offline with zero CDN
 * font dependency).
 */
export function createEngravedLabelLayers(options: {
  zoom: number;
  stations: StationLabelDatum[];
  neighbourhoods: NeighbourhoodLabelDatum[];
  activeStationName: string | null;
}): Layer[] {
  const { zoom, stations, neighbourhoods, activeStationName } = options;
  const layers: Layer[] = [];

  // 1. Engraved water, valley & major park landmarks
  const visibleLandmarks = ENGRAVED_LANDMARKS.filter(
    (l) => zoom >= l.minZoom && zoom <= l.maxZoom
  );
  if (visibleLandmarks.length > 0) {
    layers.push(
      new TextLayer<LandmarkLabelDatum>({
        id: 'engraved-landmarks',
        data: visibleLandmarks,
        pickable: false,
        getPosition: (d) => d.coordinates,
        getText: (d) => d.name,
        getSize: (d) => (d.kind === 'water' ? 11.5 : 9.5),
        getColor: (d) =>
          d.kind === 'water'
            ? [100, 118, 129, 190] // calm slate ink
            : d.kind === 'valley'
              ? [103, 114, 98, 180] // desaturated sage ink
              : [108, 116, 102, 175],
        getTextAnchor: 'middle',
        getAlignmentBaseline: 'center',
        fontFamily: 'Inter, "IBM Plex Sans", -apple-system, sans-serif',
        fontWeight: 500,
        fontSettings: { sdf: true },
        characterSet: 'auto',
        outlineWidth: 2.5,
        outlineColor: HALO_COLOR,
        background: false,
      })
    );
  }

  // 2. Soft neighbourhood names at neighbourhood scale (z13.1 – z15.3)
  if (neighbourhoods.length > 0 && zoom >= 13.1 && zoom <= 15.3) {
    const fadeIn = Math.min(1, (zoom - 13.1) / 0.6);
    const fadeOut = Math.min(1, (15.3 - zoom) / 0.5);
    const alpha = Math.round(140 * Math.min(fadeIn, fadeOut));
    if (alpha > 12) {
      layers.push(
        new TextLayer<NeighbourhoodLabelDatum>({
          id: 'engraved-neighbourhoods',
          data: neighbourhoods,
          pickable: false,
          getPosition: (d) => d.coordinates,
          getText: (d) => d.name.toUpperCase(),
          getSize: 9.5,
          getColor: [118, 108, 95, alpha],
          getTextAnchor: 'middle',
          getAlignmentBaseline: 'center',
          fontFamily: 'Inter, "IBM Plex Sans", -apple-system, sans-serif',
          fontWeight: 600,
          fontSettings: { sdf: true },
          outlineWidth: 2.5,
          outlineColor: [237, 232, 223, Math.round(alpha * 1.3)],
          characterSet: 'auto',
        })
      );
    }
  }

  // 3. Engraved transit station markers + labels (z13.3+, or active station anytime)
  const showAllStations = zoom >= 13.3;
  const visibleStations = showAllStations
    ? stations
    : activeStationName
      ? stations.filter((s) => s.name === activeStationName)
      : [];

  if (visibleStations.length > 0) {
    layers.push(
      new ScatterplotLayer<StationLabelDatum>({
        id: 'engraved-station-dots',
        data: visibleStations,
        pickable: false,
        stroked: true,
        filled: true,
        radiusUnits: 'pixels',
        lineWidthUnits: 'pixels',
        lineWidthMinPixels: 1.25,
        getPosition: (d) => d.coordinates,
        getRadius: (d) => (d.name === activeStationName ? 4.5 : 2.8),
        getFillColor: (d) =>
          d.name === activeStationName
            ? [200, 90, 50, 230]
            : [242, 238, 231, 240],
        getLineColor: (d) =>
          d.name === activeStationName
            ? [158, 63, 29, 255]
            : [120, 110, 98, 220],
      })
    );

    layers.push(
      new TextLayer<StationLabelDatum>({
        id: 'engraved-station-labels',
        data: visibleStations,
        pickable: false,
        getPosition: (d) => d.coordinates,
        getText: (d) => d.name,
        getSize: (d) => (d.name === activeStationName ? 11 : 9.8),
        getPixelOffset: [0, -11],
        getColor: (d) =>
          d.name === activeStationName
            ? [136, 54, 26, 245]
            : [92, 84, 74, 215],
        getTextAnchor: 'middle',
        getAlignmentBaseline: 'bottom',
        fontFamily: 'Inter, "IBM Plex Sans", -apple-system, sans-serif',
        fontWeight: 500,
        fontSettings: { sdf: true },
        outlineWidth: 2.5,
        outlineColor: HALO_COLOR,
        characterSet: 'auto',
      })
    );
  }

  return layers;
}
