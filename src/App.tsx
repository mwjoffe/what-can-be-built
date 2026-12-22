import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchNeighbourhoodDetail,
  fetchNeighbourhoods,
  lookupPoint,
} from './api/client';
import { ExhibitToast } from './components/ExhibitToast';
import { MapControls } from './components/MapControls';
import { ScaleBar } from './components/ScaleBar';
import { SearchBar } from './components/SearchBar';
import { ZoningPlacard } from './components/ZoningPlacard';
import { ClayMap, type ClayMapHandle } from './map/ClayMap';
import type { LookupResult, NeighbourhoodSummary, SearchResult } from './types/civic';

const DEFAULT_SUN_HOUR = 14.5; // 2:30 PM
const EXHIBIT_TOAST_MS = 1500;

export function App() {
  const mapRef = useRef<ClayMapHandle>(null);
  const lookupAbortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [sunHour, setSunHour] = useState(DEFAULT_SUN_HOUR);
  const [showEnvelope, setShowEnvelope] = useState(false);
  const [selectedResult, setSelectedResult] = useState<LookupResult | null>(null);
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const [neighbourhoods, setNeighbourhoods] = useState<NeighbourhoodSummary[]>([]);
  const [is3D, setIs3D] = useState(true);
  const [bearing, setBearing] = useState(-16);
  const [zoom, setZoom] = useState(13.05);

  const [exhibitMode, setExhibitMode] = useState(false);
  const [showExhibitToast, setShowExhibitToast] = useState(false);

  // Load 158 neighbourhoods list once for the quiet search quick-list
  useEffect(() => {
    const controller = new AbortController();
    fetchNeighbourhoods(controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) {
          setNeighbourhoods(list);
        }
      })
      .catch(() => {
        // Non-fatal: search API still works when typing
      });
    return () => controller.abort();
  }, []);

  // Global Exhibit Mode ("H") and Escape shortcuts
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (isTyping) return;

      if ((e.key === 'h' || e.key === 'H') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setExhibitMode((prev) => {
          const next = !prev;
          if (toastTimerRef.current !== null) {
            window.clearTimeout(toastTimerRef.current);
            toastTimerRef.current = null;
          }
          if (next) {
            setShowExhibitToast(true);
            toastTimerRef.current = window.setTimeout(() => {
              setShowExhibitToast(false);
              toastTimerRef.current = null;
            }, EXHIBIT_TOAST_MS);
          } else {
            setShowExhibitToast(false);
          }
          return next;
        });
        return;
      }

      if (e.key === 'Escape') {
        if (exhibitMode) {
          e.preventDefault();
          setExhibitMode(false);
          setShowExhibitToast(false);
          if (toastTimerRef.current !== null) {
            window.clearTimeout(toastTimerRef.current);
            toastTimerRef.current = null;
          }
        } else if (selectedResult || lookupError) {
          e.preventDefault();
          lookupAbortRef.current?.abort();
          setSelectedResult(null);
          setLookupError(null);
          setLoadingLookup(false);
          setShowEnvelope(false);
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [exhibitMode, selectedResult, lookupError]);

  useEffect(() => {
    return () => {
      lookupAbortRef.current?.abort();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const runLookup = useCallback(async (fetcher: (signal: AbortSignal) => Promise<LookupResult>) => {
    lookupAbortRef.current?.abort();
    const controller = new AbortController();
    lookupAbortRef.current = controller;

    setLoadingLookup(true);
    setLookupError(null);

    try {
      const result = await fetcher(controller.signal);
      if (!controller.signal.aborted) {
        setSelectedResult(result);
        setLoadingLookup(false);
        if (!result.envelope) {
          setShowEnvelope(false);
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError' && !controller.signal.aborted) {
        setLookupError((err as Error).message || 'Unable to inspect this location.');
        setLoadingLookup(false);
      }
    }
  }, []);

  const handleSelectPoint = useCallback(
    (lng: number, lat: number) => {
      if (exhibitMode) return;
      void runLookup((signal) => lookupPoint(lat, lng, signal));
    },
    [exhibitMode, runLookup],
  );

  const handleSelectSearchResult = useCallback(
    (item: SearchResult) => {
      if (item.kind === 'neighbourhood' && item.neighbourhoodId) {
        const bbox: [number, number, number, number] = item.bbox ?? [
          item.coordinates[0] - 0.015,
          item.coordinates[1] - 0.01,
          item.coordinates[0] + 0.015,
          item.coordinates[1] + 0.01,
        ];
        mapRef.current?.flyToNeighbourhood(bbox, item.coordinates);
        setShowEnvelope(false);
        const neighbourhoodId = item.neighbourhoodId;
        void runLookup((signal) => fetchNeighbourhoodDetail(neighbourhoodId, signal));
        return;
      }

      const zoom = item.kind === 'station' ? 15.8 : 16.5;
      mapRef.current?.flyToParcel(item.coordinates, zoom);
      void runLookup((signal) =>
        lookupPoint(item.coordinates[1], item.coordinates[0], signal),
      );
    },
    [runLookup],
  );

  const handleViewChange = useCallback(
    (state: { pitch: number; bearing: number; zoom: number; is3D: boolean }) => {
      setIs3D(state.is3D);
      setBearing(state.bearing);
      setZoom(state.zoom);
    },
    [],
  );

  const handleToggle3D = useCallback(() => {
    mapRef.current?.toggle3D();
    if (mapRef.current) {
      setIs3D(mapRef.current.getIs3D());
    }
  }, []);

  const handleResetNorth = useCallback(() => {
    mapRef.current?.resetNorth();
  }, []);

  const handleClosePlacard = useCallback(() => {
    lookupAbortRef.current?.abort();
    setSelectedResult(null);
    setLookupError(null);
    setLoadingLookup(false);
    setShowEnvelope(false);
  }, []);

  return (
    <main className="clay-app">
      <div className="clay-canvas">
        <ClayMap
          ref={mapRef}
          sunHour={sunHour}
          showEnvelope={showEnvelope}
          selectedResult={selectedResult}
          onSelectPoint={handleSelectPoint}
          onViewChange={handleViewChange}
        />
      </div>

      <div className="clay-chrome" data-exhibit={exhibitMode ? 'true' : 'false'}>
        <SearchBar
          neighbourhoods={neighbourhoods}
          onSelectResult={handleSelectSearchResult}
          disabled={exhibitMode}
        />

        <ZoningPlacard
          result={selectedResult}
          loading={loadingLookup}
          error={lookupError}
          showEnvelope={showEnvelope}
          onToggleEnvelope={setShowEnvelope}
          onClose={handleClosePlacard}
        />

        <MapControls
          sunHour={sunHour}
          onSunHourChange={setSunHour}
          is3D={is3D}
          onToggle3D={handleToggle3D}
          bearing={bearing}
          onResetNorth={handleResetNorth}
        />

        <ScaleBar zoom={zoom} hidden={exhibitMode} />
      </div>

      <ExhibitToast visible={showExhibitToast} />
    </main>
  );
}

export default App;
