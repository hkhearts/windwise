export type GLBComponentRole =
  | 'rotor_blade'
  | 'rotor_hub'
  | 'central_shaft'
  | 'support_stand'
  | 'front_bearing'
  | 'rear_nacelle'
  | 'unknown';

export type AxisName = 'x' | 'y' | 'z';

export type ConfidenceLevel = 'high' | 'medium' | 'configurable';

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface BoundingBoxSummary {
  min: Vec3Tuple;
  max: Vec3Tuple;
  size: Vec3Tuple;
  center: Vec3Tuple;
}

export interface GLBComponentInfo {
  id: string;
  label: string;
  triangleCount: number;
  vertexCount: number;
  boundingBox: BoundingBoxSummary;
  defaultRole: GLBComponentRole;
  role: GLBComponentRole;
  confidence: ConfidenceLevel;
  classificationReason: string;
  bladeIndex?: number; // 0, 1, 2 for segmented spiral blades
  meanAngleDeg?: number;
  radialSpan: [number, number];
  axialSpan: [number, number];
}

export interface GLBModelReport {
  fileName: string;
  loadedSuccessfully: boolean;
  errorMessage?: string;
  assetMetadata: {
    title?: string;
    author?: string;
    license?: string;
    source?: string;
    generator?: string;
  };
  hierarchyNodes: string[];
  meshCount: number;
  rawVertexCount: number;
  referencedVertexCount: number;
  triangleCount: number;
  materialCount: number;
  materialSummary: string;
  rawBoundingBox: BoundingBoxSummary;
  normalizedBoundingBox: BoundingBoxSummary;
  visualNormalizationScale: number;
  detectedAxis: AxisName;
  axisConfidence: ConfidenceLevel;
  shaftCenterRaw: Vec3Tuple;
  shaftLengthRaw: number;
  shaftDiameterRaw: number;
  estimatedRotorRadiusRaw: number;
  estimatedRotorDiameterRaw: number;
  estimatedRotorLengthRaw: number;
  estimatedBladeCount: number;
  estimatedSpiralSweepDeg: number;
  estimatedSpiralPitchRatio: number;
  centerOfMassEstimateRaw: Vec3Tuple;
  components: GLBComponentInfo[];
  analysisLog: string[];
}

export type AeroModelMode = 'hybrid' | 'drag' | 'lift';
export type SweptAreaMode = 'circular_axial' | 'rectangular_vertical';
export type AtmospherePreset = 'isa_sea_level' | 'hot_summer' | 'cold_winter' | 'high_altitude' | 'custom';
export type ElectricalLoadType = 'resistive' | 'battery' | 'constant_power';
export type SimulationStatus = 'stopped' | 'running' | 'paused' | 'calibration';
export type CameraPreset = 'isometric' | 'front' | 'side' | 'top' | 'blade_closeup' | 'generator_closeup' | 'free';

export interface WindConfig {
  speedMs: number; // 0 - 30 m/s
  directionDeg: number; // 0 - 360 deg (0 = head-on along +X into -X intake)
  turbulenceIntensity: number; // 0 - 0.25 (optional perturbation for airflow visualization)
  autoYawToWind: boolean; // If true, turbine assembly yaws to face wind; if false, yaw misalignment reduces effective axial inflow
}

export interface AtmosphereConfig {
  preset: AtmospherePreset;
  temperatureC: number;
  pressurePa: number;
  altitudeM: number;
  manualDensityOverride: boolean;
  manualDensityKgM3: number;
}

export interface GeometryConfig {
  scalePreset: 'glb_native' | 'full_scale_liam_f1' | 'custom';
  rotorDiameterM: number;
  activeLengthM: number;
  bladeCount: number;
  spiralPitchAngleDeg: number;
  sweptAreaMode: SweptAreaMode;
  diameterSource: 'glb_geometry' | 'preset_scaled' | 'user_input';
  lengthSource: 'glb_geometry' | 'preset_scaled' | 'user_input';
  axisOverride: AxisName;
}

export interface AeroConfig {
  modelMode: AeroModelMode;
  clMax: number; // Preliminary lift coefficient scale
  cdDrag: number; // Preliminary drag coefficient for spiral scoop/bluff
  cdMin: number; // Parasitic drag coefficient
  stallAngleDeg: number;
  hybridLiftWeight: number; // 0..1 blending factor in hybrid mode
  optimalTsr: number;
  maxCpCap: number; // Betz / physical spiral limit cap (<= 0.593)
}

export interface DynamicsConfig {
  rotorInertiaKgM2: number;
  bearingFrictionNm: number;
  viscousDampingNms: number;
  dtSeconds: number;
  speedMultiplier: number; // 0.25x .. 10x
}

export interface GeneratorConfig {
  ratedPowerW: number;
  ratedRpm: number;
  peakEfficiency: number; // e.g., 0.86
  mechanicalDriveEfficiency: number; // e.g., 0.94
  polePairs: number;
  keVoltPerRadS: number; // Back-EMF constant
  windingResistanceOhm: number;
  loadType: ElectricalLoadType;
  loadResistanceOhm: number;
  batteryVoltageV: number;
  batteryCapacityWh: number;
}

export type PrimaryVisualizationMode =
  | 'normal'
  | 'velocity'
  | 'pressure'
  | 'temperature'
  | 'force'
  | 'torque'
  | 'wake'
  | 'material'
  | 'wireframe'
  | 'lighting';

export interface LightingSettings {
  sunAzimuthDeg: number; // 0..360 morning sun azimuth
  sunElevationDeg: number; // 10..75 morning sun altitude
  shadowsEnabled: boolean;
  sunIntensity: number; // 0.5..2.5
}

export interface VisualizationFlags {
  primaryMode: PrimaryVisualizationMode;
  componentLabels: boolean;
  generatorEnergyFlow: boolean;
  flowAnimationSpeed: number; // 0.3 .. 2.2
  normalShowAirflow: boolean;
  normalAirflowOpacity: number; // 0.08 .. 0.92 (stays translucent)
  thermalScenarioBoostC: number; // 0 .. 40 °C configurable thermal scenario
  forceShowWindDir: boolean;
  forceShowRotationDir: boolean;
  forceShowLift: boolean;
  forceShowDrag: boolean;
  forceShowTangential: boolean;
  forceShowRadial: boolean;
  forceShowResultant: boolean;
  forceShowTorqueDir: boolean;
  forceArrowScale: number; // 0.4 .. 2.2
  forceArrowThickness: number; // 0.5 .. 2.0
  lighting: LightingSettings;
}

export interface BladeTelemetry {
  bladeIndex: number;
  name: string;
  azimuthDeg: number;
  localRelVelocityMs: number;
  aoaDeg: number;
  reynoldsNumber: number;
  cl: number;
  cd: number;
  liftForceN: number;
  dragForceN: number;
  tangentialForceN: number;
  radialForceN: number;
  resultantForceN: number;
  torqueNm: number;
  estimatedDeltaPa: number;
}

export interface SimulationTelemetry {
  simTimeS: number;
  rotorAngleRad: number;
  rotorAngleDeg: number;
  omegaRadS: number;
  rpm: number;
  alphaRadS2: number;
  tipSpeedMs: number;
  tsr: number;
  airDensityKgM3: number;
  sweptAreaM2: number;
  yawMisalignmentDeg: number;
  effectiveWindSpeedMs: number;
  availableWindPowerW: number;
  aerodynamicTorqueNm: number;
  generatorCounterTorqueNm: number;
  frictionTorqueNm: number;
  netTorqueNm: number;
  aerodynamicPowerW: number;
  shaftPowerW: number;
  mechanicalLossW: number;
  generatorInputPowerW: number;
  electricalOutputPowerW: number;
  generatorLossW: number;
  loadPowerW: number;
  cp: number;
  systemEfficiency: number;
  generatorEfficiency: number;
  voltageV: number;
  currentA: number;
  accumulatedEnergyWh: number;
  batterySocPct: number;
  reynoldsNumber: number;
  ambientTempC: number;
  generatorTempC: number;
  bearingTempC: number;
  structuralRootBendingNm: number;
  blades: BladeTelemetry[];
}

export interface TimeSeriesPoint {
  timeS: number;
  windSpeedMs: number;
  rpm: number;
  aeroTorqueNm: number;
  genTorqueNm: number;
  mechPowerW: number;
  elecPowerW: number;
  cp: number;
  energyWh: number;
}

export interface CalibrationMeasurement {
  id: string;
  label: string;
  windSpeedMs: number;
  measuredRpm: number;
  measuredTorqueNm?: number;
  measuredElecPowerW?: number;
  timestamp: string;
}

export interface CalibrationComparison {
  measurementId: string;
  label: string;
  windSpeedMs: number;
  measuredRpm: number;
  predictedRpm: number;
  rpmErrorPct: number;
  measuredElecPowerW?: number;
  predictedElecPowerW: number;
  powerErrorPct?: number;
}

export interface SavedScenario {
  id: string;
  name: string;
  createdAt: string;
  windSpeedMs: number;
  windDirectionDeg: number;
  aeroMode: AeroModelMode;
  rotorDiameterM: number;
  airDensityKgM3: number;
  steadyRpm: number;
  steadyTsr: number;
  steadyCp: number;
  aeroTorqueNm: number;
  mechPowerW: number;
  elecPowerW: number;
  notes: string;
}

export interface SelectableComponentMeta {
  id: string;
  name: string;
  category: 'glb_part' | 'drivetrain_subsystem' | 'electrical_subsystem';
  role: GLBComponentRole | 'generator_stator' | 'generator_rotor' | 'shaft_coupling' | 'electrical_receiver';
  dimensionsLabel: string;
  materialAssumption: string;
  description: string;
  isRotating: boolean;
  source: 'GLB Geometry' | 'Coupled Procedural Subsystem';
}
