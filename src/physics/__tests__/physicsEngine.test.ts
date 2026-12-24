import { describe, expect, it } from 'vitest';
import { computeAirDensity, pressureFromAltitude } from '../atmosphere';
import { computeSweptArea, evaluateAerodynamics } from '../aerodynamics';
import { evaluateGenerator } from '../generator';
import { solveSteadyStateForWind, stepSimulation, type IntegratorState, type SimulationParams } from '../simulationStep';
import {
  DEFAULT_AERO,
  DEFAULT_ATMOSPHERE,
  DEFAULT_DYNAMICS,
  DEFAULT_GENERATOR,
  DEFAULT_GEOMETRY,
  DEFAULT_WIND,
} from '../../store/useSimulationStore';

function makeParams(overrides?: Partial<SimulationParams>): SimulationParams {
  return {
    wind: { ...DEFAULT_WIND },
    atmosphere: { ...DEFAULT_ATMOSPHERE },
    geometry: { ...DEFAULT_GEOMETRY },
    aero: { ...DEFAULT_AERO },
    dynamics: { ...DEFAULT_DYNAMICS },
    generator: { ...DEFAULT_GENERATOR },
    ...overrides,
  };
}

describe('Atmosphere & Swept Area Calculations', () => {
  it('computes ideal-gas air density consistently with temperature and pressure', () => {
    const rhoStd = computeAirDensity(DEFAULT_ATMOSPHERE);
    expect(rhoStd).toBeCloseTo(1.225, 2);

    const rhoHot = computeAirDensity({ ...DEFAULT_ATMOSPHERE, temperatureC: 35 });
    expect(rhoHot).toBeLessThan(rhoStd);

    const pHigh = pressureFromAltitude(2000);
    const rhoHigh = computeAirDensity({ ...DEFAULT_ATMOSPHERE, pressurePa: pHigh, temperatureC: 2 });
    expect(rhoHigh).toBeLessThan(1.05);
  });

  it('computes axial circular swept area vs vertical rectangular swept area', () => {
    const areaAxial = computeSweptArea({ ...DEFAULT_GEOMETRY, rotorDiameterM: 1.5, sweptAreaMode: 'circular_axial' });
    expect(areaAxial).toBeCloseTo(Math.PI * 0.75 * 0.75, 4);

    const areaVert = computeSweptArea({
      ...DEFAULT_GEOMETRY,
      rotorDiameterM: 1.5,
      activeLengthM: 2.0,
      sweptAreaMode: 'rectangular_vertical',
    });
    expect(areaVert).toBeCloseTo(3.0, 4);
  });
});

describe('Aerodynamic Torque, Blade Summation & Energy Conservation', () => {
  it('sums blade torques accurately into total rotor aerodynamic torque', () => {
    const params = makeParams();
    const res = evaluateAerodynamics({
      rotorAngleRad: 0.4,
      omegaRadS: 12,
      wind: params.wind,
      geometry: params.geometry,
      aero: params.aero,
      airDensityKgM3: 1.225,
      dynamicViscosityPaS: 1.8e-5,
    });
    const bladeSum = res.blades.reduce((acc, b) => acc + b.torqueNm, 0);
    expect(res.aerodynamicTorqueNm).toBeCloseTo(bladeSum, 6);
    expect(res.availableWindPowerW).toBeCloseTo(
      0.5 * 1.225 * res.sweptAreaM2 * Math.pow(params.wind.speedMs, 3),
      3
    );
  });

  it('enforces energy conservation and Betz limit across wind speeds and aero modes', () => {
    for (const mode of ['hybrid', 'drag', 'lift'] as const) {
      for (const v of [0, 3, 8.5, 15, 25, 30]) {
        const params = makeParams({ aero: { ...DEFAULT_AERO, modelMode: mode } });
        const steady = solveSteadyStateForWind(v, params);
        expect(steady.cp).toBeLessThanOrEqual(0.5927);
        expect(steady.electricalOutputPowerW).toBeLessThanOrEqual(steady.generatorInputPowerW + 1e-6);
        expect(steady.electricalOutputPowerW).toBeLessThanOrEqual(steady.shaftPowerW + 1e-6);
        const rotPowerBalanceResidual = Math.abs(
          steady.shaftPowerW -
            steady.generatorInputPowerW -
            params.dynamics.rotorInertiaKgM2 * steady.omegaRadS * steady.alphaRadS2
        );
        expect(rotPowerBalanceResidual).toBeLessThan(1e-3);
        if (v > 0.1) {
          expect(steady.electricalOutputPowerW).toBeLessThanOrEqual(steady.availableWindPowerW + 1e-6);
        }
      }
    }
  });
});

describe('Rotational Dynamics, Zero-Wind & Generator Coupling', () => {
  it('handles zero-wind operation cleanly without NaN or negative RPM', () => {
    const params = makeParams({ wind: { ...DEFAULT_WIND, speedMs: 0 } });
    let state: IntegratorState = {
      simTimeS: 0,
      rotorAngleRad: 0,
      omegaRadS: 15,
      accumulatedEnergyWh: 0,
      batterySocPct: 50,
      generatorTempC: 15,
      bearingTempC: 15,
    };
    let tel;
    for (let i = 0; i < 240; i++) {
      const res = stepSimulation(state, params, 0.25);
      state = res.nextState;
      tel = res.telemetry;
    }
    expect(tel!.availableWindPowerW).toBe(0);
    expect(tel!.tsr).toBe(0);
    expect(tel!.cp).toBe(0);
    expect(tel!.rpm).toBeLessThan(0.5);
    expect(tel!.rpm).toBeGreaterThanOrEqual(0);
  });

  it('accelerates smoothly from rest rather than jumping instantaneously', () => {
    const params = makeParams({ wind: { ...DEFAULT_WIND, speedMs: 10 } });
    const start: IntegratorState = {
      simTimeS: 0,
      rotorAngleRad: 0,
      omegaRadS: 0,
      accumulatedEnergyWh: 0,
      batterySocPct: 50,
      generatorTempC: 15,
      bearingTempC: 15,
    };
    const step1 = stepSimulation(start, params, 0.1);
    expect(step1.telemetry.alphaRadS2).toBeGreaterThan(0);
    expect(step1.telemetry.rpm).toBeGreaterThan(0);
    expect(step1.telemetry.rpm).toBeLessThan(50); // Must not jump instantly to steady ~200+ RPM

    let state = step1.nextState;
    for (let i = 0; i < 40; i++) {
      state = stepSimulation(state, params, 0.2).nextState;
    }
    const later = stepSimulation(state, params, 0.1);
    expect(later.telemetry.rpm).toBeGreaterThan(step1.telemetry.rpm * 3);
  });

  it('increases generator counter-torque and slows rotor when electrical load increases', () => {
    const lightLoadParams = makeParams({
      generator: { ...DEFAULT_GENERATOR, loadResistanceOhm: 20.0 },
    });
    const heavyLoadParams = makeParams({
      generator: { ...DEFAULT_GENERATOR, loadResistanceOhm: 3.0 },
    });

    const lightSteady = solveSteadyStateForWind(10, lightLoadParams);
    const heavySteady = solveSteadyStateForWind(10, heavyLoadParams);

    expect(heavySteady.generatorCounterTorqueNm).toBeGreaterThan(lightSteady.generatorCounterTorqueNm);
    expect(heavySteady.rpm).toBeLessThan(lightSteady.rpm);
  });

  it('responds monotonically in steady RPM when wind speed increases', () => {
    const params = makeParams();
    const low = solveSteadyStateForWind(5, params);
    const mid = solveSteadyStateForWind(10, params);
    const high = solveSteadyStateForWind(16, params);

    expect(mid.rpm).toBeGreaterThan(low.rpm);
    expect(high.rpm).toBeGreaterThan(mid.rpm);
    expect(mid.electricalOutputPowerW).toBeGreaterThan(low.electricalOutputPowerW);
    expect(high.electricalOutputPowerW).toBeGreaterThan(mid.electricalOutputPowerW);
  });

  it('returns zero electrical power when generator shaft speed is zero', () => {
    const gen = evaluateGenerator(0, 0, DEFAULT_GENERATOR);
    expect(gen.electricalOutputPowerW).toBe(0);
    expect(gen.generatorCounterTorqueNm).toBe(0);
  });

  it('settles smoothly with steady positive power when wind steps down from 14 to 12 m/s', () => {
    const highParams = makeParams({ wind: { ...DEFAULT_WIND, speedMs: 14 } });
    let state: IntegratorState = {
      simTimeS: 0,
      rotorAngleRad: 0,
      omegaRadS: 35,
      accumulatedEnergyWh: 0,
      batterySocPct: 50,
      generatorTempC: 15,
      bearingTempC: 15,
    };
    for (let i = 0; i < 40; i++) {
      state = stepSimulation(state, highParams, 0.25).nextState;
    }

    const midParams = makeParams({ wind: { ...DEFAULT_WIND, speedMs: 12 } });
    let tel = stepSimulation(state, midParams, 0.25).telemetry;
    for (let i = 0; i < 60; i++) {
      const res = stepSimulation(state, midParams, 0.25);
      state = res.nextState;
      tel = res.telemetry;
    }
    expect(tel.electricalOutputPowerW).toBeGreaterThan(250);
    expect(tel.cp).toBeGreaterThan(0.15);
    expect(tel.cp).toBeLessThanOrEqual(0.5927);
  });

  it('produces steady high electrical power without runaway oscillation at 22 m/s and 28 m/s', () => {
    const params22 = makeParams({ wind: { ...DEFAULT_WIND, speedMs: 22 } });
    const s22 = solveSteadyStateForWind(22, params22);
    expect(s22.electricalOutputPowerW).toBeGreaterThan(1200);
    expect(s22.rpm).toBeLessThan(480);
    expect(s22.cp).toBeGreaterThan(0.12);

    const params28 = makeParams({ wind: { ...DEFAULT_WIND, speedMs: 28 } });
    const s28 = solveSteadyStateForWind(28, params28);
    expect(s28.electricalOutputPowerW).toBeGreaterThan(s22.electricalOutputPowerW);
    expect(s28.cp).toBeLessThanOrEqual(0.5927);
  });
});
