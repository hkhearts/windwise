import type { GeoLocationInfo } from './types';

/**
 * Geographic bounding box for all-India residential wind assessments
 * (covers mainland India, Lakshadweep, and Andaman & Nicobar Islands).
 */
export const INDIA_BOUNDARY = {
  minLat: 6.0,
  maxLat: 38.0,
  minLon: 68.0,
  maxLon: 98.0,
};

export const SIVAKASI_CENTER = {
  latitude: 9.4533,
  longitude: 77.8024,
  elevationApproxM: 109,
};

export const SIVAKASI_BOUNDARY = {
  minLat: 9.38,
  maxLat: 9.53,
  minLon: 77.72,
  maxLon: 77.88,
  maxRadiusKm: 11.0,
};

export const INDIA_PRESET_LOCATIONS = [
  { label: 'Kanyakumari, TN', lat: 8.0883, lon: 77.5385 },
  { label: 'Jaisalmer, RJ', lat: 26.9157, lon: 70.9083 },
  { label: 'Coimbatore, TN', lat: 11.0168, lon: 76.9558 },
  { label: 'Sivakasi, TN', lat: 9.4533, lon: 77.8024 },
  { label: 'Bengaluru, KA', lat: 12.9716, lon: 77.5946 },
  { label: 'Mumbai, MH', lat: 19.076, lon: 72.8777 },
] as const;

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function validateIndiaBoundary(latitude: number, longitude: number): {
  withinBoundary: boolean;
  note: string;
} {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return {
      withinBoundary: false,
      note: 'Please enter valid numeric latitude and longitude coordinates.',
    };
  }
  const inIndia =
    latitude >= INDIA_BOUNDARY.minLat &&
    latitude <= INDIA_BOUNDARY.maxLat &&
    longitude >= INDIA_BOUNDARY.minLon &&
    longitude <= INDIA_BOUNDARY.maxLon;

  return {
    withinBoundary: inIndia,
    note: inIndia
      ? `Coordinates (${latitude.toFixed(4)}° N, ${longitude.toFixed(4)}° E) verified within India assessment coverage.`
      : `Coordinates (${latitude.toFixed(4)}°, ${longitude.toFixed(4)}°) fall outside India (expected 6°–38° N, 68°–98° E). Please enter an Indian location.`,
  };
}

export function validateSivakasiBoundary(latitude: number, longitude: number): {
  withinBoundary: boolean;
  distanceKm: number;
  note: string;
} {
  const distanceKm = haversineDistanceKm(
    latitude,
    longitude,
    SIVAKASI_CENTER.latitude,
    SIVAKASI_CENTER.longitude
  );
  const inBox =
    latitude >= SIVAKASI_BOUNDARY.minLat &&
    latitude <= SIVAKASI_BOUNDARY.maxLat &&
    longitude >= SIVAKASI_BOUNDARY.minLon &&
    longitude <= SIVAKASI_BOUNDARY.maxLon;
  const withinBoundary = inBox && distanceKm <= SIVAKASI_BOUNDARY.maxRadiusKm;

  return {
    withinBoundary,
    distanceKm: Number(distanceKm.toFixed(2)),
    note: withinBoundary
      ? `Inside the configured Sivakasi residential assessment boundary (${distanceKm.toFixed(2)} km from center).`
      : `Outside Sivakasi assessment boundary (${distanceKm.toFixed(2)} km from Sivakasi center).`,
  };
}

export async function resolveLocationFromCoords(params: {
  latitude: number;
  longitude: number;
  accuracyM: number;
}): Promise<GeoLocationInfo> {
  const { latitude, longitude, accuracyM } = params;
  const indiaCheck = validateIndiaBoundary(latitude, longitude);
  const sivCheck = validateSivakasiBoundary(latitude, longitude);

  let address = `${latitude.toFixed(5)}° N, ${longitude.toFixed(5)}° E`;
  let locality = '';
  let city = '';
  let district = '';
  let state = '';
  let country = indiaCheck.withinBoundary ? 'India' : '';
  let elevationM: number | null = null;
  let source = 'User / Browser Coordinates';

  try {
    const res = await fetch(
      `/api/geo/reverse?lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}`
    );
    if (res.ok) {
      const data = (await res.json()) as {
        address?: string;
        locality?: string;
        city?: string;
        district?: string;
        state?: string;
        country?: string;
        elevationM?: number | null;
        source?: string;
      };
      address = data.address || address;
      locality = data.locality || '';
      city = data.city || '';
      district = data.district || '';
      state = data.state || '';
      country = data.country || country;
      elevationM = typeof data.elevationM === 'number' ? data.elevationM : null;
      source = data.source || source;
    }
  } catch {
    // Keep raw coordinates & boundary check honestly if reverse geocoder is unreachable
  }

  return {
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
    accuracyM: Math.round(accuracyM),
    address,
    locality,
    city,
    district,
    state,
    country,
    elevationM,
    withinSivakasiBoundary: sivCheck.withinBoundary,
    withinIndiaBoundary: indiaCheck.withinBoundary,
    distanceFromSivakasiCenterKm: sivCheck.distanceKm,
    boundaryNote: indiaCheck.note,
    source,
    capturedAt: new Date().toISOString(),
  };
}
