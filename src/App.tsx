import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ErrorNotice,
  InlandNotice,
  LoadingSkeleton,
  LocationPrompt,
  type QuickPickCity,
} from './components/FallbackStates';
import { LocationBar } from './components/LocationBar';
import { TideCurve } from './components/TideCurve';
import { TideHero } from './components/TideHero';
import { TideTimeline } from './components/TideTimeline';
import {
  fetchMarineData,
  formatCoordinates,
  getCurrentPosition,
  reverseGeocode,
} from './lib/api';
import { buildTideForecast } from './lib/tideMath';
import type {
  GeocodingResult,
  LocationTarget,
  MarineApiResponse,
  TidePoint,
  Unit,
} from './types/tide';

type AppStatus = 'loading' | 'ready' | 'location-unavailable' | 'inland' | 'error';

const UNIT_STORAGE_KEY = 'tide.unit';
const CLOCK_REFRESH_MS = 60_000;

function readStoredUnit(): Unit {
  try {
    return window.localStorage.getItem(UNIT_STORAGE_KEY) === 'ft' ? 'ft' : 'm';
  } catch {
    return 'm';
  }
}

function writeStoredUnit(unit: Unit): void {
  try {
    window.localStorage.setItem(UNIT_STORAGE_KEY, unit);
  } catch {
    // Storage may be unavailable in restricted browsing modes.
  }
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) {
    return true;
  }
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) {
    return error.name === 'AbortError';
  }
  return error instanceof Error && error.name === 'AbortError';
}

function formatCitySubtitle(city: GeocodingResult): string | undefined {
  const parts: string[] = [];
  if (city.admin1 && city.admin1 !== city.name) {
    parts.push(city.admin1);
  }
  const region = city.country || city.countryCode;
  if (region && !parts.includes(region)) {
    parts.push(region);
  }
  return parts.length > 0 ? parts.join(', ') : undefined;
}

export function App() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeControllerRef = useRef<AbortController | null>(null);

  const [unit, setUnit] = useState<Unit>(readStoredUnit);
  const [location, setLocation] = useState<LocationTarget | null>(null);
  const [status, setStatus] = useState<AppStatus>('loading');
  const [marineResponse, setMarineResponse] = useState<MarineApiResponse | null>(null);
  const [previewPoint, setPreviewPoint] = useState<TidePoint | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [focusTick, setFocusTick] = useState(0);

  const beginRequest = useCallback((): AbortController => {
    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    return controller;
  }, []);

  const isCurrentRequest = useCallback(
    (controller: AbortController): boolean =>
      !controller.signal.aborted && activeControllerRef.current === controller,
    [],
  );

  const applyMarineResponse = useCallback(
    (data: MarineApiResponse, controller: AbortController) => {
      if (!isCurrentRequest(controller)) {
        return;
      }
      const fetchedAt = Date.now();
      const nextForecast = buildTideForecast(data, fetchedAt);
      if (!nextForecast) {
        setMarineResponse(null);
        setStatus('inland');
        return;
      }
      setNowMs(fetchedAt);
      setMarineResponse(data);
      setStatus('ready');
    },
    [isCurrentRequest],
  );

  const loadLocation = useCallback(
    async (target: LocationTarget) => {
      const controller = beginRequest();
      setLocation(target);
      setPreviewPoint(null);
      setMarineResponse(null);
      setStatus('loading');

      try {
        const data = await fetchMarineData(
          target.latitude,
          target.longitude,
          controller.signal,
        );
        applyMarineResponse(data, controller);
      } catch (error: unknown) {
        if (!isCurrentRequest(controller) || isAbortError(error, controller.signal)) {
          return;
        }
        setMarineResponse(null);
        setStatus('error');
      }
    },
    [applyMarineResponse, beginRequest, isCurrentRequest],
  );

  const loadCurrentLocation = useCallback(async () => {
    const controller = beginRequest();
    setPreviewPoint(null);
    setMarineResponse(null);
    setStatus('loading');

    let coords: { latitude: number; longitude: number };
    try {
      coords = await getCurrentPosition();
    } catch {
      if (!isCurrentRequest(controller)) {
        return;
      }
      setLocation(null);
      setStatus('location-unavailable');
      setFocusTick((tick) => tick + 1);
      return;
    }

    if (!isCurrentRequest(controller)) {
      return;
    }

    const gpsTarget: LocationTarget = {
      name: formatCoordinates(coords.latitude, coords.longitude),
      latitude: coords.latitude,
      longitude: coords.longitude,
      source: 'gps',
    };
    setLocation(gpsTarget);

    const reversePromise = reverseGeocode(
      coords.latitude,
      coords.longitude,
      controller.signal,
    )
      .then((resolvedName) => {
        if (!isCurrentRequest(controller)) {
          return;
        }
        const trimmed = resolvedName.trim();
        if (!trimmed) {
          return;
        }
        setLocation((prev) =>
          prev && prev.source === 'gps' ? { ...prev, name: trimmed } : prev,
        );
      })
      .catch((error: unknown) => {
        if (!isCurrentRequest(controller) || isAbortError(error, controller.signal)) {
          return;
        }
        // Keep formatted coordinates when reverse geocoding fails.
      });

    const marinePromise = fetchMarineData(
      coords.latitude,
      coords.longitude,
      controller.signal,
    )
      .then((data) => {
        applyMarineResponse(data, controller);
      })
      .catch((error: unknown) => {
        if (!isCurrentRequest(controller) || isAbortError(error, controller.signal)) {
          return;
        }
        setMarineResponse(null);
        setStatus('error');
      });

    await Promise.all([reversePromise, marinePromise]);
  }, [applyMarineResponse, beginRequest, isCurrentRequest]);

  useEffect(() => {
    void loadCurrentLocation();
    return () => {
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
    };
  }, [loadCurrentLocation]);

  useEffect(() => {
    if (status === 'location-unavailable' && focusTick > 0) {
      inputRef.current?.focus();
    }
  }, [status, focusTick]);

  useEffect(() => {
    if (status !== 'ready' || !marineResponse) {
      return;
    }
    const timerId = window.setInterval(() => {
      setNowMs(Date.now());
    }, CLOCK_REFRESH_MS);
    return () => {
      window.clearInterval(timerId);
    };
  }, [status, marineResponse]);

  const forecast = useMemo(
    () => (marineResponse ? buildTideForecast(marineResponse, nowMs) : null),
    [marineResponse, nowMs],
  );

  const handleSelectCity = useCallback(
    (city: GeocodingResult) => {
      void loadLocation({
        name: city.name,
        subtitle: formatCitySubtitle(city),
        latitude: city.latitude,
        longitude: city.longitude,
        source: 'search',
      });
    },
    [loadLocation],
  );

  const handlePickQuickCity = useCallback(
    (city: QuickPickCity) => {
      void loadLocation({
        name: city.name,
        subtitle: city.subtitle,
        latitude: city.latitude,
        longitude: city.longitude,
        source: 'search',
      });
    },
    [loadLocation],
  );

  const handleUseCurrentLocation = useCallback(() => {
    void loadCurrentLocation();
  }, [loadCurrentLocation]);

  const handleRetry = useCallback(() => {
    if (location) {
      void loadLocation(location);
      return;
    }
    void loadCurrentLocation();
  }, [loadCurrentLocation, loadLocation, location]);

  const handleToggleUnit = useCallback((nextUnit: Unit) => {
    setUnit(nextUnit);
    writeStoredUnit(nextUnit);
  }, []);

  return (
    <div className="app-shell">
      <LocationBar
        locationName={location?.name ?? ''}
        locationSubtitle={location?.subtitle}
        isGpsActive={location?.source === 'gps'}
        unit={unit}
        onSelectCity={handleSelectCity}
        onUseCurrentLocation={handleUseCurrentLocation}
        onToggleUnit={handleToggleUnit}
        inputRef={inputRef}
      />

      <main className="app-main">
        {status === 'loading' ? <LoadingSkeleton /> : null}

        {status === 'location-unavailable' ? (
          <LocationPrompt onPickCity={handlePickQuickCity} />
        ) : null}

        {status === 'inland' ? (
          <InlandNotice cityName={location?.name ?? 'this location'} />
        ) : null}

        {status === 'error' ? <ErrorNotice onRetry={handleRetry} /> : null}

        {status === 'ready' && forecast ? (
          <>
            <TideHero forecast={forecast} unit={unit} previewPoint={previewPoint} />
            <TideCurve
              forecast={forecast}
              unit={unit}
              previewPoint={previewPoint}
              onPreviewChange={setPreviewPoint}
            />
            <TideTimeline forecast={forecast} unit={unit} />
          </>
        ) : null}

        {status === 'ready' && !forecast ? <ErrorNotice onRetry={handleRetry} /> : null}
      </main>

      <footer className="app-footnote">
        Mean sea level · Open-Meteo Marine · Not for navigation
      </footer>
    </div>
  );
}
