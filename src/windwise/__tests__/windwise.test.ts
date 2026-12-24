import { describe, expect, it } from 'vitest';
import {
  haversineDistanceKm,
  SIVAKASI_CENTER,
  validateIndiaBoundary,
  validateSivakasiBoundary,
} from '../geoBoundary';
import {
  adjustWindSpeedHeight,
  buildEngineeringSuite,
  computeTangedcoBiMonthlyBill,
  DEFAULT_RESIDENTIAL_PROFILE,
  integrateAnnualEnergyKwh,
  sizeCopperCable,
  theoreticalWindPowerW,
} from '../engineeringCalc';
import { evaluateRecommendation } from '../recommendationEngine';
import { TURBINE_DATABASE } from '../turbineDatabase';
import { buildAll12Reports, renderReportPdfBlob } from '../reportsGenerator';
import type { GeoLocationInfo, WindAssessmentResponse } from '../types';

const MOCK_WIND_TEST_ONLY: WindAssessmentResponse = {
  status: 'connected',
  latitude: SIVAKASI_CENTER.latitude,
  longitude: SIVAKASI_CENTER.longitude,
  retrievedAt: '2026-12-23T00:00:00Z',
  nasaPower: {
    sourceName: 'Test Fixture (NASA Format)',
    sourceUrl: 'https://power.larc.nasa.gov/',
    spatialResolution: '0.5° × 0.625°',
    observationPeriod: 'Unit test fixture',
    referenceHeightM: 10,
    secondaryHeightM: 50,
    meanWindSpeed10mMs: 3.1,
    meanWindSpeed50mMs: 4.5,
    powerDensity50mWm2: 75,
    weibull10m: { k: 2.05, a: 3.5 },
    weibull50m: { k: 2.1, a: 5.05 },
    inferredShearAlpha: 0.23,
    airDensityKgM3: 1.15,
    monthlyMeans50mMs: [3.6, 3.4, 3.5, 3.8, 4.9, 6.2, 6.4, 5.7, 4.5, 3.6, 3.9, 3.7],
    dataQualityStatus: 'TEST_FIXTURE',
    retrievedAt: '2026-12-23T00:00:00Z',
  },
  era5: null,
  niweNearestGrid: null,
};

const MOCK_LOC_TEST_ONLY: GeoLocationInfo = {
  latitude: SIVAKASI_CENTER.latitude,
  longitude: SIVAKASI_CENTER.longitude,
  accuracyM: 15,
  address: 'Sivakasi Town, Virudhunagar, Tamil Nadu, India',
  locality: 'Sivakasi',
  city: 'Sivakasi',
  district: 'Virudhunagar',
  state: 'Tamil Nadu',
  country: 'India',
  elevationM: 109,
  withinSivakasiBoundary: true,
  distanceFromSivakasiCenterKm: 0,
  boundaryNote: 'Inside boundary',
  source: 'Unit Test',
  capturedAt: '2026-12-23T00:00:00Z',
};

describe('WindWise Sivakasi Residential Wind Engine', () => {
  it('validates all-India coverage boundary and rejects non-Indian coordinates', () => {
    expect(validateIndiaBoundary(8.0883, 77.5385).withinBoundary).toBe(true); // Kanyakumari
    expect(validateIndiaBoundary(26.9157, 70.9083).withinBoundary).toBe(true); // Jaisalmer
    expect(validateIndiaBoundary(19.076, 72.8777).withinBoundary).toBe(true); // Mumbai
    expect(validateIndiaBoundary(51.5074, -0.1278).withinBoundary).toBe(false); // London
  });

  it('uses indicative national tariff outside Tamil Nadu when no custom tariff is provided', () => {
    const rjLoc: GeoLocationInfo = {
      ...MOCK_LOC_TEST_ONLY,
      latitude: 26.9157,
      longitude: 70.9083,
      city: 'Jaisalmer',
      district: 'Jaisalmer',
      state: 'Rajasthan',
      withinSivakasiBoundary: false,
      withinIndiaBoundary: true,
    };
    const rec = evaluateRecommendation({
      windData: MOCK_WIND_TEST_ONLY,
      profile: DEFAULT_RESIDENTIAL_PROFILE,
    });
    const suite = buildEngineeringSuite({
      location: rjLoc,
      windData: MOCK_WIND_TEST_ONLY,
      recommendation: rec,
      profile: DEFAULT_RESIDENTIAL_PROFILE,
    });
    expect(suite.consumptionAndSavings.tariffBasisNote).toContain('Indicative India residential planning rate');
    const rjReports = buildAll12Reports(suite);
    expect(rjReports[9].title).toContain('Rajasthan');
    expect(rjReports[9].title).not.toContain('TNPDCL');
    expect(rjReports[11].shortDesc).toContain('Rajasthan');
    expect(rjReports[11].shortDesc).not.toContain('Tamil Nadu');
  });

  it('validates Sivakasi geographical boundary accurately', () => {
    const inside = validateSivakasiBoundary(9.4533, 77.8024);
    const outsideChennai = validateSivakasiBoundary(13.0827, 80.2707);
    const outsideMadurai = validateSivakasiBoundary(9.9252, 78.1198);

    expect(inside.withinBoundary).toBe(true);
    expect(outsideChennai.withinBoundary).toBe(false);
    expect(outsideMadurai.withinBoundary).toBe(false);
    expect(haversineDistanceKm(9.4533, 77.8024, 9.9252, 78.1198)).toBeGreaterThan(50);
  });

  it('computes height shear adjustment and theoretical wind power correctly', () => {
    const v12 = adjustWindSpeedHeight({ vRefMs: 4.0, hRefM: 20, hTargetM: 12, alpha: 0.22 });
    expect(v12).toBeLessThan(4.0);
    expect(v12).toBeCloseTo(4.0 * Math.pow(12 / 20, 0.22), 4);

    const pTheo = theoreticalWindPowerW(1.225, 4.0, 5.0);
    expect(pTheo).toBeCloseTo(0.5 * 1.225 * 4.0 * 125, 3);
  });

  it('computes TANGEDCO / TNPDCL bi-monthly telescopic domestic tariffs accurately', () => {
    expect(computeTangedcoBiMonthlyBill(180)).toBe(0);
    expect(computeTangedcoBiMonthlyBill(350)).toBeCloseTo(150 * 4.7, 2);
    expect(computeTangedcoBiMonthlyBill(500)).toBeCloseTo(200 * 4.7 + 100 * 6.3, 2);
    expect(computeTangedcoBiMonthlyBill(600)).toBeCloseTo(300 * 4.7 + 100 * 6.3 + 100 * 8.4, 2);
  });

  it('integrates Weibull power curve rather than multiplying rated capacity by 8760 hours', () => {
    const aeolos1 = TURBINE_DATABASE.find((t) => t.id === 'vawt-aeolos-v-1kw')!;
    const aep = integrateAnnualEnergyKwh({
      turbine: aeolos1,
      weibullK: 2.0,
      weibullA: 4.0,
      airDensityKgM3: 1.15,
    });
    expect(aep.netAepKwh).toBeGreaterThan(50);
    expect(aep.netAepKwh).toBeLessThan(1.0 * 8760 * 0.45);
    expect(aep.capacityFactorPct).toBeLessThan(45);
  });

  it('sizes copper cables within permissible voltage drop limits', () => {
    const c = sizeCopperCable({
      id: 'C1',
      segment: 'Feeder',
      currentA: 20,
      voltageV: 48,
      lengthM: 18,
      maxDropPct: 3.0,
    });
    expect(c.voltageDropPct).toBeLessThanOrEqual(3.0);
    expect(c.ampacityA).toBeGreaterThanOrEqual(25);
  });

  it('selects the best low-cut-in turbine candidate even under low-wind regimes', () => {
    const lowWind: WindAssessmentResponse = {
      ...MOCK_WIND_TEST_ONLY,
      nasaPower: {
        ...MOCK_WIND_TEST_ONLY.nasaPower!,
        meanWindSpeed10mMs: 1.1,
        weibull10m: { k: 2.0, a: 1.24 },
      },
    };
    const rec = evaluateRecommendation({
      windData: lowWind,
      profile: { ...DEFAULT_RESIDENTIAL_PROFILE, terrainExposure: 'dense_rooftop' },
    });
    expect(rec.recommendedCategory).toMatch(/HAWT|VAWT/);
    expect(rec.recommendedModel).not.toBeNull();
    expect(rec.viabilityMessage).not.toContain('not recommended');
  });

  it('builds complete engineering suite, BOQ, all 12 reports, and renders valid PDF blob', () => {
    const rec = evaluateRecommendation({
      windData: MOCK_WIND_TEST_ONLY,
      profile: DEFAULT_RESIDENTIAL_PROFILE,
    });
    const suite = buildEngineeringSuite({
      location: MOCK_LOC_TEST_ONLY,
      windData: MOCK_WIND_TEST_ONLY,
      recommendation: rec,
      profile: DEFAULT_RESIDENTIAL_PROFILE,
    });

    expect(suite.boq.items).toHaveLength(16);
    expect(suite.boq.grandTotalInr).toBeGreaterThan(suite.boq.subtotalInr);

    const reports = buildAll12Reports(suite);
    expect(reports).toHaveLength(12);
    expect(reports[0].title).toBe('Wind Resource Assessment & Boundary-Layer Analysis');
    expect(reports[5].passages.length).toBeGreaterThanOrEqual(2);
    expect(reports[5].chart).toBeDefined();
    expect(reports[6].title).toBe('Master Bill of Quantities (BOQ) & Cost Roll-Up');
    expect(reports[11].title).toBe('Installation, Safety & Compliance Engineering Checklist');

    const pdfBlob = renderReportPdfBlob(reports[5], suite);
    expect(pdfBlob.size).toBeGreaterThan(2000);
    expect(pdfBlob.type).toBe('application/pdf');
  });
});
