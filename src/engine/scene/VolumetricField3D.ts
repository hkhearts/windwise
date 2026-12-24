import * as THREE from 'three';
import type { PrimaryVisualizationMode } from '../../types/simulation';

export interface VolumetricFieldRig {
  mesh: THREE.Mesh;
  update: (params: {
    camera: THREE.PerspectiveCamera;
    depthTexture: THREE.Texture | null;
    resolution: THREE.Vector2;
    mode: PrimaryVisualizationMode;
    windSpeedMs: number;
    tsr: number;
    rotorAngleRad: number;
    rotorRadiusScene: number;
    ambientTempC: number;
    genTempC: number;
    bearingTempC: number;
    genWorldPos: THREE.Vector3;
    bearingWorldPos: THREE.Vector3;
    groundWorldY: number;
    timeS: number;
  }) => void;
  dispose: () => void;
}

const VOLUME_VERTEX_SHADER = `
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  void main() {
    vLocalPos = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const VOLUME_FRAGMENT_SHADER = `
  #include <packing>

  uniform sampler2D uDepthTex;
  uniform int uHasDepth;
  uniform vec2 uResolution;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform vec3 uCameraForward;
  uniform vec3 uLocalCamPos;
  uniform vec3 uHalfExtents;

  uniform int uFieldMode; // 0=velocity, 1=pressure, 2=temperature, 3=wake
  uniform float uWindSpeed;
  uniform float uInduction;
  uniform float uRotorAngle;
  uniform float uRotorRadius;
  uniform float uAmbientTemp;
  uniform float uGenTemp;
  uniform float uBearingTemp;
  uniform vec3 uGenLocalPos;
  uniform vec3 uBearLocalPos;
  uniform float uGroundLocalY;
  uniform float uTime;

  varying vec3 vLocalPos;
  varying vec3 vWorldPos;

  vec3 sampleScientificColor(float tNorm) {
    float t = clamp(tNorm, 0.0, 1.0);
    if (t < 0.25) {
      return mix(vec3(0.05, 0.22, 0.92), vec3(0.05, 0.85, 0.95), t / 0.25);
    } else if (t < 0.5) {
      return mix(vec3(0.05, 0.85, 0.95), vec3(0.15, 0.88, 0.25), (t - 0.25) / 0.25);
    } else if (t < 0.75) {
      return mix(vec3(0.15, 0.88, 0.25), vec3(0.97, 0.84, 0.08), (t - 0.5) / 0.25);
    }
    return mix(vec3(0.97, 0.84, 0.08), vec3(0.96, 0.18, 0.08), (t - 0.75) / 0.25);
  }

  // Thermal camera palette: deep cool blue/purple -> cyan/yellow -> warm orange/red/white
  vec3 sampleThermalPalette(float tNorm) {
    float t = clamp(tNorm, 0.0, 1.0);
    if (t < 0.25) {
      return mix(vec3(0.14, 0.12, 0.52), vec3(0.28, 0.38, 0.88), t / 0.25);
    } else if (t < 0.5) {
      return mix(vec3(0.28, 0.38, 0.88), vec3(0.12, 0.82, 0.82), (t - 0.25) / 0.25);
    } else if (t < 0.75) {
      return mix(vec3(0.12, 0.82, 0.82), vec3(0.98, 0.74, 0.14), (t - 0.5) / 0.25);
    }
    return mix(vec3(0.98, 0.74, 0.14), vec3(1.0, 0.92, 0.85), (t - 0.75) / 0.25);
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec3 ro = uLocalCamPos;
    vec3 rd = normalize(vLocalPos - uLocalCamPos);

    // Ray-AABB intersection in local wind-domain coordinates
    vec3 invRd = 1.0 / (rd + vec3(1e-6));
    vec3 t0 = (-uHalfExtents - ro) * invRd;
    vec3 t1 = ( uHalfExtents - ro) * invRd;
    vec3 tMinV = min(t0, t1);
    vec3 tMaxV = max(t0, t1);
    float tNear = max(max(tMinV.x, tMinV.y), tMinV.z);
    float tFar  = min(min(tMaxV.x, tMaxV.y), tMaxV.z);

    // Clip ray cleanly against solid scene depth buffer (blades, shaft, stand, terrain)
    float sceneDist = tFar;
    if (uHasDepth == 1) {
      vec2 screenUV = gl_FragCoord.xy / max(vec2(1.0), uResolution);
      float rawDepth = texture2D(uDepthTex, screenUV).x;
      float viewZ = perspectiveDepthToViewZ(rawDepth, uCameraNear, uCameraFar);
      vec3 rdWorld = normalize(vWorldPos - cameraPosition);
      float cosForward = max(0.05, dot(rdWorld, uCameraForward));
      sceneDist = -viewZ / cosForward;
    }

    float tStart = max(0.0, tNear);
    float tEnd = min(tFar, sceneDist);
    if (tEnd <= tStart + 0.005) discard;

    const int STEPS = 32;
    float stepLen = (tEnd - tStart) / float(STEPS);
    float jitter = hash12(gl_FragCoord.xy) * stepLen;

    vec3 accumColor = vec3(0.0);
    float accumAlpha = 0.0;

    for (int i = 0; i < STEPS; i++) {
      if (accumAlpha > 0.92) break;
      float t = tStart + (float(i) + 0.2) * stepLen + jitter * 0.65;
      if (t > tEnd) break;

      vec3 p = ro + rd * t;
      if (p.y < uGroundLocalY + 0.02) continue;

      // Soft bounding-box envelope fade so box boundaries are completely invisible
      vec3 edgeFrac = abs(p) / uHalfExtents;
      float boxFade = smoothstep(1.0, 0.72, max(edgeFrac.x, max(edgeFrac.y, edgeFrac.z)));
      if (boxFade <= 0.001) continue;

      float r = length(p.yz);
      float rNorm = r / max(0.15, uRotorRadius);
      float theta = atan(p.z, p.y);
      float helix = sin(3.0 * theta - p.x * 4.2 + uRotorAngle * 3.0);

      vec3 sampleCol = vec3(0.0);
      float sampleDens = 0.0;

      if (uFieldMode == 0) {
        // 3D VELOCITY FIELD
        float inWake = smoothstep(-0.25, 0.25, p.x) * exp(-rNorm * rNorm / (1.0 + 0.42 * max(0.0, p.x)));
        float tipShear = exp(-pow((rNorm - 1.04) / 0.34, 2.0)) * exp(-pow((p.x + 0.05) / 0.9, 2.0));
        float upstreamFlow = exp(-pow(rNorm / 1.45, 2.0)) * smoothstep(-2.4, -0.3, p.x) * (1.0 - smoothstep(0.0, 0.6, p.x));
        float vFactor = clamp(
          1.0 - 1.55 * uInduction * inWake * (1.0 + 0.1 * helix) + 0.18 * tipShear,
          0.22,
          1.25
        );
        float localV = uWindSpeed * vFactor;
        sampleCol = sampleScientificColor(localV / 30.0);

        float interest = max(inWake * 0.95, max(tipShear * 0.85, upstreamFlow * 0.45));
        float flowWave = 0.85 + 0.15 * sin(p.x * 3.2 - uTime * (0.5 + uWindSpeed * 0.15) + theta * 2.0);
        sampleDens = interest * boxFade * flowWave * 0.42;
      } else if (uFieldMode == 1) {
        // 3D GAUGE PRESSURE FIELD (Bernoulli upstream stagnation + downstream suction)
        float loadFactor = clamp(uWindSpeed / 12.0, 0.08, 1.0) * clamp(0.35 + uInduction * 2.2, 0.25, 1.0);
        float radMask = exp(-pow(rNorm / 1.15, 2.0));
        float upStag = exp(-pow((p.x + 0.30) / 0.62, 2.0)) * smoothstep(0.15, -0.25, p.x);
        float downSuct = exp(-pow((p.x - 0.42) / 0.85, 2.0)) * smoothstep(-0.15, 0.25, p.x);
        float lobeMod = 1.0 + 0.15 * helix * exp(-pow((p.x) / 0.6, 2.0));
        float signedP = radMask * loadFactor * (upStag * 0.98 - downSuct * 0.92) * lobeMod;

        sampleCol = sampleScientificColor(0.5 + 0.5 * clamp(signedP, -1.0, 1.0));
        sampleDens = (upStag + downSuct) * radMask * boxFade * 0.52;
      } else if (uFieldMode == 2) {
        // 3D THERMAL CAMERA FIELD (ambient air + generator & bearing heat plumes + heat shimmer)
        float dGen = length(p - uGenLocalPos);
        float dBear = length(p - uBearLocalPos);
        float shimmer = 0.82 + 0.18 * sin(p.y * 10.0 - uTime * 3.4 + p.x * 4.5 + p.z * 5.0);

        float deltaGen = max(0.0, uGenTemp - uAmbientTemp);
        float deltaBear = max(0.0, uBearingTemp - uAmbientTemp);
        float plumeGen = exp(-dGen * dGen * 2.4) * deltaGen;
        float plumeBear = exp(-dBear * dBear * 3.8) * deltaBear;

        // Subtle downwind buoyant convective drift behind generator
        float dxGen = p.x - uGenLocalPos.x;
        float rGenYZ = length(p.yz - vec2(uGenLocalPos.y + max(0.0, dxGen) * 0.14, uGenLocalPos.z));
        float convTrail = dxGen > 0.0
          ? exp(-rGenYZ * rGenYZ * 3.0) * exp(-dxGen * 0.75) * deltaGen * 0.55 * shimmer
          : 0.0;

        float localTemp = uAmbientTemp + max(plumeGen, max(plumeBear, convTrail));
        float tempNorm = (localTemp - uAmbientTemp) / 45.0;
        sampleCol = sampleThermalPalette(tempNorm);

        // Keep cool ambient air very subtle so 3D components read clearly, brighten warm plumes
        float plumeStrength = clamp(tempNorm * 1.4, 0.0, 1.0);
        float ambientVeil = exp(-rNorm * rNorm * 0.45) * 0.04;
        sampleDens = (ambientVeil + plumeStrength * 0.58 * shimmer) * boxFade;
      } else {
        // 3D NATURAL TURBINE WAKE (non-cylindrical expanding shear wake + helical tip vortices)
        float dx = p.x + 0.05;
        if (dx > -0.15) {
          float wakeR = uRotorRadius * (0.95 + 0.36 * sqrt(max(0.0, dx + 0.15)));
          float rWakeNorm = r / max(0.15, wakeR);
          float axialDecay = exp(-max(0.0, dx) * 0.36);
          float coreDeficit = exp(-rWakeNorm * rWakeNorm * 1.35);
          float tipVortex = exp(-pow((rWakeNorm - 0.88) / 0.25, 2.0)) * (0.65 + 0.35 * helix);
          float wakeStrength = max(coreDeficit * 0.75, tipVortex) * axialDecay * smoothstep(-0.15, 0.25, dx);
          float swirlWave = 0.78 + 0.22 * sin(p.x * 2.8 - uTime * (0.4 + uWindSpeed * 0.16) + theta * 3.0);

          sampleCol = mix(vec3(0.22, 0.48, 0.96), vec3(0.55, 0.28, 0.94), clamp(rWakeNorm * 0.7, 0.0, 1.0));
          sampleDens = wakeStrength * swirlWave * boxFade * clamp(0.25 + uWindSpeed / 18.0, 0.2, 1.0) * 0.46;
        }
      }

      if (sampleDens > 0.002) {
        float stepAlpha = 1.0 - exp(-sampleDens * stepLen * 2.2);
        accumColor += (1.0 - accumAlpha) * sampleCol * stepAlpha;
        accumAlpha += (1.0 - accumAlpha) * stepAlpha;
      }
    }

    if (accumAlpha < 0.005) discard;
    gl_FragColor = vec4(accumColor, accumAlpha);
  }
`;

/**
 * Depth-occluded 3D GPU ray-marched volumetric field supporting Velocity, Pressure,
 * Thermal Camera, and Natural Wake modes from any 360-degree camera angle.
 */
export function createVolumetricField3D(rotorCenter: THREE.Vector3): VolumetricFieldRig {
  const halfExtents = new THREE.Vector3(2.8, 1.45, 1.45);
  const geom = new THREE.BoxGeometry(halfExtents.x * 2, halfExtents.y * 2, halfExtents.z * 2);

  const uniforms = {
    uDepthTex: { value: null as THREE.Texture | null },
    uHasDepth: { value: 0 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.02 },
    uCameraFar: { value: 100 },
    uCameraForward: { value: new THREE.Vector3(0, 0, -1) },
    uLocalCamPos: { value: new THREE.Vector3(2, 1, 2) },
    uHalfExtents: { value: halfExtents },

    uFieldMode: { value: 0 },
    uWindSpeed: { value: 8.5 },
    uInduction: { value: 0.15 },
    uRotorAngle: { value: 0 },
    uRotorRadius: { value: 0.77 },
    uAmbientTemp: { value: 15 },
    uGenTemp: { value: 25 },
    uBearingTemp: { value: 20 },
    uGenLocalPos: { value: new THREE.Vector3(1.05, 0, 0) },
    uBearLocalPos: { value: new THREE.Vector3(-0.72, 0, 0) },
    uGroundLocalY: { value: -1.2 },
    uTime: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VOLUME_VERTEX_SHADER,
    fragmentShader: VOLUME_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.BackSide,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'volumetric_3d_field';
  mesh.position.set(rotorCenter.x + 0.35, rotorCenter.y, rotorCenter.z);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;

  const camForward = new THREE.Vector3();
  const localCam = new THREE.Vector3();
  const localGen = new THREE.Vector3();
  const localBear = new THREE.Vector3();

  return {
    mesh,
    update: ({
      camera,
      depthTexture,
      resolution,
      mode,
      windSpeedMs,
      tsr,
      rotorAngleRad,
      rotorRadiusScene,
      ambientTempC,
      genTempC,
      bearingTempC,
      genWorldPos,
      bearingWorldPos,
      groundWorldY,
      timeS,
    }) => {
      const active =
        mode === 'velocity' ||
        mode === 'pressure' ||
        mode === 'temperature' ||
        mode === 'wake';

      mesh.visible = active;
      if (!active) return;

      mesh.updateMatrixWorld(true);
      camera.getWorldDirection(camForward);
      localCam.copy(camera.position);
      mesh.worldToLocal(localCam);

      localGen.copy(genWorldPos);
      mesh.worldToLocal(localGen);

      localBear.copy(bearingWorldPos);
      mesh.worldToLocal(localBear);

      uniforms.uDepthTex.value = depthTexture;
      uniforms.uHasDepth.value = depthTexture ? 1 : 0;
      uniforms.uResolution.value.copy(resolution);
      uniforms.uCameraNear.value = camera.near;
      uniforms.uCameraFar.value = camera.far;
      uniforms.uCameraForward.value.copy(camForward);
      uniforms.uLocalCamPos.value.copy(localCam);

      uniforms.uFieldMode.value =
        mode === 'velocity' ? 0 : mode === 'pressure' ? 1 : mode === 'temperature' ? 2 : 3;
      uniforms.uWindSpeed.value = windSpeedMs;
      uniforms.uInduction.value = Math.min(0.32, tsr * 0.11);
      uniforms.uRotorAngle.value = rotorAngleRad;
      uniforms.uRotorRadius.value = rotorRadiusScene;
      uniforms.uAmbientTemp.value = ambientTempC;
      uniforms.uGenTemp.value = genTempC;
      uniforms.uBearingTemp.value = bearingTempC;
      uniforms.uGenLocalPos.value.copy(localGen);
      uniforms.uBearLocalPos.value.copy(localBear);
      uniforms.uGroundLocalY.value = groundWorldY - mesh.position.y;
      uniforms.uTime.value = timeS;
    },
    dispose: () => {
      geom.dispose();
      mat.dispose();
    },
  };
}
