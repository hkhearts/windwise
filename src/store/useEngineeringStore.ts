import { create } from 'zustand';
import type {
  DatasetQualityReport,
  DesignRatingId,
  EngineeringSectionId,
  ForecastRunResult,
  HybridOperatingMode,
  InstallationChecklistItem,
  ProtectionAlert,
  SiteConfiguration,
  TurbineDesignConfig,
  WindDatasetSummary,
  WindObservationRecord,
} from '../engineering/types';
import {
  DEFAULT_INSTALLATION_CHECKLIST,
  DEFAULT_SITE_CONFIG,
  DESIGN_4KW,
  DESIGN_12KW,
} from '../engineering/configPresets';
import {
  generateJan2027DemoSample,
  generateSyntheticRajapalayamYear,
  summarizeWindDataset,
} from '../engineering/windResource';
import { runNextYearForecast } from '../engineering/forecasting';
import type { StructuralInputs } from '../engineering/structural';
import { useSimulationStore } from './useSimulationStore';

const INITIAL_SYNTHETIC_YEAR = generateSyntheticRajapalayamYear(2026, 50);
const INITIAL_SYNTHETIC_QUALITY: DatasetQualityReport = {
  totalRows: INITIAL_SYNTHETIC_YEAR.length,
  validRows: INITIAL_SYNTHETIC_YEAR.length,
  missingTimestamps: 0,
  duplicateRecords: 0,
  outOfRangeValues: 0,
  sensorFaultFlags: 0,
  dataAvailabilityPct: 100,
  missingDataPct: 0,
  samplingIntervalMinutes: 60,
  startTimestamp: INITIAL_SYNTHETIC_YEAR[0].timestamp,
  endTimestamp: INITIAL_SYNTHETIC_YEAR[INITIAL_SYNTHETIC_YEAR.length - 1].timestamp,
  sourceLabel: 'synthetic',
  warnings: [
    'SYNTHETIC DATA: Seeded 8,760-hour demonstration dataset anchored to Rajapalayam regional 50 m reference (4.08 m/s). Replace by uploading real CSV/Excel site measurements.',
  ],
};

function computeSummaryAndForecast(
  records: WindObservationRecord[],
  quality: DatasetQualityReport,
  site: SiteConfiguration,
  targetHeightM: number,
  datasetName: string,
  design4kw: TurbineDesignConfig,
  design12kw: TurbineDesignConfig,
  activeDesignId: DesignRatingId,
  useLongTermReference: boolean
): { summary: WindDatasetSummary; forecast: ForecastRunResult } {
  const summary = summarizeWindDataset(
    records,
    quality,
    site,
    targetHeightM,
    datasetName,
    design4kw,
    design12kw
  );
  const activeDesign = activeDesignId === '4kw' ? design4kw : design12kw;
  const forecast = runNextYearForecast({
    records,
    summary,
    site,
    design: activeDesign,
    useLongTermReference,
    targetYear: site.designYear,
  });
  return { summary, forecast };
}

const INITIAL_TARGET_H_M = DESIGN_4KW.installationHeightFt * 0.3048;
const INITIAL_COMPUTED = computeSummaryAndForecast(
  INITIAL_SYNTHETIC_YEAR,
  INITIAL_SYNTHETIC_QUALITY,
  DEFAULT_SITE_CONFIG,
  INITIAL_TARGET_H_M,
  'Synthetic Rajapalayam 2026 Demo (50 m Ref)',
  DESIGN_4KW,
  DESIGN_12KW,
  '4kw',
  true
);

export interface CircuitSwitchesState {
  windBreaker: boolean;
  solarBreaker: boolean;
  batteryBreaker: boolean;
  inverterOn: boolean;
  dumpLoadManual: boolean;
  injectShortCircuitTest: boolean;
}

export interface EngineeringStore {
  hubOpen: boolean;
  activeSection: EngineeringSectionId;
  site: SiteConfiguration;
  activeDesignId: DesignRatingId;
  designs: Record<DesignRatingId, TurbineDesignConfig>;
  configHistory: { timestamp: string; designId: DesignRatingId; version: number; note: string }[];

  selectedEvalHeightM: number;
  windRecords: WindObservationRecord[];
  jan2027Sample: WindObservationRecord[];
  datasetQuality: DatasetQualityReport;
  datasetName: string;
  windSummary: WindDatasetSummary;
  forecastResult: ForecastRunResult;
  useLongTermReference: boolean;

  structuralInputs: StructuralInputs;

  hybridMode: HybridOperatingMode;
  solarIrradianceFactor: number;
  loadDemandW: number;
  gridConnected: boolean;
  emergencyStop: boolean;
  circuitSwitches: CircuitSwitchesState;

  sensorMode: 'simulated' | 'hardware';
  faultHistory: ProtectionAlert[];
  checklist: InstallationChecklistItem[];

  // Actions
  setHubOpen: (open: boolean) => void;
  setActiveSection: (section: EngineeringSectionId) => void;
  updateSite: (patch: Partial<SiteConfiguration>) => void;
  setActiveDesignId: (id: DesignRatingId) => void;
  updateActiveDesign: (patch: Partial<TurbineDesignConfig>, note?: string) => void;
  setSelectedEvalHeightM: (heightM: number) => void;
  loadDataset: (records: WindObservationRecord[], quality: DatasetQualityReport, name: string) => void;
  restoreSyntheticDataset: () => void;
  setUseLongTermReference: (useRef: boolean) => void;
  updateStructuralInputs: (patch: Partial<StructuralInputs>) => void;
  setHybridMode: (mode: HybridOperatingMode) => void;
  setSolarIrradianceFactor: (factor: number) => void;
  setLoadDemandW: (watts: number) => void;
  setGridConnected: (connected: boolean) => void;
  setEmergencyStop: (estop: boolean) => void;
  updateCircuitSwitches: (patch: Partial<CircuitSwitchesState>) => void;
  setSensorMode: (mode: 'simulated' | 'hardware') => void;
  recordFaults: (alerts: ProtectionAlert[]) => void;
  acknowledgeFaults: () => void;
  updateChecklistStatus: (id: string, status: InstallationChecklistItem['status']) => void;
}

function syncDesignTo3DSimulation(design: TurbineDesignConfig) {
  const sim = useSimulationStore.getState();
  sim.setGeometry({
    scalePreset: 'custom',
    rotorDiameterM: design.rotorDiameterM,
    activeLengthM: design.rotorHeightM,
    bladeCount: design.bladeCount,
    sweptAreaMode: 'rectangular_vertical',
    diameterSource: 'user_input',
    lengthSource: 'user_input',
  });
  sim.setAero({
    maxCpCap: Math.min(0.55, Math.max(0.12, design.cpNominal + 0.04)),
  });
  sim.setDynamics({
    rotorInertiaKgM2: design.rotorInertiaKgM2,
    bearingFrictionNm: design.bearingFrictionNm,
  });
  sim.setGenerator({
    ratedPowerW: design.ratedPowerW,
    ratedRpm: design.maxRotorRpm,
    peakEfficiency: design.generatorEfficiency,
    mechanicalDriveEfficiency: design.mechanicalEfficiency,
    polePairs: Math.max(2, Math.round(design.generatorPoles / 2)),
  });
}

export const useEngineeringStore = create<EngineeringStore>((set, get) => ({
  hubOpen: false,
  activeSection: 'overview',
  site: DEFAULT_SITE_CONFIG,
  activeDesignId: '4kw',
  designs: {
    '4kw': { ...DESIGN_4KW },
    '12kw': { ...DESIGN_12KW },
  },
  configHistory: [
    { timestamp: new Date().toISOString(), designId: '4kw', version: 1, note: 'Initial 4 kW Rajapalayam 25 ft design basis' },
  ],

  selectedEvalHeightM: INITIAL_TARGET_H_M,
  windRecords: INITIAL_SYNTHETIC_YEAR,
  jan2027Sample: generateJan2027DemoSample(),
  datasetQuality: INITIAL_SYNTHETIC_QUALITY,
  datasetName: 'Synthetic Rajapalayam 2026 Demo (50 m Ref)',
  windSummary: INITIAL_COMPUTED.summary,
  forecastResult: INITIAL_COMPUTED.forecast,
  useLongTermReference: true,

  structuralInputs: {
    shaftMaterialId: 'aisi_4140',
    designWindSpeedMs: 36,
    gustFactor: 1.25,
    soilBearingCapacityKpa: 150,
    corrosionAllowanceMm: 1.5,
    anchorBoltCount: 8,
  },

  hybridMode: 'wind_solar_hybrid',
  solarIrradianceFactor: 0.78,
  loadDemandW: 1200,
  gridConnected: true,
  emergencyStop: false,
  circuitSwitches: {
    windBreaker: true,
    solarBreaker: true,
    batteryBreaker: true,
    inverterOn: true,
    dumpLoadManual: false,
    injectShortCircuitTest: false,
  },

  sensorMode: 'simulated',
  faultHistory: [],
  checklist: DEFAULT_INSTALLATION_CHECKLIST,

  setHubOpen: (hubOpen) => set({ hubOpen }),
  setActiveSection: (activeSection) => set({ activeSection }),

  updateSite: (patch) =>
    set((s) => {
      const site = { ...s.site, ...patch };
      const { summary, forecast } = computeSummaryAndForecast(
        s.windRecords,
        s.datasetQuality,
        site,
        s.selectedEvalHeightM,
        s.datasetName,
        s.designs['4kw'],
        s.designs['12kw'],
        s.activeDesignId,
        s.useLongTermReference
      );
      return { site, windSummary: summary, forecastResult: forecast };
    }),

  setActiveDesignId: (activeDesignId) =>
    set((s) => {
      const activeDesign = s.designs[activeDesignId];
      const nextHeightM = activeDesign.installationHeightFt * 0.3048;
      syncDesignTo3DSimulation(activeDesign);
      const { summary, forecast } = computeSummaryAndForecast(
        s.windRecords,
        s.datasetQuality,
        s.site,
        nextHeightM,
        s.datasetName,
        s.designs['4kw'],
        s.designs['12kw'],
        activeDesignId,
        s.useLongTermReference
      );
      return {
        activeDesignId,
        selectedEvalHeightM: nextHeightM,
        windSummary: summary,
        forecastResult: forecast,
      };
    }),

  updateActiveDesign: (patch, note = 'Parameter updated') =>
    set((s) => {
      const cur = s.designs[s.activeDesignId];
      const updated: TurbineDesignConfig = { ...cur, ...patch, version: cur.version + 1 };
      const designs = { ...s.designs, [s.activeDesignId]: updated };
      const targetH = patch.installationHeightFt !== undefined ? updated.installationHeightFt * 0.3048 : s.selectedEvalHeightM;
      syncDesignTo3DSimulation(updated);

      const { summary, forecast } = computeSummaryAndForecast(
        s.windRecords,
        s.datasetQuality,
        s.site,
        targetH,
        s.datasetName,
        designs['4kw'],
        designs['12kw'],
        s.activeDesignId,
        s.useLongTermReference
      );
      return {
        designs,
        selectedEvalHeightM: targetH,
        windSummary: summary,
        forecastResult: forecast,
        configHistory: [
          { timestamp: new Date().toISOString(), designId: s.activeDesignId, version: updated.version, note },
          ...s.configHistory.slice(0, 29),
        ],
      };
    }),

  setSelectedEvalHeightM: (selectedEvalHeightM) =>
    set((s) => {
      const { summary, forecast } = computeSummaryAndForecast(
        s.windRecords,
        s.datasetQuality,
        s.site,
        selectedEvalHeightM,
        s.datasetName,
        s.designs['4kw'],
        s.designs['12kw'],
        s.activeDesignId,
        s.useLongTermReference
      );
      return { selectedEvalHeightM, windSummary: summary, forecastResult: forecast };
    }),

  loadDataset: (windRecords, datasetQuality, datasetName) =>
    set((s) => {
      const { summary, forecast } = computeSummaryAndForecast(
        windRecords,
        datasetQuality,
        s.site,
        s.selectedEvalHeightM,
        datasetName,
        s.designs['4kw'],
        s.designs['12kw'],
        s.activeDesignId,
        s.useLongTermReference
      );
      return {
        windRecords,
        datasetQuality,
        datasetName,
        windSummary: summary,
        forecastResult: forecast,
      };
    }),

  restoreSyntheticDataset: () => {
    const s = get();
    s.loadDataset(
      INITIAL_SYNTHETIC_YEAR,
      INITIAL_SYNTHETIC_QUALITY,
      'Synthetic Rajapalayam 2026 Demo (50 m Ref)'
    );
  },

  setUseLongTermReference: (useLongTermReference) =>
    set((s) => {
      const forecast = runNextYearForecast({
        records: s.windRecords,
        summary: s.windSummary,
        site: s.site,
        design: s.designs[s.activeDesignId],
        useLongTermReference,
        targetYear: s.site.designYear,
      });
      return { useLongTermReference, forecastResult: forecast };
    }),

  updateStructuralInputs: (patch) =>
    set((s) => ({ structuralInputs: { ...s.structuralInputs, ...patch } })),

  setHybridMode: (hybridMode) => set({ hybridMode }),
  setSolarIrradianceFactor: (solarIrradianceFactor) => set({ solarIrradianceFactor }),
  setLoadDemandW: (loadDemandW) => set({ loadDemandW }),
  setGridConnected: (gridConnected) => set({ gridConnected }),

  setEmergencyStop: (emergencyStop) => {
    if (emergencyStop) {
      useSimulationStore.getState().stopSimulation();
    }
    set({ emergencyStop });
  },

  updateCircuitSwitches: (patch) =>
    set((s) => ({ circuitSwitches: { ...s.circuitSwitches, ...patch } })),

  setSensorMode: (sensorMode) => set({ sensorMode }),

  recordFaults: (alerts) =>
    set((s) => {
      if (alerts.length === 0) return {};
      const existingCodes = new Set(s.faultHistory.slice(0, 6).map((f) => f.code));
      const fresh = alerts.filter((a) => !existingCodes.has(a.code));
      if (fresh.length === 0) return {};
      // Historical fault record is NEVER erased on reset
      return { faultHistory: [...fresh, ...s.faultHistory].slice(0, 100) };
    }),

  acknowledgeFaults: () =>
    set((s) => ({
      faultHistory: s.faultHistory.map((f) => ({ ...f, acknowledged: true })),
    })),

  updateChecklistStatus: (id, status) =>
    set((s) => ({
      checklist: s.checklist.map((item) => (item.id === id ? { ...item, status } : item)),
    })),
}));
