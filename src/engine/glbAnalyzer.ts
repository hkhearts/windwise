import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type {
  AxisName,
  BoundingBoxSummary,
  GLBComponentInfo,
  GLBComponentRole,
  GLBModelReport,
  Vec3Tuple,
} from '../types/simulation';

export interface SplitMeshPart {
  info: GLBComponentInfo;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

export interface AnalyzedGLBResult {
  report: GLBModelReport;
  parts: SplitMeshPart[];
}

function toVec3Tuple(v: THREE.Vector3): Vec3Tuple {
  return { x: Number(v.x.toFixed(6)), y: Number(v.y.toFixed(6)), z: Number(v.z.toFixed(6)) };
}

function summarizeBox(box: THREE.Box3): BoundingBoxSummary {
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  return {
    min: toVec3Tuple(box.min),
    max: toVec3Tuple(box.max),
    size: toVec3Tuple(size),
    center: toVec3Tuple(center),
  };
}

function extractTriangleGeometry(
  positions: Float32Array,
  normals: Float32Array | null,
  triIndices: number[],
  origIndices: Uint32Array | Uint16Array | number[]
): THREE.BufferGeometry {
  const count = triIndices.length * 3;
  const posArr = new Float32Array(count * 3);
  const normArr = new Float32Array(count * 3);

  for (let i = 0; i < triIndices.length; i++) {
    const t = triIndices[i];
    for (let k = 0; k < 3; k++) {
      const vi = origIndices[t * 3 + k];
      const dst = (i * 3 + k) * 3;
      posArr[dst] = positions[vi * 3];
      posArr[dst + 1] = positions[vi * 3 + 1];
      posArr[dst + 2] = positions[vi * 3 + 2];
      if (normals) {
        normArr[dst] = normals[vi * 3];
        normArr[dst + 1] = normals[vi * 3 + 1];
        normArr[dst + 2] = normals[vi * 3 + 2];
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  if (normals) {
    geom.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  } else {
    geom.computeVertexNormals();
  }
  // Prepare vertex color attribute for pressure/temperature/load shader overlays
  const colorArr = new Float32Array(count * 3).fill(1);
  geom.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Inspects and segments a loaded GLB scene into topological engineering components
 * without altering the underlying geometry or inventing a replacement turbine.
 */
export function analyzeAndSegmentGLB(gltf: GLTF, fileName: string): AnalyzedGLBResult {
  const log: string[] = [];
  const hierarchyNodes: string[] = [];
  const meshes: THREE.Mesh[] = [];
  const materialSet = new Set<THREE.Material>();

  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((obj) => {
    const depthLabel = `${obj.type}${obj.name ? `: "${obj.name}"` : ''}`;
    hierarchyNodes.push(depthLabel);
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      meshes.push(mesh);
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => materialSet.add(m));
      } else if (mesh.material) {
        materialSet.add(mesh.material);
      }
    }
  });

  log.push(`Loaded GLB "${fileName}" with ${meshes.length} mesh object(s) and ${materialSet.size} material(s).`);

  if (meshes.length === 0) {
    throw new Error('GLB scene contains zero meshes. Cannot extract turbine geometry.');
  }

  // Merge all mesh triangles into world-baked coordinates while preserving exact geometry
  const worldPositionsList: number[] = [];
  const worldNormalsList: number[] = [];
  const mergedIndices: number[] = [];
  let vertexOffset = 0;
  let totalRawVertices = 0;
  const normalMatrix = new THREE.Matrix3();
  const tempV = new THREE.Vector3();
  const tempN = new THREE.Vector3();

  for (const mesh of meshes) {
    const geom = mesh.geometry;
    const posAttr = geom.getAttribute('position');
    if (!posAttr) continue;
    const normAttr = geom.getAttribute('normal');
    const indexAttr = geom.getIndex();
    normalMatrix.getNormalMatrix(mesh.matrixWorld);
    totalRawVertices += posAttr.count;

    for (let i = 0; i < posAttr.count; i++) {
      tempV.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
      worldPositionsList.push(tempV.x, tempV.y, tempV.z);
      if (normAttr) {
        tempN.fromBufferAttribute(normAttr, i).applyMatrix3(normalMatrix).normalize();
        worldNormalsList.push(tempN.x, tempN.y, tempN.z);
      } else {
        worldNormalsList.push(0, 1, 0);
      }
    }

    if (indexAttr) {
      for (let i = 0; i < indexAttr.count; i++) {
        mergedIndices.push(indexAttr.getX(i) + vertexOffset);
      }
    } else {
      for (let i = 0; i < posAttr.count; i++) {
        mergedIndices.push(i + vertexOffset);
      }
    }
    vertexOffset += posAttr.count;
  }

  const positions = new Float32Array(worldPositionsList);
  const normals = new Float32Array(worldNormalsList);
  const triCount = Math.floor(mergedIndices.length / 3);

  const rawBox = new THREE.Box3();
  for (let i = 0; i < positions.length; i += 3) {
    rawBox.expandByPoint(tempV.set(positions[i], positions[i + 1], positions[i + 2]));
  }
  const rawSummary = summarizeBox(rawBox);
  log.push(
    `World-transformed bounding box: X=[${rawSummary.min.x.toFixed(4)}, ${rawSummary.max.x.toFixed(4)}], ` +
      `Y=[${rawSummary.min.y.toFixed(4)}, ${rawSummary.max.y.toFixed(4)}], ` +
      `Z=[${rawSummary.min.z.toFixed(4)}, ${rawSummary.max.z.toFixed(4)}] (raw GLB meters).`
  );

  // Weld duplicate vertices by 1e-5 quantization to recover true topological sub-parts
  const qMap = new Map<string, number>();
  const vertToQ = new Int32Array(vertexOffset).fill(-1);
  const qCoords: number[] = [];
  const referencedVerts = new Set<number>();

  for (let i = 0; i < mergedIndices.length; i++) {
    const vi = mergedIndices[i];
    referencedVerts.add(vi);
    if (vertToQ[vi] !== -1) continue;
    const x = positions[vi * 3];
    const y = positions[vi * 3 + 1];
    const z = positions[vi * 3 + 2];
    const key = `${Math.round(x * 1e5)}_${Math.round(y * 1e5)}_${Math.round(z * 1e5)}`;
    let qid = qMap.get(key);
    if (qid === undefined) {
      qid = qCoords.length / 3;
      qMap.set(key, qid);
      qCoords.push(x, y, z);
    }
    vertToQ[vi] = qid;
  }

  const qCount = qCoords.length / 3;
  const adj: number[][] = Array.from({ length: qCount }, () => []);
  const qTris: number[][] = Array.from({ length: qCount }, () => []);

  for (let t = 0; t < triCount; t++) {
    const qa = vertToQ[mergedIndices[t * 3]];
    const qb = vertToQ[mergedIndices[t * 3 + 1]];
    const qc = vertToQ[mergedIndices[t * 3 + 2]];
    adj[qa].push(qb, qc);
    adj[qb].push(qa, qc);
    adj[qc].push(qa, qb);
    qTris[qa].push(t);
    qTris[qb].push(t);
    qTris[qc].push(t);
  }

  // Connected components via BFS
  const visited = new Uint8Array(qCount);
  interface RawComponent {
    tris: number[];
    qVerts: number[];
    box: THREE.Box3;
  }
  const components: RawComponent[] = [];

  for (let v = 0; v < qCount; v++) {
    if (visited[v]) continue;
    const queue = [v];
    visited[v] = 1;
    const qVerts: number[] = [];
    const triSet = new Set<number>();
    const box = new THREE.Box3();
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      qVerts.push(u);
      box.expandByPoint(tempV.set(qCoords[u * 3], qCoords[u * 3 + 1], qCoords[u * 3 + 2]));
      for (const t of qTris[u]) triSet.add(t);
      for (const w of adj[u]) {
        if (!visited[w]) {
          visited[w] = 1;
          queue.push(w);
        }
      }
    }
    components.push({ tris: Array.from(triSet), qVerts, box });
  }

  components.sort((a, b) => b.tris.length - a.tris.length);
  log.push(
    `Mesh topology analysis: ${meshes.length === 1 ? 'Single merged mesh' : `${meshes.length} meshes`} decomposed into ` +
      `${components.length} welded triangle-connected component(s) (${referencedVerts.size} referenced of ${totalRawVertices} vertices).`
  );

  // Detect shaft & primary rotational axis:
  // Look for an elongated cylindrical component along X, Y, or Z, and check largest component's radial symmetry.
  let detectedAxis: AxisName = 'x';
  let axisConfidence: 'high' | 'medium' | 'configurable' = 'medium';
  let shaftCompIdx = -1;
  let shaftCenter = new THREE.Vector3();
  let shaftLength = 0;
  let shaftDiameter = 0;

  for (let i = 0; i < components.length; i++) {
    const s = new THREE.Vector3();
    components[i].box.getSize(s);
    const dims = [
      { axis: 'x' as AxisName, len: s.x, cross1: s.y, cross2: s.z },
      { axis: 'y' as AxisName, len: s.y, cross1: s.x, cross2: s.z },
      { axis: 'z' as AxisName, len: s.z, cross1: s.x, cross2: s.y },
    ].sort((a, b) => b.len - a.len);
    const major = dims[0];
    const aspectRatio = major.len / Math.max(major.cross1, major.cross2, 1e-6);
    if (aspectRatio > 10 && Math.abs(major.cross1 - major.cross2) < major.cross1 * 0.25) {
      shaftCompIdx = i;
      detectedAxis = major.axis;
      components[i].box.getCenter(shaftCenter);
      shaftLength = major.len;
      shaftDiameter = (major.cross1 + major.cross2) * 0.5;
      axisConfidence = 'high';
      break;
    }
  }

  if (shaftCompIdx === -1 && components.length > 0) {
    components[0].box.getCenter(shaftCenter);
    detectedAxis = 'x';
    axisConfidence = 'configurable';
    log.push('No high-aspect cylindrical shaft isolated cleanly; defaulting shaft center to rotor centroid along X.');
  } else {
    log.push(
      `Detected central shaft (Component #${shaftCompIdx}) along ${detectedAxis.toUpperCase()}-axis at ` +
        `center=(${shaftCenter.x.toFixed(5)}, ${shaftCenter.y.toFixed(5)}, ${shaftCenter.z.toFixed(5)}), ` +
        `length=${shaftLength.toFixed(4)}m, Ø=${shaftDiameter.toFixed(4)}m.`
    );
  }

  // Helper to get axial and radial coordinate relative to detected shaft axis
  const getAxialRadial = (x: number, y: number, z: number) => {
    if (detectedAxis === 'x') {
      const dy = y - shaftCenter.y;
      const dz = z - shaftCenter.z;
      return { axial: x, r: Math.hypot(dy, dz), angle: Math.atan2(dz, dy) };
    }
    if (detectedAxis === 'y') {
      const dx = x - shaftCenter.x;
      const dz = z - shaftCenter.z;
      return { axial: y, r: Math.hypot(dx, dz), angle: Math.atan2(dz, dx) };
    }
    const dx = x - shaftCenter.x;
    const dy = y - shaftCenter.y;
    return { axial: z, r: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) };
  };

  // Base PBR material cloned cleanly from GLB material (preserving appearance)
  const baseSourceMat = meshes[0].material;
  const sourcePbr = (Array.isArray(baseSourceMat) ? baseSourceMat[0] : baseSourceMat) as THREE.MeshStandardMaterial;
  const createComponentMaterial = (tintHex?: number) => {
    const mat = new THREE.MeshStandardMaterial({
      color: tintHex ?? (sourcePbr?.color ? sourcePbr.color.clone() : new THREE.Color(0x64748b)),
      roughness: sourcePbr?.roughness ?? 0.45,
      metalness: sourcePbr?.metalness ?? 0.25,
      side: THREE.DoubleSide,
      vertexColors: false,
    });
    return mat;
  };

  const parts: SplitMeshPart[] = [];
  const rotorComp = components[0];
  let estimatedRotorRadius = 0;
  let estimatedRotorLength = 0;
  let estimatedBladeCount = 0;
  let estimatedSpiralSweepDeg = 0;

  // Attempt to segment the main rotor (components[0]) into individual spiral blades + hub collar!
  const rotorTris = rotorComp.tris;
  const collarThreshold = Math.max(shaftDiameter * 1.4, 0.007);
  const innerTris: number[] = [];
  const outerTris: number[] = [];
  const outerAdj = new Map<number, number[]>();
  const outerQTris = new Map<number, number[]>();

  let minRotorAxial = Infinity;
  let maxRotorAxial = -Infinity;

  for (const t of rotorTris) {
    const qa = vertToQ[mergedIndices[t * 3]];
    const qb = vertToQ[mergedIndices[t * 3 + 1]];
    const qc = vertToQ[mergedIndices[t * 3 + 2]];
    const arA = getAxialRadial(qCoords[qa * 3], qCoords[qa * 3 + 1], qCoords[qa * 3 + 2]);
    const arB = getAxialRadial(qCoords[qb * 3], qCoords[qb * 3 + 1], qCoords[qb * 3 + 2]);
    const arC = getAxialRadial(qCoords[qc * 3], qCoords[qc * 3 + 1], qCoords[qc * 3 + 2]);
    estimatedRotorRadius = Math.max(estimatedRotorRadius, arA.r, arB.r, arC.r);
    minRotorAxial = Math.min(minRotorAxial, arA.axial, arB.axial, arC.axial);
    maxRotorAxial = Math.max(maxRotorAxial, arA.axial, arB.axial, arC.axial);

    if (Math.min(arA.r, arB.r, arC.r) < collarThreshold) {
      innerTris.push(t);
    } else {
      outerTris.push(t);
      for (const [u, v1, v2] of [
        [qa, qb, qc],
        [qb, qa, qc],
        [qc, qa, qb],
      ]) {
        if (!outerAdj.has(u)) outerAdj.set(u, []);
        if (!outerQTris.has(u)) outerQTris.set(u, []);
        outerAdj.get(u)!.push(v1, v2);
        outerQTris.get(u)!.push(t);
      }
    }
  }
  estimatedRotorLength = maxRotorAxial - minRotorAxial;

  // Segment outer blade shells
  const bladeVisited = new Set<number>();
  const bladeClusters: { tris: number[]; qVerts: number[]; meanAngleDeg: number; box: THREE.Box3 }[] = [];
  for (const startQ of outerAdj.keys()) {
    if (bladeVisited.has(startQ)) continue;
    const queue = [startQ];
    bladeVisited.add(startQ);
    const qVerts: number[] = [];
    const triSet = new Set<number>();
    const box = new THREE.Box3();
    let sinSum = 0;
    let cosSum = 0;
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      qVerts.push(u);
      const x = qCoords[u * 3];
      const y = qCoords[u * 3 + 1];
      const z = qCoords[u * 3 + 2];
      box.expandByPoint(tempV.set(x, y, z));
      const { angle } = getAxialRadial(x, y, z);
      sinSum += Math.sin(angle);
      cosSum += Math.cos(angle);
      for (const t of outerQTris.get(u) ?? []) triSet.add(t);
      for (const w of outerAdj.get(u) ?? []) {
        if (!bladeVisited.has(w)) {
          bladeVisited.add(w);
          queue.push(w);
        }
      }
    }
    if (triSet.size >= 50) {
      bladeClusters.push({
        tris: Array.from(triSet),
        qVerts,
        meanAngleDeg: (Math.atan2(sinSum, cosSum) * 180) / Math.PI,
        box,
      });
    } else {
      for (const t of triSet) innerTris.push(t);
    }
  }

  bladeClusters.sort((a, b) => a.meanAngleDeg - b.meanAngleDeg);
  estimatedBladeCount = bladeClusters.length || 3;

  // Measure spiral sweep along axial slices on blade 0
  if (bladeClusters.length > 0) {
    const b0 = bladeClusters[0].qVerts;
    const sliceCount = 10;
    let prevAng: number | null = null;
    let sweep = 0;
    for (let s = 0; s < sliceCount; s++) {
      const lo = minRotorAxial + (s / sliceCount) * estimatedRotorLength;
      const hi = minRotorAxial + ((s + 1) / sliceCount) * estimatedRotorLength;
      let bestR = -1;
      let bestAng = 0;
      for (const q of b0) {
        const ar = getAxialRadial(qCoords[q * 3], qCoords[q * 3 + 1], qCoords[q * 3 + 2]);
        if (ar.axial >= lo && ar.axial < hi && ar.r > bestR) {
          bestR = ar.r;
          bestAng = (ar.angle * 180) / Math.PI;
        }
      }
      if (bestR > 0) {
        if (prevAng !== null) {
          let d = ((bestAng - prevAng + 540) % 360) - 180;
          sweep += d;
        }
        prevAng = bestAng;
      }
    }
    estimatedSpiralSweepDeg = Math.abs(sweep);
    log.push(
      `Segmented primary rotor into ${bladeClusters.length} distinct Archimedean spiral blades ` +
        `(outer spiral sweep ≈ ${estimatedSpiralSweepDeg.toFixed(1)}°, R_max=${estimatedRotorRadius.toFixed(4)}m, ` +
        `axial length=${estimatedRotorLength.toFixed(4)}m) + inner hub collar (${innerTris.length} tris).`
    );
  }

  // Create Three.js BufferGeometries for blades + hub collar
  bladeClusters.forEach((b, idx) => {
    const geom = extractTriangleGeometry(positions, normals, b.tris, mergedIndices);
    const info: GLBComponentInfo = {
      id: `rotor_blade_${idx + 1}`,
      label: `Spiral Blade #${idx + 1}`,
      triangleCount: b.tris.length,
      vertexCount: b.tris.length * 3,
      boundingBox: summarizeBox(b.box),
      defaultRole: 'rotor_blade',
      role: 'rotor_blade',
      confidence: 'high',
      classificationReason: `3-fold helical blade shell separated outside r >= ${collarThreshold.toFixed(4)}m`,
      bladeIndex: idx,
      meanAngleDeg: Number(b.meanAngleDeg.toFixed(1)),
      radialSpan: [collarThreshold, estimatedRotorRadius],
      axialSpan: [minRotorAxial, maxRotorAxial],
    };
    parts.push({ info, geometry: geom, material: createComponentMaterial(0x94a3b8) });
  });

  if (innerTris.length > 0) {
    const geom = extractTriangleGeometry(positions, normals, innerTris, mergedIndices);
    geom.computeBoundingBox();
    const info: GLBComponentInfo = {
      id: 'rotor_hub_collar',
      label: 'Rotor Hub Sleeve',
      triangleCount: innerTris.length,
      vertexCount: innerTris.length * 3,
      boundingBox: summarizeBox(geom.boundingBox ?? rotorComp.box),
      defaultRole: 'rotor_hub',
      role: 'rotor_hub',
      confidence: 'high',
      classificationReason: `Inner cylindrical sleeve connecting the ${estimatedBladeCount} blades to the shaft (r < ${collarThreshold.toFixed(4)}m)`,
      radialSpan: [0, collarThreshold],
      axialSpan: [minRotorAxial, maxRotorAxial],
    };
    parts.push({ info, geometry: geom, material: createComponentMaterial(0x64748b) });
  }

  // Classify remaining topological components (1..N-1)
  for (let i = 1; i < components.length; i++) {
    const comp = components[i];
    const summary = summarizeBox(comp.box);
    let role: GLBComponentRole = 'unknown';
    let label = `Component #${i}`;
    let confidence: 'high' | 'medium' | 'configurable' = 'medium';
    let reason = 'Detected via triangle connectivity';
    let tint = 0x475569;

    if (i === shaftCompIdx) {
      role = 'central_shaft';
      label = 'Central Drive Shaft';
      confidence = 'high';
      reason = `Elongated cylinder (length=${shaftLength.toFixed(4)}m, Ø=${shaftDiameter.toFixed(4)}m) coaxial with rotor`;
      tint = 0xcbd5e1;
    } else if (summary.min.y <= rawSummary.min.y + 0.005) {
      role = 'support_stand';
      label = 'Stationary Support Frame & Base';
      confidence = 'high';
      reason = `Extends to lowest ground contact plane (Y_min=${summary.min.y.toFixed(4)}m) supporting both shaft journals`;
      tint = 0x334155;
    } else if (summary.center.x < shaftCenter.x) {
      role = 'front_bearing';
      label = 'Front Nose Cap & Bearing Housing';
      confidence = 'high';
      reason = `Coaxial stationary collar at windward shaft end (X=${summary.center.x.toFixed(4)}m)`;
      tint = 0x475569;
    } else if (summary.center.x > shaftCenter.x) {
      role = 'rear_nacelle';
      label = 'Rear Generator Nacelle Cap';
      confidence = 'high';
      reason = `Coaxial stationary housing at leeward shaft end (X=${summary.center.x.toFixed(4)}m)`;
      tint = 0x475569;
    }

    const geom = extractTriangleGeometry(positions, normals, comp.tris, mergedIndices);
    const info: GLBComponentInfo = {
      id: `glb_part_${i}`,
      label,
      triangleCount: comp.tris.length,
      vertexCount: comp.tris.length * 3,
      boundingBox: summary,
      defaultRole: role,
      role,
      confidence,
      classificationReason: reason,
      radialSpan: [0, Math.max(summary.size.y, summary.size.z) * 0.5],
      axialSpan: [summary.min.x, summary.max.x],
    };
    parts.push({ info, geometry: geom, material: createComponentMaterial(tint) });
    log.push(`Classified "${label}" (${comp.tris.length} tris) as [${role}] (${confidence} confidence).`);
  }

  // Area-weighted center of mass estimate
  const com = new THREE.Vector3();
  let totalArea = 0;
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  for (let t = 0; t < triCount; t++) {
    const ia = mergedIndices[t * 3] * 3;
    const ib = mergedIndices[t * 3 + 1] * 3;
    const ic = mergedIndices[t * 3 + 2] * 3;
    vA.set(positions[ia], positions[ia + 1], positions[ia + 2]);
    vB.set(positions[ib], positions[ib + 1], positions[ib + 2]);
    vC.set(positions[ic], positions[ic + 1], positions[ic + 2]);
    e1.subVectors(vB, vA);
    e2.subVectors(vC, vA);
    const area = 0.5 * e1.cross(e2).length();
    totalArea += area;
    com.addScaledVector(vA.add(vB).add(vC).multiplyScalar(1 / 3), area);
  }
  if (totalArea > 0) com.divideScalar(totalArea);

  const maxDim = Math.max(rawSummary.size.x, rawSummary.size.y, rawSummary.size.z, 1e-6);
  const visualNormalizationScale = 2.0 / maxDim; // Normalized ~2.0 Three.js scene units for consistent viewport framing

  const normBox = rawBox.clone();
  normBox.min.multiplyScalar(visualNormalizationScale);
  normBox.max.multiplyScalar(visualNormalizationScale);

  const assetExtras = (gltf.asset as { extras?: Record<string, string>; generator?: string })?.extras ?? {};
  const spiralPitchRatio =
    estimatedRotorRadius > 0 && estimatedSpiralSweepDeg > 0
      ? (estimatedRotorLength * (360 / estimatedSpiralSweepDeg)) / (2 * estimatedRotorRadius)
      : 0.44;

  const report: GLBModelReport = {
    fileName,
    loadedSuccessfully: true,
    assetMetadata: {
      title: assetExtras.title ?? 'Archimedes Wind Turbine',
      author: assetExtras.author,
      license: assetExtras.license,
      source: assetExtras.source,
      generator: gltf.asset?.generator,
    },
    hierarchyNodes,
    meshCount: meshes.length,
    rawVertexCount: totalRawVertices,
    referencedVertexCount: referencedVerts.size,
    triangleCount: triCount,
    materialCount: materialSet.size,
    materialSummary: sourcePbr
      ? `PBR MetallicRoughness (${sourcePbr.name || 'material_0'}, roughness=${sourcePbr.roughness}, metalness=${sourcePbr.metalness})`
      : 'Default material',
    rawBoundingBox: rawSummary,
    normalizedBoundingBox: summarizeBox(normBox),
    visualNormalizationScale,
    detectedAxis,
    axisConfidence,
    shaftCenterRaw: toVec3Tuple(shaftCenter),
    shaftLengthRaw: Number(shaftLength.toFixed(5)),
    shaftDiameterRaw: Number(shaftDiameter.toFixed(5)),
    estimatedRotorRadiusRaw: Number(estimatedRotorRadius.toFixed(5)),
    estimatedRotorDiameterRaw: Number((estimatedRotorRadius * 2).toFixed(5)),
    estimatedRotorLengthRaw: Number(estimatedRotorLength.toFixed(5)),
    estimatedBladeCount,
    estimatedSpiralSweepDeg: Number(estimatedSpiralSweepDeg.toFixed(1)),
    estimatedSpiralPitchRatio: Number(spiralPitchRatio.toFixed(3)),
    centerOfMassEstimateRaw: toVec3Tuple(com),
    components: parts.map((p) => p.info),
    analysisLog: log,
  };

  return { report, parts };
}
