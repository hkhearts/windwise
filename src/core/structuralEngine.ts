export type StructuralInstallationMode = 'natural_wind' | 'railway_trackside';

export interface StructuralNode3D {
  id: string;
  label: string;
  component: 'foundation' | 'mast' | 'bearing_housing' | 'shaft' | 'blade_rib' | 'trackside_gantry';
  x: number;
  y: number;
  z: number;
  dxMm: number;
  dyMm: number;
  dzMm: number;
  dispMagMm: number;
  vonMisesMpa: number;
  principalStressMpa: number;
}

export interface StructuralMember3D {
  id: string;
  fromId: string;
  toId: string;
  component: StructuralNode3D['component'];
  axialForceN: number;
  shearForceN: number;
  bendingMomentNm: number;
  torsionNm: number;
  vonMisesMpa: number;
  yieldUtilizationPct: number;
}

export interface StructuralTraceMetadata {
  sourceSimulationId: string;
  datasetId: string;
  loadCaseId: string;
  modelVersion: string;
  configurationLabel: string;
  calculationDate: string;
  resultStatus: 'ANALYTICAL_PRELIMINARY' | 'IMPORTED_FEA_VERIFIED';
  validationStatus: 'PRELIMINARY_UNVALIDATED_BY_TEST' | 'EXTERNAL_FEA_PARSED';
}

export interface StructuralAnalysisResult {
  metadata: StructuralTraceMetadata;
  installationMode: StructuralInstallationMode;
  materialName: string;
  yieldStrengthMpa: number;
  ultimateStrengthMpa: number;
  youngsModulusGpa: number;
  maxVonMisesMpa: number;
  maxPrincipalStressMpa: number;
  yieldUtilizationPct: number;
  safetyFactorMin: number;
  maxDisplacementMm: number;
  bucklingLoadFactor: number;
  modalFrequenciesHz: {
    mode1MastBending: number;
    mode2ShaftTorsion: number;
    mode3BladeFlap: number;
    rotor1PFreqHz: number;
    rotor3PFreqHz: number;
    trainExcitationFreqHz: number;
    resonanceMarginPct: number;
  };
  fatigue: {
    alternatingStressMpa: number;
    enduranceLimitMpa: number;
    estimatedLifeCycles: number;
    palmgrenMinerDamageIndex: number;
    designLifeYearsEstimate: number;
  };
  foundation: {
    baseWidthM: number;
    embedmentDepthM: number;
    overturningMomentKnm: number;
    bearingPressureKpa: number;
    allowableSoilBearingKpa: number;
    slidingSafetyFactor: number;
    overturningSafetyFactor: number;
    anchorBoltTensionKn: number;
    boltCount: number;
  };
  nodes: StructuralNode3D[];
  members: StructuralMember3D[];
  importedFeaNote?: string;
}

export interface StructuralAnalysisInput {
  installationMode: StructuralInstallationMode;
  sourceSimulationId: string;
  datasetId: string;
  configurationLabel: string;
  rotorDiameterM: number;
  rotorHeightM: number;
  towerHeightM: number;
  shaftDiameterMm: number;
  mastOuterDiaMm: number;
  mastWallMm: number;
  windSpeedMs: number;
  peakPressurePa: number;
  rotorRpm: number;
  aeroTorqueNm: number;
  trackClearanceM?: number;
  trainSpeedKmh?: number;
  foundationWidthM: number;
  foundationDepthM: number;
  materialId: 'structural_steel_e250' | 'stainless_316l' | 'aluminum_6061_t6';
}

const MATERIALS = {
  structural_steel_e250: {
    name: 'Structural Steel IS 2062 E250 + SS Shaft',
    yieldMpa: 250,
    utsMpa: 410,
    youngsGpa: 205,
    density: 7850,
    enduranceMpa: 155,
  },
  stainless_316l: {
    name: 'Stainless Steel AISI 316L',
    yieldMpa: 290,
    utsMpa: 580,
    youngsGpa: 193,
    density: 8000,
    enduranceMpa: 175,
  },
  aluminum_6061_t6: {
    name: 'Aluminum Alloy 6061-T6',
    yieldMpa: 276,
    utsMpa: 310,
    youngsGpa: 68.9,
    density: 2700,
    enduranceMpa: 96,
  },
};

export function runStructuralAnalysis(input: StructuralAnalysisInput): StructuralAnalysisResult {
  const mat = MATERIALS[input.materialId];
  const r = Math.max(0.15, input.rotorDiameterM * 0.5);
  const sweptA = Math.PI * r * r;
  const qDyn = Math.max(0.5 * 1.225 * input.windSpeedMs ** 2, Math.abs(input.peakPressurePa));
  const cdRotor = 1.15;
  const thrustN = qDyn * sweptA * cdRotor;
  const omega = (input.rotorRpm * 2 * Math.PI) / 60;
  const bladeMassKg = 6.2 * Math.pow(input.rotorDiameterM / 1.5, 2.2);
  const rotorHeadMassKg = bladeMassKg * 3 + 38;
  const centrifugalN = rotorHeadMassKg * (r * 0.55) * omega * omega;

  // Mast section properties
  const dOut = Math.max(0.06, input.mastOuterDiaMm / 1000);
  const dIn = Math.max(0.02, dOut - (2 * input.mastWallMm) / 1000);
  const I_mast = (Math.PI / 64) * (dOut ** 4 - dIn ** 4);
  const A_mast = (Math.PI / 4) * (dOut ** 2 - dIn ** 2);
  const E_pa = mat.youngsGpa * 1e9;
  const H = Math.max(1.2, input.towerHeightM);

  // Railway trackside dual-strut stiffener cuts effective cantilever factor from 1.0 to 0.58
  const supportFactor = input.installationMode === 'railway_trackside' ? 0.58 : 1.0;
  const maxMastMomentNm = thrustN * H * supportFactor;
  const mastBendingMpa = ((maxMastMomentNm * (dOut * 0.5)) / I_mast) / 1e6;
  const mastAxialMpa = ((rotorHeadMassKg + 95) * 9.81) / A_mast / 1e6;

  // Shaft torsion + bending
  const dShaft = Math.max(0.02, input.shaftDiameterMm / 1000);
  const J_shaft = (Math.PI / 32) * dShaft ** 4;
  const I_shaft = J_shaft * 0.5;
  const shaftTorsionMpa = (input.aeroTorqueNm * (dShaft * 0.5)) / J_shaft / 1e6;
  const shaftBendMomentNm = (rotorHeadMassKg * 9.81 + thrustN * 0.35) * 0.32;
  const shaftBendingMpa = (shaftBendMomentNm * (dShaft * 0.5)) / I_shaft / 1e6;
  const shaftVmMpa = Math.sqrt(shaftBendingMpa ** 2 + 3 * shaftTorsionMpa ** 2);

  // Blade root stress
  const bladeRootMomentNm = (thrustN / 3) * (r * 0.65) + centrifugalN * 0.04;
  const bladeSectionModM3 = 3.2e-5 * Math.pow(input.rotorDiameterM / 1.5, 2.5);
  const bladeVmMpa = bladeRootMomentNm / bladeSectionModM3 / 1e6;

  const mastVmMpa = Math.sqrt((mastBendingMpa + mastAxialMpa) ** 2 + 3 * (thrustN / A_mast / 1e6) ** 2);
  const maxVonMisesMpa = Math.max(mastVmMpa, shaftVmMpa, bladeVmMpa);
  const maxPrincipalStressMpa = maxVonMisesMpa * 1.12;
  const yieldUtilizationPct = (maxVonMisesMpa / mat.yieldMpa) * 100;
  const safetyFactorMin = maxVonMisesMpa > 0.01 ? mat.yieldMpa / maxVonMisesMpa : 99;

  // Cantilever + gantry tip deflection
  const tipDeflectionM = ((thrustN * H ** 3) / (3 * E_pa * I_mast)) * supportFactor;
  const maxDisplacementMm = tipDeflectionM * 1000;

  // Euler buckling load factor
  const kLen = input.installationMode === 'railway_trackside' ? 1.2 : 2.0;
  const pCritN = (Math.PI ** 2 * E_pa * I_mast) / (kLen * H) ** 2;
  const pAppliedN = (rotorHeadMassKg + 110) * 9.81 + thrustN * 0.15;
  const bucklingLoadFactor = Math.min(250, pCritN / Math.max(10, pAppliedN));

  // Modal natural frequencies
  const mEff = rotorHeadMassKg + 0.23 * (mat.density * A_mast * H);
  const kMast = (3 * E_pa * I_mast) / (H ** 3 * supportFactor);
  const mode1MastBending = (1 / (2 * Math.PI)) * Math.sqrt(kMast / Math.max(1, mEff));
  const mode2ShaftTorsion = mode1MastBending * 3.4;
  const mode3BladeFlap = mode1MastBending * 2.15;
  const rotor1PFreqHz = input.rotorRpm / 60;
  const rotor3PFreqHz = (3 * input.rotorRpm) / 60;
  const trainExcitationFreqHz =
    input.installationMode === 'railway_trackside'
      ? ((input.trainSpeedKmh ?? 130) / 3.6) / 24 // Coach bogie passing frequency ~ 1.5 Hz
      : 0;

  const nearestExcite = Math.max(0.05, rotor1PFreqHz, rotor3PFreqHz, trainExcitationFreqHz);
  const resonanceMarginPct =
    (Math.abs(mode1MastBending - nearestExcite) / Math.max(0.1, mode1MastBending)) * 100;

  // Fatigue estimate (Basquin S-N)
  const altStressMpa = maxVonMisesMpa * 0.34;
  const estimatedLifeCycles =
    altStressMpa > 1
      ? Math.min(1e9, 2e6 * Math.pow(mat.enduranceMpa / altStressMpa, 3.2))
      : 1e9;
  const annualCycles =
    input.installationMode === 'railway_trackside' ? 28 * 365 * 45 : 3e6;
  const palmgrenMinerDamageIndex = annualCycles / Math.max(100, estimatedLifeCycles);
  const designLifeYearsEstimate = Math.min(50, 1 / Math.max(0.01, palmgrenMinerDamageIndex));

  // Foundation geotechnical stability
  const B = Math.max(0.8, input.foundationWidthM);
  const Df = Math.max(0.5, input.foundationDepthM);
  const concWeightKn = (B * B * Df * 24) + ((rotorHeadMassKg + 120) * 9.81) / 1000;
  const overturningMomentKnm = maxMastMomentNm / 1000 + (thrustN / 1000) * Df * 0.5;
  const ecc = overturningMomentKnm / Math.max(1, concWeightKn);
  const bearingPressureKpa =
    (concWeightKn / (B * B)) * (1 + (6 * Math.min(B * 0.45, ecc)) / B);
  const overturningSafetyFactor =
    (concWeightKn * (B * 0.5)) / Math.max(0.01, overturningMomentKnm);
  const slidingSafetyFactor =
    (concWeightKn * 0.55) / Math.max(0.01, thrustN / 1000);
  const boltCount = 8;
  const anchorBoltTensionKn = Math.max(
    0,
    (overturningMomentKnm / (B * 0.55) - concWeightKn * 0.25) / (boltCount * 0.5)
  );

  // Build 3D Structural Nodes & Members
  const nodes: StructuralNode3D[] = [
    {
      id: 'N0',
      label: 'Foundation Base Center',
      component: 'foundation',
      x: 0,
      y: 0,
      z: 0,
      dxMm: 0,
      dyMm: 0,
      dzMm: 0,
      dispMagMm: 0,
      vonMisesMpa: Number((mastVmMpa * 0.35).toFixed(2)),
      principalStressMpa: Number((mastVmMpa * 0.42).toFixed(2)),
    },
    {
      id: 'N1',
      label: 'Base Plate Flange',
      component: 'foundation',
      x: 0,
      y: 0.2,
      z: 0,
      dxMm: Number((maxDisplacementMm * 0.03).toFixed(3)),
      dyMm: 0,
      dzMm: 0,
      dispMagMm: Number((maxDisplacementMm * 0.03).toFixed(3)),
      vonMisesMpa: Number(mastVmMpa.toFixed(2)),
      principalStressMpa: Number((mastVmMpa * 1.12).toFixed(2)),
    },
    {
      id: 'N2',
      label: 'Mast Mid-Elevation',
      component: 'mast',
      x: 0,
      y: H * 0.52,
      z: 0,
      dxMm: Number((maxDisplacementMm * 0.42).toFixed(3)),
      dyMm: Number((-maxDisplacementMm * 0.02).toFixed(3)),
      dzMm: Number((maxDisplacementMm * 0.05).toFixed(3)),
      dispMagMm: Number((maxDisplacementMm * 0.425).toFixed(3)),
      vonMisesMpa: Number((mastVmMpa * 0.56).toFixed(2)),
      principalStressMpa: Number((mastVmMpa * 0.62).toFixed(2)),
    },
    {
      id: 'N3',
      label: 'Upper Bearing Housing',
      component: 'bearing_housing',
      x: 0,
      y: H,
      z: 0,
      dxMm: Number(maxDisplacementMm.toFixed(3)),
      dyMm: Number((-maxDisplacementMm * 0.04).toFixed(3)),
      dzMm: Number((maxDisplacementMm * 0.08).toFixed(3)),
      dispMagMm: Number((maxDisplacementMm * 1.004).toFixed(3)),
      vonMisesMpa: Number((shaftVmMpa * 0.78).toFixed(2)),
      principalStressMpa: Number((shaftVmMpa * 0.85).toFixed(2)),
    },
    {
      id: 'N4',
      label: 'Front Drive Shaft Nose',
      component: 'shaft',
      x: -input.rotorHeightM * 0.55,
      y: H + 0.12,
      z: 0,
      dxMm: Number((maxDisplacementMm * 1.06).toFixed(3)),
      dyMm: Number((-maxDisplacementMm * 0.08).toFixed(3)),
      dzMm: Number((maxDisplacementMm * 0.1).toFixed(3)),
      dispMagMm: Number((maxDisplacementMm * 1.07).toFixed(3)),
      vonMisesMpa: Number(shaftVmMpa.toFixed(2)),
      principalStressMpa: Number((shaftVmMpa * 1.1).toFixed(2)),
    },
    {
      id: 'N5',
      label: 'Generator Rear Coupling',
      component: 'shaft',
      x: input.rotorHeightM * 0.52,
      y: H + 0.12,
      z: 0,
      dxMm: Number((maxDisplacementMm * 1.01).toFixed(3)),
      dyMm: Number((-maxDisplacementMm * 0.04).toFixed(3)),
      dzMm: Number((maxDisplacementMm * 0.06).toFixed(3)),
      dispMagMm: Number((maxDisplacementMm * 1.012).toFixed(3)),
      vonMisesMpa: Number((shaftVmMpa * 0.92).toFixed(2)),
      principalStressMpa: Number((shaftVmMpa * 1.02).toFixed(2)),
    },
    {
      id: 'N6',
      label: 'Spiral Blade #1 Tip Rib',
      component: 'blade_rib',
      x: -input.rotorHeightM * 0.2,
      y: H + 0.12 + r * 0.9,
      z: 0,
      dxMm: Number((maxDisplacementMm * 1.25).toFixed(3)),
      dyMm: Number((maxDisplacementMm * 0.15).toFixed(3)),
      dzMm: Number((maxDisplacementMm * 0.22).toFixed(3)),
      dispMagMm: Number((maxDisplacementMm * 1.28).toFixed(3)),
      vonMisesMpa: Number(bladeVmMpa.toFixed(2)),
      principalStressMpa: Number((bladeVmMpa * 1.14).toFixed(2)),
    },
    {
      id: 'N7',
      label: 'Spiral Blade #2 Tip Rib',
      component: 'blade_rib',
      x: -input.rotorHeightM * 0.2,
      y: H + 0.12 - r * 0.45,
      z: r * 0.78,
      dxMm: Number((maxDisplacementMm * 1.22).toFixed(3)),
      dyMm: Number((-maxDisplacementMm * 0.12).toFixed(3)),
      dzMm: Number((maxDisplacementMm * 0.2).toFixed(3)),
      dispMagMm: Number((maxDisplacementMm * 1.24).toFixed(3)),
      vonMisesMpa: Number((bladeVmMpa * 0.94).toFixed(2)),
      principalStressMpa: Number((bladeVmMpa * 1.05).toFixed(2)),
    },
    {
      id: 'N8',
      label: 'Spiral Blade #3 Tip Rib',
      component: 'blade_rib',
      x: -input.rotorHeightM * 0.2,
      y: H + 0.12 - r * 0.45,
      z: -r * 0.78,
      dxMm: Number((maxDisplacementMm * 1.2).toFixed(3)),
      dyMm: Number((-maxDisplacementMm * 0.1).toFixed(3)),
      dzMm: Number((-maxDisplacementMm * 0.18).toFixed(3)),
      dispMagMm: Number((maxDisplacementMm * 1.22).toFixed(3)),
      vonMisesMpa: Number((bladeVmMpa * 0.91).toFixed(2)),
      principalStressMpa: Number((bladeVmMpa * 1.01).toFixed(2)),
    },
  ];

  if (input.installationMode === 'railway_trackside') {
    nodes.push({
      id: 'N9',
      label: 'Trackside Protective Gantry Foot',
      component: 'trackside_gantry',
      x: 0.95,
      y: 0,
      z: 0.85,
      dxMm: 0,
      dyMm: 0,
      dzMm: 0,
      dispMagMm: 0,
      vonMisesMpa: Number((mastVmMpa * 0.45).toFixed(2)),
      principalStressMpa: Number((mastVmMpa * 0.5).toFixed(2)),
    });
  }

  const members: StructuralMember3D[] = [
    {
      id: 'M1',
      fromId: 'N0',
      toId: 'N1',
      component: 'foundation',
      axialForceN: Number(pAppliedN.toFixed(1)),
      shearForceN: Number(thrustN.toFixed(1)),
      bendingMomentNm: Number(maxMastMomentNm.toFixed(1)),
      torsionNm: 0,
      vonMisesMpa: Number(mastVmMpa.toFixed(2)),
      yieldUtilizationPct: Number(((mastVmMpa / mat.yieldMpa) * 100).toFixed(1)),
    },
    {
      id: 'M2',
      fromId: 'N1',
      toId: 'N2',
      component: 'mast',
      axialForceN: Number((pAppliedN * 0.85).toFixed(1)),
      shearForceN: Number(thrustN.toFixed(1)),
      bendingMomentNm: Number((maxMastMomentNm * 0.52).toFixed(1)),
      torsionNm: 0,
      vonMisesMpa: Number((mastVmMpa * 0.65).toFixed(2)),
      yieldUtilizationPct: Number((((mastVmMpa * 0.65) / mat.yieldMpa) * 100).toFixed(1)),
    },
    {
      id: 'M3',
      fromId: 'N2',
      toId: 'N3',
      component: 'mast',
      axialForceN: Number((pAppliedN * 0.7).toFixed(1)),
      shearForceN: Number(thrustN.toFixed(1)),
      bendingMomentNm: Number((maxMastMomentNm * 0.14).toFixed(1)),
      torsionNm: 0,
      vonMisesMpa: Number((mastVmMpa * 0.35).toFixed(2)),
      yieldUtilizationPct: Number((((mastVmMpa * 0.35) / mat.yieldMpa) * 100).toFixed(1)),
    },
    {
      id: 'M4',
      fromId: 'N4',
      toId: 'N3',
      component: 'shaft',
      axialForceN: Number(thrustN.toFixed(1)),
      shearForceN: Number((rotorHeadMassKg * 9.81).toFixed(1)),
      bendingMomentNm: Number(shaftBendMomentNm.toFixed(1)),
      torsionNm: Number(input.aeroTorqueNm.toFixed(1)),
      vonMisesMpa: Number(shaftVmMpa.toFixed(2)),
      yieldUtilizationPct: Number(((shaftVmMpa / mat.yieldMpa) * 100).toFixed(1)),
    },
    {
      id: 'M5',
      fromId: 'N3',
      toId: 'N5',
      component: 'shaft',
      axialForceN: Number((thrustN * 0.25).toFixed(1)),
      shearForceN: Number((rotorHeadMassKg * 4.5).toFixed(1)),
      bendingMomentNm: Number((shaftBendMomentNm * 0.6).toFixed(1)),
      torsionNm: Number(input.aeroTorqueNm.toFixed(1)),
      vonMisesMpa: Number((shaftVmMpa * 0.88).toFixed(2)),
      yieldUtilizationPct: Number((((shaftVmMpa * 0.88) / mat.yieldMpa) * 100).toFixed(1)),
    },
    {
      id: 'M6',
      fromId: 'N4',
      toId: 'N6',
      component: 'blade_rib',
      axialForceN: Number((centrifugalN / 3).toFixed(1)),
      shearForceN: Number((thrustN / 3).toFixed(1)),
      bendingMomentNm: Number(bladeRootMomentNm.toFixed(1)),
      torsionNm: Number((input.aeroTorqueNm / 3).toFixed(1)),
      vonMisesMpa: Number(bladeVmMpa.toFixed(2)),
      yieldUtilizationPct: Number(((bladeVmMpa / mat.yieldMpa) * 100).toFixed(1)),
    },
    {
      id: 'M7',
      fromId: 'N4',
      toId: 'N7',
      component: 'blade_rib',
      axialForceN: Number((centrifugalN / 3).toFixed(1)),
      shearForceN: Number((thrustN / 3).toFixed(1)),
      bendingMomentNm: Number((bladeRootMomentNm * 0.94).toFixed(1)),
      torsionNm: Number((input.aeroTorqueNm / 3).toFixed(1)),
      vonMisesMpa: Number((bladeVmMpa * 0.94).toFixed(2)),
      yieldUtilizationPct: Number((((bladeVmMpa * 0.94) / mat.yieldMpa) * 100).toFixed(1)),
    },
    {
      id: 'M8',
      fromId: 'N4',
      toId: 'N8',
      component: 'blade_rib',
      axialForceN: Number((centrifugalN / 3).toFixed(1)),
      shearForceN: Number((thrustN / 3).toFixed(1)),
      bendingMomentNm: Number((bladeRootMomentNm * 0.91).toFixed(1)),
      torsionNm: Number((input.aeroTorqueNm / 3).toFixed(1)),
      vonMisesMpa: Number((bladeVmMpa * 0.91).toFixed(2)),
      yieldUtilizationPct: Number((((bladeVmMpa * 0.91) / mat.yieldMpa) * 100).toFixed(1)),
    },
  ];

  if (input.installationMode === 'railway_trackside') {
    members.push({
      id: 'M9',
      fromId: 'N9',
      toId: 'N2',
      component: 'trackside_gantry',
      axialForceN: Number((thrustN * 0.65).toFixed(1)),
      shearForceN: Number((thrustN * 0.25).toFixed(1)),
      bendingMomentNm: Number((maxMastMomentNm * 0.35).toFixed(1)),
      torsionNm: 0,
      vonMisesMpa: Number((mastVmMpa * 0.45).toFixed(2)),
      yieldUtilizationPct: Number((((mastVmMpa * 0.45) / mat.yieldMpa) * 100).toFixed(1)),
    });
  }

  return {
    metadata: {
      sourceSimulationId: input.sourceSimulationId,
      datasetId: input.datasetId,
      loadCaseId: `lc-${input.installationMode}-${Date.now()}`,
      modelVersion: 'AEROSPIRA-Struct3D-v1.0',
      configurationLabel: input.configurationLabel,
      calculationDate: new Date().toISOString(),
      resultStatus: 'ANALYTICAL_PRELIMINARY',
      validationStatus: 'PRELIMINARY_UNVALIDATED_BY_TEST',
    },
    installationMode: input.installationMode,
    materialName: mat.name,
    yieldStrengthMpa: mat.yieldMpa,
    ultimateStrengthMpa: mat.utsMpa,
    youngsModulusGpa: mat.youngsGpa,
    maxVonMisesMpa: Number(maxVonMisesMpa.toFixed(2)),
    maxPrincipalStressMpa: Number(maxPrincipalStressMpa.toFixed(2)),
    yieldUtilizationPct: Number(yieldUtilizationPct.toFixed(2)),
    safetyFactorMin: Number(safetyFactorMin.toFixed(2)),
    maxDisplacementMm: Number(maxDisplacementMm.toFixed(3)),
    bucklingLoadFactor: Number(bucklingLoadFactor.toFixed(2)),
    modalFrequenciesHz: {
      mode1MastBending: Number(mode1MastBending.toFixed(2)),
      mode2ShaftTorsion: Number(mode2ShaftTorsion.toFixed(2)),
      mode3BladeFlap: Number(mode3BladeFlap.toFixed(2)),
      rotor1PFreqHz: Number(rotor1PFreqHz.toFixed(2)),
      rotor3PFreqHz: Number(rotor3PFreqHz.toFixed(2)),
      trainExcitationFreqHz: Number(trainExcitationFreqHz.toFixed(2)),
      resonanceMarginPct: Number(resonanceMarginPct.toFixed(1)),
    },
    fatigue: {
      alternatingStressMpa: Number(altStressMpa.toFixed(2)),
      enduranceLimitMpa: mat.enduranceMpa,
      estimatedLifeCycles: Math.round(estimatedLifeCycles),
      palmgrenMinerDamageIndex: Number(palmgrenMinerDamageIndex.toFixed(5)),
      designLifeYearsEstimate: Number(designLifeYearsEstimate.toFixed(1)),
    },
    foundation: {
      baseWidthM: B,
      embedmentDepthM: Df,
      overturningMomentKnm: Number(overturningMomentKnm.toFixed(2)),
      bearingPressureKpa: Number(bearingPressureKpa.toFixed(1)),
      allowableSoilBearingKpa: 150,
      slidingSafetyFactor: Number(slidingSafetyFactor.toFixed(2)),
      overturningSafetyFactor: Number(overturningSafetyFactor.toFixed(2)),
      anchorBoltTensionKn: Number(anchorBoltTensionKn.toFixed(2)),
      boltCount,
    },
    nodes,
    members,
  };
}
