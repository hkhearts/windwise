import { create } from 'zustand';
import type {
  AeroConfig,
  AtmosphereConfig,
  AtmospherePreset,
  AxisName,
  CalibrationMeasurement,
  CameraPreset,
  DynamicsConfig,
  GeneratorConfig,
  GeometryConfig,
  GLBComponentRole,
  GLBModelReport,
  LightingSettings,
  PrimaryVisualizationMode,
  SavedScenario,
  SelectableComponentMeta,
  SimulationStatus,
  SimulationTelemetry,
  TimeSeriesPoint,
  VisualizationFlags,
  WindConfig,
} from '../types/simulation';
import { ATMOSPHERE_PRESETS, pressureFromAltitude } from '../physics/atmosphere';
import {
  stepSimulation,
  type IntegratorState,
  type SimulationParams,
} from '../physics/simulationStep';

const MAX_HISTORY_POINTS = 900; // e.g. 90 seconds at 10 Hz sampling
const STORAGE_KEY_CALIBRATION = 'awt_calibration_measurements_v1';
const STORAGE_KEY_SCENARIOS = 'awt_saved_scenarios_v1';

function loadLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveLocalJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

export const DEFAULT_WIND: WindConfig = {
  speedMs: 8.5,
  directionDeg: 0,
  turbulenceIntensity: 0.04,
  autoYawToWind: false,
};

export const DEFAULT_ATMOSPHERE: AtmosphereConfig = {
  preset: 'isa_sea_level',
  temperatureC: 15,
  pressurePa: 101325,
  altitudeM: 0,
  manualDensityOverride: false,
  manualDensityKgM3: 1.225,
};

export const DEFAULT_GEOMETRY: GeometryConfig = {
  scalePreset: 'full_scale_liam_f1',
  rotorDiameterM: 1.5,
  activeLengthM: 1.11, // Preserves exact GLB aspect ratio 0.1477 / 0.1990 = 0.742
  bladeCount: 3,
  spiralPitchAngleDeg: 22,
  sweptAreaMode: 'circular_axial',
  diameterSource: 'preset_scaled',
  lengthSource: 'preset_scaled',
  axisOverride: 'x',
};

export const DEFAULT_AERO: AeroConfig = {
  modelMode: 'hybrid',
  clMax: 1.05,
  cdDrag: 1.18,
  cdMin: 0.055,
  stallAngleDeg: 18,
  hybridLiftWeight: 0.62,
  optimalTsr: 1.45,
  maxCpCap: 0.32, // Realistic upper bound for conical Archimedean spiral rotor (< Betz 0.593)
};

export const DEFAULT_DYNAMICS: DynamicsConfig = {
  rotorInertiaKgM2: 0.85,
  bearingFrictionNm: 0.14,
  viscousDampingNms: 0.045,
  dtSeconds: 0.01,
  speedMultiplier: 1.0,
};

export const DEFAULT_GENERATOR: GeneratorConfig = {
  ratedPowerW: 4500,
  ratedRpm: 450,
  peakEfficiency: 0.86,
  mechanicalDriveEfficiency: 0.94,
  polePairs: 6,
  keVoltPerRadS: 3.1,
  windingResistanceOhm: 0.75,
  loadType: 'resistive',
  loadResistanceOhm: 4.5,
  batteryVoltageV: 24,
  batteryCapacityWh: 1200,
};

export const DEFAULT_VISUALIZATIONS: VisualizationFlags = {
  primaryMode: 'normal',
  componentLabels: false,
  generatorEnergyFlow: true,
  flowAnimationSpeed: 1.0,
  normalShowAirflow: true,
  normalAirflowOpacity: 0.65,
  thermalScenarioBoostC: 12,
  forceShowWindDir: true,
  forceShowRotationDir: true,
  forceShowLift: true,
  forceShowDrag: true,
  forceShowTangential: true,
  forceShowRadial: false,
  forceShowResultant: true,
  forceShowTorqueDir: true,
  forceArrowScale: 1.0,
  forceArrowThickness: 1.0,
  lighting: {
    sunAzimuthDeg: 215,
    sunElevationDeg: 22, // Positioned cleanly in frame for Lighting Mode sun orb inspection
    shadowsEnabled: true,
    sunIntensity: 1.85,
  },
};

const INITIAL_INTEGRATOR: IntegratorState = {
  simTimeS: 0,
  rotorAngleRad: 0,
  omegaRadS: 0,
  accumulatedEnergyWh: 0,
  batterySocPct: 45,
  generatorTempC: 15,
  bearingTempC: 15,
};

function computeInitialTelemetry(): SimulationTelemetry {
  return stepSimulation(
    INITIAL_INTEGRATOR,
    {
      wind: DEFAULT_WIND,
      atmosphere: DEFAULT_ATMOSPHERE,
      geometry: DEFAULT_GEOMETRY,
      aero: DEFAULT_AERO,
      dynamics: DEFAULT_DYNAMICS,
      generator: DEFAULT_GENERATOR,
    },
    0.001
  ).telemetry;
}

export interface SimulationStore {
  status: SimulationStatus;
  wind: WindConfig;
  atmosphere: AtmosphereConfig;
  geometry: GeometryConfig;
  aero: AeroConfig;
  dynamics: DynamicsConfig;
  generator: GeneratorConfig;
  visualizations: VisualizationFlags;

  integratorState: IntegratorState;
  telemetry: SimulationTelemetry;
  history: TimeSeriesPoint[];
  lastSampleSimTimeS: number;
  historyTimeWindowS: number;
  chartsPaused: boolean;

  glbReport: GLBModelReport | null;
  glbLoadError: string | null;
  selectedComponentId: string | null;
  selectedComponentMeta: SelectableComponentMeta | null;

  cameraPreset: CameraPreset;
  cameraRequestNonce: number;

  calibrations: CalibrationMeasurement[];
  scenarios: SavedScenario[];

  // Actions
  setStatus: (status: SimulationStatus) => void;
  togglePauseResume: () => void;
  stopSimulation: () => void;
  resetSimulation: () => void;
  restartSimulation: () => void;

  setWind: (patch: Partial<WindConfig>) => void;
  setAtmosphere: (patch: Partial<AtmosphereConfig>) => void;
  applyAtmospherePreset: (preset: Exclude<AtmospherePreset, 'custom'>) => void;
  setGeometry: (patch: Partial<GeometryConfig>) => void;
  applyScalePreset: (preset: 'glb_native' | 'full_scale_liam_f1') => void;
  setAero: (patch: Partial<AeroConfig>) => void;
  setDynamics: (patch: Partial<DynamicsConfig>) => void;
  setGenerator: (patch: Partial<GeneratorConfig>) => void;
  setPrimaryMode: (mode: PrimaryVisualizationMode) => void;
  setVisualization: (patch: Partial<VisualizationFlags>) => void;
  setLighting: (patch: Partial<LightingSettings>) => void;
  restoreNormalMode: () => void;

  advancePhysics: (realDtSeconds: number) => void;
  setGlbReport: (report: GLBModelReport | null, error?: string | null) => void;
  updateComponentRole: (componentId: string, role: GLBComponentRole) => void;
  setSelectedComponent: (id: string | null, meta?: SelectableComponentMeta | null) => void;
  requestCameraPreset: (preset: CameraPreset) => void;

  setChartsPaused: (paused: boolean) => void;
  setHistoryTimeWindowS: (seconds: number) => void;
  clearHistory: () => void;

  addCalibration: (entry: CalibrationMeasurement) => void;
  removeCalibration: (id: string) => void;
  resetAeroCalibrationDefaults: () => void;

  saveCurrentScenario: (name: string, notes?: string) => void;
  removeScenario: (id: string) => void;
}

export const useSimulationStore = create<SimulationStore>((set, get) => ({
  status: 'running',
  wind: DEFAULT_WIND,
  atmosphere: DEFAULT_ATMOSPHERE,
  geometry: DEFAULT_GEOMETRY,
  aero: DEFAULT_AERO,
  dynamics: DEFAULT_DYNAMICS,
  generator: DEFAULT_GENERATOR,
  visualizations: DEFAULT_VISUALIZATIONS,

  integratorState: INITIAL_INTEGRATOR,
  telemetry: computeInitialTelemetry(),
  history: [],
  lastSampleSimTimeS: -1,
  historyTimeWindowS: 60,
  chartsPaused: false,

  glbReport: null,
  glbLoadError: null,
  selectedComponentId: null,
  selectedComponentMeta: null,

  cameraPreset: 'isometric',
  cameraRequestNonce: 0,

  calibrations: loadLocalJson<CalibrationMeasurement[]>(STORAGE_KEY_CALIBRATION, []),
  scenarios: loadLocalJson<SavedScenario[]>(STORAGE_KEY_SCENARIOS, []),

  setStatus: (status) => set({ status }),

  togglePauseResume: () =>
    set((s) => ({
      status: s.status === 'running' ? 'paused' : 'running',
    })),

  stopSimulation: () =>
    set((s) => {
      const stoppedState: IntegratorState = {
        ...s.integratorState,
        omegaRadS: 0,
      };
      const params: SimulationParams = {
        wind: { ...s.wind, speedMs: 0 },
        atmosphere: s.atmosphere,
        geometry: s.geometry,
        aero: s.aero,
        dynamics: s.dynamics,
        generator: s.generator,
      };
      const { telemetry } = stepSimulation(stoppedState, params, 0.001);
      return {
        status: 'stopped',
        integratorState: stoppedState,
        telemetry,
      };
    }),

  resetSimulation: () =>
    set((s) => {
      const resetState: IntegratorState = {
        ...INITIAL_INTEGRATOR,
        generatorTempC: s.atmosphere.temperatureC,
        bearingTempC: s.atmosphere.temperatureC,
      };
      const params: SimulationParams = {
        wind: s.wind,
        atmosphere: s.atmosphere,
        geometry: s.geometry,
        aero: s.aero,
        dynamics: s.dynamics,
        generator: s.generator,
      };
      const { telemetry } = stepSimulation(resetState, params, 0.001);
      return {
        integratorState: resetState,
        telemetry,
        history: [],
        lastSampleSimTimeS: -1,
      };
    }),

  restartSimulation: () => {
    get().resetSimulation();
    set({ status: 'running' });
  },

  setWind: (patch) =>
    set((s) => ({
      wind: { ...s.wind, ...patch },
    })),

  setAtmosphere: (patch) =>
    set((s) => {
      const next = { ...s.atmosphere, ...patch };
      if (patch.altitudeM !== undefined && patch.pressurePa === undefined) {
        next.pressurePa = Math.round(pressureFromAltitude(patch.altitudeM));
      }
      if (!patch.preset) next.preset = 'custom';
      return { atmosphere: next };
    }),

  applyAtmospherePreset: (preset) =>
    set((s) => {
      const p = ATMOSPHERE_PRESETS[preset];
      return {
        atmosphere: {
          ...s.atmosphere,
          preset,
          temperatureC: p.temperatureC,
          pressurePa: p.pressurePa,
          altitudeM: p.altitudeM,
          manualDensityOverride: false,
        },
      };
    }),

  setGeometry: (patch) =>
    set((s) => ({
      geometry: { ...s.geometry, ...patch },
    })),

  applyScalePreset: (preset) =>
    set((s) => {
      const report = s.glbReport;
      if (preset === 'glb_native') {
        const d = report?.estimatedRotorDiameterRaw ?? 0.199;
        const len = report?.estimatedRotorLengthRaw ?? 0.1477;
        return {
          geometry: {
            ...s.geometry,
            scalePreset: 'glb_native',
            rotorDiameterM: Number(d.toFixed(4)),
            activeLengthM: Number(len.toFixed(4)),
            diameterSource: report ? 'glb_geometry' : 'preset_scaled',
            lengthSource: report ? 'glb_geometry' : 'preset_scaled',
          },
          dynamics: {
            ...s.dynamics,
            rotorInertiaKgM2: 0.0025,
            bearingFrictionNm: 0.0015,
            viscousDampingNms: 0.0002,
          },
          generator: {
            ...s.generator,
            ratedPowerW: 40,
            ratedRpm: 1800,
            keVoltPerRadS: 0.08,
            loadResistanceOhm: 6.0,
          },
        };
      }
      // Full-scale Liam F1 Urban Archimedes Turbine (1.50 m) preserving GLB aspect ratio
      const aspect =
        report && report.estimatedRotorDiameterRaw > 0
          ? report.estimatedRotorLengthRaw / report.estimatedRotorDiameterRaw
          : 0.742;
      return {
        geometry: {
          ...s.geometry,
          scalePreset: 'full_scale_liam_f1',
          rotorDiameterM: 1.5,
          activeLengthM: Number((1.5 * aspect).toFixed(3)),
          diameterSource: 'preset_scaled',
          lengthSource: 'preset_scaled',
        },
        dynamics: { ...DEFAULT_DYNAMICS },
        generator: { ...DEFAULT_GENERATOR },
      };
    }),

  setAero: (patch) => set((s) => ({ aero: { ...s.aero, ...patch } })),
  setDynamics: (patch) => set((s) => ({ dynamics: { ...s.dynamics, ...patch } })),
  setGenerator: (patch) => set((s) => ({ generator: { ...s.generator, ...patch } })),

  setPrimaryMode: (primaryMode) =>
    set((s) => ({ visualizations: { ...s.visualizations, primaryMode } })),

  setVisualization: (patch) =>
    set((s) => ({ visualizations: { ...s.visualizations, ...patch } })),

  setLighting: (patch) =>
    set((s) => ({
      visualizations: {
        ...s.visualizations,
        lighting: { ...s.visualizations.lighting, ...patch },
      },
    })),

  restoreNormalMode: () =>
    set((s) => ({
      visualizations: {
        ...s.visualizations,
        primaryMode: 'normal',
      },
    })),

  advancePhysics: (realDtSeconds) => {
    const s = get();
    if (s.status !== 'running' && s.status !== 'calibration') return;

    const clampedRealDt = Math.min(0.05, Math.max(0.001, realDtSeconds));
    const simDt = clampedRealDt * s.dynamics.speedMultiplier;

    const params: SimulationParams = {
      wind: s.wind,
      atmosphere: s.atmosphere,
      geometry: s.geometry,
      aero: s.aero,
      dynamics: s.dynamics,
      generator: s.generator,
    };

    const { nextState, telemetry } = stepSimulation(s.integratorState, params, simDt);

    // Sample time-series at 10 Hz simulation time (or every 0.1s)
    let nextHistory = s.history;
    let nextSampleTime = s.lastSampleSimTimeS;

    if (!s.chartsPaused && (s.lastSampleSimTimeS < 0 || nextState.simTimeS - s.lastSampleSimTimeS >= 0.1)) {
      const point: TimeSeriesPoint = {
        timeS: Number(nextState.simTimeS.toFixed(2)),
        windSpeedMs: Number(s.wind.speedMs.toFixed(2)),
        rpm: Number(telemetry.rpm.toFixed(2)),
        aeroTorqueNm: Number(telemetry.aerodynamicTorqueNm.toFixed(3)),
        genTorqueNm: Number(telemetry.generatorCounterTorqueNm.toFixed(3)),
        mechPowerW: Number(telemetry.shaftPowerW.toFixed(2)),
        elecPowerW: Number(telemetry.electricalOutputPowerW.toFixed(2)),
        cp: Number(telemetry.cp.toFixed(4)),
        energyWh: Number(telemetry.accumulatedEnergyWh.toFixed(4)),
      };
      nextHistory =
        s.history.length >= MAX_HISTORY_POINTS
          ? [...s.history.slice(s.history.length - MAX_HISTORY_POINTS + 1), point]
          : [...s.history, point];
      nextSampleTime = nextState.simTimeS;
    }

    set({
      integratorState: nextState,
      telemetry,
      history: nextHistory,
      lastSampleSimTimeS: nextSampleTime,
    });
  },

  setGlbReport: (report, error = null) =>
    set((s) => {
      if (!report) {
        return { glbReport: null, glbLoadError: error };
      }
      const nextGeometry: GeometryConfig = {
        ...s.geometry,
        bladeCount: report.estimatedBladeCount || 3,
        axisOverride: report.detectedAxis as AxisName,
      };
      if (s.geometry.scalePreset === 'glb_native') {
        nextGeometry.rotorDiameterM = report.estimatedRotorDiameterRaw;
        nextGeometry.activeLengthM = report.estimatedRotorLengthRaw;
        nextGeometry.diameterSource = 'glb_geometry';
        nextGeometry.lengthSource = 'glb_geometry';
      } else {
        const aspect =
          report.estimatedRotorDiameterRaw > 0
            ? report.estimatedRotorLengthRaw / report.estimatedRotorDiameterRaw
            : 0.742;
        nextGeometry.activeLengthM = Number((nextGeometry.rotorDiameterM * aspect).toFixed(3));
      }
      return {
        glbReport: report,
        glbLoadError: error,
        geometry: nextGeometry,
      };
    }),

  updateComponentRole: (componentId, role) =>
    set((s) => {
      if (!s.glbReport) return {};
      const updatedComponents = s.glbReport.components.map((c) =>
        c.id === componentId ? { ...c, role, confidence: 'configurable' as const } : c
      );
      return {
        glbReport: {
          ...s.glbReport,
          components: updatedComponents,
        },
      };
    }),

  setSelectedComponent: (id, meta = null) =>
    set({ selectedComponentId: id, selectedComponentMeta: meta }),

  requestCameraPreset: (preset) =>
    set((s) => ({
      cameraPreset: preset,
      cameraRequestNonce: s.cameraRequestNonce + 1,
    })),

  setChartsPaused: (paused) => set({ chartsPaused: paused }),
  setHistoryTimeWindowS: (seconds) => set({ historyTimeWindowS: seconds }),
  clearHistory: () => set({ history: [], lastSampleSimTimeS: -1 }),

  addCalibration: (entry) =>
    set((s) => {
      const next = [...s.calibrations, entry];
      saveLocalJson(STORAGE_KEY_CALIBRATION, next);
      return { calibrations: next };
    }),

  removeCalibration: (id) =>
    set((s) => {
      const next = s.calibrations.filter((c) => c.id !== id);
      saveLocalJson(STORAGE_KEY_CALIBRATION, next);
      return { calibrations: next };
    }),

  resetAeroCalibrationDefaults: () =>
    set({
      aero: { ...DEFAULT_AERO },
      dynamics: { ...DEFAULT_DYNAMICS },
      generator: { ...DEFAULT_GENERATOR },
    }),

  saveCurrentScenario: (name, notes = '') =>
    set((s) => {
      const record: SavedScenario = {
        id: `scen_${Date.now()}`,
        name: name.trim() || `Scenario @ ${s.wind.speedMs.toFixed(1)} m/s`,
        createdAt: new Date().toISOString(),
        windSpeedMs: s.wind.speedMs,
        windDirectionDeg: s.wind.directionDeg,
        aeroMode: s.aero.modelMode,
        rotorDiameterM: s.geometry.rotorDiameterM,
        airDensityKgM3: s.telemetry.airDensityKgM3,
        steadyRpm: s.telemetry.rpm,
        steadyTsr: s.telemetry.tsr,
        steadyCp: s.telemetry.cp,
        aeroTorqueNm: s.telemetry.aerodynamicTorqueNm,
        mechPowerW: s.telemetry.shaftPowerW,
        elecPowerW: s.telemetry.electricalOutputPowerW,
        notes,
      };
      const next = [record, ...s.scenarios];
      saveLocalJson(STORAGE_KEY_SCENARIOS, next);
      return { scenarios: next };
    }),

  removeScenario: (id) =>
    set((s) => {
      const next = s.scenarios.filter((sc) => sc.id !== id);
      saveLocalJson(STORAGE_KEY_SCENARIOS, next);
      return { scenarios: next };
    }),
}));
