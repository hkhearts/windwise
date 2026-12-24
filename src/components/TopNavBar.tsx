import React from 'react';
import {
  Box,
  Camera,
  LayoutGrid,
  Maximize2,
  Tag,
  Wind,
} from 'lucide-react';
import { useSimulationStore } from '../store/useSimulationStore';
import { useEngineeringStore } from '../store/useEngineeringStore';
import { usePlatformStore } from '../store/usePlatformStore';
import type { CameraPreset } from '../types/simulation';

interface TopNavBarProps {
  onOpenGlbModal: () => void;
  onEnterFullscreen: () => void;
}

export const TopNavBar: React.FC<TopNavBarProps> = ({
  onOpenGlbModal,
  onEnterFullscreen,
}) => {
  const status = useSimulationStore((s) => s.status);
  const visualizations = useSimulationStore((s) => s.visualizations);
  const glbReport = useSimulationStore((s) => s.glbReport);
  const requestCameraPreset = useSimulationStore((s) => s.requestCameraPreset);
  const setVisualization = useSimulationStore((s) => s.setVisualization);
  const activeDesignId = useEngineeringStore((s) => s.activeDesignId);
  const setActiveDesignId = useEngineeringStore((s) => s.setActiveDesignId);
  const emergencyStop = useEngineeringStore((s) => s.emergencyStop);
  const setActivePage = usePlatformStore((s) => s.setActivePage);

  const statusPill: Record<string, string> = {
    running: 'bg-blue-50 text-blue-700 border-blue-200',
    paused: 'bg-amber-50 text-amber-700 border-amber-200',
    stopped: 'bg-slate-100 text-slate-600 border-slate-300',
    calibration: 'bg-purple-50 text-purple-700 border-purple-200',
  };

  const cameraButtons: { preset: CameraPreset; label: string }[] = [
    { preset: 'isometric', label: 'Iso' },
    { preset: 'front', label: 'Front' },
    { preset: 'side', label: 'Side' },
    { preset: 'top', label: 'Top' },
    { preset: 'blade_closeup', label: 'Blades' },
    { preset: 'generator_closeup', label: 'Gen' },
  ];

  return (
    <header className="absolute top-3 left-3 right-3 h-11 z-20 pointer-events-none flex items-center justify-between gap-2">
      {/* Brand + Status Pill */}
      <div className="pointer-events-auto bg-white/88 backdrop-blur-md border border-slate-200/90 shadow-sm rounded-xl px-3 py-1.5 flex items-center gap-2.5">
        <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center text-white shadow-xs">
          <Wind className="w-4 h-4" />
        </div>
        <div className="leading-tight">
          <div className="text-xs font-bold tracking-wide text-slate-900">
            AEROSPIRA
          </div>
          <div className="text-[10px] text-slate-500 hidden sm:block">
            Archimedean Wind Digital Twin
          </div>
        </div>
        <span
          className={`ml-1 px-2 py-0.5 rounded-full border text-[10px] font-medium capitalize ${statusPill[status]}`}
        >
          ● {status}
        </span>
      </div>

      {/* Camera Presets */}
      <div className="pointer-events-auto hidden md:flex items-center gap-1 bg-white/88 backdrop-blur-md border border-slate-200/90 shadow-sm rounded-xl px-2 py-1">
        <Camera className="w-3.5 h-3.5 text-slate-400 mx-1" />
        {cameraButtons.map((cb) => (
          <button
            key={cb.preset}
            onClick={() => requestCameraPreset(cb.preset)}
            className="px-2 py-1 text-[11px] font-medium rounded-lg text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition-colors cursor-pointer"
          >
            {cb.label}
          </button>
        ))}
        <button
          onClick={() => requestCameraPreset('isometric')}
          title="Reset View (R)"
          className="ml-0.5 px-2 py-1 text-[11px] font-medium rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
        >
          Reset
        </button>
      </div>

      {/* Right Utility Controls */}
      <div className="pointer-events-auto bg-white/88 backdrop-blur-md border border-slate-200/90 shadow-sm rounded-xl px-2 py-1 flex items-center gap-1">
        <button
          onClick={() => setActiveDesignId(activeDesignId === '4kw' ? '12kw' : '4kw')}
          title="Switch 4 kW / 12 kW Design Basis"
          className="px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-mono font-semibold cursor-pointer"
        >
          {activeDesignId.toUpperCase()}
        </button>

        <button
          onClick={() => setActivePage('engineering_viz')}
          title="Open Dedicated ENGINEERING VISUALIZATIONS Suite"
          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
            emergencyStop
              ? 'bg-rose-600 text-white'
              : 'bg-gradient-to-r from-blue-600 to-purple-600 text-white hover:opacity-95 shadow-xs'
          }`}
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{emergencyStop ? 'E-STOP' : 'Eng Visualizations'}</span>
        </button>

        <button
          onClick={() => setVisualization({ componentLabels: !visualizations.componentLabels })}
          title="Toggle 3D Component Labels"
          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
            visualizations.componentLabels
              ? 'bg-purple-50 text-purple-700 border border-purple-200'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Tag className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Labels</span>
        </button>

        <button
          onClick={onOpenGlbModal}
          title="Inspect GLB Geometry & Mesh Hierarchy"
          className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-slate-600 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Box className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">
            {glbReport ? 'Model Info' : 'Model...'}
          </span>
        </button>

        <button
          onClick={onEnterFullscreen}
          title="Hide All Panels (Full-Screen Scene)"
          className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-slate-600 hover:bg-purple-50 hover:text-purple-700 flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Full View</span>
        </button>
      </div>
    </header>
  );
};
