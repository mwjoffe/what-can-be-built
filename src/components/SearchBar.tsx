import { useEffect, useMemo, useRef, useState } from 'react';
import { searchPlaces } from '../api/client';
import type { NeighbourhoodSummary, SearchResult } from '../types/civic';

interface SearchBarProps {
  neighbourhoods: NeighbourhoodSummary[];
  onSelectResult: (item: SearchResult) => void;
  disabled?: boolean;
}

interface GroupedResults {
  label: string;
  items: SearchResult[];
}

function neighbourhoodToSearchResult(n: NeighbourhoodSummary): SearchResult {
  const parts: string[] = [];
  if (n.dominantZones.length > 0) {
    parts.push(n.dominantZones.slice(0, 2).join(', '));
  }
  if (n.hasMtsa && n.mtsaStations.length > 0) {
    parts.push(`${n.mtsaStations.length} MTSA`);
  }
  return {
    id: `neighbourhood:${n.id}`,
    label: n.name,
    sublabel: parts.join(' · ') || 'Toronto Neighbourhood',
    kind: 'neighbourhood',
    coordinates: n.centroid,
    bbox: n.bbox,
    neighbourhoodId: n.id,
  };
}

export function SearchBar({ neighbourhoods, onSelectResult, disabled = false }: SearchBarProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const sortedNeighbourhoodItems = useMemo(() => {
    return [...neighbourhoods]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(neighbourhoodToSearchResult);
  }, [neighbourhoods]);

  // Global "/" shortcut to focus search bar
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (disabled) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.key === '/' && !isTyping && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [disabled]);

  // Close dropdown on outside pointer down
  useEffect(() => {
    function handlePointerDown(e: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  // Debounced /api/search query
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setLoading(false);
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    setLoading(true);

    const timer = window.setTimeout(async () => {
      try {
        const data = await searchPlaces(trimmed, controller.signal);
        if (!controller.signal.aborted) {
          setResults(data);
          setActiveIndex(data.length > 0 ? 0 : -1);
          setLoading(false);
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setResults([]);
          setLoading(false);
        }
      }
    }, 140);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const groups: GroupedResults[] = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      if (sortedNeighbourhoodItems.length === 0) return [];
      return [
        {
          label: `${sortedNeighbourhoodItems.length} Neighbourhoods`,
          items: sortedNeighbourhoodItems,
        },
      ];
    }

    const byKind: Record<SearchResult['kind'], SearchResult[]> = {
      neighbourhood: [],
      station: [],
      address: [],
    };
    for (const item of results) {
      byKind[item.kind].push(item);
    }

    const out: GroupedResults[] = [];
    if (byKind.neighbourhood.length > 0) {
      out.push({ label: 'Neighbourhoods', items: byKind.neighbourhood });
    }
    if (byKind.station.length > 0) {
      out.push({ label: 'Transit Stations', items: byKind.station });
    }
    if (byKind.address.length > 0) {
      out.push({ label: 'Addresses', items: byKind.address });
    }
    return out;
  }, [query, results, sortedNeighbourhoodItems]);

  const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  function handleSelect(item: SearchResult) {
    setQuery(item.label);
    setOpen(false);
    setActiveIndex(-1);
    inputRef.current?.blur();
    onSelectResult(item);
  }

  function handleClear() {
    setQuery('');
    setResults([]);
    setActiveIndex(-1);
    inputRef.current?.focus();
    setOpen(true);
  }

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (query) {
        setQuery('');
        setResults([]);
        setActiveIndex(-1);
      } else {
        setOpen(false);
        inputRef.current?.blur();
      }
      return;
    }

    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (flatItems.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % flatItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flatItems.length === 0) return;
      setActiveIndex((prev) => (prev <= 0 ? flatItems.length - 1 : prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = activeIndex >= 0 ? flatItems[activeIndex] : flatItems[0];
      if (chosen) {
        handleSelect(chosen);
      }
    }
  }

  const trimmedQuery = query.trim();
  const showDropdown = open && (groups.length > 0 || (trimmedQuery.length > 0 && !loading));

  let runningIndex = 0;

  return (
    <div ref={containerRef} className="search-anchor">
      <div className="search-field">
        <span className="search-icon" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <circle cx="7.25" cy="7.25" r="5" stroke="currentColor" strokeWidth="1.4" />
            <path d="M11 11L14 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </span>

        <input
          ref={inputRef}
          type="text"
          className="search-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleInputKeyDown}
          placeholder="Search address or neighbourhood"
          aria-label="Search Toronto address or neighbourhood"
          aria-expanded={showDropdown}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
        />

        {query ? (
          <button
            type="button"
            className="search-clear-btn"
            onClick={handleClear}
            aria-label="Clear search"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M3 3L9 9M9 3L3 9"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </button>
        ) : (
          <kbd className="search-shortcut" aria-hidden="true">
            /
          </kbd>
        )}
      </div>

      {showDropdown && (
        <div className="search-dropdown" role="listbox">
          {groups.length > 0 ? (
            groups.map((group) => (
              <div key={group.label} className="search-group">
                <div className="search-group-label">{group.label}</div>
                {group.items.map((item) => {
                  const idx = runningIndex++;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      data-active={isActive ? 'true' : undefined}
                      className="search-item"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(item)}
                    >
                      <span className="search-item-main">
                        <span className="search-item-label">{item.label}</span>
                        {item.sublabel && (
                          <span className="search-item-sublabel">{item.sublabel}</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          ) : (
            <div className="search-empty">No Toronto locations found for “{trimmedQuery}”.</div>
          )}
        </div>
      )}
    </div>
  );
}
