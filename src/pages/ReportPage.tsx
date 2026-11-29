import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileJson,
  FileText,
  FolderOpen,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import {
  downloadProjectReportJson,
  downloadProjectReportPdf,
  fetchProjectById,
  generateProjectReport,
} from '../services/api';
import type {
  AgentProject,
  EvaluationTestRunStatus,
  NavSectionId,
  ProjectReportVersion,
} from '../types/agent';
import { formatBytes, formatDateTime, formatStageLabel } from '../utils/format';

interface ReportPageProps {
  selectedProjectId: string | null;
  onNavigate: (section: NavSectionId) => void;
  onProjectsChanged: () => void;
}

function fmtPct(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return 'Not Available';
  return `${v.toFixed(1)}%`;
}

function fmtDelta(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return 'Not Available';
  const sign = v > 0 ? '+' : '';
  return `${sign}${v.toFixed(2)} pts`;
}

function fmtCount(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return 'Not Available';
  return String(v);
}

function availabilityLabel(val: string): string {
  switch (val) {
    case 'available':
      return 'Available';
    case 'partial':
      return 'Partial';
    case 'incomplete':
      return 'Incomplete';
    case 'not_run':
      return 'Not Run';
    default:
      return 'Not Available';
  }
}

export function ReportPage({
  selectedProjectId,
  onNavigate,
  onProjectsChanged,
}: ReportPageProps) {
  const [project, setProject] = useState<AgentProject | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [downloadingType, setDownloadingType] = useState<'pdf' | 'json' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | EvaluationTestRunStatus>('all');
  const [expandedIterations, setExpandedIterations] = useState<Record<number, boolean>>({});
  const [expandedTests, setExpandedTests] = useState<Record<string, boolean>>({});

  const loadProject = useCallback(async (projectId: string) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const full = await fetchProjectById(projectId);
      setProject(full);
      const versions = full.report?.versions ?? [];
      const latestVer =
        full.report?.latestVersion ??
        versions[versions.length - 1]?.version ??
        null;
      setSelectedVersion(latestVer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load project report data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedProjectId) {
      void loadProject(selectedProjectId);
    } else {
      setProject(null);
      setSelectedVersion(null);
    }
  }, [selectedProjectId, loadProject]);

  const versions = useMemo(
    () => [...(project?.report?.versions ?? [])].sort((a, b) => b.version - a.version),
    [project]
  );

  const activeReport: ProjectReportVersion | null = useMemo(() => {
    if (versions.length === 0) return null;
    if (selectedVersion !== null) {
      return versions.find((v) => v.version === selectedVersion) ?? versions[0];
    }
    return versions[0];
  }, [versions, selectedVersion]);

  const filteredTestResults = useMemo(() => {
    if (!activeReport) return [];
    const list = activeReport.finalResults.allTestResults;
    if (statusFilter === 'all') return list;
    return list.filter((t) => t.status === statusFilter);
  }, [activeReport, statusFilter]);

  const handleGenerateReport = async () => {
    if (!project) return;
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await generateProjectReport(project.id);
      setProject(res.project);
      setSelectedVersion(res.report.version);
      setNotice(
        `Generated Report v${res.report.version} (${res.report.completenessStatus.replace('_', ' ')}).`
      );
      onProjectsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate report.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadJson = async () => {
    if (!project || !activeReport) return;
    setDownloadingType('json');
    setError(null);
    try {
      await downloadProjectReportJson(
        project.id,
        activeReport.version,
        `forgeai-report-v${activeReport.version}.json`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download JSON report.');
    } finally {
      setDownloadingType(null);
    }
  };

  const handleDownloadPdf = async () => {
    if (!project || !activeReport) return;
    setDownloadingType('pdf');
    setError(null);
    try {
      await downloadProjectReportPdf(
        project.id,
        activeReport.version,
        `forgeai-report-v${activeReport.version}.pdf`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download PDF report.');
    } finally {
      setDownloadingType(null);
    }
  };

  const handleCopySummary = async () => {
    if (!activeReport) return;
    const sc = activeReport.finalResults.finalScorecard;
    const summaryBlock = [
      `ForgeAI Honest Project Report (v${activeReport.version}) — ${activeReport.projectOverview.projectName}`,
      `Agent: ${activeReport.projectOverview.agentName} | Domain: ${activeReport.projectOverview.domain} | Completeness: ${activeReport.completenessStatus}`,
      `Executive Summary: ${activeReport.limitationsAndFutureImprovements.executiveSummary}`,
      `Final Scorecard: Overall=${fmtPct(sc.overallScore)} | Grounding=${fmtPct(sc.groundingScore)} | Correctness=${fmtPct(sc.correctnessScore)} | Refusal=${fmtPct(sc.refusalQualityScore)}`,
      `Tests: Passed=${fmtCount(sc.passedTests)} Failed=${fmtCount(sc.failedTests)} Error=${fmtCount(sc.errorTests)} Skipped=${fmtCount(sc.skippedTests)} Total=${fmtCount(sc.totalTests)}`,
      activeReport.missingArtifacts.length > 0
        ? `Missing Artifacts (Not Available): ${activeReport.missingArtifacts.join(', ')}`
        : 'All pipeline artifacts present.',
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summaryBlock);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      setError('Clipboard write failed in browser.');
    }
  };

  if (!selectedProjectId) {
    return (
      <div className="max-w-4xl mx-auto bg-white border border-slate-200 rounded-xl p-10 text-center">
        <div className="w-11 h-11 rounded-xl bg-slate-100 text-[#1E3A8A] flex items-center justify-center mx-auto mb-3">
          <FolderOpen className="w-5 h-5" aria-hidden="true" />
        </div>
        <h2 className="text-base font-semibold text-slate-900">No project selected</h2>
        <p className="mt-1 text-sm text-slate-600">
          Select an existing project from the top bar or Dashboard to generate and inspect its honest report.
        </p>
        <div className="mt-5 flex justify-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Go to Dashboard
          </button>
          <button
            type="button"
            onClick={() => onNavigate('create')}
            className="px-4 py-2 rounded-lg bg-[#1E3A8A] text-white text-sm font-medium hover:bg-[#1E40AF]"
          >
            Create New Agent
          </button>
        </div>
      </div>
    );
  }

  if (loading && !project) {
    return (
      <div className="max-w-6xl mx-auto py-12 flex items-center justify-center gap-2.5 text-sm text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-[#1E3A8A]" />
        <span>Loading project report workspace...</span>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="max-w-4xl mx-auto bg-white border border-red-200 rounded-xl p-6 text-sm text-red-700">
        {error || 'Project could not be loaded.'}
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Page Header & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Honest Project Report
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {project.name} · {project.domain} · Stage: {formatStageLabel(project.stage)} ·{' '}
            <span className="font-mono tabular-nums">{project.documents.length}</span> docs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {versions.length > 0 && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-600">
              <span className="font-medium">Report Version</span>
              <select
                value={activeReport?.version ?? ''}
                onChange={(e) => setSelectedVersion(Number(e.target.value))}
                className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:border-[#1E3A8A]"
              >
                {versions.map((v) => (
                  <option key={v.version} value={v.version}>
                    v{v.version} — {v.completenessStatus} ({formatDateTime(v.generatedAt)})
                  </option>
                ))}
              </select>
            </label>
          )}

          <button
            type="button"
            onClick={handleGenerateReport}
            disabled={generating}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1E3A8A] text-white text-sm font-medium hover:bg-[#1E40AF] disabled:opacity-60 transition-colors"
          >
            {generating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>{versions.length > 0 ? 'Regenerate Report' : 'Generate Report'}</span>
          </button>

          {activeReport && (
            <>
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={downloadingType !== null}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                {downloadingType === 'pdf' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FileText className="w-4 h-4 text-[#1E3A8A]" />
                )}
                <span>Download PDF</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadJson}
                disabled={downloadingType !== null}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                {downloadingType === 'json' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FileJson className="w-4 h-4 text-slate-600" />
                )}
                <span>Download JSON</span>
              </button>

              <button
                type="button"
                onClick={handleCopySummary}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {copiedSummary ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Copy className="w-4 h-4 text-slate-500" />
                )}
                <span>{copiedSummary ? 'Copied' : 'Copy Summary'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Feedback */}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* No Report Generated Yet */}
      {!activeReport ? (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-[#1E3A8A] flex items-center justify-center mx-auto mb-3">
            <BarChart3 className="w-6 h-6" />
          </div>
          <h2 className="text-base font-semibold text-slate-900">
            No report generated for this project yet
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 max-w-xl mx-auto">
            ForgeAI builds a versioned, verifiable project report from your saved brief, intake answers, groundability check, agent versions, baseline evaluation, optimization iterations, and remaining failures. Missing stages are explicitly marked as Not Available.
          </p>
          <button
            type="button"
            onClick={handleGenerateReport}
            disabled={generating}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1E3A8A] text-white text-sm font-medium hover:bg-[#1E40AF] disabled:opacity-60"
          >
            {generating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>Generate Honest Report v1</span>
          </button>
        </section>
      ) : (
        <div className="space-y-6">
          {/* Completeness & Verification Banner */}
          {(activeReport.completenessStatus !== 'complete' ||
            activeReport.baselineEvaluation.isIncompleteEvaluation ||
            activeReport.finalResults.isIncompleteEvaluation) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  Honest Completeness Disclosure — Status:{' '}
                  {activeReport.completenessStatus.replace('_', ' ').toUpperCase()}
                </span>
              </div>
              {activeReport.missingArtifacts.length > 0 && (
                <p className="text-xs text-amber-800">
                  Unavailable pipeline stages marked <span className="font-semibold">Not Available</span>:{' '}
                  {activeReport.missingArtifacts.join(', ')}.
                </p>
              )}
              {activeReport.finalResults.isIncompleteEvaluation && (
                <p className="text-xs text-amber-800">
                  Final evaluation notice: {activeReport.finalResults.incompleteReason}
                </p>
              )}
            </div>
          )}

          {/* Executive Summary & Top Metrics */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4">
              <div>
                <p className="text-xs font-medium text-slate-500">
                  Report v{activeReport.version} · {activeReport.reportId} · Generated{' '}
                  {formatDateTime(activeReport.generatedAt)}
                </p>
                <h2 className="text-lg font-semibold text-slate-900 mt-0.5">
                  Executive Summary &amp; Final Scorecard
                </h2>
              </div>
              <p className="text-xs text-slate-500 font-mono">
                Synthesis: {activeReport.narrativeMode}
              </p>
            </div>

            <p className="text-sm text-slate-700 leading-relaxed">
              {activeReport.limitationsAndFutureImprovements.executiveSummary}
            </p>

            {/* Scorecard Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {(() => {
                const sc = activeReport.finalResults.finalScorecard;
                const cmp = activeReport.finalResults.baselineVsFinalComparison;
                return (
                  <>
                    <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/60">
                      <p className="text-xs font-medium text-slate-500">
                        Final Overall Score
                      </p>
                      <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                        {fmtPct(sc.overallScore)}
                      </p>
                      <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
                        Delta vs Baseline: {fmtDelta(cmp.overallDelta)}
                      </p>
                    </div>

                    <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/60">
                      <p className="text-xs font-medium text-slate-500">
                        Grounding Score (40%)
                      </p>
                      <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                        {fmtPct(sc.groundingScore)}
                      </p>
                      <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
                        Delta: {fmtDelta(cmp.groundingDelta)}
                      </p>
                    </div>

                    <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/60">
                      <p className="text-xs font-medium text-slate-500">
                        Correctness Score (40%)
                      </p>
                      <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                        {fmtPct(sc.correctnessScore)}
                      </p>
                      <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
                        Delta: {fmtDelta(cmp.correctnessDelta)}
                      </p>
                    </div>

                    <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/60">
                      <p className="text-xs font-medium text-slate-500">
                        Test Outcomes Breakdown
                      </p>
                      <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                        {sc.passedTests !== null && sc.totalTests !== null
                          ? `${sc.passedTests} / ${sc.totalTests}`
                          : 'Not Available'}
                      </p>
                      <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
                        Fail {fmtCount(sc.failedTests)} · Err {fmtCount(sc.errorTests)} · Skip{' '}
                        {fmtCount(sc.skippedTests)}
                      </p>
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Clean SVG Baseline vs Final & Failure Breakdown Charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
              {/* Chart 1: Baseline vs Final Bar Chart */}
              <div className="border border-slate-200 rounded-lg p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-semibold text-slate-800">
                    Baseline vs Final Metrics (%)
                  </h3>
                  <div className="flex items-center gap-3 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 bg-slate-400 inline-block rounded-xs" />
                      Baseline
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 bg-[#1E3A8A] inline-block rounded-xs" />
                      Final
                    </span>
                  </div>
                </div>
                {(() => {
                  const base = activeReport.baselineEvaluation.scorecard;
                  const fin = activeReport.finalResults.finalScorecard;
                  const metrics = [
                    { label: 'Overall', b: base.overallScore, f: fin.overallScore },
                    { label: 'Grounding', b: base.groundingScore, f: fin.groundingScore },
                    { label: 'Correctness', b: base.correctnessScore, f: fin.correctnessScore },
                    { label: 'Refusal', b: base.refusalQualityScore, f: fin.refusalQualityScore },
                  ];
                  return (
                    <div className="space-y-3">
                      {metrics.map((m) => (
                        <div key={m.label} className="space-y-1">
                          <div className="flex justify-between text-xs text-slate-600">
                            <span className="font-medium text-slate-700">{m.label}</span>
                            <span className="font-mono tabular-nums">
                              {fmtPct(m.b)} -&gt; {fmtPct(m.f)}
                            </span>
                          </div>
                          <div className="space-y-1">
                            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-slate-400 rounded-full"
                                style={{ width: `${Math.max(0, Math.min(100, m.b ?? 0))}%` }}
                              />
                            </div>
                            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#1E3A8A] rounded-full"
                                style={{ width: `${Math.max(0, Math.min(100, m.f ?? 0))}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* Chart 2: Optimizer Failure Classification Breakdown */}
              <div className="border border-slate-200 rounded-lg p-4">
                <h3 className="text-xs font-semibold text-slate-800 mb-3">
                  Optimizer Failure Classifications
                </h3>
                {(() => {
                  const fcs = activeReport.optimizationHistory.failureCategorySummary;
                  const rows = [
                    { label: 'Retrieval Miss', count: fcs.retrieval_miss, color: 'bg-blue-600' },
                    { label: 'Prompt Defect', count: fcs.prompt_defect, color: 'bg-amber-600' },
                    { label: 'Hallucination', count: fcs.hallucination, color: 'bg-red-600' },
                    { label: 'Wrong Refusal', count: fcs.wrong_refusal, color: 'bg-purple-600' },
                    { label: 'Uncertain', count: fcs.uncertain, color: 'bg-slate-500' },
                  ];
                  const maxVal = Math.max(1, ...rows.map((r) => r.count));
                  return (
                    <div className="space-y-3">
                      {rows.map((r) => (
                        <div key={r.label} className="space-y-1">
                          <div className="flex justify-between text-xs text-slate-600">
                            <span className="font-medium text-slate-700">{r.label}</span>
                            <span className="font-mono tabular-nums">{r.count}</span>
                          </div>
                          <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${r.color}`}
                              style={{
                                width:
                                  r.count > 0
                                    ? `${Math.max(6, (r.count / maxVal) * 100)}%`
                                    : '0%',
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>
          </section>

          {/* Section A: Project Overview */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                A. Project Overview &amp; Knowledge Documents
              </h2>
              <span className="text-xs font-mono text-slate-500">
                {activeReport.projectOverview.uploadedDocumentsCount} files ·{' '}
                {formatBytes(activeReport.projectOverview.totalDocumentBytes)}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Project Name</p>
                <p className="font-medium text-slate-900">
                  {activeReport.projectOverview.projectName}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Agent Name</p>
                <p className="font-medium text-slate-900">
                  {activeReport.projectOverview.agentName}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Target Audience</p>
                <p className="font-medium text-slate-900">
                  {activeReport.projectOverview.targetAudience}
                </p>
              </div>
              <div className="md:col-span-2">
                <p className="text-xs text-slate-500">Agent Purpose</p>
                <p className="text-slate-700">
                  {activeReport.projectOverview.agentPurpose}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Desired Tone</p>
                <p className="text-slate-700">
                  {activeReport.projectOverview.responseTone}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-4">Document</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3 text-right">Size</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Extracted Chars</th>
                    <th className="py-2.5 px-4 text-right">Pages / Rows</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeReport.projectOverview.uploadedDocuments.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-4 px-4 text-center text-slate-500">
                        No documents uploaded.
                      </td>
                    </tr>
                  ) : (
                    activeReport.projectOverview.uploadedDocuments.map((doc) => (
                      <tr key={doc.id}>
                        <td className="py-2.5 px-4 font-medium text-slate-900">
                          {doc.name}
                        </td>
                        <td className="py-2.5 px-3 font-mono uppercase text-slate-600">
                          {doc.fileType}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                          {formatBytes(doc.sizeBytes)}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={
                              doc.parseStatus === 'parsed'
                                ? 'text-emerald-700 font-medium'
                                : doc.parseStatus === 'error'
                                  ? 'text-red-700 font-medium'
                                  : 'text-amber-700 font-medium'
                            }
                          >
                            {doc.parseStatus}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {doc.charCount.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                          {doc.pageCount
                            ? `${doc.pageCount} pages`
                            : doc.csvRowCount !== undefined
                              ? `${doc.csvRowCount} rows`
                              : `${doc.lineCount} lines`}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Section B: Requirements & Groundability */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                B. Requirements Analysis &amp; Groundability Guard
              </h2>
              <span className="text-xs font-mono text-slate-600">
                {availabilityLabel(activeReport.requirementsAnalysis.availability)}
              </span>
            </div>

            <div className="text-sm">
              <p className="text-xs font-medium text-slate-500">Original User Brief</p>
              <p className="mt-1 text-slate-800 whitespace-pre-wrap bg-slate-50 border border-slate-200 rounded-lg p-3">
                {activeReport.requirementsAnalysis.originalBrief}
              </p>
            </div>

            {activeReport.requirementsAnalysis.clarificationInterview ? (
              <div>
                <h3 className="text-xs font-semibold text-slate-700 mb-2">
                  Clarification Interview Answers (
                  {activeReport.requirementsAnalysis.clarificationInterview.status})
                </h3>
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-4 w-1/2">Question</th>
                        <th className="py-2 px-4">Answer</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeReport.requirementsAnalysis.clarificationInterview.questionsAndAnswers.map(
                        (qa) => (
                          <tr key={qa.questionId}>
                            <td className="py-2.5 px-4 text-slate-800">{qa.question}</td>
                            <td
                              className={`py-2.5 px-4 ${
                                qa.skipped ? 'text-slate-400 italic' : 'text-slate-700'
                              }`}
                            >
                              {qa.answer}
                            </td>
                          </tr>
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Clarification Interview: Not Available
              </p>
            )}

            {activeReport.requirementsAnalysis.groundability ? (
              <div className="space-y-2 text-xs">
                <p className="font-semibold text-slate-800">
                  Groundability Status:{' '}
                  {activeReport.requirementsAnalysis.groundability.overallStatus} —{' '}
                  {activeReport.requirementsAnalysis.groundability.summary}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="border border-emerald-200 bg-emerald-50/50 rounded-lg p-3">
                    <p className="font-semibold text-emerald-800">
                      Supported (
                      {
                        activeReport.requirementsAnalysis.groundability
                          .supportedRequirements.length
                      }
                      )
                    </p>
                    <ul className="mt-1.5 space-y-1 text-slate-700">
                      {activeReport.requirementsAnalysis.groundability.supportedRequirements.map(
                        (c) => (
                          <li key={c.id}>• {c.capability}</li>
                        )
                      )}
                    </ul>
                  </div>

                  <div className="border border-amber-200 bg-amber-50/50 rounded-lg p-3">
                    <p className="font-semibold text-amber-800">
                      Partially Supported (
                      {
                        activeReport.requirementsAnalysis.groundability
                          .partiallySupportedRequirements.length
                      }
                      )
                    </p>
                    <ul className="mt-1.5 space-y-1 text-slate-700">
                      {activeReport.requirementsAnalysis.groundability.partiallySupportedRequirements.map(
                        (c) => (
                          <li key={c.id}>• {c.capability}</li>
                        )
                      )}
                    </ul>
                  </div>

                  <div className="border border-red-200 bg-red-50/50 rounded-lg p-3">
                    <p className="font-semibold text-red-800">
                      Unsupported (
                      {
                        activeReport.requirementsAnalysis.groundability
                          .unsupportedRequirements.length
                      }
                      )
                    </p>
                    <ul className="mt-1.5 space-y-1 text-slate-700">
                      {activeReport.requirementsAnalysis.groundability.unsupportedRequirements.map(
                        (c) => (
                          <li key={c.id}>• {c.capability}</li>
                        )
                      )}
                    </ul>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Groundability Analysis: Not Available
              </p>
            )}
          </section>

          {/* Section C & D: Agent Definition & Evaluation Methodology */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">
                  C. Agent Definition &amp; Versions
                </h2>
                <span className="text-xs font-mono text-slate-600">
                  {availabilityLabel(activeReport.agentDefinitionSection.availability)}
                </span>
              </div>

              {activeReport.agentDefinitionSection.systemPrompt ? (
                <div className="space-y-3 text-xs text-slate-700">
                  <p>
                    <span className="font-semibold text-slate-900">Versions:</span> Original v
                    {activeReport.agentDefinitionSection.originalVersionNumber ?? 'N/A'} · Final
                    v{activeReport.agentDefinitionSection.finalVersionNumber ?? 'N/A'}
                  </p>
                  <p>
                    <span className="font-semibold text-slate-900">Role:</span>{' '}
                    {activeReport.agentDefinitionSection.systemPrompt.agentRoleAndIdentity}
                  </p>
                  {activeReport.agentDefinitionSection.knowledgeConfig && (
                    <p className="font-mono text-[11px] bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                      chunkSize={activeReport.agentDefinitionSection.knowledgeConfig.chunkSize} ·
                      overlap={activeReport.agentDefinitionSection.knowledgeConfig.chunkOverlap} ·
                      topK={activeReport.agentDefinitionSection.knowledgeConfig.topK} · threshold=
                      {activeReport.agentDefinitionSection.knowledgeConfig.similarityThreshold}
                    </p>
                  )}
                  <div>
                    <p className="font-semibold text-slate-900 mb-1">
                      Selected Tools ({activeReport.agentDefinitionSection.selectedTools.length})
                    </p>
                    {activeReport.agentDefinitionSection.selectedTools.length === 0 ? (
                      <p className="text-slate-500">No runtime tools selected.</p>
                    ) : (
                      <ul className="space-y-1">
                        {activeReport.agentDefinitionSection.selectedTools.map((t) => (
                          <li key={t.id}>
                            • <span className="font-medium">{t.toolName}</span>: {t.description}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  Agent definition: Not Available.
                </p>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">
                  D. Evaluation Methodology
                </h2>
                <span className="text-xs font-mono text-slate-600">
                  {availabilityLabel(activeReport.evaluationMethodology.availability)}
                </span>
              </div>

              {activeReport.evaluationMethodology.datasetVersion !== null ? (
                <div className="space-y-2.5 text-xs text-slate-700">
                  <p>
                    <span className="font-semibold text-slate-900">Dataset:</span> v
                    {activeReport.evaluationMethodology.datasetVersion} (
                    {activeReport.evaluationMethodology.totalTestCases} test cases: Answerable{' '}
                    {fmtCount(activeReport.evaluationMethodology.countsByCategory.answerable)},
                    Out-of-Scope{' '}
                    {fmtCount(activeReport.evaluationMethodology.countsByCategory.out_of_scope)},
                    Edge Case{' '}
                    {fmtCount(activeReport.evaluationMethodology.countsByCategory.edge_case)})
                  </p>
                  <p>
                    <span className="font-semibold text-slate-900">Scoring Weights:</span>{' '}
                    Grounding{' '}
                    {(activeReport.evaluationMethodology.scoringWeights.grounding * 100).toFixed(
                      0
                    )}
                    % · Correctness{' '}
                    {(
                      activeReport.evaluationMethodology.scoringWeights.correctness * 100
                    ).toFixed(0)}
                    % · Refusal Quality{' '}
                    {(activeReport.evaluationMethodology.scoringWeights.refusal * 100).toFixed(0)}%
                  </p>
                  <p>
                    <span className="font-semibold text-slate-900">Judge Rubric:</span>{' '}
                    {activeReport.evaluationMethodology.judgeRubric.passCriteria}
                  </p>
                  <ul className="space-y-1 text-slate-600">
                    {activeReport.evaluationMethodology.deterministicValidationChecks.map(
                      (chk, i) => (
                        <li key={i}>• {chk}</li>
                      )
                    )}
                  </ul>
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  Evaluation methodology: Not Available (dataset not generated yet).
                </p>
              )}
            </section>
          </div>

          {/* Section E & F: Baseline Evaluation & Optimization History */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                E. Baseline Evaluation &amp; F. Optimization Iterations
              </h2>
              <span className="text-xs font-mono text-slate-600">
                Baseline {availabilityLabel(activeReport.baselineEvaluation.availability)} ·
                Optimizer {availabilityLabel(activeReport.optimizationHistory.availability)}
              </span>
            </div>

            {activeReport.baselineEvaluation.runId ? (
              <div className="text-xs text-slate-700 space-y-2">
                <p>
                  <span className="font-semibold text-slate-900">Baseline Run:</span>{' '}
                  <span className="font-mono">{activeReport.baselineEvaluation.runId}</span> ·
                  Agent v{activeReport.baselineEvaluation.agentVersion} · Overall{' '}
                  <span className="font-mono font-semibold">
                    {fmtPct(activeReport.baselineEvaluation.scorecard.overallScore)}
                  </span>{' '}
                  (Grounding {fmtPct(activeReport.baselineEvaluation.scorecard.groundingScore)},
                  Correctness {fmtPct(activeReport.baselineEvaluation.scorecard.correctnessScore)},
                  Refusal {fmtPct(activeReport.baselineEvaluation.scorecard.refusalQualityScore)})
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Baseline evaluation: Not Available.</p>
            )}

            <div className="border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <p className="text-xs font-semibold text-slate-800">
                  Optimization History ({activeReport.optimizationHistory.iterationsCompleted} /{' '}
                  {activeReport.optimizationHistory.maxIterations} iterations)
                </p>
                <p className="text-xs text-slate-600">
                  Stopping Reason:{' '}
                  <span className="font-medium text-slate-900">
                    {activeReport.optimizationHistory.stoppingReasonLabel}
                  </span>
                </p>
              </div>

              {activeReport.optimizationHistory.iterations.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {activeReport.optimizationHistory.stoppingDetail}
                </p>
              ) : (
                <div className="space-y-2">
                  {activeReport.optimizationHistory.iterations.map((it) => {
                    const isOpen = Boolean(expandedIterations[it.iterationNumber]);
                    return (
                      <div
                        key={it.iterationNumber}
                        className="border border-slate-200 rounded-lg overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedIterations((prev) => ({
                              ...prev,
                              [it.iterationNumber]: !isOpen,
                            }))
                          }
                          className="w-full px-4 py-3 bg-slate-50 hover:bg-slate-100/80 flex flex-wrap items-center justify-between gap-2 text-left text-xs"
                        >
                          <span className="flex items-center gap-2 font-semibold text-slate-900">
                            {isOpen ? (
                              <ChevronDown className="w-4 h-4 text-slate-500" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-slate-500" />
                            )}
                            <span>
                              Iteration #{it.iterationNumber} (Agent v{it.baseAgentVersion} -&gt;{' '}
                              {it.newAgentVersion ? `v${it.newAgentVersion}` : 'No change'})
                            </span>
                          </span>
                          <span className="font-mono tabular-nums text-slate-700">
                            {fmtPct(it.previousScorecard.overallScore)} -&gt;{' '}
                            {fmtPct(it.newScorecard?.overallScore ?? null)} (
                            {fmtDelta(it.scoreDelta.overall)}) · {it.changesApprovedCount}/
                            {it.changesProposedCount} changes applied
                          </span>
                        </button>

                        {isOpen && (
                          <div className="p-4 text-xs text-slate-700 space-y-2 bg-white border-t border-slate-200">
                            <p>{it.analysisSummary}</p>
                            <p className="font-medium text-slate-900">
                              Decision: {it.decisionReason}
                            </p>
                            {it.appliedChangesSummary.length > 0 && (
                              <ul className="space-y-1 text-slate-600">
                                {it.appliedChangesSummary.map((c, idx) => (
                                  <li key={idx}>• {c}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Section G: Final Results, Remaining Failures & All Test Cases */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  G. Final Evaluation Results &amp; Remaining Failures
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  {activeReport.finalResults.improvementSummary}
                </p>
              </div>
              <span className="text-xs font-mono text-slate-600">
                {availabilityLabel(activeReport.finalResults.availability)}
              </span>
            </div>

            {activeReport.finalResults.remainingKnownFailures.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-red-800">
                  Remaining Known Failures / Errors / Skipped (
                  {activeReport.finalResults.remainingKnownFailures.length})
                </h3>
                <div className="overflow-x-auto border border-red-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-red-50 border-b border-red-200 text-red-900">
                        <th className="py-2 px-3">ID</th>
                        <th className="py-2 px-3">Category</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3">Question</th>
                        <th className="py-2 px-3">Failure / Error Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-red-100">
                      {activeReport.finalResults.remainingKnownFailures.map((f) => (
                        <tr key={f.testCaseId}>
                          <td className="py-2 px-3 font-mono text-slate-800">{f.testCaseId}</td>
                          <td className="py-2 px-3 text-slate-700">{f.category}</td>
                          <td className="py-2 px-3 font-medium text-red-700 uppercase">
                            {f.status}
                          </td>
                          <td className="py-2 px-3 text-slate-800 max-w-xs">{f.question}</td>
                          <td className="py-2 px-3 text-slate-700">{f.failureReason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeReport.finalResults.allTestResults.length > 0 && (
              <div className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-800">
                    All Evaluated Test Cases ({filteredTestResults.length})
                  </h3>
                  <div className="flex items-center gap-1.5 text-xs">
                    {(['all', 'passed', 'failed', 'error', 'skipped'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setStatusFilter(f)}
                        className={`px-2.5 py-1 rounded-md border text-xs font-medium capitalize transition-colors ${
                          statusFilter === f
                            ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  {filteredTestResults.map((tc) => {
                    const isOpen = Boolean(expandedTests[tc.testCaseId]);
                    return (
                      <div
                        key={tc.testCaseId}
                        className="border border-slate-200 rounded-lg overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTests((prev) => ({
                              ...prev,
                              [tc.testCaseId]: !isOpen,
                            }))
                          }
                          className="w-full px-4 py-2.5 bg-slate-50/70 hover:bg-slate-100/80 flex items-center justify-between gap-3 text-left text-xs"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            {isOpen ? (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            )}
                            <span className="font-mono text-slate-500 shrink-0">
                              {tc.testCaseId}
                            </span>
                            <span className="truncate font-medium text-slate-900">
                              {tc.question}
                            </span>
                          </span>
                          <span
                            className={`shrink-0 font-mono font-semibold uppercase ${
                              tc.status === 'passed'
                                ? 'text-emerald-700'
                                : tc.status === 'failed'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {tc.status}
                          </span>
                        </button>

                        {isOpen && (
                          <div className="p-4 text-xs text-slate-700 space-y-2 bg-white border-t border-slate-200">
                            <p>
                              <span className="font-semibold text-slate-900">Expected:</span>{' '}
                              {tc.expectedBehavior}
                            </p>
                            <p>
                              <span className="font-semibold text-slate-900">Agent Answer:</span>{' '}
                              {tc.actualAnswer || 'No answer captured.'}
                            </p>
                            <p className="font-mono text-slate-600">
                              Sources: {tc.sourcesRetrieved.join(', ') || 'None'} · Grounding{' '}
                              {tc.groundingScore ?? 'N/A'}/5 · Correctness{' '}
                              {tc.correctnessScore ?? 'N/A'}/5 · Refusal {tc.refusalScore ?? 'N/A'}
                              /5
                            </p>
                            {tc.failureReason && (
                              <p className="text-red-700">Reason: {tc.failureReason}</p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Section H: Honest Limitations & Future Improvements */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              H. Honest Limitations &amp; Recommended Future Improvements
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs text-slate-700">
              <div>
                <h3 className="font-semibold text-slate-900 mb-1.5">
                  Unsupported / Partially Supported Requirements
                </h3>
                <ul className="space-y-1">
                  {activeReport.limitationsAndFutureImprovements.unsupportedRequirements.map(
                    (item, idx) => (
                      <li key={idx}>• {item}</li>
                    )
                  )}
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-slate-900 mb-1.5">
                  Retrieval Limitations
                </h3>
                <ul className="space-y-1">
                  {activeReport.limitationsAndFutureImprovements.retrievalLimitations.map(
                    (item, idx) => (
                      <li key={idx}>• {item}</li>
                    )
                  )}
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-slate-900 mb-1.5">
                  Evaluation Limitations
                </h3>
                <ul className="space-y-1">
                  {activeReport.limitationsAndFutureImprovements.evaluationLimitations.map(
                    (item, idx) => (
                      <li key={idx}>• {item}</li>
                    )
                  )}
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-slate-900 mb-1.5">
                  Known Agent Weaknesses
                </h3>
                <ul className="space-y-1">
                  {activeReport.limitationsAndFutureImprovements.knownAgentWeaknesses.map(
                    (item, idx) => (
                      <li key={idx}>• {item}</li>
                    )
                  )}
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-slate-900 mb-1.5">
                  External Integrations Not Connected
                </h3>
                <ul className="space-y-1">
                  {activeReport.limitationsAndFutureImprovements.unimplementedFeatures.map(
                    (item, idx) => (
                      <li key={idx}>• {item}</li>
                    )
                  )}
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-slate-900 mb-1.5">
                  Recommended Next Improvements
                </h3>
                <ul className="space-y-1">
                  {activeReport.limitationsAndFutureImprovements.recommendedNextImprovements.map(
                    (item, idx) => (
                      <li key={idx}>• {item}</li>
                    )
                  )}
                </ul>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
