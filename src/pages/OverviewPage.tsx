import React from 'react';
import {
  Activity,
  ArrowRight,
  BrainCircuit,
  Compass,
  Database,
  Layers,
  MapPin,
  TrainFront,
  Wind,
} from 'lucide-react';
import { usePlatformStore } from '../store/usePlatformStore';
import { useSimulationStore } from '../store/useSimulationStore';
import { PageHeader, ProvenanceBadge } from './sharedUi';

export const OverviewPage: React.FC = () => {
  const activeLocation = usePlatformStore((s) => s.activeLocation);
  const nasaRecords = usePlatformStore((s) => s.nasaRecords);
  const generatedBundle = usePlatformStore((s) => s.generatedBundle);
  const trainedModels = usePlatformStore((s) => s.trainedModels);
  const lastTrainEvent = usePlatformStore((s) => s.lastTrainEvent);
  const structuralNatural = usePlatformStore((s) => s.structuralNatural);
  const structuralRail = usePlatformStore((s) => s.structuralRail);
  const setActivePage = usePlatformStore((s) => s.setActivePage);

  const telemetry = useSimulationStore((s) => s.telemetry);
  const glbReport = useSimulationStore((s) => s.glbReport);
  const wind = useSimulationStore((s) => s.wind);

  const kpis = [
    {
      label: 'Active Research Site',
      value: activeLocation.name,
      sub: `${activeLocation.latitude.toFixed(3)}° N, ${activeLocation.longitude.toFixed(3)}° E • Elev ${activeLocation.elevationM.toFixed(0)} m`,
      icon: MapPin,
      accent: 'text-blue-700 bg-blue-50',
      page: 'location' as const,
    },
    {
      label: 'Natural Wind Resource',
      value:
        nasaRecords.length > 0
          ? `${(nasaRecords.reduce((s, r) => s + r.windSpeedSiteAdjMs, 0) / nasaRecords.length).toFixed(2)} m/s`
          : `${generatedBundle.validation.meanMs.toFixed(2)} m/s`,
      sub:
        nasaRecords.length > 0
          ? `${nasaRecords.length} NASA POWER hourly pts`
          : `Synthetic mean (4.08 m/s 50 m regional ref)`,
      icon: Wind,
      accent: 'text-sky-700 bg-sky-50',
      page: 'wind_data' as const,
    },
    {
      label: 'Train-Induced Energy / Pass',
      value: `${lastTrainEvent.energyPerPassageWh.toFixed(3)} Wh`,
      sub: `Peak ${lastTrainEvent.peakAirflowMs.toFixed(2)} m/s • ${lastTrainEvent.dailyEnergyKwh.toFixed(3)} kWh/day`,
      icon: TrainFront,
      accent: 'text-purple-700 bg-purple-50',
      page: 'railway' as const,
    },
    {
      label: 'Live 3D Rotor Output',
      value: `${telemetry.electricalOutputPowerW.toFixed(1)} W`,
      sub: `${telemetry.rpm.toFixed(1)} RPM • Cp ${telemetry.cp.toFixed(3)} @ ${wind.speedMs.toFixed(1)} m/s`,
      icon: Activity,
      accent: 'text-emerald-700 bg-emerald-50',
      page: 'digital_twin' as const,
    },
  ];

  const pipelines = [
    {
      title: '1. Location Intelligence & Geographic GIS',
      desc: 'Refine site marker beyond Rajapalayam town reference (9.46° N, 77.52° E), query elevation DEM, and run end-to-end site calibration.',
      page: 'location' as const,
      icon: Compass,
      badge: 'GIS + DEM',
    },
    {
      title: '2. Historical Wind Data Laboratory',
      desc: 'Pull real NASA POWER hourly weather & ERA5 reanalysis or import NIWE CSVs with preserved original, height-adjusted & site-adjusted series.',
      page: 'wind_data' as const,
      icon: Database,
      badge: nasaRecords.length > 0 ? 'LIVE NASA LOADED' : 'READY TO FETCH',
    },
    {
      title: '3. Correlated Synthetic Wind Generator',
      desc: 'Weibull + AR(1) autocorrelation + seasonal + 16-sector Markov direction generator with 6 research CSV downloads & statistical validation.',
      page: 'synthetic' as const,
      icon: Wind,
      badge: `${generatedBundle.syntheticRecords.length} ROWS`,
    },
    {
      title: '4. AI Training Laboratory (Models A / B / C)',
      desc: 'Chronological 70/15/15 split with zero leakage: Wind Forecasting (Persistence, Seasonal, XGBoost, GRU), Performance & Energy predictors.',
      page: 'ai_lab' as const,
      icon: BrainCircuit,
      badge: `${trainedModels.length} MODELS`,
    },
    {
      title: '5. Shared Archimedean 3D Digital Twin',
      desc: 'Actual GLB spiral turbine (3 blades, 10 volumetric 3D modes, RK4 rotor ODE, time-series playback & live PMSG load coupling).',
      page: 'digital_twin' as const,
      icon: Layers,
      badge: glbReport ? `${glbReport.triangleCount.toLocaleString()} TRIS` : 'GLB ACTIVE',
    },
    {
      title: '6. Dedicated ENGINEERING VISUALIZATIONS',
      desc: 'Separate FEA & multiphysics visualization suite: Von Mises stress, 3D deformation, buckling, modal, fatigue, foundation & Wind vs Railway compare.',
      page: 'engineering_viz' as const,
      icon: Activity,
      badge: `SF ${structuralNatural.safetyFactorMin.toFixed(2)} / ${structuralRail.safetyFactorMin.toFixed(2)}`,
    },
  ];

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <PageHeader
        title="AEROSPIRA Research Platform Overview"
        subtitle="Location-Aware Wind Energy Intelligence & Protected Trackside Train-Induced Airflow Energy Harvesting Digital Twin built around the Archimedean Spiral VAWT."
        badge={<ProvenanceBadge kind={nasaRecords.length > 0 ? 'MEASURED_OR_REANALYSIS' : 'SYNTHETIC'} />}
        actions={
          <button
            onClick={() => setActivePage('digital_twin')}
            className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            Launch 3D Digital Twin
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <button
              key={k.label}
              onClick={() => setActivePage(k.page)}
              className="text-left bg-white rounded-xl border border-slate-200 p-4 hover:border-blue-300 hover:shadow-sm transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                  {k.label}
                </span>
                <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${k.accent}`}>
                  <Icon className="w-4 h-4" />
                </span>
              </div>
              <div className="text-lg font-bold text-slate-900 font-mono truncate">{k.value}</div>
              <div className="text-[11px] text-slate-500 mt-1">{k.sub}</div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        {pipelines.map((p) => {
          const Icon = p.icon;
          return (
            <div
              key={p.title}
              className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4 text-blue-600" />
                    <h2 className="text-sm font-bold text-slate-900">{p.title}</h2>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                    {p.badge}
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{p.desc}</p>
              </div>
              <button
                onClick={() => setActivePage(p.page)}
                className="mt-4 text-xs font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
              >
                Open Module <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 text-xs text-slate-600 space-y-1.5">
        <div className="font-bold text-slate-900">Scientific & Engineering Provenance Notice</div>
        <p>
          Natural atmospheric wind and protected trackside train-induced airflow remain strictly separated physical
          input pipelines driving the shared Archimedean spiral rotor ODE (<code className="font-mono">I dω/dt = T_aero − T_gen − T_friction</code>).
          Real historical records (NASA POWER / ERA5), derived extrapolations, synthetic AR(1)-Weibull series, and
          analytical structural/aerodynamic estimates are explicitly labelled across every view and export.
        </p>
      </div>
    </div>
  );
};
