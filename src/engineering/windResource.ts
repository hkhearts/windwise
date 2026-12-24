import * as XLSX from 'xlsx';
import type {
  DataProvenance,
  DatasetQualityReport,
  MonthlyWindStats,
  SiteConfiguration,
  TurbineDesignConfig,
  WindDatasetSummary,
  WindObservationRecord,
  WindRoseSector,
} from './types';
import { DESIGN_4KW, DESIGN_12KW, RAJAPALAYAM_SCREENING_REFERENCE } from './configPresets';

export const SELECTABLE_HEIGHTS_M: { label: string; heightM: number }[] = [
  { label: '25 ft (7.62 m) — Design Ref', heightM: 7.62 },
  { label: '10 m (Standard Met)', heightM: 10 },
  { label: '20 m', heightM: 20 },
  { label: '50 m (Regional Screening Ref)', heightM: 50 },
  { label: '80 m', heightM: 80 },
  { label: '120 m', heightM: 120 },
  { label: '150 m', heightM: 150 },
];

const CARDINAL_16 = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
];

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function degreesToCardinal16(deg: number): string {
  const norm = ((deg % 360) + 360) % 360;
  const idx = Math.round(norm / 22.5) % 16;
  return CARDINAL_16[idx];
}

/**
 * Wind-height extrapolation power law: V(z) = V_ref * (z / z_ref)^alpha
 */
export function extrapolateWindSpeed(
  vRefMs: number,
  zRefM: number,
  zTargetM: number,
  alpha: number
): number {
  if (vRefMs <= 0) return 0;
  const ratio = Math.max(0.05, zTargetM) / Math.max(0.5, zRefM);
  return vRefMs * Math.pow(ratio, Math.max(0.05, Math.min(0.6, alpha)));
}

/**
 * Decomposes wind speed & compass azimuth (from-direction) into 3D meteorological velocity components (m/s).
 */
export function windVectorComponentsXYZ(
  speedMs: number,
  fromDirectionDeg: number,
  verticalTiltMs = 0
): { vx: number; vy: number; vz: number } {
  const rad = (fromDirectionDeg * Math.PI) / 180;
  // Wind blowing FROM directionDeg travels TOWARD (directionDeg + 180)
  return {
    vx: -speedMs * Math.sin(rad), // East-West (+X = East)
    vy: verticalTiltMs,           // Vertical updraft/downdraft
    vz: -speedMs * Math.cos(rad), // North-South (+Z = North)
  };
}

export function computeMoistAirDensity(tempC: number, pressureHpa: number, humidityPct = 60): number {
  const tK = Math.max(200, tempC + 273.15);
  const pPa = Math.max(30000, pressureHpa * 100);
  // Magnus saturation vapor pressure (Pa)
  const esPa = 610.78 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  const pvPa = Math.max(0, Math.min(1, humidityPct / 100)) * esPa;
  const pdPa = Math.max(1000, pPa - pvPa);
  return pdPa / (287.058 * tK) + pvPa / (461.495 * tK);
}

/**
 * Evaluates steady-state electrical power (W) on a turbine power curve at wind speed V (m/s).
 * Enforces Betz reference cap (< 0.5926), cut-in, rated plateau, and cut-out.
 */
export function evaluatePowerCurveW(
  windSpeedMs: number,
  design: TurbineDesignConfig,
  airDensityKgM3 = 1.225
): number {
  if (windSpeedMs < design.cutInSpeedMs || windSpeedMs > design.cutOutSpeedMs) {
    return 0;
  }
  const sweptArea = Math.max(0.1, design.rotorDiameterM * design.rotorHeightM);
  const cpEff = Math.min(0.55, Math.max(0.05, design.cpNominal));
  const chainEff =
    design.mechanicalEfficiency * design.generatorEfficiency * design.powerElectronicsEfficiency;
  const pWind = 0.5 * airDensityKgM3 * sweptArea * Math.pow(windSpeedMs, 3);
  const pElecRaw = pWind * cpEff * chainEff;
  return Math.min(design.ratedPowerW, Math.max(0, pElecRaw));
}

/** Deterministic PRNG (Mulberry32) so synthetic datasets are 100% reproducible. */
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleNormal(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Generates a reproducible 1-year (8,760 hourly) SYNTHETIC demonstration dataset
 * scaled around Rajapalayam's regional 50 m screening reference (4.08 m/s) with
 * seasonal SW/NE monsoon patterns. Explicitly tagged as 'synthetic'.
 */
export function generateSyntheticRajapalayamYear(
  year = 2026,
  referenceHeightM = 50,
  seed = 20270946
): WindObservationRecord[] {
  const rng = createSeededRng(seed);
  const records: WindObservationRecord[] = [];
  // Monthly seasonal multiplier capturing SW monsoon (Jun-Sep) & NE monsoon (Oct-Dec)
  const monthlyMean50m = [3.4, 3.2, 3.5, 3.8, 4.3, 5.2, 5.4, 5.0, 4.4, 3.7, 3.5, 3.6];
  const monthlyDomDir = [55, 65, 95, 145, 225, 245, 252, 248, 238, 120, 52, 48];
  const monthlyTempBase = [25.5, 27.2, 29.8, 31.5, 31.8, 29.4, 28.6, 28.8, 29.0, 27.8, 26.2, 25.2];

  const startMs = Date.UTC(year, 0, 1, 0, 0, 0);
  for (let h = 0; h < 8760; h++) {
    const dt = new Date(startMs + h * 3600 * 1000);
    const month = dt.getUTCMonth();
    const hour = dt.getUTCHours();

    // Diurnal afternoon thermal peak (+18% around 14:00 local)
    const localHour = (hour + 5.5) % 24;
    const diurnal = 1 + 0.18 * Math.sin(((localHour - 9) / 24) * 2 * Math.PI);
    const baseMean = monthlyMean50m[month] * (referenceHeightM === 50 ? 1 : Math.pow(referenceHeightM / 50, 0.18));

    // Weibull-like positive distribution via two-component normal squared / Rayleigh-like draw
    const n1 = sampleNormal(rng);
    const n2 = sampleNormal(rng);
    const rawSpeed = Math.max(0.2, baseMean * diurnal * (0.68 + 0.42 * Math.hypot(n1, n2) * 0.72));
    const dirJitter = sampleNormal(rng) * 28;
    const dir = ((monthlyDomDir[month] + dirJitter) % 360 + 360) % 360;
    const tempC = monthlyTempBase[month] + 4.5 * Math.sin(((localHour - 9) / 24) * 2 * Math.PI) + sampleNormal(rng) * 0.8;
    const humidityPct = Math.max(30, Math.min(96, 68 - (tempC - 27) * 2.6 + sampleNormal(rng) * 5));
    const pressureHpa = 992 + sampleNormal(rng) * 2.4; // ~168 m elevation
    const gustSpeedMs = rawSpeed * (1.18 + Math.abs(sampleNormal(rng)) * 0.12);

    records.push({
      timestamp: dt.toISOString(),
      windSpeedMs: Number(rawSpeed.toFixed(2)),
      windDirectionDeg: Number(dir.toFixed(1)),
      gustSpeedMs: Number(gustSpeedMs.toFixed(2)),
      temperatureC: Number(tempC.toFixed(1)),
      humidityPct: Number(humidityPct.toFixed(1)),
      pressureHpa: Number(pressureHpa.toFixed(1)),
      airDensityKgM3: Number(computeMoistAirDensity(tempC, pressureHpa, humidityPct).toFixed(4)),
      measurementHeightM: referenceHeightM,
      sensorId: 'SYNTH-REF-50M',
      source: 'synthetic',
    });
  }
  return records;
}

/**
 * Generates a reproducible 120-observation January 2027 SYNTHETIC demonstration sample
 * (>= 100 observations as specified) when no real site measurements have been uploaded.
 */
export function generateJan2027DemoSample(seed = 20270101): WindObservationRecord[] {
  const full = generateSyntheticRajapalayamYear(2027, 50, seed);
  return full.slice(0, 120);
}

export interface RawTableParseResult {
  headers: string[];
  rows: Record<string, string | number>[];
  suggestedMapping: ColumnMapping;
}

export interface ColumnMapping {
  timestampCol: string;
  windSpeedCol: string;
  windDirectionCol: string;
  gustCol?: string;
  temperatureCol?: string;
  humidityCol?: string;
  pressureCol?: string;
  speedUnit: 'ms' | 'kmh' | 'mph' | 'knots';
  pressureUnit: 'hpa' | 'kpa' | 'pa';
  measurementHeightM: number;
}

function detectColumn(headers: string[], candidates: string[]): string {
  const lower = headers.map((h) => h.trim().toLowerCase());
  for (const cand of candidates) {
    const idx = lower.findIndex((h) => h === cand || h.includes(cand));
    if (idx !== -1) return headers[idx];
  }
  return '';
}

export function parseWindFileBuffer(buffer: ArrayBuffer): RawTableParseResult {
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('Uploaded file contains no worksheets.');
  }
  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, string | number>>(sheet, { defval: '' });
  if (rows.length === 0) {
    throw new Error('Uploaded file contains zero data rows.');
  }
  const headers = Object.keys(rows[0]);
  return {
    headers,
    rows,
    suggestedMapping: {
      timestampCol: detectColumn(headers, ['timestamp', 'date_time', 'datetime', 'date', 'time']),
      windSpeedCol: detectColumn(headers, ['wind_speed', 'windspeed', 'ws', 'speed', 'v_wind']),
      windDirectionCol: detectColumn(headers, ['wind_direction', 'winddir', 'wd', 'direction', 'dir']),
      gustCol: detectColumn(headers, ['gust_speed', 'gust', 'max_wind']),
      temperatureCol: detectColumn(headers, ['temperature', 'temp_c', 'temp', 't_air']),
      humidityCol: detectColumn(headers, ['humidity', 'rh', 'rel_humidity']),
      pressureCol: detectColumn(headers, ['pressure', 'press_hpa', 'pres', 'bp']),
      speedUnit: 'ms',
      pressureUnit: 'hpa',
      measurementHeightM: 10,
    },
  };
}

export function mapAndValidateWindRows(
  rows: Record<string, string | number>[],
  mapping: ColumnMapping,
  provenance: DataProvenance = 'measured'
): { records: WindObservationRecord[]; quality: DatasetQualityReport } {
  const records: WindObservationRecord[] = [];
  const seenTimestamps = new Set<string>();
  const warnings: string[] = [];

  let missingTimestamps = 0;
  let duplicateRecords = 0;
  let outOfRangeValues = 0;
  let sensorFaultFlags = 0;

  const speedFactor =
    mapping.speedUnit === 'kmh'
      ? 1 / 3.6
      : mapping.speedUnit === 'mph'
      ? 0.44704
      : mapping.speedUnit === 'knots'
      ? 0.514444
      : 1.0;

  const pressFactor =
    mapping.pressureUnit === 'kpa' ? 10 : mapping.pressureUnit === 'pa' ? 0.01 : 1.0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rawTs = mapping.timestampCol ? String(r[mapping.timestampCol] ?? '').trim() : '';
    const parsedTs = rawTs ? new Date(rawTs) : null;
    if (!rawTs || !parsedTs || Number.isNaN(parsedTs.getTime())) {
      missingTimestamps++;
      continue;
    }
    const iso = parsedTs.toISOString();
    if (seenTimestamps.has(iso)) {
      duplicateRecords++;
      continue;
    }
    seenTimestamps.add(iso);

    const rawWs = Number(r[mapping.windSpeedCol]);
    const rawWd = mapping.windDirectionCol ? Number(r[mapping.windDirectionCol]) : 0;

    if (!Number.isFinite(rawWs) || (mapping.windDirectionCol && !Number.isFinite(rawWd))) {
      sensorFaultFlags++;
      continue;
    }

    const wsMs = rawWs * speedFactor;
    if (wsMs < 0 || wsMs > 85 || rawWd < -360 || rawWd > 360) {
      outOfRangeValues++;
      continue;
    }

    const tempC = mapping.temperatureCol ? Number(r[mapping.temperatureCol]) : undefined;
    const humPct = mapping.humidityCol ? Number(r[mapping.humidityCol]) : undefined;
    const presHpa = mapping.pressureCol ? Number(r[mapping.pressureCol]) * pressFactor : undefined;
    const gustMs = mapping.gustCol ? Number(r[mapping.gustCol]) * speedFactor : undefined;

    const validTemp = tempC !== undefined && Number.isFinite(tempC) && tempC > -40 && tempC < 65 ? tempC : undefined;
    const validHum = humPct !== undefined && Number.isFinite(humPct) && humPct >= 0 && humPct <= 100 ? humPct : undefined;
    const validPres = presHpa !== undefined && Number.isFinite(presHpa) && presHpa > 400 && presHpa < 1100 ? presHpa : undefined;
    const validGust = gustMs !== undefined && Number.isFinite(gustMs) && gustMs >= wsMs && gustMs < 110 ? gustMs : undefined;

    const density =
      validTemp !== undefined && validPres !== undefined
        ? computeMoistAirDensity(validTemp, validPres, validHum ?? 60)
        : undefined;

    records.push({
      timestamp: iso,
      windSpeedMs: Number(wsMs.toFixed(3)),
      windDirectionDeg: Number((((rawWd % 360) + 360) % 360).toFixed(1)),
      gustSpeedMs: validGust,
      temperatureC: validTemp,
      humidityPct: validHum,
      pressureHpa: validPres,
      airDensityKgM3: density,
      measurementHeightM: mapping.measurementHeightM,
      sensorId: 'UPLOADED-CSV',
      source: provenance,
    });
  }

  records.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  // Detect 4-sigma statistical outliers (flagged, not deleted silently)
  if (records.length > 20) {
    const mean = records.reduce((s, x) => s + x.windSpeedMs, 0) / records.length;
    const sd = Math.sqrt(records.reduce((s, x) => s + Math.pow(x.windSpeedMs - mean, 2), 0) / records.length);
    const outliers = records.filter((x) => x.windSpeedMs > mean + 4 * Math.max(0.5, sd)).length;
    if (outliers > 0) {
      warnings.push(`Detected ${outliers} high-wind >4σ statistical outlier(s) retained for review.`);
    }
  }
  if (missingTimestamps > 0) warnings.push(`Skipped ${missingTimestamps} row(s) with missing/invalid timestamps.`);
  if (duplicateRecords > 0) warnings.push(`Removed ${duplicateRecords} duplicate timestamp record(s).`);
  if (outOfRangeValues > 0) warnings.push(`Rejected ${outOfRangeValues} out-of-range reading(s).`);

  // Estimate sampling interval from median delta
  let intervalMin = 60;
  if (records.length >= 2) {
    const diffs = [];
    for (let i = 1; i < Math.min(records.length, 50); i++) {
      diffs.push((Date.parse(records[i].timestamp) - Date.parse(records[i - 1].timestamp)) / 60000);
    }
    diffs.sort((a, b) => a - b);
    intervalMin = Math.max(1, Math.round(diffs[Math.floor(diffs.length / 2)] || 60));
  }

  const totalRows = rows.length;
  const validRows = records.length;
  const dataAvailabilityPct = totalRows > 0 ? (validRows / totalRows) * 100 : 0;

  return {
    records,
    quality: {
      totalRows,
      validRows,
      missingTimestamps,
      duplicateRecords,
      outOfRangeValues,
      sensorFaultFlags,
      dataAvailabilityPct: Number(dataAvailabilityPct.toFixed(2)),
      missingDataPct: Number((100 - dataAvailabilityPct).toFixed(2)),
      samplingIntervalMinutes: intervalMin,
      startTimestamp: records[0]?.timestamp ?? '',
      endTimestamp: records[records.length - 1]?.timestamp ?? '',
      sourceLabel: provenance,
      warnings,
    },
  };
}

/**
 * Computes full wind-resource statistics, Weibull fit, 16-sector wind rose,
 * and power-curve-integrated monthly energy for both 4 kW and 12 kW designs.
 */
export function summarizeWindDataset(
  records: WindObservationRecord[],
  quality: DatasetQualityReport,
  site: SiteConfiguration,
  targetHeightM: number,
  datasetName: string,
  design4kw: TurbineDesignConfig = DESIGN_4KW,
  design12kw: TurbineDesignConfig = DESIGN_12KW
): WindDatasetSummary {
  const refHeightM = records[0]?.measurementHeightM ?? RAJAPALAYAM_SCREENING_REFERENCE.referenceHeightM;
  if (records.length === 0) {
    throw new Error('Cannot summarize an empty wind dataset.');
  }

  const speedsRef: number[] = [];
  const speedsTarget: number[] = [];
  const densities: number[] = [];
  const sectorBuckets = Array.from({ length: 16 }, (_, i) => ({
    sector: CARDINAL_16[i],
    angleDeg: i * 22.5,
    count: 0,
    speedSum: 0,
    energySum: 0,
  }));
  const monthBuckets = Array.from({ length: 12 }, () => ({
    speeds: [] as number[],
    gusts: [] as number[],
    densities: [] as number[],
    opHours4: 0,
    kwh4: 0,
    kwh12: 0,
  }));

  const deltaHours = Math.max(1 / 60, quality.samplingIntervalMinutes / 60);

  for (const r of records) {
    const vTarget = extrapolateWindSpeed(r.windSpeedMs, r.measurementHeightM, targetHeightM, site.windShearAlpha);
    const rho = r.airDensityKgM3 ?? 1.185;
    speedsRef.push(r.windSpeedMs);
    speedsTarget.push(vTarget);
    densities.push(rho);

    const secIdx = Math.round((((r.windDirectionDeg % 360) + 360) % 360) / 22.5) % 16;
    sectorBuckets[secIdx].count++;
    sectorBuckets[secIdx].speedSum += vTarget;
    sectorBuckets[secIdx].energySum += 0.5 * rho * Math.pow(vTarget, 3);

    const m = new Date(r.timestamp).getUTCMonth();
    const mb = monthBuckets[m];
    mb.speeds.push(vTarget);
    if (r.gustSpeedMs !== undefined) {
      mb.gusts.push(extrapolateWindSpeed(r.gustSpeedMs, r.measurementHeightM, targetHeightM, site.windShearAlpha));
    }
    mb.densities.push(rho);

    const p4 = evaluatePowerCurveW(vTarget, design4kw, rho);
    const p12 = evaluatePowerCurveW(vTarget, design12kw, rho);
    if (p4 > 0) mb.opHours4 += deltaHours;
    mb.kwh4 += (p4 * deltaHours) / 1000;
    mb.kwh12 += (p12 * deltaHours) / 1000;
  }

  const sortedTarget = [...speedsTarget].sort((a, b) => a - b);
  const meanRef = speedsRef.reduce((a, b) => a + b, 0) / speedsRef.length;
  const meanTarget = speedsTarget.reduce((a, b) => a + b, 0) / speedsTarget.length;
  const medianTarget = sortedTarget[Math.floor(sortedTarget.length / 2)];
  const maxTarget = sortedTarget[sortedTarget.length - 1];
  const variance = speedsTarget.reduce((s, v) => s + Math.pow(v - meanTarget, 2), 0) / speedsTarget.length;
  const sd = Math.sqrt(variance);

  // Justus Weibull approximation: k = (sigma / mean)^-1.086
  const weibullK = meanTarget > 0.1 && sd > 0.01 ? Math.max(1.1, Math.min(4.5, Math.pow(sd / meanTarget, -1.086))) : 2.0;
  const weibullC = meanTarget > 0.1 ? meanTarget / 0.886 : 1.0;

  const totalEnergyDensitySum = sectorBuckets.reduce((s, b) => s + b.energySum, 0) || 1;
  const windRose: WindRoseSector[] = sectorBuckets.map((b) => ({
    sector: b.sector,
    angleDeg: b.angleDeg,
    frequencyPct: Number(((b.count / records.length) * 100).toFixed(2)),
    meanSpeedMs: b.count > 0 ? Number((b.speedSum / b.count).toFixed(2)) : 0,
    energySharePct: Number(((b.energySum / totalEnergyDensitySum) * 100).toFixed(2)),
  }));

  const dominantSector = [...windRose].sort((a, b) => b.frequencyPct - a.frequencyPct)[0];

  const monthlyStats: MonthlyWindStats[] = monthBuckets.map((mb, m) => {
    const n = mb.speeds.length;
    if (n === 0) {
      return {
        monthIndex: m,
        monthLabel: MONTH_NAMES[m],
        meanSpeedMs: 0,
        medianSpeedMs: 0,
        maxSpeedMs: 0,
        meanGustMs: 0,
        meanDensityKgM3: 1.185,
        powerDensityWm2: 0,
        turbulenceIntensity: 0,
        operatingHours: 0,
        energyKwh4kw: 0,
        energyKwh12kw: 0,
        solarKwh: Number(((design4kw.solarCapacityW / 1000) * design4kw.solarIrradiationKwhM2Day * 30 * 0.78).toFixed(1)),
      };
    }
    const sorted = [...mb.speeds].sort((a, b) => a - b);
    const mMean = mb.speeds.reduce((a, b) => a + b, 0) / n;
    const mMed = sorted[Math.floor(n / 2)];
    const mMax = sorted[n - 1];
    const mSd = Math.sqrt(mb.speeds.reduce((s, v) => s + Math.pow(v - mMean, 2), 0) / n);
    const mRho = mb.densities.reduce((a, b) => a + b, 0) / n;
    const mPd = mb.speeds.reduce((s, v, idx) => s + 0.5 * mb.densities[idx] * Math.pow(v, 3), 0) / n;
    const mGust = mb.gusts.length > 0 ? mb.gusts.reduce((a, b) => a + b, 0) / mb.gusts.length : mMean * 1.22;
    // Scale energy gently if partial month uploaded vs full month? Report exact integrated energy!
    const solarMonthly = (design4kw.solarCapacityW / 1000) * design4kw.solarIrradiationKwhM2Day * 30 * 0.78;
    return {
      monthIndex: m,
      monthLabel: MONTH_NAMES[m],
      meanSpeedMs: Number(mMean.toFixed(2)),
      medianSpeedMs: Number(mMed.toFixed(2)),
      maxSpeedMs: Number(mMax.toFixed(2)),
      meanGustMs: Number(mGust.toFixed(2)),
      meanDensityKgM3: Number(mRho.toFixed(4)),
      powerDensityWm2: Number(mPd.toFixed(1)),
      turbulenceIntensity: Number((mMean > 0.2 ? mSd / mMean : 0).toFixed(3)),
      operatingHours: Number(mb.opHours4.toFixed(1)),
      energyKwh4kw: Number(mb.kwh4.toFixed(2)),
      energyKwh12kw: Number(mb.kwh12.toFixed(2)),
      solarKwh: Number(solarMonthly.toFixed(1)),
    };
  });

  const meanPowerDensity =
    speedsTarget.reduce((s, v, i) => s + 0.5 * densities[i] * Math.pow(v, 3), 0) / speedsTarget.length;

  return {
    datasetName,
    provenance: records[0].source,
    referenceHeightM: refHeightM,
    targetHeightM,
    meanSpeedAtRefMs: Number(meanRef.toFixed(2)),
    meanSpeedAtTargetMs: Number(meanTarget.toFixed(2)),
    medianSpeedAtTargetMs: Number(medianTarget.toFixed(2)),
    maxSpeedAtTargetMs: Number(maxTarget.toFixed(2)),
    weibullK: Number(weibullK.toFixed(2)),
    weibullC: Number(weibullC.toFixed(2)),
    dominantDirection: dominantSector?.sector ?? 'WSW',
    dominantDirectionDeg: dominantSector?.angleDeg ?? 247.5,
    meanPowerDensityWm2: Number(meanPowerDensity.toFixed(1)),
    meanTurbulenceIntensity: Number((meanTarget > 0.2 ? sd / meanTarget : 0).toFixed(3)),
    windRose,
    monthlyStats,
    quality,
  };
}
