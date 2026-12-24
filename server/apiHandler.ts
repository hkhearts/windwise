import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  appendUniqueById,
  readBackendState,
  writeBackendState,
  type StoredLocation,
} from './appStore';
import {
  fetchElevationMeters,
  fetchNasaPowerHourly,
  fetchOpenMeteoEra5Reanalysis,
  searchGeocodeLocation,
} from './externalData';

export interface ApiRequestContext {
  method: string;
  pathname: string;
  query: URLSearchParams;
  body: Record<string, unknown> | null;
}

export interface ApiResult {
  status: number;
  data: unknown;
}

export async function handleApiRequest(ctx: ApiRequestContext): Promise<ApiResult> {
  const { method, pathname, query, body } = ctx;
  const route = pathname.replace(/^\/api/, '') || '/';
  const state = readBackendState();

  try {
    if (route === '/health' && method === 'GET') {
      const hasPostgres = Boolean(process.env.DATABASE_URL);
      const hasCdsKey = Boolean(process.env.CDS_API_KEY);
      const hasGoogleMaps = Boolean(process.env.GOOGLE_MAPS_API_KEY);
      return {
        status: 200,
        data: {
          ok: true,
          service: 'AEROSPIRA Research API',
          storageMode: hasPostgres ? 'postgres_configured_with_local_cache' : state.storageMode,
          schemaFile: 'db/schema.sql',
          connectors: {
            nasaPower: {
              status: 'ready',
              endpoint: 'https://power.larc.nasa.gov/api/temporal/hourly/point',
              authRequired: false,
            },
            era5OpenMeteo: {
              status: 'ready',
              endpoint: 'https://archive-api.open-meteo.com/v1/archive',
              authRequired: false,
              note: hasCdsKey
                ? 'Copernicus CDS API key configured.'
                : 'CDS_API_KEY not set; direct CDS netCDF downloads require key. ERA5 hourly reanalysis via Open-Meteo Archive API available for cross-checking.',
            },
            niwe: {
              status: 'manual_or_open_dataset_import',
              portalUrl: 'https://maps.niwe.res.in/',
              openDatasetUrl: 'https://niwe.res.in/Open_data_Set/open_wind_dataset/11/',
              note: 'NIWE interactive map does not expose an unauthenticated public JSON API; upload downloaded CSV/Excel open datasets or reference tables cleanly.',
            },
            nominatimGeocode: {
              status: 'ready',
              authRequired: false,
            },
            googleMapsSatellite: {
              status: hasGoogleMaps ? 'configured' : 'optional_key_missing',
              note: hasGoogleMaps
                ? 'Google Maps key detected.'
                : 'Using OpenStreetMap, OpenTopoMap & Esri World Imagery tiles by default (no key required).',
            },
          },
          counts: {
            locations: state.locations.length,
            datasets: state.datasetsMeta.length,
            simulationRuns: state.simulationRuns.length,
            trainEvents: state.trainEvents.length,
            structuralRuns: state.structuralRuns.length,
            trainedModels: state.trainedModels.length,
            validationChecks: state.validationChecks.length,
          },
        },
      };
    }

    if (route === '/state' && method === 'GET') {
      return { status: 200, data: state };
    }

    if (route === '/locations' && method === 'GET') {
      return { status: 200, data: { locations: state.locations } };
    }

    if (route === '/locations' && method === 'POST') {
      const b = body ?? {};
      const lat = Number(b.latitude);
      const lon = Number(b.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return { status: 400, data: { error: 'Valid numeric latitude and longitude required.' } };
      }
      const elevationM =
        typeof b.elevationM === 'number' && Number.isFinite(b.elevationM)
          ? b.elevationM
          : (await fetchElevationMeters(lat, lon)) ?? 0;

      const loc: StoredLocation = {
        id: typeof b.id === 'string' && b.id ? b.id : `loc-${Date.now()}`,
        name: String(b.name || `Site (${lat.toFixed(3)}°, ${lon.toFixed(3)}°)`),
        region: String(b.region || ''),
        country: String(b.country || ''),
        latitude: lat,
        longitude: lon,
        elevationM,
        terrainCategory:
          (b.terrainCategory as StoredLocation['terrainCategory']) || 'open_rural',
        roughnessZ0M: Number(b.roughnessZ0M ?? 0.05),
        windShearAlpha: Number(b.windShearAlpha ?? 0.143),
        notes: String(b.notes || 'User-selected geographic site.'),
        createdAt: new Date().toISOString(),
      };
      const updated = writeBackendState({
        ...state,
        locations: appendUniqueById(state.locations, loc, 30),
      });
      return { status: 201, data: { location: loc, locations: updated.locations } };
    }

    if (route === '/location/geocode' && method === 'GET') {
      const q = (query.get('q') || '').trim();
      if (!q) return { status: 400, data: { error: 'Query parameter q is required.' } };
      const results = await searchGeocodeLocation(q);
      return { status: 200, data: { results } };
    }

    if (route === '/location/elevation' && method === 'GET') {
      const lat = Number(query.get('lat'));
      const lon = Number(query.get('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return { status: 400, data: { error: 'lat and lon query params required.' } };
      }
      const elevationM = await fetchElevationMeters(lat, lon);
      return { status: 200, data: { latitude: lat, longitude: lon, elevationM } };
    }

    if (route === '/wind/nasa-power' && method === 'GET') {
      const lat = Number(query.get('lat') ?? 9.46);
      const lon = Number(query.get('lon') ?? 77.52);
      const start = (query.get('start') || '20250101').replace(/-/g, '');
      const end = (query.get('end') || '20250131').replace(/-/g, '');
      const result = await fetchNasaPowerHourly({
        latitude: lat,
        longitude: lon,
        startYyyymmdd: start,
        endYyyymmdd: end,
      });
      return { status: result.status === 'connected' ? 200 : 502, data: result };
    }

    if (route === '/wind/era5' && method === 'GET') {
      const lat = Number(query.get('lat') ?? 9.46);
      const lon = Number(query.get('lon') ?? 77.52);
      const start = query.get('start') || '2025-01-01';
      const end = query.get('end') || '2025-01-31';
      const result = await fetchOpenMeteoEra5Reanalysis({
        latitude: lat,
        longitude: lon,
        startDateIso: start,
        endDateIso: end,
      });
      return { status: result.status === 'connected' ? 200 : 502, data: result };
    }

    if (route === '/datasets' && method === 'POST') {
      const b = body ?? {};
      const entry = {
        id: String(b.id || `ds-${Date.now()}`),
        locationId: String(b.locationId || 'loc-rajapalayam-default'),
        name: String(b.name || 'Unnamed Dataset'),
        sourceType: (b.sourceType || 'SYNTHETIC') as PersistedSourceType,
        recordCount: Number(b.recordCount || 0),
        refHeightM: Number(b.refHeightM || 10),
        targetHeightM: Number(b.targetHeightM || 7.62),
        createdAt: new Date().toISOString(),
        summary: (b.summary as Record<string, unknown>) || {},
      };
      const updated = writeBackendState({
        ...state,
        datasetsMeta: appendUniqueById(state.datasetsMeta, entry, 30),
      });
      return { status: 201, data: { dataset: entry, datasetsMeta: updated.datasetsMeta } };
    }

    if (route === '/simulations/run' && method === 'POST') {
      const b = body ?? {};
      const run = {
        ...b,
        id: String(b.id || `sim-${Date.now()}`),
        createdAt: new Date().toISOString(),
      };
      writeBackendState({
        ...state,
        simulationRuns: appendUniqueById(
          state.simulationRuns as Array<{ id: string }>,
          run,
          40
        ),
      });
      return { status: 201, data: { run } };
    }

    if (route === '/train-events' && method === 'POST') {
      const b = body ?? {};
      const evt = {
        ...b,
        id: String(b.id || `train-evt-${Date.now()}`),
        createdAt: new Date().toISOString(),
      };
      writeBackendState({
        ...state,
        trainEvents: appendUniqueById(state.trainEvents as Array<{ id: string }>, evt, 40),
      });
      return { status: 201, data: { event: evt } };
    }

    if (route === '/structural/analyze' && method === 'POST') {
      const b = body ?? {};
      const sRun = {
        ...b,
        id: String(b.id || `struct-${Date.now()}`),
        createdAt: new Date().toISOString(),
      };
      writeBackendState({
        ...state,
        structuralRuns: appendUniqueById(
          state.structuralRuns as Array<{ id: string }>,
          sRun,
          30
        ),
      });
      return { status: 201, data: { structuralRun: sRun } };
    }

    if (route === '/models' && method === 'POST') {
      const b = body ?? {};
      const model = {
        ...b,
        id: String(b.id || `mdl-${Date.now()}`),
        createdAt: new Date().toISOString(),
      };
      writeBackendState({
        ...state,
        trainedModels: appendUniqueById(state.trainedModels as Array<{ id: string }>, model, 30),
      });
      return { status: 201, data: { model } };
    }

    if (route === '/validation' && method === 'POST') {
      const b = body ?? {};
      const chk = {
        ...b,
        id: String(b.id || `val-${Date.now()}`),
        createdAt: new Date().toISOString(),
      };
      writeBackendState({
        ...state,
        validationChecks: appendUniqueById(
          state.validationChecks as Array<{ id: string }>,
          chk,
          50
        ),
      });
      return { status: 201, data: { validationCheck: chk } };
    }

    return { status: 404, data: { error: `Unknown API route: ${method} ${route}` } };
  } catch (err) {
    return {
      status: 500,
      data: {
        error: err instanceof Error ? err.message : 'Unexpected server error',
      },
    };
  }
}

type PersistedSourceType =
  | 'NASA_POWER'
  | 'ERA5_OPEN_METEO'
  | 'NIWE_UPLOAD'
  | 'SYNTHETIC'
  | 'SIMULATED_STRESS_SCENARIO';

export function readNodeRequestBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      if (chunks.length === 0) return resolve(null);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')) as Record<string, unknown>);
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

export async function nodeMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const rawUrl = req.url || '/';
  if (!rawUrl.startsWith('/api/') && rawUrl !== '/api') {
    return next();
  }
  const url = new URL(rawUrl, 'http://localhost');
  const method = (req.method || 'GET').toUpperCase();
  const body = method === 'POST' || method === 'PUT' || method === 'PATCH'
    ? await readNodeRequestBody(req)
    : null;
  const result = await handleApiRequest({
    method,
    pathname: url.pathname,
    query: url.searchParams,
    body,
  });
  res.statusCode = result.status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(result.data));
}
