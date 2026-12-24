import type {
  AeroConfig,
  BladeTelemetry,
  GeometryConfig,
  WindConfig,
} from '../types/simulation';

export interface AeroEvaluationResult {
  sweptAreaM2: number;
  yawMisalignmentDeg: number;
  effectiveWindSpeedMs: number;
  availableWindPowerW: number;
  aerodynamicTorqueNm: number;
  aerodynamicPowerW: number;
  reynoldsNumber: number;
  structuralRootBendingNm: number;
  blades: BladeTelemetry[];
}

export function computeSweptArea(geometry: GeometryConfig): number {
  const r = Math.max(0.01, geometry.rotorDiameterM * 0.5);
  if (geometry.sweptAreaMode === 'circular_axial') {
    return Math.PI * r * r;
  }
  return Math.max(0.01, geometry.rotorDiameterM * geometry.activeLengthM);
}

function wrapSignedAngleDeg(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

/**
 * Smooth aerodynamic lift & drag polars for an Archimedean spiral blade section
 * (preliminary calibrated model; not claimed as wind-tunnel validated unless calibrated).
 */
function evaluateBladePolars(
  aoaRad: number,
  aero: AeroConfig
): { cl: number; cd: number } {
  const stallRad = (Math.max(8, Math.min(35, aero.stallAngleDeg)) * Math.PI) / 180;
  const absAoa = Math.abs(aoaRad);
  const sign = aoaRad >= 0 ? 1 : -1;

  let cl = 0;
  if (absAoa <= stallRad) {
    // Thin-airfoil / curved spiral shell slope softened smoothly near stall
    const ratio = absAoa / stallRad;
    cl = sign * aero.clMax * Math.sin((Math.PI * 0.5) * ratio);
  } else {
    // Post-stall Viterna-inspired flat-plate blending
    const post = Math.sin(2 * absAoa);
    const blend = Math.max(0, 1 - (absAoa - stallRad) / (Math.PI * 0.5 - stallRad));
    cl = sign * (aero.clMax * 0.65 * blend + 0.95 * post * (1 - blend * 0.5));
  }

  const cd = aero.cdMin + aero.cdDrag * Math.pow(Math.sin(absAoa), 2);
  return { cl, cd };
}

/**
 * Evaluates instantaneous blade-level and rotor-level aerodynamic forces and torque
 * for the current rotor angle, angular speed, wind vector, and atmospheric state.
 */
export function evaluateAerodynamics(params: {
  rotorAngleRad: number;
  omegaRadS: number;
  wind: WindConfig;
  geometry: GeometryConfig;
  aero: AeroConfig;
  airDensityKgM3: number;
  dynamicViscosityPaS: number;
}): AeroEvaluationResult {
  const { rotorAngleRad, omegaRadS, wind, geometry, aero, airDensityKgM3, dynamicViscosityPaS } = params;

  const sweptAreaM2 = computeSweptArea(geometry);
  const vFreestream = Math.max(0, wind.speedMs);

  // Yaw misalignment: 0 deg = wind blowing straight into windward intake mouth (-X -> +X)
  const yawMisalignmentDeg = wind.autoYawToWind ? 0 : Math.abs(wrapSignedAngleDeg(wind.directionDeg));
  const yawRad = (yawMisalignmentDeg * Math.PI) / 180;

  // Forward axial inflow component vs crosswind component
  const cosYaw = Math.cos(yawRad);
  const sinYaw = Math.sin(yawRad);
  const effectiveWindSpeedMs =
    cosYaw >= 0 ? vFreestream * cosYaw : vFreestream * Math.abs(cosYaw) * 0.28; // Rear tailwind is strongly shielded by cone/nacelle
  const vCross = vFreestream * sinYaw;

  // Total available wind kinetic power through rotor swept area: P = 0.5 * rho * A * V^3
  const availableWindPowerW = 0.5 * airDensityKgM3 * sweptAreaM2 * Math.pow(vFreestream, 3);

  const radius = Math.max(0.02, geometry.rotorDiameterM * 0.5);
  // Effective aerodynamic centroid radius of a conical spiral blade (~0.66 R)
  const rEff = radius * 0.66;
  const bladeCount = Math.max(1, Math.round(geometry.bladeCount));
  const pitchRad = (Math.max(8, Math.min(60, geometry.spiralPitchAngleDeg)) * Math.PI) / 180;

  // Approximate chord of one spiral blade sheet along the conical envelope
  const spiralChordM = Math.max(
    0.03,
    Math.hypot(geometry.activeLengthM, (2 * Math.PI * rEff) / bladeCount) * 0.62
  );
  const singleBladeProjectedArea = (sweptAreaM2 / bladeCount) * 0.92;

  // Axial induction factor (scales smoothly up toward Betz optimum near optimal TSR)
  const tsr = vFreestream > 0.05 ? (omegaRadS * radius) / vFreestream : 0;
  const inductionFactor = vFreestream > 0.05 ? Math.min(0.32, 0.14 * Math.min(1.6, tsr / Math.max(0.4, aero.optimalTsr))) : 0;
  const vAxial = effectiveWindSpeedMs * (1 - inductionFactor);

  // Dynamic pressure ceiling (Betz limit 0.5926 or user-configured maxCpCap)
  const cpCeiling = Math.min(0.5926, Math.max(0.05, aero.maxCpCap));

  const blades: BladeTelemetry[] = [];
  let totalTorqueNm = 0;
  let totalThrustN = 0;
  let reSum = 0;

  for (let b = 0; b < bladeCount; b++) {
    const azimuthRad = rotorAngleRad + (2 * Math.PI * b) / bladeCount;
    const azimuthDeg = ((azimuthRad * 180) / Math.PI) % 360;

    // Support-stand wake deficit near bottom azimuth (pi rad = 180 deg) -> creates realistic 3P torque ripple
    const standShadowFactor = 1 - 0.03 * Math.exp(-Math.pow(Math.sin((azimuthRad - Math.PI) * 0.5), 2) * 8);

    // Local inflow & tangential relative speed including crosswind yaw effect
    const vInLocal = vAxial * standShadowFactor;
    const uTangential = omegaRadS * rEff + vCross * Math.cos(azimuthRad);
    const relSpeed = Math.hypot(vInLocal, uTangential);

    // Flow angle relative to rotor plane vs spiral blade pitch angle from rotor plane (~22 deg measured from GLB)
    const flowAngleRad = Math.atan2(vInLocal, Math.max(0.05, Math.abs(uTangential)));
    const aoaRad = flowAngleRad - pitchRad;
    const aoaDeg = (aoaRad * 180) / Math.PI;

    const re = (airDensityKgM3 * relSpeed * spiralChordM) / Math.max(1e-6, dynamicViscosityPaS);
    reSum += re;

    const { cl, cd } = evaluateBladePolars(aoaRad, aero);
    const qDyn = 0.5 * airDensityKgM3 * relSpeed * relSpeed;

    // Lift and drag vectors from blade element
    const fLift = qDyn * singleBladeProjectedArea * cl;
    const fDrag = qDyn * singleBladeProjectedArea * cd;

    // Project onto tangential (torque-producing) and axial/radial directions
    const fTanLift = fLift * Math.sin(flowAngleRad) - fDrag * Math.cos(flowAngleRad);
    const fAxLift = fLift * Math.cos(flowAngleRad) + fDrag * Math.sin(flowAngleRad);

    // Spiral scoop momentum-deflection / differential drag contribution (dominant at low TSR startup)
    const scoopTargetSpeed = (vInLocal / Math.max(0.25, Math.tan(pitchRad))) * 0.72;
    const slipSpeed = scoopTargetSpeed - omegaRadS * rEff;
    const fTanDragMode =
      0.5 *
      airDensityKgM3 *
      singleBladeProjectedArea *
      aero.cdDrag *
      Math.abs(slipSpeed) *
      slipSpeed *
      0.28;
    const fAxDragMode = 0.5 * airDensityKgM3 * singleBladeProjectedArea * aero.cdDrag * vInLocal * vInLocal;

    let fTangential = 0;
    let fAxial = 0;
    if (aero.modelMode === 'lift') {
      fTangential = fTanLift;
      fAxial = fAxLift;
    } else if (aero.modelMode === 'drag') {
      fTangential = fTanDragMode;
      fAxial = fAxDragMode;
    } else {
      // Hybrid Archimedean spiral model: starts with strong scoop drag at TSR < 0.8 and blends toward circulation lift
      const liftShare = Math.min(1, Math.max(0, aero.hybridLiftWeight * (0.35 + 0.65 * Math.min(1, tsr / Math.max(0.5, aero.optimalTsr)))));
      fTangential = liftShare * fTanLift + (1 - liftShare) * fTanDragMode;
      fAxial = liftShare * fAxLift + (1 - liftShare) * fAxDragMode;
    }

    // Tailwind reversal damping when wind strikes from rear > 95 deg
    if (yawMisalignmentDeg > 95) {
      fTangential *= 0.25;
    }

    // Radial centrifugal + spiral flare outward load estimate
    const fRadial = 0.22 * fAxial + 0.04 * airDensityKgM3 * singleBladeProjectedArea * omegaRadS * omegaRadS * rEff;
    const resultantForceN = Math.hypot(fTangential, Math.hypot(fAxial, fRadial));
    const torqueNm = fTangential * rEff;

    // Bernoulli-based estimated blade surface pressure difference (Pa)
    const estimatedDeltaPa = 0.5 * airDensityKgM3 * (vInLocal * vInLocal - Math.pow(vInLocal * (1 - 2 * inductionFactor), 2)) * (0.6 + 0.4 * standShadowFactor);

    totalTorqueNm += torqueNm;
    totalThrustN += fAxial;

    blades.push({
      bladeIndex: b,
      name: `Spiral Blade #${b + 1}`,
      azimuthDeg: (azimuthDeg + 360) % 360,
      localRelVelocityMs: relSpeed,
      aoaDeg,
      reynoldsNumber: re,
      cl,
      cd,
      liftForceN: fLift,
      dragForceN: fDrag,
      tangentialForceN: fTangential,
      radialForceN: fRadial,
      resultantForceN,
      torqueNm,
      estimatedDeltaPa,
    });
  }

  // Enforce physical Betz / Cp ceiling on mechanical extraction when omega > 0
  if (omegaRadS > 0.05 && availableWindPowerW > 0) {
    const maxAeroPower = availableWindPowerW * cpCeiling;
    const rawPower = totalTorqueNm * omegaRadS;
    if (rawPower > maxAeroPower) {
      const clampFactor = maxAeroPower / rawPower;
      totalTorqueNm *= clampFactor;
      for (const b of blades) {
        b.torqueNm *= clampFactor;
        b.tangentialForceN *= clampFactor;
      }
    }
  } else if (vFreestream < 0.1) {
    // At zero wind, aerodynamic air-churning drag on the spiral blades brings rotor smoothly to rest
    totalTorqueNm = -0.24 * airDensityKgM3 * Math.pow(radius, 4) * omegaRadS * Math.abs(omegaRadS);
  }

  const aerodynamicPowerW = Math.max(0, totalTorqueNm * omegaRadS);
  const structuralRootBendingNm = totalThrustN * rEff * 0.55 + Math.abs(totalTorqueNm);

  return {
    sweptAreaM2,
    yawMisalignmentDeg,
    effectiveWindSpeedMs,
    availableWindPowerW,
    aerodynamicTorqueNm: totalTorqueNm,
    aerodynamicPowerW,
    reynoldsNumber: reSum / bladeCount,
    structuralRootBendingNm,
    blades,
  };
}
