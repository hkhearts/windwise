import type { AtmosphereConfig, AtmospherePreset } from '../types/simulation';

const R_DRY_AIR = 287.058; // J/(kg·K)
const P0_SEA_LEVEL = 101325; // Pa
const T0_SEA_LEVEL_K = 288.15; // K (15 °C)
const LAPSE_RATE = 0.0065; // K/m
const G_CONST = 9.80665;
const M_AIR = 0.0289644;
const R_UNIV = 8.3144598;

export const ATMOSPHERE_PRESETS: Record<
  Exclude<AtmospherePreset, 'custom'>,
  { label: string; temperatureC: number; pressurePa: number; altitudeM: number }
> = {
  isa_sea_level: {
    label: 'ISA Sea Level (15 °C, 101.3 kPa)',
    temperatureC: 15,
    pressurePa: 101325,
    altitudeM: 0,
  },
  hot_summer: {
    label: 'Hot Summer Day (35 °C, 100.8 kPa)',
    temperatureC: 35,
    pressurePa: 100800,
    altitudeM: 50,
  },
  cold_winter: {
    label: 'Cold Winter (–5 °C, 102.2 kPa)',
    temperatureC: -5,
    pressurePa: 102200,
    altitudeM: 50,
  },
  high_altitude: {
    label: 'High Altitude 2000 m (2 °C, 79.5 kPa)',
    temperatureC: 2,
    pressurePa: 79495,
    altitudeM: 2000,
  },
};

/**
 * Computes barometric standard pressure at a given geometric altitude (troposphere < 11 km).
 */
export function pressureFromAltitude(altitudeM: number): number {
  const h = Math.max(-500, Math.min(11000, altitudeM));
  const exponent = (G_CONST * M_AIR) / (R_UNIV * LAPSE_RATE);
  return P0_SEA_LEVEL * Math.pow(1 - (LAPSE_RATE * h) / T0_SEA_LEVEL_K, exponent);
}

/**
 * Ideal-gas air density: rho = P / (R_air * T_K)
 * Consistent across temperature and pressure; if manual override is active, returns manual value.
 */
export function computeAirDensity(atmo: AtmosphereConfig): number {
  if (atmo.manualDensityOverride) {
    return Math.max(0.2, Math.min(3.0, atmo.manualDensityKgM3));
  }
  const tempK = Math.max(180, atmo.temperatureC + 273.15);
  const pressure = Math.max(20000, atmo.pressurePa);
  return pressure / (R_DRY_AIR * tempK);
}

/**
 * Dynamic viscosity of dry air using Sutherland's formula [Pa·s].
 */
export function computeDynamicViscosity(temperatureC: number): number {
  const tK = Math.max(180, temperatureC + 273.15);
  const mu0 = 1.716e-5;
  const t0 = 273.15;
  const s = 110.4;
  return mu0 * Math.pow(tK / t0, 1.5) * ((t0 + s) / (tK + s));
}
