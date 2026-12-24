import React, { useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, CheckCircle2, Play, TrainFront, Upload } from 'lucide-react';
import type { TrainPresetType } from '../core/trainAirflowEngine';
import { usePlatformStore } from '../store/usePlatformStore';
import { CsvDownloadButton, PageHeader, ProvenanceBadge } from './sharedUi';

export const RailwayAirflowPage: React.FC = () => {
  const trainConfig = usePlatformStore((s) => s.trainConfig);
  const setTrainConfig = usePlatformStore((s) => s.setTrainConfig);
  const importedCfdPoints = usePlatformStore((s) => s.importedCfdPoints);
  const importOpenFoamCsv = usePlatformStore((s) => s.importOpenFoamCsv);
  const clearImportedCfd = usePlatformStore((s) => s.clearImportedCfd);
  const lastTrainEvent = usePlatformStore((s) => s.lastTrainEvent);
  const runTrainAirflowSimulation = usePlatformStore((s) => s.runTrainAirflowSimulation);
  const setPlayback = usePlatformStore((s) => s.setPlayback);
  const setActivePage = usePlatformStore((s) => s.setActivePage);

  const [cfdNote, setCfdNote] = useState('');

  const handleOpenFoamUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = importOpenFoamCsv(text);
    setCfdNote(
      res.ok
        ? `Imported ${res.count} transient OpenFOAM points from ${file.name}. Click Run Simulation to drive rotor.`
        : 'Invalid CSV: expected columns time_s, u_ms, v_ms, w_ms, pressure_pa[, k]'
    );
  };

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <PageHeader
        title="Railway Airflow Energy Harvesting Research"
        subtitle="Protected trackside Archimedean turbine study driven by high-frequency (Δt = 0.05 s) transient train slipstream & bow pressure pulses or imported OpenFOAM CFD probes."
        badge={
          <ProvenanceBadge
            kind={
              lastTrainEvent.simulationMethod === 'openfoam_cfd_import'
                ? 'OPENFOAM_CFD'
                : 'ANALYTICAL_PRELIMINARY'
            }
          />
        }
        actions={
          <div className="flex items-center gap-2">
            <button
              onClick={() => void runTrainAirflowSimulation()}
              className="px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <TrainFront className="w-3.5 h-3.5" />
              Run Transient Passage Simulation
            </button>
            <button
              onClick={() => {
                setPlayback({ source: 'train_event', isPlaying: true, cursorIndex: 0 });
                setActivePage('digital_twin');
              }}
              className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Animate in 3D Twin
            </button>
          </div>
        }
      />

      {/* Safety Envelope Banner */}
      <div
        className={`mb-5 px-4 py-3 rounded-xl border flex items-center gap-3 text-xs ${
          lastTrainEvent.safetyCheck.status === 'SAFE_PROTECTED_TRACKSIDE'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
            : 'bg-rose-50 border-rose-300 text-rose-900 font-semibold'
        }`}
      >
        {lastTrainEvent.safetyCheck.status === 'SAFE_PROTECTED_TRACKSIDE' ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
        ) : (
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
        )}
        <span>{lastTrainEvent.safetyCheck.note}</span>
      </div>

      {/* Train Configuration */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
        <label className="col-span-2 sm:col-span-1">
          <span className="text-slate-600">Train Class</span>
          <select
            value={trainConfig.trainType}
            onChange={(e) => setTrainConfig({ trainType: e.target.value as TrainPresetType })}
            className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300"
          >
            <option value="vande_bharat_express">Vande Bharat Express</option>
            <option value="superfast_passenger">Superfast Passenger</option>
            <option value="heavy_freight">Heavy Freight</option>
          </select>
        </label>
        <label>
          <span className="text-slate-600">Speed (km/h)</span>
          <input
            type="number"
            value={trainConfig.trainSpeedKmh}
            onChange={(e) => setTrainConfig({ trainSpeedKmh: Number(e.target.value) || 110 })}
            className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300 font-mono"
          />
        </label>
        <label>
          <span className="text-slate-600">Train Length (m)</span>
          <input
            type="number"
            value={trainConfig.trainLengthM}
            onChange={(e) => setTrainConfig({ trainLengthM: Number(e.target.value) || 350 })}
            className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300 font-mono"
          />
        </label>
        <label>
          <span className="text-slate-600">Clearance Dist (m)</span>
          <input
            type="number"
            step="0.2"
            value={trainConfig.trackClearanceM}
            onChange={(e) => setTrainConfig({ trackClearanceM: Number(e.target.value) || 4.2 })}
            className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300 font-mono"
          />
        </label>
        <label>
          <span className="text-slate-600">Blockage Factor</span>
          <input
            type="number"
            step="0.05"
            value={trainConfig.blockageFactor}
            onChange={(e) => setTrainConfig({ blockageFactor: Number(e.target.value) || 1.12 })}
            className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300 font-mono"
          />
        </label>
        <label>
          <span className="text-slate-600">Ambient Wind (m/s)</span>
          <input
            type="number"
            step="0.2"
            value={trainConfig.ambientWindMs}
            onChange={(e) => setTrainConfig({ ambientWindMs: Number(e.target.value) || 0 })}
            className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300 font-mono"
          />
        </label>
        <label>
          <span className="text-slate-600">Trains / Day</span>
          <input
            type="number"
            value={trainConfig.trainsPerDay}
            onChange={(e) => setTrainConfig({ trainsPerDay: Number(e.target.value) || 28 })}
            className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300 font-mono"
          />
        </label>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-5">
        {[
          ['Peak Slipstream', `${lastTrainEvent.peakAirflowMs.toFixed(2)} m/s`],
          ['Peak Head Pressure', `${lastTrainEvent.peakPressurePa.toFixed(1)} Pa`],
          ['Peak Rotor RPM', `${lastTrainEvent.peakRotorRpm.toFixed(1)} RPM`],
          ['Peak Electrical Power', `${lastTrainEvent.peakElectricalPowerW.toFixed(1)} W`],
          ['Energy / Passage E_pass', `${lastTrainEvent.energyPerPassageWh.toFixed(3)} Wh`],
          ['Daily / Annual', `${lastTrainEvent.dailyEnergyKwh.toFixed(3)} kWh/d`],
        ].map(([k, v]) => (
          <div key={k} className="bg-white rounded-xl border border-slate-200 p-3">
            <div className="text-[11px] text-slate-500">{k}</div>
            <div className="text-sm font-bold text-slate-900 font-mono mt-1">{v}</div>
          </div>
        ))}
      </div>

      {/* OpenFOAM Importer & 7 CSV Downloads */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-xs font-semibold text-slate-800 flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Import OpenFOAM CFD Probe CSV
            <input type="file" accept=".csv,.txt" onChange={handleOpenFoamUpload} className="hidden" />
          </label>
          {importedCfdPoints.length > 0 && (
            <button
              onClick={clearImportedCfd}
              className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-medium cursor-pointer"
            >
              Clear Imported CFD ({importedCfdPoints.length} pts)
            </button>
          )}
          {cfdNote && <span className="text-xs text-slate-600">{cfdNote}</span>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(lastTrainEvent.csvExports) as Array<keyof typeof lastTrainEvent.csvExports>).map(
            (fname) => (
              <CsvDownloadButton
                key={fname}
                label={fname}
                filename={fname}
                content={lastTrainEvent.csvExports[fname]}
              />
            )
          )}
        </div>
      </div>

      {/* Transient Waveforms */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <h3 className="text-xs font-bold text-slate-900 mb-2">
            Transient Effective Airflow (m/s) & Head/Tail Pressure Wave (Pa)
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={lastTrainEvent.samples}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="timeS" tick={{ fontSize: 10 }} unit="s" />
                <YAxis yAxisId="left" tick={{ fontSize: 10 }} unit=" m/s" />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10 }} unit=" Pa" />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line yAxisId="left" type="monotone" dataKey="effectiveWindMs" name="Airflow (m/s)" stroke="#2563eb" dot={false} strokeWidth={1.8} />
                <Line yAxisId="right" type="monotone" dataKey="pressurePulsePa" name="Pressure (Pa)" stroke="#dc2626" dot={false} strokeWidth={1.4} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <h3 className="text-xs font-bold text-slate-900 mb-2">
            Rotor RPM & Electrical Power Output (W) During Train Passage
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={lastTrainEvent.samples}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="timeS" tick={{ fontSize: 10 }} unit="s" />
                <YAxis yAxisId="left" tick={{ fontSize: 10 }} />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10 }} unit="W" />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line yAxisId="left" type="monotone" dataKey="rotorRpm" name="Rotor RPM" stroke="#7c3aed" dot={false} strokeWidth={1.7} />
                <Line yAxisId="right" type="monotone" dataKey="electricalPowerW" name="Elec Power (W)" stroke="#059669" dot={false} strokeWidth={1.8} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
