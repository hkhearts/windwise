export type ConfidenceLevel = 'High' | 'Moderate' | 'Low';
export type TurbineCategory = 'HAWT' | 'VAWT';
export type TerrainExposure = 'open_edge' | 'suburban_residential' | 'dense_rooftop';
export type ElectricalMode = 'off_grid_battery' | 'grid_tied_no_export';

export interface GeoLocationInfo {
  latitude: number;
  longitude: number;
  accuracyM: number;
  address: string;
  locality: string;
  city: string;
  district: string;
  state: string;
  country: string;
  elevationM: number | null;
  withinSivakasiBoundary: boolean;
  withinIndiaBoundary?: boolean;
  distanceFromSivakasiCenterKm: number;
  boundaryNote: string;
  source: string;
  capturedAt: string;
}

export interface WindSourceSummary {
  sourceName: string;
  sourceUrl: string;
  spatialResolution: string;
  observationPeriod: string;
  referenceHeightM: number;
  secondaryHeightM?: number;
  meanWindSpeed10mMs?: number;
  meanWindSpeed50mMs?: number;
  meanWindSpeed100mMs?: number;
  powerDensity50mWm2?: number;
  weibull10m?: { k: number; a: number };
  weibull50m?: { k: number; a: number };
  weibull100m?: { k: number; a: number };
  inferredShearAlpha?: number;
  meanTemperatureC?: number;
  meanPressureHpa?: number;
  meanHumidityPct?: number;
  airDensityKgM3?: number;
  dominantDirectionDeg?: number;
  directionSectorCounts?: number[];
  monthlyMeans50mMs?: number[];
  speedDistribution50mPct?: number[];
  dataQualityStatus: string;
  retrievedAt: string;
}

export interface NiweNearestGrid {
  latitude: number;
  longitude: number;
  heightM: number;
  meanWindSpeedMs: number;
  powerDensityWm2: number | null;
  weibullK: number | null;
  weibullA: number | null;
  spatialResolution: string;
  observationPeriod: string;
  sourceName: string;
  sourceUrl: string;
  distanceKm: number;
}

export interface WindAssessmentResponse {
  status: 'connected' | 'error';
  latitude: number;
  longitude: number;
  retrievedAt: string;
  nasaPower: WindSourceSummary | null;
  era5: WindSourceSummary | null;
  niweNearestGrid: NiweNearestGrid | null;
  niwePortalNote?: string;
  providerErrors?: string[];
  errorMessage?: string;
}

export interface PowerCurvePoint {
  windSpeedMs: number;
  powerW: number;
}

export interface TurbineModel {
  id: string;
  manufacturer: string;
  modelName: string;
  category: TurbineCategory;
  subtype: 'Three-Blade HAWT' | 'Savonius VAWT' | 'Darrieus VAWT' | 'H-Darrieus / Giromill VAWT' | 'Helical VAWT';
  ratedPowerKw: number;
  cutInMs: number;
  ratedSpeedMs: number;
  cutOutMs: number | null;
  survivalSpeedMs: number | null;
  rotorDiameterM: number;
  rotorHeightM: number | null;
  sweptAreaM2: number;
  recommendedHubHeightM: number;
  generatorType: string;
  outputType: 'AC' | 'DC_3PHASE_RECTIFIED';
  ratedVoltageV: number;
  voltageLabel: string;
  bladeCount: number;
  powerCurve: PowerCurvePoint[];
  powerCurveSourceNote: string;
  noiseDb: number | null;
  weightKg: number | null;
  warrantyYears: number | null;
  documentationUrl: string;
  estimatedPriceInr: number | null;
  priceStatus: 'india_market_indicative' | 'unavailable_pending_quote';
  turbulenceTolerance: 'low' | 'moderate' | 'high';
  maintenanceLevel: 'low' | 'moderate';
  isVerifiedDatasheet: boolean;
}

export interface EvaluatedTurbine {
  turbine: TurbineModel;
  hubHeightM: number;
  hubWindSpeedMs: number;
  weibullK: number;
  weibullA: number;
  grossAepKwh: number;
  netAepKwh: number;
  capacityFactorPct: number;
  theoreticalWindPowerAtMeanW: number;
  suitabilityScore: number;
  estimatedInstalledCostInr: number;
  costBasisNote: string;
}

export interface RecommendationResult {
  recommendedCategory: TurbineCategory | 'NONE';
  recommendedSubtype: string;
  recommendedModel: EvaluatedTurbine | null;
  bestHawt: EvaluatedTurbine;
  bestVawt: EvaluatedTurbine;
  allEvaluated: EvaluatedTurbine[];
  viabilityMessage: string;
  suitabilityStatus: 'Recommended' | 'Best Available Option' | 'Marginally Suitable' | 'Not Recommended';
  isWindRecommended: boolean;
  hawtScore: number;
  vawtScore: number;
  confidence: ConfidenceLevel;
  confidenceReasons: string[];
  estimatedHubHeightM: number;
  openFieldHubSpeedMs: number;
  obstructionDeratedHubSpeedMs: number;
  siteAlphaUsed: number;
  roughnessZ0UsedM: number;
  obstructionFactor: number;
  assessedAt: string;
  scoringWeights: {
    energyYield: number;
    cutInMatch: number;
    turbulenceFit: number;
    noiseMaintenance: number;
    costEffectiveness: number;
  };
  reasoning: string[];
}

export interface ResidentialProfile {
  monthlyConsumptionKwh: number | null;
  monthlyBillInr: number | null;
  residentsCount: number;
  majorAppliances: string[];
  avgDailyUsageHours: number;
  gridConnected: boolean;
  customTariffInrPerKwh: number | null;
  electricalMode: ElectricalMode;
  terrainExposure: TerrainExposure;
  proposedHubHeightM: number;
  rooftopOrGround: 'rooftop' | 'ground';
  netMeteringVerified: boolean;
}

export interface CableLineItem {
  id: string;
  segment: string;
  material: 'Copper (Cu) XLPE/PVC' | 'Bare Copper / GI';
  lengthM: number;
  voltageV: number;
  designCurrentA: number;
  crossSectionMm2: number;
  ampacityA: number;
  voltageDropV: number;
  voltageDropPct: number;
  materialCostInr: number;
  labourCostInr: number;
  totalCostInr: number;
  standardRef: string;
}

export interface ProtectionComponent {
  name: string;
  specification: string;
  quantity: number;
  unit: string;
  unitPriceInr: number;
  totalPriceInr: number;
  sourceNote: string;
  required: boolean;
}

export interface BoqItem {
  serialNo: number;
  category: string;
  material: string;
  specification: string;
  quantity: number;
  unit: string;
  unitCostInr: number;
  totalCostInr: number;
  sourceStatus: string;
}

export interface EngineeringSuiteResult {
  location: GeoLocationInfo;
  windData: WindAssessmentResponse;
  recommendation: RecommendationResult;
  profile: ResidentialProfile;
  energy: {
    hourlyAvgKwh: number;
    dailyAvgKwh: number;
    monthlyBreakdownKwh: number[];
    annualGrossKwh: number;
    annualNetKwh: number;
    indicativeLowKwh: number;
    indicativeHighKwh: number;
    capacityFactorPct: number;
    lossesBreakdown: {
      controllerInverterPct: number;
      wiringLossPct: number;
      availabilityLossPct: number;
      turbulenceWakeLossPct: number;
    };
  };
  electrical: {
    systemVoltageV: number;
    designCurrentA: number;
    rectifierRequired: boolean;
    controllerRatingA: number;
    batteryRequired: boolean;
    batteryCapacityAh: number;
    batteryVoltageV: number;
    inverterSizeKw: number;
    powerFlowStages: string[];
    cables: CableLineItem[];
    totalWiringMaterialInr: number;
    totalWiringLabourInr: number;
    totalWiringCostInr: number;
    protectionComponents: ProtectionComponent[];
    totalProtectionCostInr: number;
  };
  structural: {
    mountType: 'rooftop' | 'ground';
    towerHeightM: number;
    towerType: string;
    designGustSpeedMs: number;
    estimatedThrustN: number;
    baseOverturningMomentNm: number;
    foundationNote: string;
    clearanceNote: string;
    vibrationNote: string;
  };
  boq: {
    items: BoqItem[];
    subtotalInr: number;
    taxesGstInr: number;
    installationChargesInr: number;
    contingencyInr: number;
    grandTotalInr: number;
  };
  consumptionAndSavings: {
    monthlyDemandKwh: number;
    biMonthlyDemandKwh: number;
    demandSource: 'user_kwh' | 'estimated_from_bill';
    tariffBasisNote: string;
    currentBiMonthlyBillInr: number;
    currentMonthlyBillInr: number;
    avgMonthlyWindGenKwh: number;
    directlyUsableMonthlyKwh: number;
    excessUncreditedMonthlyKwh: number;
    residualGridMonthlyKwh: number;
    demandCoveredPct: number;
    newBiMonthlyBillInr: number;
    monthlySavingsInr: number;
    annualSavingsInr: number;
    annualMaintenanceInr: number;
    netAnnualBenefitInr: number;
  };
  financial: {
    initialInvestmentInr: number;
    annualMaintenanceInr: number;
    netAnnualBenefitInr: number;
    simplePaybackYears: number | null;
    isViable: boolean;
    viabilitySummary: string;
    projection10Year: Array<{
      year: number;
      tariffEscalatedFactor: number;
      annualSavingsInr: number;
      annualMaintenanceInr: number;
      replacementCostInr: number;
      cumulativeCashflowInr: number;
    }>;
  };
  calculatedAt: string;
}

export interface SavedAssessment {
  id: string;
  title: string;
  location: GeoLocationInfo;
  windData: WindAssessmentResponse;
  recommendation: RecommendationResult;
  profile: ResidentialProfile;
  suite: EngineeringSuiteResult;
  createdAt: string;
  dataSourceTag: 'live_api' | 'cached_offline';
}
