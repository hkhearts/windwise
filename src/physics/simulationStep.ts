import type {
  AeroConfig,
  AtmosphereConfig,
  DynamicsConfig,
  GeneratorConfig,
  GeometryConfig,
  SimulationTelemetry,
  WindConfig,
} from '../types/simulation';
import { evaluateAerodynamics } from './aerodynamics';
import { computeAirDensity, computeDynamicViscosity } from './atmosphere';
import { evaluateGenerator } from './generator';

export interface IntegratorState {
  simTimeS: number;
  rotorAngleRad: number;
  omegaRadS: number;
  accumulatedEnergyWh: number;
  batterySocPct: number;
  generatorTempC: number;
  bearingTempC: number;
}

export interface SimulationParams {
  wind: WindConfig;
  atmosphere: AtmosphereConfig;
  geometry: GeometryConfig;
  aero: AeroConfig;
  dynamics: DynamicsConfig;
  generator: GeneratorConfig;
}

function computeResistingFrictionTorque(
  omegaRadS: number,
  aeroTorqueNm: number,
  dynamics: DynamicsConfig
): number {
  const staticBreakaway = Math.max(0, dynamics.bearingFrictionNm);
  const viscous = Math.max(0, dynamics.viscousDampingNms);
  if (omegaRadS < 1e-4) {
    // Static friction opposes aerodynamic torque up to breakaway limit
    if (Math.abs(aeroTorqueNm) <= staticBreakaway) {
      return aeroTorqueNm;
    }
    return Math.sign(aeroTorqueNm) * staticBreakaway;
  }
  return staticBreakaway + viscous * omegaRadS;
}

/**
 * Advances the physical simulation by `elapsedSimDt` seconds using sub-stepped RK4
 * for numerical stability even when the simulation clock is accelerated.
 */
export function stepSimulation(
  state: IntegratorState,
  params: SimulationParams,
  elapsedSimDt: number
): { nextState: IntegratorState; telemetry: SimulationTelemetry } {
  const airDensityKgM3 = computeAirDensity(params.atmosphere);
  const dynamicViscosityPaS = computeDynamicViscosity(params.atmosphere.temperatureC);
  const inertia = Math.max(0.002, params.dynamics.rotorInertiaKgM2);
  const maxSubStep = Math.max(0.002, Math.min(0.02, params.dynamics.dtSeconds));
  const subSteps = Math.max(1, Math.min(40, Math.ceil(elapsedSimDt / maxSubStep)));
  const h = elapsedSimDt / subSteps;

  let angle = state.rotorAngleRad;
  let omega = Math.max(0, state.omegaRadS);
  let simTime = state.simTimeS;
  let energyWh = state.accumulatedEnergyWh;
  let soc = state.batterySocPct;
  let genTemp = state.generatorTempC;
  let bearingTemp = state.bearingTempC;

  const deriv = (ang: number, w: number) => {
    const wClamped = Math.max(0, w);
    const aeroEval = evaluateAerodynamics({
      rotorAngleRad: ang,
      omegaRadS: wClamped,
      wind: params.wind,
      geometry: params.geometry,
      aero: params.aero,
      airDensityKgM3,
      dynamicViscosityPaS,
    });
    const fTorque = computeResistingFrictionTorque(wClamped, aeroEval.aerodynamicTorqueNm, params.dynamics);
    const mechDriveEff = Math.min(1, Math.max(0.5, params.generator.mechanicalDriveEfficiency));
    const driveLossTorque =
      aeroEval.aerodynamicTorqueNm > fTorque
        ? (aeroEval.aerodynamicTorqueNm - fTorque) * (1 - mechDriveEff)
        : 0;
    const shaftPowerEst = Math.max(0, (aeroEval.aerodynamicTorqueNm - fTorque - driveLossTorque) * wClamped);
    const genEval = evaluateGenerator(wClamped, shaftPowerEst, params.generator);
    const netT = aeroEval.aerodynamicTorqueNm - genEval.generatorCounterTorqueNm - fTorque - driveLossTorque;
    return {
      dAngle: wClamped,
      dOmega: netT / inertia,
    };
  };

  for (let s = 0; s < subSteps; s++) {
    const k1 = deriv(angle, omega);
    const k2 = deriv(angle + 0.5 * h * k1.dAngle, Math.max(0, omega + 0.5 * h * k1.dOmega));
    const k3 = deriv(angle + 0.5 * h * k2.dAngle, Math.max(0, omega + 0.5 * h * k2.dOmega));
    const k4 = deriv(angle + h * k3.dAngle, Math.max(0, omega + h * k3.dOmega));

    angle += (h / 6) * (k1.dAngle + 2 * k2.dAngle + 2 * k3.dAngle + k4.dAngle);
    omega += (h / 6) * (k1.dOmega + 2 * k2.dOmega + 2 * k3.dOmega + k4.dOmega);

    // Clamp at rest if torque is insufficient to overcome friction (prevents negative reverse spin oscillation)
    if (omega < 0) {
      omega = 0;
    }
    simTime += h;
  }

  // Evaluate final instantaneous telemetry at updated state (single source of truth)
  const finalAero = evaluateAerodynamics({
    rotorAngleRad: angle,
    omegaRadS: omega,
    wind: params.wind,
    geometry: params.geometry,
    aero: params.aero,
    airDensityKgM3,
    dynamicViscosityPaS,
  });

  const frictionTorqueNm = computeResistingFrictionTorque(omega, finalAero.aerodynamicTorqueNm, params.dynamics);
  const mechDriveEff = Math.min(1, Math.max(0.5, params.generator.mechanicalDriveEfficiency));
  const driveLossTorque =
    finalAero.aerodynamicTorqueNm > frictionTorqueNm
      ? (finalAero.aerodynamicTorqueNm - frictionTorqueNm) * (1 - mechDriveEff)
      : 0;
  const shaftTorqueNet = finalAero.aerodynamicTorqueNm - frictionTorqueNm - driveLossTorque;
  const shaftPowerW = Math.max(0, shaftTorqueNet * omega);
  const finalGen = evaluateGenerator(omega, shaftPowerW, params.generator);

  const netTorqueNm = shaftTorqueNet - finalGen.generatorCounterTorqueNm;
  const alphaRadS2 = omega === 0 && netTorqueNm <= 0 ? 0 : netTorqueNm / inertia;

  // Mechanical losses = bearing friction dissipation + drivetrain coupling loss
  const bearingLossW = Math.max(0, frictionTorqueNm * omega);
  const driveTrainLossW = Math.max(0, driveLossTorque * omega);
  const mechanicalLossW = bearingLossW + driveTrainLossW;

  // Integrate accumulated electrical energy [Wh] and battery SoC
  const dWh = (finalGen.electricalOutputPowerW * elapsedSimDt) / 3600;
  energyWh += dWh;
  if (params.generator.loadType === 'battery' && params.generator.batteryCapacityWh > 0) {
    soc = Math.min(100, Math.max(0, soc + (dWh / params.generator.batteryCapacityWh) * 100));
  }

  // Lumped thermal node updates based strictly on actual conversion & friction losses
  // Generator thermal capacitance C_th = 420 J/K, thermal resistance R_th = 0.65 K/W (cooled slightly by wind)
  const windCoolingFactor = 1 + 0.08 * params.wind.speedMs;
  const genRth = 0.65 / windCoolingFactor;
  const bearingRth = 0.85 / windCoolingFactor;
  const amb = params.atmosphere.temperatureC;

  const dTGen = (finalGen.generatorLossW - (genTemp - amb) / genRth) / 420;
  const dTBear = (mechanicalLossW - (bearingTemp - amb) / bearingRth) / 260;
  genTemp = Math.max(amb, genTemp + dTGen * elapsedSimDt);
  bearingTemp = Math.max(amb, bearingTemp + dTBear * elapsedSimDt);

  const radius = Math.max(0.01, params.geometry.rotorDiameterM * 0.5);
  const tipSpeedMs = omega * radius;
  const tsr = params.wind.speedMs > 0.05 ? tipSpeedMs / params.wind.speedMs : 0;
  const rpm = (omega * 60) / (2 * Math.PI);
  const cp =
    finalAero.availableWindPowerW > 1e-4
      ? Math.min(0.5926, Math.max(0, shaftPowerW / finalAero.availableWindPowerW))
      : 0;
  const systemEfficiency =
    finalAero.availableWindPowerW > 1e-4
      ? Math.min(0.5926, Math.max(0, finalGen.electricalOutputPowerW / finalAero.availableWindPowerW))
      : 0;

  return {
    nextState: {
      simTimeS: simTime,
      rotorAngleRad: angle % (2 * Math.PI * 10000),
      omegaRadS: omega,
      accumulatedEnergyWh: energyWh,
      batterySocPct: soc,
      generatorTempC: genTemp,
      bearingTempC: bearingTemp,
    },
    telemetry: {
      simTimeS: simTime,
      rotorAngleRad: angle,
      rotorAngleDeg: (((angle * 180) / Math.PI) % 360 + 360) % 360,
      omegaRadS: omega,
      rpm,
      alphaRadS2,
      tipSpeedMs,
      tsr,
      airDensityKgM3,
      sweptAreaM2: finalAero.sweptAreaM2,
      yawMisalignmentDeg: finalAero.yawMisalignmentDeg,
      effectiveWindSpeedMs: finalAero.effectiveWindSpeedMs,
      availableWindPowerW: finalAero.availableWindPowerW,
      aerodynamicTorqueNm: finalAero.aerodynamicTorqueNm,
      generatorCounterTorqueNm: finalGen.generatorCounterTorqueNm,
      frictionTorqueNm,
      netTorqueNm,
      aerodynamicPowerW: finalAero.aerodynamicPowerW,
      shaftPowerW,
      mechanicalLossW,
      generatorInputPowerW: finalGen.generatorInputPowerW,
      electricalOutputPowerW: finalGen.electricalOutputPowerW,
      generatorLossW: finalGen.generatorLossW,
      loadPowerW: finalGen.loadPowerW,
      cp,
      systemEfficiency,
      generatorEfficiency: finalGen.generatorEfficiency,
      voltageV: finalGen.voltageV,
      currentA: finalGen.currentA,
      accumulatedEnergyWh: energyWh,
      batterySocPct: soc,
      reynoldsNumber: finalAero.reynoldsNumber,
      ambientTempC: amb,
      generatorTempC: genTemp,
      bearingTempC: bearingTemp,
      structuralRootBendingNm: finalAero.structuralRootBendingNm,
      blades: finalAero.blades,
    },
  };
}

/**
 * Evaluates steady-state operating point for a given wind speed by integrating to equilibrium
 * (used for Power-vs-Wind-Speed curve, Comparison mode, and Calibration fitting).
 */
export function solveSteadyStateForWind(
  windSpeedMs: number,
  params: SimulationParams
): SimulationTelemetry {
  const localParams: SimulationParams = {
    ...params,
    wind: { ...params.wind, speedMs: windSpeedMs },
  };
  let state: IntegratorState = {
    simTimeS: 0,
    rotorAngleRad: 0,
    omegaRadS: 0,
    accumulatedEnergyWh: 0,
    batterySocPct: 50,
    generatorTempC: params.atmosphere.temperatureC,
    bearingTempC: params.atmosphere.temperatureC,
  };
  let lastTel!: SimulationTelemetry;
  for (let i = 0; i < 400; i++) {
    const res = stepSimulation(state, localParams, 0.25);
    state = res.nextState;
    lastTel = res.telemetry;
    if (Math.abs(lastTel.alphaRadS2) < 0.001 && i > 20) break;
  }
  return lastTel;
}
