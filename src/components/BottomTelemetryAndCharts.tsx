import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Download,
  Pause,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import { useSimulationStore } from '../store/useSimulationStore';
import { evaluateAerodynamics } from '../physics/aerodynamics';
import { computeAirDensity, computeDynamicViscosity } from '../physics/atmosphere';
import { solveSteadyStateForWind } from '../physics/simulationStep';

interface BottomTelemetryProps {
  telemetryExpanded: boolean;
  onToggleTelemetry: () => void;
  chartsOpen: boolean;
  onToggleCharts: () => void;
}

type ChartTab = 'timeseries' | 'rotor_angle' | 'power_curve' | 'comparison';

export const BottomTelemetryAndCharts: React.FC<BottomTelemetryProps> = ({
  telemetryExpanded,
  onToggleTelemetry,
  chartsOpen,
  onToggleCharts,
}) => {
  const [chartTab, setChartTab] = useState<ChartTab>('timeseries');
  const [showFullMetrics, setShowFullMetrics] = useState(false);

  const wind = useSimulationStore((s) => s.wind);
  const telemetry = useSimulationStore((s) => s.telemetry);
  const atmosphere = useSimulationStore((s) => s.atmosphere);
  const geometry = useSimulationStore((s) => s.geometry);
  const aero = useSimulationStore((s) => s.aero);
  const dynamics = useSimulationStore((s) => s.dynamics);
  const generator = useSimulationStore((s) => s.generator);
  const history = useSimulationStore((s) => s.history);
  const historyTimeWindowS = useSimulationStore((s) => s.historyTimeWindowS);
  const chartsPaused = useSimulationStore((s) => s.chartsPaused);

  const setChartsPaused = useSimulationStore((s) => s.setChartsPaused);
  const setHistoryTimeWindowS = useSimulationStore((s) => s.setHistoryTimeWindowS);
  const clearHistory = useSimulationStore((s) => s.clearHistory);

  const windowedHistory = useMemo(() => {
    if (history.length === 0) return [];
    const latest = history[history.length - 1].timeS;
    return history.filter((p) => p.timeS >= latest - historyTimeWindowS);
  }, [history, historyTimeWindowS]);

  const angleData = useMemo(() => {
    if (!chartsOpen || chartTab !== 'rotor_angle') return [];
    const rho = computeAirDensity(atmosphere);
    const mu = computeDynamicViscosity(atmosphere.temperatureC);
    const pts = [];
    for (let deg = 0; deg <= 360; deg += 10) {
      const res = evaluateAerodynamics({
        rotorAngleRad: (deg * Math.PI) / 180,
        omegaRadS: telemetry.omegaRadS,
        wind,
        geometry,
        aero,
        airDensityKgM3: rho,
        dynamicViscosityPaS: mu,
      });
      pts.push({
        angleDeg: deg,
        rotorTorqueNm: Number(res.aerodynamicTorqueNm.toFixed(3)),
        blade1ForceN: Number((res.blades[0]?.tangentialForceN ?? 0).toFixed(2)),
      });
    }
    return pts;
  }, [chartsOpen, chartTab, wind, atmosphere, geometry, aero, telemetry.omegaRadS]);

  const powerCurveData = useMemo(() => {
    if (!chartsOpen || chartTab !== 'power_curve') return [];
    const pts = [];
    for (let v = 0; v <= 30; v += 2) {
      const st = solveSteadyStateForWind(v, {
        wind,
        atmosphere,
        geometry,
        aero,
        dynamics,
        generator,
      });
      pts.push({
        windMs: v,
        mechPowerW: Number(st.shaftPowerW.toFixed(1)),
        elecPowerW: Number(st.electricalOutputPowerW.toFixed(1)),
      });
    }
    return pts;
  }, [chartsOpen, chartTab, wind, atmosphere, geometry, aero, dynamics, generator]);

  const compareData = useMemo(() => {
    if (!chartsOpen || chartTab !== 'comparison') return [];
    return [5, 8.5, 12, 16].map((v) => {
      const h = solveSteadyStateForWind(v, { wind, atmosphere, geometry, aero: { ...aero, modelMode: 'hybrid' }, dynamics, generator });
      const d = solveSteadyStateForWind(v, { wind, atmosphere, geometry, aero: { ...aero, modelMode: 'drag' }, dynamics, generator });
      const l = solveSteadyStateForWind(v, { wind, atmosphere, geometry, aero: { ...aero, modelMode: 'lift' }, dynamics, generator });
      return {
        windLabel: `${v} m/s`,
        hybridW: Number(h.electricalOutputPowerW.toFixed(1)),
        dragW: Number(d.electricalOutputPowerW.toFixed(1)),
        liftW: Number(l.electricalOutputPowerW.toFixed(1)),
      };
    });
  }, [chartsOpen, chartTab, wind, atmosphere, geometry, aero, dynamics, generator]);

  const handleExportCsv = () => {
    if (history.length === 0) return;
    const headers = ['time_s', 'wind_ms', 'rpm', 'aero_torque_nm', 'gen_torque_nm', 'mech_w', 'elec_w', 'cp', 'energy_wh'];
    const rows = history.map((p) =>
      [p.timeS, p.windSpeedMs, p.rpm, p.aeroTorqueNm, p.genTorqueNm, p.mechPowerW, p.elecPowerW, p.cp, p.energyWh].join(',')
    );
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aerospira-telemetry-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const lightTooltip = {
    backgroundColor: '#ffffff',
    border: '1px solid #cbd5e1',
    borderRadius: '8px',
    fontSize: '11px',
    color: '#0f172a',
  };

  return (
    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 max-w-[94vw] pointer-events-none">
      {/* Floating White Chart Drawer (only when requested) */}
      {chartsOpen && (
        <div className="pointer-events-auto w-[min(92vw,860px)] h-64 bg-white/95 backdrop-blur-md border border-slate-200 shadow-xl rounded-2xl flex flex-col overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <BarChart3 className="w-4 h-4 text-blue-600 mr-1" />
              {[
                { id: 'timeseries', label: 'Live Time Series' },
                { id: 'rotor_angle', label: 'Torque & Force vs Angle' },
                { id: 'power_curve', label: 'Power Curve (0–30 m/s)' },
                { id: 'comparison', label: 'Aero Mode Compare' },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setChartTab(t.id as ChartTab)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                    chartTab === t.id
                      ? 'bg-blue-50 text-blue-700 border border-blue-200'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 text-[11px]">
              {chartTab === 'timeseries' && (
                <>
                  <select
                    aria-label="Chart Time Window"
                    value={historyTimeWindowS}
                    onChange={(e) => setHistoryTimeWindowS(Number(e.target.value))}
                    className="bg-slate-50 border border-slate-200 rounded-lg px-1.5 py-0.5 font-mono text-slate-700"
                  >
                    <option value={15}>15s</option>
                    <option value={30}>30s</option>
                    <option value={60}>60s</option>
                  </select>
                  <button
                    onClick={() => setChartsPaused(!chartsPaused)}
                    className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center gap-1 cursor-pointer"
                  >
                    {chartsPaused ? <Play className="w-3 h-3 text-blue-600" /> : <Pause className="w-3 h-3 text-purple-600" />}
                    {chartsPaused ? 'Resume' : 'Pause'}
                  </button>
                  <button
                    onClick={clearHistory}
                    className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                    title="Clear History"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <button
                onClick={handleExportCsv}
                disabled={history.length === 0}
                title="Export CSV"
                className="px-2 py-0.5 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" /> CSV
              </button>
              <button
                onClick={onToggleCharts}
                title="Close Charts"
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 p-2.5 overflow-hidden">
            {chartTab === 'timeseries' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 h-full">
                <div className="border border-slate-100 rounded-xl p-1.5 flex flex-col">
                  <div className="text-[10px] font-medium text-slate-600 px-1">Wind (m/s) & Rotor RPM</div>
                  <div className="flex-1 min-h-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={windowedHistory}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="timeS" stroke="#64748b" fontSize={9} tickFormatter={(v) => `${v}s`} />
                        <YAxis yAxisId="l" stroke="#2563eb" fontSize={9} width={28} />
                        <YAxis yAxisId="r" orientation="right" stroke="#7c3aed" fontSize={9} width={34} />
                        <Tooltip contentStyle={lightTooltip} />
                        <Legend wrapperStyle={{ fontSize: '9px' }} />
                        <Line yAxisId="l" type="monotone" dataKey="windSpeedMs" name="Wind (m/s)" stroke="#2563eb" dot={false} strokeWidth={2} isAnimationActive={false} />
                        <Line yAxisId="r" type="monotone" dataKey="rpm" name="RPM" stroke="#7c3aed" dot={false} strokeWidth={2} isAnimationActive={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="border border-slate-100 rounded-xl p-1.5 flex flex-col">
                  <div className="text-[10px] font-medium text-slate-600 px-1">Aero & Generator Torque (N·m)</div>
                  <div className="flex-1 min-h-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={windowedHistory}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="timeS" stroke="#64748b" fontSize={9} tickFormatter={(v) => `${v}s`} />
                        <YAxis stroke="#64748b" fontSize={9} width={32} />
                        <Tooltip contentStyle={lightTooltip} />
                        <Legend wrapperStyle={{ fontSize: '9px' }} />
                        <Line type="monotone" dataKey="aeroTorqueNm" name="T_aero" stroke="#2563eb" dot={false} strokeWidth={2} isAnimationActive={false} />
                        <Line type="monotone" dataKey="genTorqueNm" name="T_gen" stroke="#7c3aed" dot={false} strokeWidth={2} isAnimationActive={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="border border-slate-100 rounded-xl p-1.5 flex flex-col">
                  <div className="text-[10px] font-medium text-slate-600 px-1">Mechanical & Electrical Power (W)</div>
                  <div className="flex-1 min-h-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={windowedHistory}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="timeS" stroke="#64748b" fontSize={9} tickFormatter={(v) => `${v}s`} />
                        <YAxis stroke="#64748b" fontSize={9} width={36} />
                        <Tooltip contentStyle={lightTooltip} />
                        <Legend wrapperStyle={{ fontSize: '9px' }} />
                        <Area type="monotone" dataKey="mechPowerW" name="Mech (W)" stroke="#2563eb" fill="#3b82f6" fillOpacity={0.14} isAnimationActive={false} />
                        <Area type="monotone" dataKey="elecPowerW" name="Elec (W)" stroke="#7c3aed" fill="#8b5cf6" fillOpacity={0.22} isAnimationActive={false} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}

            {chartTab === 'rotor_angle' && (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={angleData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="angleDeg" stroke="#64748b" fontSize={10} tickFormatter={(v) => `${v}°`} />
                  <YAxis stroke="#64748b" fontSize={10} />
                  <ReferenceLine y={0} stroke="#cbd5e1" />
                  <Tooltip contentStyle={lightTooltip} />
                  <Legend wrapperStyle={{ fontSize: '10px' }} />
                  <Line type="monotone" dataKey="rotorTorqueNm" name="Rotor Torque (N·m)" stroke="#2563eb" dot={false} strokeWidth={2} />
                  <Line type="monotone" dataKey="blade1ForceN" name="Blade #1 Tangential Force (N)" stroke="#7c3aed" dot={false} strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            )}

            {chartTab === 'power_curve' && (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={powerCurveData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="windMs" stroke="#64748b" fontSize={10} tickFormatter={(v) => `${v} m/s`} />
                  <YAxis stroke="#64748b" fontSize={10} />
                  <Tooltip contentStyle={lightTooltip} />
                  <Legend wrapperStyle={{ fontSize: '10px' }} />
                  <Line type="monotone" dataKey="mechPowerW" name="Shaft Mechanical (W)" stroke="#2563eb" dot={false} strokeWidth={2.2} />
                  <Line type="monotone" dataKey="elecPowerW" name="Electrical Output (W)" stroke="#7c3aed" dot={false} strokeWidth={2.2} />
                </LineChart>
              </ResponsiveContainer>
            )}

            {chartTab === 'comparison' && (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={compareData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="windLabel" stroke="#64748b" fontSize={10} />
                  <YAxis stroke="#64748b" fontSize={10} />
                  <Tooltip contentStyle={lightTooltip} />
                  <Legend wrapperStyle={{ fontSize: '10px' }} />
                  <Bar dataKey="hybridW" name="Hybrid Spiral (W)" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="dragW" name="Drag-Dominant (W)" fill="#60a5fa" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="liftW" name="Lift-Dominant (W)" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      )}

      {/* Expanded Telemetry Strip */}
      {telemetryExpanded && (
        <div className="pointer-events-auto bg-white/92 backdrop-blur-md border border-slate-200/90 shadow-md rounded-2xl px-4 py-2.5 w-[min(92vw,820px)] space-y-2">
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 text-center">
            {[
              ['Wind', `${wind.speedMs.toFixed(1)} m/s`, 'text-blue-700'],
              ['Rotor Speed', `${telemetry.rpm.toFixed(1)} RPM`, 'text-slate-900'],
              ['Torque (Aero)', `${telemetry.aerodynamicTorqueNm.toFixed(2)} N·m`, 'text-blue-700'],
              ['Mech Power', `${telemetry.shaftPowerW.toFixed(1)} W`, 'text-slate-900'],
              ['Elec Power', `${telemetry.electricalOutputPowerW.toFixed(1)} W`, 'text-purple-700'],
              ['Cp / TSR', `${telemetry.cp.toFixed(3)} / ${telemetry.tsr.toFixed(2)}`, 'text-slate-800'],
            ].map(([lbl, val, cls]) => (
              <div key={lbl} className="bg-slate-50/80 rounded-xl px-2 py-1.5 border border-slate-100">
                <div className="text-[10px] text-slate-500">{lbl}</div>
                <div className={`text-xs font-mono font-semibold ${cls}`}>{val}</div>
              </div>
            ))}
          </div>

          {showFullMetrics && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1.5 border-t border-slate-100 text-[10px] font-mono text-slate-600">
              <div>ω: {telemetry.omegaRadS.toFixed(2)} rad/s</div>
              <div>T_gen: {telemetry.generatorCounterTorqueNm.toFixed(2)} N·m</div>
              <div>T_net: {telemetry.netTorqueNm.toFixed(2)} N·m</div>
              <div>η_gen: {(telemetry.generatorEfficiency * 100).toFixed(1)}%</div>
              <div>{telemetry.voltageV.toFixed(1)} V · {telemetry.currentA.toFixed(2)} A</div>
              <div>Re: {telemetry.reynoldsNumber.toExponential(2)}</div>
              <div>Energy: {telemetry.accumulatedEnergyWh.toFixed(3)} Wh</div>
              <div>P_wind: {telemetry.availableWindPowerW.toFixed(1)} W</div>
              <div>Gen Temp: {telemetry.generatorTempC.toFixed(1)} °C</div>
              <div>ρ: {telemetry.airDensityKgM3.toFixed(3)} kg/m³</div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              onClick={() => setShowFullMetrics((v) => !v)}
              className="text-[10px] font-medium text-blue-600 hover:underline cursor-pointer"
            >
              {showFullMetrics ? 'Show Compact Metrics' : 'Show All Engineering Metrics'}
            </button>
          </div>
        </div>
      )}

      {/* Compact Bottom Status Pill (Default Collapsed State) */}
      <div className="pointer-events-auto bg-white/90 backdrop-blur-md border border-slate-200/90 shadow-sm rounded-full px-3.5 py-1.5 flex items-center gap-3 text-xs">
        <div className="flex items-center gap-3 font-mono text-[11px] text-slate-700">
          <span>
            <span className="text-slate-400">V</span>{' '}
            <span className="font-semibold text-blue-700">{wind.speedMs.toFixed(1)} m/s</span>
          </span>
          <span className="text-slate-300">|</span>
          <span>
            <span className="font-semibold text-slate-900">{telemetry.rpm.toFixed(0)}</span>{' '}
            <span className="text-slate-400">RPM</span>
          </span>
          <span className="text-slate-300">|</span>
          <span>
            <span className="font-semibold text-purple-700">{telemetry.electricalOutputPowerW.toFixed(1)} W</span>
          </span>
          <span className="hidden sm:inline text-slate-300">|</span>
          <span className="hidden sm:inline">
            <span className="text-slate-400">Cp</span>{' '}
            <span className="font-semibold text-slate-800">{telemetry.cp.toFixed(3)}</span>
          </span>
        </div>

        <div className="flex items-center gap-1 border-l border-slate-200 pl-2.5">
          <button
            onClick={onToggleTelemetry}
            className={`px-2 py-0.5 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
              telemetryExpanded
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Telemetry</span>
            {telemetryExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          </button>

          <button
            onClick={onToggleCharts}
            className={`px-2 py-0.5 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
              chartsOpen
                ? 'bg-purple-50 text-purple-700'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Charts</span>
          </button>
        </div>
      </div>
    </div>
  );
};
