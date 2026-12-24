import { adjustWindSpeedHeight, weibullPdf } from '../engineeringCalc';
import type { RecommendationResult, WindAssessmentResponse } from '../types';

/**
 * Actual measured raw dimensions of public/models/archimedes-windmill.glb
 * (from GLB binary inspection: mesh_0, 3 helical blades coaxial around horizontal X-axis).
 */
export const ARCHIMEDES_GLB_SPECS = {
  filePath: 'public/models/archimedes-windmill.glb',
  rawRotorDiameterM: 0.199,
  rawActiveConeLengthM: 0.1477,
  aspectRatioLengthOverDia: 0.1477 / 0.199, // ~0.742
  bladeCount: 3,
  rotationAxis: 'X (horizontal coaxial intake)',
  rawTriangles: 30014,
};

export interface ArchimedesCalibrationParams {
  rotorDiameterM: number; // Scaled from actual GLB aspect ratio
  bladeCount: number; // 3 (from GLB)
  cpMax: number; // Engineering estimate for conical Archimedean spiral (<< Betz 0.593)
  combinedEfficiency: number; // Mechanical drive * generator * conversion efficiency (η)
  generatorRatedPowerW: number;
  cutInSpeedMs: number;
  ratedSpeedMs: number;
  cutOutSpeedMs: number;
  optimalTsr: number; // Typical helical drag/lift hybrid intake rotor
  hubHeightM: number;
  mountType: 'ground' | 'pole_mounted' | 'rooftop';
  siteOffsetXNorm: number; // -0.7 .. +0.7 on terrain patch
  siteOffsetZNorm: number; // -0.7 .. +0.7 on terrain patch
  turbineYawDeg: number; // 0 .. 360 intake facing azimuth
}

export const DEFAULT_ARCHIMEDES_PARAMS: ArchimedesCalibrationParams = {
  rotorDiameterM: 1.5, // Typical residential Liam-F1-class scale preserving GLB aspect ratio
  bladeCount: 3,
  cpMax: 0.24, // Preliminary engineering estimate (adjustable; NOT claimed experimentally validated)
  combinedEfficiency: 0.78, // η_mech * η_gen * η_conv preliminary estimate
  generatorRatedPowerW: 1500,
  cutInSpeedMs: 1.8,
  ratedSpeedMs: 11.0,
  cutOutSpeedMs: 25.0,
  optimalTsr: 1.45,
  hubHeightM: 9.0,
  mountType: 'pole_mounted',
  siteOffsetXNorm: 0,
  siteOffsetZNorm: 0,
  turbineYawDeg: 0,
};

export interface ArchimedesInstantState {
  effectiveWindMs: number;
  yawMisalignmentDeg: number;
  sweptAreaM2: number;
  bladeSurfaceApproxM2: number; // Informational only — NEVER used as swept area!
  activeConeLengthM: number;
  cpOperating: number;
  tsr: number;
  rotorRpm: number;
  omegaRadS: number;
  torqueNm: number;
  mechanicalPowerW: number;
  electricalPowerW: number;
  availableWindPowerW: number;
  estimatedDeltaPa: number;
}

export interface ArchimedesSiteAssessment {
  sweptAreaM2: number;
  hubWindSpeedMs: number;
  localReliefExposureBonus: number;
  dailyKwh: number;
  monthlyKwh: number;
  annualKwh: number;
  capacityFactorPct: number;
  overallScore: number; // Separate score computed alongside unchanged HAWT & VAWT scores
  estimatedInstalledCostInr: number;
  powerCurveSeries: Array<{ windMs: number; powerW: number; rpm: number; torqueNm: number }>;
  monthlyBreakdownKwh: number[];
  assumptionsLabel: string;
}

function signedAngleDiffDeg(a: number, b: number): number {
  return ((((a - b + 180) % 360) + 360) % 360) - 180;
}

/**
 * Evaluates instantaneous operating state of the Archimedean spiral rotor using:
 *   P = 0.5 * rho * A * V^3 * Cp * eta
 * where A = pi * (D/2)^2 is the circular axial intake swept area (NOT blade surface area).
 */
export function evaluateArchimedesPoint(params: {
  windSpeedMs: number;
  windDirectionDeg: number;
  airDensityKgM3: number;
  config: ArchimedesCalibrationParams;
}): ArchimedesInstantState {
  const { windSpeedMs, windDirectionDeg, airDensityKgM3, config } = params;
  const D = Math.max(0.4, config.rotorDiameterM);
  const R = D * 0.5;
  const L = D * ARCHIMEDES_GLB_SPECS.aspectRatioLengthOverDia;
  const sweptAreaM2 = Math.PI * R * R;
  const bladeSurfaceApproxM2 = sweptAreaM2 * 2.35; // Informational geometry note only

  const yawDiff = Math.abs(signedAngleDiffDeg(windDirectionDeg, config.turbineYawDeg));
  const cosYaw = Math.cos((yawDiff * Math.PI) / 180);
  // Conical spiral shrouds tailwind moderately; forward cone captures axial inflow cleanly
  const effectiveWindMs =
    cosYaw >= 0 ? windSpeedMs * Math.max(0.25, cosYaw) : windSpeedMs * 0.35 * Math.abs(cosYaw);

  const availableWindPowerW = 0.5 * airDensityKgM3 * sweptAreaM2 * Math.pow(effectiveWindMs, 3);

  if (effectiveWindMs < config.cutInSpeedMs || effectiveWindMs > config.cutOutSpeedMs) {
    return {
      effectiveWindMs: Number(effectiveWindMs.toFixed(2)),
      yawMisalignmentDeg: Number(yawDiff.toFixed(1)),
      sweptAreaM2: Number(sweptAreaM2.toFixed(3)),
      bladeSurfaceApproxM2: Number(bladeSurfaceApproxM2.toFixed(2)),
      activeConeLengthM: Number(L.toFixed(3)),
      cpOperating: 0,
      tsr: 0,
      rotorRpm: effectiveWindMs > 0.6 && effectiveWindMs < config.cutInSpeedMs ? Number((effectiveWindMs * 8).toFixed(1)) : 0,
      omegaRadS: 0,
      torqueNm: 0,
      mechanicalPowerW: 0,
      electricalPowerW: 0,
      availableWindPowerW: Number(availableWindPowerW.toFixed(1)),
      estimatedDeltaPa: Number((0.5 * airDensityKgM3 * effectiveWindMs ** 2 * 0.65).toFixed(1)),
    };
  }

  // Smooth bell-shaped Cp(V) peaking below config.cpMax (strictly bounded below Betz 0.593)
  const clampedCpMax = Math.min(0.45, Math.max(0.08, config.cpMax));
  const normV = Math.min(1.4, effectiveWindMs / Math.max(4, config.ratedSpeedMs));
  const cpOperating = clampedCpMax * Math.exp(-0.55 * Math.pow(normV - 0.85, 2));

  // Speed regulation / rated cap
  const rawMechW = availableWindPowerW * cpOperating;
  const rawElecW = rawMechW * Math.max(0.4, Math.min(0.95, config.combinedEfficiency));
  const electricalPowerW = Math.min(config.generatorRatedPowerW, rawElecW);
  const mechanicalPowerW = electricalPowerW / Math.max(0.4, Math.min(0.95, config.combinedEfficiency));

  const omegaRadS = (config.optimalTsr * Math.min(effectiveWindMs, config.ratedSpeedMs)) / Math.max(0.1, R);
  const rotorRpm = (omegaRadS * 60) / (2 * Math.PI);
  const torqueNm = omegaRadS > 0.1 ? mechanicalPowerW / omegaRadS : 0;

  return {
    effectiveWindMs: Number(effectiveWindMs.toFixed(2)),
    yawMisalignmentDeg: Number(yawDiff.toFixed(1)),
    sweptAreaM2: Number(sweptAreaM2.toFixed(3)),
    bladeSurfaceApproxM2: Number(bladeSurfaceApproxM2.toFixed(2)),
    activeConeLengthM: Number(L.toFixed(3)),
    cpOperating: Number(cpOperating.toFixed(3)),
    tsr: Number(config.optimalTsr.toFixed(2)),
    rotorRpm: Number(rotorRpm.toFixed(1)),
    omegaRadS: Number(omegaRadS.toFixed(2)),
    torqueNm: Number(torqueNm.toFixed(2)),
    mechanicalPowerW: Number(mechanicalPowerW.toFixed(1)),
    electricalPowerW: Number(electricalPowerW.toFixed(1)),
    availableWindPowerW: Number(availableWindPowerW.toFixed(1)),
    estimatedDeltaPa: Number((0.5 * airDensityKgM3 * effectiveWindMs ** 2 * 0.92).toFixed(1)),
  };
}

/**
 * Computes full site-specific Archimedean spiral energy production and a separate
 * comparison score alongside the unchanged HAWT and VAWT results.
 */
export function evaluateArchimedesSite(params: {
  windData: WindAssessmentResponse;
  baseRecommendation: RecommendationResult;
  config: ArchimedesCalibrationParams;
  localElevDeltaM?: number; // Elev difference relative to terrain center (m)
}): ArchimedesSiteAssessment {
  const { windData, baseRecommendation, config, localElevDeltaM = 0 } = params;
  const nasa = windData.nasaPower;
  const airDensity = nasa?.airDensityKgM3 ?? 1.15;

  // Height adjust from reference 10m speed to selected mounting height
  const v10 = nasa?.meanWindSpeed10mMs ?? windData.era5?.meanWindSpeed10mMs ?? 2.5;
  const kRef = nasa?.weibull10m?.k ?? 1.9;
  const aRef = nasa?.weibull10m?.a ?? v10 / 0.886;

  // Small topographic ridge adjustment (capped conservatively at ±8%)
  const localReliefExposureBonus = Math.max(0.92, Math.min(1.08, 1 + localElevDeltaM * 0.004));
  const mountHeightBonus = config.mountType === 'rooftop' ? 3.5 : 0; // Approx parapet/roof clearance
  const effectiveH = Math.max(4, config.hubHeightM + mountHeightBonus);

  const hubOpenMs = adjustWindSpeedHeight({
    vRefMs: v10,
    hRefM: 10,
    hTargetM: effectiveH,
    alpha: baseRecommendation.siteAlphaUsed,
  });
  const hubWindSpeedMs = hubOpenMs * baseRecommendation.obstructionFactor * localReliefExposureBonus;
  const aScaled =
    adjustWindSpeedHeight({
      vRefMs: aRef,
      hRefM: 10,
      hTargetM: effectiveH,
      alpha: baseRecommendation.siteAlphaUsed,
    }) *
    baseRecommendation.obstructionFactor *
    localReliefExposureBonus;

  // Integrate Archimedean curve over Weibull distribution (assume auto-yawed or prevailing alignment = 0° misalignment for resource baseline)
  const dv = 0.25;
  let expectedW = 0;
  for (let v = 0.25; v <= 28.0; v += dv) {
    const pt = evaluateArchimedesPoint({
      windSpeedMs: v,
      windDirectionDeg: config.turbineYawDeg,
      airDensityKgM3: airDensity,
      config,
    });
    expectedW += pt.electricalPowerW * weibullPdf(v, kRef, aScaled) * dv;
  }

  const annualKwh = (expectedW * 8760 * 0.94) / 1000; // 94% availability factor
  const monthlyKwh = annualKwh / 12;
  const dailyKwh = annualKwh / 365;
  const capacityFactorPct = (annualKwh / Math.max(1, (config.generatorRatedPowerW / 1000) * 8760)) * 100;

  // Monthly breakdown weighted by real retrieved NASA monthly curve
  const monthlyMeans = nasa?.monthlyMeans50mMs;
  const weights =
    monthlyMeans && monthlyMeans.length === 12
      ? monthlyMeans.map((v) => Math.max(0.2, Math.pow(v, 2.2)))
      : [0.7, 0.65, 0.72, 0.8, 1.15, 1.5, 1.6, 1.4, 1.0, 0.75, 0.82, 0.7];
  const wSum = weights.reduce((s, v) => s + v, 0);
  const monthlyBreakdownKwh = weights.map((w) => Number(((w / wSum) * annualKwh).toFixed(1)));

  // Separate transparent Archimedean score (does NOT modify HAWT or VAWT scores!)
  const yieldScore = Math.min(100, (annualKwh / 1800) * 100);
  const cutInScore = Math.max(0, Math.min(100, 55 + (hubWindSpeedMs - config.cutInSpeedMs) * 25));
  const turbScore = 86; // Strong conical spiral omni-angle & gust tolerance assumption
  const noiseMaintScore = 88;
  const estimatedInstalledCostInr = Math.round(
    (82000 + Math.pow(config.rotorDiameterM, 1.6) * 42000) * 1.4 + config.hubHeightM * 3000
  );
  const costScore = Math.min(100, (annualKwh / Math.max(0.5, estimatedInstalledCostInr / 100000)) * 0.14);

  const w = baseRecommendation.scoringWeights;
  const overallScore =
    yieldScore * w.energyYield +
    cutInScore * w.cutInMatch +
    turbScore * w.turbulenceFit +
    noiseMaintScore * w.noiseMaintenance +
    costScore * w.costEffectiveness;

  // Curve series 0..20 m/s for synchronized charts
  const powerCurveSeries = Array.from({ length: 41 }, (_, i) => {
    const v = i * 0.5;
    const pt = evaluateArchimedesPoint({
      windSpeedMs: v,
      windDirectionDeg: config.turbineYawDeg,
      airDensityKgM3: airDensity,
      config,
    });
    return {
      windMs: v,
      powerW: pt.electricalPowerW,
      rpm: pt.rotorRpm,
      torqueNm: pt.torqueNm,
    };
  });

  const R = config.rotorDiameterM * 0.5;
  return {
    sweptAreaM2: Number((Math.PI * R * R).toFixed(3)),
    hubWindSpeedMs: Number(hubWindSpeedMs.toFixed(2)),
    localReliefExposureBonus: Number(localReliefExposureBonus.toFixed(3)),
    dailyKwh: Number(dailyKwh.toFixed(2)),
    monthlyKwh: Number(monthlyKwh.toFixed(1)),
    annualKwh: Number(annualKwh.toFixed(1)),
    capacityFactorPct: Number(capacityFactorPct.toFixed(2)),
    overallScore: Number(overallScore.toFixed(1)),
    estimatedInstalledCostInr,
    powerCurveSeries,
    monthlyBreakdownKwh,
    assumptionsLabel:
      'Engineering Estimate — Preliminary calibrated model scaled from actual GLB geometry (NOT experimentally wind-tunnel validated).',
  };
}
