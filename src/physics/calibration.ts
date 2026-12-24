import type {
  AeroConfig,
  CalibrationComparison,
  CalibrationMeasurement,
  DynamicsConfig,
  GeneratorConfig,
} from '../types/simulation';
import { solveSteadyStateForWind, type SimulationParams } from './simulationStep';

export function compareMeasurementsToModel(
  measurements: CalibrationMeasurement[],
  params: SimulationParams
): CalibrationComparison[] {
  return measurements.map((m) => {
    const steady = solveSteadyStateForWind(m.windSpeedMs, params);
    const rpmErrorPct =
      m.measuredRpm > 0.1
        ? ((steady.rpm - m.measuredRpm) / m.measuredRpm) * 100
        : 0;
    const powerErrorPct =
      m.measuredElecPowerW !== undefined && m.measuredElecPowerW > 0.1
        ? ((steady.electricalOutputPowerW - m.measuredElecPowerW) / m.measuredElecPowerW) * 100
        : undefined;
    return {
      measurementId: m.id,
      label: m.label,
      windSpeedMs: m.windSpeedMs,
      measuredRpm: m.measuredRpm,
      predictedRpm: steady.rpm,
      rpmErrorPct,
      measuredElecPowerW: m.measuredElecPowerW,
      predictedElecPowerW: steady.electricalOutputPowerW,
      powerErrorPct,
    };
  });
}

/**
 * Fits preliminary aerodynamic & loss parameters (clMax, cdDrag, peakEfficiency, bearingFrictionNm)
 * against user-entered experimental measurements using bounded coordinate search.
 */
export function calibrateModelParameters(
  measurements: CalibrationMeasurement[],
  baseParams: SimulationParams
): {
  aero: AeroConfig;
  dynamics: DynamicsConfig;
  generator: GeneratorConfig;
  rmsRpmError: number;
} {
  if (measurements.length === 0) {
    return {
      aero: baseParams.aero,
      dynamics: baseParams.dynamics,
      generator: baseParams.generator,
      rmsRpmError: 0,
    };
  }

  let bestAero = { ...baseParams.aero };
  let bestDyn = { ...baseParams.dynamics };
  let bestGen = { ...baseParams.generator };

  const evalLoss = (a: AeroConfig, d: DynamicsConfig, g: GeneratorConfig) => {
    let err = 0;
    for (const m of measurements) {
      const pred = solveSteadyStateForWind(m.windSpeedMs, {
        ...baseParams,
        aero: a,
        dynamics: d,
        generator: g,
      });
      const rDiff = (pred.rpm - m.measuredRpm) / Math.max(20, m.measuredRpm);
      err += rDiff * rDiff;
      if (m.measuredElecPowerW !== undefined) {
        const pDiff =
          (pred.electricalOutputPowerW - m.measuredElecPowerW) /
          Math.max(5, m.measuredElecPowerW);
        err += pDiff * pDiff;
      }
    }
    return err / measurements.length;
  };

  let bestLoss = evalLoss(bestAero, bestDyn, bestGen);

  // Coordinate descent over 3 passes
  const steps = [0.25, 0.1, 0.04];
  for (const step of steps) {
    // 1. Calibrate clMax
    for (const dir of [-1, 1]) {
      const cand = { ...bestAero, clMax: Math.max(0.3, Math.min(1.9, bestAero.clMax + dir * step)) };
      const l = evalLoss(cand, bestDyn, bestGen);
      if (l < bestLoss) {
        bestLoss = l;
        bestAero = cand;
      }
    }
    // 2. Calibrate cdDrag
    for (const dir of [-1, 1]) {
      const cand = { ...bestAero, cdDrag: Math.max(0.3, Math.min(2.2, bestAero.cdDrag + dir * step)) };
      const l = evalLoss(cand, bestDyn, bestGen);
      if (l < bestLoss) {
        bestLoss = l;
        bestAero = cand;
      }
    }
    // 3. Calibrate peakEfficiency
    for (const dir of [-1, 1]) {
      const cand = {
        ...bestGen,
        peakEfficiency: Math.max(0.45, Math.min(0.95, bestGen.peakEfficiency + dir * step * 0.4)),
      };
      const l = evalLoss(bestAero, bestDyn, cand);
      if (l < bestLoss) {
        bestLoss = l;
        bestGen = cand;
      }
    }
    // 4. Calibrate bearingFrictionNm
    for (const dir of [-1, 1]) {
      const cand = {
        ...bestDyn,
        bearingFrictionNm: Math.max(0.002, Math.min(1.5, bestDyn.bearingFrictionNm + dir * step * 0.25)),
      };
      const l = evalLoss(bestAero, cand, bestGen);
      if (l < bestLoss) {
        bestLoss = l;
        bestDyn = cand;
      }
    }
  }

  // Compute final RMS RPM error
  let sqRpm = 0;
  for (const m of measurements) {
    const pred = solveSteadyStateForWind(m.windSpeedMs, {
      ...baseParams,
      aero: bestAero,
      dynamics: bestDyn,
      generator: bestGen,
    });
    sqRpm += Math.pow(pred.rpm - m.measuredRpm, 2);
  }

  return {
    aero: bestAero,
    dynamics: bestDyn,
    generator: bestGen,
    rmsRpmError: Math.sqrt(sqRpm / measurements.length),
  };
}
