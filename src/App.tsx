import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TouchEvent as ReactTouchEvent } from 'react';
import { CelestialStrip } from './components/CelestialStrip';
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
import { WaveCurve } from './components/WaveCurve';
import {
  fetchMarineData,
  formatCoordinates,
  getCurrentPosition,
  reverseGeocode,
} from './lib/api';
import { computeCelestialTimes } from './lib/celestial';
import { buildTideForecast } from './lib/tideMath';
import type {
  DayOffset,
  GeocodingResult,
  LocationTarget,
  MarineApiResponse,
  TidePoint,
  Unit,
} from './types/tide';

type AppStatus = 'loading' | 'ready' | 'location-unavailable' | 'inland' | 'error';

const UNIT_STORAGE_KEY = 'tide.unit';
const CLOCK_REFRESH_MS = 60_000;
const SWIPE_MIN_DISTANCE_PX = 48;
const SWIPE_DIRECTION_RATIO = 1.3;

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
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const [unit, setUnit] = useState<Unit>(readStoredUnit);
  const [location, setLocation] = useState<LocationTarget | null>(null);
  const [status, setStatus] = useState<AppStatus>('loading');
  const [marineResponse, setMarineResponse] = useState<MarineApiResponse | null>(null);
  const [selectedDay, setSelectedDay] = useState<DayOffset>(0);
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
      const nextForecast = buildTideForecast(data, fetchedAt, 0);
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
      setSelectedDay(0);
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
    setSelectedDay(0);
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

  const todayForecast = useMemo(
    () => (marineResponse ? buildTideForecast(marineResponse, nowMs, 0) : null),
    [marineResponse, nowMs],
  );

  const tomorrowForecast = useMemo(
    () => (marineResponse ? buildTideForecast(marineResponse, nowMs, 1) : null),
    [marineResponse, nowMs],
  );

  const hasTomorrow = tomorrowForecast !== null;
  const effectiveDay: DayOffset = selectedDay === 1 && tomorrowForecast ? 1 : 0;
  const forecast = effectiveDay === 1 ? tomorrowForecast : todayForecast;
  const celestial = useMemo(
    () =>
      forecast && marineResponse && location
        ? computeCelestialTimes(
            location.latitude,
            location.longitude,
            forecast.dateKey,
            marineResponse.utc_offset_seconds,
          )
        : null,
    [forecast, location, marineResponse],
  );
  const effectivePreviewPoint = selectedDay === 1 && !hasTomorrow ? null : previewPoint;

  useEffect(() => {
    if (selectedDay === 1 && !hasTomorrow) {
      setSelectedDay(0);
      setPreviewPoint(null);
    }
  }, [hasTomorrow, selectedDay]);

  const handleSelectDay = useCallback(
    (day: DayOffset) => {
      if (day === 1 && !hasTomorrow) {
        return;
      }
      setSelectedDay(day);
      setPreviewPoint(null);
    },
    [hasTomorrow],
  );

  const handleTouchStart = useCallback(
    (event: ReactTouchEvent<HTMLElement>) => {
      if (status !== 'ready' || !forecast || event.touches.length !== 1) {
        swipeStartRef.current = null;
        return;
      }
      if (
        event.target instanceof Element &&
        event.target.closest('[data-scrub-surface="true"]') !== null
      ) {
        swipeStartRef.current = null;
        return;
      }
      const touch = event.touches[0];
      if (!touch) {
        swipeStartRef.current = null;
        return;
      }
      swipeStartRef.current = { x: touch.clientX, y: touch.clientY };
    },
    [forecast, status],
  );

  const handleTouchEnd = useCallback(
    (event: ReactTouchEvent<HTMLElement>) => {
      const start = swipeStartRef.current;
      swipeStartRef.current = null;
      if (!start || status !== 'ready' || !forecast) {
        return;
      }
      const touch = event.changedTouches[0];
      if (!touch) {
        return;
      }
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (
        Math.abs(dx) < SWIPE_MIN_DISTANCE_PX ||
        Math.abs(dx) <= Math.abs(dy) * SWIPE_DIRECTION_RATIO
      ) {
        return;
      }
      if (dx <= -SWIPE_MIN_DISTANCE_PX) {
        if (hasTomorrow) {
          handleSelectDay(1);
        }
      } else if (dx >= SWIPE_MIN_DISTANCE_PX) {
        handleSelectDay(0);
      }
    },
    [forecast, handleSelectDay, hasTomorrow, status],
  );

  const handleTouchCancel = useCallback(() => {
    swipeStartRef.current = null;
  }, []);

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

      <main
        className="app-main"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
      >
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
            <div className="day-switcher" role="group" aria-label="Forecast day">
              <button
                type="button"
                className="day-switcher-button"
                aria-pressed={effectiveDay === 0}
                onClick={() => handleSelectDay(0)}
              >
                Today
              </button>
              <button
                type="button"
                className="day-switcher-button"
                aria-pressed={effectiveDay === 1}
                disabled={!hasTomorrow}
                onClick={() => handleSelectDay(1)}
              >
                Tomorrow
              </button>
            </div>
            <TideHero forecast={forecast} unit={unit} previewPoint={effectivePreviewPoint} />
            <TideCurve
              forecast={forecast}
              unit={unit}
              previewPoint={effectivePreviewPoint}
              onPreviewChange={setPreviewPoint}
              nightIntervals={celestial?.nightIntervals}
            />
            <WaveCurve
              forecast={forecast}
              unit={unit}
              previewPoint={effectivePreviewPoint}
              onPreviewChange={setPreviewPoint}
            />
            {celestial ? <CelestialStrip celestial={celestial} dayOffset={effectiveDay} /> : null}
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
