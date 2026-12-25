import React from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  FileText,
  MapPin,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { useWindWiseStore } from '../useWindWiseStore';

const fmtInr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

const TurbineMiniIllustration: React.FC<{ category: 'HAWT' | 'VAWT' | 'NONE' }> = ({
  category,
}) => {
  if (category === 'NONE') {
    return (
      <div
        aria-label="Low wind resource icon"
        className="w-16 h-20 rounded-2xl bg-amber-100/80 border border-amber-200 flex items-center justify-center shrink-0 text-amber-700"
      >
        <AlertTriangle className="w-8 h-8" />
      </div>
    );
  }
  if (category === 'VAWT') {
    return (
      <svg viewBox="0 0 80 96" className="w-16 h-20 shrink-0" aria-label="VAWT illustration">
        <line x1="40" y1="84" x2="40" y2="14" stroke="#334155" strokeWidth="3.5" strokeLinecap="round" />
        <ellipse cx="40" cy="40" rx="20" ry="26" fill="#ecfdf5" stroke="#16a34a" strokeWidth="2.5" />
        <path d="M26 20 Q40 40 54 60" fill="none" stroke="#15803d" strokeWidth="2.5" />
        <path d="M54 20 Q40 40 26 60" fill="none" stroke="#2563eb" strokeWidth="2.5" />
        <line x1="26" y1="84" x2="54" y2="84" stroke="#94a3b8" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 80 96" className="w-16 h-20 shrink-0" aria-label="HAWT illustration">
      <line x1="40" y1="38" x2="40" y2="84" stroke="#334155" strokeWidth="4" strokeLinecap="round" />
      <line x1="26" y1="84" x2="54" y2="84" stroke="#94a3b8" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M40 36 L40 10 C45 19 45 28 40 36 Z" fill="#1d4ed8" />
      <path d="M40 36 L63 50 C54 50 47 45 40 36 Z" fill="#16a34a" />
      <path d="M40 36 L17 50 C23 41 31 37 40 36 Z" fill="#3b82f6" />
      <circle cx="40" cy="36" r="4.5" fill="#ffffff" stroke="#1d4ed8" strokeWidth="2" />
    </svg>
  );
};

export const RecommendationScreen: React.FC = () => {
  const location = useWindWiseStore((s) => s.location);
  const recommendation = useWindWiseStore((s) => s.recommendation);
  const generateProjectReports = useWindWiseStore((s) => s.generateProjectReports);
  const openDigitalTwin = useWindWiseStore((s) => s.openDigitalTwin);
  const resetToHome = useWindWiseStore((s) => s.resetToHome);

  if (!location || !recommendation) return null;

  const best = recommendation.recommendedModel ?? recommendation.bestVawt;
  const hawt = recommendation.bestHawt;
  const vawt = recommendation.bestVawt;
  const winnerCat = best.turbine.category;

  const confStyles = {
    High: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Moderate: 'bg-blue-50 text-blue-700 border-blue-200',
    Low: 'bg-amber-50 text-amber-800 border-amber-200',
  };

  return (
    <div className="max-w-lg mx-auto px-4 pt-5 pb-28 space-y-4">
      {/* Top Location Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-700">
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{location.locality || location.city || location.district || 'India Location'}</span>
          </div>
          <div className="text-xs text-slate-500 mt-0.5 truncate">{location.address}</div>
          <div className="text-[11px] font-mono text-slate-400 mt-1">
            {location.latitude.toFixed(5)}° N, {location.longitude.toFixed(5)}° E •{' '}
            {new Date(recommendation.assessedAt).toLocaleDateString('en-IN')}
          </div>
        </div>
        <button
          onClick={resetToHome}
          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" /> New
        </button>
      </div>

      {/* Primary Recommendation Card — Always highlights the best-performing turbine type & model */}
      <div className="rounded-2xl border p-5 shadow-xs bg-emerald-50/60 border-emerald-200">
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
            Best-Suited Wind Turbine
          </span>
          <span
            className={`px-2 py-0.5 rounded-full border text-[10px] font-bold inline-flex items-center gap-1 ${
              confStyles[recommendation.confidence]
            }`}
          >
            <ShieldCheck className="w-3 h-3" />
            {recommendation.confidence} Confidence
          </span>
        </div>

        <div className="flex items-center gap-4">
          <TurbineMiniIllustration category={winnerCat} />
          <div className="flex-1 min-w-0">
            <div className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 mb-1">
              <CheckCircle2 className="w-4 h-4" />
              {recommendation.suitabilityStatus}
            </div>
            <div className="text-lg font-extrabold text-slate-900 leading-tight">
              {best.turbine.category} — {best.turbine.modelName}
            </div>
            <div className="text-xs text-slate-600 mt-0.5">
              {best.turbine.category === 'HAWT' ? 'Horizontal Axis' : 'Vertical Axis'} (
              {best.turbine.subtype})
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
          <div className="bg-white rounded-xl border border-slate-200/80 p-2.5">
            <div className="text-[10px] text-slate-500">Rated Capacity</div>
            <div className="text-sm font-bold text-slate-900 mt-0.5">
              {best.turbine.ratedPowerKw} kW
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200/80 p-2.5">
            <div className="text-[10px] text-slate-500">Est. Generation</div>
            <div className="text-sm font-bold text-blue-700 mt-0.5">
              {best.netAepKwh} kWh/yr
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200/80 p-2.5">
            <div className="text-[10px] text-slate-500">Hub Wind Speed</div>
            <div className="text-sm font-bold text-slate-900 mt-0.5">
              {recommendation.obstructionDeratedHubSpeedMs.toFixed(2)} m/s
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200/80 p-2.5">
            <div className="text-[10px] text-slate-500">Hub Height</div>
            <div className="text-sm font-bold text-slate-900 mt-0.5">
              {recommendation.estimatedHubHeightM} m
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-700 mt-3 leading-relaxed">
          {recommendation.viabilityMessage}
        </p>
      </div>

      {/* Simple HAWT vs VAWT Comparison Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50">
          <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
            HAWT vs VAWT Comparison
          </h2>
        </div>
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500 text-left">
              <th className="py-2.5 px-3 font-semibold">Parameter</th>
              <th
                className={`py-2.5 px-3 font-bold ${
                  winnerCat === 'HAWT' ? 'bg-emerald-50 text-emerald-800' : ''
                }`}
              >
                HAWT {winnerCat === 'HAWT' ? '★' : ''}
              </th>
              <th
                className={`py-2.5 px-3 font-bold ${
                  winnerCat === 'VAWT' ? 'bg-emerald-50 text-emerald-800' : ''
                }`}
              >
                VAWT {winnerCat === 'VAWT' ? '★' : ''}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="py-2.5 px-3 text-slate-600">Top Model</td>
              <td className={`py-2.5 px-3 font-medium ${winnerCat === 'HAWT' ? 'bg-emerald-50/50' : ''}`}>
                {hawt.turbine.modelName}
              </td>
              <td className={`py-2.5 px-3 font-medium ${winnerCat === 'VAWT' ? 'bg-emerald-50/50' : ''}`}>
                {vawt.turbine.modelName}
              </td>
            </tr>
            <tr>
              <td className="py-2.5 px-3 text-slate-600">Est. Generation</td>
              <td className={`py-2.5 px-3 font-semibold ${winnerCat === 'HAWT' ? 'bg-emerald-50/50' : ''}`}>
                {hawt.netAepKwh} kWh/yr
              </td>
              <td className={`py-2.5 px-3 font-semibold ${winnerCat === 'VAWT' ? 'bg-emerald-50/50' : ''}`}>
                {vawt.netAepKwh} kWh/yr
              </td>
            </tr>
            <tr>
              <td className="py-2.5 px-3 text-slate-600">Cut-In Speed</td>
              <td className={`py-2.5 px-3 ${winnerCat === 'HAWT' ? 'bg-emerald-50/50' : ''}`}>
                {hawt.turbine.cutInMs} m/s
              </td>
              <td className={`py-2.5 px-3 ${winnerCat === 'VAWT' ? 'bg-emerald-50/50' : ''}`}>
                {vawt.turbine.cutInMs} m/s
              </td>
            </tr>
            <tr>
              <td className="py-2.5 px-3 text-slate-600">Est. Installed Cost</td>
              <td className={`py-2.5 px-3 ${winnerCat === 'HAWT' ? 'bg-emerald-50/50' : ''}`}>
                {fmtInr(hawt.estimatedInstalledCostInr)}
              </td>
              <td className={`py-2.5 px-3 ${winnerCat === 'VAWT' ? 'bg-emerald-50/50' : ''}`}>
                {fmtInr(vawt.estimatedInstalledCostInr)}
              </td>
            </tr>
            <tr>
              <td className="py-2.5 px-3 text-slate-600">Maintenance</td>
              <td className={`py-2.5 px-3 capitalize ${winnerCat === 'HAWT' ? 'bg-emerald-50/50' : ''}`}>
                {hawt.turbine.maintenanceLevel}
              </td>
              <td className={`py-2.5 px-3 capitalize ${winnerCat === 'VAWT' ? 'bg-emerald-50/50' : ''}`}>
                {vawt.turbine.maintenanceLevel}
              </td>
            </tr>
            <tr>
              <td className="py-2.5 px-3 text-slate-800 font-bold">Overall Score</td>
              <td
                className={`py-2.5 px-3 font-extrabold ${
                  winnerCat === 'HAWT' ? 'bg-emerald-100 text-emerald-900' : 'text-slate-700'
                }`}
              >
                {recommendation.hawtScore} / 100
              </td>
              <td
                className={`py-2.5 px-3 font-extrabold ${
                  winnerCat === 'VAWT' ? 'bg-emerald-100 text-emerald-900' : 'text-slate-700'
                }`}
              >
                {recommendation.vawtScore} / 100
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* New Entry Point: Digital Twin Simulation (below existing HAWT vs VAWT comparison) */}
      <div className="bg-white rounded-2xl border border-purple-200 p-4 space-y-2.5 shadow-xs">
        <div className="flex items-center gap-2">
          <Box className="w-4 h-4 text-purple-600" />
          <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
            Digital Twin Simulation
          </h2>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">
          Launch the interactive 3D Digital Twin starting directly with your recommended turbine (
          <span className="font-semibold text-slate-900">
            {best.turbine.category} — {best.turbine.modelName}
          </span>
          ), and switch live across all HAWT, VAWT (H-Darrieus, Savonius, Darrieus, Helical), and
          Archimedean Spiral 3D models on your site&apos;s DEM terrain.
        </p>
        <button
          onClick={openDigitalTwin}
          className="w-full py-3.5 px-5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-sm shadow-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Box className="w-4 h-4" />
          Open {best.turbine.category} 3D Digital Twin
        </button>
      </div>

      {/* Prominent CTA */}
      <button
        onClick={() => void generateProjectReports()}
        className="w-full py-4 px-5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-base shadow-md shadow-blue-200 flex items-center justify-center gap-2 transition-colors cursor-pointer"
      >
        <FileText className="w-5 h-5" />
        GENERATE PROJECT REPORT (12 PDFs)
      </button>
    </div>
  );
};
