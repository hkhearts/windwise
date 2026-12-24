import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RefreshCw } from 'lucide-react';
import { usePlatformStore } from '../store/usePlatformStore';
import { CsvDownloadButton, PageHeader, ProvenanceBadge } from './sharedUi';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const SyntheticGeneratorPage: React.FC = () => {
  const syntheticConfig = usePlatformStore((s) => s.syntheticConfig);
  const setSyntheticConfig = usePlatformStore((s) => s.setSyntheticConfig);
  const generatedBundle = usePlatformStore((s) => s.generatedBundle);
  const regenerateSyntheticData = usePlatformStore((s) => s.regenerateSyntheticData);

  const val = generatedBundle.validation;
  const monthlyData = val.monthlyMeansMs.map((m, i) => ({ month: MONTHS[i], meanMs: m }));

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <PageHeader
        title="Synthetic Wind Data Generator & Statistical Validator"
        subtitle="Chronological AR(1) autocorrelated Weibull-copula + seasonal + 16-sector Markov directional generator anchored to location reference characteristics."
        badge={<ProvenanceBadge kind="SYNTHETIC" />}
        actions={
          <button
            onClick={() => void regenerateSyntheticData()}
            className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Regenerate Dataset (Seed {syntheticConfig.seed})
          </button>
        }
      />

      {/* Config Panel */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
        <label>
          <span className="text-slate-600">Weibull k</span>
          <input
            type="number"
            step="0.05"
            value={syntheticConfig.weibullK}
            onChange={(e) => setSyntheticConfig({ weibullK: Number(e.target.value) || 2.08 })}
            className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300 font-mono"
          />
        </label>
        <label>
          <span className="text-slate-600">Weibull c (m/s)</span>
          <input
            type="number"
            step="0.1"
            value={syntheticConfig.weibullC}
            onChange={(e) => setSyntheticConfig({ weibullC: Number(e.target.value) || 4.6 })}
            className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300 font-mono"
          />
        </label>
        <label>
          <span className="text-slate-600">AR(1) Correlation ρ</span>
          <input
            type="number"
            step="0.02"
            min="0"
            max="0.96"
            value={syntheticConfig.autocorrelationRho}
            onChange={(e) =>
              setSyntheticConfig({ autocorrelationRho: Number(e.target.value) || 0.84 })
            }
            className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300 font-mono"
          />
        </label>
        <label>
          <span className="text-slate-600">Dir Persistence</span>
          <input
            type="number"
            step="0.02"
            min="0"
            max="0.95"
            value={syntheticConfig.directionalPersistence}
            onChange={(e) =>
              setSyntheticConfig({ directionalPersistence: Number(e.target.value) || 0.82 })
            }
            className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300 font-mono"
          />
        </label>
        <label>
          <span className="text-slate-600">Gust Stress Events</span>
          <input
            type="number"
            value={syntheticConfig.extremeStressEventsCount}
            onChange={(e) =>
              setSyntheticConfig({ extremeStressEventsCount: Number(e.target.value) || 6 })
            }
            className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300 font-mono"
          />
        </label>
        <label>
          <span className="text-slate-600">Random Seed</span>
          <input
            type="number"
            value={syntheticConfig.seed}
            onChange={(e) => setSyntheticConfig({ seed: Number(e.target.value) || 2027 })}
            className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300 font-mono"
          />
        </label>
      </div>

      {/* Downloadable 6 CSV Deliverables */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5">
        <div className="text-xs font-bold text-slate-900 mb-2">
          Export Research CSV Deliverables (Preserving Metadata & Data Provenance)
        </div>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(generatedBundle.csvFiles) as Array<keyof typeof generatedBundle.csvFiles>).map(
            (fname) => (
              <CsvDownloadButton
                key={fname}
                label={fname}
                filename={fname}
                content={generatedBundle.csvFiles[fname]}
              />
            )
          )}
        </div>
      </div>

      {/* Validation Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 mb-5">
        {[
          ['Generated Points', `${val.sampleCount}`],
          ['Mean / Median', `${val.meanMs} / ${val.medianMs} m/s`],
          ['P90 / P99 / Max', `${val.p90Ms} / ${val.p99Ms} / ${val.maxMs}`],
          ['Fitted Weibull k / c', `${val.estimatedWeibullK} / ${val.estimatedWeibullC}`],
          ['Lag-1 / Lag-6 Autocorr', `${val.lag1Autocorr} / ${val.lag6Autocorr}`],
          ['Low <2.2 / High ≥10', `${val.lowWindFreqPct}% / ${val.highWindFreqPct}%`],
        ].map(([k, v]) => (
          <div key={k} className="bg-white rounded-xl border border-slate-200 p-3">
            <div className="text-[11px] text-slate-500">{k}</div>
            <div className="text-sm font-bold text-slate-900 font-mono mt-1">{v}</div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <h3 className="text-xs font-bold text-slate-900 mb-2">Monthly Mean Wind Distribution (m/s)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="meanMs" name="Mean Speed (m/s)" fill="#2563eb" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <h3 className="text-xs font-bold text-slate-900 mb-2">
            16-Sector Directional Frequency Rose (%)
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={val.directionalFreqPct}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="sector" tick={{ fontSize: 9 }} />
                <YAxis tick={{ fontSize: 10 }} unit="%" />
                <Tooltip />
                <Bar dataKey="pct" name="Frequency (%)" fill="#7c3aed" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
