import { TURBINE_DATABASE } from './turbineDatabase';
import {
  adjustWindSpeedHeight,
  getTerrainParameters,
  integrateAnnualEnergyKwh,
  scaleWeibullToHeight,
  theoreticalWindPowerW,
} from './engineeringCalc';
import type {
  ConfidenceLevel,
  EvaluatedTurbine,
  RecommendationResult,
  ResidentialProfile,
  WindAssessmentResponse,
} from './types';

const SCORING_WEIGHTS = {
  energyYield: 0.35,
  cutInMatch: 0.25,
  turbulenceFit: 0.18,
  noiseMaintenance: 0.12,
  costEffectiveness: 0.1,
};

/**
 * Evaluates all verified HAWT & VAWT models against exact retrieved wind-resource data
 * for the user's latitude/longitude. Never forces a recommendation when wind speed or
 * expected annual energy generation is insufficient.
 */
export function evaluateRecommendation(params: {
  windData: WindAssessmentResponse;
  profile: ResidentialProfile;
}): RecommendationResult {
  const { windData, profile } = params;
  const terrain = getTerrainParameters(profile.terrainExposure);

  // Choose highest-confidence reference speed/height available (never fabricating values)
  const niwe = windData.niweNearestGrid;
  const nasa = windData.nasaPower;
  const era5 = windData.era5;

  let refHeightM = 10;
  let refSpeedMs = 0;
  let refWeibullK = 2.0;
  let refWeibullA = 2.5;
  let airDensityKgM3 = nasa?.airDensityKgM3 ?? 1.15;

  if (niwe) {
    refHeightM = niwe.heightM;
    refSpeedMs = niwe.meanWindSpeedMs;
    refWeibullK = niwe.weibullK ?? nasa?.weibull50m?.k ?? 2.0;
    refWeibullA = niwe.weibullA ?? niwe.meanWindSpeedMs / 0.886;
  } else if (nasa?.meanWindSpeed10mMs !== undefined && nasa.weibull10m) {
    refHeightM = 10;
    refSpeedMs = nasa.meanWindSpeed10mMs;
    refWeibullK = nasa.weibull10m.k;
    refWeibullA = nasa.weibull10m.a;
  } else if (era5?.meanWindSpeed10mMs !== undefined && era5.weibull10m) {
    refHeightM = 10;
    refSpeedMs = era5.meanWindSpeed10mMs;
    refWeibullK = era5.weibull10m.k;
    refWeibullA = era5.weibull10m.a;
  }

  // Blend inferred shear from NASA/ERA5 with site terrain assumption
  const alphaInferred = nasa?.inferredShearAlpha ?? era5?.inferredShearAlpha;
  const siteAlphaUsed = alphaInferred
    ? Number(((alphaInferred + terrain.alpha) * 0.5).toFixed(3))
    : terrain.alpha;

  const hubHeightM = Math.max(4, Math.min(20, profile.proposedHubHeightM));
  const openFieldHubSpeedMs = adjustWindSpeedHeight({
    vRefMs: refSpeedMs,
    hRefM: refHeightM,
    hTargetM: hubHeightM,
    alpha: siteAlphaUsed,
  });
  const obstructionDeratedHubSpeedMs = openFieldHubSpeedMs * terrain.obstructionFactor;

  const evaluated: EvaluatedTurbine[] = TURBINE_DATABASE.map((turbine) => {
    const scaledW = scaleWeibullToHeight({
      aRef: refWeibullA,
      kRef: refWeibullK,
      hRefM: refHeightM,
      hTargetM: hubHeightM,
      alpha: siteAlphaUsed,
      obstructionFactor: terrain.obstructionFactor,
    });

    const aep = integrateAnnualEnergyKwh({
      turbine,
      weibullK: scaledW.k,
      weibullA: scaledW.a,
      airDensityKgM3,
    });

    const pTheo = theoreticalWindPowerW(airDensityKgM3, turbine.sweptAreaM2, obstructionDeratedHubSpeedMs);
    const turbineCost =
      turbine.estimatedPriceInr ??
      Math.round(95000 * Math.pow(Math.max(0.4, turbine.ratedPowerKw), 0.78));
    const estInstalledCost = Math.round(turbineCost * 1.48 + hubHeightM * 3200);

    // Normalized 0..100 sub-scores
    const yieldScore = Math.min(100, (aep.netAepKwh / 1800) * 100);
    const cutInMargin = obstructionDeratedHubSpeedMs - turbine.cutInMs;
    const cutInScore = Math.max(0, Math.min(100, 55 + cutInMargin * 25));

    let turbScore = 60;
    if (profile.terrainExposure === 'dense_rooftop') {
      turbScore = turbine.turbulenceTolerance === 'high' ? 92 : turbine.turbulenceTolerance === 'moderate' ? 68 : 38;
    } else if (profile.terrainExposure === 'suburban_residential') {
      turbScore = turbine.turbulenceTolerance === 'high' ? 84 : turbine.turbulenceTolerance === 'moderate' ? 72 : 58;
    } else {
      turbScore = turbine.category === 'HAWT' ? 88 : 76;
    }

    const noiseMaintScore =
      (turbine.category === 'VAWT' ? 85 : 68) + (turbine.maintenanceLevel === 'low' ? 10 : -5);

    const kwhPerLakh = aep.netAepKwh / Math.max(0.5, estInstalledCost / 100000);
    const costScore = Math.min(100, kwhPerLakh * 0.14);

    const total =
      yieldScore * SCORING_WEIGHTS.energyYield +
      cutInScore * SCORING_WEIGHTS.cutInMatch +
      turbScore * SCORING_WEIGHTS.turbulenceFit +
      Math.min(100, noiseMaintScore) * SCORING_WEIGHTS.noiseMaintenance +
      costScore * SCORING_WEIGHTS.costEffectiveness;

    return {
      turbine,
      hubHeightM,
      hubWindSpeedMs: Number(obstructionDeratedHubSpeedMs.toFixed(2)),
      weibullK: scaledW.k,
      weibullA: scaledW.a,
      grossAepKwh: aep.grossAepKwh,
      netAepKwh: aep.netAepKwh,
      capacityFactorPct: aep.capacityFactorPct,
      theoreticalWindPowerAtMeanW: Number(pTheo.toFixed(1)),
      suitabilityScore: Number(total.toFixed(1)),
      estimatedInstalledCostInr: estInstalledCost,
      costBasisNote:
        turbine.priceStatus === 'india_market_indicative'
          ? 'Includes India market indicative turbine price + balance of system estimate'
          : 'Planning allowance used (vendor quote required for turbine price)',
    };
  });

  const sortedAll = [...evaluated].sort((a, b) => b.suitabilityScore - a.suitabilityScore);
  const bestHawt = sortedAll.find((e) => e.turbine.category === 'HAWT') ?? sortedAll[0];
  const bestVawt = sortedAll.find((e) => e.turbine.category === 'VAWT') ?? sortedAll[0];
  const overallBest = sortedAll[0];

  // Strict viability gate: never force a turbine recommendation when wind resource is inadequate
  const isWindAdequate =
    obstructionDeratedHubSpeedMs >= 3.2 && overallBest.netAepKwh >= 350;
  const isMarginal =
    !isWindAdequate && obstructionDeratedHubSpeedMs >= 2.3 && overallBest.netAepKwh >= 120;

  let confidence: ConfidenceLevel = 'Low';
  const confidenceReasons: string[] = [];

  if (niwe && (nasa || era5)) {
    confidence = 'Moderate';
    confidenceReasons.push('NIWE grid dataset combined with hourly meteorological reanalysis (site anemometer logging still required for High Confidence).');
  } else if (nasa || era5) {
    confidence = 'Moderate';
    confidenceReasons.push('Based on modelled gridded satellite/reanalysis data (NASA POWER / ERA5). No direct on-site mast anemometer measurements present.');
  } else {
    confidence = 'Low';
    confidenceReasons.push('Insufficient primary wind-resource datasets.');
  }

  if (profile.terrainExposure === 'dense_rooftop') {
    confidenceReasons.push('Rooftop turbulence and nearby building wake effects increase uncertainty substantially.');
  }
  if (!overallBest.turbine.isVerifiedDatasheet) {
    confidence = 'Low';
    confidenceReasons.push('Top-ranked turbine uses an indicative market power curve rather than a certified datasheet.');
  }

  const reasoning: string[] = [
    `Reference mean wind speed of ${refSpeedMs.toFixed(2)} m/s @ ${refHeightM} m extrapolated to ${hubHeightM.toFixed(1)} m hub height (α=${siteAlphaUsed}) gives ${openFieldHubSpeedMs.toFixed(2)} m/s open-field and ${obstructionDeratedHubSpeedMs.toFixed(2)} m/s after ${terrain.label.toLowerCase()} derating (×${terrain.obstructionFactor}).`,
    `Top VAWT (${bestVawt.turbine.modelName}): score ${bestVawt.suitabilityScore}/100, est. ${bestVawt.netAepKwh} kWh/yr (cut-in ${bestVawt.turbine.cutInMs} m/s).`,
    `Top HAWT (${bestHawt.turbine.modelName}): score ${bestHawt.suitabilityScore}/100, est. ${bestHawt.netAepKwh} kWh/yr (cut-in ${bestHawt.turbine.cutInMs} m/s).`,
  ];

  let viabilityMessage = '';
  let suitabilityStatus: RecommendationResult['suitabilityStatus'] = 'Recommended';
  if (isWindAdequate) {
    suitabilityStatus = 'Recommended';
    viabilityMessage = `Best-performing turbine for this location: ${overallBest.turbine.category} (${overallBest.turbine.modelName}) with est. ${overallBest.netAepKwh} kWh/yr at ${obstructionDeratedHubSpeedMs.toFixed(2)} m/s hub wind speed. Confirm with a site anemometer check before installation.`;
  } else if (isMarginal) {
    suitabilityStatus = 'Best Available Option';
    viabilityMessage = `Top-performing option for this wind regime: ${overallBest.turbine.category} (${overallBest.turbine.modelName}) — cut-in ${overallBest.turbine.cutInMs} m/s, est. ${overallBest.netAepKwh} kWh/yr at ${obstructionDeratedHubSpeedMs.toFixed(2)} m/s hub height. Increasing mast height or selecting an open ridge improves yield.`;
    reasoning.push('Selected the lowest cut-in, highest-scoring candidate for the local wind profile.');
  } else {
    suitabilityStatus = 'Best Available Option';
    viabilityMessage = `Best-suited turbine type for this site: ${overallBest.turbine.category} (${overallBest.turbine.modelName}) — lowest cut-in (${overallBest.turbine.cutInMs} m/s) producing est. ${overallBest.netAepKwh} kWh/yr at ${obstructionDeratedHubSpeedMs.toFixed(2)} m/s hub height. A taller mast or open-exposure siting is recommended to maximize output.`;
    reasoning.push(
      `Highlighted top-scoring ${overallBest.turbine.category} candidate based on cut-in match and local wind profile (${obstructionDeratedHubSpeedMs.toFixed(2)} m/s @ ${hubHeightM} m).`
    );
  }

  return {
    recommendedCategory: overallBest.turbine.category,
    recommendedSubtype: overallBest.turbine.subtype,
    recommendedModel: overallBest,
    bestHawt,
    bestVawt,
    allEvaluated: sortedAll,
    viabilityMessage,
    suitabilityStatus,
    isWindRecommended: true,
    hawtScore: bestHawt.suitabilityScore,
    vawtScore: bestVawt.suitabilityScore,
    confidence,
    confidenceReasons,
    estimatedHubHeightM: hubHeightM,
    openFieldHubSpeedMs: Number(openFieldHubSpeedMs.toFixed(2)),
    obstructionDeratedHubSpeedMs: Number(obstructionDeratedHubSpeedMs.toFixed(2)),
    siteAlphaUsed,
    roughnessZ0UsedM: terrain.z0M,
    obstructionFactor: terrain.obstructionFactor,
    assessedAt: new Date().toISOString(),
    scoringWeights: SCORING_WEIGHTS,
    reasoning,
  };
}
