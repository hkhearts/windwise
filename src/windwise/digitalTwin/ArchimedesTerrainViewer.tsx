import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { analyzeAndSegmentGLB } from '../../engine/glbAnalyzer';
import { createWaveWindRibbons } from '../../engine/scene/WaveWindRibbons';
import { createVolumetricField3D } from '../../engine/scene/VolumetricField3D';
import type { PrimaryVisualizationMode, SimulationTelemetry } from '../../types/simulation';
import type { ArchimedesCalibrationParams } from './archimedesPerfEngine';
import type { TwinArchitectureId, UnifiedTwinInstantState } from './turbineTwinEngine';
import { buildProceduralTurbine, type BuiltTurbineRig } from './turbineModels3D';
import { sampleTerrainElevationM, type TerrainGridData } from './terrainService';

export type TwinVizMode =
  | 'normal'
  | 'velocity'
  | 'pressure'
  | 'temperature'
  | 'torque'
  | 'force'
  | 'material'
  | 'wireframe';

export type TwinCameraPreset = 'iso' | 'front' | 'side' | 'top' | 'flange';

export interface SelectedPartInfo {
  id: string;
  label: string;
  role: string;
  material: string;
  status: string;
}

interface Props {
  terrain: TerrainGridData;
  architectureId: TwinArchitectureId;
  modelLabel: string;
  rotorDiaM: number;
  rotorHeightM: number | null;
  config: ArchimedesCalibrationParams;
  windSpeedMs: number;
  windDirectionDeg: number;
  isPlaying: boolean;
  vizMode: TwinVizMode;
  instantState: UnifiedTwinInstantState;
  cameraPreset: TwinCameraPreset;
  cameraPresetNonce: number;
  ambientTempC: number;
  resetRotorNonce: number;
  showLabels: boolean;
  latitude: number;
  longitude: number;
  onSelectPart?: (info: SelectedPartInfo | null) => void;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
}

const TERRAIN_SCENE_SPAN = 26;
const ELEV_EXAGGERATION = 0.085;

function makeTelemetry(
  state: UnifiedTwinInstantState,
  rotorAngleRad: number,
  ambientTempC: number
): SimulationTelemetry {
  return {
    simTimeS: 0,
    rotorAngleRad,
    rotorAngleDeg: ((rotorAngleRad * 180) / Math.PI) % 360,
    omegaRadS: state.omegaRadS,
    rpm: state.rotorRpm,
    alphaRadS2: 0,
    tipSpeedMs: state.tsr * Math.max(0.1, state.effectiveWindMs),
    tsr: state.tsr,
    airDensityKgM3: 1.15,
    sweptAreaM2: state.sweptAreaM2,
    yawMisalignmentDeg: state.yawMisalignmentDeg,
    effectiveWindSpeedMs: state.effectiveWindMs,
    availableWindPowerW: state.availableWindPowerW,
    aerodynamicTorqueNm: state.torqueNm,
    generatorCounterTorqueNm: state.torqueNm * 0.8,
    frictionTorqueNm: 0.1,
    netTorqueNm: 0,
    aerodynamicPowerW: state.mechanicalPowerW,
    shaftPowerW: state.mechanicalPowerW,
    mechanicalLossW: 0,
    generatorInputPowerW: state.mechanicalPowerW,
    electricalOutputPowerW: state.electricalPowerW,
    generatorLossW: Math.max(0, state.mechanicalPowerW - state.electricalPowerW),
    loadPowerW: state.electricalPowerW,
    generatorEfficiency: 0.85,
    systemEfficiency: state.availableWindPowerW > 0 ? state.electricalPowerW / state.availableWindPowerW : 0,
    cp: state.cpOperating,
    voltageV: 48,
    currentA: state.electricalPowerW / 48,
    accumulatedEnergyWh: 0,
    batterySocPct: 50,
    reynoldsNumber: Math.max(1000, Math.round(state.effectiveWindMs * 15000)),
    ambientTempC,
    generatorTempC: ambientTempC + Math.min(28, state.electricalPowerW * 0.015),
    bearingTempC: ambientTempC + Math.min(12, state.rotorRpm * 0.04),
    structuralRootBendingNm: state.torqueNm * 1.4,
    blades: [0, 1, 2].map((i) => ({
      bladeIndex: i,
      name: `Blade #${i + 1}`,
      azimuthDeg: ((rotorAngleRad * 180) / Math.PI + i * 120) % 360,
      localRelVelocityMs: state.effectiveWindMs * 1.15,
      aoaDeg: 14,
      reynoldsNumber: 120000,
      cl: 0.72,
      cd: 0.35,
      liftForceN: state.torqueNm * 0.7,
      dragForceN: state.torqueNm * 0.45,
      tangentialForceN: state.torqueNm * 0.65,
      radialForceN: state.torqueNm * 0.2,
      resultantForceN: state.torqueNm * 0.88,
      torqueNm: state.torqueNm / 3,
      estimatedDeltaPa: state.estimatedDeltaPa,
    })),
  };
}

function createCompassRingTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(30, 64, 175, 0.5)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(256, 256, 224, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(100, 116, 139, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(256, 256, 198, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 36; i++) {
    const a = (i * Math.PI) / 18;
    const r0 = i % 9 === 0 ? 186 : i % 3 === 0 ? 202 : 212;
    ctx.strokeStyle = i % 9 === 0 ? 'rgba(29, 78, 216, 0.85)' : 'rgba(100, 116, 139, 0.45)';
    ctx.lineWidth = i % 9 === 0 ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(a) * r0, 256 + Math.sin(a) * r0);
    ctx.lineTo(256 + Math.cos(a) * 224, 256 + Math.sin(a) * 224);
    ctx.stroke();
  }

  ctx.font = 'bold 34px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#dc2626';
  ctx.fillText('N', 256, 52);
  ctx.fillStyle = '#1e3a8a';
  ctx.fillText('S', 256, 460);
  ctx.fillText('E', 462, 256);
  ctx.fillText('W', 50, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

export const ArchimedesTerrainViewer: React.FC<Props> = ({
  terrain,
  architectureId,
  modelLabel,
  rotorDiaM,
  rotorHeightM,
  config,
  windSpeedMs,
  windDirectionDeg,
  isPlaying,
  vizMode,
  instantState,
  cameraPreset,
  cameraPresetNonce,
  ambientTempC,
  resetRotorNonce,
  showLabels,
  latitude,
  longitude,
  onSelectPart,
  onCanvasReady,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('ready');
  const [loadError, setLoadError] = useState('');
  const [calloutTexts, setCalloutTexts] = useState({
    rotor: 'Rotor Blades',
    flange: 'Bolted Flange (Flush)',
  });

  // GLB refs & metrics
  const glbBaseToAxisRef = useRef(0.76);
  const glbCenterXOffsetRef = useRef(0);
  const activeCenterYRef = useRef(0.9);
  const activeHasYawRef = useRef(true);
  const glbLoadedOnceRef = useRef(false);

  // Swap hook to switch procedural turbine without rebuilding WebGL context
  const swapProceduralRef = useRef<((arch: TwinArchitectureId, lbl: string, d: number, h: number | null) => void) | null>(null);

  const liveRef = useRef({
    terrain,
    architectureId,
    modelLabel,
    rotorDiaM,
    rotorHeightM,
    config,
    windSpeedMs,
    windDirectionDeg,
    isPlaying,
    vizMode,
    instantState,
    ambientTempC,
    showLabels,
  });
  liveRef.current = {
    terrain,
    architectureId,
    modelLabel,
    rotorDiaM,
    rotorHeightM,
    config,
    windSpeedMs,
    windDirectionDeg,
    isPlaying,
    vizMode,
    instantState,
    ambientTempC,
    showLabels,
  };

  const rotorAngleRef = useRef(0);
  const camTargetAnimRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  } | null>(null);

  useEffect(() => {
    rotorAngleRef.current = 0;
  }, [resetRotorNonce, architectureId]);

  useEffect(() => {
    swapProceduralRef.current?.(architectureId, modelLabel, rotorDiaM, rotorHeightM);
  }, [architectureId, modelLabel, rotorDiaM, rotorHeightM]);

  useEffect(() => {
    if (cameraPresetNonce === 0) return;
    const tx = config.siteOffsetXNorm * (TERRAIN_SCENE_SPAN * 0.38);
    const tz = config.siteOffsetZNorm * (TERRAIN_SCENE_SPAN * 0.38);
    const baseElev = sampleTerrainElevationM(terrain, config.siteOffsetXNorm, config.siteOffsetZNorm);
    const groundY = (baseElev - terrain.minElevationM) * ELEV_EXAGGERATION;
    const mountStartY = config.mountType === 'rooftop' ? 1.25 : 0.22;
    const mastLen =
      config.mountType === 'ground'
        ? 0.28
        : config.mountType === 'rooftop'
          ? Math.max(0.55, config.hubHeightM * 0.06)
          : Math.max(1.05, config.hubHeightM * 0.16);
    const mountTopY = mountStartY + mastLen;
    const axisY = groundY + mountTopY + activeCenterYRef.current;

    const presets: Record<TwinCameraPreset, { pos: THREE.Vector3; target: THREE.Vector3 }> = {
      iso: { pos: new THREE.Vector3(tx + 4.3, axisY + 1.6, tz + 4.8), target: new THREE.Vector3(tx, axisY - 0.25, tz) },
      front: { pos: new THREE.Vector3(tx - 4.8, axisY + 0.25, tz + 0.05), target: new THREE.Vector3(tx, axisY - 0.15, tz) },
      side: { pos: new THREE.Vector3(tx + 0.05, axisY + 0.25, tz + 5.1), target: new THREE.Vector3(tx, axisY - 0.2, tz) },
      top: { pos: new THREE.Vector3(tx + 0.1, axisY + 6.8, tz + 0.15), target: new THREE.Vector3(tx, axisY - 0.35, tz) },
      flange: { pos: new THREE.Vector3(tx + 2.0, groundY + mountTopY + 0.38, tz + 2.1), target: new THREE.Vector3(tx, groundY + mountTopY, tz) },
    };
    camTargetAnimRef.current = { active: true, ...presets[cameraPreset] };
  }, [cameraPreset, cameraPresetNonce]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#dbeafe');
    scene.fog = new THREE.Fog('#e0f2fe', 18, 48);

    const camera = new THREE.PerspectiveCamera(42, el.clientWidth / Math.max(1, el.clientHeight), 0.05, 140);
    camera.position.set(4.8, 4.1, 5.4);

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);
    onCanvasReady?.(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.maxPolarAngle = Math.PI * 0.492;
    controls.minDistance = 0.9;
    controls.maxDistance = 20;
    controls.target.set(0, 2.25, 0);
    controls.addEventListener('start', () => {
      if (camTargetAnimRef.current) camTargetAnimRef.current.active = false;
    });

    // Studio daylight morning lighting
    scene.add(new THREE.HemisphereLight('#f0f9ff', '#94a3b8', 1.25));
    const sun = new THREE.DirectionalLight('#fffbeb', 1.75);
    sun.position.set(12, 16, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    const rim = new THREE.DirectionalLight('#bae6fd', 0.55);
    rim.position.set(-10, 6, -8);
    scene.add(rim);

    // Real DEM Terrain Mesh
    const terrainGroup = new THREE.Group();
    scene.add(terrainGroup);
    const n = terrain.gridSize;
    const tGeo = new THREE.PlaneGeometry(TERRAIN_SCENE_SPAN, TERRAIN_SCENE_SPAN, n - 1, n - 1);
    tGeo.rotateX(-Math.PI / 2);
    const tPos = tGeo.attributes.position as THREE.BufferAttribute;
    const tCol = new Float32Array(tPos.count * 3);
    const elevSpan = Math.max(2, terrain.maxElevationM - terrain.minElevationM);
    const cLow = new THREE.Color('#dce8d6');
    const cMid = new THREE.Color('#c8d8be');
    const cHigh = new THREE.Color('#b6b29a');
    for (let i = 0; i < tPos.count; i++) {
      const eVal = terrain.elevations[i] ?? terrain.centerElevationM;
      const hNorm = Math.max(0, Math.min(1, (eVal - terrain.minElevationM) / elevSpan));
      tPos.setY(i, (eVal - terrain.minElevationM) * ELEV_EXAGGERATION);
      const c =
        hNorm < 0.5
          ? new THREE.Color().lerpColors(cLow, cMid, hNorm * 2)
          : new THREE.Color().lerpColors(cMid, cHigh, (hNorm - 0.5) * 2);
      tCol[i * 3] = c.r;
      tCol[i * 3 + 1] = c.g;
      tCol[i * 3 + 2] = c.b;
    }
    tGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3));
    tGeo.computeVertexNormals();
    const terrainMesh = new THREE.Mesh(
      tGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.02 })
    );
    terrainMesh.receiveShadow = true;
    terrainGroup.add(terrainMesh);

    const contourWire = new THREE.Mesh(
      tGeo,
      new THREE.MeshBasicMaterial({ color: '#475569', wireframe: true, transparent: true, opacity: 0.14 })
    );
    contourWire.position.y = 0.01;
    terrainGroup.add(contourWire);

    const siteAnchor = new THREE.Group();
    scene.add(siteAnchor);

    // Compass Ring
    const compassTex = createCompassRingTexture();
    const compassPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 3.8),
      new THREE.MeshBasicMaterial({ map: compassTex, transparent: true, depthWrite: false })
    );
    compassPlane.rotation.x = -Math.PI / 2;
    compassPlane.position.y = 0.03;
    siteAnchor.add(compassPlane);

    // Shared Mast & Foundation (terminates FLUSH at mountTopY beneath EVERY turbine!)
    const structMatSteel = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.72, roughness: 0.32 });
    const structMatFlange = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.78, roughness: 0.28 });
    const boltMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.92, roughness: 0.2 });
    const concMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.92, metalness: 0.05 });

    const foundationPlinth = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.22, 1.15), concMat);
    foundationPlinth.position.y = 0.11;
    foundationPlinth.castShadow = true;
    foundationPlinth.receiveShadow = true;
    foundationPlinth.userData.partInfo = {
      id: 'foundation',
      label: 'Foundation Plinth & Anchor Ring',
      role: 'Geotechnical / Slab Load Transfer',
      material: 'Reinforced Concrete (M25) + 8× M16 Gr 8.8 Anchor Bolts',
      status: 'Stationary Structural Base',
    } satisfies SelectedPartInfo;
    siteAnchor.add(foundationPlinth);

    const rooftopBuilding = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 1.25, 2.1),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.85, metalness: 0.02 })
    );
    rooftopBuilding.position.y = 0.625;
    rooftopBuilding.castShadow = true;
    rooftopBuilding.receiveShadow = true;
    siteAnchor.add(rooftopBuilding);

    const parapetRing = new THREE.Mesh(
      new THREE.BoxGeometry(2.18, 0.1, 2.18),
      new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.8 })
    );
    parapetRing.position.y = 1.25;
    siteAnchor.add(parapetRing);

    const mastPole = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.095, 1.0, 28), structMatSteel);
    mastPole.castShadow = true;
    mastPole.receiveShadow = true;
    mastPole.userData.partInfo = {
      id: 'mast',
      label: 'Tapered Galvanized Monopole Mast',
      role: 'Primary Cantilever Tower (IS 2062 E250)',
      material: 'Hot-Dip Galvanized CHS Steel (Terminates flush at base flange)',
      status: 'Stationary — Zero Rotor Shaft Interference',
    } satisfies SelectedPartInfo;
    siteAnchor.add(mastPole);

    const topFlangeGroup = new THREE.Group();
    siteAnchor.add(topFlangeGroup);

    const topPlate = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.045, 0.58), structMatFlange);
    topPlate.position.y = -0.022;
    topPlate.castShadow = true;
    topPlate.receiveShadow = true;
    topPlate.userData.partInfo = {
      id: 'flange',
      label: 'Bolted Top Mounting Flange & Gussets',
      role: 'Interface to Turbine Base / Yaw Ring',
      material: '16 mm MS Plate + 4 Triangular Gussets + 8× SS304 Bolts',
      status: 'Seated Flush Beneath Turbine Assembly',
    } satisfies SelectedPartInfo;
    topFlangeGroup.add(topPlate);

    for (let g = 0; g < 4; g++) {
      const a = (g * Math.PI) / 2;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.14, 0.14), structMatFlange);
      fin.position.set(Math.cos(a) * 0.11, -0.1, Math.sin(a) * 0.11);
      fin.rotation.y = -a + Math.PI / 2;
      topFlangeGroup.add(fin);
    }
    for (let b = 0; b < 8; b++) {
      const a = (b * Math.PI) / 4;
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.06, 6), boltMat);
      bolt.position.set(Math.cos(a) * 0.22, 0.0, Math.sin(a) * 0.22);
      topFlangeGroup.add(bolt);
    }

    const conduit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 1.0, 12),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.6 })
    );
    siteAnchor.add(conduit);

    const jBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.24, 0.12),
      new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.5 })
    );
    jBox.position.set(0.16, 0.55, 0.0);
    jBox.castShadow = true;
    siteAnchor.add(jBox);

    // ================= 1) ARCHIMEDEAN GLB CONTAINER =================
    const glbYawGroup = new THREE.Group();
    siteAnchor.add(glbYawGroup);
    const glbRotorSpinGroup = new THREE.Group();
    const glbStationaryGroup = new THREE.Group();
    glbYawGroup.add(glbRotorSpinGroup, glbStationaryGroup);

    const glbPartsRef: Array<{
      mesh: THREE.Mesh;
      origMat: THREE.Material;
      wireMat: THREE.MeshBasicMaterial;
      roleMat: THREE.MeshStandardMaterial;
    }> = [];
    const glbClickable: THREE.Object3D[] = [];

    const rolePalette: Record<string, string> = {
      rotor_blade: '#2563eb',
      rotor_hub: '#0ea5e9',
      central_shaft: '#f59e0b',
      support_stand: '#334155',
      front_bearing: '#10b981',
      rear_nacelle: '#7c3aed',
      unknown: '#94a3b8',
    };

    const loadGlbIfNeeded = () => {
      if (glbLoadedOnceRef.current) return;
      glbLoadedOnceRef.current = true;
      setLoadStatus('loading');
      const loader = new GLTFLoader();
      loader.load(
        '/models/archimedes-windmill.glb',
        (gltf) => {
          const analyzed = analyzeAndSegmentGLB(gltf, 'archimedes-windmill.glb');
          const axisPt = analyzed.report.shaftCenterRaw;
          const rawDia = Math.max(0.05, analyzed.report.estimatedRotorDiameterRaw || 0.199);
          const scale = 1.2 / rawDia;
          const minStandYRaw = analyzed.report.rawBoundingBox.min.y;
          glbBaseToAxisRef.current = Math.max(0.35, (axisPt.y - minStandYRaw) * scale);
          const rawCenterX = (analyzed.report.rawBoundingBox.min.x + analyzed.report.rawBoundingBox.max.x) * 0.5;
          glbCenterXOffsetRef.current = (rawCenterX - axisPt.x) * scale;

          for (const part of analyzed.parts) {
            const clonedGeo = part.geometry.clone();
            clonedGeo.translate(-axisPt.x, -axisPt.y, -axisPt.z);
            clonedGeo.scale(scale, scale, scale);
            const origMat = part.material.clone();
            const mesh = new THREE.Mesh(clonedGeo, origMat);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            const isRotating =
              part.info.role === 'rotor_blade' ||
              part.info.role === 'rotor_hub' ||
              part.info.role === 'central_shaft';
            mesh.userData.partInfo = {
              id: part.info.id,
              label: part.info.label,
              role: part.info.role.replace('_', ' '),
              material: isRotating ? 'Composite / Alloy Rotating Assembly (GLB)' : 'Powder-Coated Steel Housing (GLB)',
              status: isRotating ? 'Rotating Coaxially Around X-Axis' : 'Stationary Support Assembly',
            } satisfies SelectedPartInfo;
            glbClickable.push(mesh);
            if (isRotating) glbRotorSpinGroup.add(mesh);
            else glbStationaryGroup.add(mesh);
            glbPartsRef.push({
              mesh,
              origMat,
              wireMat: new THREE.MeshBasicMaterial({ color: isRotating ? '#2563eb' : '#334155', wireframe: true }),
              roleMat: new THREE.MeshStandardMaterial({ color: rolePalette[part.info.role] ?? '#64748b', roughness: 0.42, metalness: 0.35 }),
            });
          }
          if (liveRef.current.architectureId === 'archimedean_glb') {
            activeCenterYRef.current = glbBaseToAxisRef.current;
          }
          setLoadStatus('ready');
        },
        undefined,
        (err) => {
          setLoadStatus('error');
          setLoadError(err instanceof Error ? err.message : 'Failed to load /models/archimedes-windmill.glb');
        }
      );
    };

    // ================= 2) PROCEDURAL HAWT & VAWT CONTAINER =================
    const procMountGroup = new THREE.Group();
    siteAnchor.add(procMountGroup);
    let activeRig: BuiltTurbineRig | null = null;

    const baseClickable: THREE.Object3D[] = [foundationPlinth, mastPole, topPlate];

    const mountArchitecture = (
      arch: TwinArchitectureId,
      lbl: string,
      diaM: number,
      hM: number | null
    ) => {
      if (activeRig) {
        procMountGroup.remove(activeRig.root);
        activeRig.dispose();
        activeRig = null;
      }

      if (arch === 'archimedean_glb') {
        glbYawGroup.visible = true;
        procMountGroup.visible = false;
        activeHasYawRef.current = true;
        activeCenterYRef.current = glbBaseToAxisRef.current;
        loadGlbIfNeeded();
        setCalloutTexts({
          rotor: 'Spiral Blades (GLB)',
          flange: 'Bolted Flange (Zero Axis Clip)',
        });
      } else {
        glbYawGroup.visible = false;
        procMountGroup.visible = true;
        setLoadStatus('ready');
        const rig = buildProceduralTurbine(arch, lbl, diaM, hM);
        activeRig = rig;
        procMountGroup.add(rig.root);
        activeHasYawRef.current = rig.hasYaw;
        activeCenterYRef.current = rig.rotorCenterLocalY;
        setCalloutTexts({
          rotor: rig.calloutRotorText,
          flange: rig.calloutFlangeText,
        });
      }
    };

    swapProceduralRef.current = mountArchitecture;
    mountArchitecture(
      liveRef.current.architectureId,
      liveRef.current.modelLabel,
      liveRef.current.rotorDiaM,
      liveRef.current.rotorHeightM
    );

    // Wind ribbons & volumetric 3D field aligned to active rotor center
    const windDirGroup = new THREE.Group();
    siteAnchor.add(windDirGroup);

    const ribbons = createWaveWindRibbons({
      rotorCenter: new THREE.Vector3(0, 0, 0),
      rotorRadiusScene: 0.72,
    });
    windDirGroup.add(ribbons.rootGroup);

    const volField = createVolumetricField3D(new THREE.Vector3(0, 0, 0));
    windDirGroup.add(volField.mesh);

    const forceGroup = new THREE.Group();
    windDirGroup.add(forceGroup);
    const windArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(-2.35, 0, 0), 1.1, 0x0284c7, 0.24, 0.12);
    const forceAxialArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(-0.25, 0.35, 0), 0.9, 0xdc2626, 0.2, 0.1);
    const forceLiftArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-0.15, 0.35, 0), 0.85, 0x16a34a, 0.2, 0.09);
    forceGroup.add(windArrow, forceAxialArrow, forceLiftArrow);

    const torqueGroup = new THREE.Group();
    siteAnchor.add(torqueGroup);
    const torqueRingX = new THREE.Mesh(
      new THREE.TorusGeometry(0.82, 0.024, 12, 48, Math.PI * 1.65),
      new THREE.MeshStandardMaterial({ color: '#7c3aed', emissive: '#6d28d9', emissiveIntensity: 0.45 })
    );
    torqueRingX.rotation.y = Math.PI / 2;
    const torqueRingY = new THREE.Mesh(
      new THREE.TorusGeometry(0.88, 0.024, 12, 48, Math.PI * 1.65),
      new THREE.MeshStandardMaterial({ color: '#7c3aed', emissive: '#6d28d9', emissiveIntensity: 0.45 })
    );
    torqueRingY.rotation.x = Math.PI / 2;
    torqueGroup.add(torqueRingX, torqueRingY);

    // Raycaster across active model + mast/flange/foundation
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (ev: PointerEvent) => {
      if (!onSelectPart) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const targets =
        liveRef.current.architectureId === 'archimedean_glb'
          ? [...baseClickable, ...glbClickable]
          : [...baseClickable, ...(activeRig?.clickable ?? [])];
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        const info = hits[0].object.userData.partInfo as SelectedPartInfo | undefined;
        if (info) onSelectPart(info);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    const projV = new THREE.Vector3();
    const updateLabelPos = (id: string, worldPos: THREE.Vector3, visible: boolean) => {
      const node = labelRefs.current[id];
      if (!node) return;
      if (!visible) {
        node.style.opacity = '0';
        return;
      }
      projV.copy(worldPos).project(camera);
      if (projV.z > 1 || projV.x < -1.05 || projV.x > 1.05 || projV.y < -1.05 || projV.y > 1.05) {
        node.style.opacity = '0';
        return;
      }
      const x = (projV.x * 0.5 + 0.5) * el.clientWidth;
      const y = (-projV.y * 0.5 + 0.5) * el.clientHeight;
      node.style.opacity = '1';
      node.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
    };

    let raf = 0;
    let lastTime = performance.now();
    const startClock = lastTime;

    const animate = (now: number) => {
      raf = requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsedS = (now - startClock) / 1000;
      const cur = liveRef.current;

      const ox = cur.config.siteOffsetXNorm * (TERRAIN_SCENE_SPAN * 0.38);
      const oz = cur.config.siteOffsetZNorm * (TERRAIN_SCENE_SPAN * 0.38);
      const groundElev = sampleTerrainElevationM(cur.terrain, cur.config.siteOffsetXNorm, cur.config.siteOffsetZNorm);
      const groundY = (groundElev - cur.terrain.minElevationM) * ELEV_EXAGGERATION;
      siteAnchor.position.set(ox, groundY, oz);

      const isRooftop = cur.config.mountType === 'rooftop';
      rooftopBuilding.visible = isRooftop;
      parapetRing.visible = isRooftop;
      foundationPlinth.visible = !isRooftop;

      const mastStartY = isRooftop ? 1.25 : 0.22;
      const mastLen =
        cur.config.mountType === 'ground'
          ? 0.28
          : isRooftop
            ? Math.max(0.55, cur.config.hubHeightM * 0.06)
            : Math.max(1.05, cur.config.hubHeightM * 0.16);
      const mountTopY = mastStartY + mastLen;

      mastPole.scale.set(1, mastLen, 1);
      mastPole.position.set(0, mastStartY + mastLen * 0.5, 0);
      topFlangeGroup.position.set(0, mountTopY, 0);
      conduit.scale.set(1, mastLen, 1);
      conduit.position.set(0.095, mastStartY + mastLen * 0.5, 0);
      jBox.position.set(0.16, mastStartY + Math.min(0.45, mastLen * 0.45), 0);

      // Update rotor rotation speed visually scaled to physical omegaRadS
      if (cur.isPlaying && cur.instantState.omegaRadS > 0) {
        const spinScale = cur.architectureId === 'hawt_3blade' ? 0.32 : 0.48;
        rotorAngleRef.current += cur.instantState.omegaRadS * dt * spinScale;
      }

      const yawRad = (-cur.config.turbineYawDeg * Math.PI) / 180;
      let rotorCenterYLocal = mountTopY + activeCenterYRef.current;

      if (cur.architectureId === 'archimedean_glb') {
        const axisYLocal = mountTopY + glbBaseToAxisRef.current;
        rotorCenterYLocal = axisYLocal;
        glbYawGroup.position.set(0, axisYLocal, 0);
        glbYawGroup.rotation.y = yawRad;
        glbRotorSpinGroup.position.set(-glbCenterXOffsetRef.current, 0, 0);
        glbStationaryGroup.position.set(-glbCenterXOffsetRef.current, 0, 0);
        glbRotorSpinGroup.rotation.x = rotorAngleRef.current;
        for (const p of glbPartsRef) {
          if (cur.vizMode === 'wireframe') p.mesh.material = p.wireMat;
          else if (cur.vizMode === 'material') p.mesh.material = p.roleMat;
          else p.mesh.material = p.origMat;
        }
      } else if (activeRig) {
        procMountGroup.position.set(0, mountTopY, 0);
        procMountGroup.rotation.y = activeRig.hasYaw ? yawRad : 0;
        if (activeRig.spinAxis === 'x') {
          activeRig.rotorSpinGroup.rotation.set(rotorAngleRef.current, 0, 0);
        } else {
          activeRig.rotorSpinGroup.rotation.set(0, rotorAngleRef.current, 0);
        }
        rotorCenterYLocal = mountTopY + activeRig.rotorCenterLocalY;
        for (const s of activeRig.matSwaps) {
          if (cur.vizMode === 'wireframe') s.mesh.material = s.wireMat;
          else if (cur.vizMode === 'material') s.mesh.material = s.roleMat;
          else s.mesh.material = s.origMat;
        }
      }

      windDirGroup.position.set(0, rotorCenterYLocal, 0);
      windDirGroup.rotation.y = (-cur.windDirectionDeg * Math.PI) / 180;

      forceGroup.visible = cur.vizMode === 'force';
      if (cur.vizMode === 'force') {
        const fScale = Math.max(0.35, Math.min(1.65, cur.instantState.torqueNm / 14 + 0.35));
        forceAxialArrow.setLength(fScale, 0.2, 0.1);
        forceLiftArrow.setLength(fScale * 0.85, 0.18, 0.09);
      }

      torqueGroup.visible = cur.vizMode === 'torque';
      if (cur.vizMode === 'torque') {
        torqueGroup.position.set(0, rotorCenterYLocal, 0);
        const isHorizontal = cur.architectureId === 'archimedean_glb' || cur.architectureId === 'hawt_3blade';
        torqueRingX.visible = isHorizontal;
        torqueRingY.visible = !isHorizontal;
        torqueGroup.rotation.y = isHorizontal ? yawRad : 0;
        if (isHorizontal) torqueRingX.rotation.x = elapsedS * Math.max(0.5, cur.instantState.omegaRadS * 0.25);
        else torqueRingY.rotation.z = elapsedS * Math.max(0.5, cur.instantState.omegaRadS * 0.25);
      }

      const modeMap: Record<TwinVizMode, PrimaryVisualizationMode> = {
        normal: 'normal',
        velocity: 'velocity',
        pressure: 'pressure',
        temperature: 'temperature',
        torque: 'torque',
        force: 'force',
        material: 'material',
        wireframe: 'wireframe',
      };
      const primaryMode = modeMap[cur.vizMode];
      const tel = makeTelemetry(cur.instantState, rotorAngleRef.current, cur.ambientTempC);
      const rScene = activeRig?.rotorRadiusScene ?? 0.65;

      ribbons.update({
        dt: cur.isPlaying ? dt : 0,
        wind: {
          speedMs: cur.windSpeedMs,
          directionDeg: cur.windDirectionDeg,
          turbulenceIntensity: 0.07,
          autoYawToWind: false,
        },
        telemetry: tel,
        mode: primaryMode,
        flowAnimationSpeed: 1.0,
        normalShowAirflow: cur.vizMode === 'normal' || cur.vizMode === 'velocity',
        normalAirflowOpacity: cur.vizMode === 'velocity' ? 0.62 : 0.44,
        rotorRadiusScene: rScene,
        thermalBoostC: 0,
      });

      volField.update({
        camera,
        depthTexture: null,
        resolution: new THREE.Vector2(el.clientWidth, el.clientHeight),
        mode: primaryMode,
        windSpeedMs: cur.windSpeedMs,
        tsr: cur.instantState.tsr,
        rotorAngleRad: rotorAngleRef.current,
        rotorRadiusScene: rScene,
        ambientTempC: cur.ambientTempC,
        genTempC: tel.generatorTempC,
        bearingTempC: tel.bearingTempC,
        genWorldPos: new THREE.Vector3(ox, groundY + (activeRig?.spinAxis === 'y' ? mountTopY + 0.14 : rotorCenterYLocal), oz),
        bearingWorldPos: new THREE.Vector3(ox, groundY + mountTopY + 0.2, oz),
        groundWorldY: groundY,
        timeS: elapsedS,
      });

      updateLabelPos('rotor', new THREE.Vector3(ox, groundY + rotorCenterYLocal + rScene + 0.22, oz), cur.showLabels);
      updateLabelPos('flange', new THREE.Vector3(ox + 0.42, groundY + mountTopY, oz), cur.showLabels);
      updateLabelPos('mast', new THREE.Vector3(ox - 0.36, groundY + mastStartY + mastLen * 0.5, oz), cur.showLabels);
      updateLabelPos('base', new THREE.Vector3(ox, groundY + 0.25, oz + 0.68), cur.showLabels);

      if (camTargetAnimRef.current?.active) {
        camera.position.lerp(camTargetAnimRef.current.pos, 0.085);
        controls.target.lerp(camTargetAnimRef.current.target, 0.085);
        if (camera.position.distanceTo(camTargetAnimRef.current.pos) < 0.04) {
          camTargetAnimRef.current.active = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(animate);

    const ro = new ResizeObserver(() => {
      if (!el) return;
      camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    });
    ro.observe(el);

    return () => {
      cancelAnimationFrame(raf);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      ro.disconnect();
      if (activeRig) activeRig.dispose();
      compassTex.dispose();
      ribbons.dispose();
      volField.dispose();
      controls.dispose();
      renderer.dispose();
      onCanvasReady?.(null);
      if (renderer.domElement.parentElement === el) el.removeChild(renderer.domElement);
    };
  }, [terrain.retrievedAt, terrain.centerLat, terrain.centerLon]);

  const legendMeta =
    vizMode === 'velocity'
      ? { title: 'Velocity Field (m/s)', low: '0.0', high: `${(windSpeedMs * 1.35).toFixed(1)} m/s`, grad: 'from-blue-600 via-cyan-400 via-emerald-400 via-amber-400 to-red-600' }
      : vizMode === 'pressure'
        ? { title: 'Gauge Pressure ΔP (Pa)', low: `-${Math.round(instantState.estimatedDeltaPa)}`, high: `+${Math.round(instantState.estimatedDeltaPa)} Pa`, grad: 'from-indigo-700 via-sky-400 via-slate-200 via-amber-400 to-red-600' }
        : vizMode === 'temperature'
          ? { title: 'Thermal Estimate (°C)', low: `${ambientTempC.toFixed(0)}°C`, high: `${(ambientTempC + Math.min(28, instantState.electricalPowerW * 0.015)).toFixed(0)}°C`, grad: 'from-indigo-900 via-purple-600 via-amber-400 to-yellow-100' }
          : null;

  return (
    <div ref={hostRef} className="relative w-full h-full min-h-[380px] bg-sky-100 rounded-2xl overflow-hidden border border-slate-200 shadow-inner">
      {/* Top-Left Coordinate & Active Turbine Stamp */}
      <div className="pointer-events-none absolute top-3 left-3 z-20 bg-slate-900/82 backdrop-blur-md text-white px-3 py-1.5 rounded-xl border border-white/15 shadow-sm max-w-[85%]">
        <div className="flex items-center gap-2 text-[10px] font-bold tracking-wider uppercase text-sky-300 flex-wrap">
          <span className={`w-1.5 h-1.5 rounded-full ${isPlaying ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
          <span>{vizMode.toUpperCase()}</span>
          <span className="text-slate-400">•</span>
          <span className="text-emerald-300 truncate">{instantState.operatingState}</span>
        </div>
        <div className="text-[11px] font-semibold mt-0.5 truncate">{modelLabel}</div>
        <div className="text-[10px] font-mono text-slate-300">
          {latitude.toFixed(5)}° N, {longitude.toFixed(5)}° E • {terrain.centerElevationM.toFixed(1)} m AMSL
        </div>
      </div>

      {/* Color Scale Legend for Field Modes */}
      {legendMeta && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-20 bg-white/92 backdrop-blur-md border border-slate-200 rounded-xl px-3 py-2 shadow-sm w-56">
          <div className="text-[10px] font-bold text-slate-700 mb-1">{legendMeta.title}</div>
          <div className={`h-2 rounded-full bg-gradient-to-r ${legendMeta.grad}`} />
          <div className="flex justify-between text-[10px] font-mono text-slate-600 mt-1">
            <span>{legendMeta.low}</span>
            <span>{legendMeta.high}</span>
          </div>
        </div>
      )}

      {/* Projected 3D Engineering Callout Labels */}
      {[
        { id: 'rotor', text: calloutTexts.rotor, color: 'border-blue-500 text-blue-900' },
        { id: 'flange', text: calloutTexts.flange, color: 'border-emerald-600 text-emerald-900' },
        { id: 'mast', text: 'Galvanized Mast', color: 'border-slate-600 text-slate-900' },
        { id: 'base', text: 'Plinth & Anchor Bolts', color: 'border-amber-600 text-amber-900' },
      ].map((l) => (
        <div
          key={l.id}
          ref={(el) => {
            labelRefs.current[l.id] = el;
          }}
          className={`pointer-events-none absolute top-0 left-0 z-10 px-2 py-0.5 rounded-md bg-white/90 backdrop-blur-xs border-l-2 shadow-xs text-[10px] font-semibold whitespace-nowrap transition-opacity ${l.color}`}
          style={{ opacity: 0 }}
        >
          {l.text}
        </div>
      ))}

      {loadStatus === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/80 backdrop-blur-xs text-xs font-semibold text-blue-700 z-30">
          Loading actual Archimedean spiral GLB & mounting geometry...
        </div>
      )}
      {loadStatus === 'error' && (
        <div className="absolute inset-0 flex items-center justify-center bg-rose-50/90 text-xs font-semibold text-rose-800 p-4 text-center z-30">
          Failed to load Archimedean model: {loadError}
        </div>
      )}
    </div>
  );
};
