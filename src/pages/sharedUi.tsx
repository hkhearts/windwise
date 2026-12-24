import React from 'react';
import { Download } from 'lucide-react';

export function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8;') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const ProvenanceBadge: React.FC<{
  kind:
    | 'MEASURED_OR_REANALYSIS'
    | 'DERIVED'
    | 'SYNTHETIC'
    | 'SIMULATED_STRESS_SCENARIO'
    | 'ANALYTICAL_PRELIMINARY'
    | 'IMPORTED_FEA_VERIFIED'
    | 'OPENFOAM_CFD';
}> = ({ kind }) => {
  const styles: Record<string, string> = {
    MEASURED_OR_REANALYSIS: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    DERIVED: 'bg-sky-50 text-sky-800 border-sky-200',
    SYNTHETIC: 'bg-amber-50 text-amber-800 border-amber-200',
    SIMULATED_STRESS_SCENARIO: 'bg-rose-50 text-rose-800 border-rose-200',
    ANALYTICAL_PRELIMINARY: 'bg-purple-50 text-purple-800 border-purple-200',
    IMPORTED_FEA_VERIFIED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    OPENFOAM_CFD: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border tracking-tight ${
        styles[kind] ?? 'bg-slate-100 text-slate-700 border-slate-200'
      }`}
    >
      {kind}
    </span>
  );
};

export const PageHeader: React.FC<{
  title: string;
  subtitle: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ title, subtitle, badge, actions }) => (
  <div className="flex flex-wrap items-start justify-between gap-3 mb-5 pb-4 border-b border-slate-200">
    <div>
      <div className="flex items-center gap-2.5 flex-wrap">
        <h1 className="text-xl font-bold text-slate-900 tracking-tight">{title}</h1>
        {badge}
      </div>
      <p className="text-xs text-slate-600 mt-1 max-w-3xl">{subtitle}</p>
    </div>
    {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
  </div>
);

export const CsvDownloadButton: React.FC<{
  label: string;
  filename: string;
  content: string;
}> = ({ label, filename, content }) => (
  <button
    onClick={() => downloadTextFile(filename, content)}
    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 transition-colors cursor-pointer"
  >
    <Download className="w-3.5 h-3.5" />
    {label}
  </button>
);
