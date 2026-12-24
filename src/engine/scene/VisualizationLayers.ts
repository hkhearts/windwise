import * as THREE from 'three';
import type {
  GLBComponentRole,
  SimulationTelemetry,
  VisualizationFlags,
  WindConfig,
} from '../../types/simulation';
import { samplePressureColor, sampleTemperatureColor } from './colorMaps';
import { createWaveWindRibbons, type WaveWindRibbonsRig } from './WaveWindRibbons';
import { createVolumetricField3D, type VolumetricFieldRig } from './VolumetricField3D';

export interface VisualizationRig {
  rootGroup: THREE.Group;
  volumetricMesh: THREE.Mesh;
  waveRibbonsGroup: THREE.Group;
  update: (params: {
    dt: number;
    camera: THREE.PerspectiveCamera;
    depthTexture: THREE.Texture | null;
    resolution: THREE.Vector2;
    wind: WindConfig;
    telemetry: SimulationTelemetry;
    flags: VisualizationFlags;
    bladeMeshes: THREE.Mesh[];
    bearingMeshes: THREE.Mesh[];
    allGlbMeshes: { mesh: THREE.Mesh; role: GLBComponentRole; baseColor: THREE.Color }[];
    wireframeMeshes: THREE.Mesh[];
    genWorldPos: THREE.Vector3;
    bearingWorldPos: THREE.Vector3;
    groundWorldY: number;
  }) => void;
  dispose: () => void;
}

const MATERIAL_MODE_PALETTE: Record<GLBComponentRole, number> = {
  rotor_blade: 0x2563eb, // Composite Blue
  rotor_hub: 0x7c3aed, // Aluminum Hub Purple
  central_shaft: 0x06b6d4, // Alloy Steel Cyan
  support_stand: 0x475569, // Coated Steel Slate
  front_bearing: 0x10b981, // Bearing Emerald
  rear_nacelle: 0xf59e0b, // Nacelle Amber
  unknown: 0x94a3b8,
};

/**
 * Manages AEROSPIRA's 10 primary visualization modes using true 3D volumetric camera fields,
 * smooth 3D wave airflow curves, and adjustable blade-attached aerodynamic vectors.
 * Zero 2D cross-sectional planes or artificial cylindrical wake shells are used.
 */
export function createVisualizationLayers(options: {
  rotorCenter: THREE.Vector3;
  rotorRadiusScene: number;
  rotorLengthScene: number;
  groundY: number;
}): VisualizationRig {
  const { rotorCenter, rotorRadiusScene } = options;
  const rootGroup = new THREE.Group();
  rootGroup.name = 'aerospira_visualization_layers';

  const disposables: { dispose: () => void }[] = [];

  // 1. Cartoon-inspired smooth 3D wave wind curves
  const waveRibbons: WaveWindRibbonsRig = createWaveWindRibbons({
    rotorCenter,
    rotorRadiusScene,
  });
  rootGroup.add(waveRibbons.rootGroup);

  const windDomainGroup = new THREE.Group();
  windDomainGroup.position.copy(rotorCenter);
  rootGroup.add(windDomainGroup);

  // 2. Depth-occluded 3D Volumetric Ray-Marched Field (Velocity, Pressure, Thermal, Wake)
  const volumetricField: VolumetricFieldRig = createVolumetricField3D(new THREE.Vector3(0, 0, 0));
  windDomainGroup.add(volumetricField.mesh);

  // 3. Wind Direction Arrow (follows wind.directionDeg & wind.speedMs; independent toggle in Force Mode)
  const inletArrow = new THREE.ArrowHelper(
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(-2.15, -0.35, 0),
    0.58,
    0x0284c7,
    0.16,
    0.085
  );
  windDomainGroup.add(inletArrow);

  // 4. Blade Rotation Direction Ring (curved arrow on windward hub showing actual spin direction)
  const rotDirGroup = new THREE.Group();
  rotDirGroup.position.set(rotorCenter.x - 0.72, rotorCenter.y, rotorCenter.z);
  const rotArcGeom = new THREE.TorusGeometry(rotorRadiusScene * 0.34, 0.015, 10, 32, Math.PI * 1.25);
  const rotArcMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.3 });
  const rotArcMesh = new THREE.Mesh(rotArcGeom, rotArcMat);
  rotArcMesh.rotation.y = Math.PI * 0.5;
  const rotTipGeom = new THREE.ConeGeometry(0.044, 0.11, 12);
  const rotTip = new THREE.Mesh(rotTipGeom, rotArcMat);
  rotTip.position.set(
    0,
    Math.cos(Math.PI * 1.25) * rotorRadiusScene * 0.34,
    Math.sin(Math.PI * 1.25) * rotorRadiusScene * 0.34
  );
  rotTip.rotation.x = Math.PI * 1.25 + Math.PI * 0.5;
  rotArcMesh.add(rotTip);
  rotDirGroup.add(rotArcMesh);
  rootGroup.add(rotDirGroup);
  disposables.push(rotArcGeom, rotArcMat, rotTipGeom);

  // 5. Force Mode Per-Blade 3D Vectors (Lift, Drag, Tangential, Radial, Resultant)
  const forceArrowsGroup = new THREE.Group();
  forceArrowsGroup.position.copy(rotorCenter);
  rootGroup.add(forceArrowsGroup);

  const bladeVectors = [0, 1, 2].map(() => {
    const lift = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 0.5, 0x10b981, 0.12, 0.065);
    const drag = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 0.5, 0xef4444, 0.12, 0.065);
    const tangential = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 0.5, 0x2563eb, 0.12, 0.065);
    const radial = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 0.5, 0x7c3aed, 0.12, 0.065);
    const resultant = new THREE.ArrowHelper(new THREE.Vector3(1, 1, 0), new THREE.Vector3(), 0.5, 0xf59e0b, 0.12, 0.065);
    forceArrowsGroup.add(lift, drag, tangential, radial, resultant);
    return { lift, drag, tangential, radial, resultant };
  });

  // 6. Torque Mode & Force Mode Torque Direction Indicator (Aero Driving Torque vs Gen Counter-Torque)
  const torqueGroup = new THREE.Group();
  torqueGroup.position.copy(rotorCenter);
  rootGroup.add(torqueGroup);

  const aeroArcGeom = new THREE.TorusGeometry(rotorRadiusScene * 0.6, 0.022, 12, 36, Math.PI * 1.35);
  const aeroArcMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.3 });
  const aeroArcMesh = new THREE.Mesh(aeroArcGeom, aeroArcMat);
  aeroArcMesh.rotation.y = Math.PI * 0.5;
  aeroArcMesh.position.x = -0.32;
  const aeroTipGeom = new THREE.ConeGeometry(0.056, 0.14, 12);
  const aeroTip = new THREE.Mesh(aeroTipGeom, aeroArcMat);
  aeroTip.position.set(
    0,
    Math.cos(Math.PI * 1.35) * rotorRadiusScene * 0.6,
    Math.sin(Math.PI * 1.35) * rotorRadiusScene * 0.6
  );
  aeroTip.rotation.x = Math.PI * 1.35 + Math.PI * 0.5;
  aeroArcMesh.add(aeroTip);

  const genArcGeom = new THREE.TorusGeometry(rotorRadiusScene * 0.45, 0.02, 12, 36, Math.PI * 1.2);
  const genArcMat = new THREE.MeshStandardMaterial({ color: 0x7c3aed, roughness: 0.3 });
  const genArcMesh = new THREE.Mesh(genArcGeom, genArcMat);
  genArcMesh.rotation.y = Math.PI * 0.5;
  genArcMesh.position.x = 0.65;
  const genTip = new THREE.Mesh(aeroTipGeom, genArcMat);
  genTip.position.set(
    0,
    Math.cos(Math.PI * 1.2) * rotorRadiusScene * 0.45,
    Math.sin(Math.PI * 1.2) * rotorRadiusScene * 0.45
  );
  genTip.rotation.x = Math.PI * 1.2 - Math.PI * 0.5;
  genArcMesh.add(genTip);

  torqueGroup.add(aeroArcMesh, genArcMesh);
  disposables.push(aeroArcGeom, aeroArcMat, aeroTipGeom, genArcGeom, genArcMat);

  const tmpColor = new THREE.Color();
  const dirVec = new THREE.Vector3();
  const anchorVec = new THREE.Vector3();
  let clockS = 0;

  // Helper to apply arrow thickness cleanly to ArrowHelper's line/cone children
  const applyArrowThickness = (arrow: THREE.ArrowHelper, thickness: number) => {
    arrow.cone.scale.x = thickness;
    arrow.cone.scale.z = thickness;
  };

  return {
    rootGroup,
    volumetricMesh: volumetricField.mesh,
    waveRibbonsGroup: waveRibbons.rootGroup,
    update: ({
      dt,
      camera,
      depthTexture,
      resolution,
      wind,
      telemetry,
      flags,
      bladeMeshes,
      bearingMeshes,
      allGlbMeshes,
      wireframeMeshes,
      genWorldPos,
      bearingWorldPos,
      groundWorldY,
    }) => {
      clockS += dt;
      const mode = flags.primaryMode;
      const windSpeed = Math.max(0, wind.speedMs);
      const yawRad = wind.autoYawToWind ? 0 : (wind.directionDeg * Math.PI) / 180;
      windDomainGroup.rotation.y = -yawRad;

      // Update smooth 3D flowing wave wind curves (with Normal opacity & visibility support)
      waveRibbons.update({
        dt,
        wind,
        telemetry,
        mode,
        flowAnimationSpeed: flags.flowAnimationSpeed,
        normalShowAirflow: flags.normalShowAirflow,
        normalAirflowOpacity: flags.normalAirflowOpacity,
        rotorRadiusScene,
        thermalBoostC: flags.thermalScenarioBoostC,
      });

      // Update depth-occluded 3D Volumetric Field (Velocity, Pressure, Thermal, Wake)
      volumetricField.update({
        camera,
        depthTexture,
        resolution,
        mode,
        windSpeedMs: windSpeed,
        tsr: telemetry.tsr,
        rotorAngleRad: telemetry.rotorAngleRad,
        rotorRadiusScene,
        ambientTempC: telemetry.ambientTempC,
        genTempC: telemetry.generatorTempC + flags.thermalScenarioBoostC,
        bearingTempC: telemetry.bearingTempC + flags.thermalScenarioBoostC * 0.65,
        genWorldPos,
        bearingWorldPos,
        groundWorldY,
        timeS: clockS,
      });

      // Wind Direction Arrow (independent toggle in Force Mode; gentle indicator in Normal/Velocity/Wake)
      const showWindArrow =
        windSpeed > 0.15 &&
        (mode === 'force'
          ? flags.forceShowWindDir
          : mode === 'normal' || mode === 'velocity' || mode === 'wake');
      inletArrow.visible = showWindArrow;
      if (inletArrow.visible) {
        const s = mode === 'force' ? flags.forceArrowScale : 1.0;
        const th = mode === 'force' ? flags.forceArrowThickness : 1.0;
        const len = (0.3 + (windSpeed / 30) * 0.55) * s;
        inletArrow.setLength(len, 0.15 * s, 0.08 * s * th);
      }

      // Blade Rotation Direction Curved Arrow (Force Mode independent toggle)
      rotDirGroup.visible = mode === 'force' && flags.forceShowRotationDir && telemetry.omegaRadS > 0.05;
      if (rotDirGroup.visible) {
        rotArcMesh.rotation.x = telemetry.rotorAngleRad;
        rotDirGroup.scale.setScalar(0.85 + 0.25 * flags.forceArrowScale);
      }

      // Torque Direction Indicator (Torque Mode always on; Force Mode controllable via forceShowTorqueDir)
      const showTorque = mode === 'torque' || (mode === 'force' && flags.forceShowTorqueDir);
      torqueGroup.visible = showTorque;
      if (torqueGroup.visible) {
        aeroArcMesh.rotation.x = telemetry.rotorAngleRad;
        genArcMesh.rotation.x = -telemetry.rotorAngleRad * 0.6;
        const fScale = mode === 'force' ? flags.forceArrowScale : 1.0;
        const aeroScale = Math.max(0.65, Math.min(1.4, 0.7 + telemetry.aerodynamicTorqueNm / 18)) * fScale;
        const genScale = Math.max(0.55, Math.min(1.3, 0.6 + telemetry.generatorCounterTorqueNm / 16)) * fScale;
        aeroArcMesh.scale.setScalar(aeroScale);
        genArcMesh.scale.setScalar(genScale);
        genArcMesh.visible = mode === 'torque' && telemetry.generatorCounterTorqueNm > 0.01;
      }

      // Force Mode Per-Blade Vectors (with Arrow Scale & Thickness controls)
      forceArrowsGroup.visible = mode === 'force' && windSpeed > 0.1;
      if (forceArrowsGroup.visible) {
        const maxForceRef = Math.max(
          5,
          0.5 * telemetry.airDensityKgM3 * telemetry.sweptAreaM2 * Math.max(16, windSpeed * windSpeed)
        );
        const arrowScale = flags.forceArrowScale;
        const arrowThick = flags.forceArrowThickness;
        const scaleLen = (f: number) =>
          Math.max(0.14, Math.min(0.95, (Math.abs(f) / maxForceRef) * 1.45)) * arrowScale;
        const headLen = 0.12 * Math.max(0.6, arrowScale * 0.85);
        const headWid = 0.062 * arrowThick;

        for (let b = 0; b < 3; b++) {
          const bt = telemetry.blades[b];
          const vecs = bladeVectors[b];
          if (!bt) continue;
          const azRad = (bt.azimuthDeg * Math.PI) / 180;
          const rAnchor = rotorRadiusScene * 0.65;
          anchorVec.set(-0.08, Math.cos(azRad) * rAnchor, Math.sin(azRad) * rAnchor);

          const tanY = -Math.sin(azRad);
          const tanZ = Math.cos(azRad);
          const radY = Math.cos(azRad);
          const radZ = Math.sin(azRad);

          vecs.lift.visible = flags.forceShowLift;
          if (vecs.lift.visible) {
            vecs.lift.position.copy(anchorVec);
            dirVec.set(0.35, tanY * 0.9, tanZ * 0.9).normalize();
            vecs.lift.setDirection(dirVec);
            vecs.lift.setLength(scaleLen(bt.liftForceN), headLen, headWid);
            applyArrowThickness(vecs.lift, arrowThick);
          }

          vecs.drag.visible = flags.forceShowDrag;
          if (vecs.drag.visible) {
            vecs.drag.position.copy(anchorVec);
            dirVec.set(Math.cos(-yawRad), 0, Math.sin(-yawRad)).normalize();
            vecs.drag.setDirection(dirVec);
            vecs.drag.setLength(scaleLen(bt.dragForceN), headLen, headWid);
            applyArrowThickness(vecs.drag, arrowThick);
          }

          vecs.tangential.visible = flags.forceShowTangential;
          if (vecs.tangential.visible) {
            vecs.tangential.position.copy(anchorVec);
            const sign = bt.tangentialForceN >= 0 ? 1 : -1;
            dirVec.set(0, tanY * sign, tanZ * sign).normalize();
            vecs.tangential.setDirection(dirVec);
            vecs.tangential.setLength(scaleLen(bt.tangentialForceN), headLen, headWid);
            applyArrowThickness(vecs.tangential, arrowThick);
          }

          vecs.radial.visible = flags.forceShowRadial;
          if (vecs.radial.visible) {
            vecs.radial.position.copy(anchorVec);
            dirVec.set(0, radY, radZ).normalize();
            vecs.radial.setDirection(dirVec);
            vecs.radial.setLength(scaleLen(bt.radialForceN), headLen, headWid);
            applyArrowThickness(vecs.radial, arrowThick);
          }

          vecs.resultant.visible = flags.forceShowResultant;
          if (vecs.resultant.visible) {
            vecs.resultant.position.copy(anchorVec);
            dirVec.set(
              bt.dragForceN * 0.4 + 0.1,
              tanY * bt.tangentialForceN + radY * bt.radialForceN * 0.3,
              tanZ * bt.tangentialForceN + radZ * bt.radialForceN * 0.3
            );
            if (dirVec.lengthSq() < 1e-6) dirVec.set(1, 0, 0);
            dirVec.normalize();
            vecs.resultant.setDirection(dirVec);
            vecs.resultant.setLength(scaleLen(bt.resultantForceN), headLen, headWid);
            applyArrowThickness(vecs.resultant, arrowThick);
          }
        }
      }

      // GLB Mesh Surface Treatments per Mode
      const isWireframe = mode === 'wireframe';
      const isThermal = mode === 'temperature';
      wireframeMeshes.forEach((wf) => {
        wf.visible = isWireframe;
      });

      allGlbMeshes.forEach(({ mesh, role, baseColor }) => {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        mat.transparent = mode === 'force' || isWireframe;
        mat.opacity = isWireframe ? 0.14 : mode === 'force' ? 0.66 : 1.0;

        if (mode === 'material') {
          mat.color.setHex(MATERIAL_MODE_PALETTE[role] ?? 0x94a3b8);
          mat.roughness = 0.72;
          mat.metalness = 0.05;
        } else if (mode === 'lighting') {
          mat.color.setHex(0xe2e8f0);
          mat.roughness = 0.38;
          mat.metalness = 0.25;
        } else if (isWireframe) {
          mat.color.setHex(0xf8fafc);
          mat.roughness = 0.9;
          mat.metalness = 0.0;
        } else if (isThermal) {
          const amb = telemetry.ambientTempC;
          const bearT = telemetry.bearingTempC + flags.thermalScenarioBoostC * 0.65;
          const genT = telemetry.generatorTempC + flags.thermalScenarioBoostC;
          if (role === 'front_bearing' || role === 'rear_nacelle') {
            sampleTemperatureColor(bearT, amb, amb + 45, mat.color);
            mat.emissive.copy(mat.color).multiplyScalar(0.38);
          } else if (role === 'central_shaft') {
            sampleTemperatureColor((amb + genT) * 0.52, amb, amb + 45, mat.color);
            mat.emissive.copy(mat.color).multiplyScalar(0.28);
          } else if (role === 'rotor_hub') {
            sampleTemperatureColor(amb + (bearT - amb) * 0.5, amb, amb + 45, mat.color);
            mat.emissive.copy(mat.color).multiplyScalar(0.2);
          } else if (role === 'rotor_blade') {
            mat.color.setHex(0xffffff); // Vertex color handles radial thermal gradient
            mat.emissive.setRGB(0.05, 0.08, 0.24);
          } else {
            sampleTemperatureColor(amb, amb, amb + 45, mat.color);
            mat.emissive.copy(mat.color).multiplyScalar(0.14);
          }
        } else if (mode === 'torque' && role === 'central_shaft') {
          mat.color.setHex(0x3b82f6);
          mat.emissive.setHex(0x1d4ed8);
          mat.emissiveIntensity = 0.35;
        } else {
          mat.color.copy(baseColor);
          mat.roughness = 0.45;
          mat.metalness = 0.25;
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 1;
        }
      });

      // Blade vertex color maps for Pressure Mode (Bernoulli ΔP) and Thermal Mode (root-to-tip temp gradient)
      const useVertexColors = mode === 'pressure' || isThermal;
      bladeMeshes.forEach((mesh, idx) => {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat.vertexColors !== useVertexColors) {
          mat.vertexColors = useVertexColors;
          mat.needsUpdate = true;
        }
        if (useVertexColors) {
          const geom = mesh.geometry;
          const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
          const colAttr = geom.getAttribute('color') as THREE.BufferAttribute;
          const bladeTel = telemetry.blades[idx] ?? telemetry.blades[0];
          const qDynScale = Math.max(10, 0.5 * telemetry.airDensityKgM3 * windSpeed * windSpeed);
          const amb = telemetry.ambientTempC;
          const bearT = telemetry.bearingTempC + flags.thermalScenarioBoostC * 0.65;

          for (let i = 0; i < posAttr.count; i++) {
            const vx = posAttr.getX(i);
            const vy = posAttr.getY(i);
            const vz = posAttr.getZ(i);
            const r = Math.hypot(vy - 0.0315, vz - 0.0026);
            if (mode === 'pressure') {
              const axialNorm = Math.max(-1, Math.min(1, (-vx - 0.01) / 0.075));
              const radialNorm = Math.min(1, r / 0.1);
              const signedPressure =
                (axialNorm * 0.85 + 0.15 * (1 - radialNorm)) *
                Math.min(1, (bladeTel?.estimatedDeltaPa ?? 0) / Math.max(5, qDynScale));
              samplePressureColor(signedPressure, tmpColor);
            } else {
              // Thermal camera radial conduction gradient: slightly warmer near bearing root, cool ambient at outer tip
              const rootWarmth = Math.exp(-r * 24) * (bearT - amb) * 0.48;
              sampleTemperatureColor(amb + rootWarmth, amb, amb + 45, tmpColor);
            }
            colAttr.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
          }
          colAttr.needsUpdate = true;
        }
      });

      void bearingMeshes;
    },
    dispose: () => {
      waveRibbons.dispose();
      volumetricField.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}
