import React from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Eye,
  Flame,
  Gauge,
  Grid3X3,
  Layers,
  Palette,
  RefreshCw,
  Sun,
  Waves,
} from 'lucide-react';
import { useSimulationStore } from '../store/useSimulationStore';
import type { PrimaryVisualizationMode } from '../types/simulation';

interface RightModeToolbarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

const MODE_DEFS: {
  id: PrimaryVisualizationMode;
  label: string;
  tip: string;
  icon: React.ReactNode;
}[] = [
  {
    id: 'normal',
    label: 'Normal',
    tip: 'Natural morning daylight, realistic materials & smooth translucent blue wind curves',
    icon: <Eye className="w-4 h-4" />,
  },
  {
    id: 'velocity',
    label: 'Velocity',
    tip: 'Reduced-order velocity color field (m/s) across rotor & downstream wake (Not CFD)',
    icon: <Gauge className="w-4 h-4" />,
  },
  {
    id: 'pressure',
    label: 'Pressure',
    tip: 'Bernoulli-estimated pressure contour & blade ΔP distribution (Pa, Not CFD)',
    icon: <Droplets className="w-4 h-4" />,
  },
  {
    id: 'temperature',
    label: 'Thermal',
    tip: 'Heat-wave shimmer & thermal zones from modeled generator/bearing losses (°C)',
    icon: <Flame className="w-4 h-4" />,
  },
  {
    id: 'force',
    label: 'Force',
    tip: 'Physically derived Lift, Drag, Tangential, Radial & Resultant vectors on blades',
    icon: <ArrowUpRight className="w-4 h-4" />,
  },
  {
    id: 'torque',
    label: 'Torque',
    tip: 'Driving aerodynamic torque vs opposing generator counter-torque around shaft',
    icon: <RefreshCw className="w-4 h-4" />,
  },
  {
    id: 'wake',
    label: 'Wake',
    tip: 'Downstream expanding wake velocity-deficit envelope & helical wake flow',
    icon: <Waves className="w-4 h-4" />,
  },
  {
    id: 'material',
    label: 'Material',
    tip: 'Inspect segmented GLB & generator material assignments by color category',
    icon: <Palette className="w-4 h-4" />,
  },
  {
    id: 'wireframe',
    label: 'Wireframe',
    tip: 'Actual GLB 30,014-triangle mesh topology wireframe inspection',
    icon: <Grid3X3 className="w-4 h-4" />,
  },
  {
    id: 'lighting',
    label: 'Lighting',
    tip: 'Adjust morning sun angle, intensity & shadows to inspect surface shading',
    icon: <Sun className="w-4 h-4" />,
  },
];

export const RightModeToolbar: React.FC<RightModeToolbarProps> = ({
  collapsed,
  onToggleCollapse,
}) => {
  const visualizations = useSimulationStore((s) => s.visualizations);
  const telemetry = useSimulationStore((s) => s.telemetry);
  const wind = useSimulationStore((s) => s.wind);
  const setPrimaryMode = useSimulationStore((s) => s.setPrimaryMode);
  const setVisualization = useSimulationStore((s) => s.setVisualization);
  const setLighting = useSimulationStore((s) => s.setLighting);
  const restoreNormalMode = useSimulationStore((s) => s.restoreNormalMode);

  const activeMode = visualizations.primaryMode;

  if (collapsed) {
    return (
      <div className="absolute top-16 right-3 z-20">
        <button
          onClick={onToggleCollapse}
          title="Open Visualization Modes"
          className="bg-white/90 backdrop-blur-md border border-slate-200 shadow-sm rounded-xl p-2.5 text-purple-600 hover:bg-purple-50 flex items-center gap-1.5 text-xs font-medium cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5 text-slate-400" />
          <Layers className="w-4 h-4" />
          <span className="hidden sm:inline capitalize">{activeMode}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="absolute top-16 right-3 z-20 flex items-start gap-2.5 pointer-events-none">
      {/* Contextual Legend / Controls Card for the active mode */}
      <div className="pointer-events-auto bg-white/92 backdrop-blur-md border border-slate-200/90 shadow-md rounded-2xl p-3 w-58 text-xs space-y-2 max-h-[78vh] overflow-y-auto">
        {activeMode === 'normal' && (
          <>
            <div className="font-semibold text-slate-800">Airflow Appearance</div>
            <label className="flex items-center justify-between text-[11px] text-slate-700 cursor-pointer">
              <span>Show Wind Curves</span>
              <input
                id="normal-show-airflow"
                name="normalShowAirflow"
                type="checkbox"
                checked={visualizations.normalShowAirflow}
                onChange={(e) => setVisualization({ normalShowAirflow: e.target.checked })}
                className="accent-blue-600"
              />
            </label>
            <div>
              <div className="flex justify-between text-[10px] text-slate-600 mb-0.5">
                <span>Airflow Opacity</span>
                <span className="font-mono">{Math.round(visualizations.normalAirflowOpacity * 100)}%</span>
              </div>
              <input
                id="normal-airflow-opacity"
                name="normalAirflowOpacity"
                type="range"
                min={0.08}
                max={0.92}
                step={0.02}
                value={visualizations.normalAirflowOpacity}
                onChange={(e) => setVisualization({ normalAirflowOpacity: Number(e.target.value) })}
                className="w-full eng-slider"
              />
            </div>
            <div className="text-[10px] text-slate-500 leading-snug">
              Adjusts curve visibility only; wind physics remain unchanged.
            </div>
          </>
        )}

        {activeMode === 'velocity' && (
          <>
            <div className="font-semibold text-slate-800">3D Velocity Camera (m/s)</div>
            <div className="h-2.5 w-full rounded-full bg-gradient-to-r from-[#0d38eb] via-[#0fd9f2] via-[#26e040] via-[#f7d614] to-[#f52e14]" />
            <div className="flex justify-between text-[10px] font-mono text-slate-600">
              <span>0</span>
              <span>{(wind.speedMs * 0.5).toFixed(1)}</span>
              <span>{wind.speedMs.toFixed(1)}</span>
              <span>30 m/s</span>
            </div>
            <div className="text-[10px] text-slate-500 leading-snug">
              Reduced-order 3D volumetric velocity & wake deficit field (Not CFD).
            </div>
          </>
        )}

        {activeMode === 'pressure' && (
          <>
            <div className="font-semibold text-slate-800">3D Gauge Pressure ΔP (Pa)</div>
            <div className="h-2.5 w-full rounded-full bg-gradient-to-r from-[#0d38eb] via-[#0fd9f2] via-[#26e040] via-[#f7d614] to-[#f52e14]" />
            <div className="flex justify-between text-[10px] font-mono text-slate-600">
              <span>-{Math.round(0.5 * telemetry.airDensityKgM3 * wind.speedMs * wind.speedMs)} Pa</span>
              <span>0 (Amb)</span>
              <span>+{Math.round(0.5 * telemetry.airDensityKgM3 * wind.speedMs * wind.speedMs)} Pa</span>
            </div>
            <div className="text-[10px] text-slate-500 leading-snug">
              Estimated 3D gauge pressure relative to ambient via Bernoulli momentum model (Not CFD).
            </div>
          </>
        )}

        {activeMode === 'temperature' && (
          <>
            <div className="font-semibold text-slate-800">3D Thermal Camera (°C)</div>
            <div className="h-2.5 w-full rounded-full bg-gradient-to-r from-[#241f85] via-[#1fd1d1] via-[#fad124] to-[#ffebdb]" />
            <div className="flex justify-between text-[10px] font-mono text-slate-600">
              <span>Min {telemetry.ambientTempC.toFixed(0)}°</span>
              <span>Amb {telemetry.ambientTempC.toFixed(0)}°</span>
              <span>Max {(telemetry.ambientTempC + 45).toFixed(0)}°</span>
            </div>
            <div className="space-y-0.5 text-[10px] font-mono pt-1 border-t border-slate-100">
              <div className="flex justify-between"><span className="text-slate-500">Ambient Air:</span><span>{telemetry.ambientTempC.toFixed(1)} °C</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Bearings:</span><span className="text-amber-700">{(telemetry.bearingTempC + visualizations.thermalScenarioBoostC * 0.65).toFixed(1)} °C</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Generator:</span><span className="text-rose-700">{(telemetry.generatorTempC + visualizations.thermalScenarioBoostC).toFixed(1)} °C</span></div>
            </div>
            <div className="pt-1 border-t border-slate-100">
              <div className="flex justify-between text-[10px] text-slate-600 mb-0.5">
                <span>Thermal Load ΔT</span>
                <span className="font-mono">+{visualizations.thermalScenarioBoostC}°C</span>
              </div>
              <input
                id="thermal-boost-slider"
                name="thermalScenarioBoostC"
                type="range"
                min={0}
                max={40}
                value={visualizations.thermalScenarioBoostC}
                onChange={(e) => setVisualization({ thermalScenarioBoostC: Number(e.target.value) })}
                className="w-full eng-slider"
              />
            </div>
            <div className="text-[10px] text-slate-500 leading-snug">
              Estimated 3D thermal camera view from friction & I²R generator losses; air stays near ambient.
            </div>
          </>
        )}

        {activeMode === 'force' && (
          <>
            <div className="font-semibold text-slate-800">3D Force Vectors</div>
            <div className="space-y-1 text-[11px]">
              {[
                { key: 'forceShowWindDir' as const, label: 'Wind Direction', dot: 'bg-sky-600' },
                { key: 'forceShowRotationDir' as const, label: 'Rotor Spin Dir', dot: 'bg-cyan-500' },
                { key: 'forceShowLift' as const, label: 'Lift Force', dot: 'bg-emerald-500' },
                { key: 'forceShowDrag' as const, label: 'Drag Force', dot: 'bg-rose-500' },
                { key: 'forceShowTangential' as const, label: 'Tangential Force', dot: 'bg-blue-600' },
                { key: 'forceShowRadial' as const, label: 'Radial Force', dot: 'bg-purple-600' },
                { key: 'forceShowResultant' as const, label: 'Resultant Force', dot: 'bg-amber-500' },
                { key: 'forceShowTorqueDir' as const, label: 'Torque Indicator', dot: 'bg-indigo-600' },
              ].map((f) => (
                <label key={f.key} className="flex items-center justify-between cursor-pointer">
                  <span className="flex items-center gap-1.5 text-slate-700">
                    <span className={`w-2.5 h-2.5 rounded-full ${f.dot}`} />
                    {f.label}
                  </span>
                  <input
                    id={`toggle-${f.key}`}
                    name={f.key}
                    type="checkbox"
                    checked={Boolean(visualizations[f.key])}
                    onChange={(e) => setVisualization({ [f.key]: e.target.checked })}
                    className="accent-blue-600"
                  />
                </label>
              ))}
            </div>
            <div className="pt-1.5 border-t border-slate-100 space-y-1.5">
              <div>
                <div className="flex justify-between text-[10px] text-slate-600 mb-0.5">
                  <span>Arrow Scale</span>
                  <span className="font-mono">{visualizations.forceArrowScale.toFixed(1)}×</span>
                </div>
                <input
                  id="force-arrow-scale"
                  name="forceArrowScale"
                  type="range"
                  min={0.4}
                  max={2.2}
                  step={0.1}
                  value={visualizations.forceArrowScale}
                  onChange={(e) => setVisualization({ forceArrowScale: Number(e.target.value) })}
                  className="w-full eng-slider"
                />
              </div>
              <div>
                <div className="flex justify-between text-[10px] text-slate-600 mb-0.5">
                  <span>Arrow Thickness</span>
                  <span className="font-mono">{visualizations.forceArrowThickness.toFixed(1)}×</span>
                </div>
                <input
                  id="force-arrow-thickness"
                  name="forceArrowThickness"
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.1}
                  value={visualizations.forceArrowThickness}
                  onChange={(e) => setVisualization({ forceArrowThickness: Number(e.target.value) })}
                  className="w-full eng-slider"
                />
              </div>
            </div>
          </>
        )}

        {activeMode === 'torque' && (
          <>
            <div className="font-semibold text-slate-800">Shaft Torque Balance</div>
            <div className="space-y-1 text-[11px] font-mono">
              <div className="flex justify-between text-blue-700"><span>T_aero:</span><span>{telemetry.aerodynamicTorqueNm.toFixed(2)} N·m</span></div>
              <div className="flex justify-between text-purple-700"><span>T_gen:</span><span>-{telemetry.generatorCounterTorqueNm.toFixed(2)} N·m</span></div>
              <div className="flex justify-between text-slate-500"><span>T_fric:</span><span>-{telemetry.frictionTorqueNm.toFixed(2)} N·m</span></div>
              <div className="flex justify-between font-semibold border-t border-slate-100 pt-1 text-slate-900">
                <span>T_net:</span><span>{telemetry.netTorqueNm.toFixed(2)} N·m</span>
              </div>
            </div>
          </>
        )}

        {activeMode === 'wake' && (
          <>
            <div className="font-semibold text-slate-800">3D Downstream Wake</div>
            <div className="text-[10px] text-slate-600 leading-snug">
              Estimated 3D volumetric wake deficit, helical tip vortex swirl & downstream recovery at TSR {telemetry.tsr.toFixed(2)} (Not CFD).
            </div>
          </>
        )}

        {activeMode === 'material' && (
          <>
            <div className="font-semibold text-slate-800">Material Assignments</div>
            <div className="space-y-1 text-[10px]">
              {[
                ['Composite Spiral Blades', 'bg-blue-500'],
                ['Aluminum Hub Sleeve', 'bg-purple-500'],
                ['Alloy Steel Shaft', 'bg-cyan-500'],
                ['Coated Steel Cradle', 'bg-slate-600'],
                ['Bearing Housing', 'bg-emerald-500'],
                ['Nacelle / Receiver', 'bg-amber-500'],
              ].map(([name, cls]) => (
                <div key={name} className="flex items-center gap-2 text-slate-700">
                  <span className={`w-2.5 h-2.5 rounded-sm ${cls}`} />
                  <span>{name}</span>
                </div>
              ))}
            </div>
          </>
        )}

        {activeMode === 'wireframe' && (
          <>
            <div className="font-semibold text-slate-800">Mesh Wireframe</div>
            <div className="text-[10px] text-slate-600">
              Displaying original 30,014-triangle GLB mesh topology & coupled generator wireframe.
            </div>
          </>
        )}

        {activeMode === 'lighting' && (
          <>
            <div className="font-semibold text-slate-800">Morning Lighting</div>
            <div className="space-y-2 text-[10px]">
              <div>
                <div className="flex justify-between text-slate-600 mb-0.5">
                  <span>Sun Azimuth</span>
                  <span className="font-mono">{visualizations.lighting.sunAzimuthDeg}°</span>
                </div>
                <input
                  id="sun-azimuth-slider"
                  name="sunAzimuthDeg"
                  type="range"
                  min={0}
                  max={360}
                  value={visualizations.lighting.sunAzimuthDeg}
                  onChange={(e) => setLighting({ sunAzimuthDeg: Number(e.target.value) })}
                  className="w-full eng-slider"
                />
              </div>
              <div>
                <div className="flex justify-between text-slate-600 mb-0.5">
                  <span>Sun Elevation</span>
                  <span className="font-mono">{visualizations.lighting.sunElevationDeg}°</span>
                </div>
                <input
                  id="sun-elevation-slider"
                  name="sunElevationDeg"
                  type="range"
                  min={8}
                  max={75}
                  value={visualizations.lighting.sunElevationDeg}
                  onChange={(e) => setLighting({ sunElevationDeg: Number(e.target.value) })}
                  className="w-full eng-slider"
                />
              </div>
              <label className="flex items-center justify-between text-slate-700 cursor-pointer">
                <span>Cast Soft Shadows</span>
                <input
                  id="lighting-shadows-toggle"
                  name="shadowsEnabled"
                  type="checkbox"
                  checked={visualizations.lighting.shadowsEnabled}
                  onChange={(e) => setLighting({ shadowsEnabled: e.target.checked })}
                  className="accent-blue-600"
                />
              </label>
            </div>
          </>
        )}
      </div>

      {/* Mode Switcher Toolbar */}
      <aside className="pointer-events-auto bg-white/90 backdrop-blur-md border border-slate-200/90 shadow-md rounded-2xl p-1.5 flex flex-col gap-0.5 w-28">
        <div className="px-1.5 py-1 flex items-center justify-between border-b border-slate-100 mb-0.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Modes
          </span>
          <button
            onClick={onToggleCollapse}
            title="Collapse Modes"
            className="p-0.5 rounded hover:bg-slate-100 text-slate-400 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {MODE_DEFS.map((m) => {
          const active = activeMode === m.id;
          return (
            <button
              key={m.id}
              title={m.tip}
              onClick={() => setPrimaryMode(m.id)}
              className={`px-2 py-1.5 rounded-xl flex items-center gap-2 text-[11px] font-medium transition-all cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700'
              }`}
            >
              {m.icon}
              <span>{m.label}</span>
            </button>
          );
        })}

        {activeMode !== 'normal' && (
          <button
            onClick={restoreNormalMode}
            className="mt-1 py-1 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-[10px] font-medium text-slate-700 cursor-pointer"
          >
            Restore Normal
          </button>
        )}
      </aside>
    </div>
  );
};
