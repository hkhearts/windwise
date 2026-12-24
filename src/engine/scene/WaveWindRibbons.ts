import * as THREE from 'three';
import type { PrimaryVisualizationMode, SimulationTelemetry, WindConfig } from '../../types/simulation';
import { sampleScientificColorMap, sampleTemperatureColor } from './colorMaps';

export interface WaveWindRibbonsRig {
  rootGroup: THREE.Group;
  update: (params: {
    dt: number;
    wind: WindConfig;
    telemetry: SimulationTelemetry;
    mode: PrimaryVisualizationMode;
    flowAnimationSpeed: number;
    normalShowAirflow: boolean;
    normalAirflowOpacity: number;
    rotorRadiusScene: number;
    thermalBoostC: number;
  }) => void;
  dispose: () => void;
}

interface RibbonMeta {
  mesh: THREE.Mesh;
  geom: THREE.BufferGeometry;
  mat: THREE.ShaderMaterial;
  radialDist: number;
  theta: number;
  phaseOffset: number;
  speedScale: number;
  waveAmp: number;
  waveFreq: number;
  lengthScale: number;
  isWakeRibbon: boolean;
  priorityOrder: number;
}

const RIBBON_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIBBON_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColorStart;
  uniform vec3 uColorMid;
  uniform vec3 uColorEnd;
  uniform float uPulseFreq;
  uniform float uHeatShimmer;
  varying vec2 vUv;

  void main() {
    float edgeFade = sin(3.14159265 * clamp(vUv.x, 0.0, 1.0));
    edgeFade = pow(max(edgeFade, 0.0), 1.2);

    float widthFade = sin(3.14159265 * clamp(vUv.y, 0.0, 1.0));
    widthFade = pow(max(widthFade, 0.0), 0.85);

    float wave = 0.5 + 0.5 * sin((vUv.x * uPulseFreq - uTime) * 6.2831853);
    float strokeMask = smoothstep(0.15, 0.8, wave);

    if (uHeatShimmer > 0.5) {
      float shimmer = 0.65 + 0.35 * sin((vUv.x * 6.0 - uTime * 2.1) * 6.2831853);
      strokeMask *= shimmer;
    }

    vec3 col = mix(uColorStart, uColorMid, smoothstep(0.0, 0.5, vUv.x));
    col = mix(col, uColorEnd, smoothstep(0.5, 1.0, vUv.x));

    float alpha = edgeFade * widthFade * (0.2 + 0.8 * strokeMask) * uOpacity;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Generates cartoon-inspired smooth translucent wave curves for airflow visualization.
 * Wind speed strictly controls wave count, curve speed, length, thickness, and amplitude.
 */
export function createWaveWindRibbons(options: {
  rotorCenter: THREE.Vector3;
  rotorRadiusScene: number;
}): WaveWindRibbonsRig {
  const { rotorCenter, rotorRadiusScene } = options;
  const rootGroup = new THREE.Group();
  rootGroup.name = 'cartoon_wave_wind_ribbons';
  rootGroup.position.copy(rotorCenter);

  const ribbons: RibbonMeta[] = [];
  const SEGMENTS = 44;
  const RIBBON_COUNT = 28;

  for (let i = 0; i < RIBBON_COUNT; i++) {
    const isWakeRibbon = i >= 20;
    const ring = i < 9 ? 0.36 : i < 20 ? 0.85 : 0.45;
    const theta = (i * 2.39996) % (Math.PI * 2);
    const radialDist = rotorRadiusScene * (ring + 0.55 * ((i % 5) / 5));

    const geom = new THREE.PlaneGeometry(1, 1, SEGMENTS, 1);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: (i * 0.23) % 1 },
        uOpacity: { value: 0.45 },
        uColorStart: { value: new THREE.Color(0x60a5fa) },
        uColorMid: { value: new THREE.Color(0x38bdf8) },
        uColorEnd: { value: new THREE.Color(0x818cf8) },
        uPulseFreq: { value: isWakeRibbon ? 1.85 : 1.45 },
        uHeatShimmer: { value: 0.0 },
      },
      vertexShader: RIBBON_VERTEX_SHADER,
      fragmentShader: RIBBON_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;
    rootGroup.add(mesh);

    ribbons.push({
      mesh,
      geom,
      mat,
      radialDist,
      theta,
      phaseOffset: i * 0.47,
      speedScale: 0.85 + 0.3 * ((i % 4) / 3),
      waveAmp: 0.045 + 0.04 * ((i % 3) / 2),
      waveFreq: 2.0 + 0.4 * (i % 4),
      lengthScale: isWakeRibbon ? 3.2 : 4.6,
      isWakeRibbon,
      priorityOrder: i / RIBBON_COUNT,
    });
  }

  let flowClock = 0;
  const cStart = new THREE.Color();
  const cMid = new THREE.Color();
  const cEnd = new THREE.Color();

  return {
    rootGroup,
    update: ({
      dt,
      wind,
      telemetry,
      mode,
      flowAnimationSpeed,
      normalShowAirflow,
      normalAirflowOpacity,
      thermalBoostC,
    }) => {
      const showRibbons =
        (mode === 'normal' && normalShowAirflow) ||
        mode === 'velocity' ||
        mode === 'wake' ||
        mode === 'temperature';

      const v = Math.max(0, wind.speedMs);
      rootGroup.visible = showRibbons && (v > 0.05 || mode === 'temperature');
      if (!rootGroup.visible) return;

      const yawRad = wind.autoYawToWind ? 0 : (wind.directionDeg * Math.PI) / 180;
      rootGroup.rotation.y = -yawRad;

      const speedNorm = Math.min(1, v / 30);
      // Zero floor: low wind moves genuinely slowly; zero wind stops wave travel completely!
      const effectiveSpeedNorm = mode === 'temperature' && v < 0.5 ? 0.15 : speedNorm;
      const advanceRate = effectiveSpeedNorm * 2.15 * flowAnimationSpeed;
      flowClock += dt * advanceRate;

      const induction = Math.min(0.32, telemetry.tsr * 0.11);
      const swirl = Math.min(0.75, telemetry.tsr * 0.22);

      // Scale active ribbon count, curve length, thickness & wave amplitude directly with wind speed
      const activeFraction =
        mode === 'temperature' ? 0.85 : Math.min(1, 0.22 + 0.78 * Math.pow(speedNorm, 0.65));
      const lengthFactor = mode === 'temperature' ? 0.8 : 0.48 + 0.52 * speedNorm;
      const ampFactor = mode === 'temperature' ? 1.5 : 0.2 + 1.05 * speedNorm;

      for (const r of ribbons) {
        if (r.priorityOrder > activeFraction) {
          r.mesh.visible = false;
          continue;
        }
        if (mode === 'wake' && !r.isWakeRibbon && r.radialDist > rotorRadiusScene * 1.1) {
          r.mesh.visible = false;
          continue;
        }
        r.mesh.visible = true;

        const posAttr = r.geom.getAttribute('position') as THREE.BufferAttribute;
        const halfW = mode === 'temperature' ? 0.028 : 0.011 + 0.016 * speedNorm;
        const xSpan = r.lengthScale * lengthFactor;
        const xStart = r.isWakeRibbon ? -0.15 : -xSpan * 0.48;

        for (let k = 0; k <= SEGMENTS; k++) {
          const u = k / SEGMENTS;
          const x = xStart + u * xSpan;

          const nearRotor = Math.exp(-Math.pow((x + 0.05) / 0.65, 2));
          const wakeExpand = x > 0 ? 1 + 0.28 * Math.min(1, x / 1.8) * Math.exp(-r.radialDist * 0.7) : 1;
          const deflectR =
            r.radialDist * (wakeExpand + 0.22 * nearRotor * Math.exp(-r.radialDist * 0.8));

          const wave1 =
            Math.sin(u * Math.PI * r.waveFreq - flowClock * 2.5 + r.phaseOffset) *
            r.waveAmp *
            ampFactor;
          const wave2 =
            Math.cos(u * Math.PI * (r.waveFreq * 0.75) - flowClock * 2.0 + r.phaseOffset) *
            r.waveAmp *
            0.7 *
            ampFactor;

          // Subtle convective buoyancy rise in Temperature Mode
          const thermalRise = mode === 'temperature' && x > 0 ? 0.14 * Math.min(1, x / 1.5) : 0;

          const swirlAngle =
            r.theta + (x > 0 ? swirl * Math.min(1, x / 1.5) * Math.exp(-r.radialDist * 0.9) : 0);
          const cy = Math.cos(swirlAngle) * deflectR + wave1 + thermalRise;
          const cz = Math.sin(swirlAngle) * deflectR + wave2;

          const ny = -Math.sin(swirlAngle) * halfW;
          const nz = Math.cos(swirlAngle) * halfW;

          posAttr.setXYZ(k, x, cy + ny, cz + nz);
          posAttr.setXYZ(SEGMENTS + 1 + k, x, cy - ny, cz - nz);
        }
        posAttr.needsUpdate = true;

        r.mat.uniforms.uTime.value = flowClock * r.speedScale + r.phaseOffset;
        r.mat.uniforms.uHeatShimmer.value = mode === 'temperature' ? 1.0 : 0.0;

        if (mode === 'normal') {
          r.mat.uniforms.uColorStart.value.setHex(0x60a5fa);
          r.mat.uniforms.uColorMid.value.setHex(0x38bdf8);
          r.mat.uniforms.uColorEnd.value.setHex(0x818cf8);
          const windScale = 0.28 + 0.72 * Math.min(1, speedNorm * 1.25);
          r.mat.uniforms.uOpacity.value = Math.min(0.92, Math.max(0.05, normalAirflowOpacity)) * windScale;
        } else if (mode === 'velocity') {
          const vUp = v;
          const vMid = v * (r.radialDist < rotorRadiusScene * 1.1 ? 1 - induction : 1.12);
          const vWake = v * (r.radialDist < rotorRadiusScene * 1.2 ? Math.max(0.32, 1 - 1.55 * induction) : 0.98);
          sampleScientificColorMap(vUp / 30, cStart);
          sampleScientificColorMap(vMid / 30, cMid);
          sampleScientificColorMap(vWake / 30, cEnd);
          r.mat.uniforms.uColorStart.value.copy(cStart);
          r.mat.uniforms.uColorMid.value.copy(cMid);
          r.mat.uniforms.uColorEnd.value.copy(cEnd);
          r.mat.uniforms.uOpacity.value = 0.55 + 0.3 * speedNorm;
        } else if (mode === 'wake') {
          r.mat.uniforms.uColorStart.value.setHex(0x2563eb);
          r.mat.uniforms.uColorMid.value.setHex(0x7c3aed);
          r.mat.uniforms.uColorEnd.value.setHex(0xa855f7);
          r.mat.uniforms.uOpacity.value = r.isWakeRibbon ? 0.72 : 0.25;
        } else if (mode === 'temperature') {
          const amb = telemetry.ambientTempC;
          const wakeWarm =
            r.radialDist < rotorRadiusScene * 0.75
              ? amb + thermalBoostC * 0.45 + (telemetry.generatorTempC - amb) * 0.45
              : amb + thermalBoostC * 0.15;
          sampleTemperatureColor(amb, 0, 60, cStart);
          sampleTemperatureColor((amb + wakeWarm) * 0.5, 0, 60, cMid);
          sampleTemperatureColor(wakeWarm, 0, 60, cEnd);
          r.mat.uniforms.uColorStart.value.copy(cStart);
          r.mat.uniforms.uColorMid.value.copy(cMid);
          r.mat.uniforms.uColorEnd.value.copy(cEnd);
          r.mat.uniforms.uOpacity.value = 0.62;
        }
      }
    },
    dispose: () => {
      ribbons.forEach((r) => {
        r.geom.dispose();
        r.mat.dispose();
      });
    },
  };
}
