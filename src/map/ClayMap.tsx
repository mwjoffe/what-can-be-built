import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { MapboxOverlay } from '@deck.gl/mapbox';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { LookupResult } from '../types/civic';
import {
  type NeighbourhoodLabelDatum,
  type StationLabelDatum,
  createEngravedLabelLayers,
} from './engravedLabelsLayer';
import { createEnvelopeLayers } from './envelopeLayers';
import {
  CLAY_SKY_SPEC,
  TORONTO_INITIAL_VIEW,
  TORONTO_MAX_BOUNDS,
  createClayMapStyle,
} from './mapStyle';
import { CLAY_PALETTE } from './palette';
import { loadStaticStations } from '../lib/staticLookup';
import {
  type BuildingTileBounds,
  createClayBuildingsLayer,
  getStaticPmtilesArchive,
} from './pmtilesBuildingsLayer';
import {
  type ClayLightingController,
  createClayLightingController,
} from './sunLight';

export interface ClayMapHandle {
  flyToNeighbourhood: (
    bbox: [number, number, number, number],
    centroid: [number, number]
  ) => void;
  flyToParcel: (coordinates: [number, number], zoom?: number) => void;
  resetNorth: () => void;
  toggle3D: () => void;
  getIs3D: () => boolean;
}

export interface ClayMapProps {
  sunHour: number;
  showEnvelope: boolean;
  selectedResult: LookupResult | null;
  onSelectPoint: (lng: number, lat: number) => void;
  onViewChange?: (state: {
    pitch: number;
    bearing: number;
    zoom: number;
    is3D: boolean;
  }) => void;
}

const BUILDINGS_METADATA_URL = '/api/tiles/buildings/metadata';
const OPENFREEMAP_TILEJSON_URL = 'https://tiles.openfreemap.org/planet';

async function loadGeoJsonSource(
  map: maplibregl.Map,
  sourceId: string,
  url: string,
  signal: AbortSignal
): Promise<GeoJSON.FeatureCollection | null> {
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const data = (await res.json()) as GeoJSON.FeatureCollection;
    if (signal.aborted) return null;
    const source = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(data);
    }
    return data;
  } catch {
    return null;
  }
}

/**
 * Optionally attaches hairline engraved Toronto street traces from OpenFreeMap
 * if online and reachable within a short timeout. Fails silently offline so
 * the clay maquette never breaks or logs noisy tile errors.
 */
async function attachOptionalEngravedRoads(
  map: maplibregl.Map,
  signal: AbortSignal
): Promise<void> {
  const timeoutController = new AbortController();
  const timeoutId = window.setTimeout(() => timeoutController.abort(), 2500);
  const onAbort = () => timeoutController.abort();
  signal.addEventListener('abort', onAbort);

  try {
    const res = await fetch(OPENFREEMAP_TILEJSON_URL, {
      signal: timeoutController.signal,
    });
    if (!res.ok || signal.aborted) return;
    const tileJson = (await res.json()) as { tiles?: string[] };
    if (!tileJson.tiles?.length || signal.aborted) return;

    if (map.getSource('engraved-roads')) return;

    map.addSource('engraved-roads', {
      type: 'vector',
      url: OPENFREEMAP_TILEJSON_URL,
    });

    const beforeLayerId = map.getLayer('transit-lines-casing')
      ? 'transit-lines-casing'
      : undefined;

    map.addLayer(
      {
        id: 'engraved-roads-minor',
        type: 'line',
        source: 'engraved-roads',
        'source-layer': 'transportation',
        minzoom: 12.2,
        filter: [
          'in',
          ['get', 'class'],
          ['literal', ['minor', 'service', 'tertiary', 'secondary']],
        ],
        paint: {
          'line-color': CLAY_PALETTE.roadsMinor,
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            12,
            0.35,
            15,
            0.85,
            17,
            1.4,
          ],
          'line-opacity': [
            'interpolate',
            ['linear'],
            ['zoom'],
            12.2,
            0.25,
            14,
            0.65,
          ],
        },
      },
      beforeLayerId
    );

    map.addLayer(
      {
        id: 'engraved-roads-major',
        type: 'line',
        source: 'engraved-roads',
        'source-layer': 'transportation',
        minzoom: 10.5,
        filter: [
          'in',
          ['get', 'class'],
          ['literal', ['motorway', 'trunk', 'primary']],
        ],
        paint: {
          'line-color': CLAY_PALETTE.roadsMajor,
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            10.5,
            0.45,
            13,
            0.9,
            16,
            1.7,
          ],
          'line-opacity': 0.72,
        },
      },
      beforeLayerId
    );

    const textHaloColor = '#EDE8DF';
    const textInkColor = '#6B6257';
    const textFont = ['Noto Sans Regular'];

    map.addLayer({
      id: 'engraved-street-names-major',
      type: 'symbol',
      source: 'engraved-roads',
      'source-layer': 'transportation_name',
      minzoom: 11.4,
      filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
      layout: {
        'symbol-placement': 'line',
        'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']],
        'text-font': textFont,
        'text-size': ['interpolate', ['linear'], ['zoom'], 11.4, 9.5, 14, 11, 17, 12],
        'text-letter-spacing': 0.08,
        'text-max-angle': 32,
        'symbol-spacing': 320,
      },
      paint: {
        'text-color': textInkColor,
        'text-halo-color': textHaloColor,
        'text-halo-width': 1.6,
        'text-opacity': ['interpolate', ['linear'], ['zoom'], 11.4, 0.35, 12.6, 0.78],
      },
    });

    map.addLayer({
      id: 'engraved-street-names-arterial',
      type: 'symbol',
      source: 'engraved-roads',
      'source-layer': 'transportation_name',
      minzoom: 13.4,
      filter: ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary']]],
      layout: {
        'symbol-placement': 'line',
        'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']],
        'text-font': textFont,
        'text-size': ['interpolate', ['linear'], ['zoom'], 13.4, 9.2, 16, 11],
        'text-letter-spacing': 0.05,
        'text-max-angle': 30,
        'symbol-spacing': 260,
      },
      paint: {
        'text-color': '#786F64',
        'text-halo-color': textHaloColor,
        'text-halo-width': 1.5,
        'text-opacity': ['interpolate', ['linear'], ['zoom'], 13.4, 0, 14.2, 0.75],
      },
    });

    map.addLayer({
      id: 'engraved-street-names-minor',
      type: 'symbol',
      source: 'engraved-roads',
      'source-layer': 'transportation_name',
      minzoom: 15.1,
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'service']]],
      layout: {
        'symbol-placement': 'line',
        'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']],
        'text-font': textFont,
        'text-size': ['interpolate', ['linear'], ['zoom'], 15.1, 8.8, 17, 10.5],
        'text-letter-spacing': 0.03,
        'text-max-angle': 28,
        'symbol-spacing': 220,
      },
      paint: {
        'text-color': '#857C70',
        'text-halo-color': textHaloColor,
        'text-halo-width': 1.4,
        'text-opacity': ['interpolate', ['linear'], ['zoom'], 15.1, 0, 15.8, 0.72],
      },
    });
  } catch {
    // Offline or blocked: keep the clean travertine plinth with zero console noise
  } finally {
    window.clearTimeout(timeoutId);
    signal.removeEventListener('abort', onAbort);
  }
}

export const ClayMap = forwardRef<ClayMapHandle, ClayMapProps>(function ClayMap(
  { sunHour, showEnvelope, selectedResult, onSelectPoint, onViewChange },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const lightingControllerRef = useRef<ClayLightingController | null>(null);

  const onSelectPointRef = useRef(onSelectPoint);
  onSelectPointRef.current = onSelectPoint;

  const onViewChangeRef = useRef(onViewChange);
  onViewChangeRef.current = onViewChange;

  const is3DRef = useRef(true);
  const [is3D, setIs3D] = useState(true);
  const [zoomLevel, setZoomLevel] = useState(TORONTO_INITIAL_VIEW.zoom);
  const [stations, setStations] = useState<StationLabelDatum[]>([]);
  const [neighbourhoodLabels, setNeighbourhoodLabels] = useState<NeighbourhoodLabelDatum[]>([]);
  const [tilesReady, setTilesReady] = useState(false);
  const [tileBounds, setTileBounds] = useState<BuildingTileBounds>({
    minZoom: 10,
    maxZoom: 15,
  });

  // Track neighbourhood feature ids for hover & selection state
  const hoveredNeighbourhoodIdRef = useRef<string | number | null>(null);
  const selectedNeighbourhoodFeatureIdRef = useRef<string | number | null>(null);
  const neighbourhoodFeaturesRef = useRef<GeoJSON.Feature[]>([]);

  // Initialize MapLibre GL JS + Deck.gl MapboxOverlay once on mount
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const abortController = new AbortController();

    const map = new maplibregl.Map({
      container,
      style: createClayMapStyle(),
      center: TORONTO_INITIAL_VIEW.center,
      zoom: TORONTO_INITIAL_VIEW.zoom,
      pitch: TORONTO_INITIAL_VIEW.pitch,
      bearing: TORONTO_INITIAL_VIEW.bearing,
      minZoom: 10.2,
      maxZoom: 18.5,
      maxPitch: 68,
      maxBounds: TORONTO_MAX_BOUNDS,
      attributionControl: false,
      canvasContextAttributes: { antialias: true },
    });

    mapRef.current = map;

    const lightingController = createClayLightingController(sunHour);
    lightingControllerRef.current = lightingController;

    const overlay = new MapboxOverlay({
      interleaved: false,
      layers: [],
      effects: [lightingController.effect],
    });
    overlayRef.current = overlay;
    map.addControl(overlay as unknown as maplibregl.IControl);

    const emitViewState = () => {
      const z = map.getZoom();
      setZoomLevel((prev) => {
        const next = Math.round(z * 4) / 4;
        return Math.abs(prev - next) >= 0.25 ? next : prev;
      });
      onViewChangeRef.current?.({
        pitch: map.getPitch(),
        bearing: map.getBearing(),
        zoom: z,
        is3D: is3DRef.current,
      });
    };

    map.on('load', () => {
      if (abortController.signal.aborted) return;

      try {
        map.setSky(CLAY_SKY_SPEC);
      } catch {
        // Ignore if sky API is unsupported in a headless WebGL environment
      }

      const dataBase = `${import.meta.env.BASE_URL || '/'}data/`;
      const isStatic = import.meta.env.VITE_STATIC === 'true';

      // Hydrate local Toronto GeoJSON layers in parallel
      void loadGeoJsonSource(map, 'water', `${dataBase}water.geojson`, abortController.signal);
      void loadGeoJsonSource(map, 'parks', `${dataBase}parks.geojson`, abortController.signal);
      void loadGeoJsonSource(
        map,
        'transit-lines',
        `${dataBase}transit-lines.geojson`,
        abortController.signal
      );
      void loadGeoJsonSource(
        map,
        'mtsa-walksheds',
        `${dataBase}mtsa-walksheds.geojson`,
        abortController.signal
      );
      void loadGeoJsonSource(
        map,
        'neighbourhoods',
        `${dataBase}neighbourhoods.geojson`,
        abortController.signal
      ).then((fc) => {
        if (fc?.features) {
          neighbourhoodFeaturesRef.current = fc.features;
          const labels: NeighbourhoodLabelDatum[] = [];
          for (const f of fc.features) {
            const props = (f.properties ?? {}) as Record<string, unknown>;
            const name = typeof props.name === 'string' ? props.name : '';
            const centroid = props.centroid as [number, number] | undefined;
            if (name && Array.isArray(centroid) && centroid.length === 2) {
              labels.push({
                id: String(props.id ?? name),
                name,
                coordinates: [Number(centroid[0]), Number(centroid[1])],
              });
            }
          }
          if (!abortController.signal.aborted) {
            setNeighbourhoodLabels(labels);
          }
        }
      });

      if (isStatic) {
        void loadStaticStations().then((list) => {
          if (!abortController.signal.aborted && Array.isArray(list)) {
            setStations(list);
          }
        });
        void getStaticPmtilesArchive()
          .getHeader()
          .then((header) => {
            if (abortController.signal.aborted) return;
            setTileBounds({
              minZoom: Number.isFinite(header.minZoom) ? Number(header.minZoom) : 10,
              maxZoom: Number.isFinite(header.maxZoom) ? Number(header.maxZoom) : 15,
            });
            setTilesReady(true);
          })
          .catch(() => {
            if (!abortController.signal.aborted) setTilesReady(false);
          });
      } else {
        void fetch('/api/stations', { signal: abortController.signal })
          .then((res) => (res.ok ? res.json() : []))
          .then((list: StationLabelDatum[]) => {
            if (!abortController.signal.aborted && Array.isArray(list)) {
              setStations(list);
            }
          })
          .catch(() => {
            // Non-fatal
          });

        // Probe server-side MVT building tile metadata for exact minZoom/maxZoom
        void fetch(BUILDINGS_METADATA_URL, { signal: abortController.signal })
          .then((res) => (res.ok ? res.json() : null))
          .then((meta: { ready?: boolean; minZoom?: number; maxZoom?: number } | null) => {
            if (abortController.signal.aborted) return;
            if (meta?.ready) {
              const minZoom = Number.isFinite(meta.minZoom) ? Number(meta.minZoom) : 10;
              const maxZoom = Number.isFinite(meta.maxZoom) ? Number(meta.maxZoom) : 15;
              setTileBounds({ minZoom, maxZoom });
              setTilesReady(true);
            } else {
              setTilesReady(false);
            }
          })
          .catch(() => {
            if (!abortController.signal.aborted) {
              setTilesReady(false);
            }
          });
      }

      // Optionally layer hairline engraved street traces when online
      void attachOptionalEngravedRoads(map, abortController.signal);

      emitViewState();
    });

    // Subtle neighbourhood boundary highlight on pointer hover
    map.on('mousemove', 'neighbourhood-hit-fill', (e) => {
      const feature = e.features?.[0];
      const nextId = feature?.id ?? null;

      if (hoveredNeighbourhoodIdRef.current !== null && hoveredNeighbourhoodIdRef.current !== nextId) {
        map.setFeatureState(
          { source: 'neighbourhoods', id: hoveredNeighbourhoodIdRef.current },
          { hover: false }
        );
      }

      if (nextId !== null) {
        hoveredNeighbourhoodIdRef.current = nextId;
        map.setFeatureState(
          { source: 'neighbourhoods', id: nextId },
          { hover: true }
        );
      }
    });

    map.on('mouseleave', 'neighbourhood-hit-fill', () => {
      if (hoveredNeighbourhoodIdRef.current !== null) {
        map.setFeatureState(
          { source: 'neighbourhoods', id: hoveredNeighbourhoodIdRef.current },
          { hover: false }
        );
        hoveredNeighbourhoodIdRef.current = null;
      }
    });

    // Click anywhere on the map to inspect parcel / zoning / neighbourhood
    map.on('click', (e) => {
      onSelectPointRef.current(e.lngLat.lng, e.lngLat.lat);
    });

    map.on('move', emitViewState);
    map.on('moveend', emitViewState);

    return () => {
      abortController.abort();
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
    };
    // Map initializes once; subsequent sunHour/layer updates flow through overlay.setProps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update selected neighbourhood highlight outline in MapLibre when selectedResult changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded() || !map.getSource('neighbourhoods')) return;

    if (selectedNeighbourhoodFeatureIdRef.current !== null) {
      map.setFeatureState(
        { source: 'neighbourhoods', id: selectedNeighbourhoodFeatureIdRef.current },
        { selected: false }
      );
      selectedNeighbourhoodFeatureIdRef.current = null;
    }

    const target = selectedResult?.neighbourhood;
    if (!target) {
      if (map.getLayer('mtsa-walkshed-active-fill')) {
        map.setFilter('mtsa-walkshed-active-fill', ['==', ['get', 'stationName'], '__none__']);
      }
      if (map.getLayer('mtsa-walkshed-active-ring')) {
        map.setFilter('mtsa-walkshed-active-ring', ['==', ['get', 'stationName'], '__none__']);
      }
      return;
    }

    const features = neighbourhoodFeaturesRef.current;
    const matchIndex = features.findIndex((f) => {
      const props = (f.properties ?? {}) as Record<string, unknown>;
      const areaCode = String(
        props.areaCode ?? props.AREA_SHORT_CODE ?? props.AREA_S_CD ?? props.id ?? ''
      );
      const areaName = String(
        props.name ?? props.AREA_NAME ?? props.NEIGHBOURHOOD ?? ''
      ).toLowerCase();

      return (
        (target.areaCode && areaCode === target.areaCode) ||
        (target.id && areaCode === target.id) ||
        (target.name && areaName === target.name.toLowerCase())
      );
    });

    if (matchIndex >= 0) {
      const featureId = features[matchIndex].id ?? matchIndex;
      selectedNeighbourhoodFeatureIdRef.current = featureId;
      map.setFeatureState(
        { source: 'neighbourhoods', id: featureId },
        { selected: true }
      );
    }

    // Show dashed walkshed ring ONLY for the active MTSA station
    const activeStation =
      selectedResult?.draftMtsa?.inMtsa && selectedResult.draftMtsa.stationName
        ? selectedResult.draftMtsa.stationName
        : '__none__';
    if (map.getLayer('mtsa-walkshed-active-fill')) {
      map.setFilter('mtsa-walkshed-active-fill', ['==', ['get', 'stationName'], activeStation]);
    }
    if (map.getLayer('mtsa-walkshed-active-ring')) {
      map.setFilter('mtsa-walkshed-active-ring', ['==', ['get', 'stationName'], activeStation]);
    }
  }, [selectedResult]);

  // Keep 3D clay buildings layer stable across parcel selections & envelope toggles
  const buildingsLayer = useMemo(() => {
    if (!tilesReady) return null;
    return createClayBuildingsLayer({
      bounds: tileBounds,
      elevationScale: is3D ? 1 : 0,
    });
  }, [is3D, tilesReady, tileBounds]);

  // Recompute Deck.gl layer stack when buildings/envelope/labels/3D state changes
  const deckLayers = useMemo(() => {
    const layers = [];
    if (buildingsLayer) {
      layers.push(buildingsLayer);
    }
    const activeStationName =
      selectedResult?.draftMtsa?.inMtsa && selectedResult.draftMtsa.stationName
        ? selectedResult.draftMtsa.stationName
        : null;
    layers.push(
      ...createEngravedLabelLayers({
        zoom: zoomLevel,
        stations,
        neighbourhoods: neighbourhoodLabels,
        activeStationName,
      })
    );
    layers.push(
      ...createEnvelopeLayers({
        selectedResult,
        showEnvelope,
        is3D,
        sunHour,
      })
    );
    return layers;
  }, [
    buildingsLayer,
    zoomLevel,
    stations,
    neighbourhoodLabels,
    selectedResult,
    showEnvelope,
    is3D,
    sunHour,
  ]);

  // Update persistent LightingEffect in place when sunHour changes (no shadow-map teardown)
  useEffect(() => {
    const controller = lightingControllerRef.current;
    const overlay = overlayRef.current;
    if (!controller || !overlay) return;
    controller.update(sunHour);
    overlay.setProps({ layers: deckLayers });
    mapRef.current?.triggerRepaint();
  }, [sunHour, deckLayers]);

  // Expose imperative camera & mode controls to App / UI chrome
  useImperativeHandle(
    ref,
    () => {
      const reducedMotion = () =>
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

      return {
        flyToNeighbourhood(
          bbox: [number, number, number, number],
          centroid: [number, number]
        ) {
          const map = mapRef.current;
          if (!map) return;

          const [west, south, east, north] = bbox;
          const validBbox =
            Number.isFinite(west) &&
            Number.isFinite(south) &&
            Number.isFinite(east) &&
            Number.isFinite(north) &&
            east > west &&
            north > south;

          const duration = reducedMotion() ? 1 : 1250;

          if (validBbox) {
            map.fitBounds(
              [
                [west, south],
                [east, north],
              ],
              {
                padding: { top: 88, bottom: 88, left: 88, right: 380 },
                pitch: is3DRef.current ? 56 : 0,
                duration,
                easing: easeOutCubic,
                maxZoom: 15.2,
                essential: true,
              }
            );
          } else {
            map.flyTo({
              center: centroid,
              zoom: 14.2,
              pitch: is3DRef.current ? 56 : 0,
              duration,
              curve: 1.3,
              easing: easeOutCubic,
              essential: true,
            });
          }
        },

        flyToParcel(coordinates: [number, number], zoom = 16.4) {
          const map = mapRef.current;
          if (!map) return;
          map.flyTo({
            center: coordinates,
            zoom,
            pitch: is3DRef.current ? 58 : 0,
            duration: reducedMotion() ? 1 : 1150,
            curve: 1.28,
            easing: easeOutCubic,
            essential: true,
          });
        },

        resetNorth() {
          const map = mapRef.current;
          if (!map) return;
          map.easeTo({
            bearing: 0,
            duration: reducedMotion() ? 1 : 650,
            easing: easeOutCubic,
            essential: true,
          });
        },

        toggle3D() {
          const map = mapRef.current;
          const next3D = !is3DRef.current;
          is3DRef.current = next3D;
          setIs3D(next3D);

          if (map) {
            map.easeTo({
              pitch: next3D ? 56 : 0,
              bearing: next3D ? map.getBearing() : 0,
              duration: reducedMotion() ? 1 : 750,
              easing: easeOutCubic,
              essential: true,
            });
          }
        },

        getIs3D() {
          return is3DRef.current;
        },
      };
    },
    []
  );

  return (
    <div
      ref={containerRef}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        backgroundColor: CLAY_PALETTE.plinth,
        cursor: 'grab',
      }}
      aria-label="3D Architectural Clay Map of Toronto"
    />
  );
});

export default ClayMap;
