import type { GeneratorConfig } from '../types/simulation';

export interface GeneratorEvaluation {
  generatorCounterTorqueNm: number;
  generatorInputPowerW: number;
  electricalOutputPowerW: number;
  generatorLossW: number;
  generatorEfficiency: number;
  voltageV: number;
  currentA: number;
  loadPowerW: number;
}

/**
 * Simplified electro-mechanical generator & receiver model.
 * Guarantees energy conservation: P_electrical <= P_generator_in <= P_shaft.
 * Increasing electrical load increases counter-torque on the shaft.
 */
export function evaluateGenerator(
  omegaRadS: number,
  shaftPowerAvailableW: number,
  gen: GeneratorConfig
): GeneratorEvaluation {
  const omega = Math.max(0, omegaRadS);
  if (omega < 1e-3) {
    return {
      generatorCounterTorqueNm: 0,
      generatorInputPowerW: 0,
      electricalOutputPowerW: 0,
      generatorLossW: 0,
      generatorEfficiency: 0,
      voltageV: 0,
      currentA: 0,
      loadPowerW: 0,
    };
  }

  // Open-circuit back-EMF proportional to shaft angular velocity
  const emfV = gen.keVoltPerRadS * omega;
  const rWinding = Math.max(0.05, gen.windingResistanceOhm);

  let currentA = 0;
  let terminalVoltageV = emfV;
  let electricalDemandW = 0;

  if (gen.loadType === 'resistive') {
    const rLoad = Math.max(0.5, gen.loadResistanceOhm);
    currentA = emfV / (rWinding + rLoad);
    terminalVoltageV = currentA * rLoad;
    electricalDemandW = terminalVoltageV * currentA;
  } else if (gen.loadType === 'battery') {
    const rBattInternal = 0.25;
    if (emfV > gen.batteryVoltageV + 0.3) {
      currentA = (emfV - gen.batteryVoltageV) / (rWinding + rBattInternal);
      terminalVoltageV = gen.batteryVoltageV + currentA * rBattInternal;
      electricalDemandW = terminalVoltageV * currentA;
    } else {
      currentA = 0;
      terminalVoltageV = emfV;
      electricalDemandW = 0;
    }
  } else {
    // Constant-power / MPPT inverter receiver load
    const rLoad = Math.max(1.0, gen.loadResistanceOhm);
    const maxAtCurrentEmf = (emfV * emfV) / (4 * rWinding);
    const targetPower = Math.min(gen.ratedPowerW, (emfV * emfV) / rLoad, maxAtCurrentEmf);
    electricalDemandW = Math.max(0, targetPower);
    currentA = emfV > 0.1 ? electricalDemandW / Math.max(0.5, emfV * 0.85) : 0;
    terminalVoltageV = currentA > 0.01 ? electricalDemandW / currentA : emfV;
  }

  // Cap output to generator rated power and physical efficiency
  const peakEff = Math.min(0.96, Math.max(0.3, gen.peakEfficiency));
  // Speed-dependent efficiency curve: drops softly at very low RPM due to iron/excitation overhead
  const ratedOmega = (Math.max(50, gen.ratedRpm) * 2 * Math.PI) / 60;
  const speedRatio = Math.min(1.5, omega / ratedOmega);
  const speedFactor = speedRatio < 0.2 ? 0.55 + 2.25 * speedRatio : 1 - 0.06 * Math.pow(speedRatio - 1, 2);
  const eff = Math.min(peakEff, Math.max(0.35, peakEff * speedFactor));

  // Electrical output cannot exceed rated capacity or available shaft mechanical power * efficiency
  const maxConvertibleElecW = Math.max(0, shaftPowerAvailableW) * eff;
  const electricalCappedW = Math.min(gen.ratedPowerW, electricalDemandW, maxConvertibleElecW);

  const genInputPowerW = electricalCappedW > 0 ? electricalCappedW / eff : 0;
  const genLossW = Math.max(0, genInputPowerW - electricalCappedW);
  const counterTorqueNm = genInputPowerW / omega;

  return {
    generatorCounterTorqueNm: counterTorqueNm,
    generatorInputPowerW: genInputPowerW,
    electricalOutputPowerW: electricalCappedW,
    generatorLossW: genLossW,
    generatorEfficiency: genInputPowerW > 1e-6 ? eff : 0,
    voltageV: terminalVoltageV,
    currentA,
    loadPowerW: electricalCappedW,
  };
}
