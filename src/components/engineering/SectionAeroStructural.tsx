import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Calculator, Gauge, ShieldCheck } from 'lucide-react';
import { useEngineeringStore } from '../../store/useEngineeringStore';
import { useSimulationStore } from '../../store/useSimulationStore';
import { evaluateDesignFeasibility } from '../../engineering/feasibilityAndPower';
import { evaluateStructuralEngineering, STRUCTURAL_MATERIALS, type StructuralMaterialSpec } from '../../engineering/structural';
import { evaluatePowerCurveW } from '../../engineering/windResource';
import type { EngineeringSectionId } from '../../engineering/types';
import { ProvenanceBadge } from './SectionOverviewAndResource';

export const SectionAeroStructural: React.FC<{ section: EngineeringSectionId }> = ({ section }) => {
  const site = useEngineeringStore((s) => s.site);
  const designs = useEngineeringStore((s) => s.designs);
  const activeDesignId = useEngineeringStore((s) => s.activeDesignId);
  const windRecords = useEngineeringStore((s) => s.windRecords);
  const structuralInputs = useEngineeringStore((s) => s.structuralInputs);
  const updateStructuralInputs = useEngineeringStore((s) => s.updateStructuralInputs);
  const updateActiveDesign = useEngineeringStore((s) => s.updateActiveDesign);

  const liveWind = useSimulationStore((s) => s.wind);
  const liveTel = useSimulationStore((s) => s.telemetry);
  const setGenerator = useSimulationStore((s) => s.setGenerator);
  const generator = useSimulationStore((s) => s.generator);

  const [evalWindMs, setEvalWindMs] = useState(8.5);
  const activeDesign = designs[activeDesignId];

  const f4 = useMemo(
    () => evaluateDesignFeasibility(designs['4kw'], site, windRecords, evalWindMs, liveTel.airDensityKgM3),
    [designs, site, windRecords, evalWindMs, liveTel.airDensityKgM3]
  );
  const f12 = useMemo(
    () => evaluateDesignFeasibility(designs['12kw'], site, windRecords, evalWindMs, liveTel.airDensityKgM3),
    [designs, site, windRecords, evalWindMs, liveTel.airDensityKgM3]
  );
  const structural = useMemo(
    () => evaluateStructuralEngineering(activeDesign, structuralInputs, liveTel.airDensityKgM3),
    [activeDesign, structuralInputs, liveTel.airDensityKgM3]
  );

  const powerCurveRows = useMemo(
    () =>
      Array.from({ length: 26 }, (_, v) => ({
        windMs: v,
        kw4: Number((evaluatePowerCurveW(v, designs['4kw'], liveTel.airDensityKgM3) / 1000).toFixed(2)),
        kw12: Number((evaluatePowerCurveW(v, designs['12kw'], liveTel.airDensityKgM3) / 1000).toFixed(2)),
      })),
    [designs, liveTel.airDensityKgM3]
  );

  if (section === 'aerodynamics') {
    const activeFeas = activeDesignId === '4kw' ? f4 : f12;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3 text-xs">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-blue-600" />
            <span className="font-semibold text-slate-800">4 kW vs 12 kW Feasibility & Power Curve</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-slate-600">Eval Wind Speed:</span>
            <input
              type="range"
              min={1}
              max={25}
              step={0.5}
              value={evalWindMs}
              onChange={(e) => setEvalWindMs(Number(e.target.value))}
              className="w-32 eng-slider"
            />
            <span className="font-mono font-semibold text-blue-700 w-14">{evalWindMs.toFixed(1)} m/s</span>
          </div>
        </div>

        <div className={`rounded-xl border p-3 text-xs flex items-start gap-2 ${
          activeFeas.resourceSufficientForRated
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
            : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}>
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>{activeFeas.feasibilityVerdict}</div>
        </div>

        {/* 4 kW vs 12 kW Comparison Table */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden text-xs">
          <table className="w-full text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2 px-3">Engineering Metric (Preliminary)</th>
                <th className="py-2 px-3 font-mono text-blue-700">4 kW Primary</th>
                <th className="py-2 px-3 font-mono text-purple-700">12 kW Alternative</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
              <tr><td className="py-1.5 px-3 font-sans text-slate-600">Swept Area A = D × H</td><td className="px-3">{f4.sweptAreaM2} m²</td><td className="px-3">{f12.sweptAreaM2} m²</td></tr>
              <tr><td className="py-1.5 px-3 font-sans text-slate-600">Required Wind for Rated Power</td><td className="px-3">{f4.requiredWindSpeedForRatedMs} m/s</td><td className="px-3">{f12.requiredWindSpeedForRatedMs} m/s</td></tr>
              <tr><td className="py-1.5 px-3 font-sans text-slate-600">Req. Swept Area @ 8 m/s</td><td className="px-3">{f4.requiredSweptAreaAt8MsM2} m²</td><td className="px-3">{f12.requiredSweptAreaAt8MsM2} m²</td></tr>
              <tr><td className="py-1.5 px-3 font-sans text-slate-600">Available Wind Power @ {evalWindMs} m/s</td><td className="px-3">{f4.availableWindPowerAtEvalW} W</td><td className="px-3">{f12.availableWindPowerAtEvalW} W</td></tr>
              <tr><td className="py-1.5 px-3 font-sans text-slate-600">Mechanical Shaft Power @ {evalWindMs} m/s</td><td className="px-3">{f4.estimatedMechPowerAtEvalW} W</td><td className="px-3">{f12.estimatedMechPowerAtEvalW} W</td></tr>
              <tr><td className="py-1.5 px-3 font-sans text-slate-600">Usable Load Power @ {evalWindMs} m/s</td><td className="px-3 text-blue-700 font-semibold">{f4.usableLoadPowerAtEvalW} W</td><td className="px-3 text-purple-700 font-semibold">{f12.usableLoadPowerAtEvalW} W</td></tr>
              <tr><td className="py-1.5 px-3 font-sans text-slate-600">Losses (Aero/Mech/Elec) @ {evalWindMs} m/s</td><td className="px-3">{f4.totalLossesAtEvalW} W</td><td className="px-3">{f12.totalLossesAtEvalW} W</td></tr>
              <tr><td className="py-1.5 px-3 font-sans text-slate-600">Integrated Annual Energy (AEP)</td><td className="px-3 font-bold">{f4.annualEnergyKwh} kWh/yr ({f4.capacityFactorPct}% CF)</td><td className="px-3 font-bold">{f12.annualEnergyKwh} kWh/yr ({f12.capacityFactorPct}% CF)</td></tr>
            </tbody>
          </table>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 h-56 flex flex-col">
          <div className="text-xs font-semibold text-slate-800 mb-1">
            Power Curve Comparison (kW vs Wind Speed, Betz Cap Enforced)
          </div>
          <div className="flex-1 min-h-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={powerCurveRows}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="windMs" fontSize={10} tickFormatter={(v) => `${v} m/s`} />
                <YAxis fontSize={10} tickFormatter={(v) => `${v} kW`} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '10px' }} />
                <Line type="monotone" dataKey="kw4" name="4 kW Design" stroke="#2563eb" strokeWidth={2.2} dot={false} />
                <Line type="monotone" dataKey="kw12" name="12 kW Design" stroke="#7c3aed" strokeWidth={2.2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'rotor_dynamics') {
    const startUpEstS = liveTel.aerodynamicTorqueNm > liveTel.frictionTorqueNm
      ? (activeDesign.rotorInertiaKgM2 * 8) / Math.max(0.5, liveTel.aerodynamicTorqueNm - liveTel.frictionTorqueNm)
      : 0;
    return (
      <div className="space-y-4 text-xs">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-slate-800">
            <Gauge className="w-4 h-4 text-blue-600" />
            Live 3D Rotor Dynamics (I · dω/dt = T_aero − T_gen − T_friction)
          </div>
          <ProvenanceBadge label="estimated" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
          {[
            ['Rotor RPM', `${liveTel.rpm.toFixed(1)} RPM`],
            ['Angular Velocity ω', `${liveTel.omegaRadS.toFixed(2)} rad/s`],
            ['Angular Accel α', `${liveTel.alphaRadS2.toFixed(2)} rad/s²`],
            ['Aero Torque T_aero', `${liveTel.aerodynamicTorqueNm.toFixed(2)} N·m`],
            ['Gen Counter-Torque', `${liveTel.generatorCounterTorqueNm.toFixed(2)} N·m`],
            ['Net Torque T_net', `${liveTel.netTorqueNm.toFixed(2)} N·m`],
            ['Mech Shaft Power', `${liveTel.shaftPowerW.toFixed(1)} W`],
            ['Est. Startup Time', startUpEstS > 0 ? `${startUpEstS.toFixed(1)} s` : 'Below cut-in'],
          ].map(([k, v]) => (
            <div key={k} className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[10px] font-sans text-slate-500">{k}</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">{v}</div>
            </div>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="font-semibold text-slate-800">Interactive Generator Load Coupling Test (Live 3D Twin)</div>
          <p className="text-[11px] text-slate-500">
            Lower load resistance increases current and generator counter-torque T_gen, visibly slowing the 3D rotor at constant wind ({liveWind.speedMs.toFixed(1)} m/s).
          </p>
          <div className="flex items-center gap-3">
            <span className="text-slate-600">Load Resistance:</span>
            <input
              type="range"
              min={1.5}
              max={25}
              step={0.5}
              value={generator.loadResistanceOhm}
              onChange={(e) => setGenerator({ loadResistanceOhm: Number(e.target.value) })}
              className="flex-1 eng-slider"
            />
            <span className="font-mono font-semibold text-purple-700 w-16">{generator.loadResistanceOhm.toFixed(1)} Ω</span>
          </div>
          <div className="text-[11px] font-mono text-slate-700">
            Stability: {liveTel.rpm > activeDesign.maxRotorRpm ? 'OVERSPEED WARNING' : 'Stable dynamic balance'} · Shaft Load: {liveTel.structuralRootBendingNm.toFixed(1)} N·m
          </div>
        </div>
      </div>
    );
  }

  // Section 7: Structural Engineering & Foundation
  return (
    <div className="space-y-4 text-xs">
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-amber-900 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0 text-amber-600" />
          <span><strong>Preliminary Structural & Foundation Tool:</strong> Outputs are conceptual estimates requiring licensed structural engineer review & geotechnical soil report.</span>
        </div>
        <ProvenanceBadge label="estimated" />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-white border border-slate-200 rounded-xl p-3.5">
        <div>
          <label className="text-[10px] text-slate-500 block">Shaft Material</label>
          <select
            value={structuralInputs.shaftMaterialId}
            onChange={(e) => updateStructuralInputs({ shaftMaterialId: e.target.value as StructuralMaterialSpec['id'] })}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1"
          >
            {Object.values(STRUCTURAL_MATERIALS).map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-[10px] text-slate-500 block">Shaft Diameter (mm)</label>
          <input
            type="number"
            value={activeDesign.shaftDiameterMm}
            onChange={(e) => updateActiveDesign({ shaftDiameterMm: Math.max(20, Number(e.target.value)) }, 'Shaft diameter updated')}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
          />
        </div>
        <div>
          <label className="text-[10px] text-slate-500 block">Design Gust Wind (m/s)</label>
          <input
            type="number"
            value={structuralInputs.designWindSpeedMs}
            onChange={(e) => updateStructuralInputs({ designWindSpeedMs: Math.max(15, Number(e.target.value)) })}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
          />
        </div>
        <div>
          <label className="text-[10px] text-slate-500 block">Soil Bearing Cap (kPa)</label>
          <input
            type="number"
            value={structuralInputs.soilBearingCapacityKpa}
            onChange={(e) => updateStructuralInputs({ soilBearingCapacityKpa: Math.max(40, Number(e.target.value)) })}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono">
        {[
          ['Aero Blade Thrust', `${structural.aerodynamicBladeForceN} N`],
          ['Centrifugal Load', `${structural.centrifugalForceN} N`],
          ['Shaft Torsion τ (16T/πd³)', `${structural.shaftTorsionalShearMpa} MPa`],
          ['Shaft Bending σ_b', `${structural.shaftBendingStressMpa} MPa`],
          ['Combined Von Mises', `${structural.shaftVonMisesMpa} MPa`],
          ['Min Safety Factor', `${structural.minSafetyFactor} (${structural.resonanceRisk} res. risk)`],
          ['Overturning Moment', `${(structural.towerOverturningMomentNm / 1000).toFixed(2)} kN·m`],
          ['Foundation Pad (Prelim)', `${structural.foundationWidthM}×${structural.foundationWidthM}×${structural.foundationDepthM} m (${structural.concreteVolumeM3} m³)`],
        ].map(([k, v]) => (
          <div key={k} className="bg-white border border-slate-200 rounded-xl p-2.5">
            <div className="text-[10px] font-sans text-slate-500">{k}</div>
            <div className="text-xs font-bold text-slate-900 mt-0.5">{v}</div>
          </div>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-3 text-[11px] text-slate-600">
        <strong>12 Mechanical Subsystems Included:</strong> Rotor blades ({activeDesign.bladeThicknessMm} mm), support arms ({activeDesign.supportArmLengthM} m), central shaft (Ø {activeDesign.shaftDiameterMm} mm, critical speed {structural.shaftCriticalRpm} RPM), bearings (radial load {structural.bearingRadialLoadN} N), bearing housings, {activeDesign.installationHeightFt}-ft tower, mounting brackets, generator frame, bolted fasteners, base plate, {structuralInputs.anchorBoltCount} anchor bolts ({structural.anchorBoltTensionN} N tension/bolt), concrete pad ({structural.soilBearingPressureKpa} kPa bearing).
      </div>
    </div>
  );
};
