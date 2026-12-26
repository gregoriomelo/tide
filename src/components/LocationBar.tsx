import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from 'react';
import { searchCities } from '../lib/api';
import type { GeocodingResult, Unit } from '../types/tide';

const SEARCH_DEBOUNCE_MS = 250;
const MIN_SEARCH_LENGTH = 2;

export interface LocationBarProps {
  locationName: string;
  locationSubtitle?: string;
  isGpsActive: boolean;
  unit: Unit;
  onSelectCity: (city: GeocodingResult) => void;
  onUseCurrentLocation: () => void;
  onToggleUnit: (unit: Unit) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}

function isAbortError(error: unknown): boolean {
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) {
    return error.name === 'AbortError';
  }
  return error instanceof Error && error.name === 'AbortError';
}

function formatCityMeta(city: GeocodingResult): string {
  const parts: string[] = [];
  if (city.admin1 && city.admin1 !== city.name) {
    parts.push(city.admin1);
  }
  const region = city.country || city.countryCode;
  if (region && !parts.includes(region)) {
    parts.push(region);
  }
  return parts.join(', ');
}

export function LocationBar({
  locationName,
  locationSubtitle,
  isGpsActive,
  unit,
  onSelectCity,
  onUseCurrentLocation,
  onToggleUnit,
  inputRef,
}: LocationBarProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const justFocusedRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const listboxId = useId();
  const subtitleId = useId();

  const [inputValue, setInputValue] = useState(locationName);
  const [isDirty, setIsDirty] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [results, setResults] = useState<GeocodingResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState(false);

  const resetToLocationName = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setInputValue(locationName);
    setIsDirty(false);
    setIsOpen(false);
    setResults([]);
    setActiveIndex(-1);
    setIsSearching(false);
    setHasSearched(false);
    setSearchError(false);
  }, [locationName]);

  useEffect(() => {
    if (!isDirty) {
      setInputValue(locationName);
    }
  }, [locationName, isDirty]);

  useEffect(() => {
    if (!isDirty) {
      return;
    }

    const query = inputValue.trim();
    if (query.length < MIN_SEARCH_LENGTH) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setResults([]);
      setActiveIndex(-1);
      setIsSearching(false);
      setHasSearched(false);
      setSearchError(false);
      setIsOpen(false);
      return;
    }

    const timerId = window.setTimeout(() => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsSearching(true);
      setSearchError(false);
      setIsOpen(true);

      searchCities(query, controller.signal)
        .then((cities) => {
          if (controller.signal.aborted) {
            return;
          }
          setResults(cities);
          setActiveIndex(cities.length > 0 ? 0 : -1);
          setIsSearching(false);
          setHasSearched(true);
          setIsOpen(true);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted || isAbortError(error)) {
            return;
          }
          setResults([]);
          setActiveIndex(-1);
          setIsSearching(false);
          setHasSearched(true);
          setSearchError(true);
          setIsOpen(true);
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timerId);
      abortControllerRef.current?.abort();
    };
  }, [inputValue, isDirty]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleOutsidePointer = (event: globalThis.MouseEvent) => {
      const container = containerRef.current;
      if (container && !container.contains(event.target as Node)) {
        resetToLocationName();
      }
    };

    document.addEventListener('mousedown', handleOutsidePointer);
    return () => {
      document.removeEventListener('mousedown', handleOutsidePointer);
    };
  }, [isOpen, resetToLocationName]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const showDropdown =
    isOpen && isDirty && inputValue.trim().length >= MIN_SEARCH_LENGTH;

  const getOptionId = (index: number) => `${listboxId}-option-${index}`;

  const activeDescendantId =
    showDropdown && activeIndex >= 0 && results[activeIndex]
      ? getOptionId(activeIndex)
      : undefined;

  const handleSelectCity = (city: GeocodingResult) => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setInputValue(city.name);
    setIsDirty(false);
    setIsOpen(false);
    setResults([]);
    setActiveIndex(-1);
    setIsSearching(false);
    setHasSearched(false);
    setSearchError(false);

    onSelectCity(city);

    const active = document.activeElement;
    if (active instanceof HTMLInputElement && containerRef.current?.contains(active)) {
      active.blur();
    }
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextValue = event.target.value;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setInputValue(nextValue);
    setIsDirty(true);
    setIsOpen(false);
    setResults([]);
    setActiveIndex(-1);
    setIsSearching(false);
    setHasSearched(false);
    setSearchError(false);
  };

  const handleUseCurrentLocationClick = () => {
    resetToLocationName();
    onUseCurrentLocation();
  };

  const handleMouseDown = (event: MouseEvent<HTMLInputElement>) => {
    if (document.activeElement !== event.currentTarget) {
      justFocusedRef.current = true;
    }
  };

  const handleFocus = (event: React.FocusEvent<HTMLInputElement>) => {
    event.currentTarget.select();
  };

  const handleMouseUp = (event: MouseEvent<HTMLInputElement>) => {
    if (justFocusedRef.current) {
      justFocusedRef.current = false;
      event.preventDefault();
    }
  };

  const handleBlur = () => {
    justFocusedRef.current = false;
    resetToLocationName();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      if (results.length > 0) {
        event.preventDefault();
        if (!showDropdown) {
          setIsOpen(true);
        }
        setActiveIndex((prev) => (prev + 1) % results.length);
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      if (results.length > 0) {
        event.preventDefault();
        if (!showDropdown) {
          setIsOpen(true);
        }
        setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
      }
      return;
    }

    if (event.key === 'Enter') {
      if (showDropdown && results.length > 0) {
        const selected = results[activeIndex >= 0 ? activeIndex : 0];
        if (selected) {
          event.preventDefault();
          handleSelectCity(selected);
        }
      }
      return;
    }

    if (event.key === 'Escape') {
      if (showDropdown || isDirty) {
        event.preventDefault();
        resetToLocationName();
      }
    }
  };

  return (
    <header className="location-bar" ref={containerRef}>
      <div className="location-combobox">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          className="location-input"
          value={inputValue}
          placeholder="Enter a coastal city"
          aria-label="Enter a coastal city"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls={showDropdown ? listboxId : undefined}
          aria-activedescendant={activeDescendantId}
          aria-describedby={locationSubtitle ? subtitleId : undefined}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          onChange={handleInputChange}
          onMouseDown={handleMouseDown}
          onFocus={handleFocus}
          onMouseUp={handleMouseUp}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
        {locationSubtitle ? (
          <p className="location-subtitle" id={subtitleId}>
            {locationSubtitle}
          </p>
        ) : null}
      </div>

      {showDropdown ? (
        <ul
          id={listboxId}
          role="listbox"
          className="location-dropdown"
          aria-label="City suggestions"
        >
          {isSearching && results.length === 0 ? (
            <li className="location-status" role="presentation">
              Searching…
            </li>
          ) : null}

          {!isSearching && searchError ? (
            <li className="location-status" role="presentation">
              Unable to search cities right now.
            </li>
          ) : null}

          {!isSearching && !searchError && hasSearched && results.length === 0 ? (
            <li className="location-status" role="presentation">
              No matching cities found.
            </li>
          ) : null}

          {results.map((city, index) => {
            const meta = formatCityMeta(city);
            const isActive = index === activeIndex;
            return (
              <li
                key={city.id}
                id={getOptionId(index)}
                role="option"
                aria-selected={isActive}
                data-active={isActive}
                className="location-option"
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={(event) => {
                  event.preventDefault();
                }}
                onClick={() => handleSelectCity(city)}
              >
                <span className="location-option-name">{city.name}</span>
                {meta ? <span className="location-option-meta">{meta}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="location-actions">
        <button
          type="button"
          className={isGpsActive ? 'icon-button is-active' : 'icon-button'}
          aria-label="Use current location"
          aria-pressed={isGpsActive}
          title="Use current location"
          onClick={handleUseCurrentLocationClick}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="6" />
            <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
            <line x1="12" y1="2" x2="12" y2="5.5" />
            <line x1="12" y1="18.5" x2="12" y2="22" />
            <line x1="2" y1="12" x2="5.5" y2="12" />
            <line x1="18.5" y1="12" x2="22" y2="12" />
          </svg>
        </button>

        <div className="unit-toggle" role="group" aria-label="Height unit">
          <button
            type="button"
            className="unit-button"
            aria-pressed={unit === 'm'}
            onClick={() => onToggleUnit('m')}
          >
            m
          </button>
          <span className="unit-divider" aria-hidden="true">
            |
          </span>
          <button
            type="button"
            className="unit-button"
            aria-pressed={unit === 'ft'}
            onClick={() => onToggleUnit('ft')}
          >
            ft
          </button>
        </div>
      </div>
    </header>
  );
}
