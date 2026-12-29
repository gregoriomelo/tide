import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeocodingResult, MarineApiResponse } from './types/tide';

const mockGetCurrentPosition = vi.fn<
  (timeoutMs?: number) => Promise<{ latitude: number; longitude: number }>
>();
const mockReverseGeocode = vi.fn<
  (latitude: number, longitude: number, signal?: AbortSignal) => Promise<string>
>();
const mockFetchMarineData = vi.fn<
  (latitude: number, longitude: number, signal?: AbortSignal) => Promise<MarineApiResponse>
>();
const mockSearchCities = vi.fn<
  (query: string, signal?: AbortSignal) => Promise<GeocodingResult[]>
>();

vi.mock('./lib/api', async () => {
  const actual = await vi.importActual<typeof import('./lib/api')>('./lib/api');
  return {
    ...actual,
    getCurrentPosition: (timeoutMs?: number) => mockGetCurrentPosition(timeoutMs),
    reverseGeocode: (latitude: number, longitude: number, signal?: AbortSignal) =>
      mockReverseGeocode(latitude, longitude, signal),
    fetchMarineData: (latitude: number, longitude: number, signal?: AbortSignal) =>
      mockFetchMarineData(latitude, longitude, signal),
    searchCities: (query: string, signal?: AbortSignal) => mockSearchCities(query, signal),
  };
});

import { App } from './App';

function createMarineResponse(options?: {
  amplitude?: number;
  waveHeight?: number | null;
  waveHeights?: (hour: number, dayIndex: number) => number | null;
  allNullHeights?: boolean;
  latitude?: number;
  longitude?: number;
}): MarineApiResponse {
  const amplitude = options?.amplitude ?? 1.0;
  const waveHeight = options?.waveHeight === undefined ? 0.8 : options.waveHeight;
  const waveHeights = options?.waveHeights;
  const allNullHeights = options?.allNullHeights ?? false;

  // 96 hours covering past_days=1 (2026-12-25) + forecast_days=3 (2026-12-26..2026-12-28).
  const dates = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'];
  const time: string[] = [];
  const seaLevel: (number | null)[] = [];
  const waves: (number | null)[] = [];

  for (let dayIndex = 0; dayIndex < dates.length; dayIndex += 1) {
    const date = dates[dayIndex];
    for (let hour = 0; hour < 24; hour += 1) {
      time.push(`${date}T${String(hour).padStart(2, '0')}:00`);
      if (allNullHeights) {
        seaLevel.push(null);
      } else {
        const value = amplitude * Math.cos(((hour - 1) / 12) * 2 * Math.PI);
        seaLevel.push(Number(value.toFixed(3)));
      }
      waves.push(waveHeights ? waveHeights(hour, dayIndex) : waveHeight);
    }
  }

  return {
    latitude: options?.latitude ?? -22.91,
    longitude: options?.longitude ?? -43.17,
    utc_offset_seconds: 0,
    timezone: 'UTC',
    timezone_abbreviation: 'UTC',
    hourly: {
      time,
      sea_level_height_msl: seaLevel,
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

  it('loads current location on mount and renders hero, curve with night shading, waves, celestial strip, and footnote', async () => {
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockFetchMarineData.mockResolvedValue(createMarineResponse({ amplitude: 1.0, waveHeight: 0.8 }));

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
    expect(mockFetchMarineData).toHaveBeenCalledWith(
      -22.9068,
      -43.1729,
      expect.any(AbortSignal),
    );

    const hero = await screen.findByRole('region', { name: 'Current tide' });
    expect(within(hero).getByText('Rising')).toBeInTheDocument();
    expect(within(hero).getByText(/TIDE NOW · 09:00 UTC/)).toBeInTheDocument();

    const tideSvg = screen.getByRole('img', { name: /24-hour tide curve/i });
    expect(within(tideSvg).getAllByText('+1.00 m')).toHaveLength(2);
    expect(within(tideSvg).getAllByText('\u22121.00 m')).toHaveLength(2);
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
      screen.getByText('Mean sea level · Open-Meteo Marine · Not for navigation'),
    ).toBeInTheDocument();
  });

  it('shows LocationPrompt, focuses the city input, and loads a quick-pick city when geolocation is denied', async () => {
    const user = userEvent.setup();
    mockGetCurrentPosition.mockRejectedValue(new Error('Permission denied'));
    mockFetchMarineData.mockResolvedValue(
      createMarineResponse({
        amplitude: 1.2,
        waveHeight: 0.6,
        latitude: -27.5954,
        longitude: -48.548,
      }),
    );

    render(<App />);

    expect(
      await screen.findByText('Allow location or enter a coastal city'),
    ).toBeInTheDocument();

    const cityInput = screen.getByRole('combobox', { name: 'Enter a coastal city' });
    await waitFor(() => {
      expect(cityInput).toHaveFocus();
    });

    await user.click(screen.getByRole('button', { name: 'Florianópolis' }));

    await waitFor(() => {
      expect(cityInput).toHaveValue('Florianópolis');
    });
    expect(mockFetchMarineData).toHaveBeenCalledWith(
      -27.5954,
      -48.548,
      expect.any(AbortSignal),
    );

    const hero = await screen.findByRole('region', { name: 'Current tide' });
    expect(within(hero).getByText('Rising')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /24-hour tide curve/i })).toBeInTheDocument();
  });

  it('switches cities via search dropdown and aborts in-flight previous marine requests', async () => {
    const user = userEvent.setup();
    const firstMarine = createDeferred<MarineApiResponse>();
    let firstSignal: AbortSignal | undefined;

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

    mockFetchMarineData.mockImplementation((lat, _lon, signal) => {
      if (Math.abs(lat - 38.7223) < 0.01) {
        firstSignal = signal;
        return firstMarine.promise;
      }
      return Promise.resolve(
        createMarineResponse({ amplitude: 2.0, waveHeight: 1.1, latitude: lat }),
      );
    });

    render(<App />);

    const cityInput = await screen.findByRole('combobox', { name: 'Enter a coastal city' });
    await screen.findByText('Allow location or enter a coastal city');

    await user.type(cityInput, 'Lisbon');
    const lisbonOption = await screen.findByRole('option', { name: /Lisbon/i });
    await user.click(lisbonOption);

    await waitFor(() => {
      expect(mockFetchMarineData).toHaveBeenCalledTimes(1);
    });
    expect(firstSignal?.aborted).toBe(false);

    await user.click(cityInput);
    await user.clear(cityInput);
    await user.type(cityInput, 'Sydney');
    const sydneyOption = await screen.findByRole('option', { name: /Sydney/i });
    await user.click(sydneyOption);

    await waitFor(() => {
      expect(firstSignal?.aborted).toBe(true);
      expect(cityInput).toHaveValue('Sydney');
    });

    const hero = await screen.findByRole('region', { name: 'Current tide' });
    expect(within(hero).getByText('\u22121.00 m')).toBeInTheDocument();

    // Resolving the aborted stale response must not overwrite Sydney's forecast.
    await act(async () => {
      firstMarine.resolve(createMarineResponse({ amplitude: 0.4, waveHeight: 0.2 }));
      await firstMarine.promise;
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(within(hero).getByText('\u22121.00 m')).toBeInTheDocument();
    expect(within(hero).queryByText('\u22120.20 m')).not.toBeInTheDocument();
    expect(cityInput).toHaveValue('Sydney');
  });

  it('renders InlandNotice when sea_level_height_msl is all null while keeping the city bar usable', async () => {
    const user = userEvent.setup();
    mockGetCurrentPosition.mockResolvedValue({ latitude: 40.4168, longitude: -3.7038 });
    mockReverseGeocode.mockResolvedValue('Madrid, ES');
    mockFetchMarineData.mockResolvedValueOnce(createMarineResponse({ allNullHeights: true }));

    render(<App />);

    expect(
      await screen.findByText('No coastal tide data for Madrid, ES — try a coastal city nearby.'),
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
    mockFetchMarineData.mockResolvedValueOnce(createMarineResponse({ amplitude: 1.0, waveHeight: 0.7 }));

    await user.click(cityInput);
    await user.clear(cityInput);
    await user.type(cityInput, 'Cascais');
    await user.click(await screen.findByRole('option', { name: /Cascais/i }));

    expect(await screen.findByRole('region', { name: 'Current tide' })).toBeInTheDocument();
  });

  it('omits wave height text cleanly when wave_height is all null', async () => {
    mockGetCurrentPosition.mockResolvedValue({ latitude: 34.0195, longitude: -118.4912 });
    mockReverseGeocode.mockResolvedValue('Santa Monica, US');
    mockFetchMarineData.mockResolvedValue(createMarineResponse({ amplitude: 1.0, waveHeight: null }));

    render(<App />);

    await screen.findByRole('region', { name: 'Current tide' });
    expect(screen.getByRole('region', { name: "Today's sun and moon times" })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /tide turns/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /wave height/i })).not.toBeInTheDocument();

    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/waves/i);
    expect(text).not.toMatch(/\bnull\b/i);
    expect(text).not.toMatch(/\bNaN\b/);
  });

  it('switches displayed tide and wave values to feet and persists ft in localStorage', async () => {
    const user = userEvent.setup();
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockFetchMarineData.mockResolvedValue(createMarineResponse({ amplitude: 1.0, waveHeight: 0.8 }));

    render(<App />);

    const hero = await screen.findByRole('region', { name: 'Current tide' });
    expect(within(hero).getByText('\u22120.50 m')).toBeInTheDocument();
    const tideSvg = screen.getByRole('img', { name: /24-hour tide curve/i });
    expect(within(tideSvg).getAllByText('+1.00 m')).toHaveLength(2);
    expect(within(tideSvg).getAllByText('\u22121.00 m')).toHaveLength(2);
    const waveSection = screen.getByRole('region', { name: "Today's wave height" });
    expect(within(waveSection).getByText('WAVES')).toBeInTheDocument();
    expect(within(waveSection).getByText('0.8 m')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ft' }));

    expect(window.localStorage.getItem('tide.unit')).toBe('ft');
    expect(within(hero).getByText('\u22121.6 ft')).toBeInTheDocument();
    expect(within(tideSvg).getAllByText('+3.3 ft')).toHaveLength(2);
    expect(within(tideSvg).getAllByText('\u22123.3 ft')).toHaveLength(2);
    expect(within(tideSvg).queryByText('+1.00 m')).not.toBeInTheDocument();
    expect(within(waveSection).getByText('2.6 ft')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ft' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('renders ErrorNotice on non-abort failure and recovers when clicking Try again', async () => {
    const user = userEvent.setup();
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockFetchMarineData
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(createMarineResponse({ amplitude: 1.0, waveHeight: 0.8 }));

    render(<App />);

    expect(await screen.findByText("Couldn't reach tide forecast.")).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('region', { name: 'Current tide' })).toBeInTheDocument();
    expect(mockFetchMarineData).toHaveBeenCalledTimes(2);
  });

  it('does not wipe active city search typing when reverseGeocode resolves in the background', async () => {
    const user = userEvent.setup();
    const deferredReverse = createDeferred<string>();

    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockReturnValue(deferredReverse.promise);
    mockFetchMarineData.mockResolvedValue(createMarineResponse({ amplitude: 1.0, waveHeight: 0.8 }));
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
    mockFetchMarineData.mockResolvedValue(createMarineResponse({ amplitude: 1.0, waveHeight: 0.8 }));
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
    expect(mockFetchMarineData).not.toHaveBeenCalled();
  });

  it('renders a non-redundant hero summary when within ±15m before a High tide', async () => {
    // createMarineResponse uses cos(((hour - 1) / 12) * 2 * pi): High at 13:00, Low at 19:00.
    vi.setSystemTime(new Date('2026-12-26T12:50:00Z'));
    mockGetCurrentPosition.mockResolvedValue({ latitude: -22.9068, longitude: -43.1729 });
    mockReverseGeocode.mockResolvedValue('Rio de Janeiro, BR');
    mockFetchMarineData.mockResolvedValue(createMarineResponse({ amplitude: 1.0, waveHeight: 0.8 }));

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
    mockFetchMarineData.mockResolvedValue(createMarineResponse({ amplitude: 1.0, waveHeight: 0.8 }));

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
    mockFetchMarineData.mockResolvedValue(createMarineResponse({ amplitude: 1.0, waveHeight: 0.8 }));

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
    mockFetchMarineData.mockResolvedValue(createMarineResponse({ amplitude: 1.0, waveHeight: 0.8 }));

    render(<App />);

    await screen.findByRole('region', { name: 'Current tide' });
    const tideSvg = screen.getByRole('img', { name: /24-hour tide curve/i });
    const waveSvg = screen.getByRole('img', { name: /wave height curve/i });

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
    mockFetchMarineData.mockResolvedValueOnce(
      createMarineResponse({
        amplitude: 1.0,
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
    mockFetchMarineData.mockResolvedValueOnce(
      createMarineResponse({ amplitude: 1.0, waveHeight: null }),
    );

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
    mockFetchMarineData
      .mockResolvedValueOnce(createMarineResponse({ amplitude: 1.0, waveHeight: 0.8 }))
      .mockResolvedValueOnce(createMarineResponse({ amplitude: 1.4, waveHeight: 1.1 }));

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
    mockFetchMarineData.mockResolvedValue(
      createMarineResponse({
        amplitude: 1.0,
        waveHeights: (hour) => (hour < 12 ? 0.6 : 1.4),
      }),
    );

    render(<App />);

    const initialHero = await screen.findByRole('region', { name: 'Current tide' });
    expect(within(initialHero).getByText(/TIDE NOW · 09:00 UTC/)).toBeInTheDocument();

    const waveSvg = screen.getByRole('img', { name: /wave height curve/i });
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

    // clientX=302 maps to minuteOfDay=780 (13:00), where cos=1.0 -> +1.00 m and wave=1.4 m.
    firePointer(waveSvg, 'pointerDown', 1, 302);
    firePointer(waveSvg, 'pointerMove', 1, 302);

    const previewHero = screen.getByRole('region', { name: 'Tide preview' });
    expect(within(previewHero).getByText(/AT 13:00 UTC/)).toBeInTheDocument();
    expect(within(previewHero).getByText('+1.00 m')).toBeInTheDocument();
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
