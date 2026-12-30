import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarineApiResponse, WaveApiResponse } from '../types/tide';
import {
  fetchMarineData,
  fetchWaveData,
  formatCoordinates,
  getCurrentPosition,
  reverseGeocode,
  searchCities,
} from './api';

const sampleMarineResponse: MarineApiResponse = {
  latitude: -22.91,
  longitude: -43.17,
  utc_offset_seconds: -10800,
  timezone: 'America/Sao_Paulo',
  timezone_abbreviation: 'GMT-3',
  hourly: {
    time: ['2026-12-26T00:00', '2026-12-26T01:00'],
    sea_level_height_msl: [0.42, 0.55],
    wave_height: [0.8, 0.9],
  },
};

describe('api', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('fetchMarineData', () => {
    it('requests Open-Meteo marine endpoint with required query params and signal', async () => {
      const controller = new AbortController();
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify(sampleMarineResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const data = await fetchMarineData(-22.91, -43.17, controller.signal);

      expect(data).toEqual(sampleMarineResponse);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const [rawUrl, init] = fetchMock.mock.calls[0] ?? [];
      const url = new URL(String(rawUrl));
      expect(`${url.origin}${url.pathname}`).toBe('https://marine-api.open-meteo.com/v1/marine');
      expect(url.searchParams.get('latitude')).toBe('-22.91');
      expect(url.searchParams.get('longitude')).toBe('-43.17');
      expect(url.searchParams.get('hourly')).toBe('sea_level_height_msl,wave_height');
      expect(url.searchParams.get('cell_selection')).toBe('sea');
      expect(url.searchParams.get('timezone')).toBe('auto');
      expect(url.searchParams.get('past_days')).toBe('1');
      expect(url.searchParams.get('forecast_days')).toBe('3');
      expect(init?.signal).toBe(controller.signal);
    });

    it('throws on non-OK HTTP responses', async () => {
      fetchMock.mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }));

      await expect(fetchMarineData(-22.91, -43.17)).rejects.toThrow(/502/);
    });

    it('rejects with the abort error rather than swallowing it', async () => {
      const controller = new AbortController();
      const abortError = new DOMException('The operation was aborted.', 'AbortError');
      fetchMock.mockRejectedValueOnce(abortError);
      controller.abort();

      await expect(fetchMarineData(-22.91, -43.17, controller.signal)).rejects.toMatchObject({
        name: 'AbortError',
      });
    });
  });

  describe('fetchWaveData', () => {
    it('requests Open-Meteo marine endpoint for wave_height only with required params and signal', async () => {
      const sampleWaveResponse: WaveApiResponse = {
        utc_offset_seconds: -10800,
        hourly: {
          time: ['2026-12-30T00:00', '2026-12-30T01:00'],
          wave_height: [0.8, 0.9],
        },
      };
      const controller = new AbortController();
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify(sampleWaveResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const data = await fetchWaveData(-22.91, -43.17, controller.signal);

      expect(data).toEqual(sampleWaveResponse);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const [rawUrl, init] = fetchMock.mock.calls[0] ?? [];
      const url = new URL(String(rawUrl));
      expect(`${url.origin}${url.pathname}`).toBe('https://marine-api.open-meteo.com/v1/marine');
      expect(url.searchParams.get('latitude')).toBe('-22.91');
      expect(url.searchParams.get('longitude')).toBe('-43.17');
      expect(url.searchParams.get('hourly')).toBe('wave_height');
      expect(url.searchParams.get('cell_selection')).toBe('sea');
      expect(url.searchParams.get('timezone')).toBe('auto');
      expect(url.searchParams.get('past_days')).toBe('1');
      expect(url.searchParams.get('forecast_days')).toBe('3');
      expect(init?.signal).toBe(controller.signal);
    });

    it('throws on non-OK HTTP responses', async () => {
      fetchMock.mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }));

      await expect(fetchWaveData(-22.91, -43.17)).rejects.toThrow(/502/);
    });
  });

  describe('searchCities', () => {
    it('trims the query and returns [] without calling fetch for queries shorter than 2 chars', async () => {
      await expect(searchCities('')).resolves.toEqual([]);
      await expect(searchCities('   ')).resolves.toEqual([]);
      await expect(searchCities(' a ')).resolves.toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('queries Open-Meteo geocoding and maps results into GeocodingResult[]', async () => {
      const controller = new AbortController();
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                id: 3451190,
                name: 'Rio de Janeiro',
                admin1: 'Rio de Janeiro',
                country: 'Brazil',
                country_code: 'BR',
                latitude: -22.9064,
                longitude: -43.1822,
              },
              {
                id: 2267057,
                name: 'Lisbon',
                country: 'Portugal',
                country_code: 'PT',
                latitude: 38.7167,
                longitude: -9.1333,
              },
            ],
          }),
          { status: 200 },
        ),
      );

      const results = await searchCities('  Rio  ', controller.signal);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [rawUrl, init] = fetchMock.mock.calls[0] ?? [];
      const url = new URL(String(rawUrl));
      expect(`${url.origin}${url.pathname}`).toBe('https://geocoding-api.open-meteo.com/v1/search');
      expect(url.searchParams.get('name')).toBe('Rio');
      expect(url.searchParams.get('count')).toBe('5');
      expect(url.searchParams.get('language')).toBe('en');
      expect(url.searchParams.get('format')).toBe('json');
      expect(init?.signal).toBe(controller.signal);

      expect(results).toEqual([
        {
          id: 3451190,
          name: 'Rio de Janeiro',
          admin1: 'Rio de Janeiro',
          country: 'Brazil',
          countryCode: 'BR',
          latitude: -22.9064,
          longitude: -43.1822,
        },
        {
          id: 2267057,
          name: 'Lisbon',
          admin1: undefined,
          country: 'Portugal',
          countryCode: 'PT',
          latitude: 38.7167,
          longitude: -9.1333,
        },
      ]);
    });

    it('returns [] when results field is absent', async () => {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ generationtime_ms: 0.5 }), { status: 200 }));

      await expect(searchCities('Atlantis')).resolves.toEqual([]);
    });

    it('throws on non-OK geocoding responses', async () => {
      fetchMock.mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));

      await expect(searchCities('Sydney')).rejects.toThrow(/503/);
    });
  });

  describe('formatCoordinates', () => {
    it('formats coordinates with 2 decimal places and hemisphere suffixes', () => {
      expect(formatCoordinates(-22.91, -43.17)).toBe('22.91°S, 43.17°W');
      expect(formatCoordinates(37.7749, -122.4194)).toBe('37.77°N, 122.42°W');
      expect(formatCoordinates(-33.8688, 151.2093)).toBe('33.87°S, 151.21°E');
      expect(formatCoordinates(0, 0)).toBe('0.00°N, 0.00°E');
    });
  });

  describe('reverseGeocode', () => {
    it('formats city and countryCode from BigDataCloud response', async () => {
      const controller = new AbortController();
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            city: 'Rio de Janeiro',
            locality: 'Centro',
            principalSubdivision: 'Rio de Janeiro',
            countryCode: 'BR',
          }),
          { status: 200 },
        ),
      );

      const label = await reverseGeocode(-22.91, -43.17, controller.signal);

      expect(label).toBe('Rio de Janeiro, BR');
      const [rawUrl, init] = fetchMock.mock.calls[0] ?? [];
      const url = new URL(String(rawUrl));
      expect(`${url.origin}${url.pathname}`).toBe('https://api.bigdatacloud.net/data/reverse-geocode-client');
      expect(url.searchParams.get('latitude')).toBe('-22.91');
      expect(url.searchParams.get('longitude')).toBe('-43.17');
      expect(url.searchParams.get('localityLanguage')).toBe('en');
      expect(init?.signal).toBe(controller.signal);
    });

    it('falls back to locality and principalSubdivision when city is empty', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            city: '',
            locality: 'Buzios',
            principalSubdivision: 'Rio de Janeiro',
            countryCode: 'BR',
          }),
          { status: 200 },
        ),
      );
      await expect(reverseGeocode(-22.75, -41.88)).resolves.toBe('Buzios, BR');

      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            city: '',
            locality: '',
            principalSubdivision: 'California',
            countryCode: 'US',
          }),
          { status: 200 },
        ),
      );
      await expect(reverseGeocode(36.6, -121.9)).resolves.toBe('California, US');
    });

    it('falls back to formatCoordinates when response has empty fields or fails', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            city: '',
            locality: '',
            principalSubdivision: '',
            countryCode: '',
          }),
          { status: 200 },
        ),
      );
      await expect(reverseGeocode(-22.91, -43.17)).resolves.toBe('22.91°S, 43.17°W');

      fetchMock.mockResolvedValueOnce(new Response('Error', { status: 500 }));
      await expect(reverseGeocode(-22.91, -43.17)).resolves.toBe('22.91°S, 43.17°W');

      fetchMock.mockRejectedValueOnce(new Error('Network offline'));
      await expect(reverseGeocode(-22.91, -43.17)).resolves.toBe('22.91°S, 43.17°W');
    });

    it('propagates abort errors instead of falling back to coordinates', async () => {
      const controller = new AbortController();
      const abortError = new DOMException('The operation was aborted.', 'AbortError');
      fetchMock.mockRejectedValueOnce(abortError);
      controller.abort();

      await expect(reverseGeocode(-22.91, -43.17, controller.signal)).rejects.toMatchObject({
        name: 'AbortError',
      });
    });
  });

  describe('getCurrentPosition', () => {
    it('resolves with coordinates using default timeout 8000 and maximumAge 300000', async () => {
      const getCurrentPositionMock = vi.fn<Geolocation['getCurrentPosition']>((success) => {
        success({
          coords: {
            latitude: -22.91,
            longitude: -43.17,
            accuracy: 10,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      });

      vi.stubGlobal('navigator', {
        geolocation: {
          getCurrentPosition: getCurrentPositionMock,
        },
      });

      await expect(getCurrentPosition()).resolves.toEqual({
        latitude: -22.91,
        longitude: -43.17,
      });
      expect(getCurrentPositionMock).toHaveBeenCalledWith(
        expect.any(Function),
        expect.any(Function),
        { timeout: 8000, maximumAge: 300000 },
      );
    });

    it('passes custom timeoutMs when provided', async () => {
      const getCurrentPositionMock = vi.fn<Geolocation['getCurrentPosition']>((success) => {
        success({
          coords: {
            latitude: 37.77,
            longitude: -122.42,
            accuracy: 15,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      });

      vi.stubGlobal('navigator', {
        geolocation: {
          getCurrentPosition: getCurrentPositionMock,
        },
      });

      await expect(getCurrentPosition(3000)).resolves.toEqual({
        latitude: 37.77,
        longitude: -122.42,
      });
      expect(getCurrentPositionMock).toHaveBeenCalledWith(
        expect.any(Function),
        expect.any(Function),
        { timeout: 3000, maximumAge: 300000 },
      );
    });

    it('rejects cleanly when navigator.geolocation is unavailable', async () => {
      vi.stubGlobal('navigator', {});

      await expect(getCurrentPosition()).rejects.toThrow(/geolocation/i);
    });

    it('rejects cleanly when geolocation errors', async () => {
      const getCurrentPositionMock = vi.fn<Geolocation['getCurrentPosition']>((_, onError) => {
        onError?.({
          code: 1,
          message: 'User denied Geolocation',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        });
      });

      vi.stubGlobal('navigator', {
        geolocation: {
          getCurrentPosition: getCurrentPositionMock,
        },
      });

      await expect(getCurrentPosition()).rejects.toThrow('User denied Geolocation');
    });
  });
});
