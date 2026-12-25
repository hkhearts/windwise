import { describe, expect, it } from 'vitest';
import { TURBINE_DATABASE } from '../../turbineDatabase';
import { DEFAULT_ARCHIMEDES_PARAMS } from '../archimedesPerfEngine';
import {
  TWIN_ARCHITECTURES,
  evaluateTwinInstantState,
  evaluateTwinSiteMetrics,
  getTwinTurbineOptions,
  mapTurbineToArchitecture,
} from '../turbineTwinEngine';
import { evaluateRecommendation } from '../../recommendationEngine';
import { DEFAULT_RESIDENTIAL_PROFILE } from '../../engineeringCalc';
import type { WindAssessmentResponse } from '../../types';

const TEST_WIND: WindAssessmentResponse = {
  status: 'connected',
  latitude: 9.4533,
  longitude: 77.8024,
  retrievedAt: '2026-12-25T00:00:00Z',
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
    airDensityKgM3: 1.15,
    monthlyMeans50mMs: [3.2, 3.0, 3.1, 3.4, 4.5, 5.8, 6.0, 5.3, 4.2, 3.2, 3.5, 3.3],
    dataQualityStatus: 'TEST_FIXTURE',
    retrievedAt: '2026-12-25T00:00:00Z',
  },
  era5: null,
  niweNearestGrid: null,
};

describe('Multi-Turbine Digital Twin Engine (All HAWT, VAWT & Archimedean GLB)', () => {
  it('maps every database turbine model to a valid 3D architecture', () => {
    const validIds = new Set(TWIN_ARCHITECTURES.map((a) => a.id));
    for (const t of TURBINE_DATABASE) {
      const arch = mapTurbineToArchitecture(t);
      expect(validIds.has(arch)).toBe(true);
    }
    expect(getTwinTurbineOptions().length).toBe(TURBINE_DATABASE.length + 1);
  });

  it('treats VAWTs as omnidirectional while penalizing yaw misalignment on HAWT', () => {
    const hawtAligned = evaluateTwinInstantState({
      selectedModelId: 'hawt-ryse-e5',
      architectureId: 'hawt_3blade',
      windSpeedMs: 8,
      windDirectionDeg: 0,
      airDensityKgM3: 1.15,
      archConfig: DEFAULT_ARCHIMEDES_PARAMS,
      turbineYawDeg: 0,
    });
    const hawtCrosswind = evaluateTwinInstantState({
      selectedModelId: 'hawt-ryse-e5',
      architectureId: 'hawt_3blade',
      windSpeedMs: 8,
      windDirectionDeg: 90,
      airDensityKgM3: 1.15,
      archConfig: DEFAULT_ARCHIMEDES_PARAMS,
      turbineYawDeg: 0,
    });
    expect(hawtAligned.electricalPowerW).toBeGreaterThan(hawtCrosswind.electricalPowerW);

    const vawt0 = evaluateTwinInstantState({
      selectedModelId: 'vawt-aeolos-v-3kw',
      architectureId: 'vawt_h_darrieus',
      windSpeedMs: 8,
      windDirectionDeg: 0,
      airDensityKgM3: 1.15,
      archConfig: DEFAULT_ARCHIMEDES_PARAMS,
      turbineYawDeg: 0,
    });
    const vawt135 = evaluateTwinInstantState({
      selectedModelId: 'vawt-aeolos-v-3kw',
      architectureId: 'vawt_h_darrieus',
      windSpeedMs: 8,
      windDirectionDeg: 135,
      airDensityKgM3: 1.15,
      archConfig: DEFAULT_ARCHIMEDES_PARAMS,
      turbineYawDeg: 0,
    });
    expect(vawt0.electricalPowerW).toBe(vawt135.electricalPowerW);
    expect(vawt0.isOmnidirectional).toBe(true);
  });

  it('generates valid instant & site metrics for all 6 architectures', () => {
    const baseRec = evaluateRecommendation({
      windData: TEST_WIND,
      profile: DEFAULT_RESIDENTIAL_PROFILE,
    });
    for (const arch of TWIN_ARCHITECTURES) {
      const pt = evaluateTwinInstantState({
        selectedModelId: arch.defaultModelId,
        architectureId: arch.id,
        windSpeedMs: 7.5,
        windDirectionDeg: 0,
        airDensityKgM3: 1.15,
        archConfig: DEFAULT_ARCHIMEDES_PARAMS,
        turbineYawDeg: 0,
      });
      expect(pt.electricalPowerW).toBeGreaterThan(0);
      expect(pt.rotorRpm).toBeGreaterThan(0);
      expect(pt.operatingState).toBe('Generating');

      const site = evaluateTwinSiteMetrics({
        selectedModelId: arch.defaultModelId,
        architectureId: arch.id,
        windData: TEST_WIND,
        baseRecommendation: baseRec,
        archConfig: DEFAULT_ARCHIMEDES_PARAMS,
        hubHeightM: 9.0,
        localElevDeltaM: 0,
      });
      expect(site.annualKwh).toBeGreaterThan(0);
      expect(site.monthlyBreakdownKwh).toHaveLength(12);
    }
  });
});
