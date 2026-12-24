import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { analyzeAndSegmentGLB, type SplitMeshPart } from '../engine/glbAnalyzer';
import { createMorningEnvironment, type MorningEnvironmentRig } from '../engine/scene/MorningEnvironment';
import { createGeneratorAssembly, type GeneratorRig } from '../engine/scene/GeneratorAssembly';
import { createVisualizationLayers, type VisualizationRig } from '../engine/scene/VisualizationLayers';
import { useSimulationStore } from '../store/useSimulationStore';
import { useEngineeringStore } from '../store/useEngineeringStore';
import type {
  CameraPreset,
  GLBComponentInfo,
  GLBComponentRole,
  SelectableComponentMeta,
} from '../types/simulation';
import { AlertTriangle } from 'lucide-react';

function buildGlbPartMeta(info: GLBComponentInfo, scaleFactor: number): SelectableComponentMeta {
  const sx = (info.boundingBox.size.x * scaleFactor).toFixed(3);
  const sy = (info.boundingBox.size.y * scaleFactor).toFixed(3);
  const sz = (info.boundingBox.size.z * scaleFactor).toFixed(3);
  const isRotating =
    info.role === 'rotor_blade' || info.role === 'rotor_hub' || info.role === 'central_shaft';

  const materialMap: Record<string, string> = {
    rotor_blade: 'Fiberglass / Composite Helical Shell (GLB material_0)',
    rotor_hub: 'Machined Aluminum Hub Sleeve (GLB material_0)',
    central_shaft: 'Stainless Steel Drive Shaft (GLB material_0)',
    support_stand: 'Powder-Coated Steel Cradle Frame (GLB material_0)',
    front_bearing: 'Sealed Roller Bearing & Nose Cone (GLB material_0)',
    rear_nacelle: 'Rear Bearing Cap & Nacelle Collar (GLB material_0)',
    unknown: 'Unclassified GLB Sub-Component',
  };

  return {
    id: info.id,
    name: info.label,
    category: 'glb_part',
    role: info.role,
    dimensionsLabel: `${sx} × ${sy} × ${sz} m (${info.triangleCount.toLocaleString()} tris)`,
    materialAssumption: materialMap[info.role] ?? materialMap.unknown,
    description: info.classificationReason,
    isRotating,
    source: 'GLB Geometry',
  };
}

interface LabelAnchorDef {
  id: string;
  text: string;
  accent: string;
  worldPos: THREE.Vector3;
}

export const Viewport3D: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelElsRef = useRef<Record<string, HTMLDivElement | null>>({});

  const glbLoadError = useSimulationStore((s) => s.glbLoadError);
  const showLabels = useSimulationStore((s) => s.visualizations.componentLabels);
  const cameraPreset = useSimulationStore((s) => s.cameraPreset);
  const cameraRequestNonce = useSimulationStore((s) => s.cameraRequestNonce);

  const cameraTargetAnimRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(2.55, 1.55, 2.85),
    target: new THREE.Vector3(0.25, 0.15, 0),
  });

  useEffect(() => {
    const map: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
      isometric: { pos: [2.55, 1.55, 2.85], target: [0.25, 0.15, 0] },
      front: { pos: [-3.2, 0.4, 0.0], target: [0.0, 0.25, 0] },
      side: { pos: [0.25, 0.4, 3.45], target: [0.25, 0.15, 0] },
      top: { pos: [0.25, 3.85, 0.05], target: [0.25, 0.15, 0] },
      blade_closeup: { pos: [-1.15, 0.85, 1.35], target: [-0.15, 0.3, 0] },
      generator_closeup: { pos: [1.55, 0.85, 1.25], target: [1.1, 0.25, 0.1] },
      free: { pos: [2.55, 1.55, 2.85], target: [0.25, 0.15, 0] },
    };
    const p = map[cameraPreset];
    if (p && cameraRequestNonce > 0) {
      cameraTargetAnimRef.current = {
        active: true,
        pos: new THREE.Vector3(...p.pos),
        target: new THREE.Vector3(...p.target),
      };
    }
  }, [cameraPreset, cameraRequestNonce]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdbeafe);
    scene.fog = new THREE.FogExp2(0xe0f2fe, 0.016);

    const camera = new THREE.PerspectiveCamera(
      44,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.02,
      100
    );
    camera.position.set(2.55, 1.55, 2.85);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    const dpr = Math.min(window.devicePixelRatio, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // Depth pre-pass target for exact 3D volumetric occlusion against turbine geometry
    const initDrawW = Math.max(1, Math.floor(container.clientWidth * dpr));
    const initDrawH = Math.max(1, Math.floor(container.clientHeight * dpr));
    const depthTexture = new THREE.DepthTexture(initDrawW, initDrawH, THREE.UnsignedIntType);
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;
    const depthRT = new THREE.WebGLRenderTarget(initDrawW, initDrawH, {
      depthBuffer: true,
      depthTexture,
    });
    const depthPrepassMat = new THREE.MeshBasicMaterial({ colorWrite: false });
    const drawingResolution = new THREE.Vector2(initDrawW, initDrawH);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.52;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.target.set(0.25, 0.15, 0);
    controls.minDistance = 0.6;
    controls.maxDistance = 14;
    controls.maxPolarAngle = Math.PI * 0.49;

    const onControlStart = () => {
      cameraTargetAnimRef.current.active = false;
    };
    controls.addEventListener('start', onControlStart);

    let envRig: MorningEnvironmentRig = createMorningEnvironment(-1.05);
    scene.add(envRig.rootGroup);

    const turbineAssemblyGroup = new THREE.Group();
    scene.add(turbineAssemblyGroup);
    const rotatingGroup = new THREE.Group();
    const stationaryGroup = new THREE.Group();
    turbineAssemblyGroup.add(stationaryGroup, rotatingGroup);

    let splitParts: SplitMeshPart[] = [];
    const bladeMeshes: THREE.Mesh[] = [];
    const bearingMeshes: THREE.Mesh[] = [];
    const wireframeMeshes: THREE.Mesh[] = [];
    const allGlbMeshes: { mesh: THREE.Mesh; role: GLBComponentRole; baseColor: THREE.Color }[] = [];
    let generatorRig: GeneratorRig | null = null;
    let vizRig: VisualizationRig | null = null;
    const partMeshMap = new Map<string, THREE.Mesh>();
    const clickableMeshes: THREE.Object3D[] = [];
    let labelAnchors: LabelAnchorDef[] = [];

    const wireframeMat = new THREE.MeshBasicMaterial({
      color: 0x1e3a8a,
      wireframe: true,
      transparent: true,
      opacity: 0.72,
    });

    let groundWorldY = -1.05;
    let genWorldPos = new THREE.Vector3(1.1, 0.25, 0.02);
    let bearingWorldPos = new THREE.Vector3(-0.75, 0.25, 0.02);

    const loader = new GLTFLoader();
    let disposed = false;

    loader.load(
      '/models/archimedes-windmill.glb',
      (gltf) => {
        if (disposed) return;
        try {
          const analyzed = analyzeAndSegmentGLB(gltf, 'archimedes-windmill.glb');
          const report = analyzed.report;
          splitParts = analyzed.parts;
          useSimulationStore.getState().setGlbReport(report, null);

          const scale = report.visualNormalizationScale;
          const groundY = report.rawBoundingBox.min.y * scale;
          groundWorldY = groundY;

          scene.remove(envRig.rootGroup);
          envRig.dispose();
          envRig = createMorningEnvironment(groundY);
          scene.add(envRig.rootGroup);

          const shaftWorldX = report.shaftCenterRaw.x * scale;
          const shaftWorldY = report.shaftCenterRaw.y * scale;
          const shaftWorldZ = report.shaftCenterRaw.z * scale;
          rotatingGroup.position.set(shaftWorldX, shaftWorldY, shaftWorldZ);

          const shaftEndX = report.rawBoundingBox.max.x * scale;
          genWorldPos = new THREE.Vector3(shaftEndX + 0.31, shaftWorldY, shaftWorldZ);
          bearingWorldPos = new THREE.Vector3(report.rawBoundingBox.min.x * scale + 0.08, shaftWorldY, shaftWorldZ);

          for (const part of splitParts) {
            const mesh = new THREE.Mesh(part.geometry, part.material);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.scale.setScalar(scale);

            const wfMesh = new THREE.Mesh(part.geometry, wireframeMat);
            wfMesh.scale.setScalar(1.002);
            wfMesh.visible = false;
            mesh.add(wfMesh);
            wireframeMeshes.push(wfMesh);

            const stdMat = part.material as THREE.MeshStandardMaterial;
            allGlbMeshes.push({
              mesh,
              role: part.info.role,
              baseColor: stdMat.color.clone(),
            });

            mesh.userData.glbPartId = part.info.id;
            mesh.userData.partRole = part.info.role;
            clickableMeshes.push(mesh);
            partMeshMap.set(part.info.id, mesh);

            const isRotating =
              part.info.role === 'rotor_blade' ||
              part.info.role === 'rotor_hub' ||
              part.info.role === 'central_shaft';

            if (isRotating) {
              mesh.position.set(-shaftWorldX, -shaftWorldY, -shaftWorldZ);
              rotatingGroup.add(mesh);
            } else {
              stationaryGroup.add(mesh);
            }

            if (part.info.role === 'rotor_blade') {
              bladeMeshes.push(mesh);
            } else if (part.info.role === 'front_bearing' || part.info.role === 'rear_nacelle') {
              bearingMeshes.push(mesh);
            }
          }

          const shaftEndXCopy = shaftEndX;
          generatorRig = createGeneratorAssembly({
            shaftAxisEndX: shaftEndXCopy,
            shaftCenterY: shaftWorldY,
            shaftCenterZ: shaftWorldZ,
            groundY,
          });
          turbineAssemblyGroup.add(generatorRig.rootGroup);
          generatorRig.rootGroup.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh && obj.userData.componentMeta) {
              clickableMeshes.push(obj);
            }
          });

          vizRig = createVisualizationLayers({
            rotorCenter: new THREE.Vector3(shaftWorldX, shaftWorldY, shaftWorldZ),
            rotorRadiusScene: report.estimatedRotorRadiusRaw * scale,
            rotorLengthScene: report.estimatedRotorLengthRaw * scale,
            groundY,
          });
          scene.add(vizRig.rootGroup);

          // Set 3D anchor positions for razor-sharp projected CSS2D labels
          labelAnchors = [
            {
              id: 'lbl_rotor',
              text: 'Spiral Blades (GLB)',
              accent: '#2563eb',
              worldPos: new THREE.Vector3(shaftWorldX - 0.15, shaftWorldY + 0.72, shaftWorldZ),
            },
            {
              id: 'lbl_bearing',
              text: 'Front Bearing',
              accent: '#10b981',
              worldPos: new THREE.Vector3(report.rawBoundingBox.min.x * scale, shaftWorldY + 0.15, shaftWorldZ),
            },
            {
              id: 'lbl_shaft',
              text: 'Central Shaft (GLB)',
              accent: '#0891b2',
              worldPos: new THREE.Vector3(shaftWorldX + 0.45, shaftWorldY + 0.12, shaftWorldZ),
            },
            {
              id: 'lbl_stand',
              text: 'Support Frame (GLB)',
              accent: '#475569',
              worldPos: new THREE.Vector3(shaftWorldX + 0.08, groundY + 0.28, shaftWorldZ),
            },
            {
              id: 'lbl_generator',
              text: 'PMSG Generator',
              accent: '#7c3aed',
              worldPos: new THREE.Vector3(shaftEndX + 0.31, shaftWorldY + 0.32, shaftWorldZ),
            },
            {
              id: 'lbl_receiver',
              text: 'Electrical Receiver',
              accent: '#059669',
              worldPos: new THREE.Vector3(shaftEndX + 0.72, groundY + 0.45, shaftWorldZ + 0.35),
            },
          ];
        } catch (err) {
          useSimulationStore
            .getState()
            .setGlbReport(null, err instanceof Error ? err.message : 'Failed to analyze GLB geometry.');
        }
      },
      undefined,
      (error) => {
        if (disposed) return;
        const msg =
          error instanceof Error
            ? error.message
            : 'Could not load /models/archimedes-windmill.glb. Verify the file exists in public/models/.';
        useSimulationStore.getState().setGlbReport(null, msg);
      }
    );

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6 || e.button !== 0) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const hitObj = hits[0].object;
        const st = useSimulationStore.getState();
        if (hitObj.userData.componentMeta) {
          const meta = hitObj.userData.componentMeta as SelectableComponentMeta;
          st.setSelectedComponent(meta.id, meta);
        } else if (hitObj.userData.glbPartId && st.glbReport) {
          const info = st.glbReport.components.find((c) => c.id === hitObj.userData.glbPartId);
          if (info) {
            const physScale =
              st.glbReport.estimatedRotorDiameterRaw > 0
                ? st.geometry.rotorDiameterM / st.glbReport.estimatedRotorDiameterRaw
                : 1;
            st.setSelectedComponent(info.id, buildGlbPartMeta(info, physScale));
          }
        }
      } else {
        useSimulationStore.getState().setSelectedComponent(null, null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      const drawW = Math.max(1, Math.floor(w * renderer.getPixelRatio()));
      const drawH = Math.max(1, Math.floor(h * renderer.getPixelRatio()));
      depthRT.setSize(drawW, drawH);
      drawingResolution.set(drawW, drawH);
    });
    resizeObserver.observe(container);

    let animId = 0;
    let lastTime = performance.now();
    const projVec = new THREE.Vector3();

    const animate = (now: number) => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const store = useSimulationStore.getState();
      store.advancePhysics(dt);

      const current = useSimulationStore.getState();
      const tel = current.telemetry;
      const vis = current.visualizations;
      const rep = current.glbReport;

      envRig.update(vis.lighting, vis.primaryMode);
      renderer.shadowMap.enabled = vis.lighting.shadowsEnabled;

      if (vis.primaryMode === 'temperature') {
        (scene.fog as THREE.FogExp2).color.setHex(0x0f172a);
      } else if (vis.primaryMode === 'normal' || vis.primaryMode === 'lighting') {
        (scene.fog as THREE.FogExp2).color.setHex(0xe0f2fe);
      } else {
        (scene.fog as THREE.FogExp2).color.setHex(0xedf2f7);
      }

      if (rep && splitParts.length > 0) {
        const shaftWorldX = rep.shaftCenterRaw.x * rep.visualNormalizationScale;
        const shaftWorldY = rep.shaftCenterRaw.y * rep.visualNormalizationScale;
        const shaftWorldZ = rep.shaftCenterRaw.z * rep.visualNormalizationScale;

        for (const comp of rep.components) {
          const mesh = partMeshMap.get(comp.id);
          if (!mesh) continue;
          const shouldRotate =
            comp.role === 'rotor_blade' ||
            comp.role === 'rotor_hub' ||
            comp.role === 'central_shaft';
          if (shouldRotate && mesh.parent !== rotatingGroup) {
            stationaryGroup.remove(mesh);
            mesh.position.set(-shaftWorldX, -shaftWorldY, -shaftWorldZ);
            rotatingGroup.add(mesh);
          } else if (!shouldRotate && mesh.parent !== stationaryGroup) {
            rotatingGroup.remove(mesh);
            mesh.position.set(0, 0, 0);
            stationaryGroup.add(mesh);
          }
        }

        const axis = current.geometry.axisOverride;
        rotatingGroup.rotation.set(
          axis === 'x' ? tel.rotorAngleRad : 0,
          axis === 'y' ? tel.rotorAngleRad : 0,
          axis === 'z' ? tel.rotorAngleRad : 0
        );

        turbineAssemblyGroup.rotation.y = current.wind.autoYawToWind
          ? (-current.wind.directionDeg * Math.PI) / 180
          : 0;
      }

      for (const [id, mesh] of partMeshMap.entries()) {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (current.selectedComponentId === id) {
          mat.emissive.setHex(0x3b82f6);
          mat.emissiveIntensity = 0.28;
        }
      }

      if (generatorRig) {
        const eng = useEngineeringStore.getState();
        generatorRig.update({
          dt,
          rotorAngleRad: tel.rotorAngleRad,
          omegaRadS: tel.omegaRadS,
          electricalPowerW: tel.electricalOutputPowerW,
          ratedPowerW: current.generator.ratedPowerW,
          generatorTempC: tel.generatorTempC + vis.thermalScenarioBoostC,
          ambientTempC: tel.ambientTempC,
          loadType: current.generator.loadType,
          batterySocPct: tel.batterySocPct,
          showEnergyFlow: vis.generatorEnergyFlow,
          showSolarArray: eng.hybridMode !== 'wind_only' && eng.designs[eng.activeDesignId].solarCapacityW > 0,
          mode: vis.primaryMode,
        });
      }

      if (vizRig && rep) {
        vizRig.update({
          dt,
          camera,
          depthTexture: depthRT.depthTexture,
          resolution: drawingResolution,
          wind: current.wind,
          telemetry: tel,
          flags: vis,
          bladeMeshes,
          bearingMeshes,
          allGlbMeshes,
          wireframeMeshes,
          genWorldPos,
          bearingWorldPos,
          groundWorldY,
        });
      }

      if (cameraTargetAnimRef.current.active) {
        camera.position.lerp(cameraTargetAnimRef.current.pos, 0.12);
        controls.target.lerp(cameraTargetAnimRef.current.target, 0.12);
        if (camera.position.distanceTo(cameraTargetAnimRef.current.pos) < 0.02) {
          cameraTargetAnimRef.current.active = false;
        }
      }

      controls.update();

      const needsVolumetricDepth =
        vis.primaryMode === 'velocity' ||
        vis.primaryMode === 'pressure' ||
        vis.primaryMode === 'temperature' ||
        vis.primaryMode === 'wake';

      if (needsVolumetricDepth && vizRig) {
        const prevVolVis = vizRig.volumetricMesh.visible;
        const prevWaveVis = vizRig.waveRibbonsGroup.visible;
        const prevSkyVis = envRig.skyMesh.visible;
        const prevShadows = renderer.shadowMap.enabled;

        vizRig.volumetricMesh.visible = false;
        vizRig.waveRibbonsGroup.visible = false;
        envRig.skyMesh.visible = false;
        renderer.shadowMap.enabled = false;
        scene.overrideMaterial = depthPrepassMat;

        renderer.setRenderTarget(depthRT);
        renderer.clear();
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);

        scene.overrideMaterial = null;
        renderer.shadowMap.enabled = prevShadows;
        envRig.skyMesh.visible = prevSkyVis;
        vizRig.volumetricMesh.visible = prevVolVis;
        vizRig.waveRibbonsGroup.visible = prevWaveVis;
      }

      renderer.render(scene, camera);

      // Update projected HTML 3D component labels smoothly with zero React re-renders
      if (vis.componentLabels && labelAnchors.length > 0) {
        const w = container.clientWidth;
        const h = container.clientHeight;
        for (const anchor of labelAnchors) {
          const el = labelElsRef.current[anchor.id];
          if (!el) continue;
          projVec.copy(anchor.worldPos);
          if (current.wind.autoYawToWind) {
            projVec.applyAxisAngle(
              new THREE.Vector3(0, 1, 0),
              (-current.wind.directionDeg * Math.PI) / 180
            );
          }
          projVec.project(camera);
          if (projVec.z > 1) {
            el.style.opacity = '0';
          } else {
            const x = (projVec.x * 0.5 + 0.5) * w;
            const y = (-projVec.y * 0.5 + 0.5) * h;
            el.style.opacity = '1';
            el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
          }
        }
      }
    };

    animId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(animId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);

      splitParts.forEach((p) => {
        p.geometry.dispose();
        p.material.dispose();
      });
      wireframeMat.dispose();
      depthRT.dispose();
      depthPrepassMat.dispose();
      envRig.dispose();
      generatorRig?.dispose();
      vizRig?.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const labelItems = [
    { id: 'lbl_rotor', text: 'Spiral Blades (GLB)', dot: 'bg-blue-600' },
    { id: 'lbl_bearing', text: 'Front Bearing', dot: 'bg-emerald-600' },
    { id: 'lbl_shaft', text: 'Central Shaft (GLB)', dot: 'bg-cyan-600' },
    { id: 'lbl_stand', text: 'Support Frame (GLB)', dot: 'bg-slate-600' },
    { id: 'lbl_generator', text: 'PMSG Generator', dot: 'bg-purple-600' },
    { id: 'lbl_receiver', text: 'Electrical Receiver', dot: 'bg-emerald-600' },
  ];

  return (
    <div className="relative w-full h-full overflow-hidden select-none">
      <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Projected 3D Component Labels Overlay */}
      {showLabels && (
        <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
          {labelItems.map((item) => (
            <div
              key={item.id}
              ref={(el) => {
                labelElsRef.current[item.id] = el;
              }}
              style={{ opacity: 0, left: 0, top: 0 }}
              className="absolute bg-white/92 backdrop-blur-sm border border-slate-200 shadow-sm rounded-full px-2.5 py-0.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-800 whitespace-nowrap"
            >
              <span className={`w-2 h-2 rounded-full ${item.dot}`} />
              <span>{item.text}</span>
            </div>
          ))}
        </div>
      )}

      {/* Explicit error dialog if GLB asset is missing or corrupt */}
      {glbLoadError && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/85 backdrop-blur-md p-6 z-40">
          <div className="max-w-lg rounded-xl border border-rose-200 bg-white p-6 shadow-xl">
            <div className="flex items-center gap-3 text-rose-600 mb-2">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-semibold text-slate-900">GLB Model Load Error</h3>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed mb-3">{glbLoadError}</p>
            <p className="text-xs text-slate-500 font-mono bg-slate-50 p-2.5 rounded border border-slate-200">
              Expected asset path: public/models/archimedes-windmill.glb
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
