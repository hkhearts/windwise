import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  X,
} from 'lucide-react';
import {
  buildAll12Reports,
  downloadAll12ReportsZip,
  renderReportPdfBlob,
  triggerBlobDownload,
  type StructuredReportDoc,
} from '../reportsGenerator';
import { useWindWiseStore } from '../useWindWiseStore';

export const ReportsScreen: React.FC = () => {
  const suite = useWindWiseStore((s) => s.suite);
  const profile = useWindWiseStore((s) => s.profile);
  const updateProfile = useWindWiseStore((s) => s.updateProfile);
  const setActiveTab = useWindWiseStore((s) => s.setActiveTab);

  const [previewDoc, setPreviewDoc] = useState<StructuredReportDoc | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [zipBusy, setZipBusy] = useState(false);

  const reports = useMemo(() => (suite ? buildAll12Reports(suite) : []), [suite]);

  // Generate actual A4 PDF blob URL when viewing a report
  useEffect(() => {
    if (!previewDoc || !suite) {
      setPdfUrl(null);
      return;
    }
    const blob = renderReportPdfBlob(previewDoc, suite);
    const url = URL.createObjectURL(blob);
    setPdfUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [previewDoc, suite]);

  if (!suite) {
    return (
      <div className="max-w-lg mx-auto px-4 pt-12 pb-24 text-center space-y-3">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400">
          <FileText className="w-8 h-8" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">No Reports Generated Yet</h2>
        <p className="text-sm text-slate-600">
          Run a residential location assessment from the Home screen to generate all 12 engineering
          and structural analysis PDF reports.
        </p>
        <button
          onClick={() => setActiveTab('home')}
          className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold cursor-pointer"
        >
          Go to Home Assessment
        </button>
      </div>
    );
  }

  const handleDownloadPdf = (r: StructuredReportDoc) => {
    const blob = renderReportPdfBlob(r, suite);
    triggerBlobDownload(
      blob,
      `WindWise_${String(r.number).padStart(2, '0')}_${r.title.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`
    );
  };

  const handleDownloadZip = async () => {
    setZipBusy(true);
    try {
      await downloadAll12ReportsZip(suite);
    } finally {
      setZipBusy(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 pt-5 pb-28 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">
            Engineering & Structural Reports (12 PDFs)
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            {suite.location.locality || suite.location.city || suite.location.district || 'India Site'} •{' '}
            {suite.location.latitude.toFixed(5)}°N, {suite.location.longitude.toFixed(5)}°E • Full
            narrative passages, embedded vector charts & tables in A4 PDF view.
          </p>
        </div>
        <button
          disabled={zipBusy}
          onClick={() => void handleDownloadZip()}
          className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
        >
          <Archive className="w-4 h-4" />
          {zipBusy ? 'Building ZIP...' : 'Download All 12 PDFs (ZIP)'}
        </button>
      </div>

      {/* Live Inputs for Reports 06 / 09 / 10 / 11 */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
        <label htmlFor="rep-monthly-kwh">
          <span className="text-slate-500 font-medium">Monthly Usage (kWh)</span>
          <input
            id="rep-monthly-kwh"
            name="monthlyConsumptionKwh"
            type="number"
            min={20}
            value={profile.monthlyConsumptionKwh ?? ''}
            onChange={(e) =>
              updateProfile({
                monthlyConsumptionKwh: e.target.value ? Number(e.target.value) : null,
              })
            }
            placeholder="e.g. 320"
            className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500"
          />
        </label>
        <label htmlFor="rep-monthly-bill">
          <span className="text-slate-500 font-medium">Or Monthly Bill (₹)</span>
          <input
            id="rep-monthly-bill"
            name="monthlyBillInr"
            type="number"
            min={0}
            value={profile.monthlyBillInr ?? ''}
            onChange={(e) =>
              updateProfile({
                monthlyBillInr: e.target.value ? Number(e.target.value) : null,
                monthlyConsumptionKwh: e.target.value ? null : profile.monthlyConsumptionKwh,
              })
            }
            placeholder="Optional"
            className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500"
          />
        </label>
        <label htmlFor="rep-mount-type">
          <span className="text-slate-500 font-medium">Mount Type</span>
          <select
            id="rep-mount-type"
            name="rooftopOrGround"
            value={profile.rooftopOrGround}
            onChange={(e) =>
              updateProfile({ rooftopOrGround: e.target.value as 'rooftop' | 'ground' })
            }
            className="mt-1 w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-slate-50"
          >
            <option value="rooftop">Rooftop Mount</option>
            <option value="ground">Ground Mast</option>
          </select>
        </label>
        <label htmlFor="rep-hub-height">
          <span className="text-slate-500 font-medium">Hub Height (m)</span>
          <input
            id="rep-hub-height"
            name="proposedHubHeightM"
            type="number"
            min={5}
            max={18}
            step={1}
            value={profile.proposedHubHeightM}
            onChange={(e) =>
              updateProfile({ proposedHubHeightM: Math.max(4, Number(e.target.value) || 9) })
            }
            className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50"
          />
        </label>
      </div>

      {/* 12 Independent Report Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {reports.map((r) => (
          <div
            key={r.code}
            className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between shadow-2xs hover:border-blue-300 transition-colors"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md">
                  {r.code}
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3 h-3" /> PDF Ready
                </span>
              </div>
              <h2 className="text-sm font-bold text-slate-900">{r.title}</h2>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">{r.shortDesc}</p>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
              <span className="text-[10px] text-slate-400">
                {new Date(r.generatedAt).toLocaleDateString('en-IN')}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setPreviewDoc(r)}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" /> View PDF
                </button>
                <button
                  onClick={() => handleDownloadPdf(r)}
                  className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Embedded Actual PDF Viewer Modal */}
      {previewDoc && pdfUrl && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl h-[92vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-blue-700">{previewDoc.code} • Actual A4 PDF View</div>
                <h3 className="text-sm font-extrabold text-slate-900 truncate">{previewDoc.title}</h3>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={pdfUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open Tab
                </a>
                <button
                  onClick={() => handleDownloadPdf(previewDoc)}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download PDF
                </button>
                <button
                  onClick={() => setPreviewDoc(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 cursor-pointer"
                  aria-label="Close PDF viewer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 bg-slate-200 relative">
              <iframe
                src={pdfUrl}
                title={`${previewDoc.code} PDF Viewer`}
                className="w-full h-full border-0"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
