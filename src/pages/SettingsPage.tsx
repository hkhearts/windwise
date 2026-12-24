import React, { useEffect } from 'react';
import { Database, RefreshCw, Server } from 'lucide-react';
import { useEngineeringStore } from '../store/useEngineeringStore';
import { usePlatformStore } from '../store/usePlatformStore';
import { PageHeader } from './sharedUi';

export const SettingsPage: React.FC = () => {
  const backendHealth = usePlatformStore((s) => s.backendHealth);
  const fetchBackendHealth = usePlatformStore((s) => s.fetchBackendHealth);

  const site = useEngineeringStore((s) => s.site);
  const setSite = useEngineeringStore((s) => s.updateSite);
  const activeDesignId = useEngineeringStore((s) => s.activeDesignId);
  const setActiveDesignId = useEngineeringStore((s) => s.setActiveDesignId);

  useEffect(() => {
    void fetchBackendHealth();
  }, [fetchBackendHealth]);

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-5">
      <PageHeader
        title="Platform Settings, Database & Design Basis"
        subtitle="Inspect live API connector readiness, PostgreSQL/PostGIS schema status (db/schema.sql), and global engineering basis parameters."
        actions={
          <button
            onClick={() => void fetchBackendHealth()}
            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh Diagnostics
          </button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Server className="w-4 h-4 text-blue-600" />
            Unified API & Connector Status
          </div>
          <pre className="text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-lg p-3 overflow-auto max-h-64 text-slate-700">
            {backendHealth ? JSON.stringify(backendHealth, null, 2) : 'Checking /api/health...'}
          </pre>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Database className="w-4 h-4 text-purple-600" />
            Global Engineering Design Basis
          </div>
          <label className="block">
            <span className="text-slate-600 font-medium">Project Name</span>
            <input
              value={site.projectName}
              onChange={(e) => setSite({ projectName: e.target.value })}
              className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-300"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className="text-slate-600 font-medium">Design Rating Profile</span>
              <select
                value={activeDesignId}
                onChange={(e) => setActiveDesignId(e.target.value as '4kw' | '12kw')}
                className="mt-1 w-full px-2 py-1.5 rounded border border-slate-300"
              >
                <option value="4kw">4 kW Primary Research</option>
                <option value="12kw">12 kW Alternative Design</option>
              </select>
            </label>
            <label>
              <span className="text-slate-600 font-medium">Design Target Year</span>
              <input
                type="number"
                value={site.designYear}
                onChange={(e) => setSite({ designYear: Number(e.target.value) || 2027 })}
                className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-300 font-mono"
              />
            </label>
          </div>
          <label className="block">
            <span className="text-slate-600 font-medium">Line-of-Sight Clearance Reference (m)</span>
            <input
              type="number"
              value={site.lineOfSightRefM}
              onChange={(e) => setSite({ lineOfSightRefM: Number(e.target.value) || 100 })}
              className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-300 font-mono"
            />
          </label>
          <p className="text-[11px] text-slate-500">
            Relational & PostGIS DDL is versioned at <code className="font-mono">db/schema.sql</code> for managed Postgres deployment alongside Vite/Serverless <code className="font-mono">/api/*</code> routes.
          </p>
        </div>
      </div>
    </div>
  );
};
