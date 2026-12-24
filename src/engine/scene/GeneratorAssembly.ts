import * as THREE from 'three';
import type { ElectricalLoadType, PrimaryVisualizationMode, SelectableComponentMeta } from '../../types/simulation';

export interface GeneratorRig {
  rootGroup: THREE.Group;
  rotatingCouplingGroup: THREE.Group;
  update: (params: {
    dt: number;
    rotorAngleRad: number;
    omegaRadS: number;
    electricalPowerW: number;
    ratedPowerW: number;
    generatorTempC: number;
    ambientTempC: number;
    loadType: ElectricalLoadType;
    batterySocPct: number;
    showEnergyFlow: boolean;
    showSolarArray?: boolean;
    mode: PrimaryVisualizationMode;
  }) => void;
  dispose: () => void;
}

/**
 * Separate, mechanically coupled PMSG generator & electrical receiver assembly
 * mounted coaxially behind the GLB's leeward shaft end without altering GLB geometry.
 */
export function createGeneratorAssembly(options: {
  shaftAxisEndX: number;
  shaftCenterY: number;
  shaftCenterZ: number;
  groundY: number;
}): GeneratorRig {
  const { shaftAxisEndX, shaftCenterY, shaftCenterZ, groundY } = options;
  const rootGroup = new THREE.Group();
  rootGroup.name = 'generator_subsystem_root';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const wireframeMeshes: THREE.Mesh[] = [];
  const materialRestorers: (() => void)[] = [];
  const materialInspectors: ((mode: PrimaryVisualizationMode) => void)[] = [];

  const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const steelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.72, roughness: 0.28 }));
  const housingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.45,
      roughness: 0.42,
      transparent: true,
      opacity: 0.85,
    })
  );
  const statorMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.55, roughness: 0.4 }));
  const copperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd97706,
      metalness: 0.82,
      roughness: 0.26,
      emissive: new THREE.Color(0x000000),
    })
  );
  const magnetMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2563eb, metalness: 0.55, roughness: 0.28 }));
  const spiderMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7c3aed, roughness: 0.48, metalness: 0.15 }));
  const receiverBoxMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.25, roughness: 0.45 }));
  const receiverLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      emissive: new THREE.Color(0x3b82f6),
      emissiveIntensity: 0.45,
      roughness: 0.2,
    })
  );
  const wfOverlayMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0x1d4ed8, wireframe: true, transparent: true, opacity: 0.45 })
  );

  const registerPart = (mesh: THREE.Mesh, origColorHex: number, matIdColorHex: number) => {
    const wf = new THREE.Mesh(mesh.geometry, wfOverlayMat);
    wf.scale.setScalar(1.003);
    wf.visible = false;
    mesh.add(wf);
    wireframeMeshes.push(wf);

    const mat = mesh.material as THREE.MeshStandardMaterial;
    materialRestorers.push(() => {
      mat.color.setHex(origColorHex);
      mat.wireframe = false;
    });
    materialInspectors.push((mode) => {
      if (mode === 'material') {
        mat.color.setHex(matIdColorHex);
      } else if (mode === 'lighting') {
        mat.color.setHex(0xe2e8f0);
      } else if (mode === 'temperature') {
        // Base thermal colors updated dynamically below; keep neutral until thermal pass
      } else {
        mat.color.setHex(origColorHex);
      }
    });
  };

  // 1. Rotating Shaft Coupling & PMSG Rotor
  const rotatingCouplingGroup = new THREE.Group();
  rotatingCouplingGroup.position.set(shaftAxisEndX, shaftCenterY, shaftCenterZ);

  const couplingMeta: SelectableComponentMeta = {
    id: 'sys_shaft_coupling',
    name: 'Flexible Shaft Coupling & Input Spindle',
    category: 'drivetrain_subsystem',
    role: 'shaft_coupling',
    dimensionsLabel: 'Coupling Ø 0.15 m × L 0.22 m (scaled to GLB)',
    materialAssumption: 'Machined 4140 Alloy Steel + Polyurethane Elastomer Spider',
    description:
      'Mechanically couples the GLB rotor shaft to the generator spindle, transmitting shaft torque T_shaft.',
    isRotating: true,
    source: 'Coupled Procedural Subsystem',
  };

  const flangeA = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.075, 0.075, 0.035, 24)), steelMat);
  flangeA.rotation.z = Math.PI * 0.5;
  flangeA.position.x = 0.04;
  flangeA.castShadow = true;
  flangeA.userData.componentMeta = couplingMeta;
  registerPart(flangeA, 0x94a3b8, 0x64748b);

  const couplingSpider = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.06, 0.06, 0.045, 16)), spiderMat);
  couplingSpider.rotation.z = Math.PI * 0.5;
  couplingSpider.position.x = 0.08;
  couplingSpider.userData.componentMeta = couplingMeta;
  registerPart(couplingSpider, 0x7c3aed, 0xa855f7);

  const genShaft = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.032, 0.032, 0.34, 20)), steelMat);
  genShaft.rotation.z = Math.PI * 0.5;
  genShaft.position.x = 0.25;
  genShaft.castShadow = true;
  genShaft.userData.componentMeta = couplingMeta;

  const genRotorMeta: SelectableComponentMeta = {
    id: 'sys_generator_rotor',
    name: 'Permanent-Magnet Generator Rotor',
    category: 'drivetrain_subsystem',
    role: 'generator_rotor',
    dimensionsLabel: '6-Pole NdFeB Rotor Core',
    materialAssumption: 'Laminated Silicon Steel + N42 Neodymium Poles',
    description:
      'Rotating magnetic rotor inducing back-EMF E = ke · ω in the stator windings.',
    isRotating: true,
    source: 'Coupled Procedural Subsystem',
  };

  const rotorCore = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.11, 0.11, 0.19, 24)), steelMat);
  rotorCore.rotation.z = Math.PI * 0.5;
  rotorCore.position.x = 0.31;
  rotorCore.userData.componentMeta = genRotorMeta;
  rotatingCouplingGroup.add(flangeA, couplingSpider, genShaft, rotorCore);

  const poleGeom = trackGeom(new THREE.BoxGeometry(0.17, 0.035, 0.045));
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    const pole = new THREE.Mesh(poleGeom, magnetMat);
    pole.position.set(0.31, Math.cos(angle) * 0.112, Math.sin(angle) * 0.112);
    pole.rotation.x = angle;
    pole.userData.componentMeta = genRotorMeta;
    rotatingCouplingGroup.add(pole);
  }
  registerPart(rotorCore, 0x94a3b8, 0x3b82f6);
  rootGroup.add(rotatingCouplingGroup);

  // 2. Stationary Generator Stator & Cutaway Housing
  const statorMeta: SelectableComponentMeta = {
    id: 'sys_generator_stator',
    name: '3-Phase PMSG Stator & Finned Housing',
    category: 'electrical_subsystem',
    role: 'generator_stator',
    dimensionsLabel: 'OD 0.36 m × L 0.30 m (Cutaway Inspection View)',
    materialAssumption: 'Cast Aluminum Frame + Class-F Copper Stator Windings',
    description:
      'Stationary stator housing applying electromagnetic counter-torque T_gen while converting shaft power to electricity.',
    isRotating: false,
    source: 'Coupled Procedural Subsystem',
  };

  const statorMesh = new THREE.Mesh(
    trackGeom(new THREE.CylinderGeometry(0.18, 0.18, 0.26, 28, 1, true, Math.PI * 0.25, Math.PI * 1.5)),
    housingMat
  );
  statorMesh.rotation.z = Math.PI * 0.5;
  statorMesh.position.set(shaftAxisEndX + 0.31, shaftCenterY, shaftCenterZ);
  statorMesh.castShadow = true;
  statorMesh.userData.componentMeta = statorMeta;
  registerPart(statorMesh, 0x475569, 0x0ea5e9);
  rootGroup.add(statorMesh);

  const coilGeom = trackGeom(new THREE.TorusGeometry(0.148, 0.018, 10, 24, Math.PI * 1.45));
  for (let c = -1; c <= 1; c++) {
    const coil = new THREE.Mesh(coilGeom, copperMat);
    coil.rotation.y = Math.PI * 0.5;
    coil.rotation.z = Math.PI * 0.25;
    coil.position.set(shaftAxisEndX + 0.31 + c * 0.07, shaftCenterY, shaftCenterZ);
    coil.userData.componentMeta = statorMeta;
    rootGroup.add(coil);
  }

  const endPlateGeom = trackGeom(new THREE.CylinderGeometry(0.182, 0.182, 0.025, 24));
  const frontEnd = new THREE.Mesh(endPlateGeom, statorMat);
  frontEnd.rotation.z = Math.PI * 0.5;
  frontEnd.position.set(shaftAxisEndX + 0.18, shaftCenterY, shaftCenterZ);
  frontEnd.castShadow = true;
  frontEnd.userData.componentMeta = statorMeta;

  const rearEnd = new THREE.Mesh(endPlateGeom, statorMat);
  rearEnd.rotation.z = Math.PI * 0.5;
  rearEnd.position.set(shaftAxisEndX + 0.44, shaftCenterY, shaftCenterZ);
  rearEnd.castShadow = true;
  rearEnd.userData.componentMeta = statorMeta;

  const colHeight = Math.max(0.1, shaftCenterY - groundY - 0.06);
  const genPedestal = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.24, colHeight, 0.16)), statorMat);
  genPedestal.position.set(shaftAxisEndX + 0.31, groundY + colHeight * 0.5 + 0.02, shaftCenterZ);
  genPedestal.castShadow = true;
  genPedestal.receiveShadow = true;
  genPedestal.userData.componentMeta = statorMeta;

  const genBase = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.36, 0.04, 0.28)), statorMat);
  genBase.position.set(shaftAxisEndX + 0.31, groundY + 0.02, shaftCenterZ);
  genBase.receiveShadow = true;
  genBase.userData.componentMeta = statorMeta;

  const junctionBox = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.1, 0.06, 0.09)), statorMat);
  junctionBox.position.set(shaftAxisEndX + 0.31, shaftCenterY + 0.205, shaftCenterZ);
  junctionBox.userData.componentMeta = statorMeta;
  registerPart(genPedestal, 0x334155, 0x475569);
  rootGroup.add(frontEnd, rearEnd, genPedestal, genBase, junctionBox);

  // 3. Electrical Receiver Cabinet & Power Conduit
  const receiverMeta: SelectableComponentMeta = {
    id: 'sys_electrical_receiver',
    name: 'Electrical Receiver & Load Controller',
    category: 'electrical_subsystem',
    role: 'electrical_receiver',
    dimensionsLabel: 'Load Bank / Battery Cabinet (0.36 × 0.36 × 0.26 m)',
    materialAssumption: 'Powder-Coated Aluminum Enclosure + Variable Load / LiFePO4 Bank',
    description:
      'Consumes or stores generated electrical output. Increasing load increases generator counter-torque.',
    isRotating: false,
    source: 'Coupled Procedural Subsystem',
  };

  const receiverPos = new THREE.Vector3(shaftAxisEndX + 0.72, groundY + 0.18, shaftCenterZ + 0.35);
  const cabinet = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.36, 0.36, 0.26)), receiverBoxMat);
  cabinet.position.copy(receiverPos);
  cabinet.castShadow = true;
  cabinet.receiveShadow = true;
  cabinet.userData.componentMeta = receiverMeta;
  registerPart(cabinet, 0xf1f5f9, 0x10b981);

  const cabinetTrim = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.38, 0.03, 0.28)), statorMat);
  cabinetTrim.position.set(receiverPos.x, groundY + 0.015, receiverPos.z);
  cabinetTrim.userData.componentMeta = receiverMeta;

  const receiverFillMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.02, 0.22, 0.16)), receiverLedMat);
  receiverFillMesh.position.set(receiverPos.x - 0.182, receiverPos.y, receiverPos.z);
  receiverFillMesh.userData.componentMeta = receiverMeta;

  rootGroup.add(cabinet, cabinetTrim, receiverFillMesh);

  const conduitCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(shaftAxisEndX + 0.02, shaftCenterY, shaftCenterZ),
    new THREE.Vector3(shaftAxisEndX + 0.31, shaftCenterY, shaftCenterZ),
    new THREE.Vector3(shaftAxisEndX + 0.31, shaftCenterY + 0.21, shaftCenterZ),
    new THREE.Vector3(shaftAxisEndX + 0.52, shaftCenterY + 0.12, shaftCenterZ + 0.15),
    new THREE.Vector3(receiverPos.x - 0.05, receiverPos.y + 0.18, receiverPos.z),
  ]);

  const conduitMesh = new THREE.Mesh(
    trackGeom(new THREE.TubeGeometry(conduitCurve, 32, 0.013, 8, false)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x64748b,
        roughness: 0.45,
        metalness: 0.35,
        transparent: true,
        opacity: 0.65,
      })
    )
  );
  conduitMesh.userData.componentMeta = receiverMeta;
  rootGroup.add(conduitMesh);

  // Subtle translucent blue-purple energy flow capsules along the transmission path
  const PULSE_COUNT = 12;
  const pulseGeom = trackGeom(new THREE.SphereGeometry(0.02, 10, 10));
  const pulseMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0x6366f1, transparent: true, opacity: 0.78 })
  );
  const energyPulses = new THREE.InstancedMesh(pulseGeom, pulseMat, PULSE_COUNT);
  energyPulses.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rootGroup.add(energyPulses);

  // 4. Optional Hybrid Solar PV Array mounted beside the receiver cabinet
  const solarMeta: SelectableComponentMeta = {
    id: 'sys_solar_array',
    name: 'Complementary Solar PV Array (Separate MPPT)',
    category: 'electrical_subsystem',
    role: 'electrical_receiver',
    dimensionsLabel: 'Tilted PV Array (11° South, Rajapalayam 9.46° N)',
    materialAssumption: 'Monocrystalline Si Modules + Galvanized Mounting Rack',
    description:
      'Complementary solar generation connected via its own dedicated Solar MPPT controller to the common DC bus.',
    isRotating: false,
    source: 'Coupled Procedural Subsystem',
  };
  const solarGroup = new THREE.Group();
  solarGroup.position.set(shaftAxisEndX + 0.72, groundY, shaftCenterZ - 0.58);
  const pvPost = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.025, 0.03, 0.34, 12)), statorMat);
  pvPost.position.set(0, 0.17, 0);
  pvPost.castShadow = true;
  pvPost.userData.componentMeta = solarMeta;

  const pvFrame = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.56, 0.022, 0.38)), steelMat);
  pvFrame.position.set(0, 0.34, 0);
  pvFrame.rotation.x = 0.2;
  pvFrame.castShadow = true;
  pvFrame.userData.componentMeta = solarMeta;

  const pvCellMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e3a8a, metalness: 0.4, roughness: 0.22 }));
  const pvCell = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.52, 0.026, 0.34)), pvCellMat);
  pvCell.position.set(0, 0.342, 0);
  pvCell.rotation.x = 0.2;
  pvCell.userData.componentMeta = solarMeta;
  solarGroup.add(pvPost, pvFrame, pvCell);
  rootGroup.add(solarGroup);

  let pulsePhase = 0;
  const dummy = new THREE.Object3D();
  const pt = new THREE.Vector3();

  return {
    rootGroup,
    rotatingCouplingGroup,
    update: ({
      dt,
      rotorAngleRad,
      electricalPowerW,
      ratedPowerW,
      generatorTempC,
      ambientTempC,
      loadType,
      batterySocPct,
      showEnergyFlow,
      showSolarArray = true,
      mode,
    }) => {
      rotatingCouplingGroup.rotation.x = rotorAngleRad;
      solarGroup.visible = showSolarArray;

      const isWf = mode === 'wireframe';
      wireframeMeshes.forEach((wf) => {
        wf.visible = isWf;
      });
      materialInspectors.forEach((fn) => fn(mode));

      const powerNorm = Math.min(1.2, Math.max(0, electricalPowerW / Math.max(10, ratedPowerW)));
      energyPulses.visible = showEnergyFlow && electricalPowerW > 0.05 && !isWf;

      if (energyPulses.visible) {
        const flowSpeed = 0.25 + 1.05 * Math.min(1, powerNorm);
        pulsePhase = (pulsePhase + dt * flowSpeed) % 1;
        for (let i = 0; i < PULSE_COUNT; i++) {
          const u = (pulsePhase + i / PULSE_COUNT) % 1;
          conduitCurve.getPointAt(u, pt);
          dummy.position.copy(pt);
          dummy.scale.setScalar(0.65 + 0.55 * Math.min(1, powerNorm));
          dummy.updateMatrix();
          energyPulses.setMatrixAt(i, dummy.matrix);
        }
        energyPulses.instanceMatrix.needsUpdate = true;
      }

      const barFrac =
        loadType === 'battery'
          ? Math.max(0.08, batterySocPct / 100)
          : Math.max(0.08, Math.min(1, powerNorm));
      receiverFillMesh.scale.y = barFrac;
      receiverLedMat.emissiveIntensity = 0.18 + 0.65 * Math.min(1, powerNorm);
      receiverLedMat.color.setHex(loadType === 'battery' ? 0x7c3aed : 0x2563eb);
      receiverLedMat.emissive.setHex(loadType === 'battery' ? 0x7c3aed : 0x3b82f6);

      if (mode === 'temperature') {
        const deltaT = Math.max(0, generatorTempC - ambientTempC);
        const heatNorm = Math.min(1, deltaT / 45);
        // Thermal palette across generator & receiver: warm orange/red/white on windings & stator, cool blue/purple on receiver cabinet
        copperMat.color.setRGB(1.0, 0.55 + 0.35 * heatNorm, 0.18 + 0.55 * heatNorm);
        copperMat.emissive.setRGB(0.65 + 0.35 * heatNorm, 0.25 * heatNorm, 0.04);
        statorMat.color.setRGB(0.92 * heatNorm + 0.18, 0.48 * heatNorm + 0.25, 0.15 + 0.5 * (1 - heatNorm));
        statorMat.emissive.setRGB(0.45 * heatNorm, 0.14 * heatNorm, 0.02);
        steelMat.color.setRGB(0.25 + 0.72 * heatNorm, 0.45 + 0.32 * heatNorm, 0.85 - 0.65 * heatNorm);
        steelMat.emissive.setRGB(0.25 * heatNorm, 0.1 * heatNorm, 0.02);
        receiverBoxMat.color.setRGB(0.16, 0.18, 0.58);
        receiverBoxMat.emissive.setRGB(0.05, 0.06, 0.22);
        housingMat.opacity = 0.44;
      } else {
        copperMat.color.setHex(0xd97706);
        copperMat.emissive.setRGB(0, 0, 0);
        statorMat.color.setHex(0x334155);
        statorMat.emissive.setRGB(0, 0, 0);
        receiverBoxMat.emissive.setRGB(0, 0, 0);
        housingMat.opacity = isWf ? 0.16 : 0.85;
      }
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
