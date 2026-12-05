/**
 * Backup & Restore Utility
 * Handles full JSON export and restore for security analyses, architecture models,
 * ASVS requirement statuses, triage answers, audit logs, and version snapshots.
 * 
 * @module backupRestore
 */
import FileSaver from "file-saver";
import { reportText, type ReportLanguage } from "./reportLanguage";
import { isFinding, type Finding } from "./findings";
import { getInitialThreatsForAnalysis } from "./threatModel";

export interface ProjectBackupData {
  version: "1.0" | "1.1" | "1.2";
  exportedAt: string;
  project: Record<string, unknown>;
  asvsReqs?: unknown[];
  auditLogs?: unknown[];
  triageAnswers?: Record<string, boolean>;
  categorizationAnswers?: Record<string, string>;
  context?: Record<string, unknown>;
  targetLevel?: number | "all";
  architecture?: Record<string, unknown>;
  threats?: unknown[];
  findings?: Finding[];
  workspace?: {
    legacyAsvsReqs: unknown[] | null;
    activeReqId: string | null;
    viewPreferences: Record<string, unknown> | null;
    panelLocked: string | null;
    asvsPhase: string | null;
  };
}

export interface FullBackupArchive {
  backupFormatVersion: "1.0" | "1.1" | "1.2";
  type: "atap_full_backup";
  exportedAt: string;
  projectsCount: number;
  projects: ProjectBackupData[];
  settings?: Record<string, string | null>;
}

function readStoredJson(key: string): unknown {
  const raw = localStorage.getItem(key);
  if (raw === null) return undefined;
  const value: unknown = JSON.parse(raw);
  if (value === null) throw new Error(`Invalid stored data: ${key}`);
  return value;
}

/**
 * Collects all data for a single project into a structured JSON backup object.
 */
export function getProjectBackupObject(analysisId: string): ProjectBackupData | null {
  try {
    const rawAnalyses = localStorage.getItem("atap_analyses");
    if (!rawAnalyses) return null;
    const analyses = JSON.parse(rawAnalyses);
    const project = analyses.find((a: any) => a.id === analysisId);
    if (!project) return null;

    const asvsReqs = readStoredJson(`atap_asvs_v5_${analysisId}`);
    const auditLogs = readStoredJson(`atap_logs_v5_${analysisId}`);
    const triageAnswers = readStoredJson(`atap_triage_v5_${analysisId}`);
    const rawCategorization = localStorage.getItem(`atap_project_categorization_${analysisId}`);
    let categorizationAnswers: Record<string, string> | undefined;
    if (rawCategorization !== null) {
      const parsed: unknown = JSON.parse(rawCategorization);
      if (!isValidCategorizationAnswers(parsed)) {
        throw new Error("Stored categorization answers have an invalid format.");
      }
      categorizationAnswers = parsed;
    }
    const context = readStoredJson(`atap_context_${analysisId}`);
    const targetLevel = localStorage.getItem(`atap_asvs_target_level_${analysisId}`);
    const architecture = readStoredJson(`atap_architecture_${analysisId}`);
    const storedThreats = readStoredJson(`atap_threats_${analysisId}`);
    const threats = storedThreats === undefined && analysisId === "1" ? getInitialThreatsForAnalysis(analysisId) : storedThreats;
    const legacyAsvs = readStoredJson(`atap_asvs_${analysisId}`);
    const viewPreferences = readStoredJson(`atap_asvs_view_v1_${analysisId}`);
    const rawFindings = localStorage.getItem(`atap_findings_${analysisId}`);
    const findings: unknown = rawFindings === null ? [] : JSON.parse(rawFindings);
    if (!isValidFindings(findings) || containsUnsafeKeys(findings)) {
      throw new Error("Stored findings have an invalid or unsafe format.");
    }

    const backup: ProjectBackupData = {
      version: "1.2",
      exportedAt: new Date().toISOString(),
      project,
      asvsReqs: asvsReqs as ProjectBackupData["asvsReqs"],
      auditLogs: auditLogs as ProjectBackupData["auditLogs"],
      triageAnswers: triageAnswers as ProjectBackupData["triageAnswers"],
      categorizationAnswers,
      context: context as ProjectBackupData["context"],
      targetLevel: targetLevel === null ? undefined : (targetLevel === "all" || targetLevel === '"all"' ? "all" : Number(targetLevel)),
      architecture: architecture as ProjectBackupData["architecture"],
      threats: threats as ProjectBackupData["threats"],
      findings,
      workspace: {
        legacyAsvsReqs: (legacyAsvs ?? null) as unknown[] | null,
        activeReqId: localStorage.getItem(`atap_active_req_v5_${analysisId}`),
        viewPreferences: (viewPreferences ?? null) as Record<string, unknown> | null,
        panelLocked: localStorage.getItem(`atap_analysis_panel_locked_${analysisId}`),
        asvsPhase: localStorage.getItem(`atap_asvs_phase_${analysisId}`),
      },
    };
    if (validateBackup(JSON.stringify(backup), "en")) throw new Error("Stored project data cannot be safely backed up.");
    return backup;
  } catch (err) {
    console.error("Failed to build project backup object:", err);
    return null;
  }
}

/**
 * Downloads a backup of a single project as a .json file.
 */
export function exportSingleProjectBackup(analysisId: string): boolean {
  const backup = getProjectBackupObject(analysisId);
  if (!backup) return false;

  const projectName = typeof backup.project.name === "string" ? backup.project.name : "project";
  const sanitizedName = projectName
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_");
  const version = typeof backup.project.currentVersion === "string" ? backup.project.currentVersion.replace(/[^a-zA-Z0-9_.-]/g, "_") : "1.0";
  const fileName = `AVERT_backup_${sanitizedName}_v${version}_${new Date().toISOString().split("T")[0]}.json`;

  const json = JSON.stringify(backup, null, 2);
  if (new Blob([json]).size > MAX_BACKUP_SIZE) return false;
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  FileSaver.saveAs(blob, fileName);
  return true;
}

/**
 * Collects all projects in local storage and downloads a full archive JSON file.
 */
export function exportAllProjectsBackup(): boolean {
  try {
    const rawAnalyses = localStorage.getItem("atap_analyses");
    const analyses = rawAnalyses === null ? [] : JSON.parse(rawAnalyses);
    if (!Array.isArray(analyses)) return false;

    const projectBackups: ProjectBackupData[] = [];
    for (const a of analyses) {
      const projBackup = getProjectBackupObject(a.id);
      if (!projBackup) return false;
      projectBackups.push(projBackup);
    }

    const archive: FullBackupArchive = {
      backupFormatVersion: "1.2",
      type: "atap_full_backup",
      exportedAt: new Date().toISOString(),
      projectsCount: projectBackups.length,
      projects: projectBackups,
      settings: Object.fromEntries(GLOBAL_STORAGE_KEYS.map(key => [key, localStorage.getItem(key)])),
    };

    const fileName = `AVERT_full_backup_${projectBackups.length}_projects_${new Date().toISOString().split("T")[0]}.json`;
    const json = JSON.stringify(archive, null, 2);
    if (new Blob([json]).size > MAX_BACKUP_SIZE || validateBackup(json, "en")) return false;
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    FileSaver.saveAs(blob, fileName);
    return true;
  } catch (err) {
    console.error("Failed to export all projects:", err);
    return false;
  }
}

export interface RestoreResult {
  success: boolean;
  importedCount: number;
  projectNames: string[];
  error?: string;
}

export const MAX_BACKUP_SIZE = 25 * 1024 * 1024;
const MAX_PROJECTS_PER_BACKUP = 100;
const MAX_FINDINGS_PER_PROJECT = 10000;
const GLOBAL_STORAGE_KEYS = [
  "atap_ui_language", "atap_local_profile_name", "atap_sidebar_locked",
  "atap_threats_summary_expanded", "atap_workspace_schema",
  "atap_avert_demo_projects_installed_v1", "atap_last_backup_time",
] as const;
const PROJECT_STORAGE_SUFFIXES = [
  "asvs_v5",
  "logs_v5",
  "triage_v5",
  "context",
  "asvs_target_level",
  "architecture",
  "threats",
] as const;
const COMPLETE_PROJECT_STORAGE_SUFFIXES = [
  ...PROJECT_STORAGE_SUFFIXES, "project_categorization", "findings", "asvs",
  "active_req_v5", "asvs_view_v1", "analysis_panel_locked", "asvs_phase",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function containsUnsafeKeys(value: unknown, depth = 0): boolean {
  if (depth > 50) return true;
  if (Array.isArray(value)) return value.some(item => containsUnsafeKeys(item, depth + 1));
  if (!isRecord(value)) return false;

  return Object.entries(value).some(([key, child]) =>
    key === "__proto__" || key === "constructor" || key === "prototype" ||
    containsUnsafeKeys(child, depth + 1)
  );
}

function isRecordArray(value: unknown, maxLength: number): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.length <= maxLength && value.every(isRecord);
}

function isValidFindings(value: unknown): value is Finding[] {
  return Array.isArray(value) && value.length <= MAX_FINDINGS_PER_PROJECT && value.every(isFinding);
}

function isValidCategorizationAnswers(value: unknown): value is Record<string, string> {
  return isRecord(value) && !containsUnsafeKeys(value) &&
    Object.keys(value).length <= 1000 && Object.values(value).every(answer => typeof answer === "string");
}

function validSnapshotPayloads(versions: unknown): boolean {
  if (versions === undefined) return true;
  if (!isRecordArray(versions, 10000)) return false;
  const jsonKeys = new Set(["asvsReqs", "legacyAsvsReqs", "triageAnswers", "context", "architecture", "threats", "categorization", "findings", "logs", "viewPreferences"]);
  for (const snapshot of versions) {
    if (snapshot.workspace === undefined) continue;
    if (!isRecord(snapshot.workspace) || !isRecord(snapshot.workspace.values)) return false;
    for (const [key, raw] of Object.entries(snapshot.workspace.values)) {
      if (raw !== null && typeof raw !== "string") return false;
      if (raw !== null && jsonKeys.has(key)) {
        try {
          if (containsUnsafeKeys(JSON.parse(raw as string))) return false;
        } catch {
          return false;
        }
      }
    }
  }
  return true;
}

function isSupportedVersion(value: unknown): value is "1.0" | "1.1" | "1.2" {
  return value === "1.0" || value === "1.1" || value === "1.2";
}

function getBackupItems(parsed: unknown, language: ReportLanguage): { items: ProjectBackupData[]; settings?: Record<string, string | null> } | { error: string } {
  const t = (sk: string, en: string) => reportText(language, sk, en);
  if (!isRecord(parsed) || containsUnsafeKeys(parsed)) {
    return { error: t("Záloha obsahuje neplatnú alebo nebezpečnú štruktúru.", "The backup contains an invalid or unsafe structure.") };
  }

  let candidates: unknown[];
  if (parsed.type === "atap_full_backup" && isSupportedVersion(parsed.backupFormatVersion) && Array.isArray(parsed.projects)) {
    candidates = parsed.projects;
  } else if (parsed.type !== "atap_full_backup" && isSupportedVersion(parsed.version) && isRecord(parsed.project)) {
    candidates = [parsed];
  } else {
    return { error: t("Neplatný formát zálohy. Súbor neobsahuje platnú štruktúru projektu AVERT alebo staršej verzie ATAP.", "Invalid backup format. The file does not contain a valid AVERT or legacy ATAP project structure.") };
  }

  if ((candidates.length === 0 && !(parsed.type === "atap_full_backup" && parsed.backupFormatVersion === "1.2")) || candidates.length > MAX_PROJECTS_PER_BACKUP) {
    return { error: t(`Záloha musí obsahovať 1 až ${MAX_PROJECTS_PER_BACKUP} projektov.`, `The backup must contain 1 to ${MAX_PROJECTS_PER_BACKUP} projects.`) };
  }

  const items: ProjectBackupData[] = [];
  const projectIds = new Set<string>();
  for (const candidate of candidates) {
    if (!isRecord(candidate) || !isSupportedVersion(candidate.version) || !isRecord(candidate.project)) {
      return { error: t("Záloha obsahuje projekt v nepodporovanom formáte.", "The backup contains a project in an unsupported format.") };
    }

    const project = candidate.project;
    if (
      typeof project.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(project.id) ||
      typeof project.name !== "string" ||
      project.name.trim().length === 0 ||
      project.name.trim().length > 150
    ) {
      return { error: t("Projekt v zálohe nemá platný identifikátor alebo názov.", "A project in the backup has an invalid ID or name.") };
    }
    if (projectIds.has(project.id)) {
      return { error: t("Záloha obsahuje opakované ID projektu.", "The backup contains duplicate project IDs.") };
    }
    projectIds.add(project.id);
    if (!validSnapshotPayloads(project.versions)) {
      return { error: t("História verzií má neplatný formát.", "The version history has an invalid format.") };
    }

    if ((candidate.version !== "1.0" || candidate.findings !== undefined) && !isValidFindings(candidate.findings)) {
      return { error: t("Zistenia v zálohe majú neplatný formát.", "The findings in the backup have an invalid format.") };
    }

    if (candidate.asvsReqs !== undefined && !isRecordArray(candidate.asvsReqs, 5000)) {
      return { error: t("ASVS požiadavky v zálohe majú neplatný formát.", "ASVS requirements in the backup have an invalid format.") };
    }
    if (candidate.auditLogs !== undefined && !isRecordArray(candidate.auditLogs, 50000)) {
      return { error: t("Audit log v zálohe má neplatný formát.", "The audit log in the backup has an invalid format.") };
    }
    if (
      candidate.triageAnswers !== undefined &&
      (!isRecord(candidate.triageAnswers) || Object.values(candidate.triageAnswers).some(value => typeof value !== "boolean"))
    ) {
      return { error: t("Triage odpovede v zálohe majú neplatný formát.", "Triage answers in the backup have an invalid format.") };
    }
    if (candidate.categorizationAnswers !== undefined && !isValidCategorizationAnswers(candidate.categorizationAnswers)) {
      return { error: t("Odpovede kategorizácie v zálohe majú neplatný formát.", "Categorization answers in the backup have an invalid format.") };
    }
    if (candidate.context !== undefined && !isRecord(candidate.context)) {
      return { error: t("Kontext projektu v zálohe má neplatný formát.", "Project context in the backup has an invalid format.") };
    }
    if (
      candidate.targetLevel !== undefined &&
      candidate.targetLevel !== "all" &&
      !(typeof candidate.targetLevel === "number" && [1, 2, 3].includes(candidate.targetLevel))
    ) {
      return { error: t("Cieľová ASVS úroveň v zálohe je neplatná.", "The target ASVS level in the backup is invalid.") };
    }
    if (
      candidate.architecture !== undefined &&
      (!isRecord(candidate.architecture) ||
        (candidate.architecture.components !== undefined && !isRecordArray(candidate.architecture.components, 5000)) ||
        (candidate.architecture.flows !== undefined && !isRecordArray(candidate.architecture.flows, 10000)))
    ) {
      return { error: t("Architektúra v zálohe má neplatný formát.", "Architecture in the backup has an invalid format.") };
    }
    if (candidate.threats !== undefined && !isRecordArray(candidate.threats, 10000)) {
      return { error: t("Register hrozieb v zálohe má neplatný formát.", "The threat register in the backup has an invalid format.") };
    }
    if (candidate.version === "1.2") {
      const workspace = candidate.workspace;
      if (!isRecord(workspace) ||
        !(workspace.legacyAsvsReqs === null || isRecordArray(workspace.legacyAsvsReqs, 5000)) ||
        !(workspace.activeReqId === null || (typeof workspace.activeReqId === "string" && workspace.activeReqId.length <= 1000)) ||
        !(workspace.viewPreferences === null || isRecord(workspace.viewPreferences)) ||
        !(workspace.panelLocked === null || workspace.panelLocked === "true" || workspace.panelLocked === "false") ||
        !(workspace.asvsPhase === null || workspace.asvsPhase === "initial" || workspace.asvsPhase === "targeted" || workspace.asvsPhase === "deep")) {
        return { error: t("Nastavenia pracovného priestoru sú neplatné.", "The project workspace settings are invalid.") };
      }
    }

    items.push(candidate as unknown as ProjectBackupData);
  }

  let settings: Record<string, string | null> | undefined;
  if (parsed.type === "atap_full_backup" && parsed.backupFormatVersion === "1.2") {
    if (!isRecord(parsed.settings) ||
      Object.keys(parsed.settings).some(key => !GLOBAL_STORAGE_KEYS.includes(key as typeof GLOBAL_STORAGE_KEYS[number])) ||
      GLOBAL_STORAGE_KEYS.some(key => !Object.hasOwn(parsed.settings as object, key) ||
        !validGlobalSetting(key, (parsed.settings as Record<string, unknown>)[key]))) {
      return { error: t("Globálne nastavenia v zálohe sú neplatné.", "The global settings in the backup are invalid.") };
    }
    settings = parsed.settings as Record<string, string | null>;
  }
  return { items, settings };
}

function validGlobalSetting(key: typeof GLOBAL_STORAGE_KEYS[number], value: unknown): boolean {
  if (value === null) return true;
  if (typeof value !== "string" || value.length > 1000) return false;
  if (key === "atap_ui_language") return value === "sk" || value === "en";
  if (key === "atap_sidebar_locked" || key === "atap_threats_summary_expanded") return value === "true" || value === "false";
  if (key === "atap_avert_demo_projects_installed_v1") return value === "1";
  if (key === "atap_workspace_schema") return value === "1.1";
  return true;
}

function parseBackup(jsonString: string, language: ReportLanguage): { items: ProjectBackupData[]; settings?: Record<string, string | null> } | { error: string } {
  if (!jsonString || jsonString.length > MAX_BACKUP_SIZE || new Blob([jsonString]).size > MAX_BACKUP_SIZE) {
    return { error: reportText(language, "Súbor zálohy je prázdny alebo presahuje maximálnu povolenú veľkosť (25 MB).", "The backup is empty or exceeds the maximum permitted size (25 MB).") };
  }

  try {
    return getBackupItems(JSON.parse(jsonString) as unknown, language);
  } catch {
    return { error: reportText(language, "Súbor zálohy neobsahuje platný JSON.", "The backup does not contain valid JSON.") };
  }
}

export function validateBackup(jsonString: string, language: ReportLanguage = "sk"): string | null {
  const parsed = parseBackup(jsonString, language);
  return "error" in parsed ? parsed.error : null;
}

/**
 * Validates and restores backup JSON into localStorage.
 * Supports both single project backup and full archive.
 * @param jsonString Raw JSON string from uploaded file
 * @param mode 'new_id' (creates fresh clone ID) or 'overwrite' (replaces if matching ID exists)
 */
export function restoreBackup(jsonString: string, mode: 'new_id' | 'overwrite' = 'new_id', language: ReportLanguage = "sk"): RestoreResult {
  const t = (sk: string, en: string) => reportText(language, sk, en);
  try {
    if (mode !== "new_id" && mode !== "overwrite") {
      return { success: false, importedCount: 0, projectNames: [], error: t("Neplatný režim obnovy zálohy.", "Invalid backup restore mode.") };
    }

    const parsed = parseBackup(jsonString, language);
    if ("error" in parsed) {
      return { success: false, importedCount: 0, projectNames: [], error: parsed.error };
    }

    // Load existing analyses list
    const rawAnalyses = localStorage.getItem("atap_analyses");
    const parsedAnalyses: unknown = rawAnalyses ? JSON.parse(rawAnalyses) : [];
    if (!Array.isArray(parsedAnalyses) || !parsedAnalyses.every(isRecord)) {
      return { success: false, importedCount: 0, projectNames: [], error: t("Existujúci zoznam projektov je poškodený; obnova bola zrušená.", "The existing project list is corrupt; restore was cancelled.") };
    }

    let currentAnalyses = parsedAnalyses;
    const restoredNames: string[] = [];
    const writes = new Map<string, string | null>();

    for (const item of parsed.items) {
      const origProj = item.project;
      let targetId = String(origProj.id);
      let targetName = String(origProj.name).trim();

      if (mode === 'new_id') {
        targetId = `proj_${crypto.randomUUID()}`;
        while (currentAnalyses.some(analysis => analysis.id === targetId)) {
          targetId = `proj_${crypto.randomUUID()}`;
        }
        const nameExists = currentAnalyses.some(
          analysis => typeof analysis.name === "string" && analysis.name.toLowerCase() === targetName.toLowerCase()
        );
        if (nameExists) {
          targetName = `${targetName.slice(0, 137)} (Obnovené)`;
        }
      }

      const newProjMeta = {
        ...origProj,
        id: targetId,
        name: targetName
      };

      // If overwrite mode, remove existing project metadata
      if (mode === 'overwrite') {
        currentAnalyses = currentAnalyses.filter(a => a.id !== targetId);
        for (const suffix of item.version === "1.2" ? COMPLETE_PROJECT_STORAGE_SUFFIXES : PROJECT_STORAGE_SUFFIXES) {
          writes.set(`atap_${suffix}_${targetId}`, null);
        }
      }
      currentAnalyses.unshift(newProjMeta);

      const projectData: Array<[string, unknown]> = [
        [`atap_asvs_v5_${targetId}`, item.asvsReqs],
        [`atap_logs_v5_${targetId}`, item.auditLogs],
        [`atap_triage_v5_${targetId}`, item.triageAnswers],
        [`atap_project_categorization_${targetId}`, item.categorizationAnswers],
        [`atap_context_${targetId}`, item.context],
        [`atap_asvs_target_level_${targetId}`, item.targetLevel],
        [`atap_architecture_${targetId}`, item.architecture],
        [`atap_threats_${targetId}`, item.threats],
        [`atap_findings_${targetId}`, item.findings],
      ];
      for (const [key, value] of projectData) {
        if (value !== undefined) writes.set(key, key === `atap_asvs_target_level_${targetId}` ? String(value) : JSON.stringify(value));
      }
      if (item.version === "1.2" && item.workspace) {
        const workspaceData: Array<[string, string | null]> = [
          [`atap_asvs_${targetId}`, item.workspace.legacyAsvsReqs === null ? null : JSON.stringify(item.workspace.legacyAsvsReqs)],
          [`atap_active_req_v5_${targetId}`, item.workspace.activeReqId],
          [`atap_asvs_view_v1_${targetId}`, item.workspace.viewPreferences === null ? null : JSON.stringify(item.workspace.viewPreferences)],
          [`atap_analysis_panel_locked_${targetId}`, item.workspace.panelLocked],
          [`atap_asvs_phase_${targetId}`, item.workspace.asvsPhase],
        ];
        for (const [key, value] of workspaceData) writes.set(key, value);
      }

      restoredNames.push(targetName);
    }

    if (parsed.settings) {
      for (const key of GLOBAL_STORAGE_KEYS) writes.set(key, parsed.settings[key]);
    }
    writes.set("atap_analyses", JSON.stringify(currentAnalyses));

    const previousValues = new Map<string, string | null>();
    for (const key of writes.keys()) {
      previousValues.set(key, localStorage.getItem(key));
    }

    try {
      for (const [key, value] of writes) {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      }
    } catch (writeError) {
      let rollbackFailed = false;
      for (const [key, value] of [...previousValues].reverse()) {
        try {
          if (value === null) localStorage.removeItem(key);
          else localStorage.setItem(key, value);
        } catch {
          rollbackFailed = true;
        }
      }
      const reason = writeError instanceof Error ? writeError.message : String(writeError);
      return {
        success: false,
        importedCount: 0,
        projectNames: [],
        error: rollbackFailed
          ? t(`Obnova zlyhala (${reason}) a úplné vrátenie zmien sa nepodarilo. Skontrolujte úložisko a obnovte zálohu.`, `Restore failed (${reason}) and changes could not be fully rolled back. Check storage and restore the backup.`)
          : t(`Obnova zlyhala (${reason}); zmeny boli vrátené.`, `Restore failed (${reason}); changes were rolled back.`),
      };
    }

    // Dispatch update events to reload all workspace hooks and views
    window.dispatchEvent(new Event("storage_workspace_update"));
    window.dispatchEvent(new Event("storage"));
    window.dispatchEvent(new Event("atap_backup_restored"));

    return {
      success: true,
      importedCount: restoredNames.length,
      projectNames: restoredNames
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      importedCount: 0,
      projectNames: [],
      error: t(`Chyba pri spracovaní JSON súboru: ${reason}`, `Error processing JSON file: ${reason}`)
    };
  }
}
