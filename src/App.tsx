import { useEffect } from 'react';
import { Clock, FileText, Home, User, WifiOff, Wind } from 'lucide-react';
import { useWindWiseStore, type WindWiseTab } from './windwise/useWindWiseStore';
import { HomeAssessmentScreen } from './windwise/components/HomeAssessmentScreen';
import { RecommendationScreen } from './windwise/components/RecommendationScreen';
import { ReportsScreen } from './windwise/components/ReportsScreen';
import { HistoryScreen } from './windwise/components/HistoryScreen';
import { ProfileScreen } from './windwise/components/ProfileScreen';
import { DigitalTwinPage } from './windwise/digitalTwin/DigitalTwinPage';

const BOTTOM_TABS: Array<{ id: WindWiseTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'assessments', label: 'My Assessments', icon: Clock },
  { id: 'reports', label: 'Reports', icon: FileText },
  { id: 'profile', label: 'Profile', icon: User },
];

export function App() {
  const activeTab = useWindWiseStore((s) => s.activeTab);
  const setActiveTab = useWindWiseStore((s) => s.setActiveTab);
  const phase = useWindWiseStore((s) => s.phase);
  const recommendation = useWindWiseStore((s) => s.recommendation);
  const digitalTwinOpen = useWindWiseStore((s) => s.digitalTwinOpen);
  const closeDigitalTwin = useWindWiseStore((s) => s.closeDigitalTwin);
  const isOffline = useWindWiseStore((s) => s.isOffline);
  const setIsOffline = useWindWiseStore((s) => s.setIsOffline);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [setIsOffline]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean White Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 h-14 flex items-center justify-between">
        <button
          onClick={() => setActiveTab('home')}
          className="flex items-center gap-2 cursor-pointer"
        >
          <span className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-xs">
            <Wind className="w-4 h-4" />
          </span>
          <div className="text-left leading-tight">
            <div className="text-sm font-extrabold text-slate-900 tracking-tight">WindWise</div>
            <div className="text-[10px] font-medium text-slate-500">All-India Wind Assessment</div>
          </div>
        </button>

        {isOffline && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
            <WifiOff className="w-3 h-3" /> Offline Mode
          </span>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto">
        {digitalTwinOpen ? (
          <DigitalTwinPage />
        ) : (
          <>
            {activeTab === 'home' &&
              (phase === 'done' && recommendation ? (
                <RecommendationScreen />
              ) : (
                <HomeAssessmentScreen />
              ))}
            {activeTab === 'assessments' && <HistoryScreen />}
            {activeTab === 'reports' && <ReportsScreen />}
            {activeTab === 'profile' && <ProfileScreen />}
          </>
        )}
      </main>

      {/* Clean Minimal Mobile-First Bottom Navigation */}
      <nav
        aria-label="Primary Navigation"
        className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-slate-200 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="max-w-lg mx-auto grid grid-cols-4 h-16">
          {BOTTOM_TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => {
                  closeDigitalTwin();
                  setActiveTab(t.id);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                  active ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                <span className="truncate max-w-full px-1">{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default App;
