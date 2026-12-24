import React from 'react';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { usePlatformStore } from '../store/usePlatformStore';
import { PageHeader, ProvenanceBadge } from './sharedUi';

export const ResearchValidationPage: React.FC = () => {
  const nasaSummary = usePlatformStore((s) => s.nasaSummary);
  const era5Summary = usePlatformStore((s) => s.era5Summary);
  const generatedBundle = usePlatformStore((s) => s.generatedBundle);
  const trainedModels = usePlatformStore((s) => s.trainedModels);
  const structuralNatural = usePlatformStore((s) => s.structuralNatural);
  const lastTrainEvent = usePlatformStore((s) => s.lastTrainEvent);

  const val = generatedBundle.validation;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-5">
      <PageHeader
        title="Research Validation, Provenance & Model Limitations"
        subtitle="Audit register explicitly distinguishing measured meteorological archives, derived height-adjusted values, synthetic datasets, and preliminary analytical engineering models."
        badge={<ProvenanceBadge kind={nasaSummary ? 'MEASURED_OR_REANALYSIS' : 'SYNTHETIC'} />}
      />

      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <h2 className="text-sm font-bold text-slate-900 mb-3">1. Data Source & Dataset Provenance Matrix</h2>
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-slate-50 border-y border-slate-200 text-left text-slate-600">
              <th className="py-2 px-3">Source / Module</th>
              <th className="py-2 px-3">Provenance Class</th>
              <th className="py-2 px-3">Sample Count</th>
              <th className="py-2 px-3">Verification / Limitation Note</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="py-2 px-3 font-semibold">NASA POWER Hourly Point API</td>
              <td className="py-2 px-3"><ProvenanceBadge kind="MEASURED_OR_REANALYSIS" /></td>
              <td className="py-2 px-3 font-mono">{nasaSummary ? nasaSummary.validCount : 0}</td>
              <td className="py-2 px-3 text-slate-600">Gridded satellite/MERRA-2 assimilation (10 m & 50 m); not a replacement for on-site anemometer mast.</td>
            </tr>
            <tr>
              <td className="py-2 px-3 font-semibold">Copernicus ERA5 (Open-Meteo Archive)</td>
              <td className="py-2 px-3"><ProvenanceBadge kind="MEASURED_OR_REANALYSIS" /></td>
              <td className="py-2 px-3 font-mono">{era5Summary ? era5Summary.validCount : 0}</td>
              <td className="py-2 px-3 text-slate-600">Hourly U/V reanalysis cross-check; spatial resolution ~0.25°.</td>
            </tr>
            <tr>
              <td className="py-2 px-3 font-semibold">AEROSPIRA Synthetic Generator</td>
              <td className="py-2 px-3"><ProvenanceBadge kind="SYNTHETIC" /></td>
              <td className="py-2 px-3 font-mono">{val.sampleCount}</td>
              <td className="py-2 px-3 text-slate-600">AR(1)-Weibull-Markov series (Lag-1={val.lag1Autocorr}); expands scenarios cleanly but never counts as real proof.</td>
            </tr>
            <tr>
              <td className="py-2 px-3 font-semibold">Railway Trackside Transient Airflow</td>
              <td className="py-2 px-3"><ProvenanceBadge kind={lastTrainEvent.simulationMethod === 'openfoam_cfd_import' ? 'OPENFOAM_CFD' : 'ANALYTICAL_PRELIMINARY'} /></td>
              <td className="py-2 px-3 font-mono">{lastTrainEvent.samples.length}</td>
              <td className="py-2 px-3 text-slate-600">EN 14067 slipstream envelope + shared RK4 rotor ODE; replace with OpenFOAM URANS CSVs for final trackside sign-off.</td>
            </tr>
            <tr>
              <td className="py-2 px-3 font-semibold">Structural & Foundation Model</td>
              <td className="py-2 px-3"><ProvenanceBadge kind={structuralNatural.metadata.resultStatus} /></td>
              <td className="py-2 px-3 font-mono">{structuralNatural.members.length} members</td>
              <td className="py-2 px-3 text-slate-600">Euler-Bernoulli beam + shaft torsion + Miner fatigue analytical solver; CalculiX/Code_Aster FEA recommended for final stamp.</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 mb-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            AI Training Validation Scorecard ({trainedModels.length} Models)
          </div>
          {trainedModels.length === 0 ? (
            <p className="text-xs text-slate-500">Train models in AI Training Laboratory to populate independent chronological holdout metrics.</p>
          ) : (
            <div className="space-y-2">
              {trainedModels.map((m) => (
                <div key={m.id} className="text-xs border border-slate-100 rounded-lg p-2.5 bg-slate-50 flex justify-between">
                  <span className="font-semibold text-slate-800">{m.architecture}</span>
                  <span className="font-mono text-slate-600">MAE {m.metrics.mae} | RMSE {m.metrics.rmse} | R² {m.metrics.r2}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 mb-2">
            <ShieldAlert className="w-4 h-4 text-amber-600" />
            Engineering Assumptions & Field Caveats
          </div>
          <ul className="text-xs text-slate-600 space-y-1.5 list-disc pl-4">
            <li>Rajapalayam ~4.08 m/s @ 50 m regional reference is historical screening data—NOT a verified 25-foot site measurement.</li>
            <li>25-foot height and 100-metre line-of-sight references remain configurable preliminary parameters.</li>
            <li>Archimedean spiral Cp is bounded below Betz (0.593) and varies dynamically with tip-speed ratio and blade azimuth.</li>
            <li>3,600 RPM generator assumption is strictly separated from low-speed VAWT rotor RPM via configurable gearbox ratio.</li>
          </ul>
        </div>
      </div>
    </div>
  );
};
