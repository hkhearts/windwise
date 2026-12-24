import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { StructuralAnalysisResult } from '../core/structuralEngine';
import type { EngVizCategory } from '../store/usePlatformStore';

interface Props {
  result: StructuralAnalysisResult;
  category: EngVizCategory;
  deformScaleFactor: number;
}

function stressToColor(ratio01: number): THREE.Color {
  const t = Math.max(0, Math.min(1, ratio01));
  if (t < 0.25) return new THREE.Color().lerpColors(new THREE.Color('#2563eb'), new THREE.Color('#06b6d4'), t / 0.25);
  if (t < 0.55) return new THREE.Color().lerpColors(new THREE.Color('#06b6d4'), new THREE.Color('#22c55e'), (t - 0.25) / 0.3);
  if (t < 0.8) return new THREE.Color().lerpColors(new THREE.Color('#22c55e'), new THREE.Color('#f59e0b'), (t - 0.55) / 0.25);
  return new THREE.Color().lerpColors(new THREE.Color('#f59e0b'), new THREE.Color('#dc2626'), (t - 0.8) / 0.2);
}

export const StructuralViewport3D: React.FC<Props> = ({
  result,
  category,
  deformScaleFactor,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({ result, category, deformScaleFactor });
  stateRef.current = { result, category, deformScaleFactor };

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f8fafc');

    const camera = new THREE.PerspectiveCamera(44, el.clientWidth / Math.max(1, el.clientHeight), 0.1, 100);
    camera.position.set(6.5, 4.8, 7.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    el.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, result.nodes[3]?.y * 0.55 || 2.0, 0);

    scene.add(new THREE.AmbientLight('#ffffff', 0.9));
    const dirLight = new THREE.DirectionalLight('#ffffff', 1.1);
    dirLight.position.set(6, 10, 8);
    scene.add(dirLight);

    const grid = new THREE.GridHelper(12, 24, '#cbd5e1', '#e2e8f0');
    scene.add(grid);

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    const rebuildMeshes = (timeSec: number) => {
      while (dynamicGroup.children.length > 0) {
        const obj = dynamicGroup.children[0];
        dynamicGroup.remove(obj);
      }

      const { result: res, category: cat, deformScaleFactor: scaleF } = stateRef.current;
      const modalPhase = cat === 'modal_vibration' ? Math.sin(timeSec * 5.0) : 1.0;
      const effScale =
        cat === 'deformation' || cat === 'modal_vibration' || cat === 'buckling'
          ? (scaleF / 1000) * modalPhase * (cat === 'buckling' ? 2.2 : 1.0)
          : 0;

      // Foundation concrete block visualization
      const fW = res.foundation.baseWidthM;
      const fGeo = new THREE.BoxGeometry(fW, 0.22, fW);
      const fMat = new THREE.MeshStandardMaterial({
        color: cat === 'foundation' ? '#f59e0b' : '#94a3b8',
        transparent: true,
        opacity: 0.72,
      });
      const fMesh = new THREE.Mesh(fGeo, fMat);
      fMesh.position.set(0, -0.11, 0);
      dynamicGroup.add(fMesh);

      const nodePosMap = new Map<string, THREE.Vector3>();
      for (const n of res.nodes) {
        const p = new THREE.Vector3(
          n.x + n.dxMm * effScale,
          n.y + n.dyMm * effScale,
          n.z + n.dzMm * effScale
        );
        nodePosMap.set(n.id, p);

        const maxVm = Math.max(10, res.maxVonMisesMpa);
        const ratio =
          cat === 'deformation'
            ? n.dispMagMm / Math.max(0.1, res.maxDisplacementMm)
            : n.vonMisesMpa / maxVm;
        const sph = new THREE.Mesh(
          new THREE.SphereGeometry(0.11, 16, 16),
          new THREE.MeshStandardMaterial({ color: stressToColor(ratio) })
        );
        sph.position.copy(p);
        dynamicGroup.add(sph);
      }

      // Draw structural beam members + ghost undeformed silhouette
      for (const m of res.members) {
        const p1 = nodePosMap.get(m.fromId);
        const p2 = nodePosMap.get(m.toId);
        if (!p1 || !p2) continue;

        const dir = new THREE.Vector3().subVectors(p2, p1);
        const len = Math.max(0.01, dir.length());
        const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);

        const ratio =
          cat === 'buckling'
            ? Math.min(1, 3.0 / Math.max(0.5, res.bucklingLoadFactor))
            : m.vonMisesMpa / Math.max(10, res.maxVonMisesMpa);

        const radius = m.component === 'mast' ? 0.085 : m.component === 'shaft' ? 0.055 : 0.04;
        const cyl = new THREE.Mesh(
          new THREE.CylinderGeometry(radius, radius, len, 12),
          new THREE.MeshStandardMaterial({ color: stressToColor(ratio), roughness: 0.4 })
        );
        cyl.position.copy(mid);
        cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
        dynamicGroup.add(cyl);

        // Undeformed reference wireframe line if deflected
        if (effScale !== 0) {
          const orig1 = res.nodes.find((x) => x.id === m.fromId)!;
          const orig2 = res.nodes.find((x) => x.id === m.toId)!;
          const lineGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(orig1.x, orig1.y, orig1.z),
            new THREE.Vector3(orig2.x, orig2.y, orig2.z),
          ]);
          dynamicGroup.add(
            new THREE.Line(
              lineGeo,
              new THREE.LineBasicMaterial({ color: '#64748b', transparent: true, opacity: 0.45 })
            )
          );
        }
      }

      // Load vectors overlay (Aerodynamic Thrust, Centrifugal, Shaft Torque/Weight)
      if (cat === 'load_vectors' || cat === 'foundation') {
        const hubPos = nodePosMap.get('N4') ?? new THREE.Vector3(-0.6, 2.5, 0);
        // Wind / Train axial thrust arrow (+X)
        dynamicGroup.add(
          new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), hubPos, 1.4, 0x2563eb, 0.25, 0.14)
        );
        // Gravity load (-Y)
        dynamicGroup.add(
          new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), hubPos, 0.95, 0x7c3aed, 0.2, 0.12)
        );
        // Radial centrifugal arrows on blades
        const b1 = nodePosMap.get('N6');
        if (b1) {
          dynamicGroup.add(
            new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), b1, 0.75, 0xdc2626, 0.18, 0.1)
          );
        }
      }
    };

    let raf = 0;
    const start = performance.now();
    const animate = () => {
      raf = requestAnimationFrame(animate);
      rebuildMeshes((performance.now() - start) / 1000);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const ro = new ResizeObserver(() => {
      if (!el) return;
      camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    });
    ro.observe(el);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === el) el.removeChild(renderer.domElement);
    };
  }, [result.metadata.loadCaseId]);

  return <div ref={hostRef} className="w-full h-[430px] rounded-xl border border-slate-200 overflow-hidden" />;
};
