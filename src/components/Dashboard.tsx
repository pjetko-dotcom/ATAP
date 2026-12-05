/**
 * Dashboard Module
 * Serves as the landing page showing high-level statistics and recent analyses.
 * 
 * @module Dashboard
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Trash2, Pencil, ShieldAlert, CheckCircle, FileText, LayoutTemplate, Activity, Database, ArrowRight, Circle, CheckCircle2 } from "lucide-react";
import { useAnalyses } from "../hooks/useAnalyses";
import { RenameProjectModal } from "./RenameProjectModal";
import { BackupRestoreModal } from "./BackupRestoreModal";
import { getInitialThreatsForAnalysis, summarizeThreats, type RiskLevel, type ThreatStatus } from "../utils/threatModel";
import { calculateAsvsCoverage } from "../utils/asvsMetrics";
import { useLanguage } from "../context/LanguageContext";
import { addAvertDemoProject, ensureAvertDemoProjects, type DemoScenario } from "../utils/demoWorkspace";

interface AnalysisMetrics {
  totalOpenThreats: number;
  criticalRisks: number;
  openFindings: number;
  asvsCoverage: number;
}

interface ProgressStep {
  label: string;
  path: string;
  complete: boolean;
}

function progressLabel(label: string, language: "sk" | "en"): string {
  const englishLabels: Record<string, string> = { Kontext: "Context", Architektúra: "Architecture", Zistenia: "Findings" };
  return language === "en" ? englishLabels[label] || label : label;
}

interface DashboardThreat {
  status: ThreatStatus;
  risk: RiskLevel;
}

interface DashboardRequirement {
  level?: number;
  status?: string;
}

interface DashboardCoverageRequirement extends DashboardRequirement {
  level: number;
  status: string;
}

function getAnalysisTargetLevel(analysisId: string, asvsLevel: string): number | "all" {
  const projectLevel = Number(asvsLevel);
  let targetLevel: number | "all" = [1, 2, 3].includes(projectLevel) ? projectLevel : 2;
  try {
    const storedTargetLevel = localStorage.getItem(`atap_asvs_target_level_${analysisId}`);
    if (storedTargetLevel === "all") targetLevel = "all";
    else if ([1, 2, 3].includes(Number(storedTargetLevel))) targetLevel = Number(storedTargetLevel);
  } catch (error) {
    console.error("Failed to load dashboard target ASVS level", error);
  }
  return targetLevel;
}

function readStoredValue<T>(key: string, fallback: T): T {
  try {
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) as T : fallback;
  } catch (error) {
    console.error(`Failed to read dashboard progress (${key})`, error);
    return fallback;
  }
}

function getAnalysisProgress(analysisId: string, asvsLevel: string): ProgressStep[] {
  const context = readStoredValue<Record<string, unknown> | null>(`atap_context_${analysisId}`, null);
  const architecture = readStoredValue<{ components?: unknown[] } | null>(`atap_architecture_${analysisId}`, null);
  const storedThreats = readStoredValue<Array<{ id?: string }> | null>(`atap_threats_${analysisId}`, null);
  const targetLevel = getAnalysisTargetLevel(analysisId, asvsLevel);
  const hasThreats = (storedThreats ?? getInitialThreatsForAnalysis(analysisId)).length > 0;
  const requirements = readStoredValue<DashboardRequirement[] | null>(`atap_asvs_v5_${analysisId}`, null)
    || readStoredValue<DashboardRequirement[] | null>(`atap_asvs_${analysisId}`, null);
  const scopedRequirements = requirements?.filter(requirement =>
    targetLevel === "all" || typeof requirement.level !== "number" || requirement.level <= targetLevel
  ) ?? [];
  const relevantRequirements = scopedRequirements.filter(requirement => requirement.status !== "N/A");
  const gaps = relevantRequirements.some(requirement => requirement.status === "Missing" || requirement.status === "Partial");

  return [
    { label: "Kontext", path: "context", complete: !!context?.businessPurpose && !!context?.dataClassification },
    { label: "Architektúra", path: "architecture", complete: (architecture?.components?.length ?? 0) > 0 },
    { label: "STRIDE", path: "threats", complete: hasThreats },
    {
      label: "ASVS",
      path: "asvs",
      complete: scopedRequirements.length > 0 && scopedRequirements.every(requirement =>
        ["Implemented", "Partial", "Missing", "N/A"].includes(requirement.status || "")
      ),
    },
    { label: "Zistenia", path: "findings", complete: !!requirements && !gaps },
  ];
}

function getAnalysisMetrics(analysisId: string, asvsLevel: string): AnalysisMetrics {
  // 1. Load threats
  const threatsKey = `atap_threats_${analysisId}`;
  const storedThreats = readStoredValue<DashboardThreat[] | null>(threatsKey, null);
  const threatsList = storedThreats ?? getInitialThreatsForAnalysis(analysisId);
  const threatSummary = summarizeThreats(threatsList);

  // 2. Load ASVS Gaps & Coverage
  const asvsList = readStoredValue<DashboardCoverageRequirement[] | null>(`atap_asvs_v5_${analysisId}`, null)
    || readStoredValue<DashboardCoverageRequirement[]>(`atap_asvs_${analysisId}`, []);
  const level = Number(asvsLevel);
  const targetLevel = getAnalysisTargetLevel(analysisId, asvsLevel);
  const scopedRequirements = targetLevel === "all"
    ? asvsList
    : asvsList.filter(requirement => requirement.level <= targetLevel);
  const asvsCoverage = calculateAsvsCoverage(scopedRequirements);

  // Calculate gaps (Missing or Partial)
  const openFindings = scopedRequirements.filter(r => r.status === "Missing" || r.status === "Partial").length;

  return {
    totalOpenThreats: threatSummary.open,
    criticalRisks: threatSummary.openHighOrCritical,
    openFindings,
    asvsCoverage
  };
}

/**
 * Dashboard Component.
 * Provides a summary view of active analyses, open findings, and critical risks.
 * 
 * @returns {JSX.Element} The rendered dashboard component.
 */
export function Dashboard() {
  const { language, t } = useLanguage();
  const { analyses, deleteAnalysis } = useAnalyses();
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [demoMessage, setDemoMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    const result = ensureAvertDemoProjects(language);
    if (!result.success) {
      setDemoMessage({ type: "error", text: result.error || t("Ukážky sa nepodarilo pridať.", "Could not add the examples.") });
    }
  }, [language, t]);

  const addExample = (scenario: DemoScenario) => {
    const result = addAvertDemoProject(scenario, language);
    setDemoMessage(result.success
      ? { type: "success", text: result.importedCount
        ? t("Ukážkový projekt bol pridaný.", "The example project was added.")
        : t("Ukážkový projekt už existuje.", "The example project already exists.") }
      : { type: "error", text: result.error || t("Ukážku sa nepodarilo pridať.", "Could not add the example.") });
  };

  // Compute aggregated stats
  let totalOpenFindings = 0;
  let totalCriticalRisks = 0;

  const enrichedAnalyses = analyses.map(analysis => {
    const metrics = getAnalysisMetrics(analysis.id, analysis.asvsLevel);
    const progress = getAnalysisProgress(analysis.id, analysis.asvsLevel);
    totalOpenFindings += metrics.openFindings;
    totalCriticalRisks += metrics.criticalRisks;
    return {
      ...analysis,
      metrics,
      progress
    };
  });

  return (
    <div className="flex flex-col h-full bg-slate-50">
      <header className="min-h-16 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 flex-shrink-0">
        <div>
          <h2 className="text-lg font-bold text-slate-800 tracking-tight flex items-center gap-2">
            <LayoutTemplate size={20} className="text-blue-600" />
            {t("Pracovný priestor modelovania hrozieb a súladu", "Threat Modeling & Compliance Workspace")}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setIsBackupModalOpen(true)}
            className="ui-button px-3.5 py-2 text-sm bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg font-semibold shadow-xs transition-colors flex items-center gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            title={t("Exportovať alebo obnoviť projekty zo zálohy JSON", "Export or restore projects from a JSON backup")}
          >
            <Database size={15} className="text-slate-500" />
            <span>{t("Záloha a obnova (JSON)", "Backup & Restore (JSON)")}</span>
          </button>
          <Link 
            to="/analysis/new" 
            className="ui-button px-4 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold shadow-sm transition-colors flex items-center gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Plus size={16} />
            {t("Nová analýza", "New Analysis")}
          </Link>
        </div>
      </header>

      <div className="flex-1 p-4 sm:p-6 overflow-y-auto custom-scrollbar">
        {/* Welcome Section */}
        <div className="mb-6">
          <h1 className="text-2xl font-extrabold text-slate-800 tracking-tight">{t("Prehľad bezpečnostných hodnotení", "Security Assessment Dashboard")}</h1>
          <p className="text-slate-600 text-sm mt-1">{t("Prepojte návrhy architektúry s požiadavkami ASVS 5.0 a registrami hrozieb STRIDE.", "Cross-reference software architecture designs with ASVS 5.0 compliance checklists and STRIDE threat registers.")}</p>
        </div>

        <details className="mb-6 rounded-xl border border-slate-200 bg-white shadow-sm">
          <summary className="cursor-pointer rounded-xl px-5 py-3 font-bold text-blue-900 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
            {t("Ukážkové projekty", "Example projects")}
          </summary>
          <div className="border-t border-slate-200 px-5 py-4 text-sm text-slate-700">
            <p>{t(
              "Vzorové údaje a návrhy nie sú overením skutočného nasadenia. PHP backend je hypotetický návrh; obe analýzy vychádzajú z predpokladov TLS 1.3 a CSP.",
              "Example data and proposals do not verify a real deployment. The PHP backend is a hypothetical design; both assessments assume TLS 1.3 and CSP."
            )}</p>
            <ul className="mt-3 space-y-3">
              {analyses.some(analysis => analysis.id === "1") && (
                <li>
                  <Link to="/analysis/1/context" className="rounded-sm font-semibold text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
                    Retail Banking API v2.4
                  </Link>
                  <span className="text-slate-600"> — {t("pôvodná ukážková analýza", "original example assessment")}</span>
                </li>
              )}
              {([
                { scenario: "avert-backend" as const, label: t("AVERT s PHP backendom", "AVERT with PHP backend"), description: t("navrhovaný backend a databáza", "proposed backend and database") },
                { scenario: "avert-local" as const, label: t("AVERT s lokálnym úložiskom", "AVERT with local storage"), description: t("prehliadač a manuálne JSON zálohy", "browser storage and manual JSON backups") },
              ]).map(example => {
                const project = analyses.find(analysis => analysis.demoScenario === example.scenario);
                return (
                  <li key={example.scenario}>
                    {project ? (
                      <Link to={`/analysis/${project.id}/context`} className="rounded-sm font-semibold text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">{project.name}</Link>
                    ) : (
                      <button type="button" onClick={() => addExample(example.scenario)} className="ui-button rounded-sm font-semibold text-blue-700 underline hover:text-blue-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
                        {t("Pridať", "Add")}: {example.label}
                      </button>
                    )}
                    <span className="text-slate-600"> — {example.description}</span>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-xs text-slate-600">{t(
              "Ukážky sú bežné upraviteľné lokálne projekty. Ak ich odstránite, môžete ich tu znovu pridať bez prepísania ostatných projektov.",
              "Examples are editable local projects. If deleted, you can add them here again without overwriting other projects."
            )}</p>
          </div>
        </details>
        {demoMessage && (
          <p role={demoMessage.type === "error" ? "alert" : "status"} className={`mb-6 rounded-lg p-3 text-sm ${demoMessage.type === "error" ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"}`}>
            {demoMessage.text}
          </p>
        )}

        {analyses.length === 0 && (
          <div className="mb-8 rounded-xl border border-blue-200 bg-blue-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-bold text-blue-950">{t("Začnite bezpečnostné hodnotenie", "Start a security assessment")}</h2>
              <p className="mt-1 text-sm text-blue-800">{t("Vytvorte prvú analýzu alebo použite sprievodcu so štartovacou šablónou.", "Create your first analysis or use a starter template.")}</p>
            </div>
            <Link to="/analysis/new" className="ui-button inline-flex items-center gap-2 self-start rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
              <Plus size={16} /> {t("Vytvoriť analýzu", "Create analysis")} <ArrowRight size={15} />
            </Link>
          </div>
        )}

        {/* Aggregated Stat Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase text-slate-600 tracking-wide">{t("Aktívne pracovné priestory", "Active Workspaces")}</p>
              <p className="text-3xl font-extrabold text-slate-800 mt-1">{analyses.length}</p>
            </div>
            <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center shrink-0">
              <FileText size={24} />
            </div>
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase text-slate-600 tracking-wide">{t("Otvorené nedostatky ASVS", "Open ASVS Compliance Gaps")}</p>
              <p className="text-3xl font-extrabold text-orange-700 mt-1">{totalOpenFindings || "-"}</p>
            </div>
            <div className="w-12 h-12 bg-orange-50 text-orange-600 rounded-xl flex items-center justify-center shrink-0">
              <ShieldAlert size={24} />
            </div>
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase text-slate-600 tracking-wide">{t("Otvorené vysoké a kritické riziká", "Open High & Critical Risks")}</p>
              <p className="text-3xl font-extrabold text-red-700 mt-1">{totalCriticalRisks || "-"}</p>
            </div>
            <div className="w-12 h-12 bg-red-50 text-red-600 rounded-xl flex items-center justify-center shrink-0">
              <Activity size={24} />
            </div>
          </div>
        </div>

        {/* Recent Analyses list */}
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-slate-800">{t("Bezpečnostné analýzy / projekty", "Security Analyses / Projects")}</h3>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-left border-collapse">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs font-bold tracking-wide border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">{t("Pracovný priestor / projekt", "Workspace / Project")}</th>
                  <th className="px-4 py-3 w-28 text-center">{t("Úroveň ASVS", "ASVS Level")}</th>
                  <th className="px-4 py-3 w-32">{t("Stav", "Status")}</th>
                  <th className="px-4 py-3 w-48">{t("Pokrok ASVS", "ASVS Progress")}</th>
                  <th className="px-4 py-3 w-56">{t("Pokrok analýzy", "Analysis Progress")}</th>
                  <th className="px-4 py-3 w-40 text-center">{t("Otvorené riziká", "Open Risks")}</th>
                  <th className="px-4 py-3 w-20 text-right">{t("Akcie", "Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {enrichedAnalyses.map(analysis => (
                  <tr key={analysis.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-4 py-3">
                      <Link 
                        to={`/analysis/${analysis.id}/asvs`} 
                        className="rounded-sm font-bold text-blue-700 hover:text-blue-800 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                      >
                        {analysis.name || t("Analýza bez názvu", "Untitled Analysis")}
                      </Link>
                      {(analysis.id === "1" || analysis.demoScenario) && (
                        <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-xs font-semibold text-blue-800">{t("Ukážka", "Example")}</span>
                      )}
                      <p className="text-xs text-slate-600 mt-0.5">{t("Vytvorené", "Created on")} {new Date(analysis.createdAt).toLocaleDateString(language === "sk" ? "sk-SK" : "en-GB")}</p>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className="px-2.5 py-1 bg-slate-100 text-slate-700 text-xs font-bold rounded-full">
                        L{analysis.asvsLevel}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 bg-yellow-50 text-yellow-800 border border-yellow-200 text-xs font-bold rounded-md uppercase tracking-wide">
                        {analysis.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-24 bg-slate-100 h-2 rounded-full overflow-hidden shrink-0 border border-slate-200">
                          <div 
                            className="bg-green-500 h-full rounded-full transition-all duration-500"
                            style={{ width: `${analysis.metrics.asvsCoverage}%` }}
                          />
                        </div>
                        <span className="text-xs font-bold text-slate-600">{analysis.metrics.asvsCoverage}%</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1" aria-label={t(`${analysis.progress.filter(step => step.complete).length} z 5 častí analýzy dokončených`, `${analysis.progress.filter(step => step.complete).length} of 5 analysis steps completed`)}>
                        {analysis.progress.map(step => (
                          <Link
                            key={step.path}
                            to={`/analysis/${analysis.id}/${step.path}`}
                            title={`${progressLabel(step.label, language)}: ${step.complete ? t("dokončené", "complete") : t("otvoriť", "open")}`}
                            aria-label={`${progressLabel(step.label, language)}: ${step.complete ? t("dokončené", "complete") : t("nedokončené", "incomplete")}, ${t("otvoriť", "open")}`}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${step.complete ? "text-emerald-700 hover:bg-emerald-50" : "text-slate-500 hover:bg-blue-50 hover:text-blue-700"}`}
                          >
                            {step.complete ? <CheckCircle2 size={17} /> : <Circle size={16} />}
                          </Link>
                        ))}
                        <span className="ml-1 text-xs font-semibold text-slate-600">{analysis.progress.filter(step => step.complete).length}/5</span>
                      </div>
                      <Link
                        to={`/analysis/${analysis.id}/${analysis.progress.find(step => !step.complete)?.path || "export"}`}
                        className="mt-1 inline-flex items-center gap-1 rounded-sm text-xs font-medium text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                      >
                        {analysis.progress.find(step => !step.complete)?.label
                          ? `${t("Pokračovať", "Continue")}: ${progressLabel(analysis.progress.find(step => !step.complete)!.label, language)}`
                          : t("Zobraziť report", "View report")}
                        <ArrowRight size={11} />
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-center">
                      {analysis.metrics.totalOpenThreats > 0 ? (
                        <span className="inline-flex items-center justify-center px-2.5 py-1 text-xs font-bold bg-orange-50 text-orange-700 rounded-full border border-orange-200">
                          {analysis.metrics.totalOpenThreats} {t("otvorených", "Open")} ({analysis.metrics.criticalRisks} High/Critical)
                        </span>
                      ) : (
                        <span className="text-xs text-slate-600">{t("Žiadne", "None logged")}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button 
                          onClick={() => setRenameTarget({ id: analysis.id, name: analysis.name || 'Untitled Analysis' })}
                          className="text-slate-600 hover:text-blue-700 hover:bg-blue-50 p-1.5 rounded transition-colors cursor-pointer inline-block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                          title={t("Premenovať projekt", "Rename project")}
                        >
                          <Pencil size={15} />
                        </button>
                        <button 
                          onClick={() => {
                            if(window.confirm(t("Naozaj chcete odstrániť analýzu? Trvalo sa odstránia aj súvisiace registre hrozieb a stav hodnotenia.", "Are you sure you want to delete this analysis? This will permanently remove all associated threat registers and compliance state."))) {
                              deleteAnalysis(analysis.id);
                            }
                          }}
                          className="text-slate-600 hover:text-red-700 hover:bg-red-50 p-1.5 rounded transition-colors cursor-pointer inline-block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                          title={t("Zmazať projekt", "Delete project")}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {enrichedAnalyses.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-6 py-12 text-center text-slate-500">
                      <CheckCircle size={40} className="mx-auto text-slate-300 mb-2" />
                      <p className="font-semibold text-slate-700">{t("Nenašli sa žiadne aktívne analýzy", "No active analyses found")}</p>
                      <p className="text-xs mt-1">{t("Začnite vytvorením novej bezpečnostnej analýzy.", "Create a new security analysis workspace to get started.")}</p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Rename Project Modal */}
      {renameTarget && (
        <RenameProjectModal
          isOpen={!!renameTarget}
          analysisId={renameTarget.id}
          currentName={renameTarget.name}
          onClose={() => setRenameTarget(null)}
        />
      )}

      {/* Backup and Restore Modal */}
      <BackupRestoreModal
        isOpen={isBackupModalOpen}
        onClose={() => setIsBackupModalOpen(false)}
      />
    </div>
  );
}
