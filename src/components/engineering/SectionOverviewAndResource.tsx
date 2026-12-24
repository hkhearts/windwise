import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, CheckCircle2, Compass, Globe, Layers, Wind } from 'lucide-react';
import { useEngineeringStore } from '../../store/useEngineeringStore';
import { useSimulationStore } from '../../store/useSimulationStore';
import { RAJAPALAYAM_SCREENING_REFERENCE } from '../../engineering/configPresets';
import {
  SELECTABLE_HEIGHTS_M,
  degreesToCardinal16,
  extrapolateWindSpeed,
  windVectorComponentsXYZ,
} from '../../engineering/windResource';
import { VAWT_COMPARISON_LIST } from '../../engineering/vawtArchitectures';
import type { EngineeringSectionId, HeightReferenceDefinition, SystemArchitectureType, VawtArchitectureId } from '../../engineering/types';

export const ProvenanceBadge: React.FC<{ label: string }> = ({ label }) => {
  const styles: Record<string, string> = {
    measured: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    user_defined: 'bg-blue-50 text-blue-700 border-blue-200',
    estimated: 'bg-purple-50 text-purple-700 border-purple-200',
    synthetic: 'bg-amber-50 text-amber-800 border-amber-200',
    reference: 'bg-slate-100 text-slate-700 border-slate-300',
  };
  return (
    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-mono uppercase ${styles[label] ?? styles.estimated}`}>
      {label}
    </span>
  );
};

export const SectionOverviewAndResource: React.FC<{ section: EngineeringSectionId }> = ({ section }) => {
  const site = useEngineeringStore((s) => s.site);
  const activeDesignId = useEngineeringStore((s) => s.activeDesignId);
  const activeDesign = useEngineeringStore((s) => s.designs[s.activeDesignId]);
  const selectedEvalHeightM = useEngineeringStore((s) => s.selectedEvalHeightM);
  const windSummary = useEngineeringStore((s) => s.windSummary);
  const forecast = useEngineeringStore((s) => s.forecastResult);
  const configHistory = useEngineeringStore((s) => s.configHistory);

  const updateSite = useEngineeringStore((s) => s.updateSite);
  const setActiveDesignId = useEngineeringStore((s) => s.setActiveDesignId);
  const updateActiveDesign = useEngineeringStore((s) => s.updateActiveDesign);
  const setSelectedEvalHeightM = useEngineeringStore((s) => s.setSelectedEvalHeightM);

  const liveWind = useSimulationStore((s) => s.wind);
  const liveTel = useSimulationStore((s) => s.telemetry);
  const liveAtmo = useSimulationStore((s) => s.atmosphere);

  const vecXYZ = windVectorComponentsXYZ(liveWind.speedMs, liveWind.directionDeg);
  const refExtrapolatedToTarget = extrapolateWindSpeed(
    RAJAPALAYAM_SCREENING_REFERENCE.meanWindSpeedMs,
    RAJAPALAYAM_SCREENING_REFERENCE.referenceHeightM,
    selectedEvalHeightM,
    site.windShearAlpha
  );

  // VAWT Cp curve comparison data across TSR 0..5
  const vawtCurveData = Array.from({ length: 21 }, (_, idx) => {
    const tsr = Number((idx * 0.25).toFixed(2));
    const row: Record<string, number> = { tsr };
    for (const v of VAWT_COMPARISON_LIST) {
      row[v.id] = Number(v.cpCurve(tsr).toFixed(3));
    }
    return row;
  });

  if (section === 'overview') {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-50/70 border border-blue-200 rounded-xl p-3.5">
          <div>
            <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-600" />
              {site.projectName} — Project Design Basis ({site.locationName})
            </div>
            <div className="text-xs text-slate-600 mt-0.5">
              Coordinates: {site.latitudeDeg}° N, {site.longitudeDeg}° E · Altitude {site.altitudeM} m · Design Year {site.designYear}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <ProvenanceBadge label={windSummary.provenance} />
            <ProvenanceBadge label="user_defined" />
          </div>
        </div>

        {/* Editable Project & Site Configuration */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold text-slate-800 uppercase tracking-wider">Site & Reference Inputs</div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="text-[11px] text-slate-500 block">Location</label>
                <input
                  value={site.locationName}
                  onChange={(e) => updateSite({ locationName: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block">Design / Forecast Year</label>
                <input
                  type="number"
                  value={site.designYear}
                  onChange={(e) => updateSite({ designYear: Number(e.target.value) || 2027 })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block">Latitude (°N)</label>
                <input
                  type="number"
                  step={0.01}
                  value={site.latitudeDeg}
                  onChange={(e) => updateSite({ latitudeDeg: Number(e.target.value) })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block">Longitude (°E)</label>
                <input
                  type="number"
                  step={0.01}
                  value={site.longitudeDeg}
                  onChange={(e) => updateSite({ longitudeDeg: Number(e.target.value) })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block">Line-of-Sight Clearance Ref (m)</label>
                <input
                  type="number"
                  value={site.lineOfSightRefM}
                  onChange={(e) => updateSite({ lineOfSightRefM: Math.max(10, Number(e.target.value)) })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block">Wind Shear Exponent α</label>
                <input
                  type="number"
                  step={0.01}
                  min={0.05}
                  max={0.5}
                  value={site.windShearAlpha}
                  onChange={(e) => updateSite({ windShearAlpha: Number(e.target.value) || 0.18 })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
                />
              </div>
            </div>
            <div className="text-[11px] bg-amber-50 border border-amber-200 rounded-lg p-2 text-amber-800">
              {site.lineOfSightNote}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 uppercase tracking-wider">Active Turbine Rating & Geometry</span>
              <div className="flex gap-1">
                {(['4kw', '12kw'] as const).map((id) => (
                  <button
                    key={id}
                    onClick={() => setActiveDesignId(id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      activeDesignId === id
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-blue-50'
                    }`}
                  >
                    {id.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="text-[11px] text-slate-500 block">Install Height (ft) [Preliminary]</label>
                <input
                  type="number"
                  value={activeDesign.installationHeightFt}
                  onChange={(e) => updateActiveDesign({ installationHeightFt: Math.max(5, Number(e.target.value)) }, 'Installation height updated')}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block">Height Definition</label>
                <select
                  value={activeDesign.heightDefinition}
                  onChange={(e) => updateActiveDesign({ heightDefinition: e.target.value as HeightReferenceDefinition }, 'Height reference definition updated')}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1"
                >
                  <option value="rotor_center_height">Rotor Center Height</option>
                  <option value="overall_tower_height">Overall Tower Height</option>
                  <option value="rotor_base_height">Rotor Base Height</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block">Rotor Diameter D (m)</label>
                <input
                  type="number"
                  step={0.1}
                  value={activeDesign.rotorDiameterM}
                  onChange={(e) => updateActiveDesign({ rotorDiameterM: Math.max(0.5, Number(e.target.value)) }, 'Rotor diameter updated')}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block">Rotor Height H (m)</label>
                <input
                  type="number"
                  step={0.1}
                  value={activeDesign.rotorHeightM}
                  onChange={(e) => updateActiveDesign({ rotorHeightM: Math.max(0.5, Number(e.target.value)) }, 'Rotor height updated')}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block">System Architecture</label>
                <select
                  value={activeDesign.architectureType}
                  onChange={(e) => updateActiveDesign({ architectureType: e.target.value as SystemArchitectureType }, 'Architecture updated')}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1"
                >
                  <option value="standalone_wind">Standalone Wind</option>
                  <option value="wind_solar_hybrid_battery">Wind-Solar Hybrid + Battery</option>
                  <option value="hybrid_grid_tied">Hybrid + Grid Connection</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block">Gen Speed Ref (RPM, ≠ Rotor)</label>
                <input
                  type="number"
                  step={100}
                  value={activeDesign.generatorRatedRpmRef}
                  onChange={(e) => updateActiveDesign({ generatorRatedRpmRef: Math.max(100, Number(e.target.value)) }, 'Generator RPM assumption updated')}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
                />
              </div>
            </div>
            <div className="text-[11px] text-slate-500">{activeDesign.provenanceNote}</div>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-white border border-slate-200 rounded-xl p-3">
            <div className="text-[11px] text-slate-500">Extrapolated Site Mean</div>
            <div className="text-lg font-mono font-bold text-blue-700">{windSummary.meanSpeedAtTargetMs} m/s</div>
            <div className="text-[10px] text-slate-500">@ {selectedEvalHeightM.toFixed(2)} m · {windSummary.provenance}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3">
            <div className="text-[11px] text-slate-500">Dominant Direction</div>
            <div className="text-lg font-mono font-bold text-purple-700">{windSummary.dominantDirection} ({windSummary.dominantDirectionDeg.toFixed(0)}°)</div>
            <div className="text-[10px] text-slate-500">From active dataset</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3">
            <div className="text-[11px] text-slate-500">Forecast {site.designYear} (P50 Wind)</div>
            <div className="text-lg font-mono font-bold text-slate-900">{forecast.annualP50Kwh.toFixed(0)} kWh/yr</div>
            <div className="text-[10px] text-slate-500">P90: {forecast.annualP90Kwh.toFixed(0)} · P10: {forecast.annualP10Kwh.toFixed(0)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3">
            <div className="text-[11px] text-slate-500">Combined Wind+Solar P50</div>
            <div className="text-lg font-mono font-bold text-emerald-700">{forecast.annualCombinedP50Kwh.toFixed(0)} kWh/yr</div>
            <div className="text-[10px] text-slate-500">Solar: {forecast.annualSolarKwh.toFixed(0)} kWh/yr</div>
          </div>
        </div>

        {/* Version History */}
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 text-xs">
          <div className="font-semibold text-slate-800 mb-2">Configuration Version Log</div>
          <div className="space-y-1 max-h-24 overflow-y-auto font-mono text-[10px] text-slate-600">
            {configHistory.map((h, i) => (
              <div key={i}>• [{h.designId.toUpperCase()} v{h.version}] {h.note} ({new Date(h.timestamp).toLocaleTimeString()})</div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (section === 'wind_resource') {
    return (
      <div className="space-y-4">
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <strong>Regional Screening Reference:</strong> {RAJAPALAYAM_SCREENING_REFERENCE.note}{' '}
            Extrapolated via <span className="font-mono">V(z) = V_ref · (z / z_ref)^α</span> (α = {site.windShearAlpha}) to{' '}
            <strong>{selectedEvalHeightM.toFixed(2)} m</strong> gives <strong>{refExtrapolatedToTarget.toFixed(2)} m/s</strong> (modelled estimate, not a site measurement).
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl p-3 text-xs">
          <div className="flex items-center gap-2">
            <Wind className="w-4 h-4 text-blue-600" />
            <span className="font-semibold text-slate-800">Target Evaluation Height:</span>
            <select
              value={selectedEvalHeightM}
              onChange={(e) => setSelectedEvalHeightM(Number(e.target.value))}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono"
            >
              {SELECTABLE_HEIGHTS_M.map((h) => (
                <option key={h.heightM} value={h.heightM}>{h.label}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px]">
            <span>Weibull k={windSummary.weibullK} · c={windSummary.weibullC} m/s</span>
            <ProvenanceBadge label={windSummary.provenance} />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          {[
            ['Mean Wind', `${windSummary.meanSpeedAtTargetMs} m/s`],
            ['Median Wind', `${windSummary.medianSpeedAtTargetMs} m/s`],
            ['Max Observed', `${windSummary.maxSpeedAtTargetMs} m/s`],
            ['Mean Power Density', `${windSummary.meanPowerDensityWm2} W/m²`],
            ['Turbulence Int.', `${(windSummary.meanTurbulenceIntensity * 100).toFixed(1)}%`],
          ].map(([k, v]) => (
            <div key={k} className="bg-white border border-slate-200 rounded-xl p-2.5">
              <div className="text-[10px] text-slate-500">{k}</div>
              <div className="font-mono font-bold text-slate-900 mt-0.5">{v}</div>
            </div>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 h-64 flex flex-col">
          <div className="text-xs font-semibold text-slate-800 mb-2">
            Monthly Wind Speed & Power Density ({windSummary.datasetName} — {windSummary.provenance.toUpperCase()})
          </div>
          <div className="flex-1 min-h-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={windSummary.monthlyStats}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="monthLabel" fontSize={10} />
                <YAxis yAxisId="l" fontSize={10} stroke="#2563eb" />
                <YAxis yAxisId="r" orientation="right" fontSize={10} stroke="#7c3aed" />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '10px' }} />
                <Bar yAxisId="l" dataKey="meanSpeedMs" name="Mean Speed (m/s)" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar yAxisId="r" dataKey="powerDensityWm2" name="Power Density (W/m²)" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'atmosphere_direction') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 h-72 flex flex-col">
            <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5 mb-1">
              <Compass className="w-4 h-4 text-purple-600" />
              360° Wind Rose — Dominant: {windSummary.dominantDirection} ({windSummary.dominantDirectionDeg.toFixed(0)}°)
            </div>
            <div className="flex-1 min-h-0">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={windSummary.windRose}>
                  <PolarGrid stroke="#e2e8f0" />
                  <PolarAngleAxis dataKey="sector" fontSize={9} />
                  <PolarRadiusAxis fontSize={8} />
                  <Radar name="Frequency (%)" dataKey="frequencyPct" stroke="#2563eb" fill="#3b82f6" fillOpacity={0.35} />
                  <Radar name="Energy Share (%)" dataKey="energySharePct" stroke="#7c3aed" fill="#8b5cf6" fillOpacity={0.25} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '10px' }} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
            <div className="font-semibold text-slate-800">Live 3D Atmospheric & Velocity Vector Components</div>
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
              <div className="bg-slate-50 rounded-lg p-2 border border-slate-100">
                <div className="text-[10px] text-slate-500 font-sans">Wind Speed & Cardinal</div>
                <div className="font-semibold text-blue-700">{liveWind.speedMs.toFixed(2)} m/s · {degreesToCardinal16(liveWind.directionDeg)} ({liveWind.directionDeg.toFixed(0)}°)</div>
              </div>
              <div className="bg-slate-50 rounded-lg p-2 border border-slate-100">
                <div className="text-[10px] text-slate-500 font-sans">3D Velocity (Vx, Vy, Vz)</div>
                <div className="font-semibold text-slate-800">({vecXYZ.vx.toFixed(2)}, {vecXYZ.vy.toFixed(2)}, {vecXYZ.vz.toFixed(2)}) m/s</div>
              </div>
              <div className="bg-slate-50 rounded-lg p-2 border border-slate-100">
                <div className="text-[10px] text-slate-500 font-sans">Air Temp / Pressure / ρ</div>
                <div className="font-semibold text-slate-800">{liveAtmo.temperatureC.toFixed(1)} °C · {(liveAtmo.pressurePa / 100).toFixed(1)} hPa · {liveTel.airDensityKgM3.toFixed(3)} kg/m³</div>
              </div>
              <div className="bg-slate-50 rounded-lg p-2 border border-slate-100">
                <div className="text-[10px] text-slate-500 font-sans">Relative Blade Speed / Altitude</div>
                <div className="font-semibold text-purple-700">{(liveTel.blades[0]?.localRelVelocityMs ?? liveWind.speedMs).toFixed(2)} m/s · {site.altitudeM} m ASL</div>
              </div>
              <div className="bg-slate-50 rounded-lg p-2 border border-slate-100">
                <div className="text-[10px] text-slate-500 font-sans">Terrain / Roughness z₀</div>
                <div className="font-semibold text-slate-800">{site.terrainCategory} (z₀ = {site.surfaceRoughnessZ0M} m)</div>
              </div>
              <div className="bg-slate-50 rounded-lg p-2 border border-slate-100">
                <div className="text-[10px] text-slate-500 font-sans">Turbulence & Shear α</div>
                <div className="font-semibold text-slate-800">TI {(windSummary.meanTurbulenceIntensity * 100).toFixed(1)}% · α = {site.windShearAlpha}</div>
              </div>
            </div>
            <div className="text-[11px] text-slate-500">
              Note: Rainfall, soil moisture, and any substance-specific PPM gas concentration (e.g., CO₂ ppm) are marked unavailable unless supplied via uploaded site logs or external hardware sensors.
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Section 4: Five VAWT Architectures + AEROSPIRA Archimedean Spiral
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between bg-white border border-slate-200 rounded-xl p-3 text-xs">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-blue-600" />
          <span className="font-semibold text-slate-800">Primary + 5 VAWT Architecture Comparison</span>
        </div>
        <ProvenanceBadge label="estimated" />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-3.5 h-56 flex flex-col">
        <div className="text-xs font-semibold text-slate-800 mb-1">
          Estimated Cp vs Tip-Speed Ratio (TSR λ) — Preliminary Unvalidated Curves
        </div>
        <div className="flex-1 min-h-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={vawtCurveData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="tsr" fontSize={10} />
              <YAxis domain={[0, 0.42]} fontSize={10} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: '9px' }} />
              <Line type="monotone" dataKey="archimedean_spiral" name="AEROSPIRA Spiral" stroke="#2563eb" strokeWidth={2.5} dot={false} />
              <Line type="monotone" dataKey="savonius" name="Savonius" stroke="#f59e0b" strokeWidth={1.6} dot={false} />
              <Line type="monotone" dataKey="darrieus" name="Darrieus" stroke="#7c3aed" strokeWidth={1.6} dot={false} />
              <Line type="monotone" dataKey="h_rotor" name="H-Rotor" stroke="#10b981" strokeWidth={1.6} dot={false} />
              <Line type="monotone" dataKey="helical_darrieus" name="Helical Darrieus" stroke="#06b6d4" strokeWidth={1.6} dot={false} />
              <Line type="monotone" dataKey="hybrid_savonius_darrieus" name="Hybrid Sav-Dar" stroke="#ec4899" strokeWidth={1.6} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
        {VAWT_COMPARISON_LIST.map((v) => {
          const selected = activeDesign.selectedVawt === v.id;
          return (
            <div
              key={v.id}
              className={`rounded-xl border p-3 space-y-1.5 transition-all ${
                selected ? 'bg-blue-50/70 border-blue-400 shadow-xs' : 'bg-white border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold text-slate-900">{v.name}</div>
                {v.isPrimaryAerospira && (
                  <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[9px] font-semibold">PRIMARY</span>
                )}
              </div>
              <div className="text-[11px] font-mono text-purple-700">
                Est. Cp_max: {v.estimatedCpMax} · Opt TSR: {v.optimalTsrRange[0]}–{v.optimalTsrRange[1]}
              </div>
              <div className="text-[11px] text-slate-600">{v.principle}</div>
              <div className="text-[10px] text-slate-500"><strong>Startup:</strong> {v.selfStarting}</div>
              <div className="text-[10px] text-slate-500"><strong>Rajapalayam Fit:</strong> {v.rajapalayamSuitability}</div>
              <button
                onClick={() => updateActiveDesign({ selectedVawt: v.id as VawtArchitectureId, cpNominal: v.estimatedCpMax }, `Selected ${v.name}`)}
                className={`w-full mt-1 py-1 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                  selected
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 hover:bg-blue-50 text-slate-700'
                }`}
              >
                {selected && <CheckCircle2 className="w-3.5 h-3.5" />}
                {selected ? 'Active Architecture' : 'Apply to Design'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
