import React from 'react';
import { Clock, MapPin, Trash2 } from 'lucide-react';
import { useWindWiseStore } from '../useWindWiseStore';

export const HistoryScreen: React.FC = () => {
  const savedAssessments = useWindWiseStore((s) => s.savedAssessments);
  const openSavedAssessment = useWindWiseStore((s) => s.openSavedAssessment);
  const removeSavedAssessment = useWindWiseStore((s) => s.removeSavedAssessment);
  const setActiveTab = useWindWiseStore((s) => s.setActiveTab);

  return (
    <div className="max-w-lg mx-auto px-4 pt-5 pb-24 space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">My Assessments</h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Saved recommendations & reports remain accessible offline on this device.
        </p>
      </div>

      {savedAssessments.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
          <Clock className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">No saved assessments yet</p>
          <p className="text-xs text-slate-500">
            Tap &ldquo;FIND MY LOCATION&rdquo; on Home to run and automatically save your first
            residential wind assessment anywhere in India.
          </p>
          <button
            onClick={() => setActiveTab('home')}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
          >
            Start Assessment
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {savedAssessments.map((item) => (
            <div
              key={item.id}
              className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 shadow-2xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900 truncate">
                    <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span className="truncate">{item.title}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {new Date(item.createdAt).toLocaleString('en-IN')} • Data retrieved:{' '}
                    {new Date(item.windData.retrievedAt).toLocaleDateString('en-IN')}
                  </div>
                </div>
                <button
                  onClick={() => removeSavedAssessment(item.id)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  aria-label="Delete assessment"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                <div>
                  <span className="font-bold text-emerald-700">
                    {item.recommendation.recommendedCategory}
                  </span>{' '}
                  • {item.recommendation.recommendedModel?.turbine.modelName ?? 'N/A'} •{' '}
                  <span className="font-mono">{item.recommendation.recommendedModel?.netAepKwh} kWh/yr</span>
                </div>
                <button
                  onClick={() => openSavedAssessment(item)}
                  className="px-3 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100 cursor-pointer"
                >
                  Open
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
