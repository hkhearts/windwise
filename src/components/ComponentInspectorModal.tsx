import React from 'react';
import { Box, Layers, X } from 'lucide-react';
import { useSimulationStore } from '../store/useSimulationStore';
import type { GLBComponentRole } from '../types/simulation';

interface ComponentInspectorModalProps {
  glbModalOpen: boolean;
  onCloseGlbModal: () => void;
}

export const ComponentInspectorModal: React.FC<ComponentInspectorModalProps> = ({
  glbModalOpen,
  onCloseGlbModal,
}) => {
  const selectedMeta = useSimulationStore((s) => s.selectedComponentMeta);
  const selectedId = useSimulationStore((s) => s.selectedComponentId);
  const telemetry = useSimulationStore((s) => s.telemetry);
  const glbReport = useSimulationStore((s) => s.glbReport);
  const setSelectedComponent = useSimulationStore((s) => s.setSelectedComponent);
  const updateComponentRole = useSimulationStore((s) => s.updateComponentRole);

  const selectedBlade =
    selectedId?.startsWith('rotor_blade_') && glbReport
      ? telemetry.blades[Number(selectedId.replace('rotor_blade_', '')) - 1]
      : null;

  return (
    <>
      {/* Contextual Floating Component Inspector Card (when user clicks a 3D part) */}
      {selectedMeta && (
        <div className="absolute bottom-16 right-3 w-72 z-30 bg-white/95 backdrop-blur-md border border-slate-200 shadow-lg rounded-2xl p-3.5 text-xs space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-blue-600" />
                {selectedMeta.name}
              </div>
              <span className="inline-block mt-0.5 text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                {selectedMeta.isRotating ? 'Rotating Element' : 'Stationary Structure'} · {selectedMeta.source}
              </span>
            </div>
            <button
              onClick={() => setSelectedComponent(null, null)}
              className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="text-[11px] font-mono text-slate-600 bg-slate-50 rounded-lg px-2 py-1.5 border border-slate-100">
            {selectedMeta.dimensionsLabel}
          </div>
          <div className="text-[11px] text-slate-600">
            <span className="font-medium text-slate-800">Material:</span> {selectedMeta.materialAssumption}
          </div>
          <p className="text-[11px] text-slate-500 leading-snug">{selectedMeta.description}</p>

          {selectedBlade && (
            <div className="pt-2 border-t border-slate-100 grid grid-cols-2 gap-1 text-[10px] font-mono">
              <span className="text-slate-500">Azimuth:</span>
              <span className="text-right text-slate-900">{selectedBlade.azimuthDeg.toFixed(1)}°</span>
              <span className="text-slate-500">Rel. Wind W:</span>
              <span className="text-right text-slate-900">{selectedBlade.localRelVelocityMs.toFixed(2)} m/s</span>
              <span className="text-slate-500">AoA α:</span>
              <span className="text-right text-slate-900">{selectedBlade.aoaDeg.toFixed(1)}°</span>
              <span className="text-slate-500">CL / CD:</span>
              <span className="text-right text-slate-900">
                {selectedBlade.cl.toFixed(2)} / {selectedBlade.cd.toFixed(2)}
              </span>
              <span className="text-slate-500">Torque Contrib:</span>
              <span className="text-right text-blue-700 font-semibold">{selectedBlade.torqueNm.toFixed(3)} N·m</span>
            </div>
          )}
        </div>
      )}

      {/* GLB Model Inspection Modal */}
      {glbModalOpen && (
        <div className="absolute inset-0 z-40 bg-slate-900/30 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[82vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Box className="w-4 h-4 text-blue-600" />
                GLB Model Inspection & Component Analysis
              </div>
              <button
                onClick={onCloseGlbModal}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {!glbReport ? (
                <div className="text-slate-500">Analyzing GLB asset...</div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 font-mono text-[11px]">
                    <div className="bg-slate-50 border border-slate-100 rounded-xl p-2.5">
                      <div className="text-[10px] text-slate-400 font-sans">Asset / Generator</div>
                      <div className="font-semibold text-slate-800 truncate">{glbReport.assetMetadata.title}</div>
                    </div>
                    <div className="bg-slate-50 border border-slate-100 rounded-xl p-2.5">
                      <div className="text-[10px] text-slate-400 font-sans">Triangles / Verts</div>
                      <div className="font-semibold text-blue-700">
                        {glbReport.triangleCount.toLocaleString()} / {glbReport.rawVertexCount.toLocaleString()}
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-slate-100 rounded-xl p-2.5">
                      <div className="text-[10px] text-slate-400 font-sans">Detected Axis</div>
                      <div className="font-semibold text-purple-700 uppercase">
                        {glbReport.detectedAxis}-Axis ({glbReport.axisConfidence})
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-slate-100 rounded-xl p-2.5">
                      <div className="text-[10px] text-slate-400 font-sans">Raw Rotor Ø × L</div>
                      <div className="font-semibold text-slate-800">
                        {glbReport.estimatedRotorDiameterRaw.toFixed(4)} × {glbReport.estimatedRotorLengthRaw.toFixed(4)} m
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-slate-100 rounded-xl p-2.5">
                      <div className="text-[10px] text-slate-400 font-sans">Blades / Spiral</div>
                      <div className="font-semibold text-slate-800">
                        {glbReport.estimatedBladeCount} blades · {glbReport.estimatedSpiralSweepDeg}°
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-slate-100 rounded-xl p-2.5">
                      <div className="text-[10px] text-slate-400 font-sans">Material</div>
                      <div className="font-semibold text-slate-800 truncate">{glbReport.materialSummary}</div>
                    </div>
                  </div>

                  <div>
                    <div className="font-semibold text-slate-800 mb-2">
                      Segmented Sub-Components ({glbReport.components.length}) — Configurable Roles
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {glbReport.components.map((c) => (
                        <div key={c.id} className="bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 space-y-1">
                          <div className="flex justify-between items-center">
                            <span className="font-medium text-slate-800">{c.label}</span>
                            <span className="font-mono text-[10px] text-blue-600">{c.triangleCount.toLocaleString()} tris</span>
                          </div>
                          <select
                            aria-label={`Role for ${c.label}`}
                            value={c.role}
                            onChange={(e) => updateComponentRole(c.id, e.target.value as GLBComponentRole)}
                            className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-700"
                          >
                            <option value="rotor_blade">Rotating: Spiral Blade</option>
                            <option value="rotor_hub">Rotating: Rotor Hub</option>
                            <option value="central_shaft">Rotating: Central Shaft</option>
                            <option value="support_stand">Stationary: Support Stand</option>
                            <option value="front_bearing">Stationary: Front Bearing</option>
                            <option value="rear_nacelle">Stationary: Rear Nacelle</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="font-semibold text-slate-800 mb-1.5">Model Detection Log</div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1 font-mono text-[10px] text-slate-600">
                      {glbReport.analysisLog.map((line, i) => (
                        <div key={i}>• {line}</div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
