import { AVERT_DEMO_DATE, createAvertDemoProjects } from "../data/avertDemoProjects";
import { restoreBackup, type FullBackupArchive, type RestoreResult } from "./backupRestore";
import type { ReportLanguage } from "./reportLanguage";
import { notifyWorkspaceUpdate } from "./storage";

export type DemoScenario = "avert-backend" | "avert-local";

const INSTALL_MARKER = "atap_avert_demo_projects_installed_v1";
const ORIGINAL_DEMO_DATE = "2026-01-15T10:00:00.000Z";

function correctDemoDates(): void {
  const raw = localStorage.getItem("atap_analyses");
  if (raw === null) return;
  const projects: unknown = JSON.parse(raw);
  if (!Array.isArray(projects) || projects.some(item => !item || typeof item !== "object" || Array.isArray(item))) {
    throw new Error("Invalid project list");
  }
  let changed = false;
  const updated = projects.map(project => {
    if ((project.demoScenario === "avert-backend" || project.demoScenario === "avert-local") &&
        project.createdAt === ORIGINAL_DEMO_DATE) {
      changed = true;
      return { ...project, createdAt: AVERT_DEMO_DATE };
    }
    return project;
  });
  if (changed) {
    localStorage.setItem("atap_analyses", JSON.stringify(updated));
    notifyWorkspaceUpdate();
  }
}

function installMissingDemos(language: ReportLanguage, scenario?: DemoScenario): RestoreResult {
  try {
    const raw = localStorage.getItem("atap_analyses");
    const existing: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(existing) || existing.some(item => !item || typeof item !== "object" || Array.isArray(item))) {
      return {
        success: false,
        importedCount: 0,
        projectNames: [],
        error: language === "sk" ? "Zoznam projektov je poškodený; ukážky neboli pridané." : "The project list is corrupt; examples were not added.",
      };
    }

    const missing = createAvertDemoProjects().filter(item =>
      (!scenario || item.project.demoScenario === scenario) &&
      !existing.some(project => project.demoScenario === item.project.demoScenario)
    );
    if (missing.length === 0) return { success: true, importedCount: 0, projectNames: [] };

    const archive: FullBackupArchive = {
      backupFormatVersion: "1.1",
      type: "atap_full_backup",
      exportedAt: new Date().toISOString(),
      projectsCount: missing.length,
      projects: missing,
    };
    return restoreBackup(JSON.stringify(archive), "new_id", language);
  } catch (error) {
    console.error("Failed to prepare demo projects", error);
    return {
      success: false,
      importedCount: 0,
      projectNames: [],
      error: language === "sk" ? "Ukážkové projekty sa nepodarilo pripraviť. Skontrolujte lokálne úložisko." : "Could not prepare the example projects. Check local storage.",
    };
  }
}

export function ensureAvertDemoProjects(language: ReportLanguage): RestoreResult {
  try {
    correctDemoDates();
    if (localStorage.getItem(INSTALL_MARKER) === "1") {
      return { success: true, importedCount: 0, projectNames: [] };
    }
    const result = installMissingDemos(language);
    if (!result.success) return result;
    localStorage.setItem(INSTALL_MARKER, "1");
    return result;
  } catch (error) {
    console.error("Failed to update demo projects", error);
    return {
      success: false,
      importedCount: 0,
      projectNames: [],
      error: language === "sk" ? "Nepodarilo sa aktualizovať ukážkové projekty. Skontrolujte lokálne úložisko." : "Could not update the example projects. Check local storage.",
    };
  }
}

export function addAvertDemoProject(scenario: DemoScenario, language: ReportLanguage): RestoreResult {
  return installMissingDemos(language, scenario);
}
