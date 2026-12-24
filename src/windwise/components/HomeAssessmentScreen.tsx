import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
} from 'lucide-react';
import { INDIA_PRESET_LOCATIONS, validateIndiaBoundary } from '../geoBoundary';
import { useWindWiseStore } from '../useWindWiseStore';

const LOADING_STEPS = [
  { id: 'locating', label: 'Identifying your location' },
  { id: 'geocoding', label: 'Retrieving geographical information' },
  { id: 'fetching_wind', label: 'Analysing wind-resource data' },
  { id: 'evaluating', label: 'Evaluating turbine technologies' },
  { id: 'done', label: 'Preparing your recommendation' },
];

export const HomeAssessmentScreen: React.FC = () => {
  const phase = useWindWiseStore((s) => s.phase);
  const errorDetail = useWindWiseStore((s) => s.errorDetail);
  const location = useWindWiseStore((s) => s.location);
  const startFindMyLocation = useWindWiseStore((s) => s.startFindMyLocation);
  const runAssessmentForCoordinates = useWindWiseStore((s) => s.runAssessmentForCoordinates);

  const [inputMode, setInputMode] = useState<'gps' | 'coords'>('gps');
  const [latInput, setLatInput] = useState('9.4533');
  const [lonInput, setLonInput] = useState('77.8024');
  const [coordError, setCoordError] = useState('');

  const isLoading =
    phase === 'locating' ||
    phase === 'geocoding' ||
    phase === 'fetching_wind' ||
    phase === 'evaluating';

  const currentIdx = LOADING_STEPS.findIndex((st) => st.id === phase);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number(latInput.trim());
    const lon = Number(lonInput.trim());
    const check = validateIndiaBoundary(lat, lon);
    if (!check.withinBoundary) {
      setCoordError(check.note);
      return;
    }
    setCoordError('');
    void runAssessmentForCoordinates(lat, lon, 10);
  };

  return (
    <div className="max-w-lg mx-auto px-4 pt-6 pb-28 flex flex-col items-center text-center">
      {/* Minimal clean Wind illustration */}
      <div className="w-20 h-20 rounded-3xl bg-blue-50 border border-blue-100 flex items-center justify-center mb-4 shadow-xs">
        <svg viewBox="0 0 96 96" className="w-14 h-14" aria-hidden="true">
          <circle cx="48" cy="40" r="24" fill="#eff6ff" stroke="#bfdbfe" strokeWidth="2" />
          <line x1="48" y1="42" x2="48" y2="82" stroke="#1d4ed8" strokeWidth="4" strokeLinecap="round" />
          <line x1="36" y1="82" x2="60" y2="82" stroke="#94a3b8" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M48 40 L48 16 C52 24 53 31 48 40 Z" fill="#1d4ed8" />
          <path d="M48 40 L69 52 C61 52 54 48 48 40 Z" fill="#16a34a" />
          <path d="M48 40 L27 52 C32 45 39 41 48 40 Z" fill="#3b82f6" />
          <circle cx="48" cy="40" r="4" fill="#ffffff" stroke="#1d4ed8" strokeWidth="2" />
        </svg>
      </div>

      <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">WindWise</h1>
      <p className="text-sm font-medium text-blue-700 mt-0.5">
        Intelligent Residential Wind Energy Assessment
      </p>
      <p className="text-sm text-slate-600 mt-1.5 max-w-sm leading-relaxed">
        Discover the best-suited wind turbine for any location across{' '}
        <span className="font-semibold text-slate-800">India</span> using live satellite wind data.
      </p>

      {/* Two Clear Location Input Options */}
      {!isLoading && (
        <div className="w-full mt-6 bg-white rounded-2xl border border-slate-200 shadow-xs p-4 text-left space-y-4">
          <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setInputMode('gps');
                setCoordError('');
              }}
              className={`py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                inputMode === 'gps'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              Use My Location
            </button>
            <button
              type="button"
              onClick={() => {
                setInputMode('coords');
                setCoordError('');
              }}
              className={`py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                inputMode === 'coords'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              Enter Lat / Lon
            </button>
          </div>

          {inputMode === 'gps' ? (
            <div className="space-y-3 text-center">
              <button
                type="button"
                onClick={startFindMyLocation}
                className="w-full py-4 px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white font-bold text-base shadow-md shadow-blue-200 flex items-center justify-center gap-2.5 transition-all cursor-pointer"
              >
                <Navigation className="w-5 h-5" />
                FIND MY LOCATION
              </button>
              <p className="text-xs text-slate-500 px-2">
                Tap to allow one-time browser location access. WindWise never tracks you in the
                background.
              </p>
            </div>
          ) : (
            <form onSubmit={handleManualSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <label htmlFor="ww-lat-input">
                  <span className="font-semibold text-slate-700">Latitude (°N)</span>
                  <input
                    id="ww-lat-input"
                    name="latitude"
                    type="number"
                    step="any"
                    required
                    value={latInput}
                    onChange={(e) => setLatInput(e.target.value)}
                    placeholder="e.g. 8.0883"
                    className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500 font-mono text-sm"
                  />
                </label>
                <label htmlFor="ww-lon-input">
                  <span className="font-semibold text-slate-700">Longitude (°E)</span>
                  <input
                    id="ww-lon-input"
                    name="longitude"
                    type="number"
                    step="any"
                    required
                    value={lonInput}
                    onChange={(e) => setLonInput(e.target.value)}
                    placeholder="e.g. 77.5385"
                    className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500 font-mono text-sm"
                  />
                </label>
              </div>

              {coordError && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {coordError}
                </div>
              )}

              <button
                type="submit"
                className="w-full py-3.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-md shadow-blue-200 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Search className="w-4 h-4" />
                ASSESS THIS LOCATION
              </button>

              <div>
                <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide mb-1.5">
                  Quick Fill India Locations
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {INDIA_PRESET_LOCATIONS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setLatInput(String(preset.lat));
                        setLonInput(String(preset.lon));
                        setCoordError('');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 text-[11px] font-medium border border-slate-200 cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Honest Step-by-Step Loading State */}
      {isLoading && (
        <div className="w-full mt-7 bg-white rounded-2xl border border-slate-200 shadow-xs p-5 text-left space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-blue-700 mb-1">
            <Loader2 className="w-4 h-4 animate-spin" />
            Running location-based assessment...
          </div>
          {LOADING_STEPS.map((st, idx) => {
            const done = idx < currentIdx;
            const active = idx === currentIdx;
            return (
              <div key={st.id} className="flex items-center gap-2.5 text-xs">
                {done ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : active ? (
                  <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                ) : (
                  <span className="w-4 h-4 rounded-full border border-slate-300 shrink-0" />
                )}
                <span
                  className={
                    done
                      ? 'text-emerald-700 font-medium'
                      : active
                        ? 'text-slate-900 font-semibold'
                        : 'text-slate-400'
                  }
                >
                  {st.label}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Outside India Boundary Notice */}
      {phase === 'outside_boundary' && location && (
        <div className="w-full mt-6 bg-amber-50 border border-amber-200 rounded-2xl p-4 text-left space-y-2.5">
          <div className="flex items-start gap-2.5">
            <MapPin className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-bold text-amber-900">Outside India Coverage</div>
              <p className="text-xs text-amber-800 mt-1 leading-relaxed">{location.boundaryNote}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => setInputMode('coords')}
              className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
            >
              Enter Indian Coordinates
            </button>
            <button
              type="button"
              onClick={startFindMyLocation}
              className="px-3.5 py-2 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Retry GPS
            </button>
          </div>
        </div>
      )}

      {/* Permission Denied / Poor Accuracy / Network Error */}
      {(phase === 'permission_denied' || phase === 'error' || phase === 'poor_accuracy') && (
        <div className="w-full mt-6 bg-rose-50 border border-rose-200 rounded-2xl p-4 text-left space-y-2.5">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-bold text-rose-900">
                {phase === 'permission_denied'
                  ? 'Location Permission Needed'
                  : phase === 'poor_accuracy'
                    ? 'Poor GPS Accuracy'
                    : 'Assessment Unavailable'}
              </div>
              <p className="text-xs text-rose-800 mt-1 leading-relaxed">{errorDetail}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={startFindMyLocation}
              className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Retry GPS
            </button>
            <button
              type="button"
              onClick={() => setInputMode('coords')}
              className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5" /> Enter Lat / Lon Manually
            </button>
          </div>
        </div>
      )}

      {/* Scope & Data Footer */}
      <div className="w-full mt-7 grid grid-cols-3 gap-2.5 text-center">
        {[
          ['Coverage', 'All India'],
          ['Output', '12 PDF Reports'],
          ['Sources', 'NIWE / NASA / ERA5'],
        ].map(([k, v]) => (
          <div key={k} className="bg-white rounded-xl border border-slate-200 p-2.5">
            <div className="text-[10px] font-medium text-slate-500 uppercase tracking-wide">{k}</div>
            <div className="text-xs font-bold text-slate-800 mt-0.5">{v}</div>
          </div>
        ))}
      </div>
    </div>
  );
};
