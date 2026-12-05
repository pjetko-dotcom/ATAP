import assert from "node:assert/strict";
import { after, afterEach, beforeEach, test } from "node:test";
import FileSaver from "file-saver";
import {
  exportAllProjectsBackup,
  exportSingleProjectBackup,
  getProjectBackupObject,
  restoreBackup,
  validateBackup,
} from "./backupRestore";
import type { Finding } from "./findings";
import { addAvertDemoProject, ensureAvertDemoProjects } from "./demoWorkspace";

class MemoryStorage {
  readonly data = new Map<string, string>();
  failOnceForKey: string | null = null;
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void {
    if (this.failOnceForKey === key) {
      this.failOnceForKey = null;
      throw new Error("quota");
    }
    this.data.set(key, String(value));
  }
  removeItem(key: string): void { this.data.delete(key); }
}

const storage = new MemoryStorage();
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalSaveAs = FileSaver.saveAs;
let blobs: Blob[];
let events: string[];
const findings: Finding[] = [
  { id: "F-1", title: "First", description: "Evidence", severity: "High", status: "Closed", asvsRef: "V1.1" },
  { id: "F-2", title: "Second", description: "", severity: "Low", status: "In Progress", asvsRef: "V1.2" },
  { id: "F-3", title: "Third", description: "", severity: "Critical", status: "Open", asvsRef: "" },
];

beforeEach(() => {
  blobs = [];
  events = [];
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  Object.defineProperty(globalThis, "window", {
    configurable: true, value: { dispatchEvent: (event: Event) => { events.push(event.type); return true; } },
  });
  Object.defineProperty(FileSaver, "saveAs", { configurable: true, value: (blob: Blob) => blobs.push(blob) });
});

afterEach(() => {
  storage.data.clear();
  storage.failOnceForKey = null;
  Object.defineProperty(FileSaver, "saveAs", { configurable: true, value: originalSaveAs });
});

after(() => {
  if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
  else Reflect.deleteProperty(globalThis, "localStorage");
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
});

function seedProjects(): void {
  storage.setItem("atap_analyses", JSON.stringify([{ id: "p1", name: "One" }, { id: "p2", name: "Two" }]));
  storage.setItem("atap_findings_p1", JSON.stringify(findings));
  storage.setItem("atap_findings_p2", "[]");
}

test("single project export and new-ID restore preserve findings and statuses", async () => {
  seedProjects();
  assert.equal(exportSingleProjectBackup("p1"), true);
  const json = await blobs[0].text();
  assert.equal(JSON.parse(json).version, "1.2");
  assert.deepEqual(JSON.parse(json).findings, findings);
  assert.equal(validateBackup(json), null);
  assert.equal(restoreBackup(json, "new_id").success, true);
  const imported = JSON.parse(storage.getItem("atap_analyses")!)[0];
  assert.notEqual(imported.id, "p1");
  assert.deepEqual(JSON.parse(storage.getItem(`atap_findings_${imported.id}`)!), findings);
  assert.deepEqual(JSON.parse(storage.getItem("atap_findings_p1")!), findings);
  assert.ok(events.includes("atap_backup_restored"));
});

test("full archive round-trips each project's findings and empty list on overwrite", async () => {
  seedProjects();
  assert.equal(exportAllProjectsBackup(), true);
  const json = await blobs[0].text();
  const archive = JSON.parse(json);
  assert.equal(archive.backupFormatVersion, "1.2");
  assert.deepEqual(archive.projects.map((project: { findings: Finding[] }) => project.findings), [findings, []]);
  storage.setItem("atap_findings_p1", "[]");
  storage.setItem("atap_findings_p2", JSON.stringify(findings));
  assert.equal(restoreBackup(json, "overwrite").importedCount, 2);
  assert.deepEqual(JSON.parse(storage.getItem("atap_findings_p1")!), findings);
  assert.deepEqual(JSON.parse(storage.getItem("atap_findings_p2")!), []);
  assert.equal(restoreBackup(json, "new_id").importedCount, 2);
  const clones = JSON.parse(storage.getItem("atap_analyses")!).filter((p: { id: string }) => p.id.startsWith("proj_"));
  assert.deepEqual(clones.map((p: { id: string }) => JSON.parse(storage.getItem(`atap_findings_${p.id}`)!)), [[], findings]);
});

test("legacy backups preserve existing findings on overwrite and do not invent findings for clones", () => {
  seedProjects();
  const legacy = { version: "1.0", project: { id: "p1", name: "One" } };
  const json = JSON.stringify({ type: "atap_full_backup", backupFormatVersion: "1.0", projects: [legacy] });
  assert.equal(restoreBackup(json, "overwrite").success, true);
  assert.deepEqual(JSON.parse(storage.getItem("atap_findings_p1")!), findings);
  assert.equal(restoreBackup(json, "new_id").success, true);
  const clone = JSON.parse(storage.getItem("atap_analyses")!)[0];
  assert.equal(storage.getItem(`atap_findings_${clone.id}`), null);
});

test("a new backup of a project without saved findings records an empty list", () => {
  storage.setItem("atap_analyses", JSON.stringify([{ id: "p1", name: "One" }]));
  const backup = getProjectBackupObject("p1")!;
  assert.deepEqual(backup.findings, []);
  storage.setItem("atap_findings_p1", JSON.stringify(findings));
  assert.equal(restoreBackup(JSON.stringify(backup), "overwrite").success, true);
  assert.deepEqual(JSON.parse(storage.getItem("atap_findings_p1")!), []);
});

test("invalid findings, unsafe keys, unknown versions and duplicate IDs are rejected before writes", () => {
  seedProjects();
  const before = [...storage.data];
  const base = { version: "1.1", project: { id: "p1", name: "One" }, findings };
  const invalid = [
    { ...base, findings: undefined },
    { ...base, findings: null },
    { ...base, findings: {} },
    { ...base, findings: [{ ...findings[0], status: "invalid" }] },
    { ...base, findings: [{ ...findings[0], severity: "invalid" }] },
    { ...base, findings: [{ ...findings[0], title: 1 }] },
    { ...base, findings: Array(10001).fill(findings[0]) },
    { ...base, version: "2.0" },
    { type: "atap_full_backup", backupFormatVersion: "2.0", projects: [base] },
    { type: "atap_full_backup", backupFormatVersion: "1.1", projects: [base, base] },
    { type: "atap_full_backup", backupFormatVersion: "1.1", projects: [base, { ...base, project: { id: "p2", name: "Two" }, findings: [null] }] },
    JSON.parse('{"version":"1.1","project":{"id":"p1","name":"One"},"findings":[{"id":"x","title":"x","description":"","severity":"Low","status":"Open","asvsRef":"","__proto__":{}}]}'),
  ];
  for (const value of invalid) {
    const json = JSON.stringify(value);
    assert.ok(validateBackup(json));
    assert.equal(restoreBackup(json, "overwrite").success, false);
    assert.deepEqual([...storage.data], before);
  }
});

test("export fails rather than omit corrupted findings or silently create a partial archive", () => {
  seedProjects();
  storage.setItem("atap_findings_p2", '{"invalid":true}');
  assert.equal(getProjectBackupObject("p2"), null);
  assert.equal(exportAllProjectsBackup(), false);
  assert.equal(blobs.length, 0);
});

test("failed overwrite rolls back findings together with other project data", () => {
  seedProjects();
  const before = [...storage.data];
  const backup = getProjectBackupObject("p1")!;
  backup.findings = [];
  storage.failOnceForKey = "atap_analyses";
  assert.equal(restoreBackup(JSON.stringify(backup), "overwrite").success, false);
  assert.deepEqual([...storage.data].sort(), before.sort());
  assert.deepEqual(events, []);
});

test("demo installation preserves existing projects, runs once and permits deliberate re-adding", () => {
  seedProjects();
  const original = storage.getItem("atap_findings_p1");
  assert.equal(ensureAvertDemoProjects("sk").importedCount, 2);
  const all = JSON.parse(storage.getItem("atap_analyses")!);
  assert.equal(all.length, 4);
  assert.equal(storage.getItem("atap_findings_p1"), original);
  assert.equal(ensureAvertDemoProjects("sk").importedCount, 0);

  const removed = all.find((project: { demoScenario?: string }) => project.demoScenario === "avert-local");
  storage.setItem("atap_analyses", JSON.stringify(all.filter((project: { id: string }) => project.id !== removed.id)));
  assert.equal(ensureAvertDemoProjects("sk").importedCount, 0);
  assert.equal(addAvertDemoProject("avert-local", "sk").importedCount, 1);
  assert.equal(addAvertDemoProject("avert-local", "sk").importedCount, 0);
  const restored = JSON.parse(storage.getItem("atap_analyses")!);
  assert.equal(restored.length, 4);
  assert.notEqual(restored.find((project: { demoScenario?: string }) => project.demoScenario === "avert-local").id, removed.id);
  assert.equal(storage.getItem("atap_findings_p1"), original);
});

test("failed demo installation rolls back and can be retried", () => {
  seedProjects();
  const before = [...storage.data];
  storage.failOnceForKey = "atap_analyses";
  const failed = ensureAvertDemoProjects("en");
  assert.equal(failed.success, false);
  assert.ok(failed.error);
  assert.deepEqual([...storage.data].sort(), before.sort());
  assert.equal(ensureAvertDemoProjects("en").importedCount, 2);
});

test("a failed demo marker write does not create duplicates on retry", () => {
  seedProjects();
  storage.failOnceForKey = "atap_avert_demo_projects_installed_v1";
  assert.equal(ensureAvertDemoProjects("en").success, false);
  assert.equal(JSON.parse(storage.getItem("atap_analyses")!).length, 4);
  assert.equal(ensureAvertDemoProjects("en").importedCount, 0);
  assert.equal(JSON.parse(storage.getItem("atap_analyses")!).length, 4);
});

test("existing demo dates are corrected without changing other project data", () => {
  const oldDate = "2026-01-15T10:00:00.000Z";
  const projects = [
    { id: "local", demoScenario: "avert-local", createdAt: oldDate, name: "Edited demo" },
    { id: "backend", demoScenario: "avert-backend", createdAt: oldDate },
    { id: "custom-date", demoScenario: "avert-local", createdAt: "2026-02-01T10:00:00.000Z" },
    { id: "other", createdAt: oldDate },
  ];
  storage.setItem("atap_analyses", JSON.stringify(projects));
  storage.setItem("atap_avert_demo_projects_installed_v1", "1");
  storage.setItem("atap_findings_local", JSON.stringify(findings));
  assert.equal(ensureAvertDemoProjects("sk").success, true);
  const updated = JSON.parse(storage.getItem("atap_analyses")!);
  assert.deepEqual(updated, projects.map((project, index) =>
    index < 2 ? { ...project, createdAt: "2026-11-28T10:00:00.000Z" } : project
  ));
  assert.deepEqual(JSON.parse(storage.getItem("atap_findings_local")!), findings);
  assert.deepEqual(events, ["storage_workspace_update"]);
  assert.equal(ensureAvertDemoProjects("sk").success, true);
  assert.deepEqual(events, ["storage_workspace_update"]);
});

test("failed demo date correction reports the error and can be retried", () => {
  const projects = [{ id: "local", demoScenario: "avert-local", createdAt: "2026-01-15T10:00:00.000Z" }];
  storage.setItem("atap_analyses", JSON.stringify(projects));
  storage.setItem("atap_avert_demo_projects_installed_v1", "1");
  storage.failOnceForKey = "atap_analyses";
  const result = ensureAvertDemoProjects("sk");
  assert.equal(result.success, false);
  assert.ok(result.error);
  assert.deepEqual(JSON.parse(storage.getItem("atap_analyses")!), projects);
  assert.equal(ensureAvertDemoProjects("sk").success, true);
  assert.equal(JSON.parse(storage.getItem("atap_analyses")!)[0].createdAt, "2026-11-28T10:00:00.000Z");
});

test("demo date correction does not overwrite an invalid project list", () => {
  for (const raw of ["", "not-json", "{}"]) {
    storage.setItem("atap_analyses", raw);
    const result = ensureAvertDemoProjects("sk");
    assert.equal(result.success, false);
    assert.ok(result.error);
    assert.equal(storage.getItem("atap_analyses"), raw);
  }
});

test("categorization answers survive cloning and complete overwrite clears absent answers", () => {
  seedProjects();
  const answers = { "cat-1-data-type": "internal-pii" };
  storage.setItem("atap_project_categorization_p1", JSON.stringify(answers));
  const backup = getProjectBackupObject("p1")!;
  assert.deepEqual(backup.categorizationAnswers, answers);
  assert.equal(restoreBackup(JSON.stringify(backup), "new_id").success, true);
  const clone = JSON.parse(storage.getItem("atap_analyses")!)[0];
  assert.deepEqual(JSON.parse(storage.getItem(`atap_project_categorization_${clone.id}`)!), answers);

  delete backup.categorizationAnswers;
  assert.equal(restoreBackup(JSON.stringify(backup), "overwrite").success, true);
  assert.equal(storage.getItem("atap_project_categorization_p1"), null);
  assert.ok(validateBackup(JSON.stringify({ ...backup, categorizationAnswers: { x: 42 } })));
});

test("portable archive restores complete workspace, versions, settings and raw all target without unrelated data", async () => {
  const project = { id: "p1", name: "One", currentVersion: "2.0", versions: [{ version: "1.0", workspace: { format: 1, values: { asvsReqs: '[{"id":"V1","assessmentModelVersion":2,"triageRuleIds":["q"],"triagePreviousStatus":"Partial"}]', asvsPhase: "deep", targetLevel: "all" }, metadata: { name: "One" } }, data: { asvsReqs: [{ id: "V1", assessmentModelVersion: 2, triageRuleIds: ["q"], triagePreviousStatus: "Partial" }], triageAnswers: { q: false }, targetLevel: "all", context: { purpose: "snapshot" }, threats: [{ id: "t" }], architecture: { components: [] }, logs: [{ id: "log" }] } }] };
  storage.setItem("atap_analyses", JSON.stringify([project]));
  const projectValues: Record<string, string> = {
    asvs_v5: JSON.stringify([{ id: "V1", status: "N/A", notes: "kept", assessmentModelVersion: 2, triageRuleIds: ["q1", "q2"], triagePreviousStatus: "Partial" }]),
    asvs: JSON.stringify([{ id: "legacy" }]),
    logs_v5: JSON.stringify([{ id: "l", action: "done" }]),
    triage_v5: JSON.stringify({ q1: false, q2: true }),
    project_categorization: JSON.stringify({ q: "answer" }),
    context: JSON.stringify({ businessPurpose: "context" }),
    asvs_target_level: "all",
    architecture: JSON.stringify({ components: [{ id: "c" }], flows: [], zones: [{ id: "z" }] }),
    threats: JSON.stringify([{ id: "t" }]),
    findings: JSON.stringify(findings),
    active_req_v5: "V1",
    asvs_view_v1: JSON.stringify({ activeChapterId: 1, searchQuery: "term" }),
    analysis_panel_locked: "true",
    asvs_phase: "targeted",
  };
  for (const [suffix, value] of Object.entries(projectValues)) storage.setItem(`atap_${suffix}_p1`, value);
  storage.setItem("atap_ui_language", "en");
  storage.setItem("atap_local_profile_name", "Alice");
  storage.setItem("atap_sidebar_locked", "true");
  storage.setItem("atap_threats_summary_expanded", "false");
  storage.setItem("atap_workspace_schema", "1.1");
  storage.setItem("atap_avert_demo_projects_installed_v1", "1");
  storage.setItem("unrelated", "do not export");
  storage.setItem("atap_unrelated", "also do not export");
  assert.equal(exportAllProjectsBackup(), true);
  const json = await blobs[0].text();
  assert.equal(json.includes("do not export"), false);
  storage.data.clear();
  storage.setItem("unrelated", "destination");
  storage.setItem("atap_unrelated", "destination");
  assert.equal(restoreBackup(json, "new_id").success, true);
  const imported = JSON.parse(storage.getItem("atap_analyses")!)[0];
  assert.notEqual(imported.id, "p1");
  assert.deepEqual(imported.versions, project.versions);
  for (const [suffix, value] of Object.entries(projectValues)) {
    assert.equal(storage.getItem(`atap_${suffix}_${imported.id}`), value, suffix);
  }
  assert.equal(storage.getItem("atap_ui_language"), "en");
  assert.equal(storage.getItem("atap_local_profile_name"), "Alice");
  assert.equal(storage.getItem("atap_sidebar_locked"), "true");
  assert.equal(storage.getItem("atap_threats_summary_expanded"), "false");
  assert.equal(storage.getItem("atap_workspace_schema"), "1.1");
  assert.equal(storage.getItem("atap_avert_demo_projects_installed_v1"), "1");
  assert.equal(storage.getItem("unrelated"), "destination");
  assert.equal(storage.getItem("atap_unrelated"), "destination");
});

test("complete overwrite clears absent project data and restores settings transactionally", async () => {
  seedProjects();
  storage.setItem("atap_ui_language", "en");
  assert.equal(exportAllProjectsBackup(), true);
  const json = await blobs[0].text();
  storage.setItem("atap_ui_language", "sk");
  storage.setItem("atap_project_categorization_p1", '{"stale":"x"}');
  storage.setItem("atap_asvs_target_level_p1", "3");
  storage.setItem("atap_asvs_p1", '[{"id":"stale"}]');
  storage.setItem("atap_asvs_phase_p1", "deep");
  const before = [...storage.data].sort();
  storage.failOnceForKey = "atap_analyses";
  assert.equal(restoreBackup(json, "overwrite").success, false);
  assert.deepEqual([...storage.data].sort(), before);
  assert.equal(restoreBackup(json, "overwrite").success, true);
  assert.equal(storage.getItem("atap_project_categorization_p1"), null);
  assert.equal(storage.getItem("atap_asvs_target_level_p1"), null);
  assert.equal(storage.getItem("atap_asvs_p1"), null);
  assert.equal(storage.getItem("atap_asvs_phase_p1"), null);
  assert.equal(storage.getItem("atap_ui_language"), "en");
});

test("all assessment phases round-trip as raw strings", () => {
  seedProjects();
  for (const phase of ["initial", "targeted", "deep"]) {
    storage.setItem("atap_asvs_phase_p1", phase);
    const backup = getProjectBackupObject("p1")!;
    storage.setItem("atap_asvs_phase_p1", "initial");
    assert.equal(restoreBackup(JSON.stringify(backup), "overwrite").success, true);
    assert.equal(storage.getItem("atap_asvs_phase_p1"), phase);
  }
});

test("rejects unsafe settings and workspace before any writes", async () => {
  seedProjects();
  assert.equal(exportAllProjectsBackup(), true);
  const archive = JSON.parse(await blobs[0].text());
  const before = [...storage.data];
  for (const change of [
    (value: any) => { value.settings.unrelated = "x"; },
    (value: any) => { value.settings.atap_ui_language = "invalid"; },
    (value: any) => { value.projects[0].workspace.activeReqId = {}; },
    (value: any) => { value.projects[0].workspace.asvsPhase = "invalid"; },
    (value: any) => { value.projects[0].workspace.viewPreferences = JSON.parse('{"__proto__":{}}'); },
    (value: any) => { value.projects[0].project.versions = [{ workspace: { values: { context: '{"constructor":{}}' } } }]; },
    (value: any) => { value.projects[0].project.versions = [{ workspace: { values: { context: "not-json" } } }]; },
  ]) {
    const invalid = structuredClone(archive);
    change(invalid);
    assert.ok(validateBackup(JSON.stringify(invalid)));
    assert.equal(restoreBackup(JSON.stringify(invalid), "overwrite").success, false);
    assert.deepEqual([...storage.data], before);
  }
});

test("default project's implicit threats survive clone and all target stays readable", () => {
  storage.setItem("atap_analyses", JSON.stringify([{ id: "1", name: "Default", versions: [] }]));
  storage.setItem("atap_asvs_target_level_1", "all");
  const backup = getProjectBackupObject("1")!;
  assert.equal(backup.threats?.length, 4);
  assert.equal(restoreBackup(JSON.stringify(backup), "new_id").success, true);
  const id = JSON.parse(storage.getItem("atap_analyses")!)[0].id;
  assert.equal(storage.getItem(`atap_asvs_target_level_${id}`), "all");
  assert.equal(JSON.parse(storage.getItem(`atap_threats_${id}`)!).length, 4);
});

test("previously quoted all target is normalized, while corrupt stored JSON is not silently omitted", () => {
  seedProjects();
  storage.setItem("atap_asvs_target_level_p1", '"all"');
  const backup = getProjectBackupObject("p1")!;
  assert.equal(backup.targetLevel, "all");
  assert.equal(restoreBackup(JSON.stringify(backup), "overwrite").success, true);
  assert.equal(storage.getItem("atap_asvs_target_level_p1"), "all");
  storage.setItem("atap_context_p1", "null");
  assert.equal(getProjectBackupObject("p1"), null);
});
