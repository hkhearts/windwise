import * as THREE from 'three';

/**
 * 5-stop scientific rainbow color map (Blue -> Cyan -> Green -> Yellow -> Red)
 * matching industrial CFD / ANSYS / ParaView velocity and pressure legends.
 */
export function sampleScientificColorMap(tNorm: number, outColor: THREE.Color): THREE.Color {
  const t = Math.max(0, Math.min(1, tNorm));
  if (t < 0.25) {
    const k = t / 0.25;
    outColor.setRGB(0.05, 0.25 + 0.65 * k, 0.95);
  } else if (t < 0.5) {
    const k = (t - 0.25) / 0.25;
    outColor.setRGB(0.05 + 0.1 * k, 0.9, 0.95 - 0.75 * k);
  } else if (t < 0.75) {
    const k = (t - 0.5) / 0.25;
    outColor.setRGB(0.15 + 0.82 * k, 0.9 - 0.05 * k, 0.2 - 0.15 * k);
  } else {
    const k = (t - 0.75) / 0.25;
    outColor.setRGB(0.97, 0.85 - 0.68 * k, 0.05 + 0.05 * k);
  }
  return outColor;
}

/**
 * Diverging pressure color map (-1 suction blue -> 0 neutral green -> +1 stagnation red/orange).
 */
export function samplePressureColor(normSigned: number, outColor: THREE.Color): THREE.Color {
  return sampleScientificColorMap(0.5 + 0.5 * Math.max(-1, Math.min(1, normSigned)), outColor);
}

/**
 * Thermal camera color map (cool blue/purple -> intermediate cyan/yellow -> warm orange/red/white).
 */
export function sampleTemperatureColor(tempC: number, minC: number, maxC: number, outColor: THREE.Color): THREE.Color {
  const span = Math.max(1, maxC - minC);
  const t = Math.max(0, Math.min(1, (tempC - minC) / span));
  if (t < 0.25) {
    const k = t / 0.25;
    outColor.setRGB(0.14 + 0.14 * k, 0.12 + 0.26 * k, 0.52 + 0.36 * k);
  } else if (t < 0.5) {
    const k = (t - 0.25) / 0.25;
    outColor.setRGB(0.28 - 0.16 * k, 0.38 + 0.44 * k, 0.88 - 0.06 * k);
  } else if (t < 0.75) {
    const k = (t - 0.5) / 0.25;
    outColor.setRGB(0.12 + 0.86 * k, 0.82 - 0.08 * k, 0.82 - 0.68 * k);
  } else {
    const k = (t - 0.75) / 0.25;
    outColor.setRGB(0.98 + 0.02 * k, 0.74 + 0.18 * k, 0.14 + 0.71 * k);
  }
  return outColor;
}
