import React, { useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BrainCircuit, Download, Upload } from 'lucide-react';
import type { ModelAArchitecture } from '../core/aiLab';
import { usePlatformStore } from '../store/usePlatformStore';
import { downloadTextFile, PageHeader, ProvenanceBadge } from './sharedUi';

export const AITrainingLabPage: React.FC = () => {
  const trainedModels = usePlatformStore((s) => s.trainedModels);
  const aiBusy = usePlatformStore((s) => s.aiBusy);
  const trainModelA = usePlatformStore((s) => s.trainModelA);
  const trainModelB = usePlatformStore((s) => s.trainModelB);
  const trainModelC = usePlatformStore((s) => s.trainModelC);
  const importModelArtifactJson = usePlatformStore((s) => s.importModelArtifactJson);
  const nasaRecords = usePlatformStore((s) => s.nasaRecords);

  const [selectedId, setSelectedId] = useState<string>('');
  const [importStatus, setImportStatus] = useState<string>('');

  const activeModel = trainedModels.find((m) => m.id === selectedId) ?? trainedModels[0] ?? null;

  const handleImportModel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = importModelArtifactJson(text);
    setImportStatus(res.message);
  };

  const runModelA = async (arch: ModelAArchitecture) => {
    const m = await trainModelA(arch);
    setSelectedId(m.id);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <PageHeader
        title="AI Training Laboratory"
        subtitle="Chronological 70/15/15 (zero shuffle/leakage) training environment for Wind Forecasting (Model A), Turbine Performance (Model B), and Energy Prediction (Model C). Synthetic accuracy never replaces real-world safety/field proof."
        badge={<ProvenanceBadge kind={nasaRecords.length > 0 ? 'MEASURED_OR_REANALYSIS' : 'SYNTHETIC'} />}
        actions={
          <label className="px-3 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Reload Model JSON
            <input type="file" accept=".json" onChange={handleImportModel} className="hidden" />
          </label>
        }
      />

      {importStatus && (
        <div className="mb-4 px-3.5 py-2 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-800">
          {importStatus}
        </div>
      )}

      {/* Training Triggers */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-5">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <BrainCircuit className="w-4 h-4 text-blue-600" />
            Model A — Wind Forecasting
          </div>
          <p className="text-xs text-slate-600">
            Trains 1-step ahead wind forecasting over chronological features & tests on independent NASA POWER data when loaded.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(['persistence', 'seasonal', 'xgboost', 'gru'] as const).map((arch) => (
              <button
                key={arch}
                disabled={aiBusy}
                onClick={() => void runModelA(arch)}
                className="py-1.5 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold uppercase cursor-pointer"
              >
                Train {arch}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between space-y-2.5">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <BrainCircuit className="w-4 h-4 text-purple-600" />
              Model B — Turbine Performance Surrogate
            </div>
            <p className="text-xs text-slate-600 mt-1">
              Learns electrical power & efficiency mapping from physics-simulator runs across wind speed, air density, RPM & load resistance.
            </p>
          </div>
          <button
            disabled={aiBusy}
            onClick={async () => {
              const m = await trainModelB();
              setSelectedId(m.id);
            }}
            className="w-full py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold cursor-pointer"
          >
            Train Model B (GBT Surrogate)
          </button>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between space-y-2.5">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <BrainCircuit className="w-4 h-4 text-emerald-600" />
              Model C — Daily/Annual Energy Forecaster
            </div>
            <p className="text-xs text-slate-600 mt-1">
              Predicts daily energy & capacity factor with explicit empirical 95% residual intervals from hourly physics integration.
            </p>
          </div>
          <button
            disabled={aiBusy}
            onClick={async () => {
              const m = await trainModelC();
              setSelectedId(m.id);
            }}
            className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
          >
            Train Model C (Energy Forecaster)
          </button>
        </div>
      </div>

      {/* Registry & Active Inspector */}
      {!activeModel ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
          No trained models yet. Train Persistence, Seasonal, XGBoost, GRU, Model B, or Model C above to inspect chronological holdout MAE, RMSE, Bias, training curves, and uncertainty bounds.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="text-xs font-bold text-slate-900">Model Version Registry</div>
            <div className="space-y-1.5 max-h-96 overflow-y-auto">
              {trainedModels.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setSelectedId(m.id)}
                  className={`w-full text-left p-2.5 rounded-lg border text-xs cursor-pointer ${
                    m.id === activeModel.id
                      ? 'bg-blue-50 border-blue-300 text-blue-950'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <div className="font-bold">{m.architecture}</div>
                  <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                    RMSE {m.metrics.rmse} • MAE {m.metrics.mae} • R² {m.metrics.r2}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-3 space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">{activeModel.architecture}</h2>
                  <p className="text-[11px] text-slate-500 font-mono">
                    ID: {activeModel.id} • Dataset: {activeModel.datasetId} • Split: {activeModel.split.trainCount}/{activeModel.split.valCount}/{activeModel.split.testCount} (No Shuffle)
                  </p>
                </div>
                <button
                  onClick={() =>
                    downloadTextFile(
                      `${activeModel.id}.json`,
                      JSON.stringify(activeModel, null, 2),
                      'application/json'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Artifact JSON
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-3">
                {[
                  ['Test MAE', String(activeModel.metrics.mae)],
                  ['Test RMSE', String(activeModel.metrics.rmse)],
                  ['Bias', String(activeModel.metrics.bias)],
                  ['Test R²', String(activeModel.metrics.r2)],
                  ['±95% Uncert', `±${activeModel.metrics.uncertainty95Interval}`],
                ].map(([k, v]) => (
                  <div key={k} className="bg-slate-50 rounded-lg border border-slate-200 p-2.5">
                    <div className="text-[10px] text-slate-500">{k}</div>
                    <div className="text-sm font-bold font-mono text-slate-900">{v}</div>
                  </div>
                ))}
              </div>

              {activeModel.realTestMetrics && (
                <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-mono mb-2">
                  Independent Real NASA POWER Test Set — MAE: {activeModel.realTestMetrics.mae} | RMSE:{' '}
                  {activeModel.realTestMetrics.rmse} | Bias: {activeModel.realTestMetrics.bias} | R²:{' '}
                  {activeModel.realTestMetrics.r2}
                </div>
              )}

              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                {activeModel.honestyNote}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <h3 className="text-xs font-bold text-slate-900 mb-2">Training & Validation RMSE Curve</h3>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={activeModel.trainingHistory}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="epoch" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Line type="monotone" dataKey="trainLoss" name="Train RMSE" stroke="#2563eb" dot={false} />
                      <Line type="monotone" dataKey="valLoss" name="Val RMSE" stroke="#7c3aed" dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <h3 className="text-xs font-bold text-slate-900 mb-2">Holdout Prediction vs Actual + 95% Interval</h3>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={activeModel.testPreview}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="timestamp" tick={{ fontSize: 9 }} minTickGap={22} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Area type="monotone" dataKey="upper95" stroke="none" fill="#dbeafe" fillOpacity={0.65} name="Upper 95%" />
                      <Area type="monotone" dataKey="actual" stroke="#0f172a" fill="none" strokeWidth={1.6} name="Actual" />
                      <Area type="monotone" dataKey="predicted" stroke="#2563eb" fill="none" strokeWidth={1.6} name="Predicted" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
