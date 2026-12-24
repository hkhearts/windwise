import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  Wind,
} from 'lucide-react';
import { useSimulationStore } from '../store/useSimulationStore';
import { ATMOSPHERE_PRESETS } from '../physics/atmosphere';
import { calibrateModelParameters, compareMeasurementsToModel } from '../physics/calibration';
import type { AeroModelMode, AtmospherePreset, AxisName, ElectricalLoadType } from '../types/simulation';

interface LeftControlPanelProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const LeftControlPanel: React.FC<LeftControlPanelProps> = ({
  collapsed,
  onToggleCollapse,
}) => {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [advTab, setAdvTab] = useState<'atmo' | 'aero' | 'gen' | 'cal'>('atmo');
  const [calWind, setCalWind] = useState('8.5');
  const [calRpm, setCalRpm] = useState('185');
  const [calPower, setCalPower] = useState('130');
  const [calMsg, setCalMsg] = useState<string | null>(null);

  const status = useSimulationStore((s) => s.status);
  const wind = useSimulationStore((s) => s.wind);
  const atmosphere = useSimulationStore((s) => s.atmosphere);
  const geometry = useSimulationStore((s) => s.geometry);
  const aero = useSimulationStore((s) => s.aero);
  const dynamics = useSimulationStore((s) => s.dynamics);
  const generator = useSimulationStore((s) => s.generator);
  const telemetry = useSimulationStore((s) => s.telemetry);
  const calibrations = useSimulationStore((s) => s.calibrations);

  const setWind = useSimulationStore((s) => s.setWind);
  const setAtmosphere = useSimulationStore((s) => s.setAtmosphere);
  const applyAtmospherePreset = useSimulationStore((s) => s.applyAtmospherePreset);
  const setGeometry = useSimulationStore((s) => s.setGeometry);
  const applyScalePreset = useSimulationStore((s) => s.applyScalePreset);
  const setAero = useSimulationStore((s) => s.setAero);
  const setDynamics = useSimulationStore((s) => s.setDynamics);
  const setGenerator = useSimulationStore((s) => s.setGenerator);
  const togglePauseResume = useSimulationStore((s) => s.togglePauseResume);
  const resetSimulation = useSimulationStore((s) => s.resetSimulation);
  const restartSimulation = useSimulationStore((s) => s.restartSimulation);
  const addCalibration = useSimulationStore((s) => s.addCalibration);
  const removeCalibration = useSimulationStore((s) => s.removeCalibration);
  const resetAeroCalibrationDefaults = useSimulationStore((s) => s.resetAeroCalibrationDefaults);

  const comparisons = useMemo(
    () =>
      compareMeasurementsToModel(calibrations, {
        wind,
        atmosphere,
        geometry,
        aero,
        dynamics,
        generator,
      }),
    [calibrations, wind, atmosphere, geometry, aero, dynamics, generator]
  );

  if (collapsed) {
    return (
      <div className="absolute top-16 left-3 z-20">
        <button
          onClick={onToggleCollapse}
          title="Open Simulation Controls"
          className="bg-white/90 backdrop-blur-md border border-slate-200 shadow-sm rounded-xl p-2.5 text-blue-600 hover:bg-blue-50 flex items-center gap-1.5 text-xs font-medium cursor-pointer"
        >
          <Wind className="w-4 h-4" />
          <span className="hidden sm:inline">Controls</span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
        </button>
      </div>
    );
  }

  const rad = ((wind.directionDeg - 90) * Math.PI) / 180;
  const cx = 34 + Math.cos(rad) * 22;
  const cy = 34 + Math.sin(rad) * 22;

  return (
    <aside className="absolute top-16 left-3 bottom-16 w-72 sm:w-76 z-20 pointer-events-none flex flex-col">
      <div className="pointer-events-auto bg-white/90 backdrop-blur-md border border-slate-200/90 shadow-md rounded-2xl flex flex-col max-h-full overflow-hidden">
        {/* Header */}
        <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <Wind className="w-4 h-4 text-blue-600" />
            <span>Simulation Controls</span>
          </div>
          <button
            onClick={onToggleCollapse}
            title="Collapse Controls"
            className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Controls */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5 text-xs">
          {/* Wind Speed */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="wind-speed-input" className="font-medium text-slate-700">
                Wind Speed
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="wind-speed-input"
                  type="number"
                  min={0}
                  max={30}
                  step={0.1}
                  value={wind.speedMs}
                  onChange={(e) =>
                    setWind({ speedMs: Math.max(0, Math.min(30, Number(e.target.value) || 0)) })
                  }
                  className="w-14 bg-slate-50 border border-slate-200 rounded-lg px-1.5 py-0.5 text-right font-mono text-blue-700 font-semibold"
                />
                <span className="text-[11px] text-slate-500 font-mono">m/s</span>
              </div>
            </div>
            <input
              id="wind-speed-slider"
              name="windSpeedSlider"
              aria-label="Wind Speed Slider"
              type="range"
              min={0}
              max={30}
              step={0.1}
              value={wind.speedMs}
              onChange={(e) => setWind({ speedMs: Number(e.target.value) })}
              className="w-full eng-slider"
            />
            <div className="flex gap-1 pt-0.5">
              {[0, 4, 8.5, 12, 18, 25].map((v) => (
                <button
                  key={v}
                  onClick={() => setWind({ speedMs: v })}
                  className={`flex-1 py-0.5 rounded-md text-[10px] font-mono border transition-colors cursor-pointer ${
                    Math.abs(wind.speedMs - v) < 0.15
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-blue-50'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          {/* Wind Direction */}
          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="wind-dir-input" className="font-medium text-slate-700">
                Wind Direction
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="wind-dir-input"
                  type="number"
                  min={0}
                  max={360}
                  value={wind.directionDeg}
                  onChange={(e) =>
                    setWind({ directionDeg: ((Number(e.target.value) || 0) % 360 + 360) % 360 })
                  }
                  className="w-14 bg-slate-50 border border-slate-200 rounded-lg px-1.5 py-0.5 text-right font-mono text-purple-700 font-semibold"
                />
                <span className="text-[11px] text-slate-500 font-mono">°</span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <svg width="68" height="68" className="shrink-0 bg-slate-50 rounded-full border border-slate-200">
                <circle cx="34" cy="34" r="28" fill="none" stroke="#e2e8f0" strokeWidth="1.5" />
                <text x="34" y="11" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">N</text>
                <text x="60" y="37" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">E</text>
                <text x="34" y="63" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">S</text>
                <text x="8" y="37" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">W</text>
                <line x1="34" y1="34" x2={cx} y2={cy} stroke="#7c3aed" strokeWidth="2.5" strokeLinecap="round" />
                <circle cx={cx} cy={cy} r="3.5" fill="#2563eb" />
                <circle cx="34" cy="34" r="2.5" fill="#64748b" />
              </svg>
              <div className="flex-1 space-y-1.5">
                <input
                  id="wind-direction-slider"
                  name="windDirectionSlider"
                  aria-label="Wind Direction Slider"
                  type="range"
                  min={0}
                  max={360}
                  step={1}
                  value={wind.directionDeg}
                  onChange={(e) => setWind({ directionDeg: Number(e.target.value) })}
                  className="w-full eng-slider"
                />
                <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={wind.autoYawToWind}
                    onChange={(e) => setWind({ autoYawToWind: e.target.checked })}
                    className="accent-purple-600"
                  />
                  <span>Auto-yaw into wind</span>
                </label>
              </div>
            </div>
          </div>

          {/* Playback & Clock */}
          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="flex gap-1.5">
              <button
                onClick={togglePauseResume}
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
              >
                {status === 'running' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {status === 'running' ? 'Pause' : 'Play'}
              </button>
              <button
                onClick={resetSimulation}
                title="Reset Simulation"
                className="py-1.5 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
              <button
                onClick={restartSimulation}
                title="Fresh Startup Run"
                className="py-1.5 px-2.5 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 font-medium cursor-pointer"
              >
                Restart
              </button>
            </div>

            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-600 flex items-center gap-1">
                <Gauge className="w-3.5 h-3.5 text-slate-400" />
                Clock Speed
              </span>
              <div className="flex items-center gap-1.5">
                {dynamics.speedMultiplier !== 1 && (
                  <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 text-[9px] font-semibold">
                    ACCEL
                  </span>
                )}
                <select
                  aria-label="Simulation Speed"
                  value={dynamics.speedMultiplier}
                  onChange={(e) => setDynamics({ speedMultiplier: Number(e.target.value) })}
                  className="bg-slate-50 border border-slate-200 rounded-md px-1.5 py-0.5 font-mono text-slate-700"
                >
                  <option value={0.5}>0.5×</option>
                  <option value={1}>1× Real-time</option>
                  <option value={2}>2× Fast</option>
                  <option value={5}>5× Fast</option>
                </select>
              </div>
            </div>
          </div>

          {/* Collapsible Advanced Engineering Settings */}
          <div className="pt-2 border-t border-slate-100">
            <button
              onClick={() => setAdvancedOpen((o) => !o)}
              className="w-full py-1.5 px-2 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-purple-600" />
                Advanced Settings
              </span>
              {advancedOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {advancedOpen && (
              <div className="mt-2.5 space-y-3">
                <div className="grid grid-cols-4 gap-1 bg-slate-100 p-0.5 rounded-lg text-[10px] font-medium">
                  {[
                    { id: 'atmo', label: 'Env' },
                    { id: 'aero', label: 'Aero' },
                    { id: 'gen', label: 'Gen' },
                    { id: 'cal', label: 'Cal' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setAdvTab(t.id as 'atmo' | 'aero' | 'gen' | 'cal')}
                      className={`py-1 rounded-md cursor-pointer ${
                        advTab === t.id
                          ? 'bg-white text-blue-700 shadow-xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {advTab === 'atmo' && (
                  <div className="space-y-2">
                    <select
                      aria-label="Atmosphere Preset"
                      value={atmosphere.preset}
                      onChange={(e) => {
                        const v = e.target.value as AtmospherePreset;
                        if (v !== 'custom') applyAtmospherePreset(v);
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px]"
                    >
                      {Object.entries(ATMOSPHERE_PRESETS).map(([k, v]) => (
                        <option key={k} value={k}>{v.label}</option>
                      ))}
                      <option value="custom">Custom State</option>
                    </select>
                    <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                      <div>
                        <span className="text-slate-500 block">Temp (°C)</span>
                        <input
                          type="number"
                          value={atmosphere.temperatureC}
                          onChange={(e) => setAtmosphere({ temperatureC: Number(e.target.value) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded px-1.5 py-1 font-mono"
                        />
                      </div>
                      <div>
                        <span className="text-slate-500 block">Density ρ (kg/m³)</span>
                        <input
                          type="number"
                          step={0.01}
                          disabled={!atmosphere.manualDensityOverride}
                          value={atmosphere.manualDensityOverride ? atmosphere.manualDensityKgM3 : Number(telemetry.airDensityKgM3.toFixed(4))}
                          onChange={(e) => setAtmosphere({ manualDensityKgM3: Number(e.target.value) || 1.225 })}
                          className="w-full bg-slate-50 border border-slate-200 rounded px-1.5 py-1 font-mono disabled:opacity-70"
                        />
                      </div>
                    </div>
                    <label className="flex items-center gap-1.5 text-[10px] text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={atmosphere.manualDensityOverride}
                        onChange={(e) => setAtmosphere({ manualDensityOverride: e.target.checked })}
                        className="accent-blue-600"
                      />
                      <span>Manual ρ override</span>
                    </label>

                    <div className="pt-1 border-t border-slate-100 space-y-1.5">
                      <span className="text-[10px] font-semibold text-slate-600 block">Scale & Swept Area</span>
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          onClick={() => applyScalePreset('full_scale_liam_f1')}
                          className={`py-1 rounded text-[10px] border cursor-pointer ${
                            geometry.scalePreset === 'full_scale_liam_f1'
                              ? 'bg-blue-50 border-blue-300 text-blue-700 font-medium'
                              : 'bg-slate-50 border-slate-200 text-slate-600'
                          }`}
                        >
                          1.50 m Urban
                        </button>
                        <button
                          onClick={() => applyScalePreset('glb_native')}
                          className={`py-1 rounded text-[10px] border cursor-pointer ${
                            geometry.scalePreset === 'glb_native'
                              ? 'bg-blue-50 border-blue-300 text-blue-700 font-medium'
                              : 'bg-slate-50 border-slate-200 text-slate-600'
                          }`}
                        >
                          0.199 m GLB
                        </button>
                      </div>
                      <select
                        aria-label="Swept Area Formula"
                        value={geometry.sweptAreaMode}
                        onChange={(e) =>
                          setGeometry({ sweptAreaMode: e.target.value as 'circular_axial' | 'rectangular_vertical' })
                        }
                        className="w-full bg-slate-50 border border-slate-200 rounded px-1.5 py-1 text-[10px]"
                      >
                        <option value="circular_axial">Axial Disk A = πR² ({telemetry.sweptAreaM2.toFixed(3)} m²)</option>
                        <option value="rectangular_vertical">Vertical Projected A = D×H</option>
                      </select>
                      <select
                        aria-label="Rotational Axis"
                        value={geometry.axisOverride}
                        onChange={(e) => setGeometry({ axisOverride: e.target.value as AxisName })}
                        className="w-full bg-slate-50 border border-slate-200 rounded px-1.5 py-1 text-[10px]"
                      >
                        <option value="x">Shaft Axis: X (Auto-detected GLB)</option>
                        <option value="y">Shaft Axis: Y Override</option>
                        <option value="z">Shaft Axis: Z Override</option>
                      </select>
                    </div>
                  </div>
                )}

                {advTab === 'aero' && (
                  <div className="space-y-2 text-[10px]">
                    <select
                      aria-label="Aerodynamic Model"
                      value={aero.modelMode}
                      onChange={(e) => setAero({ modelMode: e.target.value as AeroModelMode })}
                      className="w-full bg-slate-50 border border-slate-200 rounded px-2 py-1 text-[11px]"
                    >
                      <option value="hybrid">Hybrid Spiral (Drag + Lift)</option>
                      <option value="drag">Drag-Dominant (Spiral Scoop)</option>
                      <option value="lift">Lift-Dominant (Blade Element)</option>
                    </select>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <span className="text-slate-500 block">Prelim CL_max</span>
                        <input
                          type="number"
                          step={0.05}
                          value={aero.clMax}
                          onChange={(e) => setAero({ clMax: Number(e.target.value) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded px-1.5 py-1 font-mono"
                        />
                      </div>
                      <div>
                        <span className="text-slate-500 block">Prelim CD</span>
                        <input
                          type="number"
                          step={0.05}
                          value={aero.cdDrag}
                          onChange={(e) => setAero({ cdDrag: Number(e.target.value) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded px-1.5 py-1 font-mono"
                        />
                      </div>
                      <div>
                        <span className="text-slate-500 block">Inertia (kg·m²)</span>
                        <input
                          type="number"
                          step={0.1}
                          min={0.001}
                          value={dynamics.rotorInertiaKgM2}
                          onChange={(e) => setDynamics({ rotorInertiaKgM2: Math.max(0.001, Number(e.target.value)) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded px-1.5 py-1 font-mono"
                        />
                      </div>
                      <div>
                        <span className="text-slate-500 block">Friction (N·m)</span>
                        <input
                          type="number"
                          step={0.01}
                          min={0}
                          value={dynamics.bearingFrictionNm}
                          onChange={(e) => setDynamics({ bearingFrictionNm: Math.max(0, Number(e.target.value)) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded px-1.5 py-1 font-mono"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {advTab === 'gen' && (
                  <div className="space-y-2 text-[10px]">
                    <select
                      aria-label="Electrical Load Type"
                      value={generator.loadType}
                      onChange={(e) => setGenerator({ loadType: e.target.value as ElectricalLoadType })}
                      className="w-full bg-slate-50 border border-slate-200 rounded px-2 py-1 text-[11px]"
                    >
                      <option value="resistive">Variable Resistive Load</option>
                      <option value="battery">24V Battery Charger</option>
                      <option value="constant_power">MPPT Receiver Load</option>
                    </select>
                    {generator.loadType !== 'battery' && (
                      <div>
                        <div className="flex justify-between mb-0.5">
                          <span className="text-slate-500">Load Resistance (Lower = Heavier)</span>
                          <span className="font-mono text-purple-700 font-semibold">{generator.loadResistanceOhm.toFixed(1)} Ω</span>
                        </div>
                        <input
                          type="range"
                          min={1.5}
                          max={40}
                          step={0.5}
                          value={generator.loadResistanceOhm}
                          onChange={(e) => setGenerator({ loadResistanceOhm: Number(e.target.value) })}
                          className="w-full eng-slider"
                        />
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <span className="text-slate-500 block">Rated Power (W)</span>
                        <input
                          type="number"
                          step={50}
                          value={generator.ratedPowerW}
                          onChange={(e) => setGenerator({ ratedPowerW: Math.max(10, Number(e.target.value)) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded px-1.5 py-1 font-mono"
                        />
                      </div>
                      <div>
                        <span className="text-slate-500 block">Gen Peak η</span>
                        <input
                          type="number"
                          step={0.01}
                          min={0.3}
                          max={0.96}
                          value={generator.peakEfficiency}
                          onChange={(e) => setGenerator({ peakEfficiency: Math.min(0.96, Math.max(0.3, Number(e.target.value))) })}
                          className="w-full bg-slate-50 border border-slate-200 rounded px-1.5 py-1 font-mono"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {advTab === 'cal' && (
                  <div className="space-y-2 text-[10px]">
                    <div className="grid grid-cols-3 gap-1">
                      <input
                        type="number"
                        placeholder="m/s"
                        value={calWind}
                        onChange={(e) => setCalWind(e.target.value)}
                        className="bg-slate-50 border border-slate-200 rounded px-1 py-1 font-mono"
                      />
                      <input
                        type="number"
                        placeholder="RPM"
                        value={calRpm}
                        onChange={(e) => setCalRpm(e.target.value)}
                        className="bg-slate-50 border border-slate-200 rounded px-1 py-1 font-mono"
                      />
                      <input
                        type="number"
                        placeholder="W"
                        value={calPower}
                        onChange={(e) => setCalPower(e.target.value)}
                        className="bg-slate-50 border border-slate-200 rounded px-1 py-1 font-mono"
                      />
                    </div>
                    <div className="flex gap-1">
                      <button
                        onClick={() =>
                          addCalibration({
                            id: `cal_${Date.now()}`,
                            label: `${calWind} m/s`,
                            windSpeedMs: Number(calWind) || 0,
                            measuredRpm: Number(calRpm) || 0,
                            measuredElecPowerW: calPower ? Number(calPower) : undefined,
                            timestamp: new Date().toLocaleTimeString(),
                          })
                        }
                        className="flex-1 py-1 rounded bg-blue-50 text-blue-700 border border-blue-200 font-medium cursor-pointer"
                      >
                        Add Meas.
                      </button>
                      <button
                        onClick={() => {
                          const r = calibrateModelParameters(calibrations, {
                            wind,
                            atmosphere,
                            geometry,
                            aero,
                            dynamics,
                            generator,
                          });
                          setAero(r.aero);
                          setDynamics(r.dynamics);
                          setGenerator(r.generator);
                          setCalMsg(`Fitted RMS err: ${r.rmsRpmError.toFixed(1)} RPM`);
                        }}
                        className="flex-1 py-1 rounded bg-purple-50 text-purple-700 border border-purple-200 font-medium cursor-pointer"
                      >
                        Auto-Fit
                      </button>
                      <button
                        onClick={() => {
                          resetAeroCalibrationDefaults();
                          setCalMsg('Defaults restored');
                        }}
                        className="px-2 py-1 rounded bg-slate-100 text-slate-600 cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                    {comparisons.map((c) => (
                      <div key={c.measurementId} className="flex justify-between items-center bg-slate-50 px-1.5 py-0.5 rounded">
                        <span>{c.label}: {c.measuredRpm}/{c.predictedRpm.toFixed(0)} RPM</span>
                        <button onClick={() => removeCalibration(c.measurementId)} className="text-rose-500 cursor-pointer">×</button>
                      </div>
                    ))}
                    {calMsg && <div className="text-blue-700 font-mono">{calMsg}</div>}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
