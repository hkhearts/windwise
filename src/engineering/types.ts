export type DataProvenance = 'measured' | 'user_defined' | 'estimated' | 'synthetic' | 'reference';

export type DesignRatingId = '4kw' | '12kw';

export type HeightReferenceDefinition =
  | 'rotor_center_height'
  | 'overall_tower_height'
  | 'rotor_base_height';

export type SystemArchitectureType =
  | 'standalone_wind'
  | 'wind_solar_hybrid_battery'
  | 'hybrid_grid_tied';

export type HybridOperatingMode = 'wind_only' | 'solar_only' | 'wind_solar_hybrid';

export type VawtArchitectureId =
  | 'archimedean_spiral'
  | 'savonius'
  | 'darrieus'
  | 'h_rotor'
  | 'helical_darrieus'
  | 'hybrid_savonius_darrieus';

export type TurbineOperatingState =
  | 'stopped'
  | 'waiting_for_wind'
  | 'starting'
  | 'normal_operation'
  | 'rated_operation'
  | 'high_wind_operation'
  | 'overspeed_warning'
  | 'braking'
  | 'dump_load_active'
  | 'fault'
  | 'emergency_shutdown';

export type EngineeringSectionId =
  | 'overview'
  | 'wind_resource'
  | 'atmosphere_direction'
  | 'turbine_3d_arch'
  | 'aerodynamics'
  | 'rotor_dynamics'
  | 'structural'
  | 'generator_electrical'
  | 'hybrid_system'
  | 'storage_distribution'
  | 'historical_data'
  | 'predictive_forecast'
  | 'performance_monitoring'
  | 'safety_protection'
  | 'reports_planning';

export interface SiteConfiguration {
  projectName: string;
  locationName: string;
  latitudeDeg: number;
  longitudeDeg: number;
  altitudeM: number;
  lineOfSightRefM: number; // Site clearance / observation ref (100 m), NOT wind fetch
  lineOfSightNote: string;
  designYear: number;
  forecastHorizonMonths: number;
  surfaceRoughnessZ0M: number;
  terrainCategory: 'open_rural' | 'suburban_trees' | 'coastal_flat' | 'complex_hills';
  windShearAlpha: number;
}

export interface TurbineDesignConfig {
  id: DesignRatingId;
  version: number;
  label: string;
  ratedPowerW: number;
  architectureType: SystemArchitectureType;
  selectedVawt: VawtArchitectureId;
  installationHeightFt: number; // Default 25 ft (preliminary input)
  heightDefinition: HeightReferenceDefinition;
  rotorDiameterM: number;
  rotorHeightM: number;
  bladeCount: number;
  bladeThicknessMm: number;
  shaftDiameterMm: number;
  supportArmLengthM: number;
  supportArmSectionMm: number;
  cutInSpeedMs: number;
  ratedSpeedMs: number;
  cutOutSpeedMs: number;
  maxRotorRpm: number;
  cpNominal: number;
  mechanicalEfficiency: number;
  generatorEfficiency: number;
  powerElectronicsEfficiency: number;
  rotorInertiaKgM2: number;
  bearingFrictionNm: number;
  gearboxRatio: number; // e.g., 12:1 or 1:1 direct drive (keeps rotor RPM separate from generator RPM!)
  generatorRatedRpmRef: number; // 3600 RPM generator assumption (NOT rotor speed!)
  generatorPoles: number;
  generatorRatedVoltageV: number;
  generatorPhases: 1 | 3;
  powerFactor: number;
  dcBusVoltageV: number;
  acBusVoltageV: number;
  batteryVoltageV: number;
  batteryBackupHours: number;
  dailyLoadKwh: number;
  batteryDoDLimit: number; // e.g. 0.8
  batteryRoundTripEff: number;
  inverterCapacityW: number;
  solarCapacityW: number;
  solarPanelWattageW: number;
  solarPanelVocV: number;
  solarTiltDeg: number;
  solarAzimuthDeg: number;
  solarIrradiationKwhM2Day: number;
  provenanceNote: string;
}

export interface WindObservationRecord {
  timestamp: string; // ISO-8601 UTC or +05:30 IST
  windSpeedMs: number;
  windDirectionDeg: number;
  gustSpeedMs?: number;
  temperatureC?: number;
  humidityPct?: number;
  pressureHpa?: number;
  airDensityKgM3?: number;
  rainfallMm?: number;
  soilMoisturePct?: number;
  measurementHeightM: number;
  sensorId?: string;
  source: DataProvenance;
}

export interface DatasetQualityReport {
  totalRows: number;
  validRows: number;
  missingTimestamps: number;
  duplicateRecords: number;
  outOfRangeValues: number;
  sensorFaultFlags: number;
  dataAvailabilityPct: number;
  missingDataPct: number;
  samplingIntervalMinutes: number;
  startTimestamp: string;
  endTimestamp: string;
  sourceLabel: DataProvenance;
  warnings: string[];
}

export interface WindRoseSector {
  sector: string; // 16-point N, NNE, NE...
  angleDeg: number;
  frequencyPct: number;
  meanSpeedMs: number;
  energySharePct: number;
}

export interface MonthlyWindStats {
  monthIndex: number; // 0..11
  monthLabel: string;
  meanSpeedMs: number;
  medianSpeedMs: number;
  maxSpeedMs: number;
  meanGustMs: number;
  meanDensityKgM3: number;
  powerDensityWm2: number;
  turbulenceIntensity: number;
  operatingHours: number;
  energyKwh4kw: number;
  energyKwh12kw: number;
  solarKwh: number;
}

export interface WindDatasetSummary {
  datasetName: string;
  provenance: DataProvenance;
  referenceHeightM: number;
  targetHeightM: number;
  meanSpeedAtRefMs: number;
  meanSpeedAtTargetMs: number;
  medianSpeedAtTargetMs: number;
  maxSpeedAtTargetMs: number;
  weibullK: number;
  weibullC: number;
  dominantDirection: string;
  dominantDirectionDeg: number;
  meanPowerDensityWm2: number;
  meanTurbulenceIntensity: number;
  windRose: WindRoseSector[];
  monthlyStats: MonthlyWindStats[];
  quality: DatasetQualityReport;
}

export interface VawtArchitectureSpec {
  id: VawtArchitectureId;
  name: string;
  principle: string;
  selfStarting: string;
  torqueBehavior: string;
  optimalTsrRange: [number, number];
  estimatedCpMax: number;
  mechanicalComplexity: 'Low' | 'Moderate' | 'High';
  maintenanceNote: string;
  rajapalayamSuitability: string;
  isPrimaryAerospira: boolean;
  cpCurve: (tsr: number) => number;
}

export interface StructuralAnalysisResult {
  materialName: string;
  yieldStrengthMpa: number;
  ultimateStrengthMpa: number;
  enduranceLimitMpa: number;
  designWindSpeedMs: number;
  aerodynamicBladeForceN: number;
  centrifugalForceN: number;
  gravityLoadN: number;
  bladeBendingMomentNm: number;
  shaftTorqueNm: number;
  shaftTorsionalShearMpa: number; // 16T / (pi * d^3)
  shaftBendingStressMpa: number; // 32M / (pi * d^3)
  shaftVonMisesMpa: number;
  shaftDeflectionMm: number;
  shaftCriticalRpm: number;
  bearingRadialLoadN: number;
  towerOverturningMomentNm: number;
  anchorBoltTensionN: number;
  minSafetyFactor: number;
  resonanceRisk: 'Low' | 'Moderate' | 'High';
  foundationWidthM: number;
  foundationDepthM: number;
  concreteVolumeM3: number;
  soilBearingPressureKpa: number;
  statusNote: string;
}

export interface CircuitComponentState {
  id: string;
  name: string;
  category: 'generation' | 'conversion' | 'storage' | 'distribution' | 'protection';
  enabled: boolean;
  inputVoltageV: number;
  outputVoltageV: number;
  currentA: number;
  powerW: number;
  efficiencyPct: number;
  protectionNote: string;
  status: 'normal' | 'active' | 'warning' | 'tripped' | 'off';
}

export interface ProtectionAlert {
  id: string;
  code: string;
  severity: 'info' | 'warning' | 'critical';
  component: string;
  message: string;
  timestamp: string;
  acknowledged: boolean;
}

export interface MonthlyForecastPoint {
  monthIndex: number;
  monthLabel: string;
  forecastMeanWindMs: number;
  forecastMedianWindMs: number;
  dominantDirection: string;
  powerDensityWm2: number;
  operatingHours: number;
  capacityFactorPct: number;
  p90EnergyKwh: number; // Conservative 90% exceedance (lower energy)
  p50EnergyKwh: number; // Central median expectation
  p10EnergyKwh: number; // Favourable 10% exceedance (higher energy)
  windLowerMs: number;
  windUpperMs: number;
  solarEnergyKwh: number;
  combinedP50Kwh: number;
}

export interface ForecastMethodMetrics {
  methodId: 'seasonal_persistence' | 'exponential_smoothing' | 'sarx_reference';
  methodName: string;
  maeMs: number;
  rmseMs: number;
  biasMs: number;
  coveragePct: number;
  seasonalErrorMs: number;
  selectedBest: boolean;
}

export interface ForecastRunResult {
  runTimestamp: string;
  targetYear: number;
  sourceProvenance: DataProvenance;
  selectedMethod: ForecastMethodMetrics;
  methodComparisons: ForecastMethodMetrics[];
  monthlyForecast: MonthlyForecastPoint[];
  annualP90Kwh: number;
  annualP50Kwh: number;
  annualP10Kwh: number;
  annualSolarKwh: number;
  annualCombinedP50Kwh: number;
  limitationNote: string;
}

export interface SensorChannel {
  id: string;
  name: string;
  unit: string;
  value: number;
  status: 'online' | 'simulated' | 'warning' | 'fault';
  qualityPct: number;
  sourceMode: 'simulated' | 'hardware';
  lastUpdated: string;
}

export interface InstallationChecklistItem {
  id: string;
  stageNumber: number;
  title: string;
  category: 'site' | 'civil' | 'mechanical' | 'electrical' | 'commissioning';
  status: 'pending' | 'in_progress' | 'completed' | 'needs_inspection';
  requirementNote: string;
}
