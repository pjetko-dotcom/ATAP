import { createAvertDemoProjects } from "../data/avertDemoProjects";
import { restoreBackup, type FullBackupArchive, type RestoreResult } from "./backupRestore";
import type { ReportLanguage } from "./reportLanguage";

export type DemoScenario = "avert-backend" | "avert-local";

const INSTALL_MARKER = "atap_avert_demo_projects_installed_v1";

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
    if (localStorage.getItem(INSTALL_MARKER) === "1") {
      return { success: true, importedCount: 0, projectNames: [] };
    }
    const result = installMissingDemos(language);
    if (!result.success) return result;
    localStorage.setItem(INSTALL_MARKER, "1");
    return result;
  } catch (error) {
    console.error("Failed to record demo project installation", error);
    return {
      success: false,
      importedCount: 0,
      projectNames: [],
      error: language === "sk" ? "Nepodarilo sa uložiť stav ukážkových projektov. Skontrolujte lokálne úložisko." : "Could not save the example project installation state. Check local storage.",
    };
  }
}

export function addAvertDemoProject(scenario: DemoScenario, language: ReportLanguage): RestoreResult {
  return installMissingDemos(language, scenario);
}
