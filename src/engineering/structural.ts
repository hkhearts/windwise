import type { StructuralAnalysisResult, TurbineDesignConfig } from './types';

export interface StructuralMaterialSpec {
  id: 'aisi_4140' | 's355_steel' | 'al_6061_t6' | 'eglass_epoxy';
  name: string;
  densityKgM3: number;
  youngsModulusGpa: number;
  yieldMpa: number;
  utsMpa: number;
  enduranceMpa: number;
}

export const STRUCTURAL_MATERIALS: Record<StructuralMaterialSpec['id'], StructuralMaterialSpec> = {
  aisi_4140: {
    id: 'aisi_4140',
    name: 'AISI 4140 Quenched & Tempered Alloy Steel (Shaft)',
    densityKgM3: 7850,
    youngsModulusGpa: 210,
    yieldMpa: 655,
    utsMpa: 850,
    enduranceMpa: 320,
  },
  s355_steel: {
    id: 's355_steel',
    name: 'S355 Structural Steel (Tower / Arms / Frame)',
    densityKgM3: 7850,
    youngsModulusGpa: 210,
    yieldMpa: 355,
    utsMpa: 510,
    enduranceMpa: 210,
  },
  al_6061_t6: {
    id: 'al_6061_t6',
    name: '6061-T6 Marine Aluminum (Blades / Struts)',
    densityKgM3: 2700,
    youngsModulusGpa: 69,
    yieldMpa: 276,
    utsMpa: 310,
    enduranceMpa: 96,
  },
  eglass_epoxy: {
    id: 'eglass_epoxy',
    name: 'E-Glass / Epoxy Composite (Spiral Blades)',
    densityKgM3: 1900,
    youngsModulusGpa: 24,
    yieldMpa: 320,
    utsMpa: 440,
    enduranceMpa: 110,
  },
};

export interface StructuralInputs {
  shaftMaterialId: StructuralMaterialSpec['id'];
  designWindSpeedMs: number;
  gustFactor: number;
  soilBearingCapacityKpa: number;
  corrosionAllowanceMm: number;
  anchorBoltCount: number;
}

/**
 * Preliminary structural & foundation engineering check across the 12 VAWT mechanical subsystems.
 * Evaluates torsion (16T/pi d^3), bending, von Mises combined stress, fatigue, critical speed,
 * overturning moment, anchor-bolt tension, and soil bearing pressure.
 */
export function evaluateStructuralEngineering(
  design: TurbineDesignConfig,
  inputs: StructuralInputs,
  airDensityKgM3 = 1.185
): StructuralAnalysisResult {
  const mat = STRUCTURAL_MATERIALS[inputs.shaftMaterialId];
  const dEffectiveM = Math.max(0.015, (design.shaftDiameterMm - 2 * inputs.corrosionAllowanceMm) / 1000);
  const sweptArea = design.rotorDiameterM * design.rotorHeightM;
  const vDesign = inputs.designWindSpeedMs * inputs.gustFactor;

  // 1. Aerodynamic thrust at extreme gust (Ct ~ 1.15 for parked/braked helical VAWT)
  const aeroForceN = 0.5 * airDensityKgM3 * 1.15 * sweptArea * vDesign * vDesign;
  const singleBladeAeroN = aeroForceN / Math.max(1, design.bladeCount);

  // 2. Mass & centrifugal estimates
  const bladeMassKg =
    design.bladeCount *
    (design.rotorHeightM * (design.rotorDiameterM * 0.45) * (design.bladeThicknessMm / 1000)) *
    1900;
  const rotorMassKg = bladeMassKg * 1.35 + 18; // Blades + hub + arms
  const generatorMassKg = design.ratedPowerW <= 5000 ? 48 : 125;
  const gravityLoadN = (rotorMassKg + generatorMassKg) * 9.81;

  const maxOmega = (design.maxRotorRpm * 2 * Math.PI) / 60;
  const radius = design.rotorDiameterM * 0.5;
  const centrifugalForceN = (bladeMassKg / Math.max(1, design.bladeCount)) * maxOmega * maxOmega * (radius * 0.72);

  // 3. Shaft torque, bending, combined stress & fatigue
  const ratedOmega = Math.max(2, (design.maxRotorRpm * 0.78 * 2 * Math.PI) / 60);
  const shaftTorqueNm = (design.ratedPowerW / Math.max(0.5, design.mechanicalEfficiency * design.generatorEfficiency)) / ratedOmega;
  const bearingSpanM = Math.max(0.6, design.rotorHeightM * 0.45);
  const bladeBendingMomentNm = aeroForceN * (bearingSpanM * 0.28);

  // tau_max = 16T / (pi * d^3)
  const d3 = Math.pow(dEffectiveM, 3);
  const shaftTorsionalShearMpa = ((16 * shaftTorqueNm) / (Math.PI * d3)) / 1e6;
  const shaftBendingStressMpa = ((32 * bladeBendingMomentNm) / (Math.PI * d3)) / 1e6;
  // Include stress concentration Kt = 1.55 for keyways/shoulders
  const kt = 1.55;
  const sigB = shaftBendingStressMpa * kt;
  const tauT = shaftTorsionalShearMpa * 1.3;
  const shaftVonMisesMpa = Math.sqrt(sigB * sigB + 3 * tauT * tauT);

  // Deflection (simply supported shaft center load): delta = F L^3 / (48 E I)
  const areaMomentI = (Math.PI * Math.pow(dEffectiveM, 4)) / 64;
  const E = mat.youngsModulusGpa * 1e9;
  const shaftDeflectionMm = ((aeroForceN * Math.pow(bearingSpanM, 3)) / (48 * E * areaMomentI)) * 1000;

  // First critical speed (Rayleigh approx for central rotor mass)
  const kShaft = (48 * E * areaMomentI) / Math.pow(bearingSpanM, 3);
  const shaftCriticalRpm = (60 / (2 * Math.PI)) * Math.sqrt(kShaft / Math.max(5, rotorMassKg));

  const yieldSF = mat.yieldMpa / Math.max(0.1, shaftVonMisesMpa);
  const fatigueSF = mat.enduranceMpa / Math.max(0.1, sigB);
  const minSafetyFactor = Math.min(yieldSF, fatigueSF);

  const resonanceRatio = design.maxRotorRpm / Math.max(1, shaftCriticalRpm);
  const resonanceRisk: 'Low' | 'Moderate' | 'High' =
    resonanceRatio > 0.7 ? 'High' : resonanceRatio > 0.45 ? 'Moderate' : 'Low';

  // 4. Tower overturning moment & preliminary concrete pad foundation
  const hubHeightM = design.installationHeightFt * 0.3048;
  const towerDragN = 0.5 * airDensityKgM3 * 0.8 * (hubHeightM * 0.28) * vDesign * vDesign;
  const towerOverturningMomentNm = aeroForceN * hubHeightM + towerDragN * (hubHeightM * 0.5);

  const boltCircleR = design.ratedPowerW <= 5000 ? 0.26 : 0.42;
  const anchorBoltTensionN = towerOverturningMomentNm / (Math.max(4, inputs.anchorBoltCount) * boltCircleR * 0.5);

  // Preliminary square pad sizing keeping overturning eccentricity < W/6 and soil pressure <= soilBearingCapacityKpa
  const requiredWidthForOverturning = Math.cbrt((6 * towerOverturningMomentNm) / (Math.max(40, inputs.soilBearingCapacityKpa) * 1000 * 0.65));
  const foundationWidthM = Math.max(design.ratedPowerW <= 5000 ? 1.5 : 2.4, Number(requiredWidthForOverturning.toFixed(2)));
  const foundationDepthM = design.ratedPowerW <= 5000 ? 0.9 : 1.35;
  const concreteVolumeM3 = foundationWidthM * foundationWidthM * foundationDepthM;
  const totalDeadWeightN = gravityLoadN + concreteVolumeM3 * 2400 * 9.81;
  const padAreaM2 = foundationWidthM * foundationWidthM;
  const sectionModulus = Math.pow(foundationWidthM, 3) / 6;
  const soilBearingPressureKpa = (totalDeadWeightN / padAreaM2 + towerOverturningMomentNm / sectionModulus) / 1000;

  return {
    materialName: mat.name,
    yieldStrengthMpa: mat.yieldMpa,
    ultimateStrengthMpa: mat.utsMpa,
    enduranceLimitMpa: mat.enduranceMpa,
    designWindSpeedMs: Number(vDesign.toFixed(1)),
    aerodynamicBladeForceN: Number(singleBladeAeroN.toFixed(1)),
    centrifugalForceN: Number(centrifugalForceN.toFixed(1)),
    gravityLoadN: Number(gravityLoadN.toFixed(1)),
    bladeBendingMomentNm: Number(bladeBendingMomentNm.toFixed(1)),
    shaftTorqueNm: Number(shaftTorqueNm.toFixed(1)),
    shaftTorsionalShearMpa: Number(shaftTorsionalShearMpa.toFixed(2)),
    shaftBendingStressMpa: Number(shaftBendingStressMpa.toFixed(2)),
    shaftVonMisesMpa: Number(shaftVonMisesMpa.toFixed(2)),
    shaftDeflectionMm: Number(shaftDeflectionMm.toFixed(3)),
    shaftCriticalRpm: Number(shaftCriticalRpm.toFixed(0)),
    bearingRadialLoadN: Number((aeroForceN * 0.62).toFixed(1)),
    towerOverturningMomentNm: Number(towerOverturningMomentNm.toFixed(0)),
    anchorBoltTensionN: Number(anchorBoltTensionN.toFixed(0)),
    minSafetyFactor: Number(minSafetyFactor.toFixed(2)),
    resonanceRisk,
    foundationWidthM: Number(foundationWidthM.toFixed(2)),
    foundationDepthM: Number(foundationDepthM.toFixed(2)),
    concreteVolumeM3: Number(concreteVolumeM3.toFixed(2)),
    soilBearingPressureKpa: Number(soilBearingPressureKpa.toFixed(1)),
    statusNote:
      minSafetyFactor >= 2.0 && soilBearingPressureKpa <= inputs.soilBearingCapacityKpa
        ? 'Preliminary stress & foundation checks within target limits (requires PE sign-off).'
        : 'Preliminary warning: increase shaft diameter, foundation footprint, or lower design gust factor (requires PE review).',
  };
}
