import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, AlertTriangle, CheckSquare, FileDown, ShieldAlert, TrendingUp, Upload } from 'lucide-react';
import { useEngineeringStore } from '../../store/useEngineeringStore';
import { useSimulationStore } from '../../store/useSimulationStore';
import {
  mapAndValidateWindRows,
  parseWindFileBuffer,
  type ColumnMapping,
  type RawTableParseResult,
} from '../../engineering/windResource';
import { evaluateDesignFeasibility } from '../../engineering/feasibilityAndPower';
import { evaluateStructuralEngineering } from '../../engineering/structural';
import { simulateHybridCircuit } from '../../engineering/electricalAndHybrid';
import {
  buildSensorSnapshot,
  ENGINEERING_STANDARDS_REFERENCE,
  evaluateTurbineStateMachine,
  exportEngineeringReportPdf,
} from '../../engineering/operationsAndReports';
import type { EngineeringSectionId, InstallationChecklistItem } from '../../engineering/types';
import { ProvenanceBadge } from './SectionOverviewAndResource';

export const SectionAnalyticsAndReports: React.FC<{ section: EngineeringSectionId }> = ({ section }) => {
  const site = useEngineeringStore((s) => s.site);
  const designs = useEngineeringStore((s) => s.designs);
  const activeDesignId = useEngineeringStore((s) => s.activeDesignId);
  const windRecords = useEngineeringStore((s) => s.windRecords);
  const datasetQuality = useEngineeringStore((s) => s.datasetQuality);
  const datasetName = useEngineeringStore((s) => s.datasetName);
  const windSummary = useEngineeringStore((s) => s.windSummary);
  const forecast = useEngineeringStore((s) => s.forecastResult);
  const useLongTermReference = useEngineeringStore((s) => s.useLongTermReference);
  const structuralInputs = useEngineeringStore((s) => s.structuralInputs);
  const hybridMode = useEngineeringStore((s) => s.hybridMode);
  const solarIrradianceFactor = useEngineeringStore((s) => s.solarIrradianceFactor);
  const loadDemandW = useEngineeringStore((s) => s.loadDemandW);
  const gridConnected = useEngineeringStore((s) => s.gridConnected);
  const emergencyStop = useEngineeringStore((s) => s.emergencyStop);
  const circuitSwitches = useEngineeringStore((s) => s.circuitSwitches);
  const sensorMode = useEngineeringStore((s) => s.sensorMode);
  const faultHistory = useEngineeringStore((s) => s.faultHistory);
  const checklist = useEngineeringStore((s) => s.checklist);

  const loadDataset = useEngineeringStore((s) => s.loadDataset);
  const restoreSyntheticDataset = useEngineeringStore((s) => s.restoreSyntheticDataset);
  const setUseLongTermReference = useEngineeringStore((s) => s.setUseLongTermReference);
  const setSensorMode = useEngineeringStore((s) => s.setSensorMode);
  const setEmergencyStop = useEngineeringStore((s) => s.setEmergencyStop);
  const acknowledgeFaults = useEngineeringStore((s) => s.acknowledgeFaults);
  const updateChecklistStatus = useEngineeringStore((s) => s.updateChecklistStatus);

  const liveWind = useSimulationStore((s) => s.wind);
  const liveTel = useSimulationStore((s) => s.telemetry);
  const liveAtmo = useSimulationStore((s) => s.atmosphere);

  const [pendingParse, setPendingParse] = useState<RawTableParseResult | null>(null);
  const [pendingFilename, setPendingFilename] = useState('');
  const [colMapping, setColMapping] = useState<ColumnMapping | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const activeDesign = designs[activeDesignId];

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseWindFileBuffer(buf);
      setPendingParse(parsed);
      setPendingFilename(file.name);
      setColMapping(parsed.suggestedMapping);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to parse file.');
    }
  };

  const handleConfirmMapping = () => {
    if (!pendingParse || !colMapping) return;
    const { records, quality } = mapAndValidateWindRows(pendingParse.rows, colMapping, 'measured');
    if (records.length === 0) {
      setUploadError('No valid wind observation rows matched the selected column mapping.');
      return;
    }
    loadDataset(records, quality, pendingFilename || 'Uploaded Site Dataset');
    setPendingParse(null);
  };

  const circuit = useMemo(
    () =>
      simulateHybridCircuit({
        design: activeDesign,
        hybridMode,
        windElecInputW: liveTel.electricalOutputPowerW,
        rotorRpm: liveTel.rpm,
        solarIrradianceFactor,
        loadDemandW,
        batterySocPct: liveTel.batterySocPct,
        gridConnected,
        emergencyStop,
        switches: circuitSwitches,
        generatorTempC: liveTel.generatorTempC,
        batteryTempC: liveTel.ambientTempC + 6,
      }),
    [activeDesign, hybridMode, liveTel, solarIrradianceFactor, loadDemandW, gridConnected, emergencyStop, circuitSwitches]
  );

  const opState = evaluateTurbineStateMachine({
    windSpeedMs: liveWind.speedMs,
    rotorRpm: liveTel.rpm,
    design: activeDesign,
    circuit,
    emergencyStop,
    hasCriticalFault: circuit.alerts.some((a) => a.severity === 'critical'),
  });

  if (section === 'historical_data') {
    return (
      <div className="space-y-4 text-xs">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-slate-800 flex items-center gap-2">
              <Upload className="w-4 h-4 text-blue-600" />
              Historical Wind-Resource Pipeline ({datasetName})
            </div>
            <div className="text-[11px] text-slate-500">
              Supports 8,760 hourly or 52,560 10-minute CSV / Excel (.xlsx/.xls) datasets with column mapping & quality audit.
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ProvenanceBadge label={datasetQuality.sourceLabel} />
            <label className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium cursor-pointer">
              Upload CSV / Excel
              <input type="file" accept=".csv,.xlsx,.xls" onChange={handleFileUpload} className="hidden" />
            </label>
            {datasetQuality.sourceLabel !== 'synthetic' && (
              <button onClick={restoreSyntheticDataset} className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 cursor-pointer">
                Use Synthetic Demo
              </button>
            )}
          </div>
        </div>

        {uploadError && (
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 text-rose-700">{uploadError}</div>
        )}

        {pendingParse && colMapping && (
          <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 space-y-2.5">
            <div className="font-semibold text-slate-900">Map Columns for "{pendingFilename}" ({pendingParse.rows.length} rows)</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                ['timestampCol', 'Timestamp *'],
                ['windSpeedCol', 'Wind Speed *'],
                ['windDirectionCol', 'Wind Direction'],
                ['temperatureCol', 'Temperature'],
              ].map(([field, lbl]) => (
                <div key={field}>
                  <label className="text-[10px] text-slate-600 block">{lbl}</label>
                  <select
                    value={(colMapping[field as keyof ColumnMapping] as string) ?? ''}
                    onChange={(e) => setColMapping({ ...colMapping, [field]: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded px-1.5 py-1"
                  >
                    <option value="">-- Select --</option>
                    {pendingParse.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </div>
              ))}
              <div>
                <label className="text-[10px] text-slate-600 block">Speed Unit</label>
                <select value={colMapping.speedUnit} onChange={(e) => setColMapping({ ...colMapping, speedUnit: e.target.value as ColumnMapping['speedUnit'] })} className="w-full bg-white border border-slate-200 rounded px-1.5 py-1">
                  <option value="ms">m/s</option>
                  <option value="kmh">km/h</option>
                  <option value="mph">mph</option>
                  <option value="knots">knots</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] text-slate-600 block">Sensor Height (m)</label>
                <input type="number" value={colMapping.measurementHeightM} onChange={(e) => setColMapping({ ...colMapping, measurementHeightM: Number(e.target.value) || 10 })} className="w-full bg-white border border-slate-200 rounded px-1.5 py-1 font-mono" />
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={handleConfirmMapping} className="px-3 py-1 rounded-lg bg-blue-600 text-white font-medium cursor-pointer">
                Validate & Load Dataset
              </button>
              <button onClick={() => setPendingParse(null)} className="px-3 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 cursor-pointer">
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Data Quality Report */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 font-mono">
          {[
            ['Valid Records', `${datasetQuality.validRows} / ${datasetQuality.totalRows}`],
            ['Availability', `${datasetQuality.dataAvailabilityPct}%`],
            ['Missing / Invalid', `${datasetQuality.missingDataPct}% (${datasetQuality.missingTimestamps} ts)`],
            ['Duplicates', `${datasetQuality.duplicateRecords}`],
            ['Sampling Interval', `${datasetQuality.samplingIntervalMinutes} min`],
          ].map(([k, v]) => (
            <div key={k} className="bg-white border border-slate-200 rounded-xl p-2.5">
              <div className="text-[10px] font-sans text-slate-500">{k}</div>
              <div className="font-bold text-slate-900 mt-0.5">{v}</div>
            </div>
          ))}
        </div>

        {datasetQuality.warnings.map((w, i) => (
          <div key={i} className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 text-[11px] text-amber-800">{w}</div>
        ))}

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 h-56 flex flex-col">
          <div className="text-xs font-semibold text-slate-800 mb-1">
            Monthly Wind Energy Potential ({activeDesignId.toUpperCase()} vs Solar Hybrid — {datasetQuality.sourceLabel.toUpperCase()})
          </div>
          <div className="flex-1 min-h-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={windSummary.monthlyStats}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="monthLabel" fontSize={10} />
                <YAxis fontSize={10} tickFormatter={(v) => `${v} kWh`} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '10px' }} />
                <Bar dataKey={activeDesignId === '4kw' ? 'energyKwh4kw' : 'energyKwh12kw'} name="Wind Energy (kWh)" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="solarKwh" name="Solar Hybrid (kWh)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'predictive_forecast') {
    return (
      <div className="space-y-4 text-xs">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-slate-800 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-purple-600" />
              Next-Year 12-Month Predictive Analytics ({forecast.targetYear})
            </div>
            <div className="text-[11px] text-slate-500">
              Chronological validation (zero shuffling) · Selected: <strong>{forecast.selectedMethod.methodName}</strong>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
              <input type="checkbox" checked={useLongTermReference} onChange={(e) => setUseLongTermReference(e.target.checked)} className="accent-purple-600" />
              <span>Blend Regional Reference</span>
            </label>
            <ProvenanceBadge label={forecast.sourceProvenance} />
          </div>
        </div>

        <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-[11px] text-amber-900">
          {forecast.limitationNote}
        </div>

        {/* Chronological Validation Metrics Comparison */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <table className="w-full text-left font-mono text-[11px]">
            <thead className="bg-slate-50 border-b border-slate-200 font-sans text-slate-600">
              <tr>
                <th className="py-1.5 px-3">Forecasting Method (Chronological Test)</th>
                <th className="px-2">MAE (m/s)</th>
                <th className="px-2">RMSE (m/s)</th>
                <th className="px-2">Bias</th>
                <th className="px-2">PI Coverage</th>
                <th className="px-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {forecast.methodComparisons.map((m) => (
                <tr key={m.methodId} className={m.selectedBest ? 'bg-blue-50/50 font-semibold' : ''}>
                  <td className="py-1.5 px-3 font-sans">{m.methodName}</td>
                  <td className="px-2">{m.maeMs}</td>
                  <td className="px-2">{m.rmseMs}</td>
                  <td className="px-2">{m.biasMs}</td>
                  <td className="px-2">{m.coveragePct}%</td>
                  <td className="px-2 font-sans">{m.selectedBest ? <span className="text-blue-700">Selected Best</span> : 'Evaluated'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* P90 / P50 / P10 Monthly Energy Chart */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3 h-56 flex flex-col">
            <div className="font-semibold text-slate-800 mb-1">
              {forecast.targetYear} Monthly Wind Forecast & Uncertainty Band (m/s)
            </div>
            <div className="flex-1 min-h-0">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={forecast.monthlyForecast}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="monthLabel" fontSize={9} />
                  <YAxis fontSize={9} />
                  <Tooltip />
                  <Area type="monotone" dataKey="windUpperMs" name="Upper 80% PI" stroke="#93c5fd" fill="#dbeafe" />
                  <Area type="monotone" dataKey="windLowerMs" name="Lower 80% PI" stroke="#93c5fd" fill="#ffffff" />
                  <Line type="monotone" dataKey="forecastMeanWindMs" name="Forecast Mean (m/s)" stroke="#2563eb" strokeWidth={2} dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3 h-56 flex flex-col">
            <div className="font-semibold text-slate-800 mb-1">
              {forecast.targetYear} Monthly Energy: P90 (Conservative), P50, P10 & Solar (kWh)
            </div>
            <div className="flex-1 min-h-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={forecast.monthlyForecast}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="monthLabel" fontSize={9} />
                  <YAxis fontSize={9} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '9px' }} />
                  <Bar dataKey="p90EnergyKwh" name="P90 Cons." fill="#94a3b8" />
                  <Bar dataKey="p50EnergyKwh" name="P50 Wind" fill="#2563eb" />
                  <Bar dataKey="p10EnergyKwh" name="P10 Fav." fill="#7c3aed" />
                  <Bar dataKey="solarEnergyKwh" name="Solar" fill="#f59e0b" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'performance_monitoring') {
    const structural = evaluateStructuralEngineering(activeDesign, structuralInputs, liveTel.airDensityKgM3);
    const sensors = buildSensorSnapshot({
      mode: sensorMode,
      windSpeedMs: liveWind.speedMs,
      windDirDeg: liveWind.directionDeg,
      tempC: liveAtmo.temperatureC,
      humidityPct: 62,
      pressureHpa: liveAtmo.pressurePa / 100,
      rotorRpm: liveTel.rpm,
      genVoltageV: liveTel.voltageV,
      genCurrentA: circuit.generatorCurrentA,
      dcBusV: circuit.dcBusVoltageV,
      battV: activeDesign.batteryVoltageV,
      battCurrentA: circuit.batteryPowerW / Math.max(12, activeDesign.batteryVoltageV),
      battTempC: liveAtmo.temperatureC + 6,
      bearingTempC: liveTel.bearingTempC,
      powerW: circuit.loadServedW,
      stressMpa: structural.shaftVonMisesMpa,
    });

    return (
      <div className="space-y-4 text-xs">
        <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-slate-800">
            <Activity className="w-4 h-4 text-blue-600" />
            16-Channel Sensor Architecture & Predictive Maintenance Monitor
          </div>
          <div className="flex gap-1.5">
            {(['simulated', 'hardware'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setSensorMode(m)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium capitalize cursor-pointer ${
                  sensorMode === m ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {m} Mode
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
          {sensors.map((s) => (
            <div key={s.id} className="bg-white border border-slate-200 rounded-xl p-2.5">
              <div className="flex justify-between items-center text-[10px] font-sans">
                <span className="text-slate-500 truncate">{s.name}</span>
                <span className={`px-1 rounded uppercase text-[9px] ${s.status === 'warning' ? 'bg-amber-100 text-amber-800' : 'bg-blue-50 text-blue-700'}`}>
                  {s.sourceMode}
                </span>
              </div>
              <div className="text-sm font-bold text-slate-900 mt-1">{s.value} <span className="text-[10px] font-normal text-slate-500">{s.unit}</span></div>
            </div>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1.5 text-[11px] text-slate-600">
          <div className="font-semibold text-slate-800">Threshold-Based Predictive Maintenance (No Unvalidated RUL Claims)</div>
          <div>• Bearing Temp: {liveTel.bearingTempC.toFixed(1)} °C (Alert &gt; 65 °C) · Generator Winding Temp: {liveTel.generatorTempC.toFixed(1)} °C (Alert &gt; 115 °C)</div>
          <div>• Power Coefficient Check: Live Cp {liveTel.cp.toFixed(3)} vs Nominal {activeDesign.cpNominal.toFixed(2)} · Hardware WebSocket adapter ready for ESP32/Arduino/PLC JSON frames.</div>
        </div>
      </div>
    );
  }

  if (section === 'safety_protection') {
    return (
      <div className="space-y-4 text-xs">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-slate-800">
            <ShieldAlert className="w-4 h-4 text-purple-600" />
            Turbine Control State Machine:
            <span className="px-2.5 py-0.5 rounded-full bg-blue-600 text-white font-mono uppercase text-[11px]">
              {opState.replace(/_/g, ' ')}
            </span>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setEmergencyStop(!emergencyStop)}
              className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${
                emergencyStop ? 'bg-rose-600 text-white' : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              {emergencyStop ? 'Release E-Stop' : 'Trigger E-Stop'}
            </button>
            <button onClick={acknowledgeFaults} className="px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer">
              Acknowledge Active
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="font-semibold text-slate-800 mb-2">Non-Erasable Fault & Protection Event Log ({faultHistory.length})</div>
          {faultHistory.length === 0 ? (
            <div className="text-slate-500 py-3">No protection or fault events recorded in this session.</div>
          ) : (
            <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 font-mono text-[10px]">
              {faultHistory.map((f, idx) => (
                <div key={`${f.id}_${idx}`} className="py-1.5 flex items-center justify-between gap-2">
                  <span className="text-rose-700 font-semibold">[{f.code}] {f.component}</span>
                  <span className="text-slate-700 font-sans flex-1">{f.message}</span>
                  <span className="text-slate-400">{f.acknowledged ? 'ACK' : 'ACTIVE'}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 font-semibold text-slate-800">
            Applicable Standards & Compliance Reference (Preliminary Tool — Not Certified Approval)
          </div>
          <table className="w-full text-left text-[11px]">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr><th className="py-1.5 px-3">Standard</th><th className="px-2">Scope</th><th className="px-2">Required Review</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ENGINEERING_STANDARDS_REFERENCE.map((st) => (
                <tr key={st.standard}>
                  <td className="py-2 px-3 font-semibold text-blue-700">{st.standard}</td>
                  <td className="px-2 text-slate-700">{st.scope}</td>
                  <td className="px-2 text-slate-600">{st.checks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Section 15: Engineering Reports & 18-Stage Installation Checklist
  const f4 = evaluateDesignFeasibility(designs['4kw'], site, windRecords, liveWind.speedMs, liveTel.airDensityKgM3);
  const f12 = evaluateDesignFeasibility(designs['12kw'], site, windRecords, liveWind.speedMs, liveTel.airDensityKgM3);
  const structural = evaluateStructuralEngineering(activeDesign, structuralInputs, liveTel.airDensityKgM3);

  return (
    <div className="space-y-4 text-xs">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-slate-900 flex items-center gap-2">
            <FileDown className="w-4 h-4 text-blue-600" />
            Complete Engineering Report & PDF Export
          </div>
          <div className="text-[11px] text-slate-500">
            Exports site basis, Rajapalayam wind summary, 4 kW vs 12 kW feasibility, VAWT architectures, structural checks, electrical hybrid snapshot, and 12-month forecast.
          </div>
        </div>
        <button
          onClick={() =>
            exportEngineeringReportPdf({
              site,
              activeDesign,
              feasibility4kw: f4,
              feasibility12kw: f12,
              structural,
              windSummary,
              forecast,
              circuit,
              faultHistory,
            })
          }
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 text-white font-semibold flex items-center gap-2 shadow-sm cursor-pointer"
        >
          <FileDown className="w-4 h-4" />
          Export Engineering PDF
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
        <div className="font-semibold text-slate-800 flex items-center gap-2">
          <CheckSquare className="w-4 h-4 text-purple-600" />
          18-Stage Installation & Erection Planning Checklist
        </div>
        <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
          {checklist.map((item) => (
            <div key={item.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex-1 min-w-[220px]">
                <div className="font-medium text-slate-800">
                  {item.stageNumber}. {item.title}
                </div>
                <div className="text-[10px] text-slate-500">{item.requirementNote}</div>
              </div>
              <select
                value={item.status}
                onChange={(e) => updateChecklistStatus(item.id, e.target.value as InstallationChecklistItem['status'])}
                className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-medium"
              >
                <option value="pending">Pending</option>
                <option value="in_progress">In Progress</option>
                <option value="needs_inspection">Needs Inspection</option>
                <option value="completed">Completed</option>
              </select>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-[11px] text-amber-900 flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
        <span>Fabrication-ready drawings and final protection settings are withheld until site geotechnical & certified electrical inputs are confirmed.</span>
      </div>
    </div>
  );
};
