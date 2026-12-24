import type {
  DesignRatingId,
  InstallationChecklistItem,
  SiteConfiguration,
  TurbineDesignConfig,
} from './types';

export const DEFAULT_SITE_CONFIG: SiteConfiguration = {
  projectName: 'AEROSPIRA',
  locationName: 'Rajapalayam, Tamil Nadu, India',
  latitudeDeg: 9.46,
  longitudeDeg: 77.52,
  altitudeM: 168, // Approximate elevation of Rajapalayam foothills
  lineOfSightRefM: 100, // Observation / site clearance reference, NOT wind fetch guarantee
  lineOfSightNote:
    '100 m line-of-sight is an initial site-clearance/observation reference, not a verified unobstructed aerodynamic fetch.',
  designYear: 2027,
  forecastHorizonMonths: 12,
  surfaceRoughnessZ0M: 0.12, // Rural agricultural / scattered trees
  terrainCategory: 'open_rural',
  windShearAlpha: 0.18,
};

/**
 * Long-term regional screening reference for Rajapalayam area (NOT a direct measurement at 25 ft).
 */
export const RAJAPALAYAM_SCREENING_REFERENCE = {
  meanWindSpeedMs: 4.08,
  referenceHeightM: 50,
  sourceLabel: 'reference' as const,
  note:
    'Historical regional model-derived screening reference (~4.08 m/s @ 50 m). Not a verified site measurement or direct 25-ft wind speed.',
};

export const DESIGN_4KW: TurbineDesignConfig = {
  id: '4kw',
  version: 1,
  label: '4 kW Primary VAWT Design',
  ratedPowerW: 4000,
  architectureType: 'wind_solar_hybrid_battery',
  selectedVawt: 'archimedean_spiral',
  installationHeightFt: 25, // 7.62 m preliminary input
  heightDefinition: 'rotor_center_height',
  rotorDiameterM: 2.8,
  rotorHeightM: 3.4,
  bladeCount: 3,
  bladeThicknessMm: 8,
  shaftDiameterMm: 65,
  supportArmLengthM: 1.4,
  supportArmSectionMm: 50,
  cutInSpeedMs: 2.8,
  ratedSpeedMs: 11.5,
  cutOutSpeedMs: 22.0,
  maxRotorRpm: 240,
  cpNominal: 0.29,
  mechanicalEfficiency: 0.93,
  generatorEfficiency: 0.89,
  powerElectronicsEfficiency: 0.95,
  rotorInertiaKgM2: 4.2,
  bearingFrictionNm: 0.35,
  gearboxRatio: 15, // Couples ~240 RPM rotor max to 3,600 RPM generator assumption
  generatorRatedRpmRef: 3600,
  generatorPoles: 4,
  generatorRatedVoltageV: 48,
  generatorPhases: 3,
  powerFactor: 0.95,
  dcBusVoltageV: 48,
  acBusVoltageV: 230,
  batteryVoltageV: 48,
  batteryBackupHours: 12,
  dailyLoadKwh: 8.5,
  batteryDoDLimit: 0.8,
  batteryRoundTripEff: 0.92,
  inverterCapacityW: 5000,
  solarCapacityW: 2000,
  solarPanelWattageW: 500,
  solarPanelVocV: 49.5,
  solarTiltDeg: 11, // ~latitude + 1.5 deg for Rajapalayam 9.46° N
  solarAzimuthDeg: 180, // South-facing
  solarIrradiationKwhM2Day: 5.4, // Typical Tamil Nadu inland GHI reference
  provenanceNote:
    'Preliminary 4 kW design configuration. 25 ft height and 3,600 RPM generator reference are configurable design inputs.',
};

export const DESIGN_12KW: TurbineDesignConfig = {
  id: '12kw',
  version: 1,
  label: '12 kW Alternative VAWT Design',
  ratedPowerW: 12000,
  architectureType: 'hybrid_grid_tied',
  selectedVawt: 'archimedean_spiral',
  installationHeightFt: 25, // Kept configurable; higher tower usually evaluated in feasibility
  heightDefinition: 'rotor_center_height',
  rotorDiameterM: 4.6,
  rotorHeightM: 5.8,
  bladeCount: 3,
  bladeThicknessMm: 12,
  shaftDiameterMm: 105,
  supportArmLengthM: 2.3,
  supportArmSectionMm: 75,
  cutInSpeedMs: 3.0,
  ratedSpeedMs: 12.0,
  cutOutSpeedMs: 24.0,
  maxRotorRpm: 165,
  cpNominal: 0.30,
  mechanicalEfficiency: 0.92,
  generatorEfficiency: 0.91,
  powerElectronicsEfficiency: 0.95,
  rotorInertiaKgM2: 18.5,
  bearingFrictionNm: 0.85,
  gearboxRatio: 21.8, // Couples ~165 RPM rotor max to 3,600 RPM generator reference
  generatorRatedRpmRef: 3600,
  generatorPoles: 4,
  generatorRatedVoltageV: 400,
  generatorPhases: 3,
  powerFactor: 0.96,
  dcBusVoltageV: 96,
  acBusVoltageV: 400,
  batteryVoltageV: 96,
  batteryBackupHours: 12,
  dailyLoadKwh: 24.0,
  batteryDoDLimit: 0.8,
  batteryRoundTripEff: 0.92,
  inverterCapacityW: 15000,
  solarCapacityW: 5000,
  solarPanelWattageW: 500,
  solarPanelVocV: 49.5,
  solarTiltDeg: 11,
  solarAzimuthDeg: 180,
  solarIrradiationKwhM2Day: 5.4,
  provenanceNote:
    'Preliminary 12 kW alternative configuration requiring larger rotor swept area, 3-phase 400V architecture & heavy foundation.',
};

export const DESIGN_PRESETS: Record<DesignRatingId, TurbineDesignConfig> = {
  '4kw': DESIGN_4KW,
  '12kw': DESIGN_12KW,
};

export const DEFAULT_INSTALLATION_CHECKLIST: InstallationChecklistItem[] = [
  { id: 'inst_1', stageNumber: 1, title: 'Site Inspection & Obstruction Survey (100 m LoS)', category: 'site', status: 'completed', requirementNote: 'Document surrounding trees/buildings and confirm true aerodynamic fetch.' },
  { id: 'inst_2', stageNumber: 2, title: 'Anemometer Wind-Resource Measurement Campaign', category: 'site', status: 'in_progress', requirementNote: 'Collect site-specific wind speed & shear at 25 ft / 10 m+.' },
  { id: 'inst_3', stageNumber: 3, title: 'Site Clearance & Soil Bearing Capacity Test', category: 'site', status: 'pending', requirementNote: 'Geotechnical soil bearing verification (kPa) before foundation pour.' },
  { id: 'inst_4', stageNumber: 4, title: 'Preliminary Foundation Design & Rebar Detailing', category: 'civil', status: 'pending', requirementNote: 'Requires structural engineer sign-off for overturning moment.' },
  { id: 'inst_5', stageNumber: 5, title: 'Foundation Excavation, Anchor Bolts & Concrete Cure', category: 'civil', status: 'pending', requirementNote: 'Minimum 28-day M25/M30 concrete curing check.' },
  { id: 'inst_6', stageNumber: 6, title: 'Tower Base Plate & Support Structure Erection', category: 'mechanical', status: 'pending', requirementNote: 'Check plumbness, level tolerance, and bolt torque specs.' },
  { id: 'inst_7', stageNumber: 7, title: 'Main Bearing & Shaft Alignment', category: 'mechanical', status: 'pending', requirementNote: 'Verify radial/axial runout and lubrication.' },
  { id: 'inst_8', stageNumber: 8, title: 'Archimedean Spiral Rotor Assembly & Static Balance', category: 'mechanical', status: 'pending', requirementNote: 'Torque-check all blade and support-arm fasteners.' },
  { id: 'inst_9', stageNumber: 9, title: 'Gearbox / Coupling & PMSG Generator Installation', category: 'mechanical', status: 'pending', requirementNote: 'Verify shaft coupling alignment and generator cooling clearance.' },
  { id: 'inst_10', stageNumber: 10, title: 'Electrical Enclosure (Rectifier, Wind Controller, Dump Load)', category: 'electrical', status: 'pending', requirementNote: 'IP65 weatherproofing and thermal ventilation check.' },
  { id: 'inst_11', stageNumber: 11, title: 'DC/AC Cable Routing & Conduit Protection', category: 'electrical', status: 'pending', requirementNote: 'Separate AC/DC conduits; verify voltage drop < 3%.' },
  { id: 'inst_12', stageNumber: 12, title: 'Earthing Pit & IS/IEC 62305 Lightning Protection', category: 'electrical', status: 'pending', requirementNote: 'Verify earth resistance < 2 Ω and SPD bonding.' },
  { id: 'inst_13', stageNumber: 13, title: 'Solar Array Mounting & Separate Solar MPPT Wiring', category: 'electrical', status: 'pending', requirementNote: 'Do NOT share wind generator input with solar MPPT.' },
  { id: 'inst_14', stageNumber: 14, title: 'Battery Bank, BMS & Hybrid Inverter Integration', category: 'electrical', status: 'pending', requirementNote: 'Verify DC isolators, fuses, and BMS cell balancing.' },
  { id: 'inst_15', stageNumber: 15, title: 'Emergency Stop, Mechanical Brake & Overspeed Test', category: 'commissioning', status: 'pending', requirementNote: 'Confirm dump-load engagement and brake lock under load.' },
  { id: 'inst_16', stageNumber: 16, title: 'No-Load Spin & Sensor Telemetry Calibration', category: 'commissioning', status: 'pending', requirementNote: 'Verify RPM, voltage, current, and anemometer freshness.' },
  { id: 'inst_17', stageNumber: 17, title: 'Controlled Load Testing & Power Curve Verification', category: 'commissioning', status: 'pending', requirementNote: 'Log actual vs predicted output across wind bins.' },
  { id: 'inst_18', stageNumber: 18, title: 'Final Safety Sign-Off & Handover Documentation', category: 'commissioning', status: 'pending', requirementNote: 'Archive baseline calibration & O&M manual.' },
];
