import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Compass,
  Download,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Tag,
} from 'lucide-react';
import { useWindWiseStore } from '../useWindWiseStore';
import {
  ARCHIMEDES_GLB_SPECS,
  DEFAULT_ARCHIMEDES_PARAMS,
  evaluateArchimedesSite,
  type ArchimedesCalibrationParams,
} from './archimedesPerfEngine';
import {
  TWIN_ARCHITECTURES,
  TWIN_ARCHITECTURE_MAP,
  evaluateTwinInstantState,
  evaluateTwinSiteMetrics,
  getTwinTurbineOptions,
  mapTurbineToArchitecture,
  type TwinArchitectureId,
} from './turbineTwinEngine';
import {
  ArchimedesTerrainViewer,
  type SelectedPartInfo,
  type TwinCameraPreset,
  type TwinVizMode,
} from './ArchimedesTerrainViewer';
import {
  fetchSiteTerrainGrid,
  sampleTerrainElevationM,
  type TerrainGridData,
} from './terrainService';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const VIZ_MODES: Array<{ id: TwinVizMode; label: string }> = [
  { id: 'normal', label: 'Normal 3D' },
  { id: 'velocity', label: 'Velocity' },
  { id: 'pressure', label: 'Pressure' },
  { id: 'temperature', label: 'Temperature' },
  { id: 'torque', label: 'Torque' },
  { id: 'force', label: 'Force Vectors' },
  { id: 'material', label: 'Materials' },
  { id: 'wireframe', label: 'Wireframe' },
];

export const DigitalTwinPage: React.FC = () => {
  const location = useWindWiseStore((s) => s.location);
  const windData = useWindWiseStore((s) => s.windData);
  const recommendation = useWindWiseStore((s) => s.recommendation);
  const closeDigitalTwin = useWindWiseStore((s) => s.closeDigitalTwin);

  const viewerContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [selectedPart, setSelectedPart] = useState<SelectedPartInfo | null>(null);

  const turbineOptions = useMemo(() => getTwinTurbineOptions(), []);

  // Automatically default to the exact recommended turbine model & architecture!
  const recommendedTurbine = recommendation?.recommendedModel?.turbine ?? recommendation?.bestVawt?.turbine ?? null;
  const recommendedArchId: TwinArchitectureId = recommendedTurbine
    ? mapTurbineToArchitecture(recommendedTurbine)
    : 'vawt_h_darrieus';
  const recommendedModelId = recommendedTurbine?.id ?? 'vawt-aeolos-v-3kw';

  const [architectureId, setArchitectureId] = useState<TwinArchitectureId>(recommendedArchId);
  const [selectedModelId, setSelectedModelId] = useState<string>(recommendedModelId);

  // Sync automatically if user opens a different saved assessment recommendation
  useEffect(() => {
    setArchitectureId(recommendedArchId);
    setSelectedModelId(recommendedModelId);
    setSelectedPart(null);
  }, [recommendedModelId, recommendedArchId]);

  const activeOption = useMemo(
    () => turbineOptions.find((o) => o.id === selectedModelId) ?? turbineOptions[0],
    [turbineOptions, selectedModelId]
  );
  const activeArchMeta = TWIN_ARCHITECTURE_MAP[architectureId];

  const [terrain, setTerrain] = useState<TerrainGridData>({
    status: 'estimated_fallback',
    source: 'Loading DEM terrain grid...',
    gridSize: 9,
    halfSpanDeg: 0.008,
    spanMetersApprox: 1780,
    centerLat: location?.latitude ?? 9.4533,
    centerLon: location?.longitude ?? 77.8024,
    centerElevationM: location?.elevationM ?? 105,
    minElevationM: location?.elevationM ?? 105,
    maxElevationM: location?.elevationM ?? 105,
    reliefM: 0,
    elevations: new Array<number>(81).fill(location?.elevationM ?? 105),
    retrievedAt: new Date().toISOString(),
    reconstructionNote: 'Fetching real Open-Meteo DEM elevation grid...',
  });

  const initialWindMs = recommendation?.obstructionDeratedHubSpeedMs ?? 3.5;
  const initialWindDir = windData?.nasaPower?.dominantDirectionDeg ?? 240;

  const [windSpeedMs, setWindSpeedMs] = useState<number>(Math.max(1.5, Number(initialWindMs.toFixed(1))));
  const [windDirectionDeg, setWindDirectionDeg] = useState<number>(initialWindDir);
  const [isPlaying, setIsPlaying] = useState(true);
  const [vizMode, setVizMode] = useState<TwinVizMode>('normal');
  const [cameraPreset, setCameraPreset] = useState<TwinCameraPreset>('iso');
  const [cameraPresetNonce, setCameraPresetNonce] = useState(0);
  const [resetRotorNonce, setResetRotorNonce] = useState(0);
  const [config, setConfig] = useState<ArchimedesCalibrationParams>({
    ...DEFAULT_ARCHIMEDES_PARAMS,
    hubHeightM: recommendation?.estimatedHubHeightM ?? 9.0,
    turbineYawDeg: initialWindDir,
  });

  useEffect(() => {
    if (!location) return;
    let active = true;
    void fetchSiteTerrainGrid(location.latitude, location.longitude, location.elevationM).then((g) => {
      if (active) setTerrain(g);
    });
    return () => {
      active = false;
    };
  }, [location?.latitude, location?.longitude]);

  const handleSelectArchitecture = (archId: TwinArchitectureId) => {
    setArchitectureId(archId);
    setSelectedPart(null);
    if (archId === recommendedArchId) {
      setSelectedModelId(recommendedModelId);
    } else {
      const def = TWIN_ARCHITECTURE_MAP[archId].defaultModelId;
      setSelectedModelId(def);
    }
    setCameraPreset('iso');
    setCameraPresetNonce((n) => n + 1);
  };

  const handleSelectModel = (modelId: string) => {
    setSelectedModelId(modelId);
    setSelectedPart(null);
    const opt = turbineOptions.find((o) => o.id === modelId);
    if (opt) setArchitectureId(opt.architectureId);
  };

  const localGroundElevM = useMemo(
    () => sampleTerrainElevationM(terrain, config.siteOffsetXNorm, config.siteOffsetZNorm),
    [terrain, config.siteOffsetXNorm, config.siteOffsetZNorm]
  );

  const airDensity = windData?.nasaPower?.airDensityKgM3 ?? 1.15;
  const ambientTempC = windData?.nasaPower?.meanTemperatureC ?? 29.0;

  const instantState = useMemo(
    () =>
      evaluateTwinInstantState({
        selectedModelId,
        architectureId,
        windSpeedMs,
        windDirectionDeg,
        airDensityKgM3: airDensity,
        archConfig: config,
        turbineYawDeg: config.turbineYawDeg,
      }),
    [selectedModelId, architectureId, windSpeedMs, windDirectionDeg, airDensity, config]
  );

  // Live IS 875 Pt 3 Cantilever Mast Structural Metrics for the active turbine's swept area!
  const structuralLive = useMemo(() => {
    const qDyn = 0.5 * airDensity * instantState.effectiveWindMs * instantState.effectiveWindMs;
    const ct = architectureId === 'hawt_3blade' ? 0.85 : architectureId === 'vawt_savonius' ? 1.25 : 1.05;
    const thrustN = qDyn * instantState.sweptAreaM2 * ct;
    const H = config.hubHeightM;
    const momentKnm = (thrustN * H) / 1000;
    const dOut = 0.14;
    const dIn = 0.128;
    const iMast = (Math.PI / 64) * (dOut ** 4 - dIn ** 4);
    const stressMpa = ((thrustN * H * (dOut * 0.5)) / iMast) / 1e6;
    const yieldUtilPct = Math.min(100, (stressMpa / 250) * 100);
    const safetyFactor = stressMpa > 0.05 ? Math.min(99, 250 / stressMpa) : 99;
    const tipDeflMm = ((thrustN * H ** 3) / (3 * 205e9 * iMast)) * 1000;
    return {
      thrustN: Number(thrustN.toFixed(1)),
      momentKnm: Number(momentKnm.toFixed(2)),
      stressMpa: Number(stressMpa.toFixed(2)),
      yieldUtilPct: Number(yieldUtilPct.toFixed(1)),
      safetyFactor: Number(safetyFactor.toFixed(1)),
      tipDeflMm: Number(tipDeflMm.toFixed(1)),
    };
  }, [airDensity, instantState.effectiveWindMs, instantState.sweptAreaM2, config.hubHeightM, architectureId]);

  const activeSiteMetrics = useMemo(() => {
    if (!windData || !recommendation) return null;
    return evaluateTwinSiteMetrics({
      selectedModelId,
      architectureId,
      windData,
      baseRecommendation: recommendation,
      archConfig: config,
      hubHeightM: config.hubHeightM,
      localElevDeltaM: localGroundElevM - terrain.centerElevationM,
    });
  }, [selectedModelId, architectureId, windData, recommendation, config, localGroundElevM, terrain.centerElevationM]);

  // Separate Archimedean comparison column stays available in 3-way table regardless of active 3D view
  const archComparisonMetrics = useMemo(() => {
    if (!windData || !recommendation) return null;
    return evaluateArchimedesSite({
      windData,
      baseRecommendation: recommendation,
      config,
      localElevDeltaM: localGroundElevM - terrain.centerElevationM,
    });
  }, [windData, recommendation, config, localGroundElevM, terrain.centerElevationM]);

  const monthlyData = useMemo(
    () =>
      activeSiteMetrics
        ? MONTHS.map((m, i) => ({ month: m, kwh: activeSiteMetrics.monthlyBreakdownKwh[i] }))
        : [],
    [activeSiteMetrics]
  );

  const handleReset = () => {
    setArchitectureId(recommendedArchId);
    setSelectedModelId(recommendedModelId);
    setWindSpeedMs(Math.max(1.5, Number(initialWindMs.toFixed(1))));
    setWindDirectionDeg(initialWindDir);
    setConfig({
      ...DEFAULT_ARCHIMEDES_PARAMS,
      hubHeightM: recommendation?.estimatedHubHeightM ?? 9.0,
      turbineYawDeg: initialWindDir,
    });
    setVizMode('normal');
    setResetRotorNonce((n) => n + 1);
    setCameraPreset('iso');
    setCameraPresetNonce((n) => n + 1);
  };

  const handleSnapshot = () => {
    const c = canvasRef.current;
    if (!c) return;
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `WindWise_${architectureId}_${location?.latitude.toFixed(4)}_${location?.longitude.toFixed(4)}_${vizMode}.png`;
    a.click();
  };

  const toggleFullscreen = async () => {
    const el = viewerContainerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      try {
        await el.requestFullscreen();
        setIsFullscreen(true);
      } catch {
        setIsFullscreen((v) => !v);
      }
    } else {
      await document.exitFullscreen().catch(() => undefined);
      setIsFullscreen(false);
    }
  };

  if (!location || !windData || !recommendation || !activeSiteMetrics || !archComparisonMetrics) {
    return (
      <div className="max-w-lg mx-auto px-4 py-12 text-center space-y-3">
        <p className="text-sm text-slate-600">No active location assessment loaded.</p>
        <button
          onClick={closeDigitalTwin}
          className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
        >
          Back to Assessment
        </button>
      </div>
    );
  }

  const isViewingRecommended = selectedModelId === recommendedModelId;
  const activeRotorDia =
    architectureId === 'archimedean_glb' ? config.rotorDiameterM : activeOption.rotorDiameterM;
  const activeRotorHeight =
    architectureId === 'archimedean_glb' ? null : activeOption.rotorHeightM;

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-5 pt-4 pb-28 space-y-4">
      {/* Executive Workstation Header */}
      <div className="bg-slate-900 text-white rounded-2xl p-4 shadow-md flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={closeDigitalTwin}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight truncate">
                {activeArchMeta.fullLabel} — Digital Twin
              </h1>
              {isViewingRecommended ? (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-[10px] font-bold inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> RECOMMENDED FOR SITE
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-400/30 text-[10px] font-bold">
                  COMPARING MODEL
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-300 font-mono mt-0.5 truncate">
              {location.locality || location.city || location.district || 'India Site'} • {location.latitude.toFixed(5)}° N,{' '}
              {location.longitude.toFixed(5)}° E • Elev {localGroundElevM.toFixed(1)} m AMSL (
              {terrain.status === 'connected' ? `Open-Meteo DEM Relief ${terrain.reliefM} m` : 'Flat Fallback'})
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setIsPlaying((p) => !p)}
            className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Pause' : 'Resume'}
          </button>
          <button
            onClick={handleSnapshot}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Snapshot PNG
          </button>
          <button
            onClick={handleReset}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
          <button
            onClick={() => void toggleFullscreen()}
            className="px-3 py-1.5 rounded-xl bg-purple-600/80 hover:bg-purple-500 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            {isFullscreen ? 'Exit' : 'Fullscreen'}
          </button>
        </div>
      </div>

      {/* ALL-TURBINE 3D ARCHITECTURE SWITCHER (HAWT + All VAWT Types + Archimedean GLB) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-2.5 shadow-2xs space-y-2">
        <div className="flex items-center justify-between flex-wrap gap-2 px-1">
          <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5 text-blue-600" />
            3D Turbine Architecture (HAWT & VAWT Types)
          </div>
          <div className="text-[11px] text-slate-500">
            Site Recommended:{' '}
            <button
              onClick={() => handleSelectModel(recommendedModelId)}
              className="font-bold text-emerald-700 hover:underline cursor-pointer"
            >
              {recommendedTurbine ? `${recommendedTurbine.category} — ${recommendedTurbine.modelName}` : 'VAWT'}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
          {TWIN_ARCHITECTURES.map((arch) => {
            const active = architectureId === arch.id;
            const isRec = recommendedArchId === arch.id;
            return (
              <button
                key={arch.id}
                onClick={() => handleSelectArchitecture(arch.id)}
                className={`relative rounded-xl border px-2.5 py-2 text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-slate-900 border-slate-900 text-white shadow-xs'
                    : isRec
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950 hover:bg-emerald-100'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-blue-50 hover:border-blue-200'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                      active
                        ? arch.category === 'HAWT'
                          ? 'bg-sky-500/30 text-sky-200'
                          : 'bg-purple-500/30 text-purple-200'
                        : arch.category === 'HAWT'
                          ? 'bg-blue-100 text-blue-700'
                          : 'bg-purple-100 text-purple-700'
                    }`}
                  >
                    {arch.category}
                  </span>
                  {isRec && (
                    <span
                      className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                        active ? 'bg-emerald-500 text-white' : 'bg-emerald-600 text-white'
                      }`}
                    >
                      BEST
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-bold mt-1 leading-tight">{arch.shortLabel}</div>
                <div className={`text-[9.5px] mt-0.5 ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                  Cp {arch.cpRangeLabel}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split: 3D Engineering Viewport + Controls & Structural Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div ref={viewerContainerRef} className="lg:col-span-8 flex flex-col gap-2.5">
          {/* Visualization & Camera Toolbar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-2 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
            <div className="flex flex-wrap gap-1">
              {VIZ_MODES.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setVizMode(m.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    vizMode === m.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 flex-wrap">
              <button
                onClick={() => setShowLabels((v) => !v)}
                className={`px-2 py-1 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1 border cursor-pointer ${
                  showLabels
                    ? 'bg-blue-50 border-blue-300 text-blue-700'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                <Tag className="w-3 h-3" /> Callouts
              </button>
              <Camera className="w-3.5 h-3.5 text-slate-400 mx-0.5" />
              {(['iso', 'front', 'side', 'top', 'flange'] as const).map((cp) => (
                <button
                  key={cp}
                  onClick={() => {
                    setCameraPreset(cp);
                    setCameraPresetNonce((n) => n + 1);
                  }}
                  className="px-2 py-1 rounded-lg text-[10px] font-semibold uppercase bg-slate-50 border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                >
                  {cp}
                </button>
              ))}
            </div>
          </div>

          <div className="h-[410px] sm:h-[510px] w-full">
            <ArchimedesTerrainViewer
              terrain={terrain}
              architectureId={architectureId}
              modelLabel={instantState.modelLabel}
              rotorDiaM={activeRotorDia}
              rotorHeightM={activeRotorHeight}
              config={config}
              windSpeedMs={windSpeedMs}
              windDirectionDeg={windDirectionDeg}
              isPlaying={isPlaying}
              vizMode={vizMode}
              instantState={instantState}
              cameraPreset={cameraPreset}
              cameraPresetNonce={cameraPresetNonce}
              ambientTempC={ambientTempC}
              resetRotorNonce={resetRotorNonce}
              showLabels={showLabels}
              latitude={location.latitude}
              longitude={location.longitude}
              onSelectPart={setSelectedPart}
              onCanvasReady={(c) => {
                canvasRef.current = c;
              }}
            />
          </div>

          {/* Executive Component Inspector Strip */}
          <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            {selectedPart ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="font-bold text-slate-900">{selectedPart.label}</span>
                <span className="text-slate-600">{selectedPart.material}</span>
                <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold text-[10px]">
                  {selectedPart.status}
                </span>
              </div>
            ) : (
              <span className="text-slate-500">
                Click any 3D component (Blades, Hub/Generator, Bolted Flange, Mast, Foundation) to inspect material & structural state.
              </span>
            )}
            <span className="text-[10px] font-mono text-slate-400">
              {architectureId === 'archimedean_glb'
                ? `${ARCHIMEDES_GLB_SPECS.filePath} • ${ARCHIMEDES_GLB_SPECS.rawTriangles.toLocaleString()} tris`
                : `${activeArchMeta.axisLabel} • ${instantState.powerCurveSourceLabel}`}
            </span>
          </div>
        </div>

        {/* Right Controls & Structural Safety Column */}
        <div className="lg:col-span-4 space-y-3">
          {/* Specific Model Selector Dropdown */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2 text-xs">
            <label htmlFor="twin-model-select" className="block font-bold text-slate-900">
              Active Turbine Model (11 DB Models + GLB)
            </label>
            <select
              id="twin-model-select"
              value={selectedModelId}
              onChange={(e) => handleSelectModel(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {turbineOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.id === recommendedModelId ? '★ [RECOMMENDED] ' : ''}
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 leading-snug">
              {activeArchMeta.engineeringSummary}
            </p>
          </div>

          {/* Quick Executive Scenario Presets */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2 text-xs">
            <div className="font-bold text-slate-900">Quick Wind Scenarios</div>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { label: `Site Avg (${initialWindMs.toFixed(1)} m/s)`, v: Math.max(1.5, Number(initialWindMs.toFixed(1))) },
                { label: 'Monsoon (6.5 m/s)', v: 6.5 },
                { label: 'Rated (11.0 m/s)', v: 11.0 },
                { label: 'Gust (18.0 m/s)', v: 18.0 },
              ].map((sc) => (
                <button
                  key={sc.label}
                  onClick={() => setWindSpeedMs(sc.v)}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    Math.abs(windSpeedMs - sc.v) < 0.2
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-blue-50'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
          </div>

          {/* Wind & Placement */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 text-xs">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <Sliders className="w-4 h-4 text-blue-600" />
              Wind, Yaw & Site Placement
            </div>
            <label className="block">
              <div className="flex justify-between font-medium text-slate-700">
                <span>Wind Velocity</span>
                <span className="font-mono text-blue-700">{windSpeedMs.toFixed(1)} m/s</span>
              </div>
              <input type="range" min={0} max={25} step={0.1} value={windSpeedMs} onChange={(e) => setWindSpeedMs(Number(e.target.value))} className="w-full mt-1 accent-blue-600" />
            </label>
            <label className="block">
              <div className="flex justify-between font-medium text-slate-700">
                <span>Wind Direction</span>
                <span className="font-mono text-blue-700">{Math.round(windDirectionDeg)}°</span>
              </div>
              <input type="range" min={0} max={360} step={1} value={windDirectionDeg} onChange={(e) => setWindDirectionDeg(Number(e.target.value))} className="w-full mt-1 accent-blue-600" />
            </label>

            {activeArchMeta.isOmnidirectional ? (
              <div className="rounded-lg bg-purple-50 border border-purple-200 px-2.5 py-1.5 text-[11px] font-medium text-purple-800 flex items-center justify-between">
                <span>Yaw Tracking</span>
                <span className="font-bold">Omnidirectional 360°</span>
              </div>
            ) : (
              <label className="block">
                <div className="flex justify-between font-medium text-slate-700">
                  <span>Turbine Intake Yaw</span>
                  <span className="font-mono text-purple-700">{Math.round(config.turbineYawDeg)}°</span>
                </div>
                <input type="range" min={0} max={360} step={1} value={config.turbineYawDeg} onChange={(e) => setConfig((c) => ({ ...c, turbineYawDeg: Number(e.target.value) }))} className="w-full mt-1 accent-purple-600" />
              </label>
            )}

            <div className="grid grid-cols-3 gap-1.5 pt-1">
              {(['ground', 'pole_mounted', 'rooftop'] as const).map((mt) => (
                <button
                  key={mt}
                  onClick={() => setConfig((c) => ({ ...c, mountType: mt }))}
                  className={`py-1.5 rounded-lg text-[10px] font-bold capitalize border cursor-pointer ${
                    config.mountType === mt
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  {mt.replace('_', ' ')}
                </button>
              ))}
            </div>
            <label className="block">
              <div className="flex justify-between font-medium text-slate-700">
                <span>Mounting Mast Height</span>
                <span className="font-mono">{config.hubHeightM.toFixed(1)} m</span>
              </div>
              <input type="range" min={4} max={18} step={0.5} value={config.hubHeightM} onChange={(e) => setConfig((c) => ({ ...c, hubHeightM: Number(e.target.value) }))} className="w-full mt-1 accent-blue-600" />
            </label>
          </div>

          {/* Live Structural Safety Panel */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Live Mast Structural Audit
              </span>
              <span className="font-mono text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                SF {structuralLive.safetyFactor}×
              </span>
            </div>
            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all ${structuralLive.yieldUtilPct > 70 ? 'bg-rose-500' : structuralLive.yieldUtilPct > 40 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                style={{ width: `${Math.max(2, structuralLive.yieldUtilPct)}%` }}
              />
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-mono text-slate-700 pt-1">
              <span>Thrust: {structuralLive.thrustN} N</span>
              <span>Moment: {structuralLive.momentKnm} kN·m</span>
              <span>Stress: {structuralLive.stressMpa} MPa</span>
              <span>Defl: {structuralLive.tipDeflMm} mm</span>
            </div>
          </div>

          {/* Active Model Specs OR Archimedean Calibration */}
          {architectureId === 'archimedean_glb' ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">Archimedean GLB Calibration</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-purple-50 text-purple-700">
                  Preliminary Est.
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label htmlFor="arch-rotor-dia">
                  <span className="text-[10px] text-slate-500">Rotor Ø (m)</span>
                  <input id="arch-rotor-dia" name="rotorDiameterM" type="number" step={0.1} min={0.6} max={3.5} value={config.rotorDiameterM} onChange={(e) => setConfig((c) => ({ ...c, rotorDiameterM: Math.max(0.5, Number(e.target.value) || 1.5) }))} className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 font-mono" />
                </label>
                <label htmlFor="arch-cp-max">
                  <span className="text-[10px] text-slate-500">Cp Max (&lt; 0.593)</span>
                  <input id="arch-cp-max" name="cpMax" type="number" step={0.02} min={0.08} max={0.42} value={config.cpMax} onChange={(e) => setConfig((c) => ({ ...c, cpMax: Math.max(0.08, Math.min(0.42, Number(e.target.value) || 0.24)) }))} className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 font-mono" />
                </label>
                <label htmlFor="arch-efficiency">
                  <span className="text-[10px] text-slate-500">Efficiency η</span>
                  <input id="arch-efficiency" name="combinedEfficiency" type="number" step={0.02} min={0.4} max={0.95} value={config.combinedEfficiency} onChange={(e) => setConfig((c) => ({ ...c, combinedEfficiency: Math.max(0.4, Math.min(0.95, Number(e.target.value) || 0.78)) }))} className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 font-mono" />
                </label>
                <label htmlFor="arch-gen-rating">
                  <span className="text-[10px] text-slate-500">Gen Rating (W)</span>
                  <input id="arch-gen-rating" name="generatorRatedPowerW" type="number" step={100} min={300} max={6000} value={config.generatorRatedPowerW} onChange={(e) => setConfig((c) => ({ ...c, generatorRatedPowerW: Math.max(300, Number(e.target.value) || 1500) }))} className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 font-mono" />
                </label>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">Active Rotor Specifications</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                  {activeOption.category}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-mono text-slate-700">
                <span>Rated: {activeOption.ratedPowerKw} kW</span>
                <span>Cut-In: {activeOption.cutInMs} m/s</span>
                <span>Rotor Ø: {activeOption.rotorDiameterM} m</span>
                <span>Height: {activeOption.rotorHeightM ? `${activeOption.rotorHeightM} m` : 'Circular'}</span>
                <span>Swept A: {instantState.sweptAreaM2} m²</span>
                <span>Opt. TSR: {instantState.tsr}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Live Engineering KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        {[
          ['Wind Velocity', `${instantState.effectiveWindMs} m/s`],
          ['Rotor Speed', `${instantState.rotorRpm} RPM`],
          ['Shaft Torque', `${instantState.torqueNm} Nm`],
          ['Mech Power', `${instantState.mechanicalPowerW} W`],
          ['Elec Power', `${instantState.electricalPowerW} W`],
          ['Operating Cp', `${instantState.cpOperating}`],
          ['Annual Yield', `${activeSiteMetrics.annualKwh} kWh`],
          ['Est. CO₂ Offset', `${(activeSiteMetrics.annualKwh * 0.82).toFixed(0)} kg/yr`],
        ].map(([k, v]) => (
          <div key={k} className="bg-white rounded-xl border border-slate-200 p-2.5 shadow-2xs">
            <div className="text-[10px] text-slate-500 font-medium">{k}</div>
            <div className="text-sm font-bold text-slate-900 font-mono mt-0.5">{v}</div>
          </div>
        ))}
      </div>

      {/* 3-Way Comparison Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-2xs">
        <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
            HAWT vs Generic VAWT vs Archimedean Spiral VAWT (Separate Evaluation)
          </h2>
          <span className="text-[10px] text-slate-500">
            HAWT & Generic VAWT scores preserved verbatim • CO₂ assumes 0.82 kg/kWh India grid factor
          </span>
        </div>
        <table className="w-full text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
            <tr>
              <th className="py-2.5 px-3">Parameter</th>
              <th className="py-2.5 px-3">HAWT ({recommendation.bestHawt.turbine.modelName})</th>
              <th className="py-2.5 px-3">Generic VAWT ({recommendation.bestVawt.turbine.modelName})</th>
              <th className="py-2.5 px-3 bg-purple-50 text-purple-900 font-bold">
                Archimedean Spiral (Est.)
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono">
            <tr>
              <td className="py-2 px-3 font-sans text-slate-600">Cut-In Speed</td>
              <td className="py-2 px-3">{recommendation.bestHawt.turbine.cutInMs} m/s</td>
              <td className="py-2 px-3">{recommendation.bestVawt.turbine.cutInMs} m/s</td>
              <td className="py-2 px-3 bg-purple-50/40">{config.cutInSpeedMs} m/s</td>
            </tr>
            <tr>
              <td className="py-2 px-3 font-sans text-slate-600">Annual Generation</td>
              <td className="py-2 px-3">{recommendation.bestHawt.netAepKwh} kWh/yr</td>
              <td className="py-2 px-3">{recommendation.bestVawt.netAepKwh} kWh/yr</td>
              <td className="py-2 px-3 bg-purple-50/40 font-bold text-purple-800">{archComparisonMetrics.annualKwh} kWh/yr</td>
            </tr>
            <tr>
              <td className="py-2 px-3 font-sans text-slate-600">Monthly Generation</td>
              <td className="py-2 px-3">{(recommendation.bestHawt.netAepKwh / 12).toFixed(1)} kWh</td>
              <td className="py-2 px-3">{(recommendation.bestVawt.netAepKwh / 12).toFixed(1)} kWh</td>
              <td className="py-2 px-3 bg-purple-50/40">{archComparisonMetrics.monthlyKwh} kWh</td>
            </tr>
            <tr>
              <td className="py-2 px-3 font-sans text-slate-600">Est. Installed Cost</td>
              <td className="py-2 px-3">₹{recommendation.bestHawt.estimatedInstalledCostInr.toLocaleString('en-IN')}</td>
              <td className="py-2 px-3">₹{recommendation.bestVawt.estimatedInstalledCostInr.toLocaleString('en-IN')}</td>
              <td className="py-2 px-3 bg-purple-50/40">₹{archComparisonMetrics.estimatedInstalledCostInr.toLocaleString('en-IN')}</td>
            </tr>
            <tr>
              <td className="py-2 px-3 font-sans font-bold text-slate-900">Overall Score</td>
              <td className="py-2 px-3 font-bold">{recommendation.hawtScore} / 100</td>
              <td className="py-2 px-3 font-bold">{recommendation.vawtScore} / 100</td>
              <td className="py-2 px-3 bg-purple-100 text-purple-950 font-extrabold">{archComparisonMetrics.overallScore} / 100</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Synchronized Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <h3 className="text-xs font-bold text-slate-900 mb-2">
            {instantState.modelLabel} — Wind Speed vs Electrical Power (W) & RPM
          </h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={activeSiteMetrics.powerCurveSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="windMs" tick={{ fontSize: 10 }} unit=" m/s" />
                <YAxis yAxisId="left" tick={{ fontSize: 10 }} unit=" W" />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line yAxisId="left" type="monotone" dataKey="powerW" name="Elec Power (W)" stroke="#2563eb" dot={false} strokeWidth={2} />
                <Line yAxisId="right" type="monotone" dataKey="rpm" name="Rotor RPM" stroke="#7c3aed" dot={false} strokeWidth={1.6} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <h3 className="text-xs font-bold text-slate-900 mb-2">
            {instantState.modelLabel} — Estimated Monthly Generation (kWh)
          </h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} unit=" kWh" />
                <Tooltip />
                <Bar dataKey="kwh" name="Est. Generation (kWh)" fill="#2563eb" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
