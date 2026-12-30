import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  GeocodingResult,
  StationTidePayload,
  TableEvent,
  WaveApiResponse,
} from './types/tide';

const mockGetCurrentPosition = vi.fn<
  (timeoutMs?: number) => Promise<{ latitude: number; longitude: number }>
>();
const mockReverseGeocode = vi.fn<
  (latitude: number, longitude: number, signal?: AbortSignal) => Promise<string>
>();
const mockFetchWaveData = vi.fn<
  (latitude: number, longitude: number, signal?: AbortSignal) => Promise<WaveApiResponse>
>();
const mockSearchCities = vi.fn<
  (query: string, signal?: AbortSignal) => Promise<GeocodingResult[]>
>();
const mockLoadNearestStation = vi.fn<
  (
    latitude: number,
    longitude: number,
    signal?: AbortSignal,
  ) => Promise<StationTidePayload | null>
>();

vi.mock('./lib/api', async () => {
  const actual = await vi.importActual<typeof import('./lib/api')>('./lib/api');
  return {
    ...actual,
    getCurrentPosition: (timeoutMs?: number) => mockGetCurrentPosition(timeoutMs),
    reverseGeocode: (latitude: number, longitude: number, signal?: AbortSignal) =>
      mockReverseGeocode(latitude, longitude, signal),
    fetchWaveData: (latitude: number, longitude: number, signal?: AbortSignal) =>
      mockFetchWaveData(latitude, longitude, signal),
    searchCities: (query: string, signal?: AbortSignal) => mockSearchCities(query, signal),
  };
});

vi.mock('./lib/stationApi', async () => {
  const actual = await vi.importActual<typeof import('./lib/stationApi')>('./lib/stationApi');
  return {
    ...actual,
    loadNearestStation: (latitude: number, longitude: number, signal?: AbortSignal) =>
      mockLoadNearestStation(latitude, longitude, signal),
  };
});

import { App } from './App';

function createStationPayload(options?: {
  highMeters?: number;
  lowMeters?: number;
  stationName?: string;
  distanceKm?: number;
  source?: string;
  timeZone?: string;
  table?: TableEvent[] | null;
}): StationTidePayload {
  const highMeters = options?.highMeters ?? 1.3;
  const lowMeters = options?.lowMeters ?? 0.2;
  const dates = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29'];
  const defaultTable: TableEvent[] = [];

  // Repeating High at 01:00 / 13:00 and Low at 07:00 / 19:00 UTC.
  for (const date of dates) {
    defaultTable.push(
      { t: Date.parse(`${date}T01:00:00Z`), h: highMeters, high: true },
      { t: Date.parse(`${date}T07:00:00Z`), h: lowMeters, high: false },
      { t: Date.parse(`${date}T13:00:00Z`), h: highMeters, high: true },
      { t: Date.parse(`${date}T19:00:00Z`), h: lowMeters, high: false },
    );
  }

  return {
    station: {
      tz: options?.timeZone ?? 'UTC',
      src: options?.source ?? 'Marinha do Brasil',
      z0: (highMeters + lowMeters) / 2,
      lo: lowMeters,
      hi: highMeters,
      c: [],
    },
    stationName: options?.stationName ?? 'Ilha Fiscal, RJ',
    distanceKm: options?.distanceKm ?? 0.4,
    table: options?.table === undefined ? defaultTable : options.table,
  };
}

function createWaveResponse(options?: {
  waveHeight?: number | null;
  waveHeights?: (hour: number, dayIndex: number) => number | null;
}): WaveApiResponse {
  const waveHeight = options?.waveHeight === undefined ? 0.8 : options.waveHeight;
  const waveHeights = options?.waveHeights;
  const dates = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'];
  const time: string[] = [];
  const waves: (number | null)[] = [];

  for (let dayIndex = 0; dayIndex < dates.length; dayIndex += 1) {
    const date = dates[dayIndex];
    for (let hour = 0; hour < 24; hour += 1) {
      time.push(`${date}T${String(hour).padStart(2, '0')}:00`);
      waves.push(waveHeights ? waveHeights(hour, dayIndex) : waveHeight);
    }
  }

  return {
    utc_offset_seconds: 0,
    hourly: {
      time,
      wave_height: waves,
    },
  };
}

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('App', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-26T09:00:00Z'));
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      writable: true,
      value: createMemoryStorage(),
    });
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('loads current location on mount and renders hero, chart-datum curve with night shading, waves, celestial strip, and station footnote', async () => {
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockLoadNearestStation.mockResolvedValue(
      createStationPayload({
        highMeters: 1.3,
        lowMeters: 0.2,
        stationName: 'Ilha Fiscal, RJ',
        distanceKm: 0.4,
        source: 'Marinha do Brasil',
      }),
    );
    mockFetchWaveData.mockResolvedValue(createWaveResponse({ waveHeight: 0.8 }));

    render(<App />);

    expect(mockGetCurrentPosition).toHaveBeenCalledTimes(1);

    const cityInput = await screen.findByRole('combobox', { name: 'Enter a coastal city' });
    await waitFor(() => {
      expect(cityInput).toHaveValue('Rio de Janeiro, BR');
    });

    expect(mockReverseGeocode).toHaveBeenCalledWith(
      -22.9068,
      -43.1729,
      expect.any(AbortSignal),
    );
    expect(mockLoadNearestStation).toHaveBeenCalledWith(
      -22.9068,
      -43.1729,
      expect.any(AbortSignal),
    );
    expect(mockFetchWaveData).toHaveBeenCalledWith(
      -22.9068,
      -43.1729,
      expect.any(AbortSignal),
    );

    const hero = await screen.findByRole('region', { name: 'Current tide' });
    expect(within(hero).getByText('Rising')).toBeInTheDocument();
    expect(within(hero).getByText('0.47 m')).toBeInTheDocument();
    expect(within(hero).getByText(/TIDE NOW · 09:00 UTC/)).toBeInTheDocument();

    const tideSvg = screen.getByRole('img', { name: /24-hour tide curve/i });
    expect(within(tideSvg).getAllByText('1.30 m')).toHaveLength(2);
    expect(within(tideSvg).getAllByText('0.20 m')).toHaveLength(2);
    expect(within(tideSvg).queryByText('+1.30 m')).not.toBeInTheDocument();
    expect(within(tideSvg).getByText('01:00')).toBeInTheDocument();
    expect(within(tideSvg).getByText('07:00')).toBeInTheDocument();
    expect(within(tideSvg).getByText('13:00')).toBeInTheDocument();
    expect(within(tideSvg).getByText('19:00')).toBeInTheDocument();
    expect(tideSvg.querySelectorAll('.tide-curve-night')).toHaveLength(2);
    expect(tideSvg.querySelector('[data-celestial-marker="sunrise"]')).toBeInTheDocument();
    expect(tideSvg.querySelector('[data-celestial-marker="sunset"]')).toBeInTheDocument();
    expect(tideSvg.querySelector('[data-celestial-marker="moonrise"]')).not.toBeInTheDocument();

    const waveSection = screen.getByRole('region', { name: "Today's wave height" });
    expect(within(waveSection).getByText('WAVES')).toBeInTheDocument();
    expect(within(waveSection).getByText('0.8 m')).toBeInTheDocument();

    expect(screen.queryByRole('region', { name: /tide turns/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();

    const celestial = screen.getByRole('region', { name: "Today's sun and moon times" });
    expect(within(celestial).getByText('Sunrise')).toBeInTheDocument();
    expect(within(celestial).getByText('08:07')).toBeInTheDocument();
    expect(within(celestial).getByText('Sunset')).toBeInTheDocument();
    expect(within(celestial).getByText('21:39')).toBeInTheDocument();
    expect(within(celestial).getByText('Moonrise')).toBeInTheDocument();
    expect(within(celestial).getByText('\u2014')).toBeInTheDocument();
    expect(within(celestial).getByText('No moonrise')).toBeInTheDocument();

    expect(
      screen.getByText('Ilha Fiscal, RJ (<1 km) · Marinha do Brasil · Chart datum · Not for navigation'),
    ).toBeInTheDocument();
  });

  it('shows LocationPrompt, focuses the city input, shows generic footer, and loads a quick-pick city with rounded km footnote when geolocation is denied', async () => {
    const user = userEvent.setup();
    mockGetCurrentPosition.mockRejectedValue(new Error('Permission denied'));
    mockLoadNearestStation.mockResolvedValue(
      createStationPayload({
        highMeters: 1.4,
        lowMeters: 0.2,
        stationName: 'Florianópolis, SC',
        distanceKm: 12.4,
        source: 'Marinha do Brasil',
      }),
    );
    mockFetchWaveData.mockResolvedValue(createWaveResponse({ waveHeight: 0.6 }));

    render(<App />);

    expect(
      await screen.findByText('Allow location or enter a coastal city'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Chart datum · Marinha do Brasil & Neaps · Not for navigation'),
    ).toBeInTheDocument();

    const cityInput = screen.getByRole('combobox', { name: 'Enter a coastal city' });
    await waitFor(() => {
      expect(cityInput).toHaveFocus();
    });

    await user.click(screen.getByRole('button', { name: 'Florianópolis' }));

    await waitFor(() => {
      expect(cityInput).toHaveValue('Florianópolis');
    });
    expect(mockLoadNearestStation).toHaveBeenCalledWith(
      -27.5954,
      -48.548,
      expect.any(AbortSignal),
    );
    expect(mockFetchWaveData).toHaveBeenCalledWith(
      -27.5954,
      -48.548,
      expect.any(AbortSignal),
    );

    const hero = await screen.findByRole('region', { name: 'Current tide' });
    expect(within(hero).getByText('Rising')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /24-hour tide curve/i })).toBeInTheDocument();
    expect(
      screen.getByText('Florianópolis, SC (12 km) · Marinha do Brasil · Chart datum · Not for navigation'),
    ).toBeInTheDocument();
  });

  it('switches cities via search dropdown and aborts in-flight previous station and wave requests', async () => {
    const user = userEvent.setup();
    const firstStation = createDeferred<StationTidePayload | null>();
    const firstWaves = createDeferred<WaveApiResponse>();
    let firstStationSignal: AbortSignal | undefined;
    let firstWaveSignal: AbortSignal | undefined;

    mockGetCurrentPosition.mockRejectedValue(new Error('Permission denied'));
    mockSearchCities.mockImplementation(async (query) => {
      if (query.toLowerCase().includes('lis')) {
        return [
          {
            id: 101,
            name: 'Lisbon',
            country: 'Portugal',
            countryCode: 'PT',
            latitude: 38.7223,
            longitude: -9.1393,
          },
        ];
      }
      return [
        {
          id: 202,
          name: 'Sydney',
          admin1: 'New South Wales',
          country: 'Australia',
          countryCode: 'AU',
          latitude: -33.8688,
          longitude: 151.2093,
        },
      ];
    });

    mockLoadNearestStation.mockImplementation((lat, _lon, signal) => {
      if (Math.abs(lat - 38.7223) < 0.01) {
        firstStationSignal = signal;
        return firstStation.promise;
      }
      return Promise.resolve(
        createStationPayload({
          highMeters: 1.8,
          lowMeters: 0.2,
          stationName: 'Fort Denison',
          distanceKm: 2.1,
          source: 'Neaps',
        }),
      );
    });

    mockFetchWaveData.mockImplementation((lat, _lon, signal) => {
      if (Math.abs(lat - 38.7223) < 0.01) {
        firstWaveSignal = signal;
        return firstWaves.promise;
      }
      return Promise.resolve(createWaveResponse({ waveHeight: 1.1 }));
    });

    render(<App />);

    const cityInput = await screen.findByRole('combobox', { name: 'Enter a coastal city' });
    await screen.findByText('Allow location or enter a coastal city');

    await user.type(cityInput, 'Lisbon');
    const lisbonOption = await screen.findByRole('option', { name: /Lisbon/i });
    await user.click(lisbonOption);

    await waitFor(() => {
      expect(mockLoadNearestStation).toHaveBeenCalledTimes(1);
      expect(mockFetchWaveData).toHaveBeenCalledTimes(1);
    });
    expect(firstStationSignal?.aborted).toBe(false);
    expect(firstWaveSignal?.aborted).toBe(false);

    await user.click(cityInput);
    await user.clear(cityInput);
    await user.type(cityInput, 'Sydney');
    const sydneyOption = await screen.findByRole('option', { name: /Sydney/i });
    await user.click(sydneyOption);

    await waitFor(() => {
      expect(firstStationSignal?.aborted).toBe(true);
      expect(firstWaveSignal?.aborted).toBe(true);
      expect(cityInput).toHaveValue('Sydney');
    });

    const hero = await screen.findByRole('region', { name: 'Current tide' });
    expect(within(hero).getByText('0.60 m')).toBeInTheDocument();

    // Resolving aborted stale station and wave responses must not overwrite Sydney's forecast.
    await act(async () => {
      firstStation.resolve(
        createStationPayload({
          highMeters: 0.9,
          lowMeters: 0.1,
          stationName: 'Cascais',
          distanceKm: 5,
          source: 'Neaps',
        }),
      );
      firstWaves.resolve(createWaveResponse({ waveHeight: 3.4 }));
      await Promise.all([firstStation.promise, firstWaves.promise]);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(within(hero).getByText('0.60 m')).toBeInTheDocument();
    expect(within(hero).queryByText('0.30 m')).not.toBeInTheDocument();
    expect(screen.getByText('1.1 m')).toBeInTheDocument();
    expect(screen.queryByText('3.4 m')).not.toBeInTheDocument();
    expect(cityInput).toHaveValue('Sydney');
  });

  it('renders InlandNotice when loadNearestStation returns null while keeping the city bar usable', async () => {
    const user = userEvent.setup();
    mockGetCurrentPosition.mockResolvedValue({ latitude: 40.4168, longitude: -3.7038 });
    mockReverseGeocode.mockResolvedValue('Madrid, ES');
    mockLoadNearestStation.mockResolvedValueOnce(null);
    mockFetchWaveData.mockResolvedValue(createWaveResponse({ waveHeight: 0.4 }));

    render(<App />);

    expect(
      await screen.findByText('No coastal tide data for Madrid, ES — try a coastal city nearby.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Chart datum · Marinha do Brasil & Neaps · Not for navigation'),
    ).toBeInTheDocument();

    const cityInput = await screen.findByRole('combobox', { name: 'Enter a coastal city' });
    expect(cityInput).toBeEnabled();
    await waitFor(() => {
      expect(cityInput).toHaveValue('Madrid, ES');
    });

    mockSearchCities.mockResolvedValue([
      {
        id: 303,
        name: 'Cascais',
        country: 'Portugal',
        countryCode: 'PT',
        latitude: 38.6979,
        longitude: -9.4215,
      },
    ]);
    mockLoadNearestStation.mockResolvedValueOnce(
      createStationPayload({
        highMeters: 1.3,
        lowMeters: 0.2,
        stationName: 'Cascais',
        distanceKm: 1.2,
        source: 'Neaps',
      }),
    );

    await user.click(cityInput);
    await user.clear(cityInput);
    await user.type(cityInput, 'Cascais');
    await user.click(await screen.findByRole('option', { name: /Cascais/i }));

    expect(await screen.findByRole('region', { name: 'Current tide' })).toBeInTheDocument();
  });

  it('renders station tides immediately without blocking on pending waves, then adds WaveCurve when waves resolve', async () => {
    const deferredWaves = createDeferred<WaveApiResponse>();
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockLoadNearestStation.mockResolvedValue(createStationPayload({ highMeters: 1.3, lowMeters: 0.2 }));
    mockFetchWaveData.mockReturnValue(deferredWaves.promise);

    render(<App />);

    const hero = await screen.findByRole('region', { name: 'Current tide' });
    expect(within(hero).getByText('0.47 m')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: "Today's sun and moon times" })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /wave height/i })).not.toBeInTheDocument();

    await act(async () => {
      deferredWaves.resolve(createWaveResponse({ waveHeight: 0.9 }));
      await deferredWaves.promise;
    });

    const waveSection = await screen.findByRole('region', { name: "Today's wave height" });
    expect(within(waveSection).getByText('WAVES')).toBeInTheDocument();
    expect(within(waveSection).getByText('0.9 m')).toBeInTheDocument();
  });

  it('omits WaveCurve cleanly and keeps full station tides when fetchWaveData rejects', async () => {
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockLoadNearestStation.mockResolvedValue(
      createStationPayload({
        highMeters: 1.3,
        lowMeters: 0.2,
        stationName: 'Ilha Fiscal, RJ',
        distanceKm: 0.3,
        source: 'Marinha do Brasil',
      }),
    );
    mockFetchWaveData.mockRejectedValue(new Error('Open-Meteo rate limit (429)'));

    render(<App />);

    const hero = await screen.findByRole('region', { name: 'Current tide' });
    expect(within(hero).getByText('0.47 m')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: "Today's sun and moon times" })).toBeInTheDocument();
    expect(
      screen.getByText('Ilha Fiscal, RJ (<1 km) · Marinha do Brasil · Chart datum · Not for navigation'),
    ).toBeInTheDocument();
    expect(screen.queryByText("Couldn't reach tide forecast.")).not.toBeInTheDocument();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.queryByRole('region', { name: /wave height/i })).not.toBeInTheDocument();
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/waves/i);
    expect(text).not.toMatch(/\bnull\b/i);
    expect(text).not.toMatch(/\bNaN\b/);
  });

  it('omits wave height text cleanly when wave_height is all null', async () => {
    mockGetCurrentPosition.mockResolvedValue({ latitude: 34.0195, longitude: -118.4912 });
    mockReverseGeocode.mockResolvedValue('Santa Monica, US');
    mockLoadNearestStation.mockResolvedValue(createStationPayload({ highMeters: 1.3, lowMeters: 0.2 }));
    mockFetchWaveData.mockResolvedValue(createWaveResponse({ waveHeight: null }));

    render(<App />);

    await screen.findByRole('region', { name: 'Current tide' });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole('region', { name: "Today's sun and moon times" })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /tide turns/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /wave height/i })).not.toBeInTheDocument();

    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/waves/i);
    expect(text).not.toMatch(/\bnull\b/i);
    expect(text).not.toMatch(/\bNaN\b/);
  });

  it('switches displayed chart-datum tide and wave values to feet and persists ft in localStorage', async () => {
    const user = userEvent.setup();
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockLoadNearestStation.mockResolvedValue(createStationPayload({ highMeters: 1.3, lowMeters: 0.2 }));
    mockFetchWaveData.mockResolvedValue(createWaveResponse({ waveHeight: 0.8 }));

    render(<App />);

    const hero = await screen.findByRole('region', { name: 'Current tide' });
    expect(within(hero).getByText('0.47 m')).toBeInTheDocument();
    const tideSvg = screen.getByRole('img', { name: /24-hour tide curve/i });
    expect(within(tideSvg).getAllByText('1.30 m')).toHaveLength(2);
    expect(within(tideSvg).getAllByText('0.20 m')).toHaveLength(2);
    const waveSection = await screen.findByRole('region', { name: "Today's wave height" });
    expect(within(waveSection).getByText('WAVES')).toBeInTheDocument();
    expect(within(waveSection).getByText('0.8 m')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ft' }));

    expect(window.localStorage.getItem('tide.unit')).toBe('ft');
    expect(within(hero).getByText('1.6 ft')).toBeInTheDocument();
    expect(within(tideSvg).getAllByText('4.3 ft')).toHaveLength(2);
    expect(within(tideSvg).getAllByText('0.7 ft')).toHaveLength(2);
    expect(within(tideSvg).queryByText('1.30 m')).not.toBeInTheDocument();
    expect(within(waveSection).getByText('2.6 ft')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ft' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('renders ErrorNotice on station fetch failure and recovers when clicking Try again', async () => {
    const user = userEvent.setup();
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockLoadNearestStation
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(createStationPayload({ highMeters: 1.3, lowMeters: 0.2 }));
    mockFetchWaveData.mockResolvedValue(createWaveResponse({ waveHeight: 0.8 }));

    render(<App />);

    expect(await screen.findByText("Couldn't reach tide forecast.")).toBeInTheDocument();
    expect(
      screen.getByText('Chart datum · Marinha do Brasil & Neaps · Not for navigation'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('region', { name: 'Current tide' })).toBeInTheDocument();
    expect(mockLoadNearestStation).toHaveBeenCalledTimes(2);
  });

  it('does not wipe active city search typing when reverseGeocode resolves in the background', async () => {
    const user = userEvent.setup();
    const deferredReverse = createDeferred<string>();

    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockReturnValue(deferredReverse.promise);
    mockLoadNearestStation.mockResolvedValue(createStationPayload({ highMeters: 1.3, lowMeters: 0.2 }));
    mockFetchWaveData.mockResolvedValue(createWaveResponse({ waveHeight: 0.8 }));
    mockSearchCities.mockResolvedValue([
      {
        id: 101,
        name: 'Lisbon',
        country: 'Portugal',
        countryCode: 'PT',
        latitude: 38.7223,
        longitude: -9.1393,
      },
    ]);

    render(<App />);

    const cityInput = await screen.findByRole('combobox', { name: 'Enter a coastal city' });
    await screen.findByRole('region', { name: 'Current tide' });

    await user.click(cityInput);
    await user.clear(cityInput);
    await user.type(cityInput, 'Lisbon');
    expect(await screen.findByRole('option', { name: /Lisbon/i })).toBeInTheDocument();

    await act(async () => {
      deferredReverse.resolve('Rio de Janeiro, BR');
      await deferredReverse.promise;
      await Promise.resolve();
    });

    expect(cityInput).toHaveValue('Lisbon');
    expect(screen.getByRole('option', { name: /Lisbon/i })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(cityInput).toHaveValue('Rio de Janeiro, BR');
  });

  it('resets dirty search input cleanly when clicking the current location button', async () => {
    const user = userEvent.setup();

    mockGetCurrentPosition
      .mockResolvedValueOnce({ latitude: -22.9068, longitude: -43.1729 })
      .mockResolvedValueOnce({ latitude: 38.7223, longitude: -9.1393 });
    mockReverseGeocode
      .mockResolvedValueOnce('Rio de Janeiro, BR')
      .mockResolvedValueOnce('Lisbon, PT');
    mockLoadNearestStation.mockResolvedValue(createStationPayload({ highMeters: 1.3, lowMeters: 0.2 }));
    mockFetchWaveData.mockResolvedValue(createWaveResponse({ waveHeight: 0.8 }));
    mockSearchCities.mockResolvedValue([]);

    render(<App />);

    const cityInput = await screen.findByRole('combobox', { name: 'Enter a coastal city' });
    await waitFor(() => {
      expect(cityInput).toHaveValue('Rio de Janeiro, BR');
    });

    await user.click(cityInput);
    await user.clear(cityInput);
    await user.type(cityInput, 'Par');
    expect(cityInput).toHaveValue('Par');

    await user.click(screen.getByRole('button', { name: 'Use current location' }));

    await waitFor(() => {
      expect(cityInput).toHaveValue('Lisbon, PT');
    });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('does not select a stale dropdown result when pressing Enter during the debounce window', async () => {
    const user = userEvent.setup();

    mockGetCurrentPosition.mockRejectedValue(new Error('Permission denied'));
    mockSearchCities.mockResolvedValue([
      {
        id: 101,
        name: 'Lisbon',
        country: 'Portugal',
        countryCode: 'PT',
        latitude: 38.7223,
        longitude: -9.1393,
      },
    ]);

    render(<App />);

    const cityInput = await screen.findByRole('combobox', { name: 'Enter a coastal city' });
    await screen.findByText('Allow location or enter a coastal city');

    await user.type(cityInput, 'Lisbon');
    expect(await screen.findByRole('option', { name: /Lisbon/i })).toBeInTheDocument();

    await user.clear(cityInput);
    await user.type(cityInput, 'Syd{Enter}');

    expect(cityInput).toHaveValue('Syd');
    expect(mockLoadNearestStation).not.toHaveBeenCalled();
    expect(mockFetchWaveData).not.toHaveBeenCalled();
  });

  it('renders a non-redundant hero summary when within ±15m before a High tide', async () => {
    // Table has High at 13:00 and Low at 19:00 UTC.
    vi.setSystemTime(new Date('2026-12-26T12:50:00Z'));
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockLoadNearestStation.mockResolvedValue(createStationPayload({ highMeters: 1.3, lowMeters: 0.2 }));
    mockFetchWaveData.mockResolvedValue(createWaveResponse({ waveHeight: 0.8 }));

    render(<App />);

    const hero = await screen.findByRole('region', { name: 'Current tide' });
    expect(within(hero).getByText('High')).toBeInTheDocument();
    expect(within(hero).getByText('High tide now · Next low at 19:00 · in 6h 10m')).toBeInTheDocument();
    expect(within(hero).queryByText(/Next high/i)).not.toBeInTheDocument();
  });

  it('switches between Today and Tomorrow via the day switcher buttons', async () => {
    const user = userEvent.setup();
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockLoadNearestStation.mockResolvedValue(createStationPayload({ highMeters: 1.3, lowMeters: 0.2 }));
    mockFetchWaveData.mockResolvedValue(createWaveResponse({ waveHeight: 0.8 }));

    render(<App />);

    await screen.findByRole('region', { name: 'Current tide' });
    const switcher = screen.getByRole('group', { name: 'Forecast day' });
    const todayButton = within(switcher).getByRole('button', { name: 'Today' });
    const tomorrowButton = within(switcher).getByRole('button', { name: 'Tomorrow' });

    expect(todayButton).toHaveAttribute('aria-pressed', 'true');
    expect(tomorrowButton).toHaveAttribute('aria-pressed', 'false');
    expect(document.querySelector('.tide-curve-now-line')).toBeInTheDocument();
    expect(document.querySelector('.wave-curve-now-line')).toBeInTheDocument();
    const todayTideSvg = screen.getByRole('img', { name: /24-hour tide curve/i });
    expect(todayTideSvg.querySelectorAll('.tide-curve-night')).toHaveLength(2);
    expect(todayTideSvg.querySelector('[data-celestial-marker="sunrise"]')).toBeInTheDocument();
    expect(todayTideSvg.querySelector('[data-celestial-marker="sunset"]')).toBeInTheDocument();
    expect(todayTideSvg.querySelector('[data-celestial-marker="moonrise"]')).not.toBeInTheDocument();
    expect(screen.getByText('Now')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /tide turns/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();

    const todayCelestial = screen.getByRole('region', { name: "Today's sun and moon times" });
    expect(within(todayCelestial).getByText('08:07')).toBeInTheDocument();
    expect(within(todayCelestial).getByText('21:39')).toBeInTheDocument();
    expect(within(todayCelestial).getByText('No moonrise')).toBeInTheDocument();

    await user.click(tomorrowButton);

    expect(todayButton).toHaveAttribute('aria-pressed', 'false');
    expect(tomorrowButton).toHaveAttribute('aria-pressed', 'true');

    const tomorrowHero = screen.getByRole('region', { name: "Tomorrow's tide" });
    expect(within(tomorrowHero).getByText(/TOMORROW/)).toBeInTheDocument();
    expect(document.querySelector('.tide-curve-now-line')).not.toBeInTheDocument();
    expect(document.querySelector('.wave-curve-now-line')).not.toBeInTheDocument();
    const tomorrowTideSvg = screen.getByRole('img', { name: /24-hour tide curve/i });
    expect(tomorrowTideSvg.querySelectorAll('.tide-curve-night')).toHaveLength(2);
    expect(tomorrowTideSvg.querySelector('[data-celestial-marker="sunrise"]')).toBeInTheDocument();
    expect(tomorrowTideSvg.querySelector('[data-celestial-marker="sunset"]')).toBeInTheDocument();
    expect(tomorrowTideSvg.querySelector('[data-celestial-marker="moonrise"]')).toBeInTheDocument();
    expect(screen.queryByText('Now')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /tide turns/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();

    const tomorrowCelestial = screen.getByRole('region', { name: "Tomorrow's sun and moon times" });
    expect(within(tomorrowCelestial).getByText('Sunrise')).toBeInTheDocument();
    expect(within(tomorrowCelestial).getByText('08:08')).toBeInTheDocument();
    expect(within(tomorrowCelestial).getByText('Sunset')).toBeInTheDocument();
    expect(within(tomorrowCelestial).getByText('21:40')).toBeInTheDocument();
    expect(within(tomorrowCelestial).getByText('Moonrise')).toBeInTheDocument();
    expect(within(tomorrowCelestial).getByText('00:17')).toBeInTheDocument();
    expect(within(tomorrowCelestial).queryByText('No moonrise')).not.toBeInTheDocument();

    await user.click(todayButton);

    expect(todayButton).toHaveAttribute('aria-pressed', 'true');
    expect(tomorrowButton).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('region', { name: 'Current tide' })).toBeInTheDocument();
    expect(document.querySelector('.tide-curve-now-line')).toBeInTheDocument();
    expect(document.querySelector('.wave-curve-now-line')).toBeInTheDocument();
    expect(screen.getByText('Now')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: "Today's sun and moon times" })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /tide turns/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('switches to Tomorrow on left swipe and back to Today on right swipe on hero and celestial strip', async () => {
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockLoadNearestStation.mockResolvedValue(createStationPayload({ highMeters: 1.3, lowMeters: 0.2 }));
    mockFetchWaveData.mockResolvedValue(createWaveResponse({ waveHeight: 0.8 }));

    render(<App />);

    const hero = await screen.findByRole('region', { name: 'Current tide' });
    const switcher = screen.getByRole('group', { name: 'Forecast day' });

    fireEvent.touchStart(hero, { touches: [{ clientX: 240, clientY: 120 }] });
    fireEvent.touchEnd(hero, { changedTouches: [{ clientX: 120, clientY: 126 }] });

    expect(screen.getByRole('region', { name: "Tomorrow's tide" })).toBeInTheDocument();
    expect(within(switcher).getByRole('button', { name: 'Tomorrow' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const tomorrowCelestial = screen.getByRole('region', { name: "Tomorrow's sun and moon times" });
    fireEvent.touchStart(tomorrowCelestial, { touches: [{ clientX: 100, clientY: 180 }] });
    fireEvent.touchEnd(tomorrowCelestial, { changedTouches: [{ clientX: 220, clientY: 175 }] });

    expect(screen.getByRole('region', { name: 'Current tide' })).toBeInTheDocument();
    expect(within(switcher).getByRole('button', { name: 'Today' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const todayCelestial = screen.getByRole('region', { name: "Today's sun and moon times" });
    fireEvent.touchStart(todayCelestial, { touches: [{ clientX: 240, clientY: 180 }] });
    fireEvent.touchEnd(todayCelestial, { changedTouches: [{ clientX: 110, clientY: 184 }] });

    expect(screen.getByRole('region', { name: "Tomorrow's tide" })).toBeInTheDocument();

    const tomorrowHero = screen.getByRole('region', { name: "Tomorrow's tide" });
    fireEvent.touchStart(tomorrowHero, { touches: [{ clientX: 100, clientY: 120 }] });
    fireEvent.touchEnd(tomorrowHero, { changedTouches: [{ clientX: 230, clientY: 118 }] });

    expect(screen.getByRole('region', { name: 'Current tide' })).toBeInTheDocument();
    expect(within(switcher).getByRole('button', { name: 'Today' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('does not switch days when swiping left directly on tide or wave scrub surfaces', async () => {
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockLoadNearestStation.mockResolvedValue(createStationPayload({ highMeters: 1.3, lowMeters: 0.2 }));
    mockFetchWaveData.mockResolvedValue(createWaveResponse({ waveHeight: 0.8 }));

    render(<App />);

    await screen.findByRole('region', { name: 'Current tide' });
    const tideSvg = screen.getByRole('img', { name: /24-hour tide curve/i });
    const waveSvg = await screen.findByRole('img', { name: /wave height curve/i });

    expect(tideSvg).toHaveAttribute('data-scrub-surface', 'true');
    expect(waveSvg).toHaveAttribute('data-scrub-surface', 'true');

    fireEvent.touchStart(tideSvg, { touches: [{ clientX: 240, clientY: 100 }] });
    fireEvent.touchEnd(tideSvg, { changedTouches: [{ clientX: 100, clientY: 100 }] });

    expect(screen.getByRole('region', { name: 'Current tide' })).toBeInTheDocument();

    fireEvent.touchStart(waveSvg, { touches: [{ clientX: 240, clientY: 40 }] });
    fireEvent.touchEnd(waveSvg, { changedTouches: [{ clientX: 100, clientY: 40 }] });

    expect(screen.getByRole('region', { name: 'Current tide' })).toBeInTheDocument();
    const switcher = screen.getByRole('group', { name: 'Forecast day' });
    expect(within(switcher).getByRole('button', { name: 'Today' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('renders WaveCurve with WAVES header and range when present and omits it when wave_height is all null', async () => {
    const user = userEvent.setup();
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockLoadNearestStation.mockResolvedValue(createStationPayload({ highMeters: 1.3, lowMeters: 0.2 }));
    mockFetchWaveData.mockResolvedValueOnce(
      createWaveResponse({
        waveHeights: (hour) => (hour < 12 ? 0.6 : 1.4),
      }),
    );

    render(<App />);

    const waveSection = await screen.findByRole('region', { name: "Today's wave height" });
    expect(within(waveSection).getByText('WAVES')).toBeInTheDocument();
    expect(within(waveSection).getByText('0.6\u20131.4 m')).toBeInTheDocument();
    expect(
      within(waveSection).getByRole('img', { name: /wave height curve, 0\.6\u20131\.4 m/i }),
    ).toBeInTheDocument();

    mockSearchCities.mockResolvedValue([
      {
        id: 404,
        name: 'Cascais',
        country: 'Portugal',
        countryCode: 'PT',
        latitude: 38.6979,
        longitude: -9.4215,
      },
    ]);
    mockFetchWaveData.mockResolvedValueOnce(createWaveResponse({ waveHeight: null }));

    const cityInput = screen.getByRole('combobox', { name: 'Enter a coastal city' });
    await user.click(cityInput);
    await user.clear(cityInput);
    await user.type(cityInput, 'Cascais');
    await user.click(await screen.findByRole('option', { name: /Cascais/i }));

    await waitFor(() => {
      expect(cityInput).toHaveValue('Cascais');
    });
    await screen.findByRole('region', { name: 'Current tide' });
    expect(screen.queryByText('WAVES')).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /wave height curve/i })).not.toBeInTheDocument();
  });

  it('resets selectedDay back to Today when switching to a new city', async () => {
    const user = userEvent.setup();
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockSearchCities.mockResolvedValue([
      {
        id: 101,
        name: 'Lisbon',
        country: 'Portugal',
        countryCode: 'PT',
        latitude: 38.7223,
        longitude: -9.1393,
      },
    ]);
    mockLoadNearestStation
      .mockResolvedValueOnce(createStationPayload({ highMeters: 1.3, lowMeters: 0.2 }))
      .mockResolvedValueOnce(
        createStationPayload({
          highMeters: 1.7,
          lowMeters: 0.3,
          stationName: 'Cascais',
          distanceKm: 25,
          source: 'Neaps',
        }),
      );
    mockFetchWaveData
      .mockResolvedValueOnce(createWaveResponse({ waveHeight: 0.8 }))
      .mockResolvedValueOnce(createWaveResponse({ waveHeight: 1.1 }));

    render(<App />);

    await screen.findByRole('region', { name: 'Current tide' });
    const switcher = screen.getByRole('group', { name: 'Forecast day' });
    await user.click(within(switcher).getByRole('button', { name: 'Tomorrow' }));
    expect(screen.getByRole('region', { name: "Tomorrow's tide" })).toBeInTheDocument();

    const cityInput = screen.getByRole('combobox', { name: 'Enter a coastal city' });
    await user.click(cityInput);
    await user.clear(cityInput);
    await user.type(cityInput, 'Lisbon');
    await user.click(await screen.findByRole('option', { name: /Lisbon/i }));

    await waitFor(() => {
      expect(cityInput).toHaveValue('Lisbon');
    });
    expect(await screen.findByRole('region', { name: 'Current tide' })).toBeInTheDocument();
    const nextSwitcher = screen.getByRole('group', { name: 'Forecast day' });
    expect(within(nextSwitcher).getByRole('button', { name: 'Today' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(nextSwitcher).getByRole('button', { name: 'Tomorrow' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('region', { name: "Today's sun and moon times" })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /tide turns/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('synchronizes scrubbing across TideHero, TideCurve, and WaveCurve and clears preview on fast tap', async () => {
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockLoadNearestStation.mockResolvedValue(createStationPayload({ highMeters: 1.3, lowMeters: 0.2 }));
    mockFetchWaveData.mockResolvedValue(
      createWaveResponse({
        waveHeights: (hour) => (hour < 12 ? 0.6 : 1.4),
      }),
    );

    render(<App />);

    const initialHero = await screen.findByRole('region', { name: 'Current tide' });
    expect(within(initialHero).getByText(/TIDE NOW · 09:00 UTC/)).toBeInTheDocument();

    const waveSvg = await screen.findByRole('img', { name: /wave height curve/i });
    vi.spyOn(waveSvg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 560,
      bottom: 84,
      width: 560,
      height: 84,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // jsdom lacks PointerEvent, so attach pointer properties onto synthetic events.
    function firePointer(
      target: Element,
      type: 'pointerDown' | 'pointerMove' | 'pointerUp',
      pointerId: number,
      clientX: number,
    ) {
      const event = createEvent[type](target, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        pointerId: { value: pointerId },
        pointerType: { value: 'touch' },
        isPrimary: { value: true },
        clientX: { value: clientX },
      });
      fireEvent(target, event);
    }

    // clientX=302 maps to minuteOfDay=780 (13:00), where High=1.30 m and wave=1.4 m.
    firePointer(waveSvg, 'pointerDown', 1, 302);
    firePointer(waveSvg, 'pointerMove', 1, 302);

    const previewHero = screen.getByRole('region', { name: 'Tide preview' });
    expect(within(previewHero).getByText(/AT 13:00 UTC/)).toBeInTheDocument();
    expect(within(previewHero).getByText('1.30 m')).toBeInTheDocument();
    expect(within(previewHero).getByText('~ 1.4 m waves')).toBeInTheDocument();
    expect(document.querySelector('.tide-curve-scrub-line')).toBeInTheDocument();
    expect(document.querySelector('.wave-curve-scrub-line')).toBeInTheDocument();

    firePointer(waveSvg, 'pointerUp', 1, 302);

    const restoredHero = screen.getByRole('region', { name: 'Current tide' });
    expect(within(restoredHero).getByText(/TIDE NOW · 09:00 UTC/)).toBeInTheDocument();
    expect(document.querySelector('.tide-curve-scrub-line')).not.toBeInTheDocument();
    expect(document.querySelector('.wave-curve-scrub-line')).not.toBeInTheDocument();

    // Fast tap: pointerDown and pointerUp dispatched before React commits previewPoint state.
    act(() => {
      firePointer(waveSvg, 'pointerDown', 2, 302);
      firePointer(waveSvg, 'pointerUp', 2, 302);
    });

    const heroAfterTap = screen.getByRole('region', { name: 'Current tide' });
    expect(within(heroAfterTap).getByText(/TIDE NOW · 09:00 UTC/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Tide preview' })).not.toBeInTheDocument();
    expect(document.querySelector('.tide-curve-scrub-line')).not.toBeInTheDocument();
    expect(document.querySelector('.wave-curve-scrub-line')).not.toBeInTheDocument();
  });
});
