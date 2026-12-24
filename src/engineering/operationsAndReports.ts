import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  ForecastRunResult,
  ProtectionAlert,
  SensorChannel,
  SiteConfiguration,
  StructuralAnalysisResult,
  TurbineDesignConfig,
  TurbineOperatingState,
  WindDatasetSummary,
} from './types';
import type { FeasibilitySnapshot } from './feasibilityAndPower';
import type { CircuitSimOutput } from './electricalAndHybrid';
import { VAWT_COMPARISON_LIST } from './vawtArchitectures';

export function evaluateTurbineStateMachine(params: {
  windSpeedMs: number;
  rotorRpm: number;
  design: TurbineDesignConfig;
  circuit: CircuitSimOutput;
  emergencyStop: boolean;
  hasCriticalFault: boolean;
}): TurbineOperatingState {
  const { windSpeedMs, rotorRpm, design, circuit, emergencyStop, hasCriticalFault } = params;
  if (emergencyStop) return 'emergency_shutdown';
  if (hasCriticalFault) return 'fault';
  if (rotorRpm > design.maxRotorRpm * 1.05) return 'overspeed_warning';
  if (circuit.dumpLoadPowerW > 15) return 'dump_load_active';
  if (windSpeedMs > design.cutOutSpeedMs) return 'braking';
  if (windSpeedMs < design.cutInSpeedMs) {
    return rotorRpm > 2 ? 'waiting_for_wind' : 'stopped';
  }
  if (rotorRpm < 15 && windSpeedMs >= design.cutInSpeedMs) return 'starting';
  if (windSpeedMs >= design.ratedSpeedMs * 1.25) return 'high_wind_operation';
  if (circuit.windPowerW >= design.ratedPowerW * 0.92 || windSpeedMs >= design.ratedSpeedMs) {
    return 'rated_operation';
  }
  return 'normal_operation';
}

export function buildSensorSnapshot(params: {
  mode: 'simulated' | 'hardware';
  windSpeedMs: number;
  windDirDeg: number;
  tempC: number;
  humidityPct: number;
  pressureHpa: number;
  rotorRpm: number;
  genVoltageV: number;
  genCurrentA: number;
  dcBusV: number;
  battV: number;
  battCurrentA: number;
  battTempC: number;
  bearingTempC: number;
  powerW: number;
  stressMpa: number;
}): SensorChannel[] {
  const ts = new Date().toLocaleTimeString();
  const st = params.mode === 'simulated' ? 'simulated' : 'online';
  const vibMmS = Number((0.45 + (params.rotorRpm / 200) * 1.35).toFixed(2));
  return [
    { id: 's_anem', name: 'Ultrasonic Anemometer', unit: 'm/s', value: Number(params.windSpeedMs.toFixed(2)), status: st, qualityPct: 99, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_vane', name: 'Wind Vane', unit: 'deg', value: Number(params.windDirDeg.toFixed(1)), status: st, qualityPct: 99, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_temp', name: 'Ambient Air Temp', unit: '°C', value: Number(params.tempC.toFixed(1)), status: st, qualityPct: 100, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_rh', name: 'Relative Humidity', unit: '%', value: Number(params.humidityPct.toFixed(1)), status: st, qualityPct: 98, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_pres', name: 'Barometric Pressure', unit: 'hPa', value: Number(params.pressureHpa.toFixed(1)), status: st, qualityPct: 100, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_rpm', name: 'Optical Rotor Tachometer', unit: 'RPM', value: Number(params.rotorRpm.toFixed(1)), status: st, qualityPct: 99, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_gv', name: 'Generator Phase Voltage', unit: 'V', value: Number(params.genVoltageV.toFixed(1)), status: st, qualityPct: 99, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_gi', name: 'Generator Line Current', unit: 'A', value: Number(params.genCurrentA.toFixed(2)), status: st, qualityPct: 98, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_dc', name: 'DC-Bus Voltage', unit: 'V', value: Number(params.dcBusV.toFixed(1)), status: st, qualityPct: 100, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_bv', name: 'Battery Terminal Voltage', unit: 'V', value: Number(params.battV.toFixed(1)), status: st, qualityPct: 100, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_bi', name: 'Battery Current', unit: 'A', value: Number(params.battCurrentA.toFixed(2)), status: st, qualityPct: 99, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_bt', name: 'Battery Cell Temp', unit: '°C', value: Number(params.battTempC.toFixed(1)), status: st, qualityPct: 99, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_brt', name: 'Main Bearing Temp', unit: '°C', value: Number(params.bearingTempC.toFixed(1)), status: params.bearingTempC > 65 ? 'warning' : st, qualityPct: 99, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_vib', name: 'Nacelle Tri-Axis Vibration', unit: 'mm/s', value: vibMmS, status: vibMmS > 4.5 ? 'warning' : st, qualityPct: 97, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_str', name: 'Tower Root Strain Gauge', unit: 'MPa', value: Number(params.stressMpa.toFixed(2)), status: st, qualityPct: 96, sourceMode: params.mode, lastUpdated: ts },
    { id: 's_pwr', name: 'AC/DC Smart Power Meter', unit: 'W', value: Number(params.powerW.toFixed(1)), status: st, qualityPct: 99, sourceMode: params.mode, lastUpdated: ts },
  ];
}

export const ENGINEERING_STANDARDS_REFERENCE = [
  {
    standard: 'IEC 61400-2',
    scope: 'Small Wind Turbines (rotor swept area < 200 m²)',
    checks: 'Design wind classes, simplified load cases, overspeed & braking protection, structural safety factors.',
    status: 'Preliminary reference — requires certified load case review',
  },
  {
    standard: 'IS 875 (Part 3) & IS 800 / IS 456',
    scope: 'Indian Wind Loads, Steel Structures & Reinforced Concrete Foundations',
    checks: 'Basic wind speed & terrain category in Tamil Nadu, steel mast/bolt design, concrete pad overturning check.',
    status: 'Preliminary reference — requires Indian Chartered/PE structural verification',
  },
  {
    standard: 'CEA Safety & Grid Regulations',
    scope: 'Central Electricity Authority Technical Standards for Connectivity & Electrical Safety',
    checks: 'Anti-islanding protection, earthing, isolation switches, AC/DC surge protection & metering.',
    status: 'Applicable if grid-connected mode is enabled',
  },
  {
    standard: 'IS/IEC 62305',
    scope: 'Protection Against Lightning',
    checks: 'Lightning air termination, down-conductor bonding, surge arresters (SPDs), and earth pit resistance.',
    status: 'Mandatory site review prior to erection',
  },
];

export function exportEngineeringReportPdf(params: {
  site: SiteConfiguration;
  activeDesign: TurbineDesignConfig;
  feasibility4kw: FeasibilitySnapshot;
  feasibility12kw: FeasibilitySnapshot;
  structural: StructuralAnalysisResult;
  windSummary: WindDatasetSummary;
  forecast: ForecastRunResult;
  circuit: CircuitSimOutput;
  faultHistory: ProtectionAlert[];
}) {
  const {
    site,
    activeDesign,
    feasibility4kw,
    feasibility12kw,
    structural,
    windSummary,
    forecast,
    circuit,
    faultHistory,
  } = params;

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  doc.setFontSize(17);
  doc.setTextColor(30, 58, 138);
  doc.text('AEROSPIRA — Engineering Digital Twin Report', 14, 18);
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Site: ${site.locationName} (${site.latitudeDeg}° N, ${site.longitudeDeg}° E) · Design Year: ${site.designYear}`,
    14,
    25
  );
  doc.text(
    `Active Config: ${activeDesign.label} · Data Source: ${windSummary.provenance.toUpperCase()} · Generated: ${new Date().toISOString()}`,
    14,
    30
  );
  doc.setTextColor(180, 83, 9);
  doc.text(
    'NOTICE: Preliminary engineering analysis & conceptual sizing tool — not a certified structural/electrical approval.',
    14,
    36
  );

  // 1. 4 kW vs 12 kW Feasibility Table
  autoTable(doc, {
    startY: 42,
    head: [['Parameter', '4 kW Primary Design', '12 kW Alternative Design']],
    body: [
      ['Installation Height (Preliminary Ref)', `${feasibility4kw.sweptAreaM2 > 0 ? '25 ft (7.62 m)' : '-'}`, '25 ft (7.62 m) configurable'],
      ['Swept Area A = D × H (m²)', `${feasibility4kw.sweptAreaM2}`, `${feasibility12kw.sweptAreaM2}`],
      ['Required Wind for Rated Power (m/s)', `${feasibility4kw.requiredWindSpeedForRatedMs}`, `${feasibility12kw.requiredWindSpeedForRatedMs}`],
      ['Estimated Annual Energy (kWh/yr)', `${feasibility4kw.annualEnergyKwh}`, `${feasibility12kw.annualEnergyKwh}`],
      ['Capacity Factor (%)', `${feasibility4kw.capacityFactorPct}%`, `${feasibility12kw.capacityFactorPct}%`],
      ['Chain Efficiency (Mech × Gen × PE)', `${(feasibility4kw.chainEfficiency * 100).toFixed(1)}%`, `${(feasibility12kw.chainEfficiency * 100).toFixed(1)}%`],
    ],
    theme: 'grid',
    headStyles: { fillColor: [37, 99, 235] },
    styles: { fontSize: 8.5 },
  });

  // 2. Rajapalayam Wind Resource & Structural Summary
  const afterTable1 = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  autoTable(doc, {
    startY: afterTable1,
    head: [['Wind Resource & Preliminary Structural Metric', 'Value', 'Provenance / Note']],
    body: [
      ['Dataset Period & Availability', `${windSummary.quality.validRows} rows (${windSummary.quality.dataAvailabilityPct}%)`, windSummary.provenance.toUpperCase()],
      ['Mean Wind @ Target Height', `${windSummary.meanSpeedAtTargetMs} m/s (k=${windSummary.weibullK}, c=${windSummary.weibullC})`, `Extrapolated (alpha=${site.windShearAlpha})`],
      ['Dominant Wind Direction', `${windSummary.dominantDirection} (${windSummary.dominantDirectionDeg.toFixed(0)}°)`, 'Computed from active dataset'],
      ['Shaft Torsional Shear (16T/πd³)', `${structural.shaftTorsionalShearMpa} MPa`, 'Preliminary estimate'],
      ['Shaft Combined Von Mises & Min SF', `${structural.shaftVonMisesMpa} MPa (SF = ${structural.minSafetyFactor})`, structural.materialName],
      ['Preliminary Foundation Pad', `${structural.foundationWidthM}×${structural.foundationWidthM}×${structural.foundationDepthM} m (${structural.concreteVolumeM3} m³)`, `Bearing ${structural.soilBearingPressureKpa} kPa`],
      ['Electrical / Hybrid Snapshot', `Wind ${circuit.windPowerW} W + Solar ${circuit.solarPowerW} W`, `DC Bus ${circuit.dcBusVoltageV} V · Gen ${circuit.generatorFrequencyHz} Hz`],
    ],
    theme: 'striped',
    headStyles: { fillColor: [124, 58, 237] },
    styles: { fontSize: 8.5 },
  });

  // 3. 12-Month Next-Year Forecast Page
  doc.addPage();
  doc.setFontSize(13);
  doc.setTextColor(30, 58, 138);
  doc.text(`Provisional ${forecast.targetYear} Monthly Forecast (${forecast.sourceProvenance.toUpperCase()})`, 14, 16);
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Selected Model: ${forecast.selectedMethod.methodName} (RMSE=${forecast.selectedMethod.rmseMs} m/s, MAE=${forecast.selectedMethod.maeMs} m/s)`,
    14,
    22
  );
  doc.text(
    `Annual Wind Energy: P90=${forecast.annualP90Kwh} kWh | P50=${forecast.annualP50Kwh} kWh | P10=${forecast.annualP10Kwh} kWh | Solar=${forecast.annualSolarKwh} kWh`,
    14,
    27
  );

  autoTable(doc, {
    startY: 32,
    head: [['Month', 'Mean m/s', 'Dom Dir', 'Op Hrs', 'CF %', 'P90 kWh', 'P50 kWh', 'P10 kWh', 'Solar kWh']],
    body: forecast.monthlyForecast.map((m) => [
      m.monthLabel,
      m.forecastMeanWindMs,
      m.dominantDirection,
      m.operatingHours,
      m.capacityFactorPct,
      m.p90EnergyKwh,
      m.p50EnergyKwh,
      m.p10EnergyKwh,
      m.solarEnergyKwh,
    ]),
    theme: 'grid',
    headStyles: { fillColor: [37, 99, 235] },
    styles: { fontSize: 8 },
  });

  const afterForecast = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;
  autoTable(doc, {
    startY: afterForecast,
    head: [['VAWT Architecture', 'Est. Cp Max', 'Optimal TSR', 'Self-Starting']],
    body: VAWT_COMPARISON_LIST.map((v) => [
      v.name,
      v.estimatedCpMax.toFixed(2),
      `${v.optimalTsrRange[0]}–${v.optimalTsrRange[1]}`,
      v.selfStarting,
    ]),
    theme: 'striped',
    headStyles: { fillColor: [51, 65, 85] },
    styles: { fontSize: 8 },
  });

  const afterVawt = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Limitations: ${forecast.limitationNote}`, 14, afterVawt, { maxWidth: 182 });
  doc.text(`Recorded Protection/Fault Events: ${faultHistory.length}`, 14, afterVawt + 10);

  doc.save(`AEROSPIRA-Engineering-Report-${activeDesign.id}-${site.designYear}.pdf`);
}
