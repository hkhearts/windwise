export interface ExternalLocationResult {
  name: string;
  displayName: string;
  latitude: number;
  longitude: number;
  elevationM: number | null;
  country?: string;
  region?: string;
  source: string;
}

export interface NasaPowerHourlyPoint {
  timestampUtc: string;
  windSpeed10mMs: number | null;
  windSpeed50mMs: number | null;
  windDirection10mDeg: number | null;
  windDirection50mDeg: number | null;
  temperature2mC: number | null;
  pressureHpa: number | null;
  humidityPct: number | null;
  qualityFlag: 'VALID' | 'MISSING' | 'OUTLIER';
}

export interface NasaPowerFetchResponse {
  status: 'connected' | 'error';
  sourceId: 'NASA_POWER';
  endpoint: string;
  latitude: number;
  longitude: number;
  startDate: string;
  endDate: string;
  retrievedAt: string;
  parameters: Record<string, string>;
  records: NasaPowerHourlyPoint[];
  errorMessage?: string;
}

export async function fetchElevationMeters(lat: number, lon: number): Promise<number | null> {
  try {
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { elevation?: number[] };
    const val = data?.elevation?.[0];
    return typeof val === 'number' && Number.isFinite(val) ? val : null;
  } catch {
    return null;
  }
}

export async function searchGeocodeLocation(query: string): Promise<ExternalLocationResult[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&addressdetails=1&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'AEROSPIRA-DigitalTwin-Research/1.0 (engineering-digital-twin)',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Nominatim search failed (${res.status})`);
  }
  const items = (await res.json()) as Array<{
    display_name: string;
    lat: string;
    lon: string;
    address?: { country?: string; state?: string; town?: string; city?: string };
  }>;

  const results: ExternalLocationResult[] = [];
  for (const item of items) {
    const lat = Number(item.lat);
    const lon = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const elevationM = await fetchElevationMeters(lat, lon);
    results.push({
      name: item.address?.town || item.address?.city || item.display_name.split(',')[0],
      displayName: item.display_name,
      latitude: Number(lat.toFixed(5)),
      longitude: Number(lon.toFixed(5)),
      elevationM,
      country: item.address?.country,
      region: item.address?.state,
      source: 'OpenStreetMap Nominatim + Open-Meteo DEM',
    });
  }
  return results;
}

/**
 * Fetches genuine historical hourly meteorological data from NASA POWER Hourly Point API.
 * Never fabricates missing days or records if the API returns an error.
 */
export async function fetchNasaPowerHourly(params: {
  latitude: number;
  longitude: number;
  startYyyymmdd: string;
  endYyyymmdd: string;
}): Promise<NasaPowerFetchResponse> {
  const { latitude, longitude, startYyyymmdd, endYyyymmdd } = params;
  const endpoint =
    `https://power.larc.nasa.gov/api/temporal/hourly/point` +
    `?parameters=WS10M,WS50M,WD10M,WD50M,T2M,PS,RH2M` +
    `&community=RE&longitude=${longitude.toFixed(4)}&latitude=${latitude.toFixed(4)}` +
    `&start=${startYyyymmdd}&end=${endYyyymmdd}&format=JSON&time-standard=UTC`;

  try {
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) {
      return {
        status: 'error',
        sourceId: 'NASA_POWER',
        endpoint,
        latitude,
        longitude,
        startDate: startYyyymmdd,
        endDate: endYyyymmdd,
        retrievedAt: new Date().toISOString(),
        parameters: {},
        records: [],
        errorMessage: `NASA POWER API returned HTTP ${res.status}`,
      };
    }

    const payload = (await res.json()) as {
      properties?: {
        parameter?: {
          WS10M?: Record<string, number>;
          WS50M?: Record<string, number>;
          WD10M?: Record<string, number>;
          WD50M?: Record<string, number>;
          T2M?: Record<string, number>;
          PS?: Record<string, number>;
          RH2M?: Record<string, number>;
        };
      };
    };

    const p = payload?.properties?.parameter;
    if (!p?.WS10M) {
      return {
        status: 'error',
        sourceId: 'NASA_POWER',
        endpoint,
        latitude,
        longitude,
        startDate: startYyyymmdd,
        endDate: endYyyymmdd,
        retrievedAt: new Date().toISOString(),
        parameters: {},
        records: [],
        errorMessage: 'NASA POWER response did not contain hourly WS10M series.',
      };
    }

    const cleanNum = (v: number | undefined): number | null => {
      if (v === undefined || !Number.isFinite(v) || v <= -900) return null;
      return v;
    };

    const keys = Object.keys(p.WS10M).sort();
    const records: NasaPowerHourlyPoint[] = keys.map((k) => {
      // NASA POWER hourly key format: YYYYMMDDHH
      const iso = `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}T${k.slice(8, 10)}:00:00Z`;
      const ws10 = cleanNum(p.WS10M?.[k]);
      const ws50 = cleanNum(p.WS50M?.[k]);
      const wd10 = cleanNum(p.WD10M?.[k]);
      const wd50 = cleanNum(p.WD50M?.[k]);
      const t2m = cleanNum(p.T2M?.[k]);
      const psKpa = cleanNum(p.PS?.[k]); // NASA POWER PS is in kPa -> convert to hPa (* 10)
      const rh2m = cleanNum(p.RH2M?.[k]);

      let qualityFlag: 'VALID' | 'MISSING' | 'OUTLIER' = 'VALID';
      if (ws10 === null && ws50 === null) qualityFlag = 'MISSING';
      else if ((ws50 ?? ws10 ?? 0) > 65 || (ws50 ?? ws10 ?? 0) < 0) qualityFlag = 'OUTLIER';

      return {
        timestampUtc: iso,
        windSpeed10mMs: ws10,
        windSpeed50mMs: ws50,
        windDirection10mDeg: wd10,
        windDirection50mDeg: wd50,
        temperature2mC: t2m,
        pressureHpa: psKpa !== null ? Number((psKpa * 10).toFixed(2)) : null,
        humidityPct: rh2m,
        qualityFlag,
      };
    });

    return {
      status: 'connected',
      sourceId: 'NASA_POWER',
      endpoint,
      latitude,
      longitude,
      startDate: startYyyymmdd,
      endDate: endYyyymmdd,
      retrievedAt: new Date().toISOString(),
      parameters: {
        WS10M: 'Wind Speed at 10 Meters (m/s)',
        WS50M: 'Wind Speed at 50 Meters (m/s)',
        WD10M: 'Wind Direction at 10 Meters (deg)',
        WD50M: 'Wind Direction at 50 Meters (deg)',
        T2M: 'Temperature at 2 Meters (°C)',
        PS: 'Surface Pressure converted kPa -> hPa',
        RH2M: 'Relative Humidity at 2 Meters (%)',
      },
      records,
    };
  } catch (err) {
    return {
      status: 'error',
      sourceId: 'NASA_POWER',
      endpoint,
      latitude,
      longitude,
      startDate: startYyyymmdd,
      endDate: endYyyymmdd,
      retrievedAt: new Date().toISOString(),
      parameters: {},
      records: [],
      errorMessage: err instanceof Error ? err.message : 'Network error connecting to NASA POWER',
    };
  }
}

/**
 * Fetches ERA5-derived hourly reanalysis via Open-Meteo Archive API (U/V or speed/dir)
 * as an independent historical reanalysis cross-check when CDS API key is not configured.
 */
export async function fetchOpenMeteoEra5Reanalysis(params: {
  latitude: number;
  longitude: number;
  startDateIso: string; // YYYY-MM-DD
  endDateIso: string; // YYYY-MM-DD
}) {
  const { latitude, longitude, startDateIso, endDateIso } = params;
  const endpoint =
    `https://archive-api.open-meteo.com/v1/archive` +
    `?latitude=${latitude.toFixed(4)}&longitude=${longitude.toFixed(4)}` +
    `&start_date=${startDateIso}&end_date=${endDateIso}` +
    `&hourly=temperature_2m,relative_humidity_2m,surface_pressure,wind_speed_10m,wind_speed_100m,wind_direction_10m,wind_direction_100m,wind_gusts_10m` +
    `&wind_speed_unit=ms&timezone=UTC`;

  try {
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) {
      return {
        status: 'error' as const,
        endpoint,
        records: [],
        errorMessage: `Open-Meteo ERA5 archive returned HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as {
      elevation?: number;
      hourly?: {
        time: string[];
        temperature_2m: Array<number | null>;
        relative_humidity_2m: Array<number | null>;
        surface_pressure: Array<number | null>;
        wind_speed_10m: Array<number | null>;
        wind_speed_100m: Array<number | null>;
        wind_direction_10m: Array<number | null>;
        wind_direction_100m: Array<number | null>;
        wind_gusts_10m: Array<number | null>;
      };
    };
    const h = data.hourly;
    if (!h?.time) {
      return {
        status: 'error' as const,
        endpoint,
        records: [],
        errorMessage: 'Open-Meteo ERA5 response missing hourly series.',
      };
    }

    const records = h.time.map((t, i) => {
      const ws10 = h.wind_speed_10m[i];
      const wd10 = h.wind_direction_10m[i];
      const dirRad = ((wd10 ?? 0) * Math.PI) / 180;
      const u = ws10 !== null ? Number((-ws10 * Math.sin(dirRad)).toFixed(3)) : null;
      const v = ws10 !== null ? Number((-ws10 * Math.cos(dirRad)).toFixed(3)) : null;
      return {
        timestampUtc: `${t}:00Z`,
        windSpeed10mMs: ws10,
        windSpeed100mMs: h.wind_speed_100m[i],
        windDirection10mDeg: wd10,
        windDirection100mDeg: h.wind_direction_100m[i],
        windGusts10mMs: h.wind_gusts_10m[i],
        uComponentMs: u,
        vComponentMs: v,
        temperature2mC: h.temperature_2m[i],
        pressureHpa: h.surface_pressure[i],
        humidityPct: h.relative_humidity_2m[i],
      };
    });

    return {
      status: 'connected' as const,
      sourceId: 'ERA5_OPEN_METEO',
      endpoint,
      elevationM: data.elevation ?? null,
      retrievedAt: new Date().toISOString(),
      records,
    };
  } catch (err) {
    return {
      status: 'error' as const,
      endpoint,
      records: [],
      errorMessage: err instanceof Error ? err.message : 'Network error connecting to ERA5 Open-Meteo archive',
    };
  }
}
