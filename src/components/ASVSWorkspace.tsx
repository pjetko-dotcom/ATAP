/**
 * ASVS Workspace Module
 * Handles the display, filtering, scoping triage, and verification of OWASP ASVS 5.0 requirements.
 * 
 * @module ASVSWorkspace
 */
import React, { useState, useEffect, useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { 
  Info, ChevronDown, 
  ChevronUp, 
  ChevronRight, 
  Download, 
  BookOpen, 
  X, 
  Lightbulb, 
  ShieldCheck, 
  Search, 
  Target, 
  Ban, 
  Check, 
  RotateCcw, 
  AlertCircle, 
  Sparkles,
  Layers,
  HelpCircle,
  FileSpreadsheet,
  FileText,
  SlidersHorizontal,
  Save,
  CheckCircle2
} from "lucide-react";
import { 
  asvsChapters, 
  asvsSections, 
  asvsTriageQuestions, 
  ASVSRequirement, 
  getRequirementsForTriage 
} from "../data/asvsData";
import { calculateAsvsCoverage, getFirstHigherAsvsLevel } from "../utils/asvsMetrics";
import { useWorkspaceState } from "../hooks/useWorkspaceState";
import { useAnalysisVersion } from "../context/AnalysisVersionContext";
import { HelpTooltip } from "./HelpTooltip";
import { VerificationHintTooltip } from "./VerificationHintTooltip";
import { VerificationMethods } from "./VerificationMethods";
import { useDialogFocus } from "../hooks/useDialogFocus";
import { getVerificationGuide } from "../utils/verificationGuide";
import { getEnglishTriageQuestion } from "../data/asvsTriageEnglish";
import { ASVSTriageModal } from "./ASVSTriageModal";
import { ProjectCategorizationModal } from "./ProjectCategorizationModal";
import { exportASVSToExcel, exportASVSToCSV } from "../utils/exportToExcel";
import { GitBranch, Scale, Lock as LockIcon } from "lucide-react";
import { useLanguage } from "../context/LanguageContext";
import { getTraceComponents, type TraceComponent } from "../utils/architectureTraceability";
import { formatTriageReason } from "../utils/asvsTriage";
import {
  isVerificationMethodFilter,
  matchesVerificationMethod,
  verificationMethodOptions,
  type VerificationMethodFilter,
} from "../data/asvsVerificationMethods";

const TRACE_COLOR = "bg-blue-50 text-blue-700 border border-blue-200";

function isComponentLinked(requirement: ASVSRequirement, componentId: string): boolean {
  const legacy = "traceComponents" in requirement ? requirement.traceComponents : undefined;
  return !!requirement.traceability?.some(trace => trace.id === componentId)
    || (Array.isArray(legacy) && legacy.includes(componentId));
}

const statusStyles: Record<string, string> = {
  "Implemented": "bg-green-100 text-green-700",
  "Partial": "bg-orange-100 text-orange-700",
  "Missing": "bg-red-100 text-red-700",
  "N/A": "bg-slate-100 text-slate-600",
  "Pending": "bg-blue-50 text-blue-700",
};

type ASVSStatusFilter = "all" | "pending" | "Pending" | "Implemented" | "N/A" | "triaged" | "no_evidence";

interface ASVSViewPreferences {
  activeChapterId: number;
  activeSectionId: string | "all";
  searchQuery: string;
  statusFilter: ASVSStatusFilter;
  verificationFilter: VerificationMethodFilter;
}

const ASVS_VIEW_PREFERENCE_DEFAULTS: ASVSViewPreferences = {
  activeChapterId: 1,
  activeSectionId: "all",
  searchQuery: "",
  statusFilter: "all",
  verificationFilter: "all",
};

function readASVSViewPreferences(analysisId: string | undefined): ASVSViewPreferences {
  if (typeof localStorage === "undefined") return ASVS_VIEW_PREFERENCE_DEFAULTS;

  try {
    const stored = localStorage.getItem(`atap_asvs_view_v1_${analysisId || "default"}`);
    if (!stored) return ASVS_VIEW_PREFERENCE_DEFAULTS;
    const parsed: Partial<ASVSViewPreferences> = JSON.parse(stored);
    const chapterId = Number(parsed.activeChapterId);
    const statusFilters: ASVSStatusFilter[] = ["all", "pending", "Pending", "Implemented", "N/A", "triaged", "no_evidence"];
    const activeChapterId = asvsChapters.some(chapter => chapter.id === chapterId) ? chapterId : 1;
    const activeSectionId = parsed.activeSectionId === "all" ||
      asvsSections.some(section => section.id === parsed.activeSectionId && section.chapterId === activeChapterId)
      ? parsed.activeSectionId || "all"
      : "all";

    return {
      activeChapterId,
      activeSectionId,
      searchQuery: typeof parsed.searchQuery === "string" ? parsed.searchQuery : "",
      statusFilter: statusFilters.includes(parsed.statusFilter as ASVSStatusFilter) ? parsed.statusFilter as ASVSStatusFilter : "all",
      verificationFilter: isVerificationMethodFilter(parsed.verificationFilter) ? parsed.verificationFilter : "all",
    };
  } catch (error) {
    console.error("Failed to load ASVS view preferences", error);
    return ASVS_VIEW_PREFERENCE_DEFAULTS;
  }
}

/**
 * ASVS Workspace Component.
 * Displays all 17 ASVS 5.0 chapters and 80 sections.
 * Features built-in Scoping Triage questionnaire to automatically mark non-applicable controls as N/A.
 */
export function ASVSWorkspace() {
  const { language, t } = useLanguage();
  const { id: analysisId } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const requestedRequirement = searchParams.get("search");
  const requestedChapterValue = searchParams.get("chapter");
  const requestedChapter = requestedChapterValue && /^\d+$/.test(requestedChapterValue)
    ? Number(requestedChapterValue)
    : null;
  type AssessmentPhase = "initial" | "targeted" | "deep";
  const phaseKey = `atap_asvs_phase_${analysisId || "default"}`;
  const readPhase = (): AssessmentPhase => {
    try {
      const stored = localStorage.getItem(phaseKey);
      return stored === "targeted" || stored === "deep" ? stored : "initial";
    } catch (error) {
      console.error("Failed to read ASVS assessment phase", error);
      return "initial";
    }
  };
  const [phase, setPhase] = useState<AssessmentPhase>(readPhase);
  const {
    reqs,
    targetLevel,
    setTargetLevel,
    saveWorkspace,
    hasStorageError,
    triageAnswers,
    setTriageAnswer,
    resetTriageAnswer,
    updateRequirementStatus,
    batchUpdateRequirementStatus,
    batchUpdateRequirementNotes,
    updateRequirementNote,
    toggleRequirementTraceability,
    selectActiveRequirement
  } = useWorkspaceState(analysisId);

  let versionCtx: any = null;
  try {
    versionCtx = useAnalysisVersion();
  } catch (e) {}

  const isHistorical = versionCtx?.isHistorical || false;
  const isReadOnly = versionCtx?.isReadOnly || false;
  const activeSnapshot = versionCtx?.activeSnapshot;
  const effectiveReqs: ASVSRequirement[] = (isHistorical && activeSnapshot?.data?.asvsReqs) ? activeSnapshot.data.asvsReqs : reqs;
  let traceComponents: TraceComponent[] = [];
  let traceComponentsError = false;
  try {
    const storedArchitecture = isHistorical
      ? activeSnapshot?.data?.architecture
      : localStorage.getItem(`atap_architecture_${analysisId || "default"}`);
    const architecture: unknown = typeof storedArchitecture === "string" ? JSON.parse(storedArchitecture) : storedArchitecture;
    traceComponents = getTraceComponents(architecture);
  } catch (error) {
    console.error("Failed to load architecture components for ASVS traceability", error);
    traceComponentsError = true;
  }
  const linkedThreats = useState<Array<{ id: string; title: string; asvsRefs?: string[]; mitigation?: string }>>(() => {
    try {
      const stored = localStorage.getItem(`atap_threats_${analysisId || "default"}`);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  })[0];

  const [activeChapterId, setActiveChapterId] = useState<number>(() => readASVSViewPreferences(analysisId).activeChapterId);
  const [activeSectionId, setActiveSectionId] = useState<string | "all">(() => readASVSViewPreferences(analysisId).activeSectionId);
  const [searchQuery, setSearchQuery] = useState(() => readASVSViewPreferences(analysisId).searchQuery);
  const [saveResult, setSaveResult] = useState<"success" | "error" | null>(null);
  const [viewPreferenceError, setViewPreferenceError] = useState(false);
  const [statusFilter, setStatusFilter] = useState<ASVSStatusFilter>(() => readASVSViewPreferences(analysisId).statusFilter);
  const [verificationFilter, setVerificationFilter] = useState<VerificationMethodFilter>(() => readASVSViewPreferences(analysisId).verificationFilter);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isSummaryOpen, setIsSummaryOpen] = useState(
    () => window.matchMedia("(min-width: 1280px) and (min-height: 800px)").matches
  );
  const [isChaptersOpen, setIsChaptersOpen] = useState(false);
  const [isDesktopChaptersOpen, setIsDesktopChaptersOpen] = useState(true);
  const [isChapterTriageOpen, setIsChapterTriageOpen] = useState(false);
  const [expandedTriageQuestionId, setExpandedTriageQuestionId] = useState<string | null>(null);
  const [isTriageModalOpen, setIsTriageModalOpen] = useState(false);
  const [triageModalInitialTab, setTriageModalInitialTab] = useState<"chapters" | "categorization">("chapters");
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [isCategorizationModalOpen, setIsCategorizationModalOpen] = useState(false);

  // Bulk actions modal states
  const [isBulkNoteModalOpen, setIsBulkNoteModalOpen] = useState(false);
  const [bulkNoteText, setBulkNoteText] = useState("");
  const [bulkNoteError, setBulkNoteError] = useState<string | null>(null);
  const [isBulkNaModalOpen, setIsBulkNaModalOpen] = useState(false);
  const [bulkNaReason, setBulkNaReason] = useState("");
  const [bulkNaReasonError, setBulkNaReasonError] = useState<string | null>(null);
  const [bulkNaTargetIds, setBulkNaTargetIds] = useState<string[]>([]);
  const asvsSearchInputRef = useRef<HTMLInputElement>(null);
  const bulkNoteDialogRef = useRef<HTMLDivElement>(null);
  const bulkNaDialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(isBulkNoteModalOpen, bulkNoteDialogRef, () => setIsBulkNoteModalOpen(false));
  useDialogFocus(isBulkNaModalOpen, bulkNaDialogRef, () => setIsBulkNaModalOpen(false));

  useEffect(() => {
    setPhase(readPhase());
    const preferences = readASVSViewPreferences(analysisId);
    setActiveChapterId(preferences.activeChapterId);
    setActiveSectionId(preferences.activeSectionId);
    setSearchQuery(preferences.searchQuery);
    setStatusFilter(preferences.statusFilter);
    setVerificationFilter(preferences.verificationFilter);
    setSelectedIds(new Set());
  }, [analysisId]);

  const saveViewPreferences = (updates: Partial<ASVSViewPreferences>) => {
    const key = `atap_asvs_view_v1_${analysisId || "default"}`;
    const preferences = { ...readASVSViewPreferences(analysisId), ...updates };
    try {
      localStorage.setItem(key, JSON.stringify(preferences));
      setViewPreferenceError(false);
    } catch (error) {
      console.error("Failed to save ASVS view preferences", error);
      setViewPreferenceError(true);
    }
  };

  // When changing chapter, reset section filter
  const handleSelectChapter = (cid: number) => {
    setActiveChapterId(cid);
    setActiveSectionId("all");
    saveViewPreferences({ activeChapterId: cid, activeSectionId: "all" });
    setIsChaptersOpen(false);
  };

  const handleSelectSection = (sectionId: string | "all") => {
    setActiveSectionId(sectionId);
    saveViewPreferences({ activeSectionId: sectionId });
    setIsChaptersOpen(false);
  };

  const handleStatusFilterChange = (filter: ASVSStatusFilter) => {
    setStatusFilter(filter);
    saveViewPreferences({ statusFilter: filter });
  };

  const handleSearchChange = (query: string) => {
    setSearchQuery(query);
    saveViewPreferences({ searchQuery: query });
  };

  useEffect(() => {
    if (!requestedRequirement) return;
    setVerificationFilter("all");
    saveViewPreferences({ verificationFilter: "all" });
  }, [requestedRequirement, analysisId]);

  useEffect(() => {
    if (!requestedRequirement) return;
    const requirement = effectiveReqs.find(item => item.id === requestedRequirement);
    const chapterId = requestedChapter || requirement?.chapterId;
    if (chapterId && asvsChapters.some(chapter => chapter.id === chapterId)) {
      setActiveChapterId(chapterId);
      setActiveSectionId("all");
      saveViewPreferences({ activeChapterId: chapterId, activeSectionId: "all" });
    }
    handleSearchChange(requestedRequirement);
  }, [requestedRequirement, requestedChapter, analysisId, effectiveReqs]);

  useEffect(() => {
    const handleASVSShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditing = target instanceof HTMLElement && (
        target.isContentEditable ||
        target.closest("input, textarea, select, [contenteditable='true'], [aria-modal='true']")
      );
      if (event.key === "/" && !isEditing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        asvsSearchInputRef.current?.focus();
      } else if (event.key === "Escape" && document.activeElement === asvsSearchInputRef.current && searchQuery) {
        event.preventDefault();
        handleSearchChange("");
      }
    };
    window.addEventListener("keydown", handleASVSShortcut);
    return () => window.removeEventListener("keydown", handleASVSShortcut);
  }, [searchQuery]);

  const clearViewFilters = () => {
    setActiveSectionId("all");
    setSearchQuery("");
    setStatusFilter("all");
    setVerificationFilter("all");
    saveViewPreferences({ activeSectionId: "all", searchQuery: "", statusFilter: "all", verificationFilter: "all" });
    setPhase("deep");
    try { localStorage.setItem(phaseKey, "deep"); } catch (error) {
      console.error("Failed to save ASVS assessment phase", error);
      setViewPreferenceError(true);
    }
  };

  const viewLevel = phase === "initial" ? 1 : phase === "deep" ? "all" : targetLevel;
  const matchesTargetLevel = (req: ASVSRequirement) =>
    viewLevel === "all" || req.level <= viewLevel;
  const matchesPhaseVisibility = (req: ASVSRequirement) =>
    phase === "deep" || statusFilter === "N/A" || statusFilter === "triaged" || req.status !== "N/A";

  const activeSectionHigherLevel = activeSectionId === "all" ? undefined : getFirstHigherAsvsLevel(
    effectiveReqs.filter(req => req.sectionId === activeSectionId),
    viewLevel
  );

  // Dynamic Filtering based on selected chapter, section, search, level, and status
  const filteredRequirements = effectiveReqs.filter(req => {
    const matchesChapter = req.chapterId === activeChapterId;
    const matchesSection = activeSectionId === "all" || req.sectionId === activeSectionId;
    const matchesSearch = 
      req.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      req.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (req.sectionName && req.sectionName.toLowerCase().includes(searchQuery.toLowerCase())) ||
      req.description.toLowerCase().includes(searchQuery.toLowerCase());
      
    const matchesLevel = matchesTargetLevel(req);

    let matchesStatus = true;
    if (statusFilter === "pending") {
      matchesStatus = req.status === "Missing" || req.status === "Partial";
    } else if (statusFilter === "triaged") {
      matchesStatus = !!req.triageReason;
    } else if (statusFilter === "no_evidence") {
      matchesStatus = req.status !== "N/A" && (!req.notes || req.notes.trim() === "");
    } else if (statusFilter !== "all") {
      matchesStatus = req.status === statusFilter;
    }
    
    return matchesChapter && matchesSection && matchesSearch && matchesLevel && matchesPhaseVisibility(req) && matchesStatus &&
      matchesVerificationMethod(req.id, verificationFilter);
  });
  const requirementsBeforeStatusFilter = effectiveReqs.filter(req => {
    const matchesChapter = req.chapterId === activeChapterId;
    const matchesSection = activeSectionId === "all" || req.sectionId === activeSectionId;
    const matchesSearch =
      req.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      req.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (req.sectionName && req.sectionName.toLowerCase().includes(searchQuery.toLowerCase())) ||
      req.description.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesLevel = matchesTargetLevel(req);
    return matchesChapter && matchesSection && matchesSearch && matchesLevel && matchesPhaseVisibility(req) &&
      matchesVerificationMethod(req.id, verificationFilter);
  });
  const hasActiveViewFilters = activeSectionId !== "all" ||
    !!searchQuery.trim() ||
    statusFilter !== "all" ||
    verificationFilter !== "all" ||
    viewLevel !== "all";
  const selectedVisibleCount = filteredRequirements.filter(req => selectedIds.has(req.id)).length;
  const selectedOutsideFiltersCount = selectedIds.size - selectedVisibleCount;
  const bulkNaOutsideFiltersCount = bulkNaTargetIds.filter(
    id => !filteredRequirements.some(requirement => requirement.id === id)
  ).length;

  const activeChapter = asvsChapters.find(c => c.id === activeChapterId);
  const chapterSections = asvsSections.filter(s => s.chapterId === activeChapterId);
  const activeChapterRequirements = reqs.filter(
    req => req.chapterId === activeChapterId && matchesTargetLevel(req)
  );

  // Triage questions that affect the currently active chapter or its sections
  const chapterTriageQuestions = asvsTriageQuestions.filter(
    q => q.chapterId === activeChapterId || 
         (q.sectionId && q.sectionId.startsWith(`V${activeChapterId}.`)) ||
         (q.reqIds && q.reqIds.some(id => id.startsWith(`V${activeChapterId}.`)))
  );

  // If a specific section is selected, prioritize/show questions for this section if available, otherwise show all for chapter
  const currentChapterTriageQuestions = activeSectionId === "all"
    ? chapterTriageQuestions
    : chapterTriageQuestions.filter(q => 
         q.sectionId === activeSectionId ||
        (q.reqIds && q.reqIds.some(id => id.startsWith(activeSectionId + ".")))
      );
  const answeredTriageQuestionCount = currentChapterTriageQuestions.filter(
    question => triageAnswers[question.id] !== undefined
  ).length;

  // Dynamic Progress Stats Computation
  const scopedRequirements = effectiveReqs.filter(matchesTargetLevel);
  const totalRelevant = scopedRequirements.filter(r => r.status !== "N/A").length;
  const implementedCount = scopedRequirements.filter(r => r.status === "Implemented").length;
  const coverage = calculateAsvsCoverage(scopedRequirements, "all");
  const findingsCount = scopedRequirements.filter(r => r.status === "Missing" || r.status === "Partial").length;
  const notRelevantCount = scopedRequirements.filter(r => r.status === "N/A").length;
  const triagedExcludedCount = scopedRequirements.filter(r => !!r.triageReason).length;

  useEffect(() => {
    return () => {
      // Clean up active requirement safely on unmount
      if (analysisId) {
        localStorage.removeItem(`atap_active_req_v5_${analysisId}`);
        setTimeout(() => {
          window.dispatchEvent(new Event("storage_workspace_update"));
        }, 0);
      }
    };
  }, [analysisId]);

  const toggleRow = (id: string) => {
    const isCurrentlyExpanded = expandedRows.has(id);
    if (isCurrentlyExpanded) {
      selectActiveRequirement(null);
    } else {
      selectActiveRequirement(id);
    }
    setExpandedRows(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelection = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    const allVisibleSelected = filteredRequirements.length > 0 &&
      filteredRequirements.every(requirement => selectedIds.has(requirement.id));
    if (allVisibleSelected) {
      setSelectedIds(previous => {
        const next = new Set(previous);
        filteredRequirements.forEach(requirement => next.delete(requirement.id));
        return next;
      });
    } else {
      setSelectedIds(previous => new Set([...previous, ...filteredRequirements.map(r => r.id)]));
    }
  };

  const handleBulkStatusDirect = (status: string, reason?: string) => {
    if (selectedIds.size === 0) return;
    const selectedArray = reqs.filter(r => selectedIds.has(r.id) && !r.triageRuleIds?.length).map(r => r.id);
    const skipped = selectedIds.size - selectedArray.length;
    batchUpdateRequirementStatus(selectedArray, status, reason);
    setSelectedIds(new Set());
    setExportNotice(t(`Zmenených: ${selectedArray.length}; vylúčených triážou a preskočených: ${skipped}.`, `Changed: ${selectedArray.length}; excluded by triage and skipped: ${skipped}.`));
    setTimeout(() => setExportNotice(null), 3500);
  };

  const openBulkNaModal = (targetIds: string[]) => {
    const eligible = targetIds.filter(id => !reqs.find(r => r.id === id)?.triageRuleIds?.length);
    if (eligible.length !== targetIds.length) {
      setExportNotice(t(`Preskočených ${targetIds.length - eligible.length} kontrol vylúčených triážou.`, `Skipped ${targetIds.length - eligible.length} controls excluded by triage.`));
    }
    if (eligible.length === 0) return;
    setBulkNaTargetIds(eligible);
    setBulkNaReason("");
    setBulkNaReasonError(null);
    setIsBulkNaModalOpen(true);
  };

  const handleRequirementStatusChange = (reqId: string, status: string) => {
    if (status === "N/A") {
      openBulkNaModal([reqId]);
      return;
    }
    updateRequirementStatus(reqId, status);
  };

  const handleApplyBulkNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.size === 0) return;
    if (!bulkNoteText.trim()) {
      setBulkNoteError(t("Zadajte text poznámky alebo dôkazu.", "Enter a note or evidence."));
      return;
    }
    const selectedArray: string[] = Array.from(selectedIds);
    batchUpdateRequirementNotes(selectedArray, bulkNoteText);
    setIsBulkNoteModalOpen(false);
    setBulkNoteText("");
    setBulkNoteError(null);
    setSelectedIds(new Set());
    setExportNotice(t(`Poznámka / dôkaz bol úspešne pridaný ku ${selectedArray.length} požiadavkám.`, `Note / evidence added to ${selectedArray.length} requirements.`));
    setTimeout(() => setExportNotice(null), 3500);
  };

  const handleApplyBulkNa = (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkNaTargetIds.length === 0) return;
    if (!bulkNaReason.trim()) {
      setBulkNaReasonError(t("Odôvodnenie nesmie byť prázdne.", "The reason cannot be empty."));
      return;
    }
    const targetIds = new Set(bulkNaTargetIds);
    batchUpdateRequirementStatus(bulkNaTargetIds, "N/A", bulkNaReason.trim());
    setIsBulkNaModalOpen(false);
    setBulkNaReason("");
    setBulkNaReasonError(null);
    setBulkNaTargetIds([]);
    setSelectedIds(previous => new Set(Array.from(previous).filter(id => !targetIds.has(id))));
    setExportNotice(t(`${targetIds.size} požiadaviek bolo označených ako N/A s odôvodnením.`, `${targetIds.size} requirements were marked N/A with a reason.`));
    setTimeout(() => setExportNotice(null), 3500);
  };

  const handleSelectAllInChapter = () => {
    setSelectedIds(previous => new Set([...previous, ...filteredRequirements.map(r => r.id)]));
  };

  const handleBulkStatus = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const status = e.target.value;
    if (!status) return;
    if (status === "N/A") {
      openBulkNaModal(Array.from(selectedIds));
    } else {
      handleBulkStatusDirect(status);
    }
    e.target.value = "";
  };

  const handleBatchMarkVisible = (status: "Implemented" | "N/A") => {
    const ids = filteredRequirements.filter(r => !r.triageRuleIds?.length).map(r => r.id);
    if (ids.length === 0) return;
    if (status === "N/A") {
      openBulkNaModal(ids);
      return;
    }
    if (!window.confirm(t(`Označiť ${ids.length} zobrazených požiadaviek ako Implemented? Potvrďte, že ste každú požiadavku skontrolovali.`, `Mark ${ids.length} visible requirements as Implemented? Confirm that you have reviewed each requirement.`))) return;
    batchUpdateRequirementStatus(ids, status);
    setExportNotice(t(`${ids.length} zobrazených požiadaviek bolo označených ako Implemented.`, `${ids.length} visible requirements were marked Implemented.`));
    setTimeout(() => setExportNotice(null), 3500);
  };

  const handleExportExcel = async () => {
    setIsExportingExcel(true);
    setExportNotice(null);
    setExportError(null);
    try {
      await exportASVSToExcel(reqs, {
        analysisId,
        targetLevel,
        language
      });
      setExportNotice(t("Excel (.xlsx) bol úspešne stiahnutý.", "Excel (.xlsx) was downloaded."));
      setTimeout(() => setExportNotice(null), 4000);
    } catch (err) {
      console.error("Export to Excel failed:", err);
      setExportError(t("Excel sa nepodarilo exportovať. Skontrolujte údaje a skúste to znova.", "Could not export Excel. Check the data and try again."));
    } finally {
      setIsExportingExcel(false);
      setIsExportMenuOpen(false);
    }
  };

  const handleExportCSV = () => {
    setExportNotice(null);
    setExportError(null);
    try {
      exportASVSToCSV(reqs, {
        analysisId,
        targetLevel,
        language
      });
      setExportNotice(t("CSV (.csv) bol úspešne stiahnutý.", "CSV (.csv) was downloaded."));
      setTimeout(() => setExportNotice(null), 4000);
    } catch (err) {
      console.error("Export to CSV failed:", err);
      setExportError(t("CSV sa nepodarilo exportovať. Skúste to znova.", "Could not export CSV. Please try again."));
    } finally {
      setIsExportMenuOpen(false);
    }
  };

  return (
    <div className="relative flex h-full min-h-0 gap-4 [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-blue-700 [&_input:focus-visible]:outline-2 [&_input:focus-visible]:outline-offset-2 [&_input:focus-visible]:outline-blue-700 [&_select:focus-visible]:outline-2 [&_select:focus-visible]:outline-offset-2 [&_select:focus-visible]:outline-blue-700 [&_textarea:focus-visible]:outline-2 [&_textarea:focus-visible]:outline-offset-2 [&_textarea:focus-visible]:outline-blue-700">
      {/* Triage & Scoping Modal */}
      <ASVSTriageModal 
        isOpen={isTriageModalOpen}
        onClose={() => setIsTriageModalOpen(false)}
        triageAnswers={triageAnswers}
        onSetAnswer={setTriageAnswer}
        onResetAnswer={resetTriageAnswer}
        hasStorageError={hasStorageError}
        reqs={reqs}
        currentLevel={targetLevel.toString()}
        onApplyLevel={(lvl) => setTargetLevel(parseInt(lvl, 10))}
        analysisId={analysisId}
        initialTab={triageModalInitialTab}
      />


      <ProjectCategorizationModal
        isOpen={isCategorizationModalOpen}
        onClose={() => setIsCategorizationModalOpen(false)}
        currentLevel={targetLevel.toString()}
        onApplyLevel={(lvl) => setTargetLevel(parseInt(lvl, 10))}
        analysisId={analysisId}
      />
      {/* Mobile Chapters Overlay */}
      {isChaptersOpen && (
        <div 
          className="fixed inset-x-0 top-[122px] bottom-0 bg-slate-900/50 z-40 md:top-16 xl:hidden"
          onClick={() => setIsChaptersOpen(false)}
        />
      )}

      {/* Sidebar for Chapters & Sections */}
      <div id="asvs-chapter-sidebar" className={`
        ${isChaptersOpen 
          ? "fixed inset-x-0 top-[122px] bottom-0 z-50 w-80 max-w-[85vw] shadow-2xl flex md:top-16"
          : "hidden"
        }
        ${isDesktopChaptersOpen ? "xl:flex" : "xl:hidden"}
        xl:static xl:z-auto xl:w-72 xl:shadow-xs bg-white border border-slate-200 rounded-lg flex flex-col h-full max-h-[calc(100vh-140px)] xl:sticky xl:top-0 shrink-0 min-h-0 overflow-hidden
      `}>
        <div className="p-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <BookOpen size={18} className="text-blue-600 shrink-0" />
            <div>
              <h3 className="font-bold text-slate-800 text-sm">ASVS 5.0 Chapters</h3>
              <p className="text-[10px] text-slate-400">{t("17 kapitol • 345 požiadaviek", "17 Chapters • 345 Requirements")}</p>
            </div>
          </div>
          <button 
            onClick={() => setIsChaptersOpen(false)} 
            className="xl:hidden p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 cursor-pointer"
            title={t("Zavrieť kapitoly", "Close chapters")}
            aria-label={t("Zavrieť kapitoly", "Close chapters")}
          >
            <X size={16} />
          </button>
        </div>

        {/* Chapters list */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto py-2 custom-scrollbar divide-y divide-slate-50">
          {asvsChapters.map(chapter => {
            const isSelected = activeChapterId === chapter.id;
            const chapterReqs = effectiveReqs.filter(
              req => req.chapterId === chapter.id && matchesTargetLevel(req)
            );
            const totalChapter = chapterReqs.length;
            const naChapter = chapterReqs.filter(r => r.status === "N/A").length;
            const implementedChapter = chapterReqs.filter(r => r.status === "Implemented").length;
            const isFullyScopedOut = totalChapter > 0 && naChapter === totalChapter;

            return (
              <div key={chapter.id} className="py-0.5">
                <button
                  onClick={() => handleSelectChapter(chapter.id)}
                  data-asvs-chapter
                  onKeyDown={event => {
                    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
                    const buttons = Array.from(
                      event.currentTarget.closest("#asvs-chapter-sidebar")?.querySelectorAll<HTMLButtonElement>("[data-asvs-chapter]") || []
                    );
                    const currentIndex = buttons.indexOf(event.currentTarget);
                    const nextIndex = event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? buttons.length - 1
                        : (currentIndex + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
                    event.preventDefault();
                    buttons[nextIndex]?.focus();
                  }}
                  aria-current={isSelected ? "page" : undefined}
                  title={`V${chapter.id}: ${chapter.name}`}
                  className={`w-full text-left px-3.5 py-2 text-xs transition-colors flex items-center justify-between min-w-full cursor-pointer ${
                    isSelected 
                      ? 'bg-blue-50 text-blue-700 font-bold border-r-2 border-blue-600' 
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2 pr-2 whitespace-nowrap">
                    <span className="font-mono text-[11px] text-slate-600 shrink-0">V{chapter.id}</span>
                    <span className="text-xs">{chapter.name}</span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 ml-auto pl-2">
                    {isFullyScopedOut ? (
                      <span className="text-[10px] px-1.5 py-0.2 bg-slate-100 text-slate-600 rounded font-semibold" title={t("Všetky kontroly označené ako N/A", "All controls marked N/A")}>
                        N/A
                      </span>
                    ) : (
                      <span className="text-[10px] text-slate-600 font-medium">
                        {implementedChapter}/{totalChapter}
                      </span>
                    )}
                  </div>
                </button>

                {/* Sub-sections if chapter is active */}
                {isSelected && chapterSections.length > 1 && (
                  <div className="bg-slate-50/70 py-1.5 px-3 pl-6 space-y-0.5 border-y border-slate-100/80">
                    <button
                      onClick={() => handleSelectSection("all")}
                      aria-pressed={activeSectionId === "all"}
                      className={`w-full text-left px-2 py-1 text-[11px] rounded transition-colors flex items-center justify-between min-w-full cursor-pointer ${
                        activeSectionId === "all" ? "bg-blue-100/70 text-blue-800 font-bold" : "text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      <span className="whitespace-nowrap pr-2">{t("Všetky sekcie", "All sections")} ({chapterSections.length})</span>
                      <span className="text-[10px] text-slate-400 shrink-0 ml-auto">{chapterReqs.length}</span>
                    </button>
                    {chapterSections.map(sec => {
                      const secReqs = chapterReqs.filter(r => r.sectionId === sec.id);
                      const higherLevel = getFirstHigherAsvsLevel(
                        effectiveReqs.filter(req => req.sectionId === sec.id),
                        targetLevel
                      );
                      const higherLevelHint = higherLevel === undefined ? "" : t(
                        `Na zvolenej úrovni nie sú v tejto sekcii požiadavky. Ďalšie sú od L${higherLevel}.`,
                        `There are no requirements in this section at the selected level. Others are available from L${higherLevel}.`
                      );
                      return (
                        <button
                          key={sec.id}
                          onClick={() => handleSelectSection(sec.id)}
                          aria-pressed={activeSectionId === sec.id}
                          title={`${sec.id}: ${sec.name}${higherLevelHint ? ` — ${higherLevelHint}` : ""}`}
                          className={`w-full text-left px-2 py-1 text-[11px] rounded transition-colors flex items-center justify-between min-w-full cursor-pointer ${
                            activeSectionId === sec.id ? "bg-blue-100/70 text-blue-800 font-bold" : "text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          <span className="whitespace-nowrap pr-2">{sec.id}: {sec.name}</span>
                          <span className="text-[10px] text-slate-500 shrink-0 ml-auto">
                            {secReqs.length}
                            {higherLevel !== undefined && (
                              <>
                                <span aria-hidden="true"> · {t("od", "from")} L{higherLevel}</span>
                                <span className="sr-only">. {higherLevelHint}</span>
                              </>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex-1 flex flex-col h-full min-w-0 min-h-0">
        <div className="flex items-center justify-between gap-2 mb-2">
          <button 
            onClick={() => setIsChaptersOpen(true)}
            aria-expanded={isChaptersOpen}
            aria-controls="asvs-chapter-sidebar"
            className="flex xl:hidden items-center gap-1.5 px-2.5 py-1 text-xs border border-slate-200 rounded-md text-slate-700 bg-white"
          >
            <BookOpen size={14} className="text-blue-600" />
            <span>{t("Kapitoly", "Chapters")} (V{activeChapter?.id})</span>
          </button>
          <button
            type="button"
            onClick={() => setIsDesktopChaptersOpen(open => !open)}
            aria-expanded={isDesktopChaptersOpen}
            aria-controls="asvs-chapter-sidebar"
            className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 text-xs border border-slate-200 rounded-md text-slate-700 bg-white hover:bg-slate-50"
          >
            <BookOpen size={14} className="text-blue-600" />
            {isDesktopChaptersOpen ? t("Skryť kapitoly", "Hide chapters") : t("Zobraziť kapitoly", "Show chapters")}
          </button>
          
          <button 
            type="button"
            onClick={() => setIsSummaryOpen(open => !open)}
            aria-expanded={isSummaryOpen}
            aria-controls="asvs-summary"
            className="flex items-center gap-1 text-xs text-blue-600 font-medium hover:text-blue-800"
          >
            {isSummaryOpen ? <><ChevronUp size={14} /> {t("Skryť prehľad", "Hide summary")}</> : <><ChevronDown size={14} /> {t("Zobraziť prehľad", "Show summary")}</>}
          </button>
        </div>

        
        {/* Global Workspace Actions */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
          <div className="flex items-center gap-2 flex-wrap">
            {/* Project Categorization Button */}
            <button
              onClick={() => setIsCategorizationModalOpen(true)}
              className="ui-button px-3 py-1.5 flex items-center gap-1.5 text-xs bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-md font-semibold transition-colors cursor-pointer shadow-xs"
              title={t("Kategorizácia projektu pre určenie ASVS Levelu (L1-L3)", "Categorize the project to determine its ASVS level (L1-L3)")}
            >
              <SlidersHorizontal size={14} className="text-blue-600" />
              <span>{t("Kategorizácia projektu", "Project categorization")}</span>
            </button>
            
            {/* Target Level Selector */}
            <div className="flex items-center gap-1.5 border-l border-slate-200 pl-2">
              <span className="text-xs font-semibold text-slate-600">ASVS Level:</span>
              <select 
                id="workspace-asvs-level-select"
                aria-label={t("Filtrovať podľa cieľovej úrovne ASVS", "Filter by target ASVS level")}
                className="px-2 py-1 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-md focus:outline-none cursor-pointer"
                value={targetLevel}
                onChange={(e) => setTargetLevel(e.target.value === "all" ? "all" : parseInt(e.target.value, 10))}
              >
                <option value="all">{t("Všetky (L1-L3)", "All (L1-L3)")}</option>
                <option value={1}>{t("L1 (Základ)", "L1 (Basic)")}</option>
                <option value={2}>{t("L2 (Štandard)", "L2 (Standard)")}</option>
                <option value={3}>{t("L3 (Vysoká ochrana)", "L3 (High assurance)")}</option>
              </select>
            </div>

            {/* Quick Save / Read-Only indicator in ASVS Workspace */}
            {isReadOnly ? (
              <div 
                className="px-2.5 py-1.5 flex items-center gap-1.5 text-xs font-semibold rounded-md bg-amber-50 text-amber-800 border border-amber-200"
                title={t(`Verzia v${versionCtx?.viewingVersion || "1.0"} je archivovaná a uzamknutá iba na čítanie.`, `Version v${versionCtx?.viewingVersion || "1.0"} is archived and read-only.`)}
              >
                <LockIcon size={13} className="text-amber-600" />
                <span>{t("Iba na čítanie", "Read-only")} (v{versionCtx?.viewingVersion})</span>
              </div>
            ) : (
              <button
                id="workspace-save-btn"
                onClick={() => {
                  const succeeded = saveWorkspace();
                  setSaveResult(succeeded ? "success" : "error");
                  if (succeeded) setTimeout(() => setSaveResult(null), 3000);
                }}
                disabled={isReadOnly}
                aria-label={t("Uložiť aktuálny stav analýzy", "Save current analysis state")}
                className={`ui-button px-3 py-1.5 flex items-center gap-1.5 text-xs font-semibold rounded-md transition-colors shadow-xs cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  saveResult === "success"
                    ? "bg-emerald-600 text-white"
                    : "bg-white hover:bg-slate-100 text-slate-700 border border-slate-300"
                }`}
                title={t("Uložiť aktuálny stav analýzy a zaznamenať uloženie", "Save current analysis state and record the save")}
              >
                {saveResult === "success" ? <Check size={14} className="text-white" /> : <Save size={14} className="text-blue-600" />}
                <span>{saveResult === "success" ? t("Uložené", "Saved") : t("Uložiť teraz", "Save now")}</span>
              </button>
            )}
            {/* Diff Button */}
            {versionCtx && (
              <button
                onClick={() => {
                  const baseV = versionCtx.allVersions?.length > 0 ? versionCtx.allVersions[0].version : "1.0";
                  versionCtx.openDiffWithVersions(baseV, versionCtx.currentWorkingVersion);
                }}
                className="ui-button px-2.5 py-1.5 flex items-center gap-1 text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-md transition-colors shadow-xs cursor-pointer"
                title={t("Porovnať rozdiely medzi verziami (Diff)", "Compare versions")}
              >
                <Scale size={13} className="text-blue-600" />
                <span className="hidden sm:inline">Diff</span>
              </button>
            )}

            {/* Triage Wizard Button */}
            <button
              onClick={() => {
                setTriageModalInitialTab("chapters");
                setIsTriageModalOpen(true);
              }}
              className="ui-button px-3 py-1.5 flex items-center gap-1.5 text-xs bg-blue-600 hover:bg-blue-700 text-white rounded-md font-semibold transition-colors cursor-pointer shadow-xs ml-1 disabled:opacity-50"
              title={t("Otvoriť sprievodcu scopingom a technologickou triážou (V1-V17)", "Open the scope and technology triage wizard (V1-V17)")}
            >
              <Target size={14} />
              <span>{t("Technologická triáž", "Technology triage")}</span>
              {triagedExcludedCount > 0 && (
                <span className="ml-1 px-1.5 py-0.2 bg-blue-800 text-[10px] rounded-full">
                  {triagedExcludedCount} N/A
                </span>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
            {/* Search */}
            <div className="relative flex-1 sm:w-44">
              <Search size={14} className="absolute left-3 top-2 text-slate-400 pointer-events-none" />
              <input 
                ref={asvsSearchInputRef}
                type="text" 
                aria-label={t("Hľadať ASVS požiadavky", "Search ASVS requirements")}
                placeholder={t("Hľadať požiadavku, kód, text... ( / )", "Search requirements, ID, text... ( / )")}
                className="w-full pl-9 pr-9 py-2 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/20 bg-slate-50"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => handleSearchChange("")}
                  aria-label={t("Vymazať hľadanie ASVS", "Clear ASVS search")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-slate-200"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            
            {/* Export Dropdown */}
            <div className="relative">
              <button 
                onClick={() => setIsExportMenuOpen(!isExportMenuOpen)}
                disabled={isExportingExcel}
                aria-expanded={isExportMenuOpen}
                className="ui-button px-3 py-1.5 flex items-center gap-1.5 text-xs font-semibold bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors cursor-pointer disabled:opacity-50 shadow-xs whitespace-nowrap"
              >
                {isExportingExcel ? (
                  <>
                    <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full motion-safe:animate-spin"></span>
                    <span>{t("Generujem...", "Generating...")}</span>
                  </>
                ) : (
                  <>
                    <FileSpreadsheet size={14} className="text-emerald-400" />
                    <span>Export</span>
                    <ChevronDown size={12} className="opacity-75" />
                  </>
                )}
              </button>
              {isExportMenuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setIsExportMenuOpen(false)} />
                  <div className="absolute right-0 mt-1 w-64 bg-white border border-slate-200 rounded-lg shadow-xl z-40 py-1 text-xs divide-y divide-slate-100">
                    <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      {t("Formát exportu", "Export format")} · {language.toUpperCase()}
                    </div>
                    <p className="px-3 py-2 text-[11px] leading-relaxed text-slate-600">{t("Použije zvolenú úroveň ASVS, nie filtre kapitoly, stavu, metódy ani vyhľadávania. Jazyk sa riadi rozhraním.", "Uses the selected ASVS level, not chapter, status, method or search filters. Language follows the interface.")}</p>
                    <button
                      onClick={handleExportExcel}
                      className="w-full text-left px-3 py-2.5 hover:bg-emerald-50/60 flex items-start gap-2.5 text-slate-700 transition-colors cursor-pointer"
                    >
                      <FileSpreadsheet size={16} className="text-emerald-600 mt-0.5 shrink-0" />
                      <div>
                        <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                          Excel (.xlsx)
                          <span className="text-[9px] bg-emerald-100 text-emerald-800 px-1.5 py-0.2 rounded font-bold">{t("Odporúčané", "Recommended")}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{t("Súhrn, KPI, farebné stavy, kapitoly a STRIDE hrozby", "Summary, KPIs, colour-coded statuses, chapters and STRIDE threats")}</div>
                      </div>
                    </button>
                    <button
                      onClick={handleExportCSV}
                      className="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-start gap-2.5 text-slate-700 transition-colors cursor-pointer"
                    >
                      <FileText size={16} className="text-slate-500 mt-0.5 shrink-0" />
                      <div>
                        <div className="font-semibold text-slate-800">{t("CSV tabuľka (.csv)", "CSV spreadsheet (.csv)")}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{t("UTF-8 s BOM pre tabuľkové procesory a skripty", "UTF-8 with BOM for spreadsheets and scripts")}</div>
                      </div>
                    </button>
                    <Link to={`/analysis/${encodeURIComponent(analysisId || "")}/export`} className="block px-3 py-2.5 font-semibold text-blue-700 hover:bg-blue-50">{t("Ďalšie možnosti a PDF report", "More options and PDF report")}</Link>
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="w-full flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-100 pt-2 text-xs text-slate-600" aria-live="polite">
            {!isReadOnly && (
              <span role={hasStorageError || saveResult === "error" ? "alert" : "status"}>
                {hasStorageError || saveResult === "error"
                  ? t("Ukladanie zlyhalo. Skontrolujte úložisko a skúste to znova.", "Saving failed. Check storage and try again.")
                  : t("Priebežné zmeny sa ukladajú automaticky v tomto zariadení.", "Changes are automatically saved on this device.")}
              </span>
            )}
            {viewPreferenceError && (
              <span role="alert" className="text-red-700">
                {t("Nastavenia filtrov sa nepodarilo uložiť.", "Could not save filter preferences.")}
              </span>
            )}
            <span>
              {t("Zobrazených", "Showing")} {filteredRequirements.length} {t("z", "of")} {requirementsBeforeStatusFilter.length} {t("požiadaviek", "requirements")}
              {viewLevel !== "all" ? ` (${t("zobrazenie", "view")} L${viewLevel})` : ""}
            </span>
            {activeSectionHigherLevel !== undefined && (
              <span className="text-blue-700">
                {t(
                  `V aktuálnom zobrazení nie sú v tejto sekcii požiadavky. Ďalšie sú od L${activeSectionHigherLevel}; zobrazíte ich zmenou fázy alebo cieľovej úrovne. Ostatné filtre môžu výber ďalej obmedziť.`,
                  `There are no requirements in this section in the current view. Others are available from L${activeSectionHigherLevel}; change the phase or target level to show them. Other filters may further limit the results.`
                )}
              </span>
            )}
            {hasActiveViewFilters && (
              <button
                type="button"
                onClick={clearViewFilters}
                className="font-semibold text-blue-700 hover:text-blue-900 underline underline-offset-2"
              >
                {t("Vymazať všetky filtre", "Clear all filters")}
              </button>
            )}
          </div>
        </div>
{/* Dynamic Progress Stats */}
        <fieldset className="mb-3 rounded-lg border border-slate-200 bg-white px-3 pb-2">
          <legend className="px-1 text-sm font-semibold text-slate-800">{t("Fáza hodnotenia", "Assessment phase")}</legend>
          <div className="flex flex-wrap gap-2 text-xs">
            {([
              ["initial", t("1. Úvodná – triáž a L1", "1. Initial – triage and L1")],
              ["targeted", t("2. Cielená – zvolená úroveň", "2. Targeted – selected level")],
              ["deep", t("3. Detailná – všetky L1–L3", "3. Deep – all L1–L3")],
            ] as const).map(([value, label]) => (
              <label key={value} className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 font-semibold ${phase === value ? "border-blue-300 bg-blue-50 text-blue-800" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
                <input
                  type="radio"
                  name="assessment-phase"
                  value={value}
                  checked={phase === value}
                  className="accent-blue-700"
                  onChange={() => {
                    setPhase(value);
                    try {
                      localStorage.setItem(phaseKey, value);
                      setViewPreferenceError(false);
                    } catch (error) {
                      console.error("Failed to save ASVS assessment phase", error);
                      setViewPreferenceError(true);
                    }
                  }}
                />
                {label}
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-slate-600">
            {t("Fáza mení iba zobrazenie, nie cieľovú úroveň ani výsledky. Vo fázach 1 a 2 sú N/A skryté; zobrazíte ich filtrom N/A. L1 nie je OWASP Top 10. Export používa cieľovú úroveň.", "The phase changes only the view, not the target level or results. N/A controls are hidden in phases 1 and 2; use the N/A filter to show them. L1 is not OWASP Top 10. Exports use the target level.")}
          </p>
        </fieldset>
        <div id="asvs-summary" className={isSummaryOpen ? "mb-3 grid grid-cols-2 gap-3 lg:grid-cols-5" : "hidden"}>
          <div className="ui-panel p-2.5">
            <p className="text-[11px] text-slate-500 uppercase font-bold mb-0.5">{t("Výsledok hodnotených", "Evaluated result")}</p>
            <p className="text-xl font-bold text-slate-800">{coverage}%</p>
            <div className="w-full bg-slate-100 h-1.5 mt-1 rounded-full">
              <div className="bg-blue-600 h-1.5 rounded-full motion-safe:transition-all motion-safe:duration-300" style={{ width: `${coverage}%` }}></div>
            </div>
            <p className="mt-1 text-[11px] leading-tight text-slate-600">{implementedCount} {t("z", "of")} {totalRelevant} {t("relevantných", "relevant")} · {t("Vážený výsledok; čakajúce a N/A sa nezapočítavajú.", "Weighted result; pending and N/A are excluded.")}</p>
          </div>
          <div className="ui-panel p-2.5">
            <p className="text-[11px] text-slate-500 uppercase font-bold mb-0.5">{t("Čaká na posúdenie", "Pending assessment")}</p>
            <p className="text-xl font-bold text-blue-700">{scopedRequirements.filter(r => r.status === "Pending").length}</p>
            <p className="text-[11px] text-slate-600 mt-1">{t("Nie je dôkazom splnenia.", "Not evidence of compliance.")}</p>
          </div>
          
          <div className="ui-panel p-2.5">
            <p className="text-[11px] text-slate-500 uppercase font-bold mb-0.5">{t("Otvorené zistenia (Gaps)", "Open findings (Gaps)")}</p>
            <p className="text-xl font-bold text-red-700">{findingsCount}</p>
            <p className="text-[11px] text-slate-600 mt-1">Partial {t("alebo", "or")} Missing</p>
          </div>

          <div className="ui-panel p-2.5">
            <p className="text-[11px] text-slate-500 uppercase font-bold mb-0.5">{t("Splnené (Mitigated)", "Implemented (Mitigated)")}</p>
            <p className="text-xl font-bold text-green-700">{implementedCount}</p>
            <p className="text-[11px] text-slate-600 mt-1">{t("Overené bezpečnostné kontroly", "Verified security controls")}</p>
          </div>

          <div className="ui-panel p-2.5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-slate-500 uppercase font-bold mb-0.5">{t("Nepotrebné (N/A)", "Not applicable (N/A)")}</p>
              {triagedExcludedCount > 0 && (
                <span className="text-[10px] text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded font-semibold border border-blue-200">
                  {triagedExcludedCount} {t("triáž", "triage")}
                </span>
              )}
            </div>
            <p className="text-xl font-bold text-slate-700">{notRelevantCount}</p>
            <p className="text-[11px] text-slate-600 mt-1">{t("Označené ako N/A / Scoped Out", "Marked N/A / Scoped Out")}</p>
          </div>
        </div>

        {/* Contextual Chapter Triage Banners */}
        {!isReadOnly && currentChapterTriageQuestions.length > 0 && (
          <section className="mb-3 rounded-lg border border-slate-200 bg-white shadow-xs">
            <button
              type="button"
              onClick={() => setIsChapterTriageOpen(open => !open)}
              aria-expanded={isChapterTriageOpen}
              aria-controls="chapter-triage-questions"
              className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-slate-50 rounded-lg transition-colors"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Target size={15} className="shrink-0 text-blue-600" />
                <span className="text-xs font-semibold text-slate-800">
                  {t("Triage pre", "Triage for")} V{activeChapterId}
                </span>
                <span className="text-[11px] text-slate-500">
                  {answeredTriageQuestionCount}/{currentChapterTriageQuestions.length} {t("zodpovedané", "answered")}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-blue-700">
                {isChapterTriageOpen ? t("Skryť triage", "Hide triage") : t("Zobraziť triage", "Show triage")}
                {isChapterTriageOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </span>
            </button>
            <div
              id="chapter-triage-questions"
              hidden={!isChapterTriageOpen}
              className="space-y-2.5 border-t border-slate-100 p-2.5"
            >
                {currentChapterTriageQuestions.map((originalQuestion) => {
              const triageQ = language === "en" ? getEnglishTriageQuestion(originalQuestion) : originalQuestion;
              const answer = triageAnswers[triageQ.id];
              return (
                <div
                  key={triageQ.id}
                  className={`border rounded-lg p-3 flex flex-col md:flex-row md:items-center justify-between gap-2 shadow-xs transition-colors ${
                    answer === false
                      ? "bg-slate-50/90 border-slate-300"
                      : answer === true
                        ? "bg-emerald-50/40 border-emerald-200"
                        : "bg-gradient-to-r from-blue-50/90 to-indigo-50/70 border-blue-200"
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`p-1.5 rounded-md mt-0.5 shrink-0 ${
                        answer === false
                          ? "bg-slate-600 text-white"
                          : answer === true
                            ? "bg-emerald-600 text-white"
                            : "bg-blue-600 text-white"
                      }`}
                    >
                      <Target size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800 bg-blue-100 px-1.5 py-0.2 rounded">
                          {t("Triage otázka pre", "Triage question for")} V{activeChapterId}
                        </span>
                        {triageQ.sectionId && (
                          <span className="text-[10px] font-bold text-slate-700 bg-white px-1.5 py-0.2 rounded border border-slate-200">
                            {t("Sekcia", "Section")} {triageQ.sectionId}
                          </span>
                        )}
                        <span className="text-xs text-blue-900 font-semibold">
                          {triageQ.category}
                        </span>
                        <span className="text-[10px] text-slate-500 font-medium">({triageQ.affectsLabel})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExpandedTriageQuestionId(expandedTriageQuestionId === triageQ.id ? null : triageQ.id)}
                        aria-expanded={expandedTriageQuestionId === triageQ.id}
                        className="mt-1 flex w-full items-start justify-between gap-2 text-left text-xs font-medium text-slate-700"
                      >
                        <span>{triageQ.question}</span>
                        {expandedTriageQuestionId === triageQ.id
                          ? <ChevronUp size={14} className="shrink-0" />
                          : <ChevronDown size={14} className="shrink-0" />}
                      </button>
                      {expandedTriageQuestionId === triageQ.id && (
                        <p className="text-[11px] text-slate-500 mt-1">{triageQ.description}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap shrink-0 self-end md:self-center">
                    {answer === false ? (
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-600 bg-white px-2.5 py-1 rounded-md border border-slate-300 flex items-center gap-1 shadow-xs">
                          <Ban size={13} className="text-slate-500" /> {triageQ.informational ? t("Nie — zaznamenané", "No — recorded") : t("Kontroly označené ako N/A", "Controls marked N/A")}
                        </span>
                        <button
                          onClick={() => resetTriageAnswer(triageQ.id)}
                          className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-white rounded-md transition-colors cursor-pointer border border-transparent hover:border-slate-200"
                          title={t("Resetovať odpoveď", "Reset answer")}
                        >
                          <RotateCcw size={14} />
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          onClick={() => setTriageAnswer(triageQ.id, true)}
                          className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer flex items-center gap-1 ${
                            answer === true
                              ? "bg-emerald-600 text-white shadow-xs"
                              : "bg-white text-slate-700 border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/50"
                          }`}
                        >
                          <Check size={13} />
                          <span>{triageQ.informational ? t("Áno", "Yes") : t("Relevantné", "Relevant")}</span>
                        </button>
                        <button
                          onClick={() => {
                            if (triageQ.informational) {
                              setTriageAnswer(triageQ.id, false);
                              return;
                            }
                            const ids = getRequirementsForTriage(triageQ, reqs);
                            if (window.confirm(t(
                              `Potvrdzujete, že technológia v celom rozsahu nie je použitá? N/A: ${ids.join(", ")}. Ak neviete, nepotvrdzujte.`,
                              `Confirm the technology is absent throughout the assessment boundary? N/A: ${ids.join(", ")}. If unsure, do not confirm.`,
                            ))) setTriageAnswer(triageQ.id, false);
                          }}
                          className="px-3 py-1 text-xs font-semibold rounded-md bg-white text-slate-700 border border-slate-200 hover:border-red-300 hover:text-red-700 hover:bg-red-50/50 transition-colors cursor-pointer flex items-center gap-1"
                          title={triageQ.informational ? t("Zaznamenať odpoveď bez zmeny rozsahu", "Record the answer without changing scope") : t("Označiť celú oblasť ako nepotrebnú (N/A)", "Mark the entire area not applicable (N/A)")}
                        >
                          <Ban size={13} />
                          <span>{triageQ.informational ? t("Nie", "No") : t("Nie je relevantné (N/A)", "Not applicable (N/A)")}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
                })}
            </div>
          </section>
        )}

        {/* ASVS Table with Controls */}
        <div className="flex-1 bg-white rounded-lg border border-slate-200 shadow-xs flex flex-col overflow-hidden min-h-0">
          
          {/* Table Actions Toolbar */}
          <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-3">
            <div className="flex items-center gap-x-4 gap-y-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <h3 className="font-semibold text-slate-900 text-sm">V{activeChapter?.id}: {activeChapter?.name}</h3>
                {activeSectionId !== "all" && (
                  <span className="text-xs text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200 font-medium">
                    {t("Sekcia", "Section")} {activeSectionId}
                  </span>
                )}
              </div>
              
              {/* Quick Status Filters */}
              <div role="group" aria-label={t("Filtrovať požiadavky podľa stavu", "Filter requirements by status")} className="flex items-center bg-slate-200/60 p-0.5 rounded-lg text-xs font-medium flex-wrap gap-0.5">
                <span aria-hidden="true" className="px-2 font-semibold text-slate-700">{t("Stav:", "Status:")}</span>
                <button
                  onClick={() => handleStatusFilterChange("all")}
                  aria-pressed={statusFilter === "all"}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${statusFilter === "all" ? "bg-white text-slate-800 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"}`}
                >
                  {phase === "deep" ? t("Všetky", "All") : t("Relevantné", "In scope")}
                </button>
                <button
                  onClick={() => handleStatusFilterChange("pending")}
                  aria-pressed={statusFilter === "pending"}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${statusFilter === "pending" ? "bg-white text-red-700 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"}`}
                >
                  Gaps ({activeChapterRequirements.filter(r => r.status === "Missing" || r.status === "Partial").length})
                </button>
                <button
                  onClick={() => handleStatusFilterChange("Pending")}
                  aria-pressed={statusFilter === "Pending"}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${statusFilter === "Pending" ? "bg-white text-blue-700 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"}`}
                >
                  {t("Na posúdenie", "Pending")} ({activeChapterRequirements.filter(r => r.status === "Pending").length})
                </button>
                <button
                  onClick={() => handleStatusFilterChange("Implemented")}
                  aria-pressed={statusFilter === "Implemented"}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${statusFilter === "Implemented" ? "bg-white text-green-700 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"}`}
                >
                  {t("Splnené", "Implemented")}
                </button>
                <button
                  onClick={() => handleStatusFilterChange("N/A")}
                  aria-pressed={statusFilter === "N/A"}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${statusFilter === "N/A" ? "bg-white text-slate-700 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"}`}
                >
                  N/A
                </button>
                <button
                  onClick={() => handleStatusFilterChange("triaged")}
                  aria-pressed={statusFilter === "triaged"}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${statusFilter === "triaged" ? "bg-white text-blue-700 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"}`}
                  title={t("Zobraziť kontroly vylúčené pomocou triage otázok", "Show controls excluded by triage")}
                >
                  {t("Triáž", "Triage")}
                </button>
                <button
                  onClick={() => handleStatusFilterChange("no_evidence")}
                  aria-pressed={statusFilter === "no_evidence"}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${statusFilter === "no_evidence" ? "bg-white text-purple-700 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"}`}
                  title={t("Zobraziť kontroly bez vyplneného dôkazu alebo poznámky", "Show controls without evidence or notes")}
                >
                  {t("Bez dôkazu", "Without evidence")} ({activeChapterRequirements.filter(r => r.status !== "N/A" && (!r.notes || r.notes.trim() === "")).length})
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                {t("Metóda overenia:", "Verification method:")}
                <select
                  value={verificationFilter}
                  onChange={event => {
                    const value = event.target.value;
                    if (!isVerificationMethodFilter(value)) {
                      console.error(`Invalid ASVS verification method filter: ${value}`);
                      return;
                    }
                    setVerificationFilter(value);
                    saveViewPreferences({ verificationFilter: value });
                  }}
                  className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700"
                >
                  <option value="all">{t("Všetky metódy", "All methods")}</option>
                  {verificationMethodOptions.map(method => <option key={method} value={method}>{method}</option>)}
                  <option value="none">{t("Bez uvedenej metódy", "No specified method")}</option>
                </select>
              </label>

              {/* Quick Batch Section Presets */}
              <div className="hidden xl:flex items-center gap-1.5 border-l border-slate-200 pl-3">
                <button
                  onClick={() => handleBatchMarkVisible("Implemented")}
                  className="ui-button inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-green-50 text-green-700 hover:bg-green-100 rounded border border-green-200 transition-colors cursor-pointer"
                  title={t("Označiť všetky zobrazené požiadavky ako Implemented", "Mark all visible requirements Implemented")}
                >
                  <ShieldCheck size={13} />
                  <span>{t("Schváliť zobrazené", "Approve visible")}</span>
                </button>
                <button
                  onClick={() => handleBatchMarkVisible("N/A")}
                  className="ui-button inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-slate-100 text-slate-600 hover:bg-slate-200 rounded border border-slate-200 transition-colors cursor-pointer"
                  title={t("Označiť všetky zobrazené požiadavky ako N/A", "Mark all visible requirements N/A")}
                >
                  <span>{t("Nastaviť N/A", "Set N/A")}</span>
                </button>
                <button
                  onClick={handleSelectAllInChapter}
                  className="ui-button inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-blue-50 text-blue-700 hover:bg-blue-100 rounded border border-blue-200 transition-colors cursor-pointer"
                  title={t("Označiť všetky zobrazené požiadavky pre hromadnú akciu", "Select all visible requirements for a bulk action")}
                >
                  <span>{t("Označiť zobrazené", "Select visible")} ({filteredRequirements.length})</span>
                </button>
              </div>
            </div>
          </div>

          {/* Dedicated High-Utility Bulk Actions Bar */}
          {selectedIds.size > 0 && (
            <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white px-5 py-2.5 flex items-center justify-between gap-3 shadow-md border-b border-blue-900 flex-wrap motion-safe:animate-in motion-safe:slide-in-from-top-1 motion-safe:duration-150">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs font-extrabold shadow-xs">
                  {selectedIds.size}
                </span>
                <span className="text-xs font-bold text-white tracking-tight">
                  {t(selectedIds.size === 1 ? "požiadavka označená" : selectedIds.size < 5 ? "požiadavky označené" : "požiadaviek označených", selectedIds.size === 1 ? "requirement selected" : "requirements selected")}
                  {selectedOutsideFiltersCount > 0 && t(` · ${selectedOutsideFiltersCount} mimo aktuálnych filtrov`, ` · ${selectedOutsideFiltersCount} outside current filters`)}
                </span>
                <span className="text-[11px] text-blue-300 hidden md:inline">• {t("Hromadná zmena:", "Bulk change:")}</span>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  onClick={() => handleBulkStatusDirect("Implemented")}
                  className="ui-button px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded shadow-xs transition-colors cursor-pointer flex items-center gap-1"
                  title={t("Nastaviť vybrané ako Implemented", "Set selection to Implemented")}
                >
                  <ShieldCheck size={13} />
                  <span>Implemented</span>
                </button>
                <button
                  onClick={() => handleBulkStatusDirect("Partial")}
                  className="ui-button px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold rounded shadow-xs transition-colors cursor-pointer"
                  title={t("Nastaviť vybrané ako Partial", "Set selection to Partial")}
                >
                  <span>Partial</span>
                </button>
                <button
                  onClick={() => handleBulkStatusDirect("Missing")}
                  className="ui-button px-2.5 py-1 bg-red-600 hover:bg-red-500 text-white text-xs font-semibold rounded shadow-xs transition-colors cursor-pointer"
                  title={t("Nastaviť vybrané ako Missing", "Set selection to Missing")}
                >
                  <span>Missing</span>
                </button>
                <button
                  onClick={() => openBulkNaModal(Array.from(selectedIds))}
                  className="ui-button px-2.5 py-1 bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold rounded shadow-xs transition-colors cursor-pointer"
                  title={t("Nastaviť vybrané ako N/A s odôvodnením", "Set selection to N/A with a reason")}
                >
                  <span>N/A...</span>
                </button>

                <div className="h-4 w-px bg-blue-800 mx-1 hidden sm:block"></div>

                <button
                  onClick={() => {
                    setBulkNoteError(null);
                    setIsBulkNoteModalOpen(true);
                  }}
                  className="ui-button px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded shadow-xs transition-colors cursor-pointer flex items-center gap-1"
                  title={t("Pripojiť spoločnú poznámku alebo dôkaz ku všetkým vybraným", "Append a shared note or evidence to the selection")}
                >
                  <FileText size={13} />
                  <span>{t("Doplniť dôkaz / poznámku", "Add evidence / note")}</span>
                </button>

                <button
                  onClick={() => setSelectedIds(new Set())}
                  className="p-1 text-slate-300 hover:text-white rounded hover:bg-slate-800 transition-colors ml-1 cursor-pointer"
                  title={t("Zrušiť výber", "Clear selection")}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
          )}
          {/* Export notification toast if active */}
          {exportNotice && (
            <div role="status" className="mx-4 mb-2 p-2 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-800 flex items-center gap-1.5">
              <Check size={14} className="text-emerald-600 shrink-0" />
              <span>{exportNotice}</span>
            </div>
          )}
          {exportError && <div role="alert" className="mx-4 mb-2 rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800">{exportError}</div>}
          {/* Data Table */}
          <div className="flex-1 overflow-auto relative custom-scrollbar">
            <div className="hidden xl:block">
            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold sticky top-0 z-10 shadow-xs">
                <tr>
                  <th className="px-3 py-2.5 border-b border-slate-100 w-10 text-center">
                    <input 
                      type="checkbox" 
                      aria-label={t("Označiť všetky zobrazené požiadavky", "Select all visible requirements")}
                      className="rounded border-slate-300 text-blue-600 cursor-pointer"
                      checked={filteredRequirements.length > 0 && filteredRequirements.every(requirement => selectedIds.has(requirement.id))}
                      onChange={toggleAll}
                    />
                  </th>
                  <th className="px-3 py-2.5 border-b border-slate-100 w-16">ID</th>
                  <th className="px-3 py-2.5 border-b border-slate-100 w-14 text-center">Level</th>
                  <th className="px-4 py-2.5 border-b border-slate-100 min-w-[340px] lg:min-w-[420px]">{t("Požiadavka", "Requirement")}</th>
                  <th className="px-3 py-2.5 border-b border-slate-100 min-w-[160px]">{t("Metódy overenia", "Verification methods")}</th>
                  <th className="px-3 py-2.5 border-b border-slate-100 w-40">{t("Stav (Status)", "Status")}</th>
                  <th className="px-3 py-2.5 border-b border-slate-100 w-52 hidden md:table-cell">{t("Poznámka / Dôkaz", "Note / Evidence")}</th>
                  <th className="px-3 py-2.5 border-b border-slate-100 w-24 text-center">{t("Akcie", "Actions")}</th>
                </tr>
              </thead>
              <tbody className="text-sm divide-y divide-slate-100">
                {filteredRequirements.map((req, index) => {
                  const isSelected = selectedIds.has(req.id);
                  const isExpanded = expandedRows.has(req.id);
                  const currentSection = asvsSections.find(s => s.id === req.sectionId);
                  
                  const previousReq = index > 0 ? filteredRequirements[index - 1] : null;
                  const showSectionHeader = !previousReq || previousReq.sectionId !== req.sectionId;

                  const getRowStyle = () => {
                    if (req.triageReason) return "bg-slate-50";
                    switch (req.status) {
                      case "Implemented": return "bg-green-50/20";
                      case "Partial": return "bg-orange-50/20";
                      case "Missing": return "bg-red-50/20";
                      case "N/A": return "bg-slate-50";
                      default: return "";
                    }
                  };

                  return (
                    <React.Fragment key={req.id}>
                      {showSectionHeader && (
                        <tr className="bg-slate-100/80 border-t border-b border-slate-200">
                          <td colSpan={8} className="px-6 py-2.5 font-bold text-xs text-slate-800">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-[11px] bg-blue-100 text-blue-800 px-2 py-0.5 rounded border border-blue-200">
                                  {req.sectionId}
                                </span>
                                <span>{currentSection?.name || req.sectionName || req.title}</span>
                              </div>
                              <span className="text-[11px] font-normal text-slate-500">
                                {reqs.filter(r => r.sectionId === req.sectionId).length} {t("požiadaviek", "requirements")}
                              </span>
                            </div>
                          </td>
                        </tr>
                      )}
                      <tr className={`${isSelected ? 'bg-blue-50/30' : 'hover:bg-slate-50/70'} transition-colors ${getRowStyle()}`}>
                        <td className="px-3 py-2.5 text-center">
                          <input 
                            type="checkbox" 
                            aria-label={t(`Označiť ${req.id}`, `Select ${req.id}`)}
                            className="rounded border-slate-300 text-blue-600 cursor-pointer"
                            checked={isSelected}
                            onChange={() => toggleSelection(req.id)}
                          />
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs font-semibold text-slate-700 whitespace-nowrap">
                          {req.id}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-center">
                          <span className={`px-2 py-0.5 rounded font-bold ${
                            req.level === 1 ? 'bg-slate-200 text-slate-700' :
                            req.level === 2 ? 'bg-blue-100 text-blue-800' :
                            'bg-purple-100 text-purple-800'
                          }`}>
                            L{req.level}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 min-w-[340px] lg:min-w-[420px]">
                          <div className="text-slate-800 text-xs leading-relaxed">{req.description}</div>
                          {req.triageReason && (
                            <div className="mt-1 flex items-start gap-1.5 text-[11px] text-blue-700 bg-blue-50/60 p-1.5 rounded border border-blue-100">
                              <Info size={13} className="shrink-0 mt-0.5" />
                              <span><strong>{t("Vylúčené technológiou:", "Excluded by technology:")}</strong> {formatTriageReason(req, language)}</span>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5"><VerificationMethods requirementId={req.id} /></td>
                        <td className="px-3 py-2.5">
                          <select 
                            aria-label={t(`Stav požiadavky ${req.id}`, `Status of requirement ${req.id}`)}
                            className={`w-full px-2 py-1.5 text-xs font-semibold rounded-md border appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer transition-colors ${
                              req.status === "Implemented" ? "bg-green-50 border-green-200 text-green-700" :
                              req.status === "Partial" ? "bg-orange-50 border-orange-200 text-orange-700" :
                              req.status === "Missing" ? "bg-red-50 border-red-200 text-red-700" :
                              req.status === "N/A" ? "bg-slate-100 border-slate-200 text-slate-600" :
                              "bg-white border-slate-200 text-slate-700 hover:border-slate-300"
                            }`}
                            value={req.status || ""}
                            onChange={(e) => handleRequirementStatusChange(req.id, e.target.value)}
                            disabled={!!req.triageReason}
                          >
                            <option value="" disabled>{t("Vyberte stav...", "Select status...")}</option>
                            <option value="Pending">{t("Na posúdenie", "Pending")}</option>
                            <option value="Implemented">Implemented</option>
                            <option value="Partial">Partial</option>
                            <option value="Missing">Missing</option>
                            <option value="N/A">Not Applicable</option>
                          </select>
                        </td>
                        <td className="px-3 py-2.5 hidden md:table-cell">
                          <input 
                            type="text" 
                            aria-label={t(`Poznámka alebo dôkaz pre ${req.id}`, `Note or evidence for ${req.id}`)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-400 bg-white placeholder:text-slate-300 disabled:bg-slate-50 disabled:text-slate-400"
                            placeholder={req.triageReason ? t("Vylúčené z analýzy", "Excluded from analysis") : t("Pridať referenciu, link, dôkaz...", "Add a reference, link or evidence...")}
                            value={req.notes || ""}
                            onChange={(e) => updateRequirementNote(req.id, e.target.value)}
                            disabled={!!req.triageReason}
                          />
                        </td>
                        <td className="px-3 py-2.5">
                          <button 
                            onClick={() => toggleRow(req.id)}
                            aria-expanded={isExpanded}
                            aria-controls={isExpanded ? `desktop-details-${req.id}` : undefined}
                            aria-label={isExpanded ? t(`Skryť detail požiadavky ${req.id}`, `Hide details for ${req.id}`) : t(`Zobraziť detail požiadavky ${req.id}`, `Show details for ${req.id}`)}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer w-full justify-center ${
                              isExpanded 
                                ? "bg-blue-100 text-blue-700" 
                                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                            }`}
                          >
                            {isExpanded ? (
                              <><ChevronUp size={14} /> {t("Skryť", "Hide")}</>
                            ) : (
                              <><ChevronDown size={14} /> Detail</>
                            )}
                          </button>
                        </td>
                      </tr>
                      
                      {/* Expanded Details Row */}
                      {isExpanded && (() => {
                        const guide = getVerificationGuide(req, language);
                        return (
                          <tr id={`desktop-details-${req.id}`} className="bg-slate-50/70 border-b border-slate-200 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
                            <td colSpan={8} className="px-0 py-0">
                              <div className="p-4 md:p-5 border-l-4 border-blue-500 mx-4 md:mx-6 my-3 bg-white shadow-xs rounded-r-lg border border-slate-200/80">
                                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                                  <div className="lg:col-span-2 space-y-4">
                                    {/* Metodika overenia */}
                                    <div>
                                      <div className="flex items-center justify-between mb-2">
                                        <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                                          <ShieldCheck size={14} className="text-blue-600" />
                                          {t("Metodika overenia kontroly", "Control verification guidance")} ({req.id})
                                        </h4>
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                          {t("Orientačná pomôcka", "Illustrative guidance")}
                                        </span>
                                      </div>
                                      <div className="mb-2"><VerificationMethods requirementId={req.id} /></div>

                                      <div className="bg-blue-50/40 rounded-lg p-3.5 border border-blue-100 text-xs space-y-3">
                                        {/* Kľúčová otázka */}
                                        <div>
                                          <span className="text-[10px] font-bold text-blue-800 uppercase tracking-wider block mb-1">
                                            {t("Kľúčová otázka auditu:", "Key audit question:")}
                                          </span>
                                          <p className="font-semibold text-slate-800 text-xs leading-relaxed">
                                            {guide.keyQuestion}
                                          </p>
                                        </div>

                                        {/* Čo skontrolovať */}
                                        {guide.whatToInspect && guide.whatToInspect.length > 0 && (
                                          <div>
                                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                                              {t("Čo skontrolovať v kóde / konfigurácii:", "What to inspect in code / configuration:")}
                                            </span>
                                            <ul className="list-disc list-inside space-y-1 text-slate-700 text-xs">
                                              {guide.whatToInspect.map((item, idx) => (
                                                <li key={idx} className="leading-relaxed">
                                                  {item}
                                                </li>
                                              ))}
                                            </ul>
                                          </div>
                                        )}

                                        {/* Príklad testu & Očakávaný dôkaz */}
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-blue-100">
                                          <div>
                                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-0.5">
                                              {t("Testovací postup:", "Test procedure:")}
                                            </span>
                                            <p className="text-slate-600 text-[11px] leading-relaxed">
                                              {guide.exampleTest}
                                            </p>
                                          </div>
                                          <div>
                                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-0.5">
                                              {t("Očakávaný dôkaz (Evidence):", "Expected evidence:")}
                                            </span>
                                            <p className="text-slate-600 text-[11px] leading-relaxed">
                                              {guide.expectedEvidence}
                                            </p>
                                          </div>
                                        </div>

                                        {guide.owaspReference && (
                                          <div className="text-[11px] text-slate-500 pt-1 border-t border-blue-100 flex items-center gap-1">
                                            <span className="font-semibold">{t("OWASP referencia:", "OWASP reference:")}</span>
                                            <span>{guide.owaspReference}</span>
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    {/* Poznámka audítora na mobile */}
                                    <div className="md:hidden">
                                      <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">{t("Poznámka audítora", "Auditor note")}</h4>
                                      <textarea 
                                        aria-label={t(`Poznámka audítora pre ${req.id}`, `Auditor note for ${req.id}`)}
                                        className="w-full p-2.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-400 min-h-[80px] resize-y"
                                        placeholder={t("Zadajte detaily zistenia, kroky k reprodukcii, alebo referenciu na zdrojový kód...", "Enter finding details, reproduction steps or a source code reference...")}
                                        value={req.notes || ""}
                                        onChange={(e) => updateRequirementNote(req.id, e.target.value)}
                                        disabled={!!req.triageReason}
                                      />
                                    </div>
                                  </div>

                                  {/* Pravý stĺpec: Prepojenie na komponenty */}
                                  <div className="space-y-4 border-t lg:border-t-0 lg:border-l border-slate-200 lg:pl-5 pt-3 lg:pt-0">
                                    <div>
                                      <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                                        <Layers size={14} className="text-slate-500" />
                                        {t("Prepojenie na komponenty", "Component traceability")}
                                      </h4>
                                      <p className="text-[11px] text-slate-500 mb-2">
                                        {t("Priraďte kontrolu ku komponentom architektúry:", "Link the control to architecture components:")}
                                      </p>
                                      <div className="space-y-1.5">
                                        {traceComponentsError && <p role="alert" className="text-xs text-red-700">{t("Komponenty DFD sa nepodarilo načítať.", "Could not load DFD components.")}</p>}
                                        {!traceComponentsError && traceComponents.length === 0 && <p className="text-xs text-slate-600">{t("V modeli zatiaľ nie sú uložené komponenty.", "No components are saved in the model yet.")}</p>}
                                        {traceComponents.map(comp => {
                                          const isLinked = isComponentLinked(req, comp.id);
                                          return (
                                            <React.Fragment key={comp.id}>
                                              <button
                                                type="button"
                                                onClick={() => toggleRequirementTraceability(req.id, comp.id, TRACE_COLOR)}
                                                aria-pressed={isLinked}
                                                className={`flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs transition-all border cursor-pointer w-full ${
                                                  isLinked
                                                    ? "bg-blue-50 border-blue-200 text-blue-700 font-medium shadow-2xs"
                                                    : "bg-slate-50 border-slate-200/80 text-slate-600 hover:bg-slate-100"
                                                }`}
                                              >
                                                <span className="truncate">{comp.name}</span>
                                                <div className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ml-1.5 ${
                                                  isLinked ? "border-blue-500 bg-blue-500 text-white" : "border-slate-300 bg-white"
                                                }`}>
                                                  {isLinked && <Check size={11} strokeWidth={3} />}
                                                </div>
                                              </button>
                                              {isLinked && (
                                                <Link
                                                  to={`/analysis/${analysisId}/architecture?component=${encodeURIComponent(comp.id)}`}
                                                  className="block px-2 py-0.5 text-right text-[10px] font-semibold text-blue-700 hover:underline"
                                                >
                                                  {t("Otvoriť komponent v DFD →", "Open component in DFD →")}
                                                </Link>
                                              )}
                                            </React.Fragment>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        );
                      })()}
                    </React.Fragment>
                  );
                })}
                {filteredRequirements.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-6 py-10 text-center text-slate-500 text-sm">
                      {t(`Nenašli sa žiadne požiadavky zodpovedajúce filtru alebo hľadanému výrazu "${searchQuery}"`, `No requirements match the filter or search term "${searchQuery}"`)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>

            <div className="xl:hidden divide-y divide-slate-200">
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-600">
                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    aria-label={t("Označiť všetky zobrazené požiadavky", "Select all visible requirements")}
                    className="rounded border-slate-300 text-blue-600"
                    checked={filteredRequirements.length > 0 && filteredRequirements.every(requirement => selectedIds.has(requirement.id))}
                    onChange={toggleAll}
                  />
                  {t("Označi všetky zobrazené", "Select all visible")}
                </label>
                <span>{filteredRequirements.length} {t("požiadaviek", "requirements")}</span>
              </div>
              {filteredRequirements.map((req, index) => {
                const isSelected = selectedIds.has(req.id);
                const isExpanded = expandedRows.has(req.id);
                const showSectionHeader = index === 0 || filteredRequirements[index - 1].sectionId !== req.sectionId;
                const guide = isExpanded ? getVerificationGuide(req, language) : null;

                return (
                  <React.Fragment key={req.id}>
                    {showSectionHeader && (
                      <div className="bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700">
                        <span className="mr-2 rounded border border-blue-200 bg-blue-100 px-1.5 py-0.5 font-mono text-blue-800">{req.sectionId}</span>
                        {asvsSections.find(section => section.id === req.sectionId)?.name || req.sectionName || req.title}
                      </div>
                    )}
                    <article className={`p-4 ${isSelected ? "bg-blue-50/50" : req.triageReason || req.status === "N/A" ? "bg-slate-50" : "bg-white"}`}>
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          aria-label={t(`Označi ${req.id}`, `Select ${req.id}`)}
                          className="mt-1 rounded border-slate-300 text-blue-600"
                          checked={isSelected}
                          onChange={() => toggleSelection(req.id)}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-slate-800">{req.id}</span>
                            <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                              req.level === 1 ? "bg-slate-200 text-slate-700" :
                              req.level === 2 ? "bg-blue-100 text-blue-800" :
                              "bg-purple-100 text-purple-800"
                            }`}>L{req.level}</span>
                          </div>
                          <p className="mt-2 text-sm leading-relaxed text-slate-800">{req.description}</p>
                          <div className="mt-2"><VerificationMethods requirementId={req.id} /></div>
                          {req.triageReason && (
                            <p className="mt-2 rounded border border-blue-100 bg-blue-50 p-2 text-xs text-blue-800">
                              <strong>{t("Vylúčené technológiou:", "Excluded by technology:")}</strong> {formatTriageReason(req, language)}
                            </p>
                          )}
                          <label className="mt-3 block text-[10px] font-bold uppercase tracking-wide text-slate-500" htmlFor={`mobile-status-${req.id}`}>{t("Stav", "Status")}</label>
                          <select
                            id={`mobile-status-${req.id}`}
                            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
                            value={req.status || ""}
                            onChange={event => handleRequirementStatusChange(req.id, event.target.value)}
                            disabled={!!req.triageReason}
                          >
                            <option value="" disabled>{t("Vyberte stav...", "Select status...")}</option>
                            <option value="Pending">{t("Na posúdenie", "Pending")}</option>
                            <option value="Implemented">Implemented</option>
                            <option value="Partial">Partial</option>
                            <option value="Missing">Missing</option>
                            <option value="N/A">Not Applicable</option>
                          </select>
                          <label className="mt-3 block text-[10px] font-bold uppercase tracking-wide text-slate-500" htmlFor={`mobile-notes-${req.id}`}>{t("Poznámka / dôkaz", "Note / evidence")}</label>
                          <input
                            id={`mobile-notes-${req.id}`}
                            type="text"
                            className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                            placeholder={req.triageReason ? t("Vylúčené z analýzy", "Excluded from analysis") : t("Pridať referenciu, link alebo dôkaz", "Add a reference, link or evidence")}
                            value={req.notes || ""}
                            onChange={event => updateRequirementNote(req.id, event.target.value)}
                            disabled={!!req.triageReason}
                          />
                          <button
                            type="button"
                            onClick={() => toggleRow(req.id)}
                            aria-expanded={isExpanded}
                            aria-controls={isExpanded ? `mobile-details-${req.id}` : undefined}
                            className="mt-3 flex w-full items-center justify-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
                          >
                            {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                            {isExpanded ? t("Skryť metodiku", "Hide guidance") : t("Zobraziť metodiku", "Show guidance")}
                          </button>
                          {guide && (
                            <div id={`mobile-details-${req.id}`} className="mt-3 space-y-3 rounded-lg border border-blue-100 bg-blue-50/50 p-3 text-xs">
                              <VerificationMethods requirementId={req.id} />
                              <div>
                                <p className="font-semibold text-slate-700">{t("Kľúčová otázka", "Key question")}</p>
                                <p className="mt-1 text-slate-600">{guide.keyQuestion}</p>
                              </div>
                              <div>
                                <p className="font-semibold text-slate-700">{t("Čo overiť", "What to inspect")}</p>
                                <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-600">
                                  {guide.whatToInspect.map(item => <li key={item}>{item}</li>)}
                                </ul>
                              </div>
                              <div>
                                <p className="font-semibold text-slate-700">{t("Očakávaný dôkaz", "Expected evidence")}</p>
                                <p className="mt-1 text-slate-600">{guide.expectedEvidence}</p>
                              </div>
                              <div>
                                <p className="mb-1 font-semibold text-slate-700">{t("Súvisiace komponenty", "Related components")}</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                  {traceComponentsError && <p role="alert" className="text-xs text-red-700">{t("Komponenty DFD sa nepodarilo načítať.", "Could not load DFD components.")}</p>}
                                  {!traceComponentsError && traceComponents.length === 0 && <p className="text-xs text-slate-600">{t("V modeli zatiaľ nie sú uložené komponenty.", "No components are saved in the model yet.")}</p>}
                                  {traceComponents.map(component => {
                                    const isLinked = isComponentLinked(req, component.id);
                                    return (
                                      <button
                                        key={component.id}
                                        type="button"
                                        onClick={() => toggleRequirementTraceability(req.id, component.id, TRACE_COLOR)}
                                        aria-pressed={isLinked}
                                        className={`flex items-center justify-between rounded border px-2 py-2 text-left ${isLinked ? "border-blue-300 bg-blue-100 text-blue-800" : "border-slate-200 bg-white text-slate-600"}`}
                                      >
                                        <span>{component.name}</span>
                                        {isLinked && <Check size={13} />}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  </React.Fragment>
                );
              })}
              {filteredRequirements.length === 0 && (
                <p className="px-4 py-10 text-center text-sm text-slate-500">
                  {t("Nenašli sa žiadne požiadavky pre aktuálne filtre.", "No requirements match the current filters.")}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Modal: Bulk Note / Evidence */}
      {isBulkNoteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div
            ref={bulkNoteDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-note-title"
            tabIndex={-1}
            className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-md p-6"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <FileText size={18} className="text-blue-600" />
                <h3 id="bulk-note-title" className="font-bold text-slate-800 text-sm">{t("Hromadná poznámka / Dôkaz", "Bulk note / Evidence")}</h3>
              </div>
              <button 
                type="button"
                onClick={() => setIsBulkNoteModalOpen(false)} 
                aria-label={t("Zavrieť hromadnú poznámku", "Close bulk note")}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-slate-500 mb-3">
              {t(`Zadaný text bude pripojený ako implementačná poznámka ku všetkým ${selectedIds.size} vybraným kontrolám.`, `The text will be appended as an implementation note to all ${selectedIds.size} selected controls.`)}
              {selectedOutsideFiltersCount > 0 && t(` Výber zahŕňa aj ${selectedOutsideFiltersCount} kontrol mimo aktuálnych filtrov.`, ` The selection includes ${selectedOutsideFiltersCount} controls outside the current filters.`)}
            </p>

            <form onSubmit={handleApplyBulkNote} className="space-y-3">
              <div>
                <textarea
                  required
                  rows={4}
                  value={bulkNoteText}
                  onChange={e => {
                    setBulkNoteText(e.target.value);
                    setBulkNoteError(null);
                  }}
                  aria-invalid={!!bulkNoteError}
                  aria-describedby={bulkNoteError ? "bulk-note-error" : undefined}
                  placeholder={t("napr. Overené statickou analýzou SonarQube a penetračným testom v2.4 (Odkaz na JIRA-4291).", "e.g. Verified with SonarQube static analysis and penetration test v2.4 (JIRA-4291).")}
                  className="w-full p-2.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none"
                  autoFocus
                />
                {bulkNoteError && <p id="bulk-note-error" role="alert" className="mt-1 text-xs text-red-700">{bulkNoteError}</p>}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsBulkNoteModalOpen(false)}
                  className="px-3 py-1.5 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold hover:bg-slate-50"
                >
                  {t("Zrušiť", "Cancel")}
                </button>
                <button
                  type="submit"
                  className="ui-button px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs"
                >
                  {t(`Uložiť pre ${selectedIds.size} kontrol`, `Save for ${selectedIds.size} controls`)}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Bulk N/A Reason */}
      {isBulkNaModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div
            ref={bulkNaDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-na-title"
            tabIndex={-1}
            className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-md p-6"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Ban size={18} className="text-slate-600" />
                <h3 id="bulk-na-title" className="font-bold text-slate-800 text-sm">{t("Hromadné označenie N/A (Nepotrebné)", "Bulk mark N/A (Not Applicable)")}</h3>
              </div>
              <button 
                type="button"
                onClick={() => setIsBulkNaModalOpen(false)} 
                aria-label={t("Zavrieť hromadné označenie N/A", "Close bulk N/A dialog")}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-slate-500 mb-3">
              {t(`Všetkých ${bulkNaTargetIds.length} vybraných požiadaviek bude označených ako N/A (Not Applicable / Mimo rozsah). Zadajte odôvodnenie pre audit:`, `All ${bulkNaTargetIds.length} selected requirements will be marked N/A (Not Applicable / Out of scope). Enter a reason for the audit:`)}
              {bulkNaOutsideFiltersCount > 0 && t(` Výber zahŕňa aj ${bulkNaOutsideFiltersCount} kontrol mimo aktuálnych filtrov.`, ` The selection includes ${bulkNaOutsideFiltersCount} controls outside the current filters.`)}
            </p>

            <form onSubmit={handleApplyBulkNa} className="space-y-3">
              <div>
                <input
                  type="text"
                  required
                  aria-label={t("Odôvodnenie označenia N/A", "Reason for marking N/A")}
                  aria-invalid={!!bulkNaReasonError}
                  aria-describedby={bulkNaReasonError ? "bulk-na-reason-error" : undefined}
                  value={bulkNaReason}
                  onChange={e => {
                    setBulkNaReason(e.target.value);
                    setBulkNaReasonError(null);
                  }}
                  placeholder={t("napr. Systém nepoužíva hardvérové kryptografické moduly (HSM)", "e.g. The system does not use hardware security modules (HSM)")}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                  autoFocus
                />
                {bulkNaReasonError && <p id="bulk-na-reason-error" role="alert" className="mt-1 text-xs text-red-700">{bulkNaReasonError}</p>}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsBulkNaModalOpen(false)}
                  className="px-3 py-1.5 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold hover:bg-slate-50"
                >
                  {t("Zrušiť", "Cancel")}
                </button>
                <button
                  type="submit"
                  className="ui-button px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs"
                >
                  {t(`Označiť ${bulkNaTargetIds.length} ako N/A`, `Mark ${bulkNaTargetIds.length} as N/A`)}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
