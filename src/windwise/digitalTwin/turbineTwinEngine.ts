import { adjustWindSpeedHeight, weibullPdf } from '../engineeringCalc';
import { TURBINE_DATABASE } from '../turbineDatabase';
import type { RecommendationResult, TurbineModel, WindAssessmentResponse } from '../types';
import {
  DEFAULT_ARCHIMEDES_PARAMS,
  evaluateArchimedesPoint,
  evaluateArchimedesSite,
  type ArchimedesCalibrationParams,
} from './archimedesPerfEngine';

export type TwinArchitectureId =
  | 'hawt_3blade'
  | 'vawt_h_darrieus'
  | 'vawt_savonius'
  | 'vawt_darrieus'
  | 'vawt_helical'
  | 'archimedean_glb';

export interface TwinArchitectureMeta {
  id: TwinArchitectureId;
  shortLabel: string;
  fullLabel: string;
  category: 'HAWT' | 'VAWT';
  axisLabel: string;
  spinAxis: 'x' | 'y';
  isOmnidirectional: boolean;
  optimalTsr: number;
  cpRangeLabel: string;
  defaultModelId: string;
  engineeringSummary: string;
}

export const TWIN_ARCHITECTURES: TwinArchitectureMeta[] = [
  {
    id: 'hawt_3blade',
    shortLabel: '3-Blade HAWT',
    fullLabel: 'Three-Blade Horizontal Axis Wind Turbine',
    category: 'HAWT',
    axisLabel: 'Horizontal X-Axis (Yaw-Tracked)',
    spinAxis: 'x',
    isOmnidirectional: false,
    optimalTsr: 6.2,
    cpRangeLabel: '0.32–0.42',
    defaultModelId: 'hawt-ryse-e5',
    engineeringSummary: 'Lift-driven upwind 3-blade rotor with nacelle PMSG and passive yaw tail/bearing.',
  },
  {
    id: 'vawt_h_darrieus',
    shortLabel: 'H-Darrieus',
    fullLabel: 'H-Darrieus / Giromill VAWT',
    category: 'VAWT',
    axisLabel: 'Vertical Y-Axis (Omnidirectional)',
    spinAxis: 'y',
    isOmnidirectional: true,
    optimalTsr: 2.9,
    cpRangeLabel: '0.26–0.34',
    defaultModelId: 'vawt-aeolos-v-3kw',
    engineeringSummary: 'Straight vertical lift airfoils on dual radial strut arms driving a base PMSG drum.',
  },
  {
    id: 'vawt_savonius',
    shortLabel: 'Savonius',
    fullLabel: 'Savonius Dual-Scoop Drag VAWT',
    category: 'VAWT',
    axisLabel: 'Vertical Y-Axis (Omnidirectional)',
    spinAxis: 'y',
    isOmnidirectional: true,
    optimalTsr: 0.85,
    cpRangeLabel: '0.14–0.18',
    defaultModelId: 'vawt-savonius-500w-class',
    engineeringSummary: 'High-starting-torque semi-cylindrical drag scoops ideal for low-wind urban turbulence.',
  },
  {
    id: 'vawt_darrieus',
    shortLabel: 'Darrieus',
    fullLabel: 'Darrieus Troposkein VAWT',
    category: 'VAWT',
    axisLabel: 'Vertical Y-Axis (Omnidirectional)',
    spinAxis: 'y',
    isOmnidirectional: true,
    optimalTsr: 3.6,
    cpRangeLabel: '0.28–0.36',
    defaultModelId: 'vawt-windspire-12',
    engineeringSummary: 'Curved troposkein lift blades reducing centrifugal root bending around a slender shaft.',
  },
  {
    id: 'vawt_helical',
    shortLabel: 'Helical',
    fullLabel: 'Helical Gorlov-Style VAWT',
    category: 'VAWT',
    axisLabel: 'Vertical Y-Axis (Omnidirectional)',
    spinAxis: 'y',
    isOmnidirectional: true,
    optimalTsr: 2.8,
    cpRangeLabel: '0.25–0.33',
    defaultModelId: 'vawt-uge-visionair3',
    engineeringSummary: '120°-phased helical lift blades providing smooth, low-ripple acoustic torque.',
  },
  {
    id: 'archimedean_glb',
    shortLabel: 'Archimedean GLB',
    fullLabel: 'Archimedean Spiral Conical Rotor (GLB)',
    category: 'VAWT',
    axisLabel: 'Horizontal Coaxial Intake (GLB)',
    spinAxis: 'x',
    isOmnidirectional: false,
    optimalTsr: 1.45,
    cpRangeLabel: '0.20–0.28 (Est.)',
    defaultModelId: 'archimedean-glb',
    engineeringSummary: 'Actual 30,014-triangle GLB helical intake rotor model for hybrid drag/lift evaluation.',
  },
];

export const TWIN_ARCHITECTURE_MAP: Record<TwinArchitectureId, TwinArchitectureMeta> =
  TWIN_ARCHITECTURES.reduce(
    (acc, m) => {
      acc[m.id] = m;
      return acc;
    },
    {} as Record<TwinArchitectureId, TwinArchitectureMeta>
  );

export function mapTurbineToArchitecture(turbine: TurbineModel): TwinArchitectureId {
  switch (turbine.subtype) {
    case 'Three-Blade HAWT':
      return 'hawt_3blade';
    case 'Savonius VAWT':
      return 'vawt_savonius';
    case 'Darrieus VAWT':
      return 'vawt_darrieus';
    case 'H-Darrieus / Giromill VAWT':
      return 'vawt_h_darrieus';
    case 'Helical VAWT':
      return 'vawt_helical';
    default:
      return turbine.category === 'HAWT' ? 'hawt_3blade' : 'vawt_h_darrieus';
  }
}

export function getTwinTurbineOptions(): Array<{
  id: string;
  label: string;
  architectureId: TwinArchitectureId;
  category: 'HAWT' | 'VAWT';
  subtype: string;
  ratedPowerKw: number;
  rotorDiameterM: number;
  rotorHeightM: number | null;
  cutInMs: number;
  turbineModel: TurbineModel | null;
}> {
  const dbOptions: Array<{
    id: string;
    label: string;
    architectureId: TwinArchitectureId;
    category: 'HAWT' | 'VAWT';
    subtype: string;
    ratedPowerKw: number;
    rotorDiameterM: number;
    rotorHeightM: number | null;
    cutInMs: number;
    turbineModel: TurbineModel | null;
  }> = TURBINE_DATABASE.map((t) => ({
    id: t.id,
    label: `${t.category} — ${t.modelName} (${t.subtype})`,
    architectureId: mapTurbineToArchitecture(t),
    category: t.category,
    subtype: t.subtype,
    ratedPowerKw: t.ratedPowerKw,
    rotorDiameterM: t.rotorDiameterM,
    rotorHeightM: t.rotorHeightM,
    cutInMs: t.cutInMs,
    turbineModel: t,
  }));

  dbOptions.push({
    id: 'archimedean-glb',
    label: 'Archimedean Spiral GLB (1.5 kW Class Est.)',
    architectureId: 'archimedean_glb',
    category: 'VAWT',
    subtype: 'Archimedean Spiral Rotor (GLB)',
    ratedPowerKw: DEFAULT_ARCHIMEDES_PARAMS.generatorRatedPowerW / 1000,
    rotorDiameterM: DEFAULT_ARCHIMEDES_PARAMS.rotorDiameterM,
    rotorHeightM: null,
    cutInMs: DEFAULT_ARCHIMEDES_PARAMS.cutInSpeedMs,
    turbineModel: null,
  });

  return dbOptions;
}

export function interpolatePowerCurve(turbine: TurbineModel, windMs: number): number {
  const pts = turbine.powerCurve;
  if (pts.length === 0 || windMs < turbine.cutInMs) return 0;
  if (turbine.cutOutMs !== null && windMs > turbine.cutOutMs) return 0;
  if (windMs <= pts[0].windSpeedMs) return pts[0].powerW;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (windMs <= b.windSpeedMs) {
      const t = (windMs - a.windSpeedMs) / Math.max(0.01, b.windSpeedMs - a.windSpeedMs);
      return a.powerW + (b.powerW - a.powerW) * t;
    }
  }
  return turbine.cutOutMs === null ? pts[pts.length - 1].powerW : 0;
}

export interface UnifiedTwinInstantState {
  architectureId: TwinArchitectureId;
  modelLabel: string;
  effectiveWindMs: number;
  yawMisalignmentDeg: number;
  sweptAreaM2: number;
  cpOperating: number;
  tsr: number;
  rotorRpm: number;
  omegaRadS: number;
  torqueNm: number;
  mechanicalPowerW: number;
  electricalPowerW: number;
  availableWindPowerW: number;
  estimatedDeltaPa: number;
  isOmnidirectional: boolean;
  operatingState: 'Idle (< Cut-In)' | 'Generating' | 'Rated / Limited' | 'Storm Cut-Out';
  powerCurveSourceLabel: string;
}

export interface UnifiedTwinSiteMetrics {
  annualKwh: number;
  monthlyKwh: number;
  dailyKwh: number;
  capacityFactorPct: number;
  hubWindSpeedMs: number;
  powerCurveSeries: Array<{ windMs: number; powerW: number; rpm: number; torqueNm: number }>;
  monthlyBreakdownKwh: number[];
}

function signedAngleDiffDeg(a: number, b: number): number {
  return ((((a - b + 180) % 360) + 360) % 360) - 180;
}

export function evaluateTwinInstantState(params: {
  selectedModelId: string;
  architectureId: TwinArchitectureId;
  windSpeedMs: number;
  windDirectionDeg: number;
  airDensityKgM3: number;
  archConfig: ArchimedesCalibrationParams;
  turbineYawDeg: number;
}): UnifiedTwinInstantState {
  const { selectedModelId, architectureId, windSpeedMs, windDirectionDeg, airDensityKgM3, archConfig, turbineYawDeg } = params;
  const meta = TWIN_ARCHITECTURE_MAP[architectureId];

  // Use dedicated GLB model calculation when Archimedean GLB is selected
  if (architectureId === 'archimedean_glb' || selectedModelId === 'archimedean-glb') {
    const a = evaluateArchimedesPoint({
      windSpeedMs,
      windDirectionDeg,
      airDensityKgM3,
      config: { ...archConfig, turbineYawDeg },
    });
    const operatingState: UnifiedTwinInstantState['operatingState'] =
      a.effectiveWindMs > archConfig.cutOutSpeedMs
        ? 'Storm Cut-Out'
        : a.effectiveWindMs < archConfig.cutInSpeedMs
          ? 'Idle (< Cut-In)'
          : a.electricalPowerW >= archConfig.generatorRatedPowerW * 0.96
            ? 'Rated / Limited'
            : 'Generating';
    return {
      architectureId: 'archimedean_glb',
      modelLabel: 'Archimedean Spiral GLB (Est.)',
      effectiveWindMs: a.effectiveWindMs,
      yawMisalignmentDeg: a.yawMisalignmentDeg,
      sweptAreaM2: a.sweptAreaM2,
      cpOperating: a.cpOperating,
      tsr: a.tsr,
      rotorRpm: a.rotorRpm,
      omegaRadS: a.omegaRadS,
      torqueNm: a.torqueNm,
      mechanicalPowerW: a.mechanicalPowerW,
      electricalPowerW: a.electricalPowerW,
      availableWindPowerW: a.availableWindPowerW,
      estimatedDeltaPa: a.estimatedDeltaPa,
      isOmnidirectional: false,
      operatingState,
      powerCurveSourceLabel: 'Preliminary Calibrated GLB Model (A = πR²)',
    };
  }

  const turbine =
    TURBINE_DATABASE.find((t) => t.id === selectedModelId) ??
    TURBINE_DATABASE.find((t) => t.id === meta.defaultModelId) ??
    TURBINE_DATABASE[0];

  const isOmni = meta.isOmnidirectional;
  const yawDiff = isOmni ? 0 : Math.abs(signedAngleDiffDeg(windDirectionDeg, turbineYawDeg));
  const cosYaw = Math.cos((yawDiff * Math.PI) / 180);
  const effectiveWindMs = isOmni ? windSpeedMs : windSpeedMs * Math.max(0.15, Math.abs(cosYaw));

  const R = Math.max(0.25, turbine.rotorDiameterM * 0.5);
  const sweptAreaM2 = turbine.sweptAreaM2;
  const availableWindPowerW = 0.5 * airDensityKgM3 * sweptAreaM2 * Math.pow(effectiveWindMs, 3);
  const densityRatio = Math.max(0.75, Math.min(1.2, airDensityKgM3 / 1.225));
  const driveEff = turbine.category === 'HAWT' ? 0.84 : 0.80;

  if (turbine.cutOutMs !== null && effectiveWindMs > turbine.cutOutMs) {
    return {
      architectureId,
      modelLabel: `${turbine.category} — ${turbine.modelName}`,
      effectiveWindMs: Number(effectiveWindMs.toFixed(2)),
      yawMisalignmentDeg: Number(yawDiff.toFixed(1)),
      sweptAreaM2,
      cpOperating: 0,
      tsr: 0,
      rotorRpm: 0,
      omegaRadS: 0,
      torqueNm: 0,
      mechanicalPowerW: 0,
      electricalPowerW: 0,
      availableWindPowerW: Number(availableWindPowerW.toFixed(1)),
      estimatedDeltaPa: Number((0.5 * airDensityKgM3 * effectiveWindMs ** 2 * 0.72).toFixed(1)),
      isOmnidirectional: isOmni,
      operatingState: 'Storm Cut-Out',
      powerCurveSourceLabel: turbine.isVerifiedDatasheet ? 'Manufacturer Datasheet Curve' : 'Preliminary Class Curve',
    };
  }

  if (effectiveWindMs < turbine.cutInMs) {
    const idleRpm = effectiveWindMs > 0.5 ? (effectiveWindMs * meta.optimalTsr * 6) / Math.max(0.5, R) : 0;
    return {
      architectureId,
      modelLabel: `${turbine.category} — ${turbine.modelName}`,
      effectiveWindMs: Number(effectiveWindMs.toFixed(2)),
      yawMisalignmentDeg: Number(yawDiff.toFixed(1)),
      sweptAreaM2,
      cpOperating: 0,
      tsr: 0,
      rotorRpm: Number(idleRpm.toFixed(1)),
      omegaRadS: Number(((idleRpm * 2 * Math.PI) / 60).toFixed(2)),
      torqueNm: 0,
      mechanicalPowerW: 0,
      electricalPowerW: 0,
      availableWindPowerW: Number(availableWindPowerW.toFixed(1)),
      estimatedDeltaPa: Number((0.5 * airDensityKgM3 * effectiveWindMs ** 2 * 0.55).toFixed(1)),
      isOmnidirectional: isOmni,
      operatingState: 'Idle (< Cut-In)',
      powerCurveSourceLabel: turbine.isVerifiedDatasheet ? 'Manufacturer Datasheet Curve' : 'Preliminary Class Curve',
    };
  }

  const rawCurveW = interpolatePowerCurve(turbine, effectiveWindMs) * densityRatio;
  const ratedCapW = turbine.ratedPowerKw * 1000 * 1.05;
  const electricalPowerW = Math.min(ratedCapW, Math.max(0, rawCurveW));
  const mechanicalPowerW = electricalPowerW / driveEff;
  const cpOperating =
    availableWindPowerW > 1 ? Math.min(0.5, mechanicalPowerW / availableWindPowerW) : 0;

  // Realistic rotor angular speed scaled by TSR and rated cap
  const tsrEff = Math.min(effectiveWindMs, turbine.ratedSpeedMs);
  const omegaRadS = (meta.optimalTsr * tsrEff) / R;
  const rotorRpm = (omegaRadS * 60) / (2 * Math.PI);
  const torqueNm = omegaRadS > 0.1 ? mechanicalPowerW / omegaRadS : 0;

  const operatingState: UnifiedTwinInstantState['operatingState'] =
    electricalPowerW >= turbine.ratedPowerKw * 1000 * 0.96 ? 'Rated / Limited' : 'Generating';

  return {
    architectureId,
    modelLabel: `${turbine.category} — ${turbine.modelName}`,
    effectiveWindMs: Number(effectiveWindMs.toFixed(2)),
    yawMisalignmentDeg: Number(yawDiff.toFixed(1)),
    sweptAreaM2,
    cpOperating: Number(cpOperating.toFixed(3)),
    tsr: Number(meta.optimalTsr.toFixed(2)),
    rotorRpm: Number(rotorRpm.toFixed(1)),
    omegaRadS: Number(omegaRadS.toFixed(2)),
    torqueNm: Number(torqueNm.toFixed(2)),
    mechanicalPowerW: Number(mechanicalPowerW.toFixed(1)),
    electricalPowerW: Number(electricalPowerW.toFixed(1)),
    availableWindPowerW: Number(availableWindPowerW.toFixed(1)),
    estimatedDeltaPa: Number((0.5 * airDensityKgM3 * effectiveWindMs ** 2 * 0.88).toFixed(1)),
    isOmnidirectional: isOmni,
    operatingState,
    powerCurveSourceLabel: turbine.isVerifiedDatasheet ? 'Manufacturer Datasheet Curve' : 'Preliminary Class Curve',
  };
}

export function evaluateTwinSiteMetrics(params: {
  selectedModelId: string;
  architectureId: TwinArchitectureId;
  windData: WindAssessmentResponse;
  baseRecommendation: RecommendationResult;
  archConfig: ArchimedesCalibrationParams;
  hubHeightM: number;
  localElevDeltaM: number;
}): UnifiedTwinSiteMetrics {
  const { selectedModelId, architectureId, windData, baseRecommendation, archConfig, hubHeightM, localElevDeltaM } = params;

  if (architectureId === 'archimedean_glb' || selectedModelId === 'archimedean-glb') {
    const a = evaluateArchimedesSite({
      windData,
      baseRecommendation,
      config: { ...archConfig, hubHeightM },
      localElevDeltaM,
    });
    return {
      annualKwh: a.annualKwh,
      monthlyKwh: a.monthlyKwh,
      dailyKwh: a.dailyKwh,
      capacityFactorPct: a.capacityFactorPct,
      hubWindSpeedMs: a.hubWindSpeedMs,
      powerCurveSeries: a.powerCurveSeries,
      monthlyBreakdownKwh: a.monthlyBreakdownKwh,
    };
  }

  const meta = TWIN_ARCHITECTURE_MAP[architectureId];
  const turbine =
    TURBINE_DATABASE.find((t) => t.id === selectedModelId) ??
    TURBINE_DATABASE.find((t) => t.id === meta.defaultModelId) ??
    TURBINE_DATABASE[0];

  const nasa = windData.nasaPower;
  const airDensity = nasa?.airDensityKgM3 ?? 1.15;
  const v10 = nasa?.meanWindSpeed10mMs ?? windData.era5?.meanWindSpeed10mMs ?? 2.5;
  const kRef = nasa?.weibull10m?.k ?? 1.9;
  const aRef = nasa?.weibull10m?.a ?? v10 / 0.886;
  const reliefBonus = Math.max(0.92, Math.min(1.08, 1 + localElevDeltaM * 0.004));

  const hubOpenMs = adjustWindSpeedHeight({
    vRefMs: v10,
    hRefM: 10,
    hTargetM: Math.max(4, hubHeightM),
    alpha: baseRecommendation.siteAlphaUsed,
  });
  const hubWindSpeedMs = hubOpenMs * baseRecommendation.obstructionFactor * reliefBonus;
  const aScaled =
    adjustWindSpeedHeight({
      vRefMs: aRef,
      hRefM: 10,
      hTargetM: Math.max(4, hubHeightM),
      alpha: baseRecommendation.siteAlphaUsed,
    }) *
    baseRecommendation.obstructionFactor *
    reliefBonus;

  const dv = 0.25;
  let expectedW = 0;
  for (let v = 0.25; v <= 28; v += dv) {
    const pt = evaluateTwinInstantState({
      selectedModelId: turbine.id,
      architectureId,
      windSpeedMs: v,
      windDirectionDeg: 0,
      airDensityKgM3: airDensity,
      archConfig,
      turbineYawDeg: 0,
    });
    expectedW += pt.electricalPowerW * weibullPdf(v, kRef, aScaled) * dv;
  }
  // Net losses consistent with WindWise (turbulence/availability/wiring)
  const netFactor = turbine.category === 'HAWT' ? 0.84 : 0.86;
  const annualKwh = (expectedW * 8760 * netFactor) / 1000;
  const monthlyKwh = annualKwh / 12;
  const dailyKwh = annualKwh / 365;
  const capacityFactorPct = (annualKwh / Math.max(1, turbine.ratedPowerKw * 8760)) * 100;

  const monthlyMeans = nasa?.monthlyMeans50mMs;
  const weights =
    monthlyMeans && monthlyMeans.length === 12
      ? monthlyMeans.map((v) => Math.max(0.2, Math.pow(v, 2.2)))
      : [0.7, 0.65, 0.72, 0.8, 1.15, 1.5, 1.6, 1.4, 1.0, 0.75, 0.82, 0.7];
  const wSum = weights.reduce((s, v) => s + v, 0);
  const monthlyBreakdownKwh = weights.map((w) => Number(((w / wSum) * annualKwh).toFixed(1)));

  const powerCurveSeries = Array.from({ length: 41 }, (_, i) => {
    const v = i * 0.5;
    const pt = evaluateTwinInstantState({
      selectedModelId: turbine.id,
      architectureId,
      windSpeedMs: v,
      windDirectionDeg: 0,
      airDensityKgM3: airDensity,
      archConfig,
      turbineYawDeg: 0,
    });
    return { windMs: v, powerW: pt.electricalPowerW, rpm: pt.rotorRpm, torqueNm: pt.torqueNm };
  });

  return {
    annualKwh: Number(annualKwh.toFixed(1)),
    monthlyKwh: Number(monthlyKwh.toFixed(1)),
    dailyKwh: Number(dailyKwh.toFixed(2)),
    capacityFactorPct: Number(capacityFactorPct.toFixed(2)),
    hubWindSpeedMs: Number(hubWindSpeedMs.toFixed(2)),
    powerCurveSeries,
    monthlyBreakdownKwh,
  };
}
