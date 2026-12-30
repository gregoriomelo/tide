import type { GeocodingResult, MarineApiResponse, WaveApiResponse } from '../types/tide';

const MARINE_API_URL = 'https://marine-api.open-meteo.com/v1/marine';
const GEOCODING_API_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const REVERSE_GEOCODE_API_URL = 'https://api.bigdatacloud.net/data/reverse-geocode-client';

interface OpenMeteoGeocodingItem {
  id: number;
  name: string;
  admin1?: string;
  country?: string;
  country_code?: string;
  latitude: number;
  longitude: number;
}

interface OpenMeteoGeocodingResponse {
  results?: OpenMeteoGeocodingItem[];
}

interface BigDataCloudReverseGeocodeResponse {
  city?: string;
  locality?: string;
  principalSubdivision?: string;
  countryCode?: string;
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

/**
 * Fetches hourly sea-level height and wave height data from Open-Meteo Marine API.
 */
export async function fetchMarineData(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
): Promise<MarineApiResponse> {
  const url = new URL(MARINE_API_URL);
  url.searchParams.set('latitude', String(latitude));
  url.searchParams.set('longitude', String(longitude));
  url.searchParams.set('hourly', 'sea_level_height_msl,wave_height');
  url.searchParams.set('cell_selection', 'sea');
  url.searchParams.set('timezone', 'auto');
  url.searchParams.set('past_days', '1');
  url.searchParams.set('forecast_days', '3');

  const response = await fetch(url.toString(), { signal });
  if (!response.ok) {
    throw new Error(`Marine API request failed (${response.status})`);
  }

  return (await response.json()) as MarineApiResponse;
}

/**
 * Fetches hourly wave height data from Open-Meteo Marine API.
 */
export async function fetchWaveData(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
): Promise<WaveApiResponse> {
  const url = new URL(MARINE_API_URL);
  url.searchParams.set('latitude', String(latitude));
  url.searchParams.set('longitude', String(longitude));
  url.searchParams.set('hourly', 'wave_height');
  url.searchParams.set('cell_selection', 'sea');
  url.searchParams.set('timezone', 'auto');
  url.searchParams.set('past_days', '1');
  url.searchParams.set('forecast_days', '3');

  const response = await fetch(url.toString(), { signal });
  if (!response.ok) {
    throw new Error(`Wave API request failed (${response.status})`);
  }

  return (await response.json()) as WaveApiResponse;
}

/**
 * Searches coastal and global cities via Open-Meteo Geocoding API.
 */
export async function searchCities(
  query: string,
  signal?: AbortSignal,
): Promise<GeocodingResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  const url = new URL(GEOCODING_API_URL);
  url.searchParams.set('name', trimmed);
  url.searchParams.set('count', '5');
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');

  const response = await fetch(url.toString(), { signal });
  if (!response.ok) {
    throw new Error(`Geocoding request failed (${response.status})`);
  }

  const data = (await response.json()) as OpenMeteoGeocodingResponse;
  if (!Array.isArray(data.results)) {
    return [];
  }

  return data.results.map((item) => ({
    id: item.id,
    name: item.name,
    admin1: item.admin1,
    country: item.country,
    countryCode: item.country_code,
    latitude: item.latitude,
    longitude: item.longitude,
  }));
}

/**
 * Formats coordinates as hemisphere-suffixed degrees with 2 decimal places.
 */
export function formatCoordinates(latitude: number, longitude: number): string {
  const latHemisphere = latitude >= 0 ? 'N' : 'S';
  const lonHemisphere = longitude >= 0 ? 'E' : 'W';
  return `${Math.abs(latitude).toFixed(2)}°${latHemisphere}, ${Math.abs(longitude).toFixed(2)}°${lonHemisphere}`;
}

/**
 * Resolves a human-readable place name via BigDataCloud, falling back to formatted coordinates.
 */
export async function reverseGeocode(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }

  const url = new URL(REVERSE_GEOCODE_API_URL);
  url.searchParams.set('latitude', String(latitude));
  url.searchParams.set('longitude', String(longitude));
  url.searchParams.set('localityLanguage', 'en');

  try {
    const response = await fetch(url.toString(), { signal });
    if (!response.ok) {
      if (signal?.aborted) {
        throw new DOMException('The operation was aborted.', 'AbortError');
      }
      return formatCoordinates(latitude, longitude);
    }

    const data = (await response.json()) as BigDataCloudReverseGeocodeResponse;
    const place =
      data.city?.trim() ||
      data.locality?.trim() ||
      data.principalSubdivision?.trim() ||
      '';

    if (!place) {
      return formatCoordinates(latitude, longitude);
    }

    const countryCode = data.countryCode?.trim() || '';
    return countryCode ? `${place}, ${countryCode}` : place;
  } catch (error) {
    if (isAbortError(error, signal)) {
      throw error;
    }
    return formatCoordinates(latitude, longitude);
  }
}

/**
 * Wraps browser geolocation with a configurable timeout and 5-minute cache.
 */
export function getCurrentPosition(
  timeoutMs = 8000,
): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is unavailable in this environment.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      },
      (error) => {
        reject(new Error(error.message || 'Unable to retrieve current position.'));
      },
      {
        timeout: timeoutMs,
        maximumAge: 300000,
      },
    );
  });
}
