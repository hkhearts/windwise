import type {
  SiteConfiguration,
  TurbineDesignConfig,
  WindObservationRecord,
} from './types';
import { evaluatePowerCurveW, extrapolateWindSpeed } from './windResource';

export interface FeasibilitySnapshot {
  designId: '4kw' | '12kw';
  label: string;
  ratedPowerW: number;
  sweptAreaM2: number;
  chainEfficiency: number;
  effectiveCp: number;
  requiredWindSpeedForRatedMs: number;
  requiredSweptAreaAtSiteMeanM2: number;
  requiredSweptAreaAt8MsM2: number;
  availableWindPowerAtEvalW: number;
  estimatedAeroPowerAtEvalW: number;
  estimatedMechPowerAtEvalW: number;
  estimatedElecPowerAtEvalW: number;
  powerElectronicsOutputAtEvalW: number;
  usableLoadPowerAtEvalW: number;
  totalLossesAtEvalW: number;
  rotorRpmAtEval: number;
  rotorOmegaAtEval: number;
  shaftTorqueAtEvalNm: number;
  tsrAtEval: number;
  reynoldsAtEval: number;
  windPowerDensityWm2: number;
  annualEnergyKwh: number;
  capacityFactorPct: number;
  resourceSufficientForRated: boolean;
  feasibilityVerdict: string;
}

export function evaluateDesignFeasibility(
  design: TurbineDesignConfig,
  site: SiteConfiguration,
  records: WindObservationRecord[],
  evalWindSpeedMs: number,
  airDensityKgM3 = 1.185,
  targetTsr = 1.55
): FeasibilitySnapshot {
  const sweptAreaM2 = Math.max(0.1, design.rotorDiameterM * design.rotorHeightM);
  const cp = Math.min(0.55, Math.max(0.05, design.cpNominal));
  const chainEff =
    design.mechanicalEfficiency * design.generatorEfficiency * design.powerElectronicsEfficiency;

  // Required wind speed to reach rated power with current swept area
  const denomRated = 0.5 * airDensityKgM3 * sweptAreaM2 * cp * chainEff;
  const requiredWindSpeedForRatedMs = denomRated > 0 ? Math.cbrt(design.ratedPowerW / denomRated) : 0;

  // Installation height in meters (25 ft = 7.62 m default)
  const installHeightM = design.installationHeightFt * 0.3048;

  // Integrate power curve across full time-series dataset extrapolated to installation height
  let totalEnergyWh = 0;
  let speedSum = 0;
  let pdSum = 0;
  const dtHours = records.length > 1 ? 8760 / records.length : 1;

  for (const r of records) {
    const vH = extrapolateWindSpeed(r.windSpeedMs, r.measurementHeightM, installHeightM, site.windShearAlpha);
    const rho = r.airDensityKgM3 ?? airDensityKgM3;
    speedSum += vH;
    pdSum += 0.5 * rho * Math.pow(vH, 3);
    totalEnergyWh += evaluatePowerCurveW(vH, design, rho) * dtHours;
  }

  const meanSiteWindMs = records.length > 0 ? speedSum / records.length : evalWindSpeedMs;
  const meanPdWm2 = records.length > 0 ? pdSum / records.length : 0.5 * airDensityKgM3 * Math.pow(evalWindSpeedMs, 3);
  const annualEnergyKwh = totalEnergyWh / 1000;
  const capacityFactorPct =
    design.ratedPowerW > 0 ? (annualEnergyKwh / ((design.ratedPowerW / 1000) * 8760)) * 100 : 0;

  // Required swept areas at site mean wind vs 8 m/s strong wind reference
  const denomMean = 0.5 * airDensityKgM3 * Math.pow(Math.max(1.0, meanSiteWindMs), 3) * cp * chainEff;
  const requiredSweptAreaAtSiteMeanM2 = denomMean > 0 ? design.ratedPowerW / denomMean : 999;

  const denom8 = 0.5 * airDensityKgM3 * Math.pow(8.0, 3) * cp * chainEff;
  const requiredSweptAreaAt8MsM2 = denom8 > 0 ? design.ratedPowerW / denom8 : 999;

  // Instantaneous breakdown at evalWindSpeedMs
  const availableWindPowerAtEvalW = 0.5 * airDensityKgM3 * sweptAreaM2 * Math.pow(evalWindSpeedMs, 3);
  const inOperatingBand = evalWindSpeedMs >= design.cutInSpeedMs && evalWindSpeedMs <= design.cutOutSpeedMs;
  const estimatedAeroPowerAtEvalW = inOperatingBand ? availableWindPowerAtEvalW * cp : 0;
  const estimatedMechPowerAtEvalW = estimatedAeroPowerAtEvalW * design.mechanicalEfficiency;
  const rawGenElecW = estimatedMechPowerAtEvalW * design.generatorEfficiency;
  const generatorLimitedW = Math.min(design.ratedPowerW / Math.max(0.5, design.powerElectronicsEfficiency), rawGenElecW);
  const peOutW = Math.min(design.ratedPowerW, generatorLimitedW * design.powerElectronicsEfficiency);
  const usableLoadW = peOutW * 0.96; // Distribution/wire allowance
  const totalLossesW = Math.max(0, estimatedAeroPowerAtEvalW - peOutW);

  const radius = design.rotorDiameterM * 0.5;
  const rawOmega = evalWindSpeedMs > 0.2 ? (targetTsr * evalWindSpeedMs) / Math.max(0.1, radius) : 0;
  const maxOmega = (design.maxRotorRpm * 2 * Math.PI) / 60;
  const rotorOmegaAtEval = inOperatingBand ? Math.min(maxOmega, rawOmega) : 0;
  const rotorRpmAtEval = (rotorOmegaAtEval * 60) / (2 * Math.PI);
  const shaftTorqueAtEvalNm = rotorOmegaAtEval > 0.05 ? estimatedMechPowerAtEvalW / rotorOmegaAtEval : 0;
  const tsrAtEval = evalWindSpeedMs > 0.1 ? (rotorOmegaAtEval * radius) / evalWindSpeedMs : 0;

  // Reynolds number based on characteristic chord (~0.35 * diameter) and relative blade speed
  const vRel = Math.hypot(evalWindSpeedMs, rotorOmegaAtEval * radius);
  const charLen = Math.max(0.1, design.rotorDiameterM * 0.35);
  const reynoldsAtEval = (airDensityKgM3 * vRel * charLen) / 1.81e-5;

  const resourceSufficientForRated = meanSiteWindMs >= requiredWindSpeedForRatedMs * 0.65 || evalWindSpeedMs >= requiredWindSpeedForRatedMs;
  const feasibilityVerdict =
    meanSiteWindMs < 4.5
      ? `Preliminary screening: at ${design.installationHeightFt} ft (${installHeightM.toFixed(2)} m), mean site wind (~${meanSiteWindMs.toFixed(2)} m/s) is well below rated wind speed (${requiredWindSpeedForRatedMs.toFixed(1)} m/s). Expect ${capacityFactorPct.toFixed(1)}% CF (${annualEnergyKwh.toFixed(0)} kWh/yr); rated ${(design.ratedPowerW / 1000).toFixed(0)} kW is only reached during high-wind gusts.`
      : `Site wind resource supports ${(design.ratedPowerW / 1000).toFixed(0)} kW operation with ${capacityFactorPct.toFixed(1)}% estimated CF (${annualEnergyKwh.toFixed(0)} kWh/yr).`;

  return {
    designId: design.id,
    label: design.label,
    ratedPowerW: design.ratedPowerW,
    sweptAreaM2: Number(sweptAreaM2.toFixed(2)),
    chainEfficiency: Number(chainEff.toFixed(3)),
    effectiveCp: cp,
    requiredWindSpeedForRatedMs: Number(requiredWindSpeedForRatedMs.toFixed(2)),
    requiredSweptAreaAtSiteMeanM2: Number(requiredSweptAreaAtSiteMeanM2.toFixed(1)),
    requiredSweptAreaAt8MsM2: Number(requiredSweptAreaAt8MsM2.toFixed(1)),
    availableWindPowerAtEvalW: Number(availableWindPowerAtEvalW.toFixed(1)),
    estimatedAeroPowerAtEvalW: Number(estimatedAeroPowerAtEvalW.toFixed(1)),
    estimatedMechPowerAtEvalW: Number(estimatedMechPowerAtEvalW.toFixed(1)),
    estimatedElecPowerAtEvalW: Number(generatorLimitedW.toFixed(1)),
    powerElectronicsOutputAtEvalW: Number(peOutW.toFixed(1)),
    usableLoadPowerAtEvalW: Number(usableLoadW.toFixed(1)),
    totalLossesAtEvalW: Number(totalLossesW.toFixed(1)),
    rotorRpmAtEval: Number(rotorRpmAtEval.toFixed(1)),
    rotorOmegaAtEval: Number(rotorOmegaAtEval.toFixed(2)),
    shaftTorqueAtEvalNm: Number(shaftTorqueAtEvalNm.toFixed(1)),
    tsrAtEval: Number(tsrAtEval.toFixed(2)),
    reynoldsAtEval,
    windPowerDensityWm2: Number(meanPdWm2.toFixed(1)),
    annualEnergyKwh: Number(annualEnergyKwh.toFixed(0)),
    capacityFactorPct: Number(capacityFactorPct.toFixed(1)),
    resourceSufficientForRated,
    feasibilityVerdict,
  };
}
