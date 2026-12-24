import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Battery, Cable, Cpu, Power, Sun, Zap } from 'lucide-react';
import { useEngineeringStore } from '../../store/useEngineeringStore';
import { useSimulationStore } from '../../store/useSimulationStore';
import {
  computeGeneratorFrequencyHz,
  computeRequiredBatteryCapacityWh,
  preliminaryCableSizing,
  simulateHybridCircuit,
} from '../../engineering/electricalAndHybrid';
import type { EngineeringSectionId, HybridOperatingMode } from '../../engineering/types';
import { ProvenanceBadge } from './SectionOverviewAndResource';

export const SectionElectricalHybrid: React.FC<{ section: EngineeringSectionId }> = ({ section }) => {
  const designs = useEngineeringStore((s) => s.designs);
  const activeDesignId = useEngineeringStore((s) => s.activeDesignId);
  const hybridMode = useEngineeringStore((s) => s.hybridMode);
  const solarIrradianceFactor = useEngineeringStore((s) => s.solarIrradianceFactor);
  const loadDemandW = useEngineeringStore((s) => s.loadDemandW);
  const gridConnected = useEngineeringStore((s) => s.gridConnected);
  const emergencyStop = useEngineeringStore((s) => s.emergencyStop);
  const circuitSwitches = useEngineeringStore((s) => s.circuitSwitches);

  const updateActiveDesign = useEngineeringStore((s) => s.updateActiveDesign);
  const setHybridMode = useEngineeringStore((s) => s.setHybridMode);
  const setSolarIrradianceFactor = useEngineeringStore((s) => s.setSolarIrradianceFactor);
  const setLoadDemandW = useEngineeringStore((s) => s.setLoadDemandW);
  const setGridConnected = useEngineeringStore((s) => s.setGridConnected);
  const setEmergencyStop = useEngineeringStore((s) => s.setEmergencyStop);
  const updateCircuitSwitches = useEngineeringStore((s) => s.updateCircuitSwitches);
  const recordFaults = useEngineeringStore((s) => s.recordFaults);

  const liveTel = useSimulationStore((s) => s.telemetry);
  const [selectedCompId, setSelectedCompId] = useState<string>('gen_3ph');
  const [cableLenM, setCableLenM] = useState(25);
  const [conductorMat, setConductorMat] = useState<'copper' | 'aluminum'>('copper');

  const activeDesign = designs[activeDesignId];

  const circuit = useMemo(
    () =>
      simulateHybridCircuit({
        design: activeDesign,
        hybridMode,
        windElecInputW: liveTel.electricalOutputPowerW,
        rotorRpm: liveTel.rpm,
        solarIrradianceFactor,
        loadDemandW,
        batterySocPct: liveTel.batterySocPct,
        gridConnected,
        emergencyStop,
        switches: circuitSwitches,
        generatorTempC: liveTel.generatorTempC,
        batteryTempC: liveTel.ambientTempC + 6,
      }),
    [
      activeDesign,
      hybridMode,
      liveTel.electricalOutputPowerW,
      liveTel.rpm,
      liveTel.batterySocPct,
      liveTel.generatorTempC,
      liveTel.ambientTempC,
      solarIrradianceFactor,
      loadDemandW,
      gridConnected,
      emergencyStop,
      circuitSwitches,
    ]
  );

  useEffect(() => {
    if (circuit.alerts.length > 0) {
      recordFaults(circuit.alerts);
    }
  }, [circuit.alerts, recordFaults]);

  const batterySizing = computeRequiredBatteryCapacityWh(
    activeDesign.dailyLoadKwh,
    activeDesign.batteryBackupHours,
    activeDesign.batteryDoDLimit,
    activeDesign.batteryRoundTripEff
  );

  const cableSize = preliminaryCableSizing({
    currentA: Math.max(circuit.generatorCurrentA, circuit.acLoadCurrentA, 5),
    oneWayLengthM: cableLenM,
    voltageV: activeDesign.dcBusVoltageV,
    conductor: conductorMat,
  });

  const selectedComp = circuit.components.find((c) => c.id === selectedCompId) ?? circuit.components[0];

  if (section === 'generator_electrical') {
    const genFreqAtRatedRef = computeGeneratorFrequencyHz(activeDesign.generatorPoles, activeDesign.generatorRatedRpmRef);
    return (
      <div className="space-y-4 text-xs">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-slate-800">
            <Zap className="w-4 h-4 text-blue-600" />
            PMSG Generator Engineering & Frequency (f = P · N / 120)
          </div>
          <ProvenanceBadge label="user_defined" />
        </div>

        <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 text-[11px] text-slate-700">
          <strong>Speed Separation:</strong> Turbine rotor operates at <strong>{liveTel.rpm.toFixed(1)} RPM</strong> (max {activeDesign.maxRotorRpm} RPM), coupled via <strong>{activeDesign.gearboxRatio}:1</strong> drive ratio to generator shaft at <strong>{circuit.generatorRpm} RPM</strong> (configurable 3,600 RPM generator-side reference → {genFreqAtRatedRef.toFixed(0)} Hz @ {activeDesign.generatorPoles} poles).
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-white border border-slate-200 rounded-xl p-3.5">
          <div>
            <label className="text-[10px] text-slate-500 block">Gearbox / Belt Ratio</label>
            <input
              type="number"
              step={0.5}
              min={1}
              value={activeDesign.gearboxRatio}
              onChange={(e) => updateActiveDesign({ gearboxRatio: Math.max(1, Number(e.target.value)) }, 'Gearbox ratio updated')}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-500 block">Generator Poles (P)</label>
            <input
              type="number"
              step={2}
              min={2}
              value={activeDesign.generatorPoles}
              onChange={(e) => updateActiveDesign({ generatorPoles: Math.max(2, Number(e.target.value)) }, 'Pole count updated')}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-500 block">Generator Phases</label>
            <select
              value={activeDesign.generatorPhases}
              onChange={(e) => updateActiveDesign({ generatorPhases: Number(e.target.value) as 1 | 3 }, 'Phase config updated')}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
            >
              <option value={3}>3-Phase AC + Rectifier</option>
              <option value={1}>1-Phase AC + Rectifier</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] text-slate-500 block">Gen Rated Voltage (V)</label>
            <input
              type="number"
              value={activeDesign.generatorRatedVoltageV}
              onChange={(e) => updateActiveDesign({ generatorRatedVoltageV: Math.max(12, Number(e.target.value)) }, 'Gen voltage updated')}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono">
          {[
            ['Live Gen RPM', `${circuit.generatorRpm} RPM`],
            ['Live Elec Frequency', `${circuit.generatorFrequencyHz} Hz`],
            ['Gen Line Current', `${circuit.generatorCurrentA} A`],
            ['Gen Winding Temp', `${liveTel.generatorTempC.toFixed(1)} °C`],
          ].map(([k, v]) => (
            <div key={k} className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[10px] font-sans text-slate-500">{k}</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">{v}</div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'hybrid_system') {
    return (
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl p-3">
          <div className="flex items-center gap-2 font-semibold text-slate-800">
            <Sun className="w-4 h-4 text-amber-500" />
            Interactive Wind-Solar Hybrid Schematic & Circuit Simulator
          </div>
          <div className="flex gap-1">
            {([
              ['wind_only', 'Wind Only'],
              ['solar_only', 'Solar Only'],
              ['wind_solar_hybrid', 'Wind + Solar Hybrid'],
            ] as [HybridOperatingMode, string][]).map(([m, lbl]) => (
              <button
                key={m}
                onClick={() => setHybridMode(m)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                  hybridMode === m ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-blue-50'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* Interactive Circuit Breakers & Loads */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
            <div className="font-semibold text-slate-800">Circuit Breakers & Protection Controls</div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              {[
                ['windBreaker', 'Wind Breaker'],
                ['solarBreaker', 'Solar MPPT Isolator'],
                ['batteryBreaker', 'Battery DC Breaker'],
                ['inverterOn', 'Hybrid Inverter'],
                ['dumpLoadManual', 'Manual Dump Load'],
                ['injectShortCircuitTest', 'Short-Circuit Trip Test'],
              ].map(([key, label]) => {
                const k = key as keyof typeof circuitSwitches;
                const val = circuitSwitches[k];
                return (
                  <button
                    key={key}
                    onClick={() => updateCircuitSwitches({ [k]: !val })}
                    className={`py-1.5 px-2 rounded-lg border text-left font-medium cursor-pointer ${
                      k === 'injectShortCircuitTest' && val
                        ? 'bg-rose-600 text-white border-rose-600'
                        : val
                        ? 'bg-blue-50 border-blue-200 text-blue-700'
                        : 'bg-slate-50 border-slate-200 text-slate-500'
                    }`}
                  >
                    {label}: {val ? 'ON' : 'OFF'}
                  </button>
                );
              })}
            </div>
            <button
              onClick={() => setEmergencyStop(!emergencyStop)}
              className={`w-full py-1.5 rounded-lg font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                emergencyStop ? 'bg-rose-600 text-white' : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              {emergencyStop ? 'RELEASE EMERGENCY STOP' : 'EMERGENCY SHUTDOWN'}
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
            <div className="font-semibold text-slate-800">Hybrid Inputs & Load Demand</div>
            <div>
              <div className="flex justify-between text-[11px]"><span>AC Load Demand</span><span className="font-mono text-purple-700">{loadDemandW} W</span></div>
              <input type="range" min={0} max={15000} step={100} value={loadDemandW} onChange={(e) => setLoadDemandW(Number(e.target.value))} className="w-full eng-slider" />
            </div>
            <div>
              <div className="flex justify-between text-[11px]"><span>Solar Irradiance Factor</span><span className="font-mono text-amber-600">{Math.round(solarIrradianceFactor * 100)}%</span></div>
              <input type="range" min={0} max={1.2} step={0.05} value={solarIrradianceFactor} onChange={(e) => setSolarIrradianceFactor(Number(e.target.value))} className="w-full eng-slider" />
            </div>
            <label className="flex items-center justify-between text-[11px] pt-1 cursor-pointer">
              <span>Utility Grid Tie Connected</span>
              <input type="checkbox" checked={gridConnected} onChange={(e) => setGridConnected(e.target.checked)} className="accent-blue-600" />
            </label>
            <div className="pt-1 border-t border-slate-100 font-mono text-[10px] text-slate-600">
              Power Balance Residual: {circuit.powerBalanceResidualW} W (conserved)
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5 font-mono text-[11px]">
            <div className="font-sans font-semibold text-slate-800 text-xs">Live Power Flow</div>
            <div className="flex justify-between"><span>Wind Generation:</span><span className="text-blue-700">{circuit.windPowerW} W</span></div>
            <div className="flex justify-between"><span>Solar Generation (Sep. MPPT):</span><span className="text-amber-600">{circuit.solarPowerW} W</span></div>
            <div className="flex justify-between"><span>Battery (+Chg / -Dis):</span><span className="text-purple-700">{circuit.batteryPowerW} W</span></div>
            <div className="flex justify-between"><span>Wind Dump Load:</span><span className="text-rose-600">{circuit.dumpLoadPowerW} W</span></div>
            <div className="flex justify-between"><span>AC Load Served:</span><span className="text-emerald-700 font-bold">{circuit.loadServedW} W</span></div>
            <div className="flex justify-between"><span>Grid (+Exp / -Imp):</span><span>{circuit.gridExchangeW} W</span></div>
            <div className="flex justify-between border-t border-slate-100 pt-1"><span>DC Bus Voltage:</span><span>{circuit.dcBusVoltageV} V</span></div>
          </div>
        </div>

        {/* Clickable Electrical Schematic Cards */}
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
          <div className="font-semibold text-slate-800">Interactive Electrical Architecture Schematic (Click Component to Inspect)</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {circuit.components.map((c) => {
              const sel = c.id === selectedComp.id;
              const statusStyle =
                c.status === 'tripped'
                  ? 'border-rose-400 bg-rose-50'
                  : c.status === 'warning'
                  ? 'border-amber-400 bg-amber-50'
                  : c.status === 'active'
                  ? 'border-blue-300 bg-blue-50/50'
                  : 'border-slate-200 bg-slate-50';
              return (
                <button
                  key={c.id}
                  onClick={() => setSelectedCompId(c.id)}
                  className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${statusStyle} ${sel ? 'ring-2 ring-purple-500' : ''}`}
                >
                  <div className="font-semibold text-[11px] text-slate-800 leading-tight">{c.name}</div>
                  <div className="font-mono text-[10px] text-blue-700 mt-1">{c.powerW} W · {c.currentA} A</div>
                  <div className="font-mono text-[9px] text-slate-500 uppercase mt-0.5">{c.status}</div>
                </button>
              );
            })}
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-[11px] flex flex-wrap justify-between gap-2">
            <div><strong className="text-slate-900">{selectedComp.name}:</strong> V_in {selectedComp.inputVoltageV} V → V_out {selectedComp.outputVoltageV} V · η {selectedComp.efficiencyPct}%</div>
            <div className="text-slate-600">{selectedComp.protectionNote}</div>
          </div>
        </div>

        {circuit.alerts.length > 0 && (
          <div className="space-y-1">
            {circuit.alerts.map((a) => (
              <div key={a.id} className="bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5 text-[11px] text-rose-800 flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <strong>[{a.code}]</strong> {a.component}: {a.message}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Section 10: Energy Storage & Cable Sizing
  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="font-semibold text-slate-800 flex items-center gap-2">
            <Battery className="w-4 h-4 text-purple-600" />
            Battery Bank Sizing (Calculated from Load Profile & Backup Hours)
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[10px] text-slate-500 block">Daily Load (kWh/day)</label>
              <input
                type="number"
                step={0.5}
                value={activeDesign.dailyLoadKwh}
                onChange={(e) => updateActiveDesign({ dailyLoadKwh: Math.max(0.5, Number(e.target.value)) }, 'Daily load updated')}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block">Required Backup (Hours)</label>
              <input
                type="number"
                step={2}
                value={activeDesign.batteryBackupHours}
                onChange={(e) => updateActiveDesign({ batteryBackupHours: Math.max(1, Number(e.target.value)) }, 'Backup hours updated')}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
              />
            </div>
          </div>
          <div className="bg-purple-50 border border-purple-200 rounded-xl p-3 font-mono text-[11px] space-y-1">
            <div>Usable Energy Needed: <strong>{(batterySizing.requiredUsableWh / 1000).toFixed(2)} kWh</strong></div>
            <div>Nominal Bank (80% DoD, 92% η): <strong>{(batterySizing.requiredNominalWh / 1000).toFixed(2)} kWh</strong></div>
            <div>Required @ {activeDesign.batteryVoltageV}V Bus: <strong>{batterySizing.requiredAh(activeDesign.batteryVoltageV)} Ah</strong></div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="font-semibold text-slate-800 flex items-center gap-2">
            <Cable className="w-4 h-4 text-blue-600" />
            Preliminary Cable Sizing (Voltage Drop & Ampacity)
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[10px] text-slate-500 block">One-Way Cable Run (m)</label>
              <input
                type="number"
                value={cableLenM}
                onChange={(e) => setCableLenM(Math.max(2, Number(e.target.value)))}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block">Conductor Material</label>
              <select
                value={conductorMat}
                onChange={(e) => setConductorMat(e.target.value as 'copper' | 'aluminum')}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1"
              >
                <option value="copper">Copper (Cu)</option>
                <option value="aluminum">Aluminum (Al)</option>
              </select>
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 font-mono text-[11px] space-y-1">
            <div>Preliminary Cross-Section: <strong className="text-blue-700">{cableSize.recommendedCrossSectionMm2} mm²</strong></div>
            <div>Estimated Drop @ {activeDesign.dcBusVoltageV}V: <strong>{cableSize.voltageDropV} V ({cableSize.voltageDropPct}%)</strong></div>
            <div className="font-sans text-[10px] text-amber-700 pt-1">{cableSize.note}</div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-3.5 text-[11px] text-slate-600 flex items-center gap-2">
        <Cpu className="w-4 h-4 text-blue-600 shrink-0" />
        <span>
          <strong>BMS & Protection:</strong> Live SoC {liveTel.batterySocPct.toFixed(1)}% · Charge/discharge limits enforced at 20%–99% SoC with dedicated DC isolator, SPD, and earthing pit bonding.
        </span>
      </div>
    </div>
  );
};
