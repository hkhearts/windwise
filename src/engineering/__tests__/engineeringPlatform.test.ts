import { describe, expect, it } from 'vitest';
import { DEFAULT_SITE_CONFIG, DESIGN_4KW, DESIGN_12KW } from '../configPresets';
import {
  extrapolateWindSpeed,
  generateJan2027DemoSample,
  generateSyntheticRajapalayamYear,
  mapAndValidateWindRows,
  summarizeWindDataset,
} from '../windResource';
import { evaluateDesignFeasibility } from '../feasibilityAndPower';
import { evaluateStructuralEngineering } from '../structural';
import {
  computeGeneratorFrequencyHz,
  computeRequiredBatteryCapacityWh,
  computeSinglePhaseCurrentA,
  computeThreePhaseCurrentA,
  simulateHybridCircuit,
} from '../electricalAndHybrid';
import { runNextYearForecast } from '../forecasting';

describe('AEROSPIRA Engineering Platform Validation Suite', () => {
  const synthYear = generateSyntheticRajapalayamYear(2026, 50);

  it('generates >= 100 reproducible synthetic Jan 2027 demo records tagged synthetic', () => {
    const sample = generateJan2027DemoSample();
    expect(sample.length).toBeGreaterThanOrEqual(100);
    expect(sample.every((r) => r.source === 'synthetic')).toBe(true);
  });

  it('extrapolates wind speed across heights using power law', () => {
    const v25ft = extrapolateWindSpeed(4.08, 50, 7.62, 0.18);
    const v80m = extrapolateWindSpeed(4.08, 50, 80, 0.18);
    expect(v25ft).toBeLessThan(4.08);
    expect(v80m).toBeGreaterThan(4.08);
  });

  it('separates 4 kW and 12 kW configurations, swept areas, and AEP', () => {
    const f4 = evaluateDesignFeasibility(DESIGN_4KW, DEFAULT_SITE_CONFIG, synthYear, 8.5);
    const f12 = evaluateDesignFeasibility(DESIGN_12KW, DEFAULT_SITE_CONFIG, synthYear, 8.5);

    expect(f4.sweptAreaM2).toBeCloseTo(DESIGN_4KW.rotorDiameterM * DESIGN_4KW.rotorHeightM, 2);
    expect(f12.sweptAreaM2).toBeCloseTo(DESIGN_12KW.rotorDiameterM * DESIGN_12KW.rotorHeightM, 2);
    expect(f12.sweptAreaM2).toBeGreaterThan(f4.sweptAreaM2);
    expect(f12.annualEnergyKwh).toBeGreaterThan(f4.annualEnergyKwh);
    expect(f4.effectiveCp).toBeLessThanOrEqual(0.5926);
    expect(f12.effectiveCp).toBeLessThanOrEqual(0.5926);
  });

  it('computes generator frequency f = P*N/120 and single/three-phase currents accurately', () => {
    expect(computeGeneratorFrequencyHz(4, 3600)).toBe(120);
    expect(computeGeneratorFrequencyHz(6, 1000)).toBe(50);

    const i1 = computeSinglePhaseCurrentA(4000, 230, 0.95, 0.95);
    expect(i1).toBeCloseTo(4000 / (230 * 0.95 * 0.95), 3);

    const i3 = computeThreePhaseCurrentA(12000, 400, 0.95, 0.95);
    expect(i3).toBeCloseTo(12000 / (Math.sqrt(3) * 400 * 0.95 * 0.95), 3);
  });

  it('sizes battery bank from load profile and backup duration', () => {
    const batt = computeRequiredBatteryCapacityWh(8.5, 12, 0.8, 0.92);
    expect(batt.requiredUsableWh).toBe(4250);
    expect(batt.requiredNominalWh).toBeGreaterThan(5500);
    expect(batt.requiredAh(48)).toBeGreaterThan(110);
  });

  it('conserves power in the hybrid circuit simulator and flags emergency shutdown', () => {
    const sim = simulateHybridCircuit({
      design: DESIGN_4KW,
      hybridMode: 'wind_solar_hybrid',
      windElecInputW: 1800,
      rotorRpm: 160,
      solarIrradianceFactor: 0.8,
      loadDemandW: 1200,
      batterySocPct: 65,
      gridConnected: true,
      emergencyStop: false,
      switches: {
        windBreaker: true,
        solarBreaker: true,
        batteryBreaker: true,
        inverterOn: true,
        dumpLoadManual: false,
        injectShortCircuitTest: false,
      },
      generatorTempC: 45,
      batteryTempC: 30,
    });
    expect(Math.abs(sim.powerBalanceResidualW)).toBeLessThan(0.1);
    expect(sim.loadServedW).toBe(1200);

    const estop = simulateHybridCircuit({
      design: DESIGN_4KW,
      hybridMode: 'wind_solar_hybrid',
      windElecInputW: 1800,
      rotorRpm: 160,
      solarIrradianceFactor: 0.8,
      loadDemandW: 1200,
      batterySocPct: 65,
      gridConnected: true,
      emergencyStop: true,
      switches: {
        windBreaker: true,
        solarBreaker: true,
        batteryBreaker: true,
        inverterOn: true,
        dumpLoadManual: false,
        injectShortCircuitTest: false,
      },
      generatorTempC: 45,
      batteryTempC: 30,
    });
    expect(estop.loadServedW).toBe(0);
    expect(estop.alerts.some((a) => a.code === 'E-STOP')).toBe(true);
  });

  it('computes preliminary shaft torsion tau = 16T/(pi d^3) and structural safety factor', () => {
    const st = evaluateStructuralEngineering(DESIGN_4KW, {
      shaftMaterialId: 'aisi_4140',
      designWindSpeedMs: 36,
      gustFactor: 1.25,
      soilBearingCapacityKpa: 150,
      corrosionAllowanceMm: 1.5,
      anchorBoltCount: 8,
    });
    expect(st.shaftTorsionalShearMpa).toBeGreaterThan(0);
    expect(st.shaftVonMisesMpa).toBeGreaterThan(st.shaftTorsionalShearMpa);
    expect(st.concreteVolumeM3).toBeGreaterThan(1.5);
  });

  it('validates CSV/Excel rows, rejects duplicates & missing timestamps without fabricating data', () => {
    const rawRows = [
      { ts: '2026-01-01T00:00:00Z', ws: 4.2, wd: 240 },
      { ts: '2026-01-01T00:00:00Z', ws: 4.5, wd: 240 }, // duplicate
      { ts: '', ws: 5.0, wd: 210 }, // missing timestamp
      { ts: '2026-01-01T01:00:00Z', ws: -3.0, wd: 220 }, // invalid negative wind
      { ts: '2026-01-01T02:00:00Z', ws: 5.1, wd: 250 },
    ];
    const { records, quality } = mapAndValidateWindRows(
      rawRows,
      {
        timestampCol: 'ts',
        windSpeedCol: 'ws',
        windDirectionCol: 'wd',
        speedUnit: 'ms',
        pressureUnit: 'hpa',
        measurementHeightM: 10,
      },
      'measured'
    );
    expect(records.length).toBe(2);
    expect(quality.duplicateRecords).toBe(1);
    expect(quality.missingTimestamps).toBe(1);
    expect(quality.outOfRangeValues).toBe(1);
  });

  it('forecasts 12 chronological months with P90 <= P50 <= P10 and matching annual sums', () => {
    const quality = {
      totalRows: synthYear.length,
      validRows: synthYear.length,
      missingTimestamps: 0,
      duplicateRecords: 0,
      outOfRangeValues: 0,
      sensorFaultFlags: 0,
      dataAvailabilityPct: 100,
      missingDataPct: 0,
      samplingIntervalMinutes: 60,
      startTimestamp: synthYear[0].timestamp,
      endTimestamp: synthYear[synthYear.length - 1].timestamp,
      sourceLabel: 'synthetic' as const,
      warnings: [],
    };
    const summary = summarizeWindDataset(synthYear, quality, DEFAULT_SITE_CONFIG, 7.62, 'Test', DESIGN_4KW, DESIGN_12KW);
    const fc = runNextYearForecast({
      records: synthYear,
      summary,
      site: DEFAULT_SITE_CONFIG,
      design: DESIGN_4KW,
      useLongTermReference: true,
    });

    expect(fc.monthlyForecast.length).toBe(12);
    for (const m of fc.monthlyForecast) {
      expect(m.p90EnergyKwh).toBeLessThanOrEqual(m.p50EnergyKwh + 0.1);
      expect(m.p50EnergyKwh).toBeLessThanOrEqual(m.p10EnergyKwh + 0.1);
    }
    const sumP50 = fc.monthlyForecast.reduce((s, m) => s + m.p50EnergyKwh, 0);
    expect(fc.annualP50Kwh).toBeCloseTo(sumP50, 0);
  });
});
