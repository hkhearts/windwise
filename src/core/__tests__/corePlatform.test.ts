import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AERO,
  DEFAULT_ATMOSPHERE,
  DEFAULT_DYNAMICS,
  DEFAULT_GENERATOR,
  DEFAULT_GEOMETRY,
} from '../../store/useSimulationStore';
import { extrapolateWindSpeed, processRawWindSeries } from '../windPipeline';
import { generateSyntheticWindBundle } from '../syntheticGenerator';
import {
  trainModelAWindForecast,
  trainModelBTurbinePerformance,
  trainModelCEnergyPrediction,
} from '../aiLab';
import {
  DEFAULT_TRAIN_CONFIG,
  parseOpenFoamProbeCsv,
  simulateTrainAirflowEvent,
} from '../trainAirflowEngine';
import { runStructuralAnalysis } from '../structuralEngine';

describe('AEROSPIRA Core Unified Research Engines', () => {
  it('preserves original wind speed and computes power-law & log-law height extrapolations', () => {
    const vPower = extrapolateWindSpeed({
      vRefMs: 4.5,
      zRefM: 10,
      zTargetM: 50,
      model: 'power_law',
      alpha: 0.143,
      z0M: 0.05,
    });
    const vLog = extrapolateWindSpeed({
      vRefMs: 4.5,
      zRefM: 10,
      zTargetM: 50,
      model: 'logarithmic',
      alpha: 0.143,
      z0M: 0.05,
    });
    expect(vPower).toBeCloseTo(4.5 * Math.pow(5, 0.143), 3);
    expect(vLog).toBeGreaterThan(4.5);

    const processed = processRawWindSeries({
      raw: [
        { timestampUtc: '2025-01-01T00:00:00Z', windSpeedMs: 4.0, windDirectionDeg: 225, refHeightM: 10 },
        { timestampUtc: '2025-01-01T00:00:00Z', windSpeedMs: 4.0, windDirectionDeg: 225, refHeightM: 10 }, // duplicate
        { timestampUtc: '2025-01-01T01:00:00Z', windSpeedMs: null, windDirectionDeg: 225, refHeightM: 10 }, // missing
        { timestampUtc: '2025-01-01T02:00:00Z', windSpeedMs: 99.0, windDirectionDeg: 225, refHeightM: 10 }, // outlier
      ],
      latitude: 9.46,
      longitude: 77.52,
      dataSource: 'NASA POWER Test',
      datasetId: 'ds-test',
      dataType: 'MEASURED_OR_REANALYSIS',
      config: {
        targetHeightM: 25,
        profileModel: 'power_law',
        windShearAlpha: 0.143,
        roughnessZ0M: 0.05,
        siteAdjustmentFactor: 0.92,
        defaultTempC: 28,
        defaultPressureHpa: 1005,
        defaultHumidityPct: 60,
      },
    });

    expect(processed.records.length).toBe(1);
    expect(processed.summary.duplicatesRemoved).toBe(1);
    expect(processed.summary.missingCount).toBe(1);
    expect(processed.summary.outlierCount).toBe(1);
    expect(processed.records[0].windSpeedOrigMs).toBe(4.0);
    expect(processed.records[0].windSpeedHeightAdjMs).toBeGreaterThan(4.0);
    expect(processed.records[0].windSpeedSiteAdjMs).toBeLessThan(
      processed.records[0].windSpeedHeightAdjMs
    );
  });

  it('generates reproducible correlated synthetic wind series and all 6 CSV outputs', () => {
    const bundle = generateSyntheticWindBundle({
      config: {
        locationName: 'Rajapalayam',
        latitude: 9.46,
        longitude: 77.52,
        startDateIso: '2027-01-01',
        endDateIso: '2027-03-31',
        intervalMinutes: 60,
        refHeightM: 50,
        estimatedHeightM: 7.62,
        weibullK: 2.1,
        weibullC: 4.5,
        autocorrelationRho: 0.84,
        directionalPersistence: 0.82,
        seasonalAmplitude: 0.25,
        gustFactorMean: 1.28,
        extremeStressEventsCount: 4,
        seed: 2027,
        dominantDirectionDeg: 245,
        baseTempC: 28,
        basePressureHpa: 1006,
      },
    });

    expect(bundle.syntheticRecords.length).toBeGreaterThan(1500);
    expect(bundle.validation.lag1Autocorr).toBeGreaterThan(0.5);
    expect(bundle.gustScenarioRecords.length).toBe(24);
    expect(Object.keys(bundle.csvFiles)).toEqual([
      'rajapalayam_raw.csv',
      'rajapalayam_clean.csv',
      'rajapalayam_site_adjusted.csv',
      'rajapalayam_synthetic.csv',
      'rajapalayam_gust_scenarios.csv',
      'rajapalayam_validation.csv',
    ]);
  });

  it('trains AI Models A (XGBoost & GRU), B, and C with strict chronological non-overlapping splits', () => {
    const bundle = generateSyntheticWindBundle({
      config: {
        locationName: 'Rajapalayam',
        latitude: 9.46,
        longitude: 77.52,
        startDateIso: '2027-01-01',
        endDateIso: '2027-02-28',
        intervalMinutes: 60,
        refHeightM: 10,
        estimatedHeightM: 7.62,
        weibullK: 2.1,
        weibullC: 4.8,
        autocorrelationRho: 0.86,
        directionalPersistence: 0.8,
        seasonalAmplitude: 0.2,
        gustFactorMean: 1.25,
        extremeStressEventsCount: 2,
        seed: 42,
        dominantDirectionDeg: 240,
        baseTempC: 28,
        basePressureHpa: 1008,
      },
    });

    const xgb = trainModelAWindForecast({
      records: bundle.syntheticRecords,
      architecture: 'xgboost',
      datasetId: bundle.datasetId,
      locationName: 'Rajapalayam',
    });
    const gru = trainModelAWindForecast({
      records: bundle.syntheticRecords,
      architecture: 'gru',
      datasetId: bundle.datasetId,
      locationName: 'Rajapalayam',
    });
    const modB = trainModelBTurbinePerformance({
      geometry: DEFAULT_GEOMETRY,
      aero: DEFAULT_AERO,
      generator: DEFAULT_GENERATOR,
      datasetId: bundle.datasetId,
      locationName: 'Rajapalayam',
    });
    const modC = trainModelCEnergyPrediction({
      records: bundle.syntheticRecords,
      geometry: DEFAULT_GEOMETRY,
      aero: DEFAULT_AERO,
      generator: DEFAULT_GENERATOR,
      datasetId: bundle.datasetId,
      locationName: 'Rajapalayam',
    });

    expect(xgb.split.splitPolicy).toBe('chronological_70_15_15_no_shuffle');
    expect(xgb.metrics.mae).toBeGreaterThan(0);
    expect(xgb.trainingHistory.length).toBe(24);
    expect(gru.trainingHistory.length).toBe(25);
    expect(modB.metrics.r2).toBeGreaterThan(0.8);
    expect(modC.metrics.rmse).toBeGreaterThanOrEqual(0);
  });

  it('simulates transient train airflow energy harvesting & OpenFOAM CSV import using shared rotor ODE', () => {
    const evt = simulateTrainAirflowEvent({
      trainConfig: DEFAULT_TRAIN_CONFIG,
      geometry: DEFAULT_GEOMETRY,
      aero: DEFAULT_AERO,
      atmosphere: DEFAULT_ATMOSPHERE,
      dynamics: DEFAULT_DYNAMICS,
      generator: DEFAULT_GENERATOR,
    });

    expect(evt.safetyCheck.status).toBe('SAFE_PROTECTED_TRACKSIDE');
    expect(evt.peakAirflowMs).toBeGreaterThan(5);
    expect(evt.energyPerPassageWh).toBeGreaterThan(0);
    expect(Object.keys(evt.csvExports)).toHaveLength(7);

    const sampleCfd = `0.0,2.0,0.0,0.0,15\n1.0,14.5,2.2,0.5,140\n2.0,12.1,1.0,0.2,65\n4.0,9.5,0.4,0.1,30\n8.0,4.2,0.1,0.0,10`;
    const parsedCfd = parseOpenFoamProbeCsv(sampleCfd);
    expect(parsedCfd).toHaveLength(5);

    const cfdEvt = simulateTrainAirflowEvent({
      trainConfig: DEFAULT_TRAIN_CONFIG,
      geometry: DEFAULT_GEOMETRY,
      aero: DEFAULT_AERO,
      atmosphere: DEFAULT_ATMOSPHERE,
      dynamics: DEFAULT_DYNAMICS,
      generator: DEFAULT_GENERATOR,
      importedCfdPoints: parsedCfd,
    });
    expect(cfdEvt.simulationMethod).toBe('openfoam_cfd_import');
    expect(cfdEvt.peakAirflowMs).toBeGreaterThan(14);
  });

  it('computes 3D structural FEA metrics & metadata traceability for natural wind and trackside setups', () => {
    const nat = runStructuralAnalysis({
      installationMode: 'natural_wind',
      sourceSimulationId: 'sim-101',
      datasetId: 'ds-raja-1',
      configurationLabel: '4 kW Natural Mast',
      rotorDiameterM: 1.5,
      rotorHeightM: 1.11,
      towerHeightM: 7.62,
      shaftDiameterMm: 45,
      mastOuterDiaMm: 168,
      mastWallMm: 8,
      windSpeedMs: 14,
      peakPressurePa: 120,
      rotorRpm: 180,
      aeroTorqueNm: 95,
      foundationWidthM: 1.8,
      foundationDepthM: 1.2,
      materialId: 'structural_steel_e250',
    });
    const rail = runStructuralAnalysis({
      installationMode: 'railway_trackside',
      sourceSimulationId: 'train-evt-1',
      datasetId: 'train-cfd-1',
      configurationLabel: 'Vande Bharat Trackside Gantry',
      rotorDiameterM: 1.5,
      rotorHeightM: 1.11,
      towerHeightM: 2.8,
      shaftDiameterMm: 45,
      mastOuterDiaMm: 168,
      mastWallMm: 8,
      windSpeedMs: 18,
      peakPressurePa: 280,
      rotorRpm: 240,
      aeroTorqueNm: 140,
      trackClearanceM: 4.2,
      trainSpeedKmh: 130,
      foundationWidthM: 1.8,
      foundationDepthM: 1.2,
      materialId: 'structural_steel_e250',
    });

    expect(nat.metadata.sourceSimulationId).toBe('sim-101');
    expect(nat.nodes.length).toBeGreaterThanOrEqual(9);
    expect(rail.nodes.length).toBeGreaterThan(nat.nodes.length);
    expect(nat.safetyFactorMin).toBeGreaterThan(1.0);
    expect(rail.modalFrequenciesHz.trainExcitationFreqHz).toBeGreaterThan(0);
  });
});
