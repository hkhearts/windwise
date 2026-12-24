import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { evaluateAerodynamics } from '../physics/aerodynamics';
import { evaluateGenerator } from '../physics/generator';
import { useSimulationStore } from '../store/useSimulationStore';
import { usePlatformStore } from '../store/usePlatformStore';
import { PageHeader, ProvenanceBadge } from './sharedUi';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const EnergyAnalyticsPage: React.FC = () => {
  const generatedBundle = usePlatformStore((s) => s.generatedBundle);
  const lastTrainEvent = usePlatformStore((s) => s.lastTrainEvent);
  const geometry = useSimulationStore((s) => s.geometry);
  const aero = useSimulationStore((s) => s.aero);
  const generator = useSimulationStore((s) => s.generator);

  const windMonthly = useMemo(() => {
    const monthlyKwh = new Array<number>(12).fill(0);
    for (const r of generatedBundle.syntheticRecords) {
      const m = new Date(r.timestamp).getUTCMonth();
      const omega =
        (r.windSpeedMs * aero.optimalTsr) / Math.max(0.05, geometry.rotorDiameterM * 0.5);
      const aEval = evaluateAerodynamics({
        rotorAngleRad: 0,
        omegaRadS: omega,
        wind: { speedMs: r.windSpeedMs, directionDeg: 0, turbulenceIntensity: 0.04, autoYawToWind: true },
        geometry,
        aero,
        airDensityKgM3: r.airDensityKgM3,
        dynamicViscosityPaS: 1.81e-5,
      });
      const gEval = evaluateGenerator(
        omega,
        aEval.aerodynamicPowerW * generator.mechanicalDriveEfficiency,
        generator
      );
      monthlyKwh[m] += gEval.electricalOutputPowerW / 1000;
    }
    const trainMonthlyKwh = lastTrainEvent.dailyEnergyKwh * 30.4;
    return MONTHS.map((month, i) => ({
      month,
      naturalWindKwh: Number(monthlyKwh[i].toFixed(2)),
      railwayTracksideKwh: Number(trainMonthlyKwh.toFixed(2)),
    }));
  }, [generatedBundle, lastTrainEvent, geometry, aero, generator]);

  const totalWindKwh = windMonthly.reduce((s, d) => s + d.naturalWindKwh, 0);
  const totalRailKwh = windMonthly.reduce((s, d) => s + d.railwayTracksideKwh, 0);
  const capFactorWind = (totalWindKwh / (8760 * (generator.ratedPowerW / 1000))) * 100;

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <PageHeader
        title="Energy Analytics & Hybrid Yield Comparison"
        subtitle="Integrates hourly Natural Atmospheric Wind time-series and high-frequency Trackside Train Passage pulses through the shared Archimedean spiral rotor & PMSG physics chain (never estimated from V_mean³ alone)."
        badge={<ProvenanceBadge kind="DERIVED" />}
      />

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-5">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] text-slate-500">Annual Natural Wind Energy</div>
          <div className="text-xl font-bold text-blue-700 font-mono mt-1">{totalWindKwh.toFixed(1)} kWh</div>
          <div className="text-[11px] text-slate-500 mt-1">CF ≈ {capFactorWind.toFixed(2)}% (current rotor Ø {geometry.rotorDiameterM} m)</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] text-slate-500">Annual Trackside Train Energy</div>
          <div className="text-xl font-bold text-purple-700 font-mono mt-1">{totalRailKwh.toFixed(1)} kWh</div>
          <div className="text-[11px] text-slate-500 mt-1">{lastTrainEvent.config.trainsPerDay} passages/day @ {lastTrainEvent.config.trainSpeedKmh} km/h</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] text-slate-500">Single Train Passage E_pass</div>
          <div className="text-xl font-bold text-emerald-700 font-mono mt-1">{lastTrainEvent.energyPerPassageWh.toFixed(3)} Wh</div>
          <div className="text-[11px] text-slate-500 mt-1">Integrated over Δt = 0.05 s</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] text-slate-500">Combined Potential Yield</div>
          <div className="text-xl font-bold text-slate-900 font-mono mt-1">{(totalWindKwh + totalRailKwh).toFixed(1)} kWh/yr</div>
          <div className="text-[11px] text-slate-500 mt-1">Uncorrelated site harvest estimate</div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <h3 className="text-xs font-bold text-slate-900 mb-3">
          Monthly Electrical Output: Natural Atmospheric Wind vs Protected Trackside Railway (kWh)
        </h3>
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={windMonthly}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="month" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} unit=" kWh" />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="naturalWindKwh" name="Natural Wind (kWh)" fill="#2563eb" radius={[4, 4, 0, 0]} />
              <Bar dataKey="railwayTracksideKwh" name="Railway Trackside (kWh)" fill="#7c3aed" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
