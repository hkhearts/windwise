import React, { useEffect, useState } from 'react';
import { Minimize2, Pause, Play, RotateCcw, TrainFront, Wind } from 'lucide-react';
import { Viewport3D } from '../components/Viewport3D';
import { LeftControlPanel } from '../components/LeftControlPanel';
import { RightModeToolbar } from '../components/RightModeToolbar';
import { BottomTelemetryAndCharts } from '../components/BottomTelemetryAndCharts';
import { ComponentInspectorModal } from '../components/ComponentInspectorModal';
import { TopNavBar } from '../components/TopNavBar';
import { useSimulationStore } from '../store/useSimulationStore';
import { usePlatformStore } from '../store/usePlatformStore';

export const TurbineDigitalTwinPage: React.FC = () => {
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [telemetryExpanded, setTelemetryExpanded] = useState(false);
  const [chartsOpen, setChartsOpen] = useState(false);
  const [fullscreenScene, setFullscreenScene] = useState(false);
  const [glbModalOpen, setGlbModalOpen] = useState(false);

  const togglePauseResume = useSimulationStore((s) => s.togglePauseResume);
  const requestCameraPreset = useSimulationStore((s) => s.requestCameraPreset);
  const resetSimulation = useSimulationStore((s) => s.resetSimulation);

  const playback = usePlatformStore((s) => s.playback);
  const setPlayback = usePlatformStore((s) => s.setPlayback);
  const stepPlaybackTick = usePlatformStore((s) => s.stepPlaybackTick);
  const nasaRecords = usePlatformStore((s) => s.nasaRecords);

  useEffect(() => {
    if (!playback.isPlaying || playback.source === 'none') return;
    const id = window.setInterval(() => {
      stepPlaybackTick();
    }, 180 / Math.max(0.5, playback.speedMultiplier));
    return () => window.clearInterval(id);
  }, [playback.isPlaying, playback.source, playback.speedMultiplier, stepPlaybackTick]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePauseResume();
      } else if (e.key === 'r' || e.key === 'R') {
        requestCameraPreset('isometric');
      } else if (e.key === 'f' || e.key === 'F') {
        setFullscreenScene((f) => !f);
      } else if (e.key === 'Escape' && fullscreenScene) {
        setFullscreenScene(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePauseResume, requestCameraPreset, fullscreenScene]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#e8f2fc]">
      <Viewport3D />

      {fullscreenScene ? (
        <button
          onClick={() => setFullscreenScene(false)}
          className="absolute top-3 right-3 z-30 bg-white/90 backdrop-blur-md border border-slate-200 shadow-md rounded-full px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-1.5 cursor-pointer"
        >
          <Minimize2 className="w-3.5 h-3.5" />
          Exit Full View
        </button>
      ) : (
        <>
          <TopNavBar
            onOpenGlbModal={() => setGlbModalOpen(true)}
            onEnterFullscreen={() => setFullscreenScene(true)}
          />

          {/* Compact Time-Series & Train Playback Bar */}
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 bg-white/90 backdrop-blur-md border border-slate-200 shadow-sm rounded-full px-3 py-1 flex items-center gap-2 text-[11px]">
            <span className="font-semibold text-slate-600">Twin Driver:</span>
            <button
              onClick={() => setPlayback({ source: 'none', isPlaying: false })}
              className={`px-2 py-0.5 rounded-full font-medium cursor-pointer ${
                playback.source === 'none'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Manual Controls
            </button>
            <button
              onClick={() =>
                setPlayback({
                  source: nasaRecords.length > 0 ? 'wind_historical' : 'wind_synthetic',
                  isPlaying: true,
                  cursorIndex: 0,
                })
              }
              className={`px-2 py-0.5 rounded-full font-medium inline-flex items-center gap-1 cursor-pointer ${
                playback.source === 'wind_synthetic' || playback.source === 'wind_historical'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Wind className="w-3 h-3" />
              {nasaRecords.length > 0 ? 'Replay NASA POWER' : 'Replay Synthetic Wind'}
            </button>
            <button
              onClick={() => setPlayback({ source: 'train_event', isPlaying: true, cursorIndex: 0 })}
              className={`px-2 py-0.5 rounded-full font-medium inline-flex items-center gap-1 cursor-pointer ${
                playback.source === 'train_event'
                  ? 'bg-purple-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <TrainFront className="w-3 h-3" />
              Replay Train Airflow Pulse
            </button>
            {playback.source !== 'none' && (
              <>
                <button
                  onClick={() => setPlayback({ isPlaying: !playback.isPlaying })}
                  className="p-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                  title={playback.isPlaying ? 'Pause Replay' : 'Resume Replay'}
                >
                  {playback.isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                </button>
                <button
                  onClick={() => {
                    setPlayback({ cursorIndex: 0 });
                    resetSimulation();
                  }}
                  className="p-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                  title="Restart Replay"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
                <span className="font-mono text-slate-500">#{playback.cursorIndex}</span>
              </>
            )}
          </div>

          <LeftControlPanel
            collapsed={leftCollapsed}
            onToggleCollapse={() => setLeftCollapsed((c) => !c)}
          />

          <RightModeToolbar
            collapsed={rightCollapsed}
            onToggleCollapse={() => setRightCollapsed((c) => !c)}
          />

          <BottomTelemetryAndCharts
            telemetryExpanded={telemetryExpanded}
            onToggleTelemetry={() => setTelemetryExpanded((v) => !v)}
            chartsOpen={chartsOpen}
            onToggleCharts={() => setChartsOpen((v) => !v)}
          />

          <ComponentInspectorModal
            glbModalOpen={glbModalOpen}
            onCloseGlbModal={() => setGlbModalOpen(false)}
          />
        </>
      )}
    </div>
  );
};
