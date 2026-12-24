import React from 'react';
import {
  Activity,
  BarChart3,
  Battery,
  Box,
  Compass,
  FileText,
  Gauge,
  Globe,
  Layers,
  Minimize2,
  ShieldAlert,
  Sun,
  TrendingUp,
  Upload,
  Wind,
  Wrench,
  Zap,
} from 'lucide-react';
import { useEngineeringStore } from '../../store/useEngineeringStore';
import type { EngineeringSectionId } from '../../engineering/types';
import { ProvenanceBadge, SectionOverviewAndResource } from './SectionOverviewAndResource';
import { SectionAeroStructural } from './SectionAeroStructural';
import { SectionElectricalHybrid } from './SectionElectricalHybrid';
import { SectionAnalyticsAndReports } from './SectionAnalyticsAndReports';

const SECTIONS: { id: EngineeringSectionId; num: number; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', num: 1, label: 'Project Overview', icon: <Globe className="w-3.5 h-3.5" /> },
  { id: 'wind_resource', num: 2, label: 'Wind Resource', icon: <Wind className="w-3.5 h-3.5" /> },
  { id: 'atmosphere_direction', num: 3, label: 'Direction & Atmo', icon: <Compass className="w-3.5 h-3.5" /> },
  { id: 'turbine_3d_arch', num: 4, label: '5 VAWT Architectures', icon: <Layers className="w-3.5 h-3.5" /> },
  { id: 'aerodynamics', num: 5, label: 'Aero & Feasibility', icon: <BarChart3 className="w-3.5 h-3.5" /> },
  { id: 'rotor_dynamics', num: 6, label: 'Rotor Dynamics', icon: <Gauge className="w-3.5 h-3.5" /> },
  { id: 'structural', num: 7, label: 'Structural Design', icon: <Wrench className="w-3.5 h-3.5" /> },
  { id: 'generator_electrical', num: 8, label: 'Generator Design', icon: <Zap className="w-3.5 h-3.5" /> },
  { id: 'hybrid_system', num: 9, label: 'Wind-Solar Hybrid', icon: <Sun className="w-3.5 h-3.5" /> },
  { id: 'storage_distribution', num: 10, label: 'Storage & Cables', icon: <Battery className="w-3.5 h-3.5" /> },
  { id: 'historical_data', num: 11, label: 'Historical Data', icon: <Upload className="w-3.5 h-3.5" /> },
  { id: 'predictive_forecast', num: 12, label: '2027 Forecast', icon: <TrendingUp className="w-3.5 h-3.5" /> },
  { id: 'performance_monitoring', num: 13, label: 'Sensors & Monitor', icon: <Activity className="w-3.5 h-3.5" /> },
  { id: 'safety_protection', num: 14, label: 'Safety & Standards', icon: <ShieldAlert className="w-3.5 h-3.5" /> },
  { id: 'reports_planning', num: 15, label: 'Reports & Erection', icon: <FileText className="w-3.5 h-3.5" /> },
];

export const EngineeringHubModal: React.FC = () => {
  const hubOpen = useEngineeringStore((s) => s.hubOpen);
  const activeSection = useEngineeringStore((s) => s.activeSection);
  const activeDesignId = useEngineeringStore((s) => s.activeDesignId);
  const windSummary = useEngineeringStore((s) => s.windSummary);

  const setHubOpen = useEngineeringStore((s) => s.setHubOpen);
  const setActiveSection = useEngineeringStore((s) => s.setActiveSection);
  const setActiveDesignId = useEngineeringStore((s) => s.setActiveDesignId);

  if (!hubOpen) return null;

  return (
    <div className="absolute inset-0 z-40 bg-slate-900/25 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="bg-[#f8fafc] border border-slate-200 rounded-2xl shadow-2xl w-full max-w-6xl h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center text-white">
              <Box className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-900">AEROSPIRA Engineering Platform Hub (15 Modules)</div>
              <div className="text-[10px] text-slate-500">Rajapalayam Digital Twin · Live-synced with 3D Simulation</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ProvenanceBadge label={windSummary.provenance} />
            <div className="flex bg-slate-100 p-0.5 rounded-lg text-[11px] font-semibold">
              {(['4kw', '12kw'] as const).map((id) => (
                <button
                  key={id}
                  onClick={() => setActiveDesignId(id)}
                  className={`px-2.5 py-0.5 rounded-md cursor-pointer ${
                    activeDesignId === id ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  {id.toUpperCase()}
                </button>
              ))}
            </div>
            <button
              onClick={() => setHubOpen(false)}
              className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              Return to 3D Twin
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* 15-Section Sidebar */}
          <nav className="w-48 sm:w-52 shrink-0 bg-white border-r border-slate-200 overflow-y-auto p-2 space-y-0.5">
            {SECTIONS.map((sec) => {
              const active = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  onClick={() => setActiveSection(sec.id)}
                  className={`w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-left text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                >
                  {sec.icon}
                  <span className="truncate">{sec.num}. {sec.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Active Engineering Section Content */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            {(activeSection === 'overview' ||
              activeSection === 'wind_resource' ||
              activeSection === 'atmosphere_direction' ||
              activeSection === 'turbine_3d_arch') && (
              <SectionOverviewAndResource section={activeSection} />
            )}

            {(activeSection === 'aerodynamics' ||
              activeSection === 'rotor_dynamics' ||
              activeSection === 'structural') && (
              <SectionAeroStructural section={activeSection} />
            )}

            {(activeSection === 'generator_electrical' ||
              activeSection === 'hybrid_system' ||
              activeSection === 'storage_distribution') && (
              <SectionElectricalHybrid section={activeSection} />
            )}

            {(activeSection === 'historical_data' ||
              activeSection === 'predictive_forecast' ||
              activeSection === 'performance_monitoring' ||
              activeSection === 'safety_protection' ||
              activeSection === 'reports_planning') && (
              <SectionAnalyticsAndReports section={activeSection} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
