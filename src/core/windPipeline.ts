export type ProvenanceType =
  | 'MEASURED_OR_REANALYSIS'
  | 'DERIVED'
  | 'SYNTHETIC'
  | 'SIMULATED_STRESS_SCENARIO';

export type WindProfileModel = 'power_law' | 'logarithmic';

export interface ProcessedWindRecord {
  timestampUtc: string;
  timezone: string;
  latitude: number;
  longitude: number;
  refHeightM: number;
  estimatedHeightM: number;
  windSpeedOrigMs: number;
  windSpeedHeightAdjMs: number;
  windSpeedSiteAdjMs: number;
  uComponentMs: number;
  vComponentMs: number;
  windDirectionDeg: number;
  windGustMs: number;
  temperatureC: number;
  pressureHpa: number;
  humidityPct: number;
  airDensityKgM3: number;
  dataSource: string;
  datasetId: string;
  dataType: ProvenanceType;
  qualityFlag: 'VALID' | 'MISSING' | 'OUTLIER' | 'DUPLICATE_REMOVED' | 'INTERPOLATED';
  retrievalDate: string;
}

export interface WindProcessingConfig {
  targetHeightM: number;
  profileModel: WindProfileModel;
  windShearAlpha: number;
  roughnessZ0M: number;
  siteAdjustmentFactor: number; // e.g., terrain/obstacle shielding multiplier (default 1.0 = unscaled)
  defaultTempC: number;
  defaultPressureHpa: number;
  defaultHumidityPct: number;
}

export interface ProcessingSummary {
  datasetId: string;
  sourceName: string;
  profileModel: WindProfileModel;
  refHeightM: number;
  targetHeightM: number;
  totalRawCount: number;
  validCount: number;
  missingCount: number;
  outlierCount: number;
  duplicatesRemoved: number;
  meanOrigMs: number;
  meanHeightAdjMs: number;
  meanSiteAdjMs: number;
  meanAirDensityKgM3: number;
  dominantDirectionDeg: number;
  dominantSector: string;
  uncertaintyNote: string;
}

export const COMPASS_16 = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
] as const;

export function degToCompass(deg: number): string {
  const norm = ((deg % 360) + 360) % 360;
  return COMPASS_16[Math.round(norm / 22.5) % 16];
}

export function uvFromSpeedDir(speedMs: number, directionDeg: number): { u: number; v: number } {
  const rad = (directionDeg * Math.PI) / 180;
  return {
    u: Number((-speedMs * Math.sin(rad)).toFixed(4)),
    v: Number((-speedMs * Math.cos(rad)).toFixed(4)),
  };
}

export function speedDirFromUV(u: number, v: number): { speedMs: number; directionDeg: number } {
  const speedMs = Math.hypot(u, v);
  const rad = Math.atan2(-u, -v);
  const directionDeg = ((rad * 180) / Math.PI + 360) % 360;
  return { speedMs, directionDeg };
}

/**
 * Air density from ideal gas law corrected with Tetens saturation vapor pressure.
 */
export function estimateAirDensityFromMet(
  temperatureC: number,
  pressureHpa: number,
  humidityPct: number
): number {
  const tK = Math.max(200, temperatureC + 273.15);
  const pPa = Math.max(40000, pressureHpa * 100);
  const rh = Math.max(0, Math.min(100, humidityPct)) / 100;
  const esPa = 610.78 * Math.exp((17.27 * temperatureC) / (temperatureC + 237.3));
  const pvPa = rh * esPa;
  const pdPa = Math.max(0, pPa - pvPa);
  const rho = pdPa / (287.058 * tK) + pvPa / (461.495 * tK);
  return Number(rho.toFixed(4));
}

/**
 * Height extrapolation preserving original speed separately from height-adjusted & site-adjusted speeds.
 */
export function extrapolateWindSpeed(params: {
  vRefMs: number;
  zRefM: number;
  zTargetM: number;
  model: WindProfileModel;
  alpha: number;
  z0M: number;
}): number {
  const vRef = Math.max(0, params.vRefMs);
  const zRef = Math.max(0.5, params.zRefM);
  const zTarget = Math.max(0.5, params.zTargetM);
  if (Math.abs(zTarget - zRef) < 1e-6) return vRef;

  if (params.model === 'logarithmic') {
    const z0 = Math.max(0.0002, Math.min(zRef * 0.4, params.z0M));
    const denom = Math.log(zRef / z0);
    const num = Math.log(Math.max(z0 * 1.1, zTarget) / z0);
    if (denom <= 0) return vRef;
    return Math.max(0, vRef * (num / denom));
  }

  return Math.max(0, vRef * Math.pow(zTarget / zRef, params.alpha));
}

export interface RawExternalPoint {
  timestampUtc: string;
  windSpeedMs: number | null;
  windDirectionDeg: number | null;
  windGustMs?: number | null;
  temperatureC?: number | null;
  pressureHpa?: number | null;
  humidityPct?: number | null;
  refHeightM: number;
  qualityFlag?: 'VALID' | 'MISSING' | 'OUTLIER';
}

export function processRawWindSeries(params: {
  raw: RawExternalPoint[];
  latitude: number;
  longitude: number;
  dataSource: string;
  datasetId: string;
  dataType: 'MEASURED_OR_REANALYSIS' | 'DERIVED';
  config: WindProcessingConfig;
  retrievalDate?: string;
}): { records: ProcessedWindRecord[]; summary: ProcessingSummary } {
  const { raw, latitude, longitude, dataSource, datasetId, dataType, config } = params;
  const retrievalDate = params.retrievalDate ?? new Date().toISOString();

  const seenTimestamps = new Set<string>();
  let duplicatesRemoved = 0;
  let missingCount = 0;
  let outlierCount = 0;

  // Sort chronologically first
  const sorted = [...raw].sort((a, b) => a.timestampUtc.localeCompare(b.timestampUtc));
  const records: ProcessedWindRecord[] = [];

  for (const row of sorted) {
    if (seenTimestamps.has(row.timestampUtc)) {
      duplicatesRemoved += 1;
      continue;
    }
    seenTimestamps.add(row.timestampUtc);

    if (row.windSpeedMs === null || !Number.isFinite(row.windSpeedMs) || row.qualityFlag === 'MISSING') {
      missingCount += 1;
      continue;
    }
    if (row.windSpeedMs < 0 || row.windSpeedMs > 65 || row.qualityFlag === 'OUTLIER') {
      outlierCount += 1;
      continue;
    }

    const vOrig = Number(row.windSpeedMs.toFixed(3));
    const dir = (((row.windDirectionDeg ?? 0) % 360) + 360) % 360;
    const temp = row.temperatureC ?? config.defaultTempC;
    const press = row.pressureHpa ?? config.defaultPressureHpa;
    const hum = row.humidityPct ?? config.defaultHumidityPct;
    const rho = estimateAirDensityFromMet(temp, press, hum);

    const vHeight = extrapolateWindSpeed({
      vRefMs: vOrig,
      zRefM: row.refHeightM,
      zTargetM: config.targetHeightM,
      model: config.profileModel,
      alpha: config.windShearAlpha,
      z0M: config.roughnessZ0M,
    });
    const vSite = Number((vHeight * config.siteAdjustmentFactor).toFixed(3));
    const { u, v } = uvFromSpeedDir(vSite, dir);
    const gust = row.windGustMs ?? Number((vSite * 1.32).toFixed(3));

    records.push({
      timestampUtc: row.timestampUtc,
      timezone: 'UTC',
      latitude,
      longitude,
      refHeightM: row.refHeightM,
      estimatedHeightM: Number(config.targetHeightM.toFixed(2)),
      windSpeedOrigMs: vOrig,
      windSpeedHeightAdjMs: Number(vHeight.toFixed(3)),
      windSpeedSiteAdjMs: vSite,
      uComponentMs: u,
      vComponentMs: v,
      windDirectionDeg: Number(dir.toFixed(1)),
      windGustMs: Number(gust.toFixed(3)),
      temperatureC: Number(temp.toFixed(2)),
      pressureHpa: Number(press.toFixed(2)),
      humidityPct: Number(hum.toFixed(1)),
      airDensityKgM3: rho,
      dataSource,
      datasetId,
      dataType,
      qualityFlag: 'VALID',
      retrievalDate,
    });
  }

  const n = Math.max(1, records.length);
  const meanOrigMs = records.reduce((s, r) => s + r.windSpeedOrigMs, 0) / n;
  const meanHeightAdjMs = records.reduce((s, r) => s + r.windSpeedHeightAdjMs, 0) / n;
  const meanSiteAdjMs = records.reduce((s, r) => s + r.windSpeedSiteAdjMs, 0) / n;
  const meanAirDensityKgM3 = records.reduce((s, r) => s + r.airDensityKgM3, 0) / n;

  const sectorBins = new Array<number>(16).fill(0);
  for (const r of records) {
    sectorBins[Math.round(r.windDirectionDeg / 22.5) % 16] += 1;
  }
  let domIdx = 0;
  for (let i = 1; i < 16; i++) {
    if (sectorBins[i] > sectorBins[domIdx]) domIdx = i;
  }

  const refH = sorted[0]?.refHeightM ?? 10;

  return {
    records,
    summary: {
      datasetId,
      sourceName: dataSource,
      profileModel: config.profileModel,
      refHeightM: refH,
      targetHeightM: Number(config.targetHeightM.toFixed(2)),
      totalRawCount: sorted.length,
      validCount: records.length,
      missingCount,
      outlierCount,
      duplicatesRemoved,
      meanOrigMs: Number(meanOrigMs.toFixed(3)),
      meanHeightAdjMs: Number(meanHeightAdjMs.toFixed(3)),
      meanSiteAdjMs: Number(meanSiteAdjMs.toFixed(3)),
      meanAirDensityKgM3: Number(meanAirDensityKgM3.toFixed(4)),
      dominantDirectionDeg: domIdx * 22.5,
      dominantSector: COMPASS_16[domIdx],
      uncertaintyNote:
        `Height adjustment from ${refH} m to ${config.targetHeightM.toFixed(2)} m uses ${
          config.profileModel === 'power_law'
            ? `power-law alpha=${config.windShearAlpha}`
            : `logarithmic z0=${config.roughnessZ0M} m`
        } with site adjustment factor ${config.siteAdjustmentFactor.toFixed(2)}. Original source speeds remain unmodified in windSpeedOrigMs.`,
    },
  };
}
