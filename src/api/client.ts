import {
  staticFetchNeighbourhoodDetail,
  staticFetchNeighbourhoods,
  staticLookupPoint,
  staticSearchPlaces,
} from '../lib/staticLookup';
import type { LookupResult, NeighbourhoodSummary, SearchResult } from '../types/civic';

const IS_STATIC = import.meta.env.VITE_STATIC === 'true';
const API_BASE = '/api';

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    signal,
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { error?: string; message?: string };
      if (body.error) message = body.error;
      else if (body.message) message = body.message;
    } catch {
      // Ignore non-JSON error bodies.
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export async function fetchNeighbourhoods(signal?: AbortSignal): Promise<NeighbourhoodSummary[]> {
  if (IS_STATIC) return staticFetchNeighbourhoods();
  return fetchJson<NeighbourhoodSummary[]>(`${API_BASE}/neighbourhoods`, signal);
}

export async function fetchNeighbourhoodDetail(
  id: string,
  signal?: AbortSignal,
): Promise<LookupResult> {
  if (IS_STATIC) return staticFetchNeighbourhoodDetail(id);
  return fetchJson<LookupResult>(
    `${API_BASE}/neighbourhood/${encodeURIComponent(id)}`,
    signal,
  );
}

export async function lookupPoint(
  lat: number,
  lng: number,
  signal?: AbortSignal,
): Promise<LookupResult> {
  if (IS_STATIC) return staticLookupPoint(lat, lng);
  const params = new URLSearchParams({
    lat: lat.toFixed(6),
    lng: lng.toFixed(6),
  });
  return fetchJson<LookupResult>(`${API_BASE}/lookup?${params.toString()}`, signal);
}

export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<SearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  if (IS_STATIC) return staticSearchPlaces(trimmed);
  const params = new URLSearchParams({ q: trimmed });
  return fetchJson<SearchResult[]>(`${API_BASE}/search?${params.toString()}`, signal);
}

export async function checkHealth(
  signal?: AbortSignal,
): Promise<{ ok: boolean; datasets?: unknown }> {
  if (IS_STATIC) return { ok: true };
  return fetchJson<{ ok: boolean; datasets?: unknown }>(`${API_BASE}/health`, signal);
}
