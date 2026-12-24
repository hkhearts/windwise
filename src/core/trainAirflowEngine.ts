import {
  stepSimulation,
  type IntegratorState,
  type SimulationParams,
} from '../physics/simulationStep';
import type {
  AeroConfig,
  AtmosphereConfig,
  DynamicsConfig,
  GeneratorConfig,
  GeometryConfig,
} from '../types/simulation';

export type TrainPresetType =
  | 'vande_bharat_express'
  | 'superfast_passenger'
  | 'heavy_freight';

export interface TrainTracksideConfig {
  id: string;
  name: string;
  trainType: TrainPresetType;
  trainSpeedKmh: number;
  trainLengthM: number;
  trainFrontalAreaM2: number;
  trackClearanceM: number; // Horizontal lateral distance from track centerline to nearest rotor tip
  turbineHeightM: number;
  trainDirectionDeg: number;
  blockageFactor: number; // Tunnel/cutting/open-embankment aerodynamic blockage multiplier (1.0 - 1.45)
  ambientWindMs: number;
  trainsPerDay: number;
}

export interface ImportedCfdPoint {
  timeS: number;
  uMs: number;
  vMs: number;
  wMs: number;
  pressurePa: number;
  turbulenceK?: number;
}

export interface TrainEventSample {
  timeS: number;
  axialPosM: number;
  slipstreamSpeedMs: number;
  effectiveWindMs: number;
  airflowDirectionDeg: number;
  pressurePulsePa: number;
  turbulenceIntensity: number;
  rotorRpm: number;
  omegaRadS: number;
  aeroTorqueNm: number;
  genTorqueNm: number;
  mechanicalPowerW: number;
  electricalPowerW: number;
  cumulativeEnergyWh: number;
}

export interface TrainAirflowEventResult {
  eventId: string;
  simulationMethod: 'analytical_transient' | 'openfoam_cfd_import';
  config: TrainTracksideConfig;
  safetyCheck: {
    minDynamicClearanceM: number;
    oheElectricalClearanceOk: boolean;
    tracksideEnvelopeOk: boolean;
    status: 'SAFE_PROTECTED_TRACKSIDE' | 'CLEARANCE_VIOLATION';
    note: string;
  };
  peakAirflowMs: number;
  peakPressurePa: number;
  eventDurationS: number;
  peakRotorRpm: number;
  peakMechanicalPowerW: number;
  peakElectricalPowerW: number;
  avgElectricalPowerW: number;
  energyPerPassageWh: number;
  dailyEnergyKwh: number;
  annualEnergyKwh: number;
  samples: TrainEventSample[];
  csvExports: {
    'train_configuration.csv': string;
    'train_airflow_events.csv': string;
    'train_airflow_vectors.csv': string;
    'train_rotor_response.csv': string;
    'train_generator_output.csv': string;
    'train_energy_events.csv': string;
    'train_safety_scenarios.csv': string;
  };
}

export const DEFAULT_TRAIN_CONFIG: TrainTracksideConfig = {
  id: 'train-vande-bharat-default',
  name: 'Vande Bharat Express — Protected Trackside Mast',
  trainType: 'vande_bharat_express',
  trainSpeedKmh: 130,
  trainLengthM: 384,
  trainFrontalAreaM2: 10.6,
  trackClearanceM: 4.2, // Outside Indian Railways minimum 3.2 m protected dynamic envelope
  turbineHeightM: 2.8,
  trainDirectionDeg: 0,
  blockageFactor: 1.12,
  ambientWindMs: 1.5,
  trainsPerDay: 28,
};

/**
 * Parses transient CFD (OpenFOAM probe CSV: time_s,u,v,w,p[,k]) sampled at turbine hub coordinate.
 */
export function parseOpenFoamProbeCsv(csvText: string): ImportedCfdPoint[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  if (lines.length < 3) return [];

  const points: ImportedCfdPoint[] = [];
  for (let i = 0; i < lines.length; i++) {
    const parts = lines[i].split(/[,\s;]+/).map(Number);
    if (parts.length < 5 || parts.slice(0, 5).some((n) => !Number.isFinite(n))) continue;
    points.push({
      timeS: parts[0],
      uMs: parts[1],
      vMs: parts[2],
      wMs: parts[3],
      pressurePa: parts[4],
      turbulenceK: Number.isFinite(parts[5]) ? parts[5] : undefined,
    });
  }
  return points.sort((a, b) => a.timeS - b.timeS);
}

/**
 * Evaluates transient trackside airflow velocity & pressure using aerodynamic nose pressure pulse +
 * boundary-layer slipstream growth (Baker 2010 / EN 14067 empirical envelope, clearly flagged analytical)
 * then integrates the shared Archimedean spiral rotor ODE at dt = 0.05 s.
 */
export function simulateTrainAirflowEvent(params: {
  trainConfig: TrainTracksideConfig;
  geometry: GeometryConfig;
  aero: AeroConfig;
  atmosphere: AtmosphereConfig;
  dynamics: DynamicsConfig;
  generator: GeneratorConfig;
  importedCfdPoints?: ImportedCfdPoint[];
}): TrainAirflowEventResult {
  const { trainConfig, geometry, aero, atmosphere, dynamics, generator, importedCfdPoints } = params;
  const trainSpeedMs = trainConfig.trainSpeedKmh / 3.6;
  const minDynamicClearanceM = 3.2;
  const tracksideEnvelopeOk = trainConfig.trackClearanceM >= minDynamicClearanceM;
  const oheElectricalClearanceOk = trainConfig.turbineHeightM <= 4.4 || trainConfig.trackClearanceM >= 4.0;

  // Slipstream lateral decay ~ (r0 / y)^1.15 outside dynamic envelope
  const effectiveEqRadius = Math.sqrt(trainConfig.trainFrontalAreaM2 / Math.PI);
  const lateralDecay = Math.pow(
    Math.max(1.0, effectiveEqRadius) / Math.max(1.8, trainConfig.trackClearanceM),
    1.15
  );
  const noseCoeff =
    trainConfig.trainType === 'heavy_freight'
      ? 0.56
      : trainConfig.trainType === 'superfast_passenger'
        ? 0.42
        : 0.34; // streamlined Vande Bharat nose

  const passageDurationS = trainConfig.trainLengthM / Math.max(5, trainSpeedMs);
  const useCfd = Boolean(importedCfdPoints && importedCfdPoints.length >= 5);

  const tStart = useCfd ? importedCfdPoints![0].timeS : -4.0;
  const tEnd = useCfd
    ? importedCfdPoints![importedCfdPoints!.length - 1].timeS
    : Math.min(48, passageDurationS + 14.0);
  const dt = 0.05;
  const steps = Math.max(40, Math.min(1200, Math.ceil((tEnd - tStart) / dt)));

  let simState: IntegratorState = {
    simTimeS: 0,
    rotorAngleRad: 0,
    omegaRadS: 0,
    accumulatedEnergyWh: 0,
    batterySocPct: 50,
    generatorTempC: atmosphere.temperatureC,
    bearingTempC: atmosphere.temperatureC,
  };

  const samples: TrainEventSample[] = [];
  let peakAirflowMs = 0;
  let peakPressureAbsPa = 0;
  let peakRotorRpm = 0;
  let peakMechanicalPowerW = 0;
  let peakElectricalPowerW = 0;
  let energyIntegralWs = 0;

  for (let i = 0; i <= steps; i++) {
    const t = tStart + i * dt;
    let slipstreamSpeedMs = 0;
    let effectiveWindMs = trainConfig.ambientWindMs;
    let airflowDirDeg = trainConfig.trainDirectionDeg;
    let pressurePulsePa = 0;
    let turbulenceIntensity = 0.08;
    const axialPosM = t * trainSpeedMs;

    if (useCfd) {
      const pts = importedCfdPoints!;
      let p0 = pts[0];
      let p1 = pts[pts.length - 1];
      for (let j = 0; j < pts.length - 1; j++) {
        if (t >= pts[j].timeS && t <= pts[j + 1].timeS) {
          p0 = pts[j];
          p1 = pts[j + 1];
          break;
        }
      }
      const span = Math.max(1e-6, p1.timeS - p0.timeS);
      const w = Math.max(0, Math.min(1, (t - p0.timeS) / span));
      const u = p0.uMs + w * (p1.uMs - p0.uMs);
      const v = p0.vMs + w * (p1.vMs - p0.vMs);
      const vz = p0.wMs + w * (p1.wMs - p0.wMs);
      slipstreamSpeedMs = Math.hypot(u, v, vz);
      effectiveWindMs = slipstreamSpeedMs;
      airflowDirDeg = ((Math.atan2(v, u) * 180) / Math.PI + 360) % 360;
      pressurePulsePa = p0.pressurePa + w * (p1.pressurePa - p0.pressurePa);
      const kTurb = (p0.turbulenceK ?? 0.2) + w * ((p1.turbulenceK ?? 0.2) - (p0.turbulenceK ?? 0.2));
      turbulenceIntensity = effectiveWindMs > 0.2 ? Math.sqrt((2 / 3) * kTurb) / effectiveWindMs : 0.05;
    } else {
      // Head pressure pulse (Gaussian around t = 0) + negative tail suction around t = passageDurationS
      const noseWave = Math.exp(-Math.pow(t / 0.55, 2));
      const tailWave = Math.exp(-Math.pow((t - passageDurationS) / 0.75, 2));
      const pressurePeak =
        0.5 * 1.225 * trainSpeedMs * trainSpeedMs * noseCoeff * lateralDecay * trainConfig.blockageFactor;
      pressurePulsePa = pressurePeak * (noseWave - 0.68 * tailWave);

      // Slipstream velocity along body: rapid rise at head, boundary-layer plateau, wake tail decay
      let bodyEnv = 0;
      if (t >= -0.8 && t <= passageDurationS) {
        const tauNorm = Math.max(0, t / Math.max(0.5, passageDurationS));
        bodyEnv = (1 - Math.exp(-(t + 0.8) / 0.65)) * (0.42 + 0.58 * Math.pow(tauNorm, 0.35));
      } else if (t > passageDurationS) {
        const dtWake = t - passageDurationS;
        bodyEnv = Math.exp(-dtWake / 3.8) * (1.08 - 0.1 * Math.min(1, dtWake / 5));
      }

      slipstreamSpeedMs =
        trainSpeedMs * (0.28 + noseCoeff * 0.45) * lateralDecay * trainConfig.blockageFactor * Math.max(0, bodyEnv);
      effectiveWindMs = Math.hypot(
        slipstreamSpeedMs * 0.94 + trainConfig.ambientWindMs * 0.6,
        slipstreamSpeedMs * 0.34 * noseWave
      );
      turbulenceIntensity = t >= 0 ? 0.14 + 0.12 * tailWave : 0.06;
    }

    const simParams: SimulationParams = {
      wind: {
        speedMs: effectiveWindMs,
        directionDeg: airflowDirDeg,
        turbulenceIntensity,
        autoYawToWind: false,
      },
      atmosphere,
      geometry,
      aero,
      dynamics: { ...dynamics, dtSeconds: 0.01 },
      generator,
    };

    const stepped = stepSimulation(simState, simParams, dt);
    simState = stepped.nextState;
    const tel = stepped.telemetry;

    energyIntegralWs += tel.electricalOutputPowerW * dt;
    peakAirflowMs = Math.max(peakAirflowMs, effectiveWindMs);
    peakPressureAbsPa = Math.max(peakPressureAbsPa, Math.abs(pressurePulsePa));
    peakRotorRpm = Math.max(peakRotorRpm, tel.rpm);
    peakMechanicalPowerW = Math.max(peakMechanicalPowerW, tel.aerodynamicPowerW);
    peakElectricalPowerW = Math.max(peakElectricalPowerW, tel.electricalOutputPowerW);

    samples.push({
      timeS: Number(t.toFixed(2)),
      axialPosM: Number(axialPosM.toFixed(2)),
      slipstreamSpeedMs: Number(slipstreamSpeedMs.toFixed(3)),
      effectiveWindMs: Number(effectiveWindMs.toFixed(3)),
      airflowDirectionDeg: Number(airflowDirDeg.toFixed(1)),
      pressurePulsePa: Number(pressurePulsePa.toFixed(2)),
      turbulenceIntensity: Number(turbulenceIntensity.toFixed(3)),
      rotorRpm: Number(tel.rpm.toFixed(2)),
      omegaRadS: Number(tel.omegaRadS.toFixed(3)),
      aeroTorqueNm: Number(tel.aerodynamicTorqueNm.toFixed(3)),
      genTorqueNm: Number(tel.generatorCounterTorqueNm.toFixed(3)),
      mechanicalPowerW: Number(tel.aerodynamicPowerW.toFixed(2)),
      electricalPowerW: Number(tel.electricalOutputPowerW.toFixed(2)),
      cumulativeEnergyWh: Number((energyIntegralWs / 3600).toFixed(4)),
    });
  }

  const totalWindowS = Math.max(dt, tEnd - tStart);
  const energyPerPassageWh = energyIntegralWs / 3600;
  const avgElectricalPowerW = energyIntegralWs / totalWindowS;
  const dailyEnergyKwh = (energyPerPassageWh * trainConfig.trainsPerDay) / 1000;
  const annualEnergyKwh = dailyEnergyKwh * 365;
  const eventId = `train-evt-${trainConfig.trainSpeedKmh}kmh-${Date.now()}`;

  const configCsv = [
    'id,name,train_type,train_speed_kmh,train_length_m,frontal_area_m2,track_clearance_m,turbine_height_m,blockage_factor,ambient_wind_ms,trains_per_day',
    `${trainConfig.id},"${trainConfig.name}",${trainConfig.trainType},${trainConfig.trainSpeedKmh},${trainConfig.trainLengthM},${trainConfig.trainFrontalAreaM2},${trainConfig.trackClearanceM},${trainConfig.turbineHeightM},${trainConfig.blockageFactor},${trainConfig.ambientWindMs},${trainConfig.trainsPerDay}`,
  ].join('\n');

  const eventsCsv = [
    'event_id,method,peak_airflow_ms,peak_pressure_pa,duration_s,peak_rpm,peak_elec_w,avg_elec_w,energy_per_passage_wh,daily_energy_kwh,clearance_ok',
    `${eventId},${useCfd ? 'openfoam_cfd_import' : 'analytical_transient'},${peakAirflowMs.toFixed(3)},${peakPressureAbsPa.toFixed(2)},${totalWindowS.toFixed(2)},${peakRotorRpm.toFixed(2)},${peakElectricalPowerW.toFixed(2)},${avgElectricalPowerW.toFixed(2)},${energyPerPassageWh.toFixed(4)},${dailyEnergyKwh.toFixed(4)},${tracksideEnvelopeOk && oheElectricalClearanceOk}`,
  ].join('\n');

  const vectorsCsv = [
    'time_s,axial_pos_m,slipstream_ms,effective_wind_ms,direction_deg,pressure_pulse_pa,turbulence_intensity',
    ...samples.map(
      (s) =>
        `${s.timeS},${s.axialPosM},${s.slipstreamSpeedMs},${s.effectiveWindMs},${s.airflowDirectionDeg},${s.pressurePulsePa},${s.turbulenceIntensity}`
    ),
  ].join('\n');

  const rotorCsv = [
    'time_s,rotor_rpm,omega_rads,aero_torque_nm,mechanical_power_w',
    ...samples.map((s) => `${s.timeS},${s.rotorRpm},${s.omegaRadS},${s.aeroTorqueNm},${s.mechanicalPowerW}`),
  ].join('\n');

  const genCsv = [
    'time_s,gen_torque_nm,electrical_power_w,cumulative_energy_wh',
    ...samples.map((s) => `${s.timeS},${s.genTorqueNm},${s.electricalPowerW},${s.cumulativeEnergyWh}`),
  ].join('\n');

  const energyCsv = [
    'event_id,trains_per_day,energy_per_passage_wh,daily_energy_kwh,annual_energy_kwh',
    `${eventId},${trainConfig.trainsPerDay},${energyPerPassageWh.toFixed(4)},${dailyEnergyKwh.toFixed(4)},${annualEnergyKwh.toFixed(2)}`,
  ].join('\n');

  const safetyCsv = [
    'event_id,track_clearance_m,min_required_m,envelope_ok,ohe_ok,peak_pressure_pa,status',
    `${eventId},${trainConfig.trackClearanceM},${minDynamicClearanceM},${tracksideEnvelopeOk},${oheElectricalClearanceOk},${peakPressureAbsPa.toFixed(2)},${
      tracksideEnvelopeOk && oheElectricalClearanceOk ? 'SAFE_PROTECTED_TRACKSIDE' : 'CLEARANCE_VIOLATION'
    }`,
  ].join('\n');

  return {
    eventId,
    simulationMethod: useCfd ? 'openfoam_cfd_import' : 'analytical_transient',
    config: trainConfig,
    safetyCheck: {
      minDynamicClearanceM,
      oheElectricalClearanceOk,
      tracksideEnvelopeOk,
      status:
        tracksideEnvelopeOk && oheElectricalClearanceOk
          ? 'SAFE_PROTECTED_TRACKSIDE'
          : 'CLEARANCE_VIOLATION',
      note:
        tracksideEnvelopeOk && oheElectricalClearanceOk
          ? `Turbine placed outside ${minDynamicClearanceM} m railway dynamic clearance & OHE zone (${trainConfig.trackClearanceM.toFixed(2)} m lateral offset).`
          : `WARNING: Clearances violate protected trackside minimum envelope (${minDynamicClearanceM} m horizontal).`,
    },
    peakAirflowMs: Number(peakAirflowMs.toFixed(3)),
    peakPressurePa: Number(peakPressureAbsPa.toFixed(2)),
    eventDurationS: Number(totalWindowS.toFixed(2)),
    peakRotorRpm: Number(peakRotorRpm.toFixed(2)),
    peakMechanicalPowerW: Number(peakMechanicalPowerW.toFixed(2)),
    peakElectricalPowerW: Number(peakElectricalPowerW.toFixed(2)),
    avgElectricalPowerW: Number(avgElectricalPowerW.toFixed(2)),
    energyPerPassageWh: Number(energyPerPassageWh.toFixed(4)),
    dailyEnergyKwh: Number(dailyEnergyKwh.toFixed(4)),
    annualEnergyKwh: Number(annualEnergyKwh.toFixed(2)),
    samples,
    csvExports: {
      'train_configuration.csv': configCsv,
      'train_airflow_events.csv': eventsCsv,
      'train_airflow_vectors.csv': vectorsCsv,
      'train_rotor_response.csv': rotorCsv,
      'train_generator_output.csv': genCsv,
      'train_energy_events.csv': energyCsv,
      'train_safety_scenarios.csv': safetyCsv,
    },
  };
}
