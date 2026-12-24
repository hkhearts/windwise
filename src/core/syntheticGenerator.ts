import {
  COMPASS_16,
  estimateAirDensityFromMet,
  type ProcessedWindRecord,
  type ProvenanceType,
} from './windPipeline';

export interface SyntheticGeneratorConfig {
  locationName: string;
  latitude: number;
  longitude: number;
  startDateIso: string; // e.g. '2027-01-01'
  endDateIso: string; // e.g. '2027-12-31'
  intervalMinutes: 60 | 30 | 15;
  refHeightM: number;
  estimatedHeightM: number;
  weibullK: number;
  weibullC: number;
  autocorrelationRho: number; // 0..0.97 AR(1) lag-1 correlation
  directionalPersistence: number; // 0..0.95 Markov persistence
  seasonalAmplitude: number; // 0..0.6 fraction (SW monsoon peak in Jun-Aug + NE in Nov)
  gustFactorMean: number;
  extremeStressEventsCount: number;
  seed: number;
  dominantDirectionDeg: number;
  baseTempC: number;
  basePressureHpa: number;
}

export interface SyntheticRecord {
  timestamp: string;
  latitude: number;
  longitude: number;
  windSpeedMs: number;
  windDirectionDeg: number;
  windGustMs: number;
  temperatureC: number;
  airDensityKgM3: number;
  refHeightM: number;
  estimatedHeightM: number;
  dataSource: string;
  dataType: ProvenanceType;
  scenarioId: string;
  qualityFlag: string;
}

export interface StatisticalValidationMetrics {
  sampleCount: number;
  meanMs: number;
  medianMs: number;
  stdDevMs: number;
  p50Ms: number;
  p90Ms: number;
  p99Ms: number;
  maxMs: number;
  estimatedWeibullK: number;
  estimatedWeibullC: number;
  lag1Autocorr: number;
  lag6Autocorr: number;
  lowWindFreqPct: number; // < 2.2 m/s
  highWindFreqPct: number; // >= 10 m/s
  meanHighWindEventHours: number;
  monthlyMeansMs: number[];
  directionalFreqPct: Array<{ sector: string; pct: number }>;
  comparisonAgainstReference?: {
    refSampleCount: number;
    meanDeltaMs: number;
    stdDeltaMs: number;
    lag1Delta: number;
    weibullKDelta: number;
    weibullCDelta: number;
    maxMonthlyMeanDiffMs: number;
  };
}

export interface GeneratedSyntheticBundle {
  datasetId: string;
  config: SyntheticGeneratorConfig;
  syntheticRecords: SyntheticRecord[];
  gustScenarioRecords: SyntheticRecord[];
  validation: StatisticalValidationMetrics;
  csvFiles: {
    'rajapalayam_raw.csv': string;
    'rajapalayam_clean.csv': string;
    'rajapalayam_site_adjusted.csv': string;
    'rajapalayam_synthetic.csv': string;
    'rajapalayam_gust_scenarios.csv': string;
    'rajapalayam_validation.csv': string;
  };
}

function createMulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function normalSample(rng: () => number): number {
  const u1 = Math.max(1e-9, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Standard normal CDF approximation (Abramowitz & Stegun) for Gaussian copula -> Weibull mapping.
 */
function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

function pearsonAutocorr(series: number[], lag: number): number {
  if (series.length <= lag + 2) return 0;
  const n = series.length - lag;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += series[i];
    meanB += series[i + lag];
  }
  meanA /= n;
  meanB /= n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = series[i] - meanA;
    const db = series[i + lag] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den > 1e-9 ? num / den : 0;
}

export function computeWindStats(
  records: Array<{ timestamp: string; windSpeedMs: number; windDirectionDeg: number }>,
  intervalHours = 1
): StatisticalValidationMetrics {
  const speeds = records.map((r) => r.windSpeedMs);
  const n = Math.max(1, speeds.length);
  const meanMs = speeds.reduce((s, v) => s + v, 0) / n;
  const sorted = [...speeds].sort((a, b) => a - b);
  const pctAt = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))] ?? 0;

  const variance = speeds.reduce((s, v) => s + (v - meanMs) ** 2, 0) / n;
  const stdDevMs = Math.sqrt(variance);
  // Justus empirical Weibull parameter estimate from mean & stdDev
  const estimatedWeibullK =
    stdDevMs > 0.05 && meanMs > 0.05
      ? Math.max(1.05, Math.min(5.0, Math.pow(stdDevMs / meanMs, -1.086)))
      : 2.0;
  const estimatedWeibullC = Math.max(0.2, meanMs / 0.886);

  const lowWindFreqPct = (speeds.filter((v) => v < 2.2).length / n) * 100;
  const highWindFreqPct = (speeds.filter((v) => v >= 10).length / n) * 100;

  let activeRun = 0;
  const eventRuns: number[] = [];
  for (const v of speeds) {
    if (v >= 4.0) activeRun += intervalHours;
    else if (activeRun > 0) {
      eventRuns.push(activeRun);
      activeRun = 0;
    }
  }
  if (activeRun > 0) eventRuns.push(activeRun);
  const meanHighWindEventHours =
    eventRuns.length > 0 ? eventRuns.reduce((s, v) => s + v, 0) / eventRuns.length : 0;

  const monthBuckets = Array.from({ length: 12 }, () => [] as number[]);
  const dirCounts = new Array<number>(16).fill(0);
  for (const r of records) {
    const m = Math.max(0, Math.min(11, new Date(r.timestamp).getUTCMonth()));
    monthBuckets[m].push(r.windSpeedMs);
    dirCounts[Math.round(((r.windDirectionDeg % 360) + 360) % 360 / 22.5) % 16] += 1;
  }

  const monthlyMeansMs = monthBuckets.map((b) =>
    b.length > 0 ? Number((b.reduce((s, v) => s + v, 0) / b.length).toFixed(3)) : 0
  );
  const directionalFreqPct = COMPASS_16.map((sector, idx) => ({
    sector,
    pct: Number(((dirCounts[idx] / n) * 100).toFixed(2)),
  }));

  return {
    sampleCount: records.length,
    meanMs: Number(meanMs.toFixed(3)),
    medianMs: Number(pctAt(0.5).toFixed(3)),
    stdDevMs: Number(stdDevMs.toFixed(3)),
    p50Ms: Number(pctAt(0.5).toFixed(3)),
    p90Ms: Number(pctAt(0.9).toFixed(3)),
    p99Ms: Number(pctAt(0.99).toFixed(3)),
    maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(3)),
    estimatedWeibullK: Number(estimatedWeibullK.toFixed(3)),
    estimatedWeibullC: Number(estimatedWeibullC.toFixed(3)),
    lag1Autocorr: Number(pearsonAutocorr(speeds, 1).toFixed(3)),
    lag6Autocorr: Number(pearsonAutocorr(speeds, 6).toFixed(3)),
    lowWindFreqPct: Number(lowWindFreqPct.toFixed(2)),
    highWindFreqPct: Number(highWindFreqPct.toFixed(2)),
    meanHighWindEventHours: Number(meanHighWindEventHours.toFixed(2)),
    monthlyMeansMs,
    directionalFreqPct,
  };
}

function toCsv(rows: SyntheticRecord[]): string {
  const header =
    'timestamp,latitude,longitude,wind_speed,wind_direction,wind_gust,temperature,air_density,reference_height,estimated_height,data_source,data_type,scenario_identifier,quality_flag';
  const lines = rows.map((r) =>
    [
      r.timestamp,
      r.latitude.toFixed(4),
      r.longitude.toFixed(4),
      r.windSpeedMs.toFixed(3),
      r.windDirectionDeg.toFixed(1),
      r.windGustMs.toFixed(3),
      r.temperatureC.toFixed(2),
      r.airDensityKgM3.toFixed(4),
      r.refHeightM.toFixed(2),
      r.estimatedHeightM.toFixed(2),
      `"${r.dataSource.replace(/"/g, '""')}"`,
      r.dataType,
      r.scenarioId,
      r.qualityFlag,
    ].join(',')
  );
  return [header, ...lines].join('\n');
}

/**
 * Generates chronological Weibull-copula + AR(1) autocorrelated + Markov directional
 * wind records and produces all 6 research CSV outputs + statistical validation metrics.
 */
export function generateSyntheticWindBundle(params: {
  config: SyntheticGeneratorConfig;
  referenceRecords?: ProcessedWindRecord[];
}): GeneratedSyntheticBundle {
  const { config, referenceRecords } = params;
  const rng = createMulberry32(config.seed);

  const startMs = Date.parse(`${config.startDateIso}T00:00:00Z`);
  const endMs = Date.parse(`${config.endDateIso}T23:00:00Z`);
  const stepMs = config.intervalMinutes * 60 * 1000;
  const totalSteps = Math.max(24, Math.min(20000, Math.floor((endMs - startMs) / stepMs) + 1));

  // If historical records exist, learn empirical monthly weights
  const refMonthly = Array.from({ length: 12 }, () => [] as number[]);
  if (referenceRecords && referenceRecords.length > 0) {
    for (const r of referenceRecords) {
      const m = new Date(r.timestampUtc).getUTCMonth();
      refMonthly[m].push(r.windSpeedSiteAdjMs);
    }
  }
  const refGlobalMean =
    referenceRecords && referenceRecords.length > 0
      ? referenceRecords.reduce((s, r) => s + r.windSpeedSiteAdjMs, 0) / referenceRecords.length
      : null;

  const rho = Math.max(0, Math.min(0.96, config.autocorrelationRho));
  const noiseScale = Math.sqrt(Math.max(1e-6, 1 - rho * rho));
  const k = Math.max(1.05, config.weibullK);
  const cBase = Math.max(0.5, config.weibullC);

  let zLatent = normalSample(rng);
  let currentSector = Math.round(((config.dominantDirectionDeg % 360) + 360) % 360 / 22.5) % 16;
  const domSector = currentSector;

  // Pick stress storm start indices
  const stressStarts = new Set<number>();
  for (let s = 0; s < config.extremeStressEventsCount; s++) {
    stressStarts.add(Math.floor(rng() * Math.max(1, totalSteps - 8)));
  }

  const syntheticRecords: SyntheticRecord[] = [];
  const gustScenarioRecords: SyntheticRecord[] = [];
  let inStressSteps = 0;

  // Default Rajapalayam bimodal monsoon curve (SW monsoon Jun-Aug + NE monsoon Nov)
  const monSeasonMultipliers = [0.88, 0.85, 0.90, 0.95, 1.15, 1.38, 1.42, 1.28, 1.02, 0.84, 0.92, 0.86];

  for (let i = 0; i < totalSteps; i++) {
    const tMs = startMs + i * stepMs;
    const dt = new Date(tMs);
    const month = dt.getUTCMonth();
    const hour = dt.getUTCHours();

    // AR(1) Gaussian state
    zLatent = rho * zLatent + noiseScale * normalSample(rng);
    const u = Math.min(0.9999, Math.max(0.0001, normalCdf(zLatent)));

    // Monthly scale from reference data if present, else parametric seasonal curve
    let seasonMult = 1 + config.seasonalAmplitude * (monSeasonMultipliers[month] - 1) * 2.1;
    if (refGlobalMean && refGlobalMean > 0.1 && refMonthly[month].length > 5) {
      const mMean = refMonthly[month].reduce((s, v) => s + v, 0) / refMonthly[month].length;
      seasonMult = mMean / refGlobalMean;
    }

    // Gentle daytime sea-breeze / boundary layer mixing peak around 14:00 LT (08:30 UTC)
    const diurnalMult = 1 + 0.12 * Math.sin(((hour - 3) / 24) * 2 * Math.PI);
    const cLocal = cBase * seasonMult * diurnalMult;

    // Inverse Weibull CDF
    const baseWs = Math.max(0.1, cLocal * Math.pow(-Math.log(1 - u), 1 / k));

    // Markov directional transitions biased toward dominant sector + SW/NE monsoon shift
    const stayProb = config.directionalPersistence;
    const rDir = rng();
    if (rDir > stayProb) {
      const pull = rng() < 0.35 ? Math.sign(domSector - currentSector || 1) : rng() < 0.5 ? -1 : 1;
      currentSector = (currentSector + pull + 16) % 16;
    }
    const dirDeg = ((currentSector * 22.5 + (rng() - 0.5) * 18) + 360) % 360;

    // Temperature & humidity diurnal variation
    const tempC = config.baseTempC + 4.8 * Math.sin(((hour - 4) / 24) * 2 * Math.PI) + (rng() - 0.5) * 1.1;
    const rhoAir = estimateAirDensityFromMet(tempC, config.basePressureHpa, 62);
    const gustMs = baseWs * (config.gustFactorMean + rng() * 0.18);

    const timestamp = dt.toISOString();
    const synthRow: SyntheticRecord = {
      timestamp,
      latitude: config.latitude,
      longitude: config.longitude,
      windSpeedMs: Number(baseWs.toFixed(3)),
      windDirectionDeg: Number(dirDeg.toFixed(1)),
      windGustMs: Number(gustMs.toFixed(3)),
      temperatureC: Number(tempC.toFixed(2)),
      airDensityKgM3: rhoAir,
      refHeightM: config.refHeightM,
      estimatedHeightM: config.estimatedHeightM,
      dataSource: 'AEROSPIRA Synthetic Generator v1 (AR1-Weibull-Markov)',
      dataType: 'SYNTHETIC',
      scenarioId: `SYNTH_SEED_${config.seed}`,
      qualityFlag: 'GENERATED',
    };
    syntheticRecords.push(synthRow);

    if (stressStarts.has(i)) {
      inStressSteps = 6;
    }
    if (inStressSteps > 0) {
      const stressMult = 1.85 + rng() * 0.55;
      gustScenarioRecords.push({
        ...synthRow,
        windSpeedMs: Number((baseWs * stressMult).toFixed(3)),
        windGustMs: Number((baseWs * stressMult * 1.38).toFixed(3)),
        dataSource: 'AEROSPIRA Gust Stress Generator',
        dataType: 'SIMULATED_STRESS_SCENARIO',
        scenarioId: `EXTREME_GUST_SEED_${config.seed}`,
        qualityFlag: 'STRESS_SCENARIO',
      });
      inStressSteps -= 1;
    }
  }

  const refComparable: SyntheticRecord[] = (referenceRecords ?? []).map((r) => ({
    timestamp: r.timestampUtc,
    latitude: r.latitude,
    longitude: r.longitude,
    windSpeedMs: r.windSpeedSiteAdjMs,
    windDirectionDeg: r.windDirectionDeg,
    windGustMs: r.windGustMs,
    temperatureC: r.temperatureC,
    airDensityKgM3: r.airDensityKgM3,
    refHeightM: r.refHeightM,
    estimatedHeightM: r.estimatedHeightM,
    dataSource: r.dataSource,
    dataType: r.dataType,
    scenarioId: r.datasetId,
    qualityFlag: r.qualityFlag,
  }));

  const validation = computeWindStats(syntheticRecords, config.intervalMinutes / 60);
  if (refComparable.length > 24) {
    const refStats = computeWindStats(refComparable, 1);
    const maxMonthlyMeanDiffMs = Math.max(
      ...validation.monthlyMeansMs.map((m, idx) => Math.abs(m - (refStats.monthlyMeansMs[idx] ?? 0)))
    );
    validation.comparisonAgainstReference = {
      refSampleCount: refStats.sampleCount,
      meanDeltaMs: Number((validation.meanMs - refStats.meanMs).toFixed(3)),
      stdDeltaMs: Number((validation.stdDevMs - refStats.stdDevMs).toFixed(3)),
      lag1Delta: Number((validation.lag1Autocorr - refStats.lag1Autocorr).toFixed(3)),
      weibullKDelta: Number((validation.estimatedWeibullK - refStats.estimatedWeibullK).toFixed(3)),
      weibullCDelta: Number((validation.estimatedWeibullC - refStats.estimatedWeibullC).toFixed(3)),
      maxMonthlyMeanDiffMs: Number(maxMonthlyMeanDiffMs.toFixed(3)),
    };
  }

  const rawRows: SyntheticRecord[] = (referenceRecords ?? []).map((r) => ({
    timestamp: r.timestampUtc,
    latitude: r.latitude,
    longitude: r.longitude,
    windSpeedMs: r.windSpeedOrigMs,
    windDirectionDeg: r.windDirectionDeg,
    windGustMs: r.windGustMs,
    temperatureC: r.temperatureC,
    airDensityKgM3: r.airDensityKgM3,
    refHeightM: r.refHeightM,
    estimatedHeightM: r.refHeightM,
    dataSource: r.dataSource,
    dataType: 'MEASURED_OR_REANALYSIS',
    scenarioId: r.datasetId,
    qualityFlag: r.qualityFlag,
  }));

  const cleanRows: SyntheticRecord[] = (referenceRecords ?? []).map((r) => ({
    timestamp: r.timestampUtc,
    latitude: r.latitude,
    longitude: r.longitude,
    windSpeedMs: r.windSpeedHeightAdjMs,
    windDirectionDeg: r.windDirectionDeg,
    windGustMs: r.windGustMs,
    temperatureC: r.temperatureC,
    airDensityKgM3: r.airDensityKgM3,
    refHeightM: r.refHeightM,
    estimatedHeightM: r.estimatedHeightM,
    dataSource: r.dataSource,
    dataType: 'DERIVED',
    scenarioId: `${r.datasetId}_HEIGHT_ADJ`,
    qualityFlag: r.qualityFlag,
  }));

  const validationCsvLines = [
    'metric,synthetic_value,reference_value,delta',
    `sample_count,${validation.sampleCount},${validation.comparisonAgainstReference?.refSampleCount ?? 'N/A'},0`,
    `mean_wind_speed_ms,${validation.meanMs},${
      validation.comparisonAgainstReference
        ? (validation.meanMs - validation.comparisonAgainstReference.meanDeltaMs).toFixed(3)
        : 'N/A'
    },${validation.comparisonAgainstReference?.meanDeltaMs ?? 'N/A'}`,
    `std_dev_ms,${validation.stdDevMs},${
      validation.comparisonAgainstReference
        ? (validation.stdDevMs - validation.comparisonAgainstReference.stdDeltaMs).toFixed(3)
        : 'N/A'
    },${validation.comparisonAgainstReference?.stdDeltaMs ?? 'N/A'}`,
    `lag1_autocorr,${validation.lag1Autocorr},${
      validation.comparisonAgainstReference
        ? (validation.lag1Autocorr - validation.comparisonAgainstReference.lag1Delta).toFixed(3)
        : 'N/A'
    },${validation.comparisonAgainstReference?.lag1Delta ?? 'N/A'}`,
    `weibull_k,${validation.estimatedWeibullK},N/A,${validation.comparisonAgainstReference?.weibullKDelta ?? 'N/A'}`,
    `weibull_c,${validation.estimatedWeibullC},N/A,${validation.comparisonAgainstReference?.weibullCDelta ?? 'N/A'}`,
    `low_wind_freq_pct,${validation.lowWindFreqPct},N/A,N/A`,
    `high_wind_freq_pct,${validation.highWindFreqPct},N/A,N/A`,
  ].join('\n');

  const datasetId = `synth-${config.seed}-${Date.now()}`;
  return {
    datasetId,
    config,
    syntheticRecords,
    gustScenarioRecords,
    validation,
    csvFiles: {
      'rajapalayam_raw.csv': toCsv(rawRows),
      'rajapalayam_clean.csv': toCsv(cleanRows),
      'rajapalayam_site_adjusted.csv': toCsv(refComparable),
      'rajapalayam_synthetic.csv': toCsv(syntheticRecords),
      'rajapalayam_gust_scenarios.csv': toCsv(gustScenarioRecords),
      'rajapalayam_validation.csv': validationCsvLines,
    },
  };
}
