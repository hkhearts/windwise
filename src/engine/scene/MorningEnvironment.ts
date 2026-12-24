import * as THREE from 'three';
import type { LightingSettings, PrimaryVisualizationMode } from '../../types/simulation';

export interface MorningEnvironmentRig {
  rootGroup: THREE.Group;
  skyMesh: THREE.Mesh;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  update: (lighting: LightingSettings, mode: PrimaryVisualizationMode) => void;
  dispose: () => void;
}

const SKY_VERTEX_SHADER = `
  varying vec3 vWorldPos;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const SKY_FRAGMENT_SHADER = `
  uniform vec3 uSunDir;
  uniform int uEnvStyle; // 0 = morning, 1 = scientific studio, 2 = thermal IR backdrop
  varying vec3 vWorldPos;

  void main() {
    vec3 dir = normalize(vWorldPos);
    float h = clamp(dir.y, -0.1, 1.0);

    if (uEnvStyle == 2) {
      // Thermal camera cool infrared baseline backdrop
      vec3 bot = vec3(0.05, 0.09, 0.18);
      vec3 top = vec3(0.08, 0.14, 0.28);
      gl_FragColor = vec4(mix(bot, top, smoothstep(-0.1, 0.8, h)), 1.0);
      return;
    }

    if (uEnvStyle == 1) {
      // Clean scientific studio light-grey/ice-blue backdrop for CFD/Force/Wireframe/Material modes
      vec3 bot = vec3(0.92, 0.95, 0.99);
      vec3 top = vec3(0.83, 0.90, 0.98);
      gl_FragColor = vec4(mix(bot, top, smoothstep(-0.1, 0.85, h)), 1.0);
      return;
    }

    // Crisp natural morning sky gradient
    vec3 horizonColor = vec3(0.91, 0.96, 1.00);
    vec3 midSkyColor  = vec3(0.68, 0.86, 0.99);
    vec3 zenithColor  = vec3(0.37, 0.67, 0.95);
    vec3 groundColor  = vec3(0.84, 0.90, 0.87);

    vec3 col = mix(horizonColor, midSkyColor, smoothstep(0.0, 0.28, h));
    col = mix(col, zenithColor, smoothstep(0.28, 0.85, h));
    if (h < 0.0) {
      col = mix(horizonColor, groundColor, smoothstep(0.0, -0.1, h));
    }

    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    col += vec3(1.0, 0.95, 0.84) * pow(sunDot, 28.0) * 0.28;
    col += vec3(1.0, 0.98, 0.92) * smoothstep(0.9985, 0.9997, sunDot) * 0.65;

    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * Full-scene environment manager: switches seamlessly between Natural Morning Outdoor,
 * Clean Scientific Studio (Velocity, Pressure, Force, Torque, Wake, Material, Wireframe),
 * and Thermal Infrared Camera Backdrop (Temperature Mode).
 */
export function createMorningEnvironment(groundY: number): MorningEnvironmentRig {
  const rootGroup = new THREE.Group();
  rootGroup.name = 'morning_outdoor_environment';

  const disposables: { dispose: () => void }[] = [];

  // 1. Sky Dome
  const skyUniforms = {
    uSunDir: { value: new THREE.Vector3(0.6, 0.45, 0.5).normalize() },
    uEnvStyle: { value: 0 },
  };
  const skyGeom = new THREE.SphereGeometry(48, 32, 24);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const skyMesh = new THREE.Mesh(skyGeom, skyMat);
  rootGroup.add(skyMesh);
  disposables.push(skyGeom, skyMat);

  // 2. Natural Meadow Terrain (visible in Normal & Lighting modes)
  const terrainGeom = new THREE.PlaneGeometry(76, 76, 72, 72);
  terrainGeom.rotateX(-Math.PI * 0.5);
  const posAttr = terrainGeom.getAttribute('position') as THREE.BufferAttribute;
  const colArr = new Float32Array(posAttr.count * 3);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const r = Math.hypot(x, z);
    const hillBlend = THREE.MathUtils.smoothstep(r, 3.5, 16.0);
    const elevation =
      hillBlend *
      (Math.sin(x * 0.12) * Math.cos(z * 0.11) * 0.9 +
        Math.sin(x * 0.05 + z * 0.07) * 1.15 +
        0.35 * hillBlend);
    posAttr.setY(i, groundY - 0.02 + elevation);

    const n = 0.5 + 0.5 * Math.sin(x * 0.35) * Math.cos(z * 0.3);
    tmpColor.setRGB(0.73 + 0.06 * n, 0.83 + 0.05 * n, 0.72 + 0.04 * (1 - n));
    colArr[i * 3] = tmpColor.r;
    colArr[i * 3 + 1] = tmpColor.g;
    colArr[i * 3 + 2] = tmpColor.b;
  }
  terrainGeom.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  terrainGeom.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeom, terrainMat);
  terrainMesh.receiveShadow = true;
  rootGroup.add(terrainMesh);
  disposables.push(terrainGeom, terrainMat);

  // 3. Concrete Mounting Pad
  const padGeom = new THREE.CylinderGeometry(1.9, 2.02, 0.04, 48);
  const padMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.85,
    metalness: 0.05,
  });
  const padMesh = new THREE.Mesh(padGeom, padMat);
  padMesh.position.set(0.35, groundY - 0.02, 0.08);
  padMesh.receiveShadow = true;
  rootGroup.add(padMesh);
  disposables.push(padGeom, padMat);

  // 4. Clean Scientific / Thermal Reference Floor Grid (replaces grass in analysis modes)
  const studioGrid = new THREE.GridHelper(16, 32, 0x94a3b8, 0xcbd5e1);
  studioGrid.position.set(0.35, groundY + 0.002, 0.08);
  studioGrid.visible = false;
  rootGroup.add(studioGrid);

  const thermalGrid = new THREE.GridHelper(16, 32, 0x1d4ed8, 0x1e293b);
  thermalGrid.position.set(0.35, groundY + 0.002, 0.08);
  thermalGrid.visible = false;
  rootGroup.add(thermalGrid);

  // 5. Visible Sun Orb & Light Ray Indicator (shown in Lighting Mode)
  const sunOrbGroup = new THREE.Group();
  const sunOrbGeom = new THREE.SphereGeometry(0.24, 16, 16);
  const sunOrbMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  const sunOrb = new THREE.Mesh(sunOrbGeom, sunOrbMat);
  const rayGeom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.25, 0.2, 0),
  ]);
  const rayMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.7 });
  const sunRayLine = new THREE.Line(rayGeom, rayMat);
  sunOrbGroup.add(sunOrb, sunRayLine);
  sunOrbGroup.visible = false;
  rootGroup.add(sunOrbGroup);
  disposables.push(sunOrbGeom, sunOrbMat, rayGeom, rayMat);

  // 6. Lighting
  const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0xb8c9ba, 0.95);
  rootGroup.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff8eb, 1.85);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 0.5;
  sunLight.shadow.camera.far = 25;
  sunLight.shadow.camera.left = -4;
  sunLight.shadow.camera.right = 4;
  sunLight.shadow.camera.top = 4;
  sunLight.shadow.camera.bottom = -4;
  sunLight.shadow.bias = -0.0005;
  rootGroup.add(sunLight);

  const fillLight = new THREE.DirectionalLight(0xbfdbfe, 0.55);
  fillLight.position.set(-5, 3, -4);
  rootGroup.add(fillLight);

  return {
    rootGroup,
    skyMesh,
    sunLight,
    hemiLight,
    update: (lighting, mode) => {
      const az = (lighting.sunAzimuthDeg * Math.PI) / 180;
      const el = (lighting.sunElevationDeg * Math.PI) / 180;
      const dist = 10;
      const sx = Math.cos(el) * Math.cos(az);
      const sy = Math.sin(el);
      const sz = Math.cos(el) * Math.sin(az);

      sunLight.position.set(sx * dist, sy * dist, sz * dist);
      sunLight.castShadow = lighting.shadowsEnabled;
      skyUniforms.uSunDir.value.set(sx, sy, sz).normalize();

      const isMorningOutdoor = mode === 'normal' || mode === 'lighting';
      const isThermal = mode === 'temperature';

      skyUniforms.uEnvStyle.value = isThermal ? 2 : isMorningOutdoor ? 0 : 1;
      terrainMesh.visible = isMorningOutdoor;
      padMesh.visible = !isThermal && mode !== 'wireframe';
      studioGrid.visible = !isMorningOutdoor && !isThermal;
      thermalGrid.visible = isThermal;

      sunOrbGroup.visible = mode === 'lighting';
      if (sunOrbGroup.visible) {
        sunOrb.position.set(sx * 4.5, groundY + sy * 4.5 + 0.5, sz * 4.5);
        const rayPos = rayGeom.getAttribute('position') as THREE.BufferAttribute;
        rayPos.setXYZ(0, sunOrb.position.x, sunOrb.position.y, sunOrb.position.z);
        rayPos.setXYZ(1, 0.2, groundY + 0.8, 0);
        rayPos.needsUpdate = true;
      }

      if (isThermal) {
        sunLight.intensity = 0.65;
        hemiLight.intensity = 0.7;
      } else if (mode === 'wireframe') {
        sunLight.intensity = 0.85;
        hemiLight.intensity = 1.05;
      } else {
        sunLight.intensity = lighting.sunIntensity;
        hemiLight.intensity = 0.95;
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
