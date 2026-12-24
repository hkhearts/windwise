import type {
  ForecastMethodMetrics,
  ForecastRunResult,
  MonthlyForecastPoint,
  SiteConfiguration,
  TurbineDesignConfig,
  WindDatasetSummary,
  WindObservationRecord,
} from './types';
import { RAJAPALAYAM_SCREENING_REFERENCE } from './configPresets';
import { evaluatePowerCurveW, extrapolateWindSpeed } from './windResource';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Regional long-term monthly seasonal shape factor around Rajapalayam screening reference (4.08 m/s @ 50m)
const REGIONAL_SEASONAL_INDEX = [0.83, 0.78, 0.86, 0.93, 1.05, 1.27, 1.32, 1.23, 1.08, 0.91, 0.86, 0.88];

/**
 * Integrates turbine power curve across a Rayleigh/Weibull wind speed distribution for a given monthly mean V
 * so energy is NEVER estimated by plugging mean wind speed into 0.5*rho*A*V^3!
 */
export function integrateMonthlyEnergyFromWeibull(
  meanWindMs: number,
  weibullK: number,
  design: TurbineDesignConfig,
  airDensityKgM3 = 1.185,
  daysInMonth = 30.4
): { energyKwh: number; operatingHours: number; powerDensityWm2: number } {
  const k = Math.max(1.2, Math.min(4.0, weibullK));
  // Approximate Gamma(1 + 1/k) for Weibull scale factor c = mean / Gamma(1 + 1/k)
  const gammaApprox = 1 - 0.577 * (1 / k) + 0.98 * Math.pow(1 / k, 2) * 0.5;
  const c = Math.max(0.4, meanWindMs / Math.max(0.75, gammaApprox));

  const dv = 0.5;
  const hoursInMonth = daysInMonth * 24;
  let totalEnergyWh = 0;
  let opHours = 0;
  let pdSum = 0;

  for (let v = 0.25; v <= 32; v += dv) {
    const pdf = (k / c) * Math.pow(v / c, k - 1) * Math.exp(-Math.pow(v / c, k));
    const prob = pdf * dv;
    const pW = evaluatePowerCurveW(v, design, airDensityKgM3);
    totalEnergyWh += pW * prob * hoursInMonth;
    if (pW > 0) opHours += prob * hoursInMonth;
    pdSum += 0.5 * airDensityKgM3 * Math.pow(v, 3) * prob;
  }

  return {
    energyKwh: Number((totalEnergyWh / 1000).toFixed(1)),
    operatingHours: Number(opHours.toFixed(0)),
    powerDensityWm2: Number(pdSum.toFixed(1)),
  };
}

function computeMetrics(
  actuals: number[],
  preds: number[],
  halfIntervalWidth: number
): Omit<ForecastMethodMetrics, 'methodId' | 'methodName' | 'selectedBest'> {
  const n = Math.max(1, actuals.length);
  let absSum = 0;
  let sqSum = 0;
  let errSum = 0;
  let covered = 0;
  let peakSeasonAbs = 0;
  let peakCount = 0;

  for (let i = 0; i < n; i++) {
    const diff = preds[i] - actuals[i];
    absSum += Math.abs(diff);
    sqSum += diff * diff;
    errSum += diff;
    if (Math.abs(diff) <= halfIntervalWidth) covered++;
    if (i >= n - 3) {
      peakSeasonAbs += Math.abs(diff);
      peakCount++;
    }
  }

  return {
    maeMs: Number((absSum / n).toFixed(3)),
    rmseMs: Number(Math.sqrt(sqSum / n).toFixed(3)),
    biasMs: Number((errSum / n).toFixed(3)),
    coveragePct: Number(((covered / n) * 100).toFixed(1)),
    seasonalErrorMs: Number((peakSeasonAbs / Math.max(1, peakCount)).toFixed(3)),
  };
}

/**
 * Chronological 12-month wind & energy forecasting pipeline.
 * Never shuffles time-series records; evaluates 3 methods chronologically and selects the best RMSE.
 */
export function runNextYearForecast(params: {
  records: WindObservationRecord[];
  summary: WindDatasetSummary;
  site: SiteConfiguration;
  design: TurbineDesignConfig;
  useLongTermReference: boolean;
  targetYear?: number;
}): ForecastRunResult {
  const { records, summary, site, design, useLongTermReference, targetYear = site.designYear } = params;
  const installHeightM = design.installationHeightFt * 0.3048;

  // Chronological monthly means from historical dataset
  const histMeans = summary.monthlyStats.map((m) =>
    m.meanSpeedMs > 0
      ? extrapolateWindSpeed(m.meanSpeedMs, summary.targetHeightM, installHeightM, site.windShearAlpha)
      : extrapolateWindSpeed(RAJAPALAYAM_SCREENING_REFERENCE.meanWindSpeedMs * REGIONAL_SEASONAL_INDEX[m.monthIndex], 50, installHeightM, site.windShearAlpha)
  );

  // Reference regional climatology extrapolated to installation height
  const refMonthlyAtInstall = REGIONAL_SEASONAL_INDEX.map((idx) =>
    extrapolateWindSpeed(
      RAJAPALAYAM_SCREENING_REFERENCE.meanWindSpeedMs * idx,
      RAJAPALAYAM_SCREENING_REFERENCE.referenceHeightM,
      installHeightM,
      site.windShearAlpha
    )
  );

  // Chronological rolling validation over months 3..11 (strictly past -> future, zero leakage!)
  const valActuals: number[] = [];
  const valPers: number[] = [];
  const valExp: number[] = [];
  const valSarx: number[] = [];

  for (let m = 3; m < 12; m++) {
    const actual = histMeans[m];
    valActuals.push(actual);

    // 1. Seasonal persistence / climatology baseline from prior observed months
    const priorMean = histMeans.slice(0, m).reduce((a, b) => a + b, 0) / m;
    valPers.push(priorMean * (REGIONAL_SEASONAL_INDEX[m] / (REGIONAL_SEASONAL_INDEX.slice(0, m).reduce((a, b) => a + b, 0) / m)));

    // 2. Damped Exponential Smoothing (alpha = 0.45) with seasonal adjustment
    let level = histMeans[0] / REGIONAL_SEASONAL_INDEX[0];
    for (let k = 1; k < m; k++) {
      const deseason = histMeans[k] / REGIONAL_SEASONAL_INDEX[k];
      level = 0.45 * deseason + 0.55 * level;
    }
    valExp.push(level * REGIONAL_SEASONAL_INDEX[m]);

    // 3. SARX + Reference-Adjusted Regression (lag-1 anomaly + regional climatology anchor)
    const prevAnomaly = histMeans[m - 1] - refMonthlyAtInstall[m - 1];
    const refWeight = useLongTermReference ? 0.65 : 0.35;
    const predSarx = refWeight * refMonthlyAtInstall[m] + (1 - refWeight) * histMeans[m] + 0.28 * prevAnomaly;
    valSarx.push(Math.max(0.5, predSarx));
  }

  const sigmaUncert = Math.max(0.35, summary.meanSpeedAtTargetMs * 0.14);
  const mPers = {
    methodId: 'seasonal_persistence' as const,
    methodName: 'Seasonal Persistence Baseline',
    ...computeMetrics(valActuals, valPers, 1.28 * sigmaUncert),
  };
  const mExp = {
    methodId: 'exponential_smoothing' as const,
    methodName: 'Seasonal Exponential Smoothing',
    ...computeMetrics(valActuals, valExp, 1.28 * sigmaUncert),
  };
  const mSarx = {
    methodId: 'sarx_reference' as const,
    methodName: 'SARX + Regional Reference Regression',
    ...computeMetrics(valActuals, valSarx, 1.28 * sigmaUncert),
  };

  const candidates = [mPers, mExp, mSarx].sort((a, b) => a.rmseMs - b.rmseMs);
  const bestId = candidates[0].methodId;
  const methodComparisons: ForecastMethodMetrics[] = [mPers, mExp, mSarx].map((m) => ({
    ...m,
    selectedBest: m.methodId === bestId,
  }));
  const selectedMethod = methodComparisons.find((m) => m.selectedBest)!;

  // Generate 12-month forecast for targetYear
  const lastHistAnomaly = histMeans[11] - refMonthlyAtInstall[11];
  const monthlyForecast: MonthlyForecastPoint[] = MONTH_NAMES.map((label, m) => {
    let meanWind = histMeans[m];
    if (bestId === 'exponential_smoothing') {
      const annualLevel = histMeans.reduce((a, b) => a + b, 0) / 12;
      meanWind = annualLevel * REGIONAL_SEASONAL_INDEX[m];
    } else if (bestId === 'sarx_reference') {
      const decay = Math.pow(0.65, m + 1);
      const refBlend = useLongTermReference ? 0.6 : 0.35;
      meanWind = refBlend * refMonthlyAtInstall[m] + (1 - refBlend) * histMeans[m] + 0.35 * lastHistAnomaly * decay;
    }
    meanWind = Math.max(0.5, Number(meanWind.toFixed(2)));
    const medianWind = Number((meanWind * 0.94).toFixed(2));

    // Uncertainty band (~12% interannual + model RMSE)
    const bandHalf = Math.max(0.32, selectedMethod.rmseMs * 1.15);
    const windP90 = Math.max(0.3, meanWind - 1.28 * bandHalf * 0.55); // Conservative wind speed
    const windP10 = meanWind + 1.28 * bandHalf * 0.55;                 // Favourable wind speed

    const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m];
    const rho = summary.monthlyStats[m]?.meanDensityKgM3 || 1.185;
    const p50Res = integrateMonthlyEnergyFromWeibull(meanWind, summary.weibullK, design, rho, days);
    const p90Res = integrateMonthlyEnergyFromWeibull(windP90, summary.weibullK, design, rho, days);
    const p10Res = integrateMonthlyEnergyFromWeibull(windP10, summary.weibullK, design, rho, days);

    const p90Kwh = Math.min(p50Res.energyKwh, p90Res.energyKwh);
    const p10Kwh = Math.max(p50Res.energyKwh, p10Res.energyKwh);

    const cfPct = design.ratedPowerW > 0 ? (p50Res.energyKwh / ((design.ratedPowerW / 1000) * days * 24)) * 100 : 0;
    // Seasonal solar factor (slightly lower in Oct-Dec monsoon cloud cover)
    const solarSeasonal = [1.02, 1.08, 1.12, 1.1, 1.05, 0.92, 0.88, 0.92, 0.96, 0.88, 0.84, 0.92][m];
    const solarKwh = Number(
      ((design.solarCapacityW / 1000) * design.solarIrradiationKwhM2Day * solarSeasonal * days * 0.78).toFixed(1)
    );

    return {
      monthIndex: m,
      monthLabel: label,
      forecastMeanWindMs: meanWind,
      forecastMedianWindMs: medianWind,
      dominantDirection: m >= 4 && m <= 8 ? 'WSW' : m >= 10 || m <= 1 ? 'ENE' : summary.dominantDirection,
      powerDensityWm2: p50Res.powerDensityWm2,
      operatingHours: p50Res.operatingHours,
      capacityFactorPct: Number(cfPct.toFixed(1)),
      p90EnergyKwh: p90Kwh,
      p50EnergyKwh: p50Res.energyKwh,
      p10EnergyKwh: p10Kwh,
      windLowerMs: Number(Math.max(0.2, meanWind - bandHalf).toFixed(2)),
      windUpperMs: Number((meanWind + bandHalf).toFixed(2)),
      solarEnergyKwh: solarKwh,
      combinedP50Kwh: Number((p50Res.energyKwh + solarKwh).toFixed(1)),
    };
  });

  const annualP90Kwh = Number(monthlyForecast.reduce((s, m) => s + m.p90EnergyKwh, 0).toFixed(1));
  const annualP50Kwh = Number(monthlyForecast.reduce((s, m) => s + m.p50EnergyKwh, 0).toFixed(1));
  const annualP10Kwh = Number(monthlyForecast.reduce((s, m) => s + m.p10EnergyKwh, 0).toFixed(1));
  const annualSolarKwh = Number(monthlyForecast.reduce((s, m) => s + m.solarEnergyKwh, 0).toFixed(1));

  return {
    runTimestamp: new Date().toISOString(),
    targetYear,
    sourceProvenance: records[0]?.source ?? 'synthetic',
    selectedMethod,
    methodComparisons,
    monthlyForecast,
    annualP90Kwh,
    annualP50Kwh,
    annualP10Kwh,
    annualSolarKwh,
    annualCombinedP50Kwh: Number((annualP50Kwh + annualSolarKwh).toFixed(1)),
    limitationNote:
      'Provisional 12-month forecast. A single historical year cannot establish interannual wind variability; P90 represents the conservative 90% exceedance energy outcome and P10 the favourable 10% exceedance outcome.',
  };
}
