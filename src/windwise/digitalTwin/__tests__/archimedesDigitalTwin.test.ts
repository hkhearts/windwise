import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ARCHIMEDES_PARAMS,
  evaluateArchimedesPoint,
  evaluateArchimedesSite,
} from '../archimedesPerfEngine';
import { sampleTerrainElevationM, type TerrainGridData } from '../terrainService';
import { evaluateRecommendation } from '../../recommendationEngine';
import { DEFAULT_RESIDENTIAL_PROFILE } from '../../engineeringCalc';
import type { WindAssessmentResponse } from '../../types';

const TEST_WIND: WindAssessmentResponse = {
  status: 'connected',
  latitude: 9.4533,
  longitude: 77.8024,
  retrievedAt: '2026-12-23T00:00:00Z',
  nasaPower: {
    sourceName: 'Test Fixture',
    sourceUrl: 'https://power.larc.nasa.gov/',
    spatialResolution: '0.5 deg',
    observationPeriod: 'Unit test',
    referenceHeightM: 10,
    secondaryHeightM: 50,
    meanWindSpeed10mMs: 2.56,
    meanWindSpeed50mMs: 4.02,
    weibull10m: { k: 1.84, a: 2.88 },
    inferredShearAlpha: 0.28,
    airDensityKgM3: 1.11,
    monthlyMeans50mMs: [3.2, 3.0, 3.1, 3.4, 4.5, 5.8, 6.0, 5.3, 4.2, 3.2, 3.5, 3.3],
    dataQualityStatus: 'TEST_FIXTURE',
    retrievedAt: '2026-12-23T00:00:00Z',
  },
  era5: null,
  niweNearestGrid: null,
};

describe('Archimedean Digital Twin Engine & DEM Terrain Sampler', () => {
  it('uses axial circular swept area A = pi*(D/2)^2 and P = 0.5*rho*A*V^3*Cp*eta', () => {
    const res = evaluateArchimedesPoint({
      windSpeedMs: 8.0,
      windDirectionDeg: 0,
      airDensityKgM3: 1.225,
      config: { ...DEFAULT_ARCHIMEDES_PARAMS, rotorDiameterM: 2.0, cpMax: 0.24, combinedEfficiency: 0.8, turbineYawDeg: 0 },
    });
    expect(res.sweptAreaM2).toBeCloseTo(Math.PI, 2);
    expect(res.bladeSurfaceApproxM2).toBeGreaterThan(res.sweptAreaM2);
    expect(res.electricalPowerW).toBeGreaterThan(0);
    expect(res.electricalPowerW).toBeLessThan(res.mechanicalPowerW);
    expect(res.rotorRpm).toBeGreaterThan(0);
    expect(res.torqueNm).toBeGreaterThan(0);
  });

  it('responds to wind direction misalignment and cut-in limits', () => {
    const calm = evaluateArchimedesPoint({
      windSpeedMs: 1.0,
      windDirectionDeg: 0,
      airDensityKgM3: 1.15,
      config: DEFAULT_ARCHIMEDES_PARAMS,
    });
    expect(calm.electricalPowerW).toBe(0);

    const aligned = evaluateArchimedesPoint({
      windSpeedMs: 7.0,
      windDirectionDeg: 0,
      airDensityKgM3: 1.15,
      config: { ...DEFAULT_ARCHIMEDES_PARAMS, turbineYawDeg: 0 },
    });
    const rear = evaluateArchimedesPoint({
      windSpeedMs: 7.0,
      windDirectionDeg: 180,
      airDensityKgM3: 1.15,
      config: { ...DEFAULT_ARCHIMEDES_PARAMS, turbineYawDeg: 0 },
    });
    expect(aligned.electricalPowerW).toBeGreaterThan(rear.electricalPowerW);
  });

  it('computes separate Archimedean score without altering HAWT or VAWT scores', () => {
    const baseRec = evaluateRecommendation({
      windData: TEST_WIND,
      profile: DEFAULT_RESIDENTIAL_PROFILE,
    });
    const hawtBefore = baseRec.hawtScore;
    const vawtBefore = baseRec.vawtScore;

    const arch = evaluateArchimedesSite({
      windData: TEST_WIND,
      baseRecommendation: baseRec,
      config: DEFAULT_ARCHIMEDES_PARAMS,
      localElevDeltaM: 5,
    });
    expect(baseRec.hawtScore).toBe(hawtBefore);
    expect(baseRec.vawtScore).toBe(vawtBefore);
    expect(arch.annualKwh).toBeGreaterThan(0);
    expect(arch.monthlyBreakdownKwh).toHaveLength(12);
    expect(arch.overallScore).toBeGreaterThan(0);
  });

  it('interpolates terrain elevation grid accurately', () => {
    const grid: TerrainGridData = {
      status: 'connected',
      source: 'test',
      gridSize: 3,
      halfSpanDeg: 0.01,
      spanMetersApprox: 2000,
      centerLat: 9.45,
      centerLon: 77.8,
      centerElevationM: 110,
      minElevationM: 100,
      maxElevationM: 120,
      reliefM: 20,
      elevations: [100, 105, 110, 105, 110, 115, 110, 115, 120],
      retrievedAt: '2026-12-23T00:00:00Z',
      reconstructionNote: 'test',
    };
    expect(sampleTerrainElevationM(grid, -1, -1)).toBeCloseTo(100, 2);
    expect(sampleTerrainElevationM(grid, 0, 0)).toBeCloseTo(110, 2);
    expect(sampleTerrainElevationM(grid, 1, 1)).toBeCloseTo(120, 2);
  });
});
