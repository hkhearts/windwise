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
import { CloudDownload, ExternalLink, Upload } from 'lucide-react';
import { usePlatformStore } from '../store/usePlatformStore';
import { PageHeader, ProvenanceBadge } from './sharedUi';

export const WindDataLabPage: React.FC = () => {
  const activeLocation = usePlatformStore((s) => s.activeLocation);
  const nasaStatus = usePlatformStore((s) => s.nasaStatus);
  const nasaMessage = usePlatformStore((s) => s.nasaMessage);
  const nasaRecords = usePlatformStore((s) => s.nasaRecords);
  const nasaSummary = usePlatformStore((s) => s.nasaSummary);

  const era5Status = usePlatformStore((s) => s.era5Status);
  const era5Message = usePlatformStore((s) => s.era5Message);
  const era5Records = usePlatformStore((s) => s.era5Records);
  const era5Summary = usePlatformStore((s) => s.era5Summary);

  const niweSummary = usePlatformStore((s) => s.niweSummary);
  const processingConfig = usePlatformStore((s) => s.processingConfig);
  const setProcessingConfig = usePlatformStore((s) => s.setProcessingConfig);
  const fetchNasaPowerForLocation = usePlatformStore((s) => s.fetchNasaPowerForLocation);
  const fetchEra5ForLocation = usePlatformStore((s) => s.fetchEra5ForLocation);
  const ingestNiweOrSiteCsv = usePlatformStore((s) => s.ingestNiweOrSiteCsv);

  const [startDate, setStartDate] = useState('2025-01-01');
  const [endDate, setEndDate] = useState('2025-01-31');
  const [niweHeightM, setNiweHeightM] = useState(50);

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return;
    const headers = lines[0].toLowerCase().split(',').map((h) => h.trim());
    const idxTs = headers.findIndex((h) => h.includes('time') || h.includes('date'));
    const idxWs = headers.findIndex((h) => h.includes('speed') || h === 'ws');
    const idxWd = headers.findIndex((h) => h.includes('dir') || h === 'wd');
    const idxT = headers.findIndex((h) => h.includes('temp'));
    const idxP = headers.findIndex((h) => h.includes('press'));

    const rows: Array<{
      timestamp: string;
      windSpeedMs: number;
      windDirectionDeg: number;
      temperatureC?: number;
      pressureHpa?: number;
      refHeightM: number;
    }> = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim());
      const ws = Number(cols[idxWs >= 0 ? idxWs : 1]);
      if (!Number.isFinite(ws)) continue;
      rows.push({
        timestamp: cols[idxTs >= 0 ? idxTs : 0] || new Date(Date.now() + i * 3600_000).toISOString(),
        windSpeedMs: ws,
        windDirectionDeg: Number(cols[idxWd >= 0 ? idxWd : 2]) || 240,
        temperatureC: idxT >= 0 && Number.isFinite(Number(cols[idxT])) ? Number(cols[idxT]) : undefined,
        pressureHpa: idxP >= 0 && Number.isFinite(Number(cols[idxP])) ? Number(cols[idxP]) : undefined,
        refHeightM: niweHeightM,
      });
    }
    ingestNiweOrSiteCsv(rows, `NIWE / Site CSV (${file.name})`);
  };

  const chartData = nasaRecords.slice(0, 168).map((r, i) => ({
    time: r.timestampUtc.slice(5, 13).replace('T', ' '),
    orig: r.windSpeedOrigMs,
    heightAdj: r.windSpeedHeightAdjMs,
    siteAdj: r.windSpeedSiteAdjMs,
    era5Orig: era5Records[i]?.windSpeedOrigMs,
  }));

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <PageHeader
        title="Historical Wind Data Laboratory"
        subtitle={`Real historical meteorological connectors (NASA POWER Hourly API, Copernicus ERA5 Reanalysis, NIWE Open Data Upload) for ${activeLocation.name} (${activeLocation.latitude.toFixed(3)}°, ${activeLocation.longitude.toFixed(3)}°).`}
        badge={<ProvenanceBadge kind="MEASURED_OR_REANALYSIS" />}
      />

      {/* Query Window + Connectors */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-5">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">1. NASA POWER Hourly API</h2>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold">
              {nasaStatus.toUpperCase()}
            </span>
          </div>
          <p className="text-xs text-slate-600">{nasaMessage}</p>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <label>
              <span className="text-slate-500">Start Date</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 w-full px-2 py-1 rounded border border-slate-300 font-mono"
              />
            </label>
            <label>
              <span className="text-slate-500">End Date</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-1 w-full px-2 py-1 rounded border border-slate-300 font-mono"
              />
            </label>
          </div>
          <button
            onClick={() => void fetchNasaPowerForLocation(startDate, endDate)}
            disabled={nasaStatus === 'loading'}
            className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <CloudDownload className="w-3.5 h-3.5" />
            {nasaStatus === 'loading' ? 'Fetching NASA POWER...' : 'Fetch NASA POWER Hourly Data'}
          </button>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">2. ERA5 Reanalysis Reference</h2>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-purple-50 text-purple-700 font-semibold">
              {era5Status.toUpperCase()}
            </span>
          </div>
          <p className="text-xs text-slate-600">{era5Message}</p>
          <p className="text-[11px] text-slate-500">
            CDS portal: https://cds.climate.copernicus.eu/ (Open-Meteo ERA5 archive active without key for U/V vector verification).
          </p>
          <button
            onClick={() => void fetchEra5ForLocation(startDate, endDate)}
            disabled={era5Status === 'loading'}
            className="w-full py-2 rounded-lg bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <CloudDownload className="w-3.5 h-3.5" />
            {era5Status === 'loading' ? 'Fetching ERA5 Archive...' : 'Fetch ERA5 Hourly Reanalysis'}
          </button>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">3. NIWE Open Dataset / Site CSV</h2>
            <a
              href="https://niwe.res.in/Open_data_Set/open_wind_dataset/11/"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-blue-600 hover:underline inline-flex items-center gap-1"
            >
              NIWE Portal <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <p className="text-xs text-slate-600">
            Screening ref: ~4.08 m/s @ 50 m regional reference. Upload downloaded NIWE or mast CSV files cleanly:
          </p>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-600">Mast Ref Height (m):</span>
            <input
              type="number"
              value={niweHeightM}
              onChange={(e) => setNiweHeightM(Number(e.target.value) || 50)}
              className="w-20 px-2 py-1 rounded border border-slate-300 font-mono"
            />
          </div>
          <label className="w-full py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer border border-slate-300">
            <Upload className="w-3.5 h-3.5" />
            Upload NIWE / Site CSV
            <input type="file" accept=".csv,.txt" onChange={handleCsvUpload} className="hidden" />
          </label>
          {niweSummary && (
            <div className="text-[11px] text-emerald-700 font-mono">
              Loaded {niweSummary.validCount} rows • Mean {niweSummary.meanOrigMs.toFixed(2)} m/s @ {niweSummary.refHeightM} m
            </div>
          )}
        </div>
      </div>

      {/* Height & Site Processing Controls */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5">
        <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide mb-3">
          Wind Profile Height & Site Adjustment Pipeline (Never Overwrites Original Measurement)
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
          <label>
            <span className="text-slate-600">Target Turbine Height (m)</span>
            <input
              type="number"
              step="0.5"
              value={processingConfig.targetHeightM}
              onChange={(e) => setProcessingConfig({ targetHeightM: Number(e.target.value) || 7.62 })}
              className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-300 font-mono"
            />
          </label>
          <label>
            <span className="text-slate-600">Profile Formulation</span>
            <select
              value={processingConfig.profileModel}
              onChange={(e) =>
                setProcessingConfig({ profileModel: e.target.value as 'power_law' | 'logarithmic' })
              }
              className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300"
            >
              <option value="power_law">Power Law V(zr)(z/zr)^α</option>
              <option value="logarithmic">Logarithmic ln(z/z0)/ln(zr/z0)</option>
            </select>
          </label>
          <label>
            <span className="text-slate-600">Shear Exponent α</span>
            <input
              type="number"
              step="0.01"
              value={processingConfig.windShearAlpha}
              onChange={(e) => setProcessingConfig({ windShearAlpha: Number(e.target.value) || 0.143 })}
              className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-300 font-mono"
            />
          </label>
          <label>
            <span className="text-slate-600">Roughness z₀ (m)</span>
            <input
              type="number"
              step="0.01"
              value={processingConfig.roughnessZ0M}
              onChange={(e) => setProcessingConfig({ roughnessZ0M: Number(e.target.value) || 0.05 })}
              className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-300 font-mono"
            />
          </label>
          <label>
            <span className="text-slate-600">Site Obstruction Factor</span>
            <input
              type="number"
              step="0.05"
              value={processingConfig.siteAdjustmentFactor}
              onChange={(e) =>
                setProcessingConfig({ siteAdjustmentFactor: Number(e.target.value) || 1.0 })
              }
              className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-300 font-mono"
            />
          </label>
        </div>

        {(nasaSummary || era5Summary) && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-y border-slate-200 text-left">
                  <th className="py-2 px-2">Source</th>
                  <th className="py-2 px-2">Valid / Raw</th>
                  <th className="py-2 px-2">Ref Height</th>
                  <th className="py-2 px-2">Orig Mean</th>
                  <th className="py-2 px-2">Height-Adj ({processingConfig.targetHeightM}m)</th>
                  <th className="py-2 px-2">Site-Adj Mean</th>
                  <th className="py-2 px-2">Dominant Dir</th>
                </tr>
              </thead>
              <tbody>
                {[nasaSummary, era5Summary, niweSummary]
                  .filter((x): x is NonNullable<typeof x> => Boolean(x))
                  .map((s) => (
                    <tr key={s.datasetId} className="border-b border-slate-100 font-mono">
                      <td className="py-2 px-2 font-sans font-semibold text-slate-800">{s.sourceName}</td>
                      <td className="py-2 px-2">
                        {s.validCount} / {s.totalRawCount}
                      </td>
                      <td className="py-2 px-2">{s.refHeightM} m</td>
                      <td className="py-2 px-2">{s.meanOrigMs.toFixed(2)} m/s</td>
                      <td className="py-2 px-2 text-blue-700">{s.meanHeightAdjMs.toFixed(2)} m/s</td>
                      <td className="py-2 px-2 text-purple-700">{s.meanSiteAdjMs.toFixed(2)} m/s</td>
                      <td className="py-2 px-2">
                        {s.dominantSector} ({s.dominantDirectionDeg}°)
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Multi-series Comparison Plot */}
      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <h3 className="text-xs font-bold text-slate-900 mb-2">
          Original vs Height-Adjusted vs Site-Adjusted Hourly Wind Speed (First 168 h Window)
        </h3>
        {chartData.length === 0 ? (
          <div className="h-64 flex items-center justify-center text-xs text-slate-500">
            Click &ldquo;Fetch NASA POWER Hourly Data&rdquo; above to inspect real historical wind speeds and ERA5 comparison.
          </div>
        ) : (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="time" tick={{ fontSize: 10 }} minTickGap={24} />
                <YAxis tick={{ fontSize: 10 }} unit=" m/s" />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="orig" name="NASA Orig (m/s)" stroke="#0f172a" dot={false} strokeWidth={1.6} />
                <Line type="monotone" dataKey="heightAdj" name="Height-Adj (m/s)" stroke="#2563eb" dot={false} strokeWidth={1.6} />
                <Line type="monotone" dataKey="siteAdj" name="Site-Adj (m/s)" stroke="#7c3aed" dot={false} strokeWidth={1.5} />
                {era5Records.length > 0 && (
                  <Line type="monotone" dataKey="era5Orig" name="ERA5 10m (m/s)" stroke="#059669" dot={false} strokeDasharray="4 2" />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
};
