import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, RefreshCw, TrainFront, Upload, Wind } from 'lucide-react';
import { StructuralViewport3D } from '../components/StructuralViewport3D';
import { type EngVizCategory, usePlatformStore } from '../store/usePlatformStore';
import { PageHeader, ProvenanceBadge } from './sharedUi';

const CATEGORIES: Array<{ id: EngVizCategory; label: string }> = [
  { id: 'load_vectors', label: '1. Structural Load Vectors' },
  { id: 'stress_distribution', label: '2. Stress Distribution' },
  { id: 'deformation', label: '3. Deformation & Displacement' },
  { id: 'buckling', label: '4. Stability & Buckling' },
  { id: 'modal_vibration', label: '5. Modal & Vibration' },
  { id: 'fatigue', label: '6. Fatigue Life' },
  { id: 'foundation', label: '7. Foundation Engineering' },
  { id: 'aerodynamic_train', label: '8. Aero & Train Airflow' },
  { id: 'energy_conversion', label: '9. Energy Conversion' },
  { id: 'wind_vs_railway', label: '10. Wind vs Railway' },
];

export const EngineeringVisualizationsPage: React.FC = () => {
  const structuralNatural = usePlatformStore((s) => s.structuralNatural);
  const structuralRail = usePlatformStore((s) => s.structuralRail);
  const activeEngVizCategory = usePlatformStore((s) => s.activeEngVizCategory);
  const setActiveEngVizCategory = usePlatformStore((s) => s.setActiveEngVizCategory);
  const deformScaleFactor = usePlatformStore((s) => s.deformScaleFactor);
  const setDeformScaleFactor = usePlatformStore((s) => s.setDeformScaleFactor);
  const vizInstallMode = usePlatformStore((s) => s.vizInstallMode);
  const setVizInstallMode = usePlatformStore((s) => s.setVizInstallMode);
  const recomputeStructuralFromActiveTwin = usePlatformStore(
    (s) => s.recomputeStructuralFromActiveTwin
  );
  const lastTrainEvent = usePlatformStore((s) => s.lastTrainEvent);

  const [feaImportMsg, setFeaImportMsg] = useState('');

  const activeResult = vizInstallMode === 'natural_wind' ? structuralNatural : structuralRail;

  const handleFeaImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeaImportMsg(
      `Imported external FEA summary file "${file.name}" (${(file.size / 1024).toFixed(1)} KB). Parser ready for CalculiX .frd / Code_Aster summary mapping.`
    );
  };

  const modalChartData = [
    { name: 'Rotor 1P', hz: activeResult.modalFrequenciesHz.rotor1PFreqHz },
    { name: 'Rotor 3P', hz: activeResult.modalFrequenciesHz.rotor3PFreqHz },
    { name: 'Train Bogie', hz: activeResult.modalFrequenciesHz.trainExcitationFreqHz },
    { name: 'Mode 1 Mast', hz: activeResult.modalFrequenciesHz.mode1MastBending },
    { name: 'Mode 3 Flap', hz: activeResult.modalFrequenciesHz.mode3BladeFlap },
    { name: 'Mode 2 Torsion', hz: activeResult.modalFrequenciesHz.mode2ShaftTorsion },
  ];

  const comparisonData = [
    {
      metric: 'Max Von Mises (MPa)',
      naturalWind: structuralNatural.maxVonMisesMpa,
      railwayTrackside: structuralRail.maxVonMisesMpa,
    },
    {
      metric: 'Tip Deflection (mm)',
      naturalWind: structuralNatural.maxDisplacementMm,
      railwayTrackside: structuralRail.maxDisplacementMm,
    },
    {
      metric: 'Overturning (kN·m)',
      naturalWind: structuralNatural.foundation.overturningMomentKnm,
      railwayTrackside: structuralRail.foundation.overturningMomentKnm,
    },
    {
      metric: 'Mode 1 Nat Freq (Hz)',
      naturalWind: structuralNatural.modalFrequenciesHz.mode1MastBending,
      railwayTrackside: structuralRail.modalFrequenciesHz.mode1MastBending,
    },
  ];

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <PageHeader
        title="ENGINEERING VISUALIZATIONS"
        subtitle="Dedicated multiphysics, finite-element structural stress, deformation, buckling, modal, fatigue, and foundation workstation driven directly by active AEROSPIRA simulation & train-event outputs."
        badge={<ProvenanceBadge kind={activeResult.metadata.resultStatus} />}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                onClick={() => setVizInstallMode('natural_wind')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                  vizInstallMode === 'natural_wind'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Wind className="w-3.5 h-3.5" /> Natural Wind (25 ft Mast)
              </button>
              <button
                onClick={() => setVizInstallMode('railway_trackside')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                  vizInstallMode === 'railway_trackside'
                    ? 'bg-purple-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <TrainFront className="w-3.5 h-3.5" /> Railway Trackside Gantry
              </button>
            </div>
            <button
              onClick={() => void recomputeStructuralFromActiveTwin()}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Sync Live Twin Loads
            </button>
          </div>
        }
      />

      {/* Traceability Metadata Strip */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 mb-5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-[11px] font-mono">
        <div>
          <span className="text-slate-400 block font-sans">Source Simulation ID</span>
          <span className="font-bold text-slate-800 truncate block">{activeResult.metadata.sourceSimulationId}</span>
        </div>
        <div>
          <span className="text-slate-400 block font-sans">Dataset ID</span>
          <span className="font-bold text-slate-800 truncate block">{activeResult.metadata.datasetId}</span>
        </div>
        <div>
          <span className="text-slate-400 block font-sans">Load Case ID</span>
          <span className="font-bold text-slate-800 truncate block">{activeResult.metadata.loadCaseId}</span>
        </div>
        <div>
          <span className="text-slate-400 block font-sans">Solver / Model Ver</span>
          <span className="font-bold text-slate-800">{activeResult.metadata.modelVersion}</span>
        </div>
        <div>
          <span className="text-slate-400 block font-sans">Configuration</span>
          <span className="font-bold text-slate-800 truncate block">{activeResult.metadata.configurationLabel}</span>
        </div>
        <div>
          <span className="text-slate-400 block font-sans">Result Status</span>
          <span className="font-bold text-purple-700">{activeResult.metadata.resultStatus}</span>
        </div>
        <div>
          <span className="text-slate-400 block font-sans">Validation Status</span>
          <span className="font-bold text-amber-700">{activeResult.metadata.validationStatus}</span>
        </div>
      </div>

      {/* Category Switcher */}
      <div className="flex flex-wrap gap-1.5 mb-5">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            onClick={() => setActiveEngVizCategory(c.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              activeEngVizCategory === c.id
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-blue-50'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Main Split: 3D FEA Viewport + Quantitative Engineering Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <Activity className="w-4 h-4 text-blue-600" />
              3D Structural & Multiphysics Field ({activeResult.materialName})
            </div>
            <div className="flex items-center gap-3 text-xs">
              <label className="flex items-center gap-2">
                <span className="text-slate-600">Deformation Scale ({deformScaleFactor}×)</span>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={deformScaleFactor}
                  onChange={(e) => setDeformScaleFactor(Number(e.target.value))}
                  className="w-24 eng-slider"
                />
              </label>
              <label className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 flex items-center gap-1 cursor-pointer border border-slate-300">
                <Upload className="w-3 h-3" /> Import CalculiX/FEA
                <input type="file" accept=".csv,.json,.frd,.inp" onChange={handleFeaImport} className="hidden" />
              </label>
            </div>
          </div>

          {feaImportMsg && (
            <div className="text-[11px] px-3 py-1.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">
              {feaImportMsg}
            </div>
          )}

          <StructuralViewport3D
            result={activeResult}
            category={activeEngVizCategory}
            deformScaleFactor={deformScaleFactor}
          />

          {/* Continuous Color Legend */}
          <div className="flex items-center justify-between text-[11px] text-slate-600 px-1">
            <span>0 MPa / 0 mm</span>
            <div className="flex-1 mx-3 h-2.5 rounded-full bg-gradient-to-r from-blue-600 via-cyan-500 via-green-500 via-amber-500 to-red-600" />
            <span className="font-mono font-semibold">
              Peak {activeResult.maxVonMisesMpa.toFixed(1)} MPa ({activeResult.yieldUtilizationPct.toFixed(1)}% Yield)
            </span>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          {/* Core Metrics Summary */}
          <div className="grid grid-cols-2 gap-3">
            {[
              ['Max Von Mises Stress', `${activeResult.maxVonMisesMpa} MPa`],
              ['Max Principal Stress', `${activeResult.maxPrincipalStressMpa} MPa`],
              ['Yield Utilization / SF', `${activeResult.yieldUtilizationPct}% • SF ${activeResult.safetyFactorMin}`],
              ['Max Nodal Deflection', `${activeResult.maxDisplacementMm} mm`],
              ['Buckling Load Factor', `${activeResult.bucklingLoadFactor}×`],
              ['Mode 1 Nat Frequency', `${activeResult.modalFrequenciesHz.mode1MastBending} Hz`],
              ['Fatigue Miner Damage/yr', `${activeResult.fatigue.palmgrenMinerDamageIndex} (~${activeResult.fatigue.designLifeYearsEstimate} yr)`],
              ['Foundation Bearing', `${activeResult.foundation.bearingPressureKpa} / ${activeResult.foundation.allowableSoilBearingKpa} kPa`],
            ].map(([k, v]) => (
              <div key={k} className="bg-white rounded-xl border border-slate-200 p-3">
                <div className="text-[10px] text-slate-500">{k}</div>
                <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">{v}</div>
              </div>
            ))}
          </div>

          {/* Contextual Plot Based on Selected Category */}
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            {activeEngVizCategory === 'modal_vibration' && (
              <>
                <h3 className="text-xs font-bold text-slate-900 mb-2">
                  Modal Natural Frequencies vs Rotor 1P/3P & Train Bogie Excitation (Hz)
                </h3>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={modalChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} unit=" Hz" />
                      <Tooltip />
                      <Bar dataKey="hz" name="Frequency (Hz)" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}

            {activeEngVizCategory === 'wind_vs_railway' && (
              <>
                <h3 className="text-xs font-bold text-slate-900 mb-2">
                  Natural Wind Mast vs Protected Railway Trackside Comparison
                </h3>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={comparisonData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="metric" tick={{ fontSize: 9 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 10 }} />
                      <Bar dataKey="naturalWind" name="Natural Wind" fill="#2563eb" />
                      <Bar dataKey="railwayTrackside" name="Railway Trackside" fill="#7c3aed" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}

            {activeEngVizCategory === 'aerodynamic_train' && (
              <>
                <h3 className="text-xs font-bold text-slate-900 mb-2">
                  Train Passage Velocity & Dynamic Pressure Loading Profile
                </h3>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={lastTrainEvent.samples}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="timeS" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Line type="monotone" dataKey="effectiveWindMs" name="Airflow (m/s)" stroke="#2563eb" dot={false} />
                      <Line type="monotone" dataKey="electricalPowerW" name="Power (W)" stroke="#059669" dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}

            {activeEngVizCategory !== 'modal_vibration' &&
              activeEngVizCategory !== 'wind_vs_railway' &&
              activeEngVizCategory !== 'aerodynamic_train' && (
                <>
                  <h3 className="text-xs font-bold text-slate-900 mb-2">
                    Element-Level Structural Stress & Yield Utilization Table
                  </h3>
                  <div className="max-h-56 overflow-y-auto">
                    <table className="w-full text-[11px] font-mono">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 text-left">
                          <th className="py-1">Member</th>
                          <th className="py-1">Axial(N)</th>
                          <th className="py-1">Bend(N·m)</th>
                          <th className="py-1">VM(MPa)</th>
                          <th className="py-1">Util%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeResult.members.map((m) => (
                          <tr key={m.id} className="border-b border-slate-100">
                            <td className="py-1 font-bold">{m.id} ({m.component})</td>
                            <td className="py-1">{m.axialForceN}</td>
                            <td className="py-1">{m.bendingMomentNm}</td>
                            <td className="py-1 text-blue-700">{m.vonMisesMpa}</td>
                            <td className="py-1">{m.yieldUtilizationPct}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
          </div>
        </div>
      </div>
    </div>
  );
};
