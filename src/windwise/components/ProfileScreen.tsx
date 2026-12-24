import React, { useEffect, useState } from 'react';
import { Cloud, Download, Upload } from 'lucide-react';
import { isSupabaseConfigured } from '../supabaseClient';
import type { ElectricalMode, TerrainExposure } from '../types';
import { useWindWiseStore } from '../useWindWiseStore';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const ProfileScreen: React.FC = () => {
  const profile = useWindWiseStore((s) => s.profile);
  const updateProfile = useWindWiseStore((s) => s.updateProfile);

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [niweMsg, setNiweMsg] = useState('');

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  };

  const handleNiweUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) {
      setNiweMsg('CSV file appears empty.');
      return;
    }
    const hdr = lines[0].toLowerCase().split(',').map((h) => h.trim());
    const idx = (keys: string[]) => hdr.findIndex((h) => keys.some((k) => h.includes(k)));
    const iLat = idx(['lat']);
    const iLon = idx(['lon']);
    const iWs = idx(['wind', 'speed', 'ws']);
    const iH = idx(['height', 'agl']);
    const iWpd = idx(['wpd', 'power_density']);
    const iK = idx(['weibull_k', 'shape']);
    const iA = idx(['weibull_a', 'scale']);

    const points = lines.slice(1).map((line) => {
      const c = line.split(',').map((x) => x.trim());
      return {
        latitude: Number(c[iLat >= 0 ? iLat : 0]),
        longitude: Number(c[iLon >= 0 ? iLon : 1]),
        meanWindSpeedMs: Number(c[iWs >= 0 ? iWs : 2]),
        heightM: iH >= 0 ? Number(c[iH]) || 20 : 20,
        powerDensityWm2: iWpd >= 0 && Number.isFinite(Number(c[iWpd])) ? Number(c[iWpd]) : null,
        weibullK: iK >= 0 && Number.isFinite(Number(c[iK])) ? Number(c[iK]) : null,
        weibullA: iA >= 0 && Number.isFinite(Number(c[iA])) ? Number(c[iA]) : null,
        spatialResolution: 'Uploaded official NIWE dataset',
        observationPeriod: file.name,
        sourceName: `NIWE CSV (${file.name})`,
        sourceUrl: 'https://niwe.res.in/Open_data_Set/open_wind_dataset/11/',
      };
    });

    try {
      const res = await fetch('/api/niwe/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ points }),
      });
      const json = (await res.json()) as { ok?: boolean; importedCount?: number; error?: string };
      setNiweMsg(
        res.ok && json.ok
          ? `Imported ${json.importedCount} NIWE grid points for nearest-point India matching.`
          : json.error || 'Could not import NIWE CSV.'
      );
    } catch {
      setNiweMsg('Failed to upload NIWE CSV to server API.');
    }
  };

  return (
    <div className="max-w-lg mx-auto px-4 pt-5 pb-24 space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">Residential Profile & App</h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Optional site preferences used automatically by your recommendation and 12 reports.
        </p>
      </div>

      {/* Residential Inputs */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
        <div className="font-bold text-slate-900">Household Electricity & Installation Defaults</div>
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="text-slate-600 font-medium">Residents</span>
            <input
              type="number"
              min={1}
              value={profile.residentsCount}
              onChange={(e) => updateProfile({ residentsCount: Math.max(1, Number(e.target.value) || 4) })}
              className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50"
            />
          </label>
          <label>
            <span className="text-slate-600 font-medium">Hub Height (m)</span>
            <input
              type="number"
              min={5}
              max={18}
              value={profile.proposedHubHeightM}
              onChange={(e) =>
                updateProfile({ proposedHubHeightM: Math.max(4, Number(e.target.value) || 9) })
              }
              className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50"
            />
          </label>
          <label className="col-span-2">
            <span className="text-slate-600 font-medium">Surrounding Terrain / Obstruction</span>
            <select
              value={profile.terrainExposure}
              onChange={(e) =>
                updateProfile({ terrainExposure: e.target.value as TerrainExposure })
              }
              className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50"
            >
              <option value="open_edge">Open Residential Edge / Clear Fetch</option>
              <option value="suburban_residential">Suburban Residential (Trees & Low Buildings)</option>
              <option value="dense_rooftop">Dense Urban Rooftop (High Turbulence)</option>
            </select>
          </label>
          <label className="col-span-2">
            <span className="text-slate-600 font-medium">Electrical Architecture</span>
            <select
              value={profile.electricalMode}
              onChange={(e) => updateProfile({ electricalMode: e.target.value as ElectricalMode })}
              className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50"
            >
              <option value="off_grid_battery">Off-Grid / Hybrid with Battery Bank</option>
              <option value="grid_tied_no_export">Grid-Tied (No Unverified Export Credit)</option>
            </select>
          </label>
          <label>
            <span className="text-slate-600 font-medium">Custom Tariff (₹/kWh)</span>
            <input
              type="number"
              step="0.25"
              value={profile.customTariffInrPerKwh ?? ''}
              onChange={(e) =>
                updateProfile({
                  customTariffInrPerKwh: e.target.value ? Number(e.target.value) : null,
                })
              }
              placeholder="Auto TNPDCL"
              className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50"
            />
          </label>
          <label className="flex items-center gap-2 pt-5 text-slate-700 font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={profile.netMeteringVerified}
              onChange={(e) => updateProfile({ netMeteringVerified: e.target.checked })}
              className="rounded border-slate-300 text-blue-600"
            />
            Net Metering Verified
          </label>
        </div>
      </div>

      {/* NIWE Official Dataset CSV Importer */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 text-xs">
        <div className="font-bold text-slate-900">Official NIWE Wind Dataset Import</div>
        <p className="text-slate-600 leading-relaxed">
          Upload official CSV exports downloaded from NIWE Open Wind Dataset to match nearest grid
          points automatically during India wind assessments.
        </p>
        <label className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-semibold flex items-center justify-center gap-2 cursor-pointer">
          <Upload className="w-4 h-4" />
          Import NIWE CSV Grid File
          <input type="file" accept=".csv,.txt" onChange={handleNiweUpload} className="hidden" />
        </label>
        {niweMsg && <div className="text-emerald-700 font-medium">{niweMsg}</div>}
      </div>

      {/* Supabase Cloud & PWA Status */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Cloud className="w-4 h-4 text-blue-600" />
            Cloud Storage (Supabase)
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
              isSupabaseConfigured
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {isSupabaseConfigured ? 'Connected' : 'Local Offline Mode'}
          </span>
        </div>
        <p className="text-slate-500">
          {isSupabaseConfigured
            ? 'Assessments sync securely to Supabase PostgreSQL with RLS.'
            : 'Using local browser storage for offline access. Set VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY to enable cloud sync (schema at db/supabase-schema.sql).'}
        </p>

        {installPrompt && (
          <button
            onClick={() => void handleInstallPwa()}
            className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" /> Install WindWise App (PWA)
          </button>
        )}
      </div>
    </div>
  );
};
