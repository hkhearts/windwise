import type {
  BoqItem,
  CableLineItem,
  EngineeringSuiteResult,
  GeoLocationInfo,
  PowerCurvePoint,
  ProtectionComponent,
  RecommendationResult,
  ResidentialProfile,
  TerrainExposure,
  TurbineModel,
  WindAssessmentResponse,
} from './types';

export const DEFAULT_RESIDENTIAL_PROFILE: ResidentialProfile = {
  monthlyConsumptionKwh: 320,
  monthlyBillInr: null,
  residentsCount: 4,
  majorAppliances: ['LED Lighting', 'Ceiling Fans (4)', 'Refrigerator', 'TV', 'Water Pump'],
  avgDailyUsageHours: 14,
  gridConnected: true,
  customTariffInrPerKwh: null,
  electricalMode: 'off_grid_battery',
  terrainExposure: 'suburban_residential',
  proposedHubHeightM: 9.0,
  rooftopOrGround: 'rooftop',
  netMeteringVerified: false,
};

/**
 * Terrain surface parameters (roughness z0, shear exponent alpha, and rooftop/turbulence derating factor).
 * Grounded in IEC 61400-2 / Davenport roughness guidance; clearly flagged as preliminary estimates.
 */
export function getTerrainParameters(exposure: TerrainExposure): {
  alpha: number;
  z0M: number;
  obstructionFactor: number;
  label: string;
} {
  switch (exposure) {
    case 'open_edge':
      return { alpha: 0.16, z0M: 0.08, obstructionFactor: 0.94, label: 'Open Residential Fringe / Clear Fetch' };
    case 'suburban_residential':
      return { alpha: 0.24, z0M: 0.35, obstructionFactor: 0.84, label: 'Suburban Residential (Low-Rise Buildings & Trees)' };
    case 'dense_rooftop':
      return { alpha: 0.31, z0M: 0.8, obstructionFactor: 0.72, label: 'Dense Urban Rooftop (High Obstruction & Turbulence)' };
  }
}

export function adjustWindSpeedHeight(params: {
  vRefMs: number;
  hRefM: number;
  hTargetM: number;
  alpha: number;
}): number {
  const v = Math.max(0, params.vRefMs);
  const h1 = Math.max(1, params.hRefM);
  const h2 = Math.max(1.5, params.hTargetM);
  return v * Math.pow(h2 / h1, params.alpha);
}

export function theoreticalWindPowerW(rhoKgM3: number, sweptAreaM2: number, speedMs: number): number {
  return 0.5 * Math.max(0.5, rhoKgM3) * Math.max(0, sweptAreaM2) * Math.pow(Math.max(0, speedMs), 3);
}

export function weibullPdf(v: number, k: number, a: number): number {
  if (v <= 0 || k <= 0 || a <= 0) return 0;
  return (k / a) * Math.pow(v / a, k - 1) * Math.exp(-Math.pow(v / a, k));
}

export function scaleWeibullToHeight(params: {
  aRef: number;
  kRef: number;
  hRefM: number;
  hTargetM: number;
  alpha: number;
  obstructionFactor: number;
}): { k: number; a: number } {
  const { aRef, kRef, hRefM, hTargetM, alpha, obstructionFactor } = params;
  const aScaled = adjustWindSpeedHeight({ vRefMs: aRef, hRefM, hTargetM, alpha }) * obstructionFactor;
  // Justus-Mikhail gentle shape adjustment with height
  const kScaled = Math.max(1.15, Math.min(3.8, kRef * (1 - 0.03 * Math.log(hRefM / Math.max(1.5, hTargetM)))));
  return { k: Number(kScaled.toFixed(3)), a: Number(aScaled.toFixed(3)) };
}

export function interpolatePowerCurveW(curve: PowerCurvePoint[], speedMs: number): number {
  if (!curve || curve.length === 0) return 0;
  const sorted = [...curve].sort((x, y) => x.windSpeedMs - y.windSpeedMs);
  if (speedMs <= sorted[0].windSpeedMs) return 0;
  if (speedMs >= sorted[sorted.length - 1].windSpeedMs) return 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    const p0 = sorted[i];
    const p1 = sorted[i + 1];
    if (speedMs >= p0.windSpeedMs && speedMs <= p1.windSpeedMs) {
      const t = (speedMs - p0.windSpeedMs) / Math.max(1e-6, p1.windSpeedMs - p0.windSpeedMs);
      return Math.max(0, p0.powerW + t * (p1.powerW - p0.powerW));
    }
  }
  return 0;
}

/**
 * Integrates actual turbine power curve across Weibull probability density (never rated × 24 h!).
 */
export function integrateAnnualEnergyKwh(params: {
  turbine: TurbineModel;
  weibullK: number;
  weibullA: number;
  airDensityKgM3: number;
  availabilityFactor?: number;
  electricalLossFactor?: number;
}): { grossAepKwh: number; netAepKwh: number; capacityFactorPct: number } {
  const { turbine, weibullK, weibullA, airDensityKgM3 } = params;
  const dv = 0.25;
  const densityRatio = Math.max(0.82, Math.min(1.15, airDensityKgM3 / 1.225));
  let expectedWatts = 0;

  for (let v = 0.25; v <= 32.0; v += dv) {
    const pW = interpolatePowerCurveW(turbine.powerCurve, v) * densityRatio;
    const prob = weibullPdf(v, weibullK, weibullA) * dv;
    expectedWatts += pW * prob;
  }

  const grossAepKwh = (expectedWatts * 8760) / 1000;
  const availability = params.availabilityFactor ?? 0.94;
  const elecFactor = params.electricalLossFactor ?? 0.86; // controller + inverter + cable + turbulence
  const netAepKwh = grossAepKwh * availability * elecFactor;
  const capacityFactorPct = (netAepKwh / Math.max(0.01, turbine.ratedPowerKw * 8760)) * 100;

  return {
    grossAepKwh: Number(grossAepKwh.toFixed(1)),
    netAepKwh: Number(netAepKwh.toFixed(1)),
    capacityFactorPct: Number(capacityFactorPct.toFixed(2)),
  };
}

/**
 * Exact TANGEDCO / TNPDCL LT-I-A Bi-Monthly Domestic Telescopic Tariff (INR).
 * Source verified: <=500 units gets 200 free units; >500 units gets 100 free units.
 */
export function computeTangedcoBiMonthlyBill(biMonthlyUnitsKwh: number): number {
  const u = Math.max(0, biMonthlyUnitsKwh);
  if (u <= 500) {
    let bill = 0;
    if (u > 200) bill += Math.min(200, u - 200) * 4.7;
    if (u > 400) bill += Math.min(100, u - 400) * 6.3;
    return Number(bill.toFixed(2));
  }
  let bill = 0;
  if (u > 100) bill += Math.min(300, u - 100) * 4.7;
  if (u > 400) bill += Math.min(100, u - 400) * 6.3;
  if (u > 500) bill += Math.min(100, u - 500) * 8.4;
  if (u > 600) bill += Math.min(200, u - 600) * 9.45;
  if (u > 800) bill += Math.min(200, u - 800) * 10.5;
  if (u > 1000) bill += (u - 1000) * 11.55;
  return Number(bill.toFixed(2));
}

export function estimateBiMonthlyUnitsFromBill(monthlyBillInr: number): number {
  const targetBi = Math.max(0, monthlyBillInr) * 2;
  let lo = 0;
  let hi = 4000;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) * 0.5;
    if (computeTangedcoBiMonthlyBill(mid) < targetBi) lo = mid;
    else hi = mid;
  }
  return Math.round((lo + hi) * 0.5);
}

/**
 * IS 732 / IEC 60364 Copper cable selection based on design current, voltage & max voltage drop.
 */
const COPPER_CABLE_TABLE = [
  { mm2: 2.5, ampacityA: 24, ohmPerKm: 7.41, pricePerMInr: 58 },
  { mm2: 4.0, ampacityA: 32, ohmPerKm: 4.61, pricePerMInr: 86 },
  { mm2: 6.0, ampacityA: 41, ohmPerKm: 3.08, pricePerMInr: 125 },
  { mm2: 10.0, ampacityA: 57, ohmPerKm: 1.83, pricePerMInr: 210 },
  { mm2: 16.0, ampacityA: 76, ohmPerKm: 1.15, pricePerMInr: 330 },
  { mm2: 25.0, ampacityA: 101, ohmPerKm: 0.727, pricePerMInr: 515 },
];

export function sizeCopperCable(params: {
  id: string;
  segment: string;
  currentA: number;
  voltageV: number;
  lengthM: number;
  maxDropPct: number;
  labourPerMInr?: number;
}): CableLineItem {
  const reqCurrent = Math.max(1, params.currentA * 1.25); // 25% continuous duty margin
  let chosen = COPPER_CABLE_TABLE[COPPER_CABLE_TABLE.length - 1];
  for (const row of COPPER_CABLE_TABLE) {
    // Round-trip resistance (2 * L)
    const vDrop = (2 * params.lengthM * row.ohmPerKm * params.currentA) / 1000;
    const dropPct = (vDrop / Math.max(1, params.voltageV)) * 100;
    if (row.ampacityA >= reqCurrent && dropPct <= params.maxDropPct) {
      chosen = row;
      break;
    }
  }
  const voltageDropV = (2 * params.lengthM * chosen.ohmPerKm * params.currentA) / 1000;
  const voltageDropPct = (voltageDropV / Math.max(1, params.voltageV)) * 100;
  const materialCostInr = Math.round(params.lengthM * chosen.pricePerMInr);
  const labourCostInr = Math.round(params.lengthM * (params.labourPerMInr ?? 35));

  return {
    id: params.id,
    segment: params.segment,
    material: 'Copper (Cu) XLPE/PVC',
    lengthM: params.lengthM,
    voltageV: params.voltageV,
    designCurrentA: Number(params.currentA.toFixed(2)),
    crossSectionMm2: chosen.mm2,
    ampacityA: chosen.ampacityA,
    voltageDropV: Number(voltageDropV.toFixed(2)),
    voltageDropPct: Number(voltageDropPct.toFixed(2)),
    materialCostInr,
    labourCostInr,
    totalCostInr: materialCostInr + labourCostInr,
    standardRef: 'IS 732 / IEC 60364 (Cu, 2-core round-trip drop check)',
  };
}

export function buildEngineeringSuite(params: {
  location: GeoLocationInfo;
  windData: WindAssessmentResponse;
  recommendation: RecommendationResult;
  profile: ResidentialProfile;
}): EngineeringSuiteResult {
  const { location, windData, recommendation, profile } = params;
  const chosenEval = recommendation.recommendedModel ?? recommendation.bestVawt;
  const turbine = chosenEval.turbine;
  const ratedW = turbine.ratedPowerKw * 1000;
  const sysV = turbine.outputType === 'AC' ? 230 : Math.max(24, turbine.ratedVoltageV);
  const designCurrentA = ratedW / Math.max(12, sysV);
  const rectifierRequired = turbine.outputType === 'DC_3PHASE_RECTIFIED';
  const batteryRequired = profile.electricalMode === 'off_grid_battery';

  // Energy Generation breakdown scaled by actual NASA monthly wind profile when available
  const monthlyMeans = windData.nasaPower?.monthlyMeans50mMs;
  const rawWeights =
    monthlyMeans && monthlyMeans.length === 12
      ? monthlyMeans.map((v) => Math.max(0.2, Math.pow(v, 2.2)))
      : [0.7, 0.65, 0.72, 0.8, 1.15, 1.5, 1.6, 1.4, 1.0, 0.75, 0.82, 0.7];
  const weightSum = rawWeights.reduce((s, v) => s + v, 0);
  const annualNetKwh = chosenEval.netAepKwh;
  const monthlyBreakdownKwh = rawWeights.map((w) =>
    Number(((w / weightSum) * annualNetKwh).toFixed(1))
  );

  // Electrical components & cables
  const controllerRatingA = Math.ceil((designCurrentA * 1.35) / 10) * 10;
  const batteryVoltageV = turbine.ratedPowerKw >= 1.5 ? 48 : 24;
  const batteryCapacityAh = batteryRequired
    ? Math.max(100, Math.round((chosenEval.netAepKwh / 365) * 1000 * 1.5 / (batteryVoltageV * 0.6)))
    : 0;
  const inverterSizeKw = Math.max(1.0, Math.ceil(turbine.ratedPowerKw * 1.25 * 2) / 2);

  const cables: CableLineItem[] = [
    sizeCopperCable({
      id: 'C1',
      segment: 'Generator to Controller / Rectifier Feeder',
      currentA: designCurrentA,
      voltageV: sysV,
      lengthM: profile.proposedHubHeightM + 8,
      maxDropPct: 3.0,
    }),
    ...(batteryRequired
      ? [
          sizeCopperCable({
            id: 'C2',
            segment: 'Charge Controller to Battery Bank',
            currentA: ratedW / batteryVoltageV,
            voltageV: batteryVoltageV,
            lengthM: 4,
            maxDropPct: 1.5,
          }),
          sizeCopperCable({
            id: 'C3',
            segment: 'Battery Bank to Hybrid Inverter',
            currentA: (inverterSizeKw * 1000) / batteryVoltageV,
            voltageV: batteryVoltageV,
            lengthM: 3,
            maxDropPct: 1.5,
          }),
        ]
      : []),
    sizeCopperCable({
      id: 'C4',
      segment: 'Inverter / Grid-Tie to Residential DB',
      currentA: (inverterSizeKw * 1000) / 230,
      voltageV: 230,
      lengthM: 12,
      maxDropPct: 2.0,
    }),
  ];

  // Dedicated earthing conductor
  const earthLengthM = profile.proposedHubHeightM + 10;
  const earthMat = Math.round(earthLengthM * 95);
  const earthLab = Math.round(earthLengthM * 30);
  cables.push({
    id: 'C5',
    segment: 'Protective Earthing & Lightning Down-Conductor',
    material: 'Bare Copper / GI',
    lengthM: earthLengthM,
    voltageV: 0,
    designCurrentA: 0,
    crossSectionMm2: 16,
    ampacityA: 100,
    voltageDropV: 0,
    voltageDropPct: 0,
    materialCostInr: earthMat,
    labourCostInr: earthLab,
    totalCostInr: earthMat + earthLab,
    standardRef: 'IS 3043 / IEC 62305 Lightning & Earth Practice',
  });

  const totalWiringMaterialInr = cables.reduce((s, c) => s + c.materialCostInr, 0);
  const totalWiringLabourInr = cables.reduce((s, c) => s + c.labourCostInr, 0);
  const totalWiringCostInr = totalWiringMaterialInr + totalWiringLabourInr;

  const protectionComponents: ProtectionComponent[] = [
    {
      name: rectifierRequired ? '3-Phase Bridge Rectifier + Heatsink' : 'AC Integrated Disconnect',
      specification: rectifierRequired ? `${Math.ceil(designCurrentA * 1.5)}A, 600V` : '230V AC 2P Isolator',
      quantity: 1,
      unit: 'Nos',
      unitPriceInr: rectifierRequired ? 3800 : 1650,
      totalPriceInr: rectifierRequired ? 3800 : 1650,
      sourceNote: 'Indicative India electrical catalog estimate (verify quote)',
      required: true,
    },
    {
      name: 'MPPT Wind Charge Controller (with Dump Load)',
      specification: `${turbine.ratedPowerKw} kW, ${sysV} V, ${controllerRatingA} A`,
      quantity: 1,
      unit: 'Nos',
      unitPriceInr: Math.round(12000 + turbine.ratedPowerKw * 8500),
      totalPriceInr: Math.round(12000 + turbine.ratedPowerKw * 8500),
      sourceNote: 'Indicative India market range',
      required: true,
    },
    {
      name: 'DC/AC MCB & Fuse Protection Set',
      specification: `${Math.ceil(designCurrentA * 1.3)}A DC + 32A AC C-Curve`,
      quantity: 2,
      unit: 'Set',
      unitPriceInr: 1850,
      totalPriceInr: 3700,
      sourceNote: 'Indicative standard switchgear estimate',
      required: true,
    },
    {
      name: 'Type 2 Surge Protection Device (SPD)',
      specification: 'DC/AC SPD 20/40 kA (8/20 µs)',
      quantity: 2,
      unit: 'Nos',
      unitPriceInr: 2200,
      totalPriceInr: 4400,
      sourceNote: 'IS/IEC 61643-11 indicative price',
      required: true,
    },
    {
      name: 'Copper Bonded Earthing Kit (3 Rods + Chemical Pit)',
      specification: 'IS 3043 compliant low-impedance earth pits',
      quantity: 1,
      unit: 'Lot',
      unitPriceInr: 8500,
      totalPriceInr: 8500,
      sourceNote: 'Indicative installation contractor rate',
      required: true,
    },
    {
      name: 'Lightning Arrestor (ESE / Franklin Air Terminal)',
      specification: 'Mounted above turbine tip sweep envelope',
      quantity: 1,
      unit: 'Nos',
      unitPriceInr: 5500,
      totalPriceInr: 5500,
      sourceNote: 'Indicative safety allowance',
      required: true,
    },
    {
      name: 'IP65 Junction Box & Weatherproof Enclosure',
      specification: 'Polycarbonate / Powder-coated Steel DB',
      quantity: 1,
      unit: 'Set',
      unitPriceInr: 4200,
      totalPriceInr: 4200,
      sourceNote: 'Indicative electrical hardware',
      required: true,
    },
    {
      name: 'Energy & Voltage Telemetry Meter',
      specification: 'Bidirectional / Generation kWh Logger',
      quantity: 1,
      unit: 'Nos',
      unitPriceInr: 3600,
      totalPriceInr: 3600,
      sourceNote: 'Indicative monitoring device',
      required: true,
    },
  ];
  const totalProtectionCostInr = protectionComponents.reduce((s, p) => s + p.totalPriceInr, 0);

  // Structural & Mechanical calculations
  const designGustSpeedMs = 39.0; // IS 875 Part 3 indicative inland TN basic wind speed band (~39 m/s)
  const rho = windData.nasaPower?.airDensityKgM3 ?? 1.15;
  const estimatedThrustN = 0.5 * rho * turbine.sweptAreaM2 * designGustSpeedMs * designGustSpeedMs * 1.1;
  const towerH = profile.proposedHubHeightM;
  const baseOverturningMomentNm = estimatedThrustN * towerH;

  // BOQ (all 16 material categories clearly tagged with source/assumption status)
  const turbineUnitCost =
    turbine.estimatedPriceInr ??
    Math.round(95000 * Math.pow(Math.max(0.4, turbine.ratedPowerKw), 0.78));
  const turbinePriceLabel =
    turbine.priceStatus === 'india_market_indicative'
      ? 'India market indicative range (verify dealer quote)'
      : 'Planning allowance — verified INR vendor quote required';
  const towerCost = Math.round(22000 + towerH * 3600);
  const foundationCost = profile.rooftopOrGround === 'ground' ? 28000 : 18000;
  const batteryCost = batteryRequired
    ? Math.round((batteryCapacityAh * batteryVoltageV) * 14.5) // ~₹14.5/Wh indicative tubular/LFP planning rate
    : 0;
  const inverterCost = Math.round(14000 + inverterSizeKw * 11000);

  const boqItems: BoqItem[] = [
    { serialNo: 1, category: 'Wind Turbine Assembly', material: `${turbine.manufacturer} ${turbine.modelName}`, specification: `${turbine.category} ${turbine.ratedPowerKw} kW, Ø${turbine.rotorDiameterM} m`, quantity: 1, unit: 'Set', unitCostInr: turbineUnitCost, totalCostInr: turbineUnitCost, sourceStatus: turbinePriceLabel },
    { serialNo: 2, category: 'Generator Components', material: 'Integrated PMSG Assembly', specification: turbine.generatorType, quantity: 1, unit: 'Included', unitCostInr: 0, totalCostInr: 0, sourceStatus: 'Included in turbine assembly' },
    { serialNo: 3, category: 'Tower & Structural', material: `${profile.rooftopOrGround === 'rooftop' ? 'Anti-Vibration Rooftop Stub Mast' : 'Guyed/Tubular Steel Monopole'}`, specification: `${towerH} m Hub Height, Hot-Dip Galvanized`, quantity: 1, unit: 'Set', unitCostInr: towerCost, totalCostInr: towerCost, sourceStatus: 'Planning estimate (structural engineer verification required)' },
    { serialNo: 4, category: 'Foundation / Mounts', material: profile.rooftopOrGround === 'ground' ? 'RCC Pedestal & Anchor Cage' : 'Base Plate, Chemical Anchors & Dampers', specification: 'Site soil/slab load check required', quantity: 1, unit: 'Lot', unitCostInr: foundationCost, totalCostInr: foundationCost, sourceStatus: 'Planning estimate' },
    { serialNo: 5, category: 'Electrical Cables', material: 'Cu XLPE/PVC Feeder & Earthing Set', specification: `${cables.length} runs sized per IS 732`, quantity: 1, unit: 'Lot', unitCostInr: totalWiringMaterialInr, totalCostInr: totalWiringMaterialInr, sourceStatus: 'Calculated from current/drop' },
    { serialNo: 6, category: 'Rectifier & Controller', material: 'MPPT Wind Charge Controller + Rectifier', specification: `${controllerRatingA} A, ${sysV} V with Dump Load`, quantity: 1, unit: 'Set', unitCostInr: protectionComponents[0].totalPriceInr + protectionComponents[1].totalPriceInr, totalCostInr: protectionComponents[0].totalPriceInr + protectionComponents[1].totalPriceInr, sourceStatus: 'Indicative India market range' },
    { serialNo: 7, category: 'Battery Bank', material: batteryRequired ? `Deep-Cycle Storage (${batteryVoltageV}V ${batteryCapacityAh}Ah)` : 'Not Required (Grid-Tied Mode)', specification: batteryRequired ? 'Tubular / LiFePO4 planning allowance' : 'N/A', quantity: batteryRequired ? 1 : 0, unit: 'Bank', unitCostInr: batteryCost, totalCostInr: batteryCost, sourceStatus: batteryRequired ? 'Planning estimate (optional)' : 'Excluded per configuration' },
    { serialNo: 8, category: 'Inverter', material: 'Hybrid / Grid-Tie Sine Wave Inverter', specification: `${inverterSizeKw} kW, 230 V AC 50 Hz`, quantity: 1, unit: 'Nos', unitCostInr: inverterCost, totalCostInr: inverterCost, sourceStatus: 'Indicative India market range' },
    { serialNo: 9, category: 'Circuit Protection', material: 'MCBs, Fuses & Type 2 SPDs', specification: 'AC/DC isolation & surge arrestors', quantity: 1, unit: 'Lot', unitCostInr: protectionComponents[2].totalPriceInr + protectionComponents[3].totalPriceInr, totalCostInr: protectionComponents[2].totalPriceInr + protectionComponents[3].totalPriceInr, sourceStatus: 'Indicative switchgear estimate' },
    { serialNo: 10, category: 'Earthing Materials', material: 'Copper-Bonded Rods & Chemical Pit', specification: 'IS 3043 earthing lot', quantity: 1, unit: 'Lot', unitCostInr: 8500, totalCostInr: 8500, sourceStatus: 'Indicative rate' },
    { serialNo: 11, category: 'Lightning Protection', material: 'Air Terminal & Insulators', specification: 'Above rotor sweep height', quantity: 1, unit: 'Set', unitCostInr: 5500, totalCostInr: 5500, sourceStatus: 'Indicative safety allowance' },
    { serialNo: 12, category: 'Junction Boxes', material: 'IP65 Weatherproof Enclosures', specification: 'Outdoor UV-stabilized', quantity: 1, unit: 'Set', unitCostInr: 4200, totalCostInr: 4200, sourceStatus: 'Indicative hardware' },
    { serialNo: 13, category: 'Connectors', material: 'MC4 / Ring Lugs / Glands', specification: 'Weatherproof terminations', quantity: 1, unit: 'Lot', unitCostInr: 2400, totalCostInr: 2400, sourceStatus: 'Planning allowance' },
    { serialNo: 14, category: 'Mounting Accessories', material: 'Fasteners, Clamps & Vibration Pads', specification: 'SS304 hardware kit', quantity: 1, unit: 'Lot', unitCostInr: 3800, totalCostInr: 3800, sourceStatus: 'Planning allowance' },
    { serialNo: 15, category: 'Monitoring Equipment', material: 'kWh Generation & Voltage Meter', specification: 'Digital panel meter', quantity: 1, unit: 'Nos', unitCostInr: 3600, totalCostInr: 3600, sourceStatus: 'Indicative hardware' },
    { serialNo: 16, category: 'Installation Consumables', material: 'Conduits, Cable Ties, Sealant, Paint', specification: 'Site completion lot', quantity: 1, unit: 'Lot', unitCostInr: 3500, totalCostInr: 3500, sourceStatus: 'Planning allowance' },
  ];

  const subtotalInr = boqItems.reduce((s, r) => s + r.totalCostInr, 0);
  const taxesGstInr = Math.round(subtotalInr * 0.12); // Indicative 12% renewable energy GST slab (verify current HSN)
  const installationChargesInr = Math.round(18000 + totalWiringLabourInr);
  const contingencyInr = Math.round((subtotalInr + installationChargesInr) * 0.05);
  const grandTotalInr = subtotalInr + taxesGstInr + installationChargesInr + contingencyInr;

  // Consumption & Savings — state-aware (TNPDCL LT-I-A inside Tamil Nadu, indicative ₹6.50/kWh elsewhere)
  const isTamilNadu = (location.state || '').toLowerCase().includes('tamil nadu') || location.withinSivakasiBoundary;
  const fallbackFlatTariff = 6.5;
  const monthlyDemandKwh =
    profile.monthlyConsumptionKwh && profile.monthlyConsumptionKwh > 0
      ? profile.monthlyConsumptionKwh
      : profile.monthlyBillInr && profile.monthlyBillInr > 0
        ? Math.max(
            20,
            Math.round(
              isTamilNadu
                ? estimateBiMonthlyUnitsFromBill(profile.monthlyBillInr) / 2
                : profile.monthlyBillInr / fallbackFlatTariff
            )
          )
        : 320;
  const biMonthlyDemandKwh = monthlyDemandKwh * 2;
  const demandSource: 'user_kwh' | 'estimated_from_bill' =
    profile.monthlyConsumptionKwh && profile.monthlyConsumptionKwh > 0
      ? 'user_kwh'
      : 'estimated_from_bill';

  const currentBiMonthlyBillInr =
    profile.customTariffInrPerKwh && profile.customTariffInrPerKwh > 0
      ? Number((biMonthlyDemandKwh * profile.customTariffInrPerKwh).toFixed(2))
      : isTamilNadu
        ? computeTangedcoBiMonthlyBill(biMonthlyDemandKwh)
        : Number((biMonthlyDemandKwh * fallbackFlatTariff).toFixed(2));

  const avgMonthlyWindGenKwh = Number((annualNetKwh / 12).toFixed(1));
  // Conservative self-consumption factor (75% with battery, 55% direct grid-tied without verified export)
  const selfConsumeRatio = profile.netMeteringVerified
    ? 1.0
    : batteryRequired
      ? 0.78
      : 0.58;
  const directlyUsableMonthlyKwh = Number(
    Math.min(monthlyDemandKwh, avgMonthlyWindGenKwh * selfConsumeRatio).toFixed(1)
  );
  const excessUncreditedMonthlyKwh = Number(
    Math.max(0, avgMonthlyWindGenKwh - directlyUsableMonthlyKwh).toFixed(1)
  );
  const residualGridMonthlyKwh = Number(
    Math.max(0, monthlyDemandKwh - directlyUsableMonthlyKwh).toFixed(1)
  );

  const newBiMonthlyBillInr =
    profile.customTariffInrPerKwh && profile.customTariffInrPerKwh > 0
      ? Number((residualGridMonthlyKwh * 2 * profile.customTariffInrPerKwh).toFixed(2))
      : isTamilNadu
        ? computeTangedcoBiMonthlyBill(residualGridMonthlyKwh * 2)
        : Number((residualGridMonthlyKwh * 2 * fallbackFlatTariff).toFixed(2));

  const monthlySavingsInr = Number(Math.max(0, (currentBiMonthlyBillInr - newBiMonthlyBillInr) / 2).toFixed(2));
  const annualSavingsInr = Number((monthlySavingsInr * 12).toFixed(2));
  const annualMaintenanceInr = Math.round(grandTotalInr * 0.015);
  const netAnnualBenefitInr = Number((annualSavingsInr - annualMaintenanceInr).toFixed(2));

  const simplePaybackYears =
    netAnnualBenefitInr > 0 ? Number((grandTotalInr / netAnnualBenefitInr).toFixed(1)) : null;

  const isViable = simplePaybackYears !== null && simplePaybackYears <= 12 && recommendation.isWindRecommended;

  // 10-year cashflow projection (5% annual tariff escalation assumed, battery replacement Yr 6 if off-grid)
  let cum = -grandTotalInr;
  const projection10Year = Array.from({ length: 10 }, (_, idx) => {
    const year = idx + 1;
    const esc = Math.pow(1.05, year - 1);
    const yrSavings = Math.round(annualSavingsInr * esc);
    const yrMaint = Math.round(annualMaintenanceInr * Math.pow(1.03, year - 1));
    const rep = batteryRequired && year === 6 ? Math.round(batteryCost * 0.85) : 0;
    cum += yrSavings - yrMaint - rep;
    return {
      year,
      tariffEscalatedFactor: Number(esc.toFixed(2)),
      annualSavingsInr: yrSavings,
      annualMaintenanceInr: yrMaint,
      replacementCostInr: rep,
      cumulativeCashflowInr: Math.round(cum),
    };
  });

  return {
    location,
    windData,
    recommendation,
    profile,
    energy: {
      hourlyAvgKwh: Number((annualNetKwh / 8760).toFixed(4)),
      dailyAvgKwh: Number((annualNetKwh / 365).toFixed(2)),
      monthlyBreakdownKwh,
      annualGrossKwh: chosenEval.grossAepKwh,
      annualNetKwh,
      indicativeLowKwh: Number((annualNetKwh * 0.8).toFixed(1)),
      indicativeHighKwh: Number((annualNetKwh * 1.18).toFixed(1)),
      capacityFactorPct: chosenEval.capacityFactorPct,
      lossesBreakdown: {
        controllerInverterPct: 8.5,
        wiringLossPct: 2.5,
        availabilityLossPct: 6.0,
        turbulenceWakeLossPct: Math.round((1 - recommendation.obstructionFactor) * 100),
      },
    },
    electrical: {
      systemVoltageV: sysV,
      designCurrentA: Number(designCurrentA.toFixed(2)),
      rectifierRequired,
      controllerRatingA,
      batteryRequired,
      batteryCapacityAh,
      batteryVoltageV,
      inverterSizeKw,
      powerFlowStages: batteryRequired
        ? ['Wind Turbine', 'Generator', rectifierRequired ? 'Rectifier' : 'AC Bus', 'Wind Charge Controller', 'Battery Bank', 'Inverter', 'Residential DB', 'Household Loads']
        : ['Wind Turbine', 'Generator', 'Grid-Tie Inverter & Protection', 'Residential DB', 'Household Loads'],
      cables,
      totalWiringMaterialInr,
      totalWiringLabourInr,
      totalWiringCostInr,
      protectionComponents,
      totalProtectionCostInr,
    },
    structural: {
      mountType: profile.rooftopOrGround,
      towerHeightM: towerH,
      towerType: profile.rooftopOrGround === 'rooftop' ? 'Anti-vibration Stub Mast + Guy/Brace' : 'Tubular Galvanized Monopole',
      designGustSpeedMs,
      estimatedThrustN: Number(estimatedThrustN.toFixed(1)),
      baseOverturningMomentNm: Number(baseOverturningMomentNm.toFixed(1)),
      foundationNote:
        profile.rooftopOrGround === 'rooftop'
          ? 'Verify RCC roof slab thickness, column beam alignment, and waterproofing before anchoring. Never declare a rooftop safe without a licensed structural engineer check.'
          : `Preliminary RCC pedestal sizing requires local ${location.city || location.state || 'site'} soil bearing capacity (SBC) verification.`,
      clearanceNote: 'Maintain rotor sweep clearance above surrounding parapets, water tanks, solar arrays, and utility lines.',
      vibrationNote: 'Use elastomeric damping pads and bolted stiffening plates to minimize structure-borne noise transmission into living rooms.',
    },
    boq: {
      items: boqItems,
      subtotalInr,
      taxesGstInr,
      installationChargesInr,
      contingencyInr,
      grandTotalInr,
    },
    consumptionAndSavings: {
      monthlyDemandKwh,
      biMonthlyDemandKwh,
      demandSource,
      tariffBasisNote:
        profile.customTariffInrPerKwh && profile.customTariffInrPerKwh > 0
          ? `User-specified flat tariff: ₹${profile.customTariffInrPerKwh}/kWh`
          : isTamilNadu
            ? 'TNPDCL / TANGEDCO LT-I-A bi-monthly domestic telescopic slab (≤500 units: 200 free; >500 units: 100 free).'
            : `Indicative India residential planning rate (₹${fallbackFlatTariff.toFixed(2)}/kWh) — set your local DISCOM tariff in Profile for exact billing.`,
      currentBiMonthlyBillInr,
      currentMonthlyBillInr: Number((currentBiMonthlyBillInr / 2).toFixed(2)),
      avgMonthlyWindGenKwh,
      directlyUsableMonthlyKwh,
      excessUncreditedMonthlyKwh,
      residualGridMonthlyKwh,
      demandCoveredPct: Number(((directlyUsableMonthlyKwh / Math.max(1, monthlyDemandKwh)) * 100).toFixed(1)),
      newBiMonthlyBillInr,
      monthlySavingsInr,
      annualSavingsInr,
      annualMaintenanceInr,
      netAnnualBenefitInr,
    },
    financial: {
      initialInvestmentInr: grandTotalInr,
      annualMaintenanceInr,
      netAnnualBenefitInr,
      simplePaybackYears,
      isViable,
      viabilitySummary: isViable
        ? `Estimated simple payback of ${simplePaybackYears} years under current assumptions. Recommend on-site anemometer logging before procurement.`
        : netAnnualBenefitInr <= 0
          ? 'Not financially viable at current site wind speed & tariff: annual maintenance exceeds estimated electricity savings.'
          : `Marginal / unviable payback (${simplePaybackYears} years exceeds 12-year residential benchmark).`,
      projection10Year,
    },
    calculatedAt: new Date().toISOString(),
  };
}
