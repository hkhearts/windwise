import { create } from 'zustand';
import type { StoredLocation } from '../../server/appStore';
import {
  generateSyntheticWindBundle,
  type GeneratedSyntheticBundle,
  type SyntheticGeneratorConfig,
} from '../core/syntheticGenerator';
import {
  processRawWindSeries,
  type ProcessedWindRecord,
  type ProcessingSummary,
  type WindProcessingConfig,
} from '../core/windPipeline';
import {
  trainModelAWindForecast,
  trainModelBTurbinePerformance,
  trainModelCEnergyPrediction,
  type ModelAArchitecture,
  type TrainedModelArtifact,
} from '../core/aiLab';
import {
  DEFAULT_TRAIN_CONFIG,
  parseOpenFoamProbeCsv,
  simulateTrainAirflowEvent,
  type ImportedCfdPoint,
  type TrainAirflowEventResult,
  type TrainTracksideConfig,
} from '../core/trainAirflowEngine';
import {
  runStructuralAnalysis,
  type StructuralAnalysisResult,
  type StructuralInstallationMode,
} from '../core/structuralEngine';
import { useSimulationStore } from './useSimulationStore';
import { useEngineeringStore } from './useEngineeringStore';

export type MainPageId =
  | 'overview'
  | 'location'
  | 'wind_data'
  | 'synthetic'
  | 'ai_lab'
  | 'digital_twin'
  | 'railway'
  | 'energy_analytics'
  | 'engineering_viz'
  | 'validation'
  | 'settings';

export type EngVizCategory =
  | 'load_vectors'
  | 'stress_distribution'
  | 'deformation'
  | 'buckling'
  | 'modal_vibration'
  | 'fatigue'
  | 'foundation'
  | 'aerodynamic_train'
  | 'energy_conversion'
  | 'wind_vs_railway';

export interface PlaybackState {
  source: 'none' | 'wind_synthetic' | 'wind_historical' | 'train_event';
  isPlaying: boolean;
  cursorIndex: number;
  speedMultiplier: number;
}

const DEFAULT_LOCATIONS: StoredLocation[] = [
  {
    id: 'loc-rajapalayam-default',
    name: 'Rajapalayam (Primary Site)',
    region: 'Tamil Nadu',
    country: 'India',
    latitude: 9.46,
    longitude: 77.52,
    elevationM: 181,
    terrainCategory: 'open_rural',
    roughnessZ0M: 0.05,
    windShearAlpha: 0.143,
    notes:
      'Primary AEROSPIRA research site. Town-level reference (9.46° N, 77.52° E); refine coordinates on map.',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

const INITIAL_SYNTH_CONFIG: SyntheticGeneratorConfig = {
  locationName: 'Rajapalayam (Primary Site)',
  latitude: 9.46,
  longitude: 77.52,
  startDateIso: '2027-01-01',
  endDateIso: '2027-12-31',
  intervalMinutes: 60,
  refHeightM: 50,
  estimatedHeightM: 7.62,
  weibullK: 2.08,
  weibullC: 4.08 / 0.886, // Anchored to 4.08 m/s regional screening reference at 50 m
  autocorrelationRho: 0.84,
  directionalPersistence: 0.82,
  seasonalAmplitude: 0.28,
  gustFactorMean: 1.28,
  extremeStressEventsCount: 6,
  seed: 2027,
  dominantDirectionDeg: 245,
  baseTempC: 28.5,
  basePressureHpa: 992,
};

const INITIAL_PROC_CONFIG: WindProcessingConfig = {
  targetHeightM: 7.62, // 25 ft preliminary design input
  profileModel: 'power_law',
  windShearAlpha: 0.143,
  roughnessZ0M: 0.05,
  siteAdjustmentFactor: 1.0,
  defaultTempC: 28.5,
  defaultPressureHpa: 992,
  defaultHumidityPct: 62,
};

const INITIAL_BUNDLE = generateSyntheticWindBundle({ config: INITIAL_SYNTH_CONFIG });

function computeInitialStructural(mode: StructuralInstallationMode, windMs: number, torqueNm: number, rpm: number, simId: string): StructuralAnalysisResult {
  const sim = useSimulationStore.getState();
  const eng = useEngineeringStore.getState();
  const activeDesign = eng.designs[eng.activeDesignId];
  const isLarge = activeDesign.ratedPowerW > 6000;
  return runStructuralAnalysis({
    installationMode: mode,
    sourceSimulationId: simId,
    datasetId: INITIAL_BUNDLE.datasetId,
    configurationLabel: `${activeDesign.label} (${mode === 'natural_wind' ? 'Mast 25 ft' : 'Protected Trackside'})`,
    rotorDiameterM: sim.geometry.rotorDiameterM,
    rotorHeightM: sim.geometry.activeLengthM,
    towerHeightM: mode === 'railway_trackside' ? DEFAULT_TRAIN_CONFIG.turbineHeightM : activeDesign.installationHeightFt * 0.3048,
    shaftDiameterMm: activeDesign.shaftDiameterMm,
    mastOuterDiaMm: isLarge ? 219 : 168,
    mastWallMm: isLarge ? 10 : 8,
    windSpeedMs: windMs,
    peakPressurePa: 0.5 * 1.225 * windMs * windMs * 1.15,
    rotorRpm: rpm,
    aeroTorqueNm: torqueNm,
    trackClearanceM: DEFAULT_TRAIN_CONFIG.trackClearanceM,
    trainSpeedKmh: DEFAULT_TRAIN_CONFIG.trainSpeedKmh,
    foundationWidthM: isLarge ? 2.4 : 1.8,
    foundationDepthM: isLarge ? 1.5 : 1.2,
    materialId: 'structural_steel_e250',
  });
}

const INITIAL_TRAIN_EVENT = (() => {
  const sim = useSimulationStore.getState();
  return simulateTrainAirflowEvent({
    trainConfig: DEFAULT_TRAIN_CONFIG,
    geometry: sim.geometry,
    aero: sim.aero,
    atmosphere: sim.atmosphere,
    dynamics: sim.dynamics,
    generator: sim.generator,
  });
})();

const INITIAL_STRUCT_NATURAL = computeInitialStructural('natural_wind', 12.5, 48, 135, 'sim-wind-init');
const INITIAL_STRUCT_RAIL = computeInitialStructural(
  'railway_trackside',
  INITIAL_TRAIN_EVENT.peakAirflowMs,
  Math.max(...INITIAL_TRAIN_EVENT.samples.map((s) => s.aeroTorqueNm), 20),
  INITIAL_TRAIN_EVENT.peakRotorRpm,
  INITIAL_TRAIN_EVENT.eventId
);

export interface PlatformStoreState {
  activePage: MainPageId;
  setActivePage: (page: MainPageId) => void;

  backendHealth: Record<string, unknown> | null;
  fetchBackendHealth: () => Promise<void>;

  locations: StoredLocation[];
  activeLocation: StoredLocation;
  selectLocation: (loc: StoredLocation) => void;
  addAndActivateLocation: (loc: Omit<StoredLocation, 'id' | 'createdAt'> & { id?: string }) => Promise<void>;

  // Workflow status
  workflowBusy: boolean;
  workflowMessage: string;
  runFullLocationWorkflow: (loc: StoredLocation) => Promise<void>;

  // Wind Data Laboratory
  nasaStatus: 'idle' | 'loading' | 'connected' | 'error';
  nasaMessage: string;
  nasaEndpoint: string;
  nasaRecords: ProcessedWindRecord[];
  nasaSummary: ProcessingSummary | null;

  era5Status: 'idle' | 'loading' | 'connected' | 'error';
  era5Message: string;
  era5Records: ProcessedWindRecord[];
  era5Summary: ProcessingSummary | null;

  niweUploadedRecords: ProcessedWindRecord[];
  niweSummary: ProcessingSummary | null;

  processingConfig: WindProcessingConfig;
  setProcessingConfig: (patch: Partial<WindProcessingConfig>) => void;
  fetchNasaPowerForLocation: (startDate: string, endDate: string) => Promise<void>;
  fetchEra5ForLocation: (startDate: string, endDate: string) => Promise<void>;
  ingestNiweOrSiteCsv: (records: Array<{ timestamp: string; windSpeedMs: number; windDirectionDeg: number; temperatureC?: number; pressureHpa?: number; refHeightM: number }>, label: string) => void;

  // Synthetic Generator
  syntheticConfig: SyntheticGeneratorConfig;
  setSyntheticConfig: (patch: Partial<SyntheticGeneratorConfig>) => void;
  generatedBundle: GeneratedSyntheticBundle;
  regenerateSyntheticData: () => Promise<void>;

  // AI Training Lab
  trainedModels: TrainedModelArtifact[];
  aiBusy: boolean;
  trainModelA: (arch: ModelAArchitecture) => Promise<TrainedModelArtifact>;
  trainModelB: () => Promise<TrainedModelArtifact>;
  trainModelC: () => Promise<TrainedModelArtifact>;
  importModelArtifactJson: (jsonText: string) => { ok: boolean; message: string };

  // Railway Airflow Research
  trainConfig: TrainTracksideConfig;
  setTrainConfig: (patch: Partial<TrainTracksideConfig>) => void;
  importedCfdPoints: ImportedCfdPoint[];
  importOpenFoamCsv: (csvText: string) => { ok: boolean; count: number };
  clearImportedCfd: () => void;
  lastTrainEvent: TrainAirflowEventResult;
  trainEventHistory: TrainAirflowEventResult[];
  runTrainAirflowSimulation: () => Promise<TrainAirflowEventResult>;

  // Structural & Engineering Visualizations
  structuralNatural: StructuralAnalysisResult;
  structuralRail: StructuralAnalysisResult;
  activeEngVizCategory: EngVizCategory;
  setActiveEngVizCategory: (c: EngVizCategory) => void;
  deformScaleFactor: number;
  setDeformScaleFactor: (f: number) => void;
  vizInstallMode: StructuralInstallationMode;
  setVizInstallMode: (m: StructuralInstallationMode) => void;
  recomputeStructuralFromActiveTwin: () => Promise<void>;

  // Time-series playback on Turbine Digital Twin
  playback: PlaybackState;
  setPlayback: (patch: Partial<PlaybackState>) => void;
  stepPlaybackTick: () => void;
}

export const usePlatformStore = create<PlatformStoreState>((set, get) => ({
  activePage: 'overview',
  setActivePage: (activePage) => set({ activePage }),

  backendHealth: null,
  fetchBackendHealth: async () => {
    try {
      const res = await fetch('/api/health');
      if (res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        set({ backendHealth: data });
      }
    } catch {
      // Ignore offline check
    }
  },

  locations: DEFAULT_LOCATIONS,
  activeLocation: DEFAULT_LOCATIONS[0],
  selectLocation: (loc) => {
    useEngineeringStore.getState().updateSite({
      locationName: loc.name,
      latitudeDeg: loc.latitude,
      longitudeDeg: loc.longitude,
      altitudeM: loc.elevationM,
      terrainCategory: loc.terrainCategory,
      surfaceRoughnessZ0M: loc.roughnessZ0M,
      windShearAlpha: loc.windShearAlpha,
    });
    useSimulationStore.getState().setAtmosphere({ altitudeM: loc.elevationM });
    set((s) => ({
      activeLocation: loc,
      syntheticConfig: {
        ...s.syntheticConfig,
        locationName: loc.name,
        latitude: loc.latitude,
        longitude: loc.longitude,
      },
      processingConfig: {
        ...s.processingConfig,
        windShearAlpha: loc.windShearAlpha,
        roughnessZ0M: loc.roughnessZ0M,
      },
    }));
  },

  addAndActivateLocation: async (locInput) => {
    let saved: StoredLocation = {
      ...locInput,
      id: locInput.id || `loc-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    try {
      const res = await fetch('/api/locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(saved),
      });
      if (res.ok) {
        const json = (await res.json()) as { location: StoredLocation; locations: StoredLocation[] };
        saved = json.location;
        set({ locations: json.locations });
      } else {
        set((s) => ({ locations: [saved, ...s.locations.filter((l) => l.id !== saved.id)] }));
      }
    } catch {
      set((s) => ({ locations: [saved, ...s.locations.filter((l) => l.id !== saved.id)] }));
    }
    get().selectLocation(saved);
  },

  workflowBusy: false,
  workflowMessage: '',
  runFullLocationWorkflow: async (loc) => {
    set({ workflowBusy: true, workflowMessage: `Saving ${loc.name} & querying NASA POWER...` });
    await get().addAndActivateLocation(loc);
    const end = new Date(Date.now() - 5 * 86400_000);
    const start = new Date(end.getTime() - 30 * 86400_000);
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    await get().fetchNasaPowerForLocation(fmt(start), fmt(end));
    set({ workflowMessage: 'Generating location-calibrated chronological synthetic dataset...' });
    await get().regenerateSyntheticData();
    set({
      workflowBusy: false,
      workflowMessage: `Completed workflow for ${loc.name}: coordinates saved, historical series processed, synthetic dataset & AI training inputs updated.`,
    });
  },

  nasaStatus: 'idle',
  nasaMessage: 'Click Fetch NASA POWER to pull real hourly meteorological observations.',
  nasaEndpoint: 'https://power.larc.nasa.gov/api/temporal/hourly/point',
  nasaRecords: [],
  nasaSummary: null,

  era5Status: 'idle',
  era5Message: 'Click Fetch ERA5 Reanalysis to cross-check U/V wind vectors & pressure.',
  era5Records: [],
  era5Summary: null,

  niweUploadedRecords: [],
  niweSummary: null,

  processingConfig: INITIAL_PROC_CONFIG,
  setProcessingConfig: (patch) => {
    const nextCfg = { ...get().processingConfig, ...patch };
    set({ processingConfig: nextCfg });
    const loc = get().activeLocation;
    if (get().nasaRecords.length > 0) {
      const re = processRawWindSeries({
        raw: get().nasaRecords.map((r) => ({
          timestampUtc: r.timestampUtc,
          windSpeedMs: r.windSpeedOrigMs,
          windDirectionDeg: r.windDirectionDeg,
          temperatureC: r.temperatureC,
          pressureHpa: r.pressureHpa,
          humidityPct: r.humidityPct,
          refHeightM: r.refHeightM,
        })),
        latitude: loc.latitude,
        longitude: loc.longitude,
        dataSource: 'NASA POWER Hourly API',
        datasetId: get().nasaSummary?.datasetId ?? 'nasa-power',
        dataType: 'MEASURED_OR_REANALYSIS',
        config: nextCfg,
      });
      set({ nasaRecords: re.records, nasaSummary: re.summary });
    }
  },

  fetchNasaPowerForLocation: async (startDate, endDate) => {
    const loc = get().activeLocation;
    set({ nasaStatus: 'loading', nasaMessage: `Querying NASA POWER for ${loc.latitude.toFixed(3)}°, ${loc.longitude.toFixed(3)}°...` });
    try {
      const res = await fetch(
        `/api/wind/nasa-power?lat=${loc.latitude}&lon=${loc.longitude}&start=${startDate.replace(/-/g, '')}&end=${endDate.replace(/-/g, '')}`
      );
      const data = (await res.json()) as {
        status: 'connected' | 'error';
        endpoint: string;
        errorMessage?: string;
        records: Array<{
          timestampUtc: string;
          windSpeed10mMs: number | null;
          windSpeed50mMs: number | null;
          windDirection50mDeg: number | null;
          windDirection10mDeg: number | null;
          temperature2mC: number | null;
          pressureHpa: number | null;
          humidityPct: number | null;
          qualityFlag: 'VALID' | 'MISSING' | 'OUTLIER';
        }>;
      };
      if (!res.ok || data.status !== 'connected') {
        set({
          nasaStatus: 'error',
          nasaEndpoint: data.endpoint || get().nasaEndpoint,
          nasaMessage: data.errorMessage || `NASA POWER request failed (${res.status})`,
        });
        return;
      }

      const datasetId = `nasa-${loc.latitude.toFixed(2)}-${startDate}-${endDate}`;
      const processed = processRawWindSeries({
        raw: data.records.map((r) => ({
          timestampUtc: r.timestampUtc,
          windSpeedMs: r.windSpeed50mMs ?? r.windSpeed10mMs,
          windDirectionDeg: r.windDirection50mDeg ?? r.windDirection10mDeg,
          temperatureC: r.temperature2mC,
          pressureHpa: r.pressureHpa,
          humidityPct: r.humidityPct,
          refHeightM: r.windSpeed50mMs !== null ? 50 : 10,
          qualityFlag: r.qualityFlag,
        })),
        latitude: loc.latitude,
        longitude: loc.longitude,
        dataSource: 'NASA POWER Hourly API (RE Community)',
        datasetId,
        dataType: 'MEASURED_OR_REANALYSIS',
        config: get().processingConfig,
      });

      set((s) => ({
        nasaStatus: 'connected',
        nasaEndpoint: data.endpoint,
        nasaRecords: processed.records,
        nasaSummary: processed.summary,
        nasaMessage: `Retrieved ${processed.records.length} valid hourly NASA POWER observations (${startDate} -> ${endDate}). Mean = ${processed.summary.meanOrigMs.toFixed(2)} m/s @ ${processed.summary.refHeightM} m.`,
        syntheticConfig: {
          ...s.syntheticConfig,
          weibullC: Number((processed.summary.meanSiteAdjMs / 0.886).toFixed(3)),
          dominantDirectionDeg: processed.summary.dominantDirectionDeg,
        },
      }));

      void fetch('/api/datasets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: datasetId,
          locationId: loc.id,
          name: `NASA POWER ${loc.name} (${startDate}..${endDate})`,
          sourceType: 'NASA_POWER',
          recordCount: processed.records.length,
          refHeightM: processed.summary.refHeightM,
          targetHeightM: processed.summary.targetHeightM,
          summary: processed.summary,
        }),
      }).catch(() => {});
    } catch (err) {
      set({
        nasaStatus: 'error',
        nasaMessage: err instanceof Error ? err.message : 'Network error calling /api/wind/nasa-power',
      });
    }
  },

  fetchEra5ForLocation: async (startDate, endDate) => {
    const loc = get().activeLocation;
    set({ era5Status: 'loading', era5Message: `Querying ERA5 Open-Meteo Archive for ${loc.latitude.toFixed(3)}°, ${loc.longitude.toFixed(3)}°...` });
    try {
      const res = await fetch(
        `/api/wind/era5?lat=${loc.latitude}&lon=${loc.longitude}&start=${startDate}&end=${endDate}`
      );
      const data = (await res.json()) as {
        status: 'connected' | 'error';
        errorMessage?: string;
        records: Array<{
          timestampUtc: string;
          windSpeed10mMs: number | null;
          windSpeed100mMs: number | null;
          windDirection10mDeg: number | null;
          windDirection100mDeg: number | null;
          windGusts10mMs: number | null;
          temperature2mC: number | null;
          pressureHpa: number | null;
          humidityPct: number | null;
        }>;
      };
      if (!res.ok || data.status !== 'connected') {
        set({
          era5Status: 'error',
          era5Message: data.errorMessage || `ERA5 archive request failed (${res.status})`,
        });
        return;
      }

      const datasetId = `era5-${loc.latitude.toFixed(2)}-${startDate}-${endDate}`;
      const processed = processRawWindSeries({
        raw: data.records.map((r) => ({
          timestampUtc: r.timestampUtc,
          windSpeedMs: r.windSpeed10mMs,
          windDirectionDeg: r.windDirection10mDeg,
          windGustMs: r.windGusts10mMs,
          temperatureC: r.temperature2mC,
          pressureHpa: r.pressureHpa,
          humidityPct: r.humidityPct,
          refHeightM: 10,
        })),
        latitude: loc.latitude,
        longitude: loc.longitude,
        dataSource: 'Copernicus ERA5 Reanalysis (via Open-Meteo Archive)',
        datasetId,
        dataType: 'MEASURED_OR_REANALYSIS',
        config: get().processingConfig,
      });

      set({
        era5Status: 'connected',
        era5Records: processed.records,
        era5Summary: processed.summary,
        era5Message: `Retrieved ${processed.records.length} ERA5 hourly reanalysis points. Mean = ${processed.summary.meanOrigMs.toFixed(2)} m/s @ 10 m.`,
      });
    } catch (err) {
      set({
        era5Status: 'error',
        era5Message: err instanceof Error ? err.message : 'Network error calling /api/wind/era5',
      });
    }
  },

  ingestNiweOrSiteCsv: (rows, label) => {
    const loc = get().activeLocation;
    const datasetId = `niwe-upload-${Date.now()}`;
    const processed = processRawWindSeries({
      raw: rows.map((r) => ({
        timestampUtc: r.timestamp,
        windSpeedMs: r.windSpeedMs,
        windDirectionDeg: r.windDirectionDeg,
        temperatureC: r.temperatureC,
        pressureHpa: r.pressureHpa,
        refHeightM: r.refHeightM,
      })),
      latitude: loc.latitude,
      longitude: loc.longitude,
      dataSource: label,
      datasetId,
      dataType: 'MEASURED_OR_REANALYSIS',
      config: get().processingConfig,
    });
    set({ niweUploadedRecords: processed.records, niweSummary: processed.summary });
  },

  syntheticConfig: INITIAL_SYNTH_CONFIG,
  setSyntheticConfig: (patch) =>
    set((s) => ({ syntheticConfig: { ...s.syntheticConfig, ...patch } })),
  generatedBundle: INITIAL_BUNDLE,
  regenerateSyntheticData: async () => {
    const { syntheticConfig, nasaRecords, era5Records, activeLocation } = get();
    const refRecords = nasaRecords.length > 0 ? nasaRecords : era5Records;
    const bundle = generateSyntheticWindBundle({
      config: syntheticConfig,
      referenceRecords: refRecords.length > 0 ? refRecords : undefined,
    });
    set({ generatedBundle: bundle });

    void fetch('/api/datasets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: bundle.datasetId,
        locationId: activeLocation.id,
        name: `Synthetic ${activeLocation.name} (Seed ${syntheticConfig.seed})`,
        sourceType: 'SYNTHETIC',
        recordCount: bundle.syntheticRecords.length,
        refHeightM: syntheticConfig.refHeightM,
        targetHeightM: syntheticConfig.estimatedHeightM,
        summary: bundle.validation,
      }),
    }).catch(() => {});
  },

  trainedModels: [],
  aiBusy: false,
  trainModelA: async (arch) => {
    set({ aiBusy: true });
    const { generatedBundle, activeLocation, nasaRecords } = get();
    const realTest = nasaRecords.map((r) => ({
      timestamp: r.timestampUtc,
      latitude: r.latitude,
      longitude: r.longitude,
      windSpeedMs: r.windSpeedSiteAdjMs,
      windDirectionDeg: r.windDirectionDeg,
      windGustMs: r.windGustMs,
      temperatureC: r.temperatureC,
      airDensityKgM3: r.airDensityKgM3,
      refHeightM: r.refHeightM,
      estimatedHeightM: r.estimatedHeightM,
      dataSource: r.dataSource,
      dataType: 'MEASURED_OR_REANALYSIS' as const,
      scenarioId: r.datasetId,
      qualityFlag: r.qualityFlag,
    }));

    const artifact = trainModelAWindForecast({
      records: generatedBundle.syntheticRecords,
      realTestRecords: realTest.length > 24 ? realTest : undefined,
      architecture: arch,
      datasetId: generatedBundle.datasetId,
      locationName: activeLocation.name,
    });

    set((s) => ({
      trainedModels: [artifact, ...s.trainedModels.filter((m) => m.id !== artifact.id)],
      aiBusy: false,
    }));
    void fetch('/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(artifact),
    }).catch(() => {});
    return artifact;
  },

  trainModelB: async () => {
    set({ aiBusy: true });
    const sim = useSimulationStore.getState();
    const artifact = trainModelBTurbinePerformance({
      geometry: sim.geometry,
      aero: sim.aero,
      generator: sim.generator,
      datasetId: get().generatedBundle.datasetId,
      locationName: get().activeLocation.name,
    });
    set((s) => ({
      trainedModels: [artifact, ...s.trainedModels],
      aiBusy: false,
    }));
    return artifact;
  },

  trainModelC: async () => {
    set({ aiBusy: true });
    const sim = useSimulationStore.getState();
    const artifact = trainModelCEnergyPrediction({
      records: get().generatedBundle.syntheticRecords,
      geometry: sim.geometry,
      aero: sim.aero,
      generator: sim.generator,
      datasetId: get().generatedBundle.datasetId,
      locationName: get().activeLocation.name,
    });
    set((s) => ({
      trainedModels: [artifact, ...s.trainedModels],
      aiBusy: false,
    }));
    return artifact;
  },

  importModelArtifactJson: (jsonText) => {
    try {
      const parsed = JSON.parse(jsonText) as TrainedModelArtifact;
      if (!parsed.id || !parsed.taskType || !parsed.metrics) {
        return { ok: false, message: 'Invalid AEROSPIRA model JSON structure.' };
      }
      set((s) => ({
        trainedModels: [parsed, ...s.trainedModels.filter((m) => m.id !== parsed.id)],
      }));
      return { ok: true, message: `Loaded ${parsed.architecture} (${parsed.version})` };
    } catch {
      return { ok: false, message: 'Failed to parse JSON model artifact.' };
    }
  },

  trainConfig: DEFAULT_TRAIN_CONFIG,
  setTrainConfig: (patch) =>
    set((s) => ({ trainConfig: { ...s.trainConfig, ...patch } })),
  importedCfdPoints: [],
  importOpenFoamCsv: (csvText) => {
    const pts = parseOpenFoamProbeCsv(csvText);
    if (pts.length < 3) return { ok: false, count: 0 };
    set({ importedCfdPoints: pts });
    return { ok: true, count: pts.length };
  },
  clearImportedCfd: () => set({ importedCfdPoints: [] }),
  lastTrainEvent: INITIAL_TRAIN_EVENT,
  trainEventHistory: [INITIAL_TRAIN_EVENT],
  runTrainAirflowSimulation: async () => {
    const sim = useSimulationStore.getState();
    const { trainConfig, importedCfdPoints } = get();
    const evt = simulateTrainAirflowEvent({
      trainConfig,
      geometry: sim.geometry,
      aero: sim.aero,
      atmosphere: sim.atmosphere,
      dynamics: sim.dynamics,
      generator: sim.generator,
      importedCfdPoints: importedCfdPoints.length >= 3 ? importedCfdPoints : undefined,
    });
    const peakTorque = Math.max(...evt.samples.map((s) => s.aeroTorqueNm), 10);
    const structRail = computeInitialStructural(
      'railway_trackside',
      evt.peakAirflowMs,
      peakTorque,
      evt.peakRotorRpm,
      evt.eventId
    );
    set((s) => ({
      lastTrainEvent: evt,
      trainEventHistory: [evt, ...s.trainEventHistory].slice(0, 12),
      structuralRail: structRail,
    }));
    void fetch('/api/train-events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: evt.eventId,
        method: evt.simulationMethod,
        peakAirflowMs: evt.peakAirflowMs,
        energyPerPassageWh: evt.energyPerPassageWh,
        dailyEnergyKwh: evt.dailyEnergyKwh,
      }),
    }).catch(() => {});
    return evt;
  },

  structuralNatural: INITIAL_STRUCT_NATURAL,
  structuralRail: INITIAL_STRUCT_RAIL,
  activeEngVizCategory: 'stress_distribution',
  setActiveEngVizCategory: (activeEngVizCategory) => set({ activeEngVizCategory }),
  deformScaleFactor: 25,
  setDeformScaleFactor: (deformScaleFactor) => set({ deformScaleFactor }),
  vizInstallMode: 'natural_wind',
  setVizInstallMode: (vizInstallMode) => set({ vizInstallMode }),
  recomputeStructuralFromActiveTwin: async () => {
    const sim = useSimulationStore.getState();
    const tel = sim.telemetry;
    const nat = computeInitialStructural(
      'natural_wind',
      Math.max(sim.wind.speedMs, 8),
      Math.max(tel.aerodynamicTorqueNm, 25),
      Math.max(tel.rpm, 60),
      `sim-wind-${Date.now()}`
    );
    const evt = get().lastTrainEvent;
    const rail = computeInitialStructural(
      'railway_trackside',
      evt.peakAirflowMs,
      Math.max(...evt.samples.map((s) => s.aeroTorqueNm), 25),
      evt.peakRotorRpm,
      evt.eventId
    );
    set({ structuralNatural: nat, structuralRail: rail });
    void fetch('/api/structural/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: nat.metadata.loadCaseId,
        mode: nat.installationMode,
        maxVonMisesMpa: nat.maxVonMisesMpa,
        safetyFactorMin: nat.safetyFactorMin,
      }),
    }).catch(() => {});
  },

  playback: {
    source: 'none',
    isPlaying: false,
    cursorIndex: 0,
    speedMultiplier: 1,
  },
  setPlayback: (patch) =>
    set((s) => ({ playback: { ...s.playback, ...patch } })),
  stepPlaybackTick: () => {
    const { playback, generatedBundle, nasaRecords, lastTrainEvent } = get();
    if (!playback.isPlaying || playback.source === 'none') return;
    const sim = useSimulationStore.getState();

    if (playback.source === 'train_event') {
      const samples = lastTrainEvent.samples;
      if (samples.length === 0) return;
      const idx = playback.cursorIndex % samples.length;
      const pt = samples[idx];
      sim.setWind({ speedMs: pt.effectiveWindMs, directionDeg: pt.airflowDirectionDeg });
      set({ playback: { ...playback, cursorIndex: (idx + 1) % samples.length } });
    } else if (playback.source === 'wind_historical' && nasaRecords.length > 0) {
      const idx = playback.cursorIndex % nasaRecords.length;
      const pt = nasaRecords[idx];
      sim.setWind({ speedMs: pt.windSpeedSiteAdjMs, directionDeg: pt.windDirectionDeg });
      set({ playback: { ...playback, cursorIndex: (idx + 1) % nasaRecords.length } });
    } else {
      const recs = generatedBundle.syntheticRecords;
      if (recs.length === 0) return;
      const idx = playback.cursorIndex % recs.length;
      const pt = recs[idx];
      sim.setWind({ speedMs: pt.windSpeedMs, directionDeg: pt.windDirectionDeg });
      set({ playback: { ...playback, cursorIndex: (idx + 1) % recs.length } });
    }
  },
}));
