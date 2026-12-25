import * as THREE from 'three';
import type { SelectedPartInfo } from './ArchimedesTerrainViewer';
import type { TwinArchitectureId } from './turbineTwinEngine';

export interface ProceduralMaterialSwap {
  mesh: THREE.Mesh;
  origMat: THREE.Material;
  wireMat: THREE.MeshBasicMaterial;
  roleMat: THREE.MeshStandardMaterial;
}

export interface BuiltTurbineRig {
  root: THREE.Group;
  rotorSpinGroup: THREE.Group;
  spinAxis: 'x' | 'y';
  rotorCenterLocalY: number;
  rotorRadiusScene: number;
  hasYaw: boolean;
  clickable: THREE.Object3D[];
  matSwaps: ProceduralMaterialSwap[];
  calloutRotorText: string;
  calloutFlangeText: string;
  dispose: () => void;
}

function createAirfoilShape(chord: number, thicknessRatio = 0.16): THREE.Shape {
  const s = new THREE.Shape();
  const n = 16;
  // NACA-00xx style symmetrical airfoil
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = (t - 0.35) * chord;
    const yt =
      5 *
      thicknessRatio *
      chord *
      (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t ** 2 + 0.2843 * t ** 3 - 0.1015 * t ** 4);
    if (i === 0) s.moveTo(x, yt);
    else s.lineTo(x, yt);
  }
  for (let i = n; i >= 0; i--) {
    const t = i / n;
    const x = (t - 0.35) * chord;
    const yt =
      5 *
      thicknessRatio *
      chord *
      (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t ** 2 + 0.2843 * t ** 3 - 0.1015 * t ** 4);
    s.lineTo(x, -yt);
  }
  s.closePath();
  return s;
}

function registerMesh(
  mesh: THREE.Mesh,
  info: SelectedPartInfo,
  roleColor: string,
  clickable: THREE.Object3D[],
  matSwaps: ProceduralMaterialSwap[]
) {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.partInfo = info;
  clickable.push(mesh);
  const origMat = mesh.material as THREE.Material;
  matSwaps.push({
    mesh,
    origMat,
    wireMat: new THREE.MeshBasicMaterial({ color: roleColor, wireframe: true }),
    roleMat: new THREE.MeshStandardMaterial({ color: roleColor, roughness: 0.4, metalness: 0.35 }),
  });
}

/**
 * Builds realistic, non-clipping 3D assemblies for all HAWT & VAWT types.
 * Every assembly's bottom mounting base sits strictly at local y = 0 (flush on top of the mast flange).
 */
export function buildProceduralTurbine(
  architectureId: Exclude<TwinArchitectureId, 'archimedean_glb'>,
  modelLabel: string,
  rotorDiaM: number,
  rotorHeightM: number | null
): BuiltTurbineRig {
  const root = new THREE.Group();
  const rotorSpinGroup = new THREE.Group();
  const clickable: THREE.Object3D[] = [];
  const matSwaps: ProceduralMaterialSwap[] = [];

  const whiteComposite = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.28, metalness: 0.08 });
  const bladeBlueAccent = new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.32, metalness: 0.15 });
  const bladeEmerald = new THREE.MeshStandardMaterial({ color: '#059669', roughness: 0.32, metalness: 0.18 });
  const steelDark = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.35, metalness: 0.78 });
  const steelMid = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.3, metalness: 0.82 });
  const copperAccent = new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.38, metalness: 0.68 });
  const genBody = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.42, metalness: 0.65 });

  let spinAxis: 'x' | 'y' = 'y';
  let rotorCenterLocalY = 1.0;
  let rotorRadiusScene = 0.75;
  let hasYaw = false;
  let calloutRotorText = 'Rotor Blades';
  let calloutFlangeText = 'Base PMSG & Flange (Flush)';

  if (architectureId === 'hawt_3blade') {
    spinAxis = 'x';
    hasYaw = true;
    const scaleR = Math.max(0.75, Math.min(1.25, rotorDiaM * 0.27));
    const nacelleY = 0.34;
    rotorCenterLocalY = nacelleY;
    rotorRadiusScene = scaleR;
    calloutRotorText = '3-Blade HAWT Rotor';
    calloutFlangeText = 'Yaw Bearing Collar (Flush)';

    // Yaw bearing collar sitting strictly at y = 0 .. 0.18
    const yawCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.18, 28), steelDark);
    yawCollar.position.y = 0.09;
    registerMesh(
      yawCollar,
      { id: 'yaw', label: 'Yaw Bearing & Slew Ring', role: 'Azimuth Alignment Bearing', material: '42CrMo Hardened Steel', status: 'Auto/Manual Wind Tracking' },
      '#10b981',
      clickable,
      matSwaps
    );
    root.add(yawCollar);

    const yawNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.11, 0.18, 24), steelMid);
    yawNeck.position.y = 0.24;
    registerMesh(yawNeck, { id: 'neck', label: 'Yaw Support Neck', role: 'Nacelle Bedplate Support', material: 'Cast Ductile Iron', status: 'Stationary Relative to Nacelle' }, '#475569', clickable, matSwaps);
    root.add(yawNeck);

    // Aerodynamic Nacelle (fiberglass shell along X, intake at -X facing wind!)
    const nacelle = new THREE.Mesh(new THREE.CapsuleGeometry(0.165, 0.52, 10, 24), whiteComposite);
    nacelle.rotation.z = Math.PI / 2;
    nacelle.position.set(0.14, nacelleY, 0);
    registerMesh(
      nacelle,
      { id: 'nacelle', label: `Nacelle & PMSG (${modelLabel})`, role: 'Direct-Drive Generator Housing', material: 'UV-Stabilized GFRP + Finned PMSG Core', status: 'Stationary Housing (Tracks Wind)' },
      '#7c3aed',
      clickable,
      matSwaps
    );
    root.add(nacelle);

    // Cooling fins ring on rear of nacelle
    for (let f = 0; f < 5; f++) {
      const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.178, 0.178, 0.016, 24), steelDark);
      fin.rotation.z = Math.PI / 2;
      fin.position.set(0.22 + f * 0.045, nacelleY, 0);
      fin.castShadow = true;
      root.add(fin);
    }

    // Tail boom & vertical rudder vane (for small residential HAWT passive yaw)
    const tailBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.85, 14), steelMid);
    tailBoom.rotation.z = Math.PI / 2;
    tailBoom.position.set(0.75, nacelleY + 0.04, 0);
    tailBoom.castShadow = true;
    root.add(tailBoom);

    const tailShape = new THREE.Shape();
    tailShape.moveTo(0, -0.08);
    tailShape.lineTo(0.32, 0.02);
    tailShape.lineTo(0.38, 0.34);
    tailShape.lineTo(0.08, 0.24);
    tailShape.closePath();
    const tailGeo = new THREE.ExtrudeGeometry(tailShape, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
    const tailVane = new THREE.Mesh(tailGeo, bladeBlueAccent);
    tailVane.position.set(1.06, nacelleY - 0.02, -0.009);
    registerMesh(
      tailVane,
      { id: 'tail', label: 'Passive Yaw Tail Vane', role: 'Self-Aligning Wind Vane', material: 'Marine-Grade Aluminum Sheet', status: 'Aerodynamic Yaw Stabilization' },
      '#0284c7',
      clickable,
      matSwaps
    );
    root.add(tailVane);

    // Spinning rotor hub + nose cone + 3 tapered airfoil blades at upwind side (-0.34)
    rotorSpinGroup.position.set(-0.32, nacelleY, 0);
    root.add(rotorSpinGroup);

    const noseCone = new THREE.Mesh(new THREE.ConeGeometry(0.145, 0.34, 24), bladeBlueAccent);
    noseCone.rotation.z = Math.PI / 2;
    noseCone.position.set(-0.16, 0, 0);
    registerMesh(
      noseCone,
      { id: 'spinner', label: 'Aerodynamic Spinner Cone', role: 'Low-Drag Nose Fairing', material: 'Fiberglass Composite', status: 'Rotating Around Horizontal X-Axis' },
      '#0ea5e9',
      clickable,
      matSwaps
    );
    rotorSpinGroup.add(noseCone);

    const hubDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.14, 24), steelDark);
    hubDrum.rotation.z = Math.PI / 2;
    rotorSpinGroup.add(hubDrum);

    const airfoil = createAirfoilShape(0.12, 0.16);
    const bladeGeo = new THREE.ExtrudeGeometry(airfoil, {
      depth: scaleR,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.004,
      bevelSegments: 2,
      steps: 10,
    });
    // Taper tip chord and apply subtle aerodynamic twist along blade length
    const bp = bladeGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bp.count; i++) {
      const z = bp.getZ(i);
      const t = Math.max(0, Math.min(1, z / scaleR));
      const taper = 1.0 - 0.58 * t;
      const twist = (12 - 10 * t) * (Math.PI / 180);
      const x0 = bp.getX(i) * taper;
      const y0 = bp.getY(i) * (taper * 0.9);
      bp.setX(i, x0 * Math.cos(twist) - y0 * Math.sin(twist));
      bp.setY(i, x0 * Math.sin(twist) + y0 * Math.cos(twist));
    }
    bladeGeo.computeVertexNormals();

    for (let b = 0; b < 3; b++) {
      const holder = new THREE.Group();
      holder.rotation.x = (b * Math.PI * 2) / 3;
      const blade = new THREE.Mesh(bladeGeo, whiteComposite);
      // Point blade outward along +Y inside holder
      blade.rotation.x = -Math.PI / 2;
      blade.position.set(0, 0.08, 0);
      registerMesh(
        blade,
        { id: `blade-${b}`, label: `HAWT Airfoil Blade #${b + 1}`, role: 'Lift-Driven Tapered Blade', material: 'GFRP Epoxy Composite (NACA Twisted)', status: 'Rotating Around X-Axis' },
        '#2563eb',
        clickable,
        matSwaps
      );
      // Safety tip stripe
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.018, scaleR * 0.14, 0.055), bladeBlueAccent);
      tip.position.set(0, 0.08 + scaleR * 0.91, 0);
      holder.add(blade, tip);
      rotorSpinGroup.add(holder);
    }
  } else {
    // ============ VERTICAL-AXIS TURBINES (OMNIDIRECTIONAL, SPIN Y) ============
    spinAxis = 'y';
    hasYaw = false;
    const baseH = 0.28;

    // Stationary Base Mounting Plate + PMSG Generator Drum flush on top of mast flange (y = 0)
    const genHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, baseH, 28), genBody);
    genHousing.position.y = baseH * 0.5;
    registerMesh(
      genHousing,
      { id: 'vawt-gen', label: `Base Direct-Drive PMSG (${modelLabel})`, role: 'Low-RPM Permanent Magnet Generator', material: 'Powder-Coated Cast Aluminum + NdFeB Core', status: 'Stationary on Bolted Mast Flange' },
      '#7c3aed',
      clickable,
      matSwaps
    );
    root.add(genHousing);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.09, 24), copperAccent);
    collar.position.y = baseH + 0.045;
    root.add(collar);

    rotorSpinGroup.position.set(0, baseH + 0.09, 0);
    root.add(rotorSpinGroup);

    const aspect = rotorHeightM ? Math.max(0.95, Math.min(2.6, rotorHeightM / Math.max(0.6, rotorDiaM))) : 1.45;
    const visR = architectureId === 'vawt_darrieus' ? 0.58 : Math.max(0.55, Math.min(0.88, rotorDiaM * 0.3));
    const visH = Math.max(1.15, Math.min(2.2, visR * 2 * Math.min(1.65, aspect * 0.78)));
    rotorRadiusScene = visR;
    rotorCenterLocalY = baseH + 0.09 + visH * 0.5;

    // Central Vertical Rotor Shaft
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.052, visH + 0.08, 22), steelMid);
    shaft.position.y = visH * 0.5;
    registerMesh(
      shaft,
      { id: 'vawt-shaft', label: 'Central Vertical Torque Shaft', role: 'Primary Rotor-to-Generator Shaft', material: 'EN24 / SS316 Machined Alloy Steel', status: 'Rotating Around Vertical Y-Axis' },
      '#f59e0b',
      clickable,
      matSwaps
    );
    rotorSpinGroup.add(shaft);

    const topCap = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.12, 18), steelDark);
    topCap.position.y = visH + 0.08;
    rotorSpinGroup.add(topCap);

    if (architectureId === 'vawt_h_darrieus') {
      calloutRotorText = 'Straight Airfoils (H-Darrieus)';
      const airfoil = createAirfoilShape(0.14, 0.18);
      const bladeGeo = new THREE.ExtrudeGeometry(airfoil, {
        depth: visH,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.004,
        bevelSegments: 2,
      });
      for (let i = 0; i < 3; i++) {
        const ang = (i * Math.PI * 2) / 3;
        const armGroup = new THREE.Group();
        armGroup.rotation.y = ang;

        const blade = new THREE.Mesh(bladeGeo, whiteComposite);
        blade.rotation.x = -Math.PI / 2;
        blade.position.set(visR, 0, 0);
        registerMesh(
          blade,
          { id: `hblade-${i}`, label: `H-Darrieus Airfoil Blade #${i + 1}`, role: 'Vertical Lift Airfoil', material: 'Extruded Aluminum / GFRP (NACA Symmetrical)', status: 'Rotating Around Vertical Y-Axis' },
          '#2563eb',
          clickable,
          matSwaps
        );
        armGroup.add(blade);

        // Two radial strut arms at 25% and 75% blade height
        for (const hFrac of [0.24, 0.76]) {
          const strut = new THREE.Mesh(new THREE.BoxGeometry(visR, 0.042, 0.055), steelDark);
          strut.position.set(visR * 0.5, visH * hFrac, 0);
          strut.castShadow = true;
          armGroup.add(strut);
          const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.06, 16), bladeBlueAccent);
          clamp.position.y = visH * hFrac;
          armGroup.add(clamp);
        }
        rotorSpinGroup.add(armGroup);
      }
    } else if (architectureId === 'vawt_savonius') {
      calloutRotorText = 'Dual S-Rotor Scoops (Savonius)';
      const rScoop = visR * 0.52;
      const overlap = visR * 0.14;
      const scoopGeo = new THREE.CylinderGeometry(rScoop, rScoop, visH * 0.92, 24, 1, true, 0, Math.PI);
      const scoopMatA = new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.34, metalness: 0.35, side: THREE.DoubleSide });
      const scoopMatB = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.28, metalness: 0.55, side: THREE.DoubleSide });

      const scoop1 = new THREE.Mesh(scoopGeo, scoopMatA);
      scoop1.position.set(rScoop - overlap, visH * 0.5, 0);
      scoop1.rotation.y = Math.PI * 0.5;
      registerMesh(
        scoop1,
        { id: 'sav-1', label: 'Savonius Driving Scoop #1', role: 'Semi-Cylindrical Drag Bucket', material: 'Marine Aluminum / Coated Sheet', status: 'High-Torque Low-RPM Rotation' },
        '#2563eb',
        clickable,
        matSwaps
      );

      const scoop2 = new THREE.Mesh(scoopGeo, scoopMatB);
      scoop2.position.set(-(rScoop - overlap), visH * 0.5, 0);
      scoop2.rotation.y = -Math.PI * 0.5;
      registerMesh(
        scoop2,
        { id: 'sav-2', label: 'Savonius Return Scoop #2', role: 'Semi-Cylindrical Drag Bucket', material: 'Marine Aluminum / Coated Sheet', status: 'High-Torque Low-RPM Rotation' },
        '#0ea5e9',
        clickable,
        matSwaps
      );
      rotorSpinGroup.add(scoop1, scoop2);

      // End plates (top, mid, bottom) to trap scoop vortex
      for (const yPos of [visH * 0.04, visH * 0.5, visH * 0.96]) {
        const plate = new THREE.Mesh(new THREE.CylinderGeometry(visR * 0.96, visR * 0.96, 0.025, 32), steelDark);
        plate.position.y = yPos;
        plate.castShadow = true;
        rotorSpinGroup.add(plate);
      }
    } else if (architectureId === 'vawt_darrieus') {
      calloutRotorText = 'Troposkein Blades (Darrieus)';
      // True eggbeater curved loop
      for (let i = 0; i < 3; i++) {
        const pts: THREE.Vector3[] = [];
        const steps = 20;
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const y = t * visH;
          const rProfile = Math.sin(t * Math.PI) * visR;
          pts.push(new THREE.Vector3(rProfile, y, 0));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const tubeGeo = new THREE.TubeGeometry(curve, 32, 0.036, 12, false);
        const blade = new THREE.Mesh(tubeGeo, i % 2 === 0 ? whiteComposite : bladeBlueAccent);
        const grp = new THREE.Group();
        grp.rotation.y = (i * Math.PI * 2) / 3;
        registerMesh(
          blade,
          { id: `dblade-${i}`, label: `Darrieus Troposkein Blade #${i + 1}`, role: 'Curved Lift Airfoil Loop', material: 'Pultruded Aluminum / Carbon-GFRP', status: 'High-TSR Vertical Rotation' },
          '#2563eb',
          clickable,
          matSwaps
        );
        grp.add(blade);
        rotorSpinGroup.add(grp);
      }
      // Upper & lower hub rings
      for (const yPos of [0.06, visH - 0.06]) {
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.07, 20), steelDark);
        hub.position.y = yPos;
        rotorSpinGroup.add(hub);
      }
    } else {
      // vawt_helical (Gorlov / VisionAIR3 style 120° helical twist)
      calloutRotorText = 'Helical Lift Blades (Gorlov)';
      const twistTotal = (Math.PI * 2) / 3; // 120° helix across height
      for (let i = 0; i < 3; i++) {
        const baseAng = (i * Math.PI * 2) / 3;
        const pts: THREE.Vector3[] = [];
        const steps = 28;
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const theta = baseAng + t * twistTotal;
          const y = 0.08 + t * (visH - 0.16);
          pts.push(new THREE.Vector3(Math.cos(theta) * visR, y, Math.sin(theta) * visR));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const bladeGeo = new THREE.TubeGeometry(curve, 44, 0.045, 12, false);
        const blade = new THREE.Mesh(bladeGeo, i === 0 ? bladeEmerald : whiteComposite);
        registerMesh(
          blade,
          { id: `hel-${i}`, label: `Helical Blade #${i + 1}`, role: 'Twisted Gorlov Lift Airfoil', material: 'Composite Helical Layup (120° Phase)', status: 'Low-Ripple Smooth Vertical Rotation' },
          '#059669',
          clickable,
          matSwaps
        );
        rotorSpinGroup.add(blade);

        // Bottom & top spider spokes connecting blade ends to central shaft
        for (const [endPt, yH] of [
          [pts[0], 0.08],
          [pts[pts.length - 1], visH - 0.08],
        ] as const) {
          const len = Math.hypot(endPt.x, endPt.z);
          const spoke = new THREE.Mesh(new THREE.BoxGeometry(len, 0.032, 0.042), steelDark);
          const aSpoke = Math.atan2(endPt.z, endPt.x);
          spoke.position.set(endPt.x * 0.5, yH, endPt.z * 0.5);
          spoke.rotation.y = -aSpoke;
          spoke.castShadow = true;
          rotorSpinGroup.add(spoke);
        }
      }
    }
  }

  return {
    root,
    rotorSpinGroup,
    spinAxis,
    rotorCenterLocalY,
    rotorRadiusScene,
    hasYaw,
    clickable,
    matSwaps,
    calloutRotorText,
    calloutFlangeText,
    dispose: () => {
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
        }
      });
      whiteComposite.dispose();
      bladeBlueAccent.dispose();
      bladeEmerald.dispose();
      steelDark.dispose();
      steelMid.dispose();
      copperAccent.dispose();
      genBody.dispose();
      for (const s of matSwaps) {
        s.wireMat.dispose();
        s.roleMat.dispose();
      }
    },
  };
}
