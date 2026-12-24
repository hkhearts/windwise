import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

export interface NiweGridPoint {
  latitude: number;
  longitude: number;
  heightM: number;
  meanWindSpeedMs: number;
  powerDensityWm2: number | null;
  weibullK: number | null;
  weibullA: number | null;
  spatialResolution: string;
  observationPeriod: string;
  sourceName: string;
  sourceUrl: string;
}

const NIWE_STORE_PATH = process.env.VERCEL
  ? '/tmp/windwise-niwe-grid.json'
  : path.resolve(process.cwd(), '.windwise-data', 'niwe-grid.json');

function loadNiweGridPoints(): NiweGridPoint[] {
  try {
    if (fs.existsSync(NIWE_STORE_PATH)) {
      return JSON.parse(fs.readFileSync(NIWE_STORE_PATH, 'utf-8')) as NiweGridPoint[];
    }
  } catch {
    // Ignore read error
  }
  return [];
}

function saveNiweGridPoints(pts: NiweGridPoint[]) {
  try {
    const dir = path.dirname(NIWE_STORE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(NIWE_STORE_PATH, JSON.stringify(pts, null, 2), 'utf-8');
  } catch {
    // Read-only filesystem safe
  }
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function fitWeibullJustus(speeds: number[]): { k: number; a: number } {
  const valid = speeds.filter((v) => Number.isFinite(v) && v > 0.05);
  if (valid.length < 24) return { k: 2.0, a: 3.0 };
  const mean = valid.reduce((s, v) => s + v, 0) / valid.length;
  const variance = valid.reduce((s, v) => s + (v - mean) ** 2, 0) / valid.length;
  const std = Math.sqrt(variance);
  if (mean < 0.05 || std < 0.05) return { k: 2.0, a: Math.max(0.2, mean / 0.886) };
  const k = Math.max(1.05, Math.min(4.8, Math.pow(std / mean, -1.086)));
  // Approximate Gamma(1 + 1/k)
  const x = 1 + 1 / k;
  const gamma =
    Math.sqrt((2 * Math.PI) / x) *
    Math.pow((1 / Math.E) * (x + 1 / (12 * x - 1 / (10 * x))), x);
  const a = mean / Math.max(0.5, gamma);
  return { k: Number(k.toFixed(3)), a: Number(a.toFixed(3)) };
}

function computeAirDensity(tempC: number, pressureHpa: number, rhPct: number): number {
  const tK = Math.max(220, tempC + 273.15);
  const pPa = Math.max(50000, pressureHpa * 100);
  const rh = Math.max(0, Math.min(100, rhPct)) / 100;
  const es = 610.78 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  const pv = rh * es;
  return Number(((pPa - pv) / (287.058 * tK) + pv / (461.495 * tK)).toFixed(4));
}

function computeDominantDirection(dirs: number[]): { dominantDeg: number; sectorCounts: number[] } {
  const counts = new Array<number>(16).fill(0);
  for (const d of dirs) {
    if (!Number.isFinite(d)) continue;
    counts[Math.round((((d % 360) + 360) % 360) / 22.5) % 16] += 1;
  }
  let best = 0;
  for (let i = 1; i < 16; i++) if (counts[i] > counts[best]) best = i;
  return { dominantDeg: best * 22.5, sectorCounts: counts };
}

async function fetchElevation(lat: number, lon: number): Promise<number | null> {
  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/elevation?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}`,
      { signal: AbortSignal.timeout(7000) }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { elevation?: number[] };
    const val = json.elevation?.[0];
    return typeof val === 'number' && Number.isFinite(val) ? Number(val.toFixed(1)) : null;
  } catch {
    return null;
  }
}

async function reverseGeocode(lat: number, lon: number) {
  const elevationM = await fetchElevation(lat, lon);
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=18&addressdetails=1`;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'WindWise-India-Residential-PWA/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return {
        status: 'partial' as const,
        latitude: lat,
        longitude: lon,
        elevationM,
        address: `Coordinates ${lat.toFixed(5)}° N, ${lon.toFixed(5)}° E`,
        locality: '',
        city: '',
        district: '',
        state: '',
        country: '',
        source: 'Open-Meteo DEM (Nominatim unavailable)',
        retrievedAt: new Date().toISOString(),
      };
    }
    const data = (await res.json()) as {
      display_name?: string;
      address?: {
        suburb?: string;
        neighbourhood?: string;
        village?: string;
        town?: string;
        city?: string;
        county?: string;
        state_district?: string;
        state?: string;
        country?: string;
      };
    };
    const a = data.address ?? {};
    return {
      status: 'connected' as const,
      latitude: lat,
      longitude: lon,
      elevationM,
      address: data.display_name || `${lat.toFixed(5)}° N, ${lon.toFixed(5)}° E`,
      locality: a.neighbourhood || a.suburb || a.village || '',
      city: a.town || a.city || a.village || '',
      district: a.state_district || a.county || '',
      state: a.state || '',
      country: a.country || '',
      source: 'OpenStreetMap Nominatim + Open-Meteo DEM Elevation',
      retrievedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      status: 'error' as const,
      latitude: lat,
      longitude: lon,
      elevationM,
      address: `${lat.toFixed(5)}° N, ${lon.toFixed(5)}° E`,
      locality: '',
      city: '',
      district: '',
      state: '',
      country: '',
      source: 'Reverse geocoding failed',
      errorMessage: err instanceof Error ? err.message : 'Network error',
      retrievedAt: new Date().toISOString(),
    };
  }
}

async function fetchLiveWindAssessment(lat: number, lon: number) {
  // Trailing 365 days ending 7 days ago to guarantee finalized satellite/reanalysis records
  const end = new Date(Date.now() - 7 * 86400_000);
  const start = new Date(end.getTime() - 364 * 86400_000);
  const fmtCompact = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');
  const fmtIso = (d: Date) => d.toISOString().slice(0, 10);

  const nasaUrl =
    `https://power.larc.nasa.gov/api/temporal/hourly/point` +
    `?parameters=WS10M,WS50M,WD10M,WD50M,T2M,PS,RH2M` +
    `&community=RE&longitude=${lon.toFixed(4)}&latitude=${lat.toFixed(4)}` +
    `&start=${fmtCompact(start)}&end=${fmtCompact(end)}&format=JSON&time-standard=UTC`;

  const era5Url =
    `https://archive-api.open-meteo.com/v1/archive` +
    `?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&start_date=${fmtIso(start)}&end_date=${fmtIso(end)}` +
    `&hourly=wind_speed_10m,wind_speed_100m,wind_direction_10m,temperature_2m,surface_pressure,relative_humidity_2m` +
    `&wind_speed_unit=ms&timezone=UTC`;

  const [nasaRes, era5Res] = await Promise.allSettled([
    fetch(nasaUrl, { signal: AbortSignal.timeout(18000) }),
    fetch(era5Url, { signal: AbortSignal.timeout(18000) }),
  ]);

  let nasaSummary: Record<string, unknown> | null = null;
  let era5Summary: Record<string, unknown> | null = null;
  const errors: string[] = [];

  if (nasaRes.status === 'fulfilled' && nasaRes.value.ok) {
    const json = (await nasaRes.value.json()) as {
      properties?: {
        parameter?: Record<string, Record<string, number>>;
      };
    };
    const p = json.properties?.parameter;
    if (p?.WS10M && p?.WS50M) {
      const keys = Object.keys(p.WS10M).sort();
      const ws10: number[] = [];
      const ws50: number[] = [];
      const wd50: number[] = [];
      const temps: number[] = [];
      const pressuresHpa: number[] = [];
      const rhs: number[] = [];
      const monthSums = new Array<number>(12).fill(0);
      const monthCounts = new Array<number>(12).fill(0);
      const speedBins = new Array<number>(20).fill(0); // 0-1, 1-2, ... 19-20 m/s

      for (const k of keys) {
        const v10 = p.WS10M[k];
        const v50 = p.WS50M[k];
        const dir = p.WD50M?.[k] ?? p.WD10M?.[k];
        const t = p.T2M?.[k];
        const ps = p.PS?.[k];
        const rh = p.RH2M?.[k];

        if (Number.isFinite(v10) && v10 >= 0 && v10 < 65) ws10.push(v10);
        if (Number.isFinite(v50) && v50 >= 0 && v50 < 65) {
          ws50.push(v50);
          const mo = Math.max(0, Math.min(11, Number(k.slice(4, 6)) - 1));
          monthSums[mo] += v50;
          monthCounts[mo] += 1;
          const b = Math.min(19, Math.floor(v50));
          speedBins[b] += 1;
        }
        if (Number.isFinite(dir) && dir >= 0) wd50.push(dir);
        if (Number.isFinite(t) && t > -40 && t < 60) temps.push(t);
        if (Number.isFinite(ps) && ps > 40) pressuresHpa.push(ps * 10);
        if (Number.isFinite(rh) && rh >= 0 && rh <= 100) rhs.push(rh);
      }

      if (ws50.length > 100) {
        const mean10 = ws10.reduce((s, v) => s + v, 0) / Math.max(1, ws10.length);
        const mean50 = ws50.reduce((s, v) => s + v, 0) / ws50.length;
        const meanT = temps.length > 0 ? temps.reduce((s, v) => s + v, 0) / temps.length : 28.5;
        const meanP = pressuresHpa.length > 0 ? pressuresHpa.reduce((s, v) => s + v, 0) / pressuresHpa.length : 998;
        const meanRh = rhs.length > 0 ? rhs.reduce((s, v) => s + v, 0) / rhs.length : 60;
        const airDensity = computeAirDensity(meanT, meanP, meanRh);
        const wpd50 = ws50.reduce((s, v) => s + 0.5 * airDensity * v ** 3, 0) / ws50.length;
        const weibull50 = fitWeibullJustus(ws50);
        const weibull10 = fitWeibullJustus(ws10);
        const dirStats = computeDominantDirection(wd50);
        const inferredAlpha =
          mean10 > 0.2 && mean50 > 0.2
            ? Math.max(0.08, Math.min(0.45, Math.log(mean50 / mean10) / Math.log(50 / 10)))
            : 0.2;

        nasaSummary = {
          sourceName: 'NASA POWER Hourly API (MERRA-2 Reanalysis)',
          sourceUrl: 'https://power.larc.nasa.gov/api/temporal/hourly/point',
          spatialResolution: '0.5° × 0.625° (~50 km gridded assimilation)',
          observationPeriod: `${fmtIso(start)} to ${fmtIso(end)} (${ws50.length} hourly points)`,
          referenceHeightM: 10,
          secondaryHeightM: 50,
          meanWindSpeed10mMs: Number(mean10.toFixed(3)),
          meanWindSpeed50mMs: Number(mean50.toFixed(3)),
          powerDensity50mWm2: Number(wpd50.toFixed(2)),
          weibull10m: weibull10,
          weibull50m: weibull50,
          inferredShearAlpha: Number(inferredAlpha.toFixed(3)),
          meanTemperatureC: Number(meanT.toFixed(2)),
          meanPressureHpa: Number(meanP.toFixed(1)),
          meanHumidityPct: Number(meanRh.toFixed(1)),
          airDensityKgM3: airDensity,
          dominantDirectionDeg: dirStats.dominantDeg,
          directionSectorCounts: dirStats.sectorCounts,
          monthlyMeans50mMs: monthSums.map((s, i) =>
            monthCounts[i] > 0 ? Number((s / monthCounts[i]).toFixed(2)) : 0
          ),
          speedDistribution50mPct: speedBins.map((c) => Number(((c / ws50.length) * 100).toFixed(2))),
          dataQualityStatus: 'NEARBY_MODELLED_REANALYSIS',
          retrievedAt: new Date().toISOString(),
        };
      }
    }
  } else {
    errors.push('NASA POWER hourly API did not respond with valid wind records.');
  }

  if (era5Res.status === 'fulfilled' && era5Res.value.ok) {
    const json = (await era5Res.value.json()) as {
      elevation?: number;
      hourly?: {
        wind_speed_10m?: Array<number | null>;
        wind_speed_100m?: Array<number | null>;
        wind_direction_10m?: Array<number | null>;
        temperature_2m?: Array<number | null>;
        surface_pressure?: Array<number | null>;
        relative_humidity_2m?: Array<number | null>;
      };
    };
    const h = json.hourly;
    if (h?.wind_speed_10m) {
      const ws10 = h.wind_speed_10m.filter((v): v is number => v !== null && Number.isFinite(v));
      const ws100 = (h.wind_speed_100m ?? []).filter((v): v is number => v !== null && Number.isFinite(v));
      const mean10 = ws10.reduce((s, v) => s + v, 0) / Math.max(1, ws10.length);
      const mean100 = ws100.reduce((s, v) => s + v, 0) / Math.max(1, ws100.length);
      const shear10to100 =
        mean10 > 0.2 && mean100 > 0.2
          ? Math.max(0.08, Math.min(0.45, Math.log(mean100 / mean10) / Math.log(100 / 10)))
          : 0.22;

      era5Summary = {
        sourceName: 'Copernicus ERA5 Reanalysis (via Open-Meteo Archive)',
        sourceUrl: 'https://archive-api.open-meteo.com/v1/archive',
        spatialResolution: '~0.25° (~28 km gridded reanalysis)',
        observationPeriod: `${fmtIso(start)} to ${fmtIso(end)} (${ws10.length} hourly points)`,
        meanWindSpeed10mMs: Number(mean10.toFixed(3)),
        meanWindSpeed100mMs: Number(mean100.toFixed(3)),
        weibull10m: fitWeibullJustus(ws10),
        weibull100m: fitWeibullJustus(ws100),
        inferredShearAlpha: Number(shear10to100.toFixed(3)),
        dataQualityStatus: 'NEARBY_MODELLED_REANALYSIS',
        retrievedAt: new Date().toISOString(),
      };
    }
  } else {
    errors.push('Open-Meteo ERA5 archive did not respond with valid wind records.');
  }

  // Match nearest official NIWE CSV grid point if user/admin uploaded NIWE datasets
  const niwePts = loadNiweGridPoints();
  let nearestNiwe: (NiweGridPoint & { distanceKm: number }) | null = null;
  if (niwePts.length > 0) {
    let bestDist = Infinity;
    for (const pt of niwePts) {
      const d = haversineKm(lat, lon, pt.latitude, pt.longitude);
      if (d < bestDist) {
        bestDist = d;
        nearestNiwe = { ...pt, distanceKm: Number(d.toFixed(2)) };
      }
    }
  }

  if (!nasaSummary && !era5Summary && !nearestNiwe) {
    return {
      status: 'error' as const,
      latitude: lat,
      longitude: lon,
      errorMessage:
        errors.join(' ') ||
        'No wind-resource dataset could be retrieved from live providers. Check internet connection or upload an official NIWE CSV dataset.',
      retrievedAt: new Date().toISOString(),
    };
  }

  return {
    status: 'connected' as const,
    latitude: lat,
    longitude: lon,
    retrievedAt: new Date().toISOString(),
    nasaPower: nasaSummary,
    era5: era5Summary,
    niweNearestGrid: nearestNiwe,
    niwePortalNote:
      'NIWE interactive maps (20m/120m/150m) do not expose an unauthenticated public JSON API; upload official NIWE open-dataset CSV exports on Profile/Reports to match nearest grid points directly.',
    providerErrors: errors,
  };
}

async function fetchTerrainElevationGrid(lat: number, lon: number) {
  const gridSize = 9;
  const halfSpanDeg = 0.008; // ~900 m radius (~1.8 km x 1.8 km tile)
  const lats: number[] = [];
  const lons: number[] = [];
  for (let r = 0; r < gridSize; r++) {
    const la = lat + halfSpanDeg * (1 - (2 * r) / (gridSize - 1));
    for (let c = 0; c < gridSize; c++) {
      const lo = lon + halfSpanDeg * ((2 * c) / (gridSize - 1) - 1);
      lats.push(Number(la.toFixed(5)));
      lons.push(Number(lo.toFixed(5)));
    }
  }
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats.join(',')}&longitude=${lons.join(',')}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      return {
        status: 'error' as const,
        gridSize,
        halfSpanDeg,
        centerLat: lat,
        centerLon: lon,
        elevations: [],
        errorMessage: `Open-Meteo DEM returned HTTP ${res.status}`,
      };
    }
    const json = (await res.json()) as { elevation?: number[] };
    const elevs = Array.isArray(json.elevation) ? json.elevation : [];
    if (elevs.length !== gridSize * gridSize) {
      return {
        status: 'error' as const,
        gridSize,
        halfSpanDeg,
        centerLat: lat,
        centerLon: lon,
        elevations: [],
        errorMessage: 'Incomplete elevation grid returned.',
      };
    }
    const minM = Math.min(...elevs);
    const maxM = Math.max(...elevs);
    const centerElevM = elevs[Math.floor((gridSize * gridSize) / 2)];
    return {
      status: 'connected' as const,
      source: 'Open-Meteo DEM Elevation (SRTM / Copernicus 90m-30m derived)',
      gridSize,
      halfSpanDeg,
      spanMetersApprox: Math.round(halfSpanDeg * 2 * 111320),
      centerLat: lat,
      centerLon: lon,
      centerElevationM: Number(centerElevM.toFixed(1)),
      minElevationM: Number(minM.toFixed(1)),
      maxElevationM: Number(maxM.toFixed(1)),
      reliefM: Number((maxM - minM).toFixed(1)),
      elevations: elevs.map((e) => Number(e.toFixed(1))),
      retrievedAt: new Date().toISOString(),
      reconstructionNote:
        'Estimated terrain reconstruction from gridded DEM elevation samples. Individual residential buildings, trees, and micro-obstacles are not surveyed from LiDAR.',
    };
  } catch (err) {
    return {
      status: 'error' as const,
      gridSize,
      halfSpanDeg,
      centerLat: lat,
      centerLon: lon,
      elevations: [],
      errorMessage: err instanceof Error ? err.message : 'Network error fetching elevation grid',
    };
  }
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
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

export async function windwiseMiddleware(req: IncomingMessage, res: ServerResponse, next?: () => void) {
  const rawUrl = req.url || '/';
  if (!rawUrl.startsWith('/api/') && rawUrl !== '/api') {
    if (next) return next();
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'Not found' }));
    return;
  }

  const url = new URL(rawUrl, 'https://windwise.local');
  const route = url.pathname.replace(/^\/api/, '') || '/';
  const method = (req.method || 'GET').toUpperCase();

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');

  try {
    if (route === '/health' && method === 'GET') {
      const niweCount = loadNiweGridPoints().length;
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          ok: true,
          app: 'WindWise – All-India Residential Wind Energy Assessment',
          supabaseConfigured: Boolean(process.env.VITE_SUPABASE_URL && process.env.VITE_SUPABASE_ANON_KEY),
          niweGridPointsLoaded: niweCount,
          sources: {
            niwe: 'CSV Import Ready (https://niwe.res.in/Open_data_Set/open_wind_dataset/11/)',
            nasaPower: 'Live Hourly API Ready (https://power.larc.nasa.gov)',
            era5: 'Live Open-Meteo ERA5 Archive Ready',
            nominatim: 'Live Reverse Geocoding Ready',
            elevation: 'Open-Meteo DEM Elevation Ready',
          },
        })
      );
      return;
    }

    if (route === '/geo/reverse' && method === 'GET') {
      const lat = Number(url.searchParams.get('lat'));
      const lon = Number(url.searchParams.get('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Numeric lat and lon required' }));
        return;
      }
      const data = await reverseGeocode(lat, lon);
      res.statusCode = data.status === 'error' ? 502 : 200;
      res.end(JSON.stringify(data));
      return;
    }

    if (route === '/wind/assess' && method === 'GET') {
      const lat = Number(url.searchParams.get('lat'));
      const lon = Number(url.searchParams.get('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Numeric lat and lon required' }));
        return;
      }
      const data = await fetchLiveWindAssessment(lat, lon);
      res.statusCode = data.status === 'connected' ? 200 : 502;
      res.end(JSON.stringify(data));
      return;
    }

    if (route === '/terrain/grid' && method === 'GET') {
      const lat = Number(url.searchParams.get('lat'));
      const lon = Number(url.searchParams.get('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Numeric lat and lon required' }));
        return;
      }
      const data = await fetchTerrainElevationGrid(lat, lon);
      res.statusCode = data.status === 'connected' ? 200 : 502;
      res.end(JSON.stringify(data));
      return;
    }

    if (route === '/niwe/import' && method === 'POST') {
      const body = await readJsonBody(req);
      const pts = Array.isArray(body?.points) ? (body.points as NiweGridPoint[]) : [];
      const valid = pts.filter(
        (p) =>
          Number.isFinite(p.latitude) &&
          Number.isFinite(p.longitude) &&
          Number.isFinite(p.meanWindSpeedMs) &&
          Number.isFinite(p.heightM)
      );
      if (valid.length === 0) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'No valid NIWE grid records found.' }));
        return;
      }
      saveNiweGridPoints(valid);
      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true, importedCount: valid.length }));
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: `Unknown API route: ${method} ${route}` }));
  } catch (err) {
    res.statusCode = 500;
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Internal error' }));
  }
}
