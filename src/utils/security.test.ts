import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { after, afterEach, beforeEach, test } from "node:test";
import { MAX_BACKUP_SIZE, restoreBackup, validateBackup } from "./backupRestore";
import { sanitizeCsvCell } from "./csv";
import { createFindingsCsv, generateFindingsFromAsvs } from "./findings";
import { calculateAsvsCoverage, getFirstHigherAsvsLevel } from "./asvsMetrics";
import { computeVersionDiff } from "./versionDiff";
import { suggestThreatAsvsRequirements } from "./threatAsvs";
import {
  calculateThreatRisk,
  getInitialThreatsForAnalysis,
  getNextThreatId,
  getSuggestedStrideCategories,
  summarizeThreats,
  syncArchitectureThreats,
  type ArchitectureThreatComponent,
  type ArchitectureThreatFlow,
  type ArchitectureThreatZone,
  type Threat
} from "./threatModel";
import { getDiagramLayoutIssues, getFlowPathGeometry } from "./dfd";
import { getContentSecurityPolicy } from "../../contentSecurityPolicy";
import { getCurrentUserName, parseActivityLogs, setCurrentUserName } from "./activityLog";
import { asvsChapters, asvsRequirements, asvsTriageQuestions } from "../data/asvsData";
import { applyTriageAnswers, migrateAsvsRequirements, migrateStoredAsvsWorkspaces } from "./asvsTriage";
import { englishTriageQuestions } from "../data/asvsTriageEnglish";
import { asvsVerificationMethods, isVerificationMethodFilter, matchesVerificationMethod } from "../data/asvsVerificationMethods";
import { guideChapterDescriptions, guideTopics } from "../data/userGuide";
import { AnalysisVersionSnapshot } from "../types/versioning";
import FileSaver from "file-saver";
import ExcelJS from "exceljs";
import { getVerificationGuide } from "./verificationGuide";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LanguageProvider, useLanguage } from "../context/LanguageContext";
import { UserGuide } from "../components/UserGuide";
import { VerificationMethods } from "../components/VerificationMethods";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { evaluateProjectCategorization, projectCategorizationQuestions } from "../data/projectCategorizationData";
import { englishCategorizationQuestions } from "../data/projectCategorizationEnglish";

test("Electron preload version matches the application manifest", () => {
  const manifest: { version: string } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  const preload = readFileSync(new URL("../../electron/preload.cjs", import.meta.url), "utf8");
  assert.equal(preload.match(/appVersion:\s*['"]([^'"]+)['"]/)?.[1], manifest.version);
});

class MemoryStorage {
  private readonly data = new Map<string, string>();
  failOnceForKey: string | null = null;

  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failOnceForKey === key) {
      this.failOnceForKey = null;
      throw new Error("storage quota exceeded");
    }
    this.data.set(key, String(value));
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }

  clear(): void {
    this.data.clear();
  }
}

const storage = new MemoryStorage();
const originalLocalStorage = globalThis.localStorage;
const originalWindow = globalThis.window;

beforeEach(() => {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { dispatchEvent: () => true },
  });
});

afterEach(() => storage.clear());

function projectBackup(id = "project-1", name = "Security review") {
  return JSON.stringify({
    version: "1.0",
    exportedAt: "2026-10-29T00:00:00.000Z",
    project: { id, name, currentVersion: "1.0" },
    asvsReqs: [{ id: "V1.1.1", status: "Implemented" }],
    context: { businessPurpose: "constructor is ordinary project text" },
  });
}

test("validates and restores a project without treating text values as unsafe keys", () => {
  const json = projectBackup();
  assert.equal(validateBackup(json), null);

  const result = restoreBackup(json);
  assert.equal(result.success, true);
  assert.equal(result.importedCount, 1);
  const analyses = JSON.parse(storage.getItem("atap_analyses") ?? "[]");
  assert.equal(analyses[0].name, "Security review");
  const importedId = analyses[0].id;
  assert.match(importedId, /^proj_[0-9a-f-]{36}$/);
  assert.equal(storage.getItem(`atap_asvs_v5_${importedId}`), JSON.stringify([{ id: "V1.1.1", status: "Implemented" }]));
});

test("rejects prototype keys and malformed project data before writing", () => {
  const unsafe = '{"version":"1.0","project":{"id":"p1","name":"P","__proto__":{}}}';
  assert.ok(validateBackup(unsafe));
  assert.equal(restoreBackup(unsafe).success, false);
  assert.equal(storage.getItem("atap_analyses"), null);
  assert.ok(validateBackup("x".repeat(MAX_BACKUP_SIZE + 1)));
});

test("backup validation and restore errors follow the selected language", () => {
  const invalid = '{"version":"1.0","project":{"id":"","name":"Project"}}';
  assert.match(validateBackup(invalid, "sk") ?? "", /identifikátor/);
  assert.match(validateBackup(invalid, "en") ?? "", /invalid ID or name/);
  assert.equal(restoreBackup(invalid, "overwrite", "en").error, validateBackup(invalid, "en"));
  assert.equal(storage.getItem("atap_analyses"), null);
});

test("overwrite removes stale project data absent from the backup", () => {
  storage.setItem("atap_analyses", JSON.stringify([{ id: "project-1", name: "Old name" }]));
  storage.setItem("atap_threats_project-1", JSON.stringify([{ id: "stale" }]));

  const result = restoreBackup(projectBackup(), "overwrite");

  assert.equal(result.success, true);
  assert.equal(storage.getItem("atap_threats_project-1"), null);
  assert.equal(JSON.parse(storage.getItem("atap_analyses") ?? "[]")[0].name, "Security review");
});

test("rolls back all previously written values when storage fails", () => {
  storage.setItem("atap_analyses", JSON.stringify([{ id: "existing", name: "Existing" }]));
  storage.setItem("atap_asvs_v5_project-1", "previous ASVS");
  storage.failOnceForKey = "atap_context_project-1";

  const result = restoreBackup(projectBackup(), "overwrite");

  assert.equal(result.success, false);
  assert.match(result.error ?? "", /zmeny boli vrátené/);
  assert.equal(storage.getItem("atap_asvs_v5_project-1"), "previous ASVS");
  assert.deepEqual(JSON.parse(storage.getItem("atap_analyses") ?? "[]"), [{ id: "existing", name: "Existing" }]);
});

test("escapes CSV formulas and quotes every cell", () => {
  assert.equal(sanitizeCsvCell("=1+1"), "\"'=1+1\"");
  assert.equal(sanitizeCsvCell("\t@SUM(A1:A2)"), "\"'\t@SUM(A1:A2)\"");
  assert.equal(sanitizeCsvCell('text "with quotes"'), '"text ""with quotes"""');
  assert.equal(sanitizeCsvCell(3), '"3"');
});

test("loads the selected interface language without modifying project data", () => {
  function LanguageProbe() {
    const { language, t } = useLanguage();
    return createElement("span", { lang: language }, t("Prehľad", "Dashboard"));
  }
  const render = () => renderToStaticMarkup(createElement(LanguageProvider, null, createElement(LanguageProbe)));
  storage.setItem("atap_analyses", '[{"id":"test","name":"Projekt"}]');
  assert.equal(render(), '<span lang="sk">Prehľad</span>');
  storage.setItem("atap_ui_language", "en");
  assert.equal(render(), '<span lang="en">Dashboard</span>');
  assert.equal(storage.getItem("atap_analyses"), '[{"id":"test","name":"Projekt"}]');
});

test("categorization translations preserve question IDs and recommendations", () => {
  assert.deepEqual(englishCategorizationQuestions.map(question => [question.id, question.options.map(option => option.id)]),
    projectCategorizationQuestions.map(question => [question.id, question.options.map(option => option.id)]));
  const combinations = projectCategorizationQuestions.reduce<Record<string, string>[]>(
    (answers, question) => answers.flatMap(answer =>
      [undefined, ...question.options.map(option => option.id)].map(option =>
        option === undefined ? answer : { ...answer, [question.id]: option }
      )
    ),
    [{}]
  );
  for (const answers of combinations) {
    const sk = evaluateProjectCategorization(answers, "sk");
    const en = evaluateProjectCategorization(answers, "en");
    assert.equal(en.recommendedLevel, sk.recommendedLevel);
    assert.equal(en.rationale.length, sk.rationale.length);
    if (sk.rationale.length) assert.notEqual(en.rationale[0], sk.rationale[0]);
    assert.notEqual(en.guidanceText, sk.guidanceText);
  }
});

test("verification guidance localizes every generated field in each category", () => {
  for (const title of ["xpath", "sql", "xss", "command injection", "password", "cookie", "authorization", "upload", "cors", "oauth", "unmatched control"]) {
    const requirement = { id: "V99.1", title, description: "" };
    const sk = getVerificationGuide(requirement, "sk");
    const en = getVerificationGuide(requirement, "en");
    assert.equal(en.method, sk.method);
    assert.equal(en.owaspReference, sk.owaspReference);
    assert.notEqual(en.keyQuestion, sk.keyQuestion);
    assert.equal(en.whatToInspect.length, sk.whatToInspect.length);
    en.whatToInspect.forEach((step, index) => assert.notEqual(step, sk.whatToInspect[index]));
    assert.notEqual(en.exampleTest, sk.exampleTest);
    assert.notEqual(en.expectedEvidence, sk.expectedEvidence);
  }
});

test("user guide links resolve and both languages cover every ASVS chapter", () => {
  const topicIds = new Set(guideTopics.map(topic => topic.id));
  assert.equal(topicIds.size, guideTopics.length);
  assert.deepEqual(Object.keys(guideChapterDescriptions).map(Number).sort((a, b) => a - b), asvsChapters.map(chapter => chapter.id));
  for (const topic of guideTopics) {
    assert.ok(topic.title.sk && topic.title.en && topic.intro.sk && topic.intro.en);
    for (const step of topic.steps) assert.ok(step.sk && step.en);
    for (const related of topic.related) assert.ok(topicIds.has(related), `Unknown guide topic: ${related}`);
  }
  for (const chapter of asvsChapters) {
    assert.ok(guideChapterDescriptions[chapter.id].sk && guideChapterDescriptions[chapter.id].en);
  }

  for (const language of ["sk", "en"] as const) {
    storage.setItem("atap_ui_language", language);
    const markup = renderToStaticMarkup(createElement(
      LanguageProvider,
      null,
      createElement(MemoryRouter, { initialEntries: ["/guide?analysis=project-1"] },
        createElement(Routes, null,
          createElement(Route, { element: createElement(Outlet, { context: { activeAnalysisId: "project-1" } }) },
            createElement(Route, { path: "/guide", element: createElement(UserGuide) })
          )
        )
      )
    ));
    assert.match(markup, language === "sk" ? /Príručka používateľa/ : /User guide/);
    assert.match(markup, /V17: WebRTC/);
    assert.match(markup, /\/guide\?topic=asvs&amp;analysis=project-1/);
    assert.match(markup, /\/analysis\/project-1\/asvs/);
    assert.equal((markup.match(/<details/g) || []).length, guideTopics.length);
  }
});

test("translated triage questions preserve scope and identifiers", () => {
  assert.equal(englishTriageQuestions.length, asvsTriageQuestions.length);
  englishTriageQuestions.forEach((question, index) => {
    const original = asvsTriageQuestions[index];
    assert.deepEqual(
      { id: question.id, targetScope: question.targetScope, chapterId: question.chapterId, sectionId: question.sectionId, reqIds: question.reqIds },
      { id: original.id, targetScope: original.targetScope, chapterId: original.chapterId, sectionId: original.sectionId, reqIds: original.reqIds }
    );
    assert.notEqual(question.question, original.question);
    assert.notEqual(question.description, original.description);
  });
});

test("workbook verification methods cover the canonical ASVS requirements", () => {
  assert.deepEqual(Object.keys(asvsVerificationMethods).sort(), asvsRequirements.map(req => req.id).sort());
  assert.deepEqual(asvsVerificationMethods["V1.1.1"], ["SAST", "DAST"]);
  assert.deepEqual(asvsVerificationMethods["V11.2.1"], ["SAST", "SCA"]);
  assert.deepEqual(asvsVerificationMethods["V13.1.2"], ["Documentation", "Performance test"]);
  assert.deepEqual(asvsVerificationMethods["V12.2.1"], [null, null]);
  assert.deepEqual(asvsVerificationMethods["V17.2.5"], [null, null]);
});

test("verification method details display both workbook values or mark them unspecified", () => {
  const render = (requirementId: string) => renderToStaticMarkup(
    createElement(LanguageProvider, null, createElement(VerificationMethods, { requirementId })),
  );
  assert.match(render("V1.1.1"), /SAST/);
  assert.match(render("V1.1.1"), /DAST/);
  assert.equal((render("V12.2.1").match(/Neuvedená/g) || []).length, 2);
});

test("verification method filter matches primary, secondary and unspecified methods", () => {
  assert.equal(matchesVerificationMethod("V1.1.1", "SAST"), true);
  assert.equal(matchesVerificationMethod("V1.1.1", "DAST"), true);
  assert.equal(matchesVerificationMethod("V1.1.1", "Pentest"), false);
  assert.equal(matchesVerificationMethod("V1.4.1", "none"), false);
  assert.equal(matchesVerificationMethod("V12.2.1", "none"), true);
  assert.equal(matchesVerificationMethod("V17.2.5", "none"), true);
  assert.equal(matchesVerificationMethod("V12.2.1", "SAST"), false);
  assert.equal(matchesVerificationMethod("V12.2.1", "all"), true);
  assert.equal(matchesVerificationMethod("V13.1.2", "Performance test"), true);
  assert.equal(isVerificationMethodFilter("Performance test"), true);
  assert.equal(isVerificationMethodFilter("unknown"), false);
});

test("ExcelJS streaming reader processes a generated workbook with the upgraded unzipper", async () => {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Requirements").addRow(["V1.1.1", "SAST"]);
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from([buffer]), {
    worksheets: "emit",
    sharedStrings: "cache",
  });
  const rows: unknown[][] = [];
  for await (const worksheet of reader) {
    for await (const row of worksheet) rows.push([row.getCell(1).value, row.getCell(2).value]);
  }
  assert.deepEqual(rows, [["V1.1.1", "SAST"]]);
});

test("public file questions record answers without excluding file controls", () => {
  const questions = asvsTriageQuestions.filter(question => question.informational);
  assert.deepEqual(questions.map(question => question.id), ["triage-public-file-upload", "triage-public-file-retrieval"]);
  const requirements = asvsRequirements.filter(req => req.chapterId === 5).map(req => ({
    ...req, status: "Implemented" as const, notes: "Evidence",
  }));
  for (const answer of [true, false]) {
    const answers = Object.fromEntries(questions.map(question => [question.id, answer]));
    assert.deepEqual(applyTriageAnswers(requirements, answers), requirements);
  }
});

  test("new ASVS controls begin pending and unsafe absence-of-protection rules are not automatic", () => {
    assert.ok(asvsRequirements.every(requirement => requirement.status === "Pending"));
    for (const id of ["triage-key-vault", "triage-security-events", "triage-deserialization", "triage-concurrency", "triage-mfa", "triage-stateless-sessions"]) {
      assert.equal(asvsTriageQuestions.some(question => question.id === id), false, id);
    }
  });

  test("triage restores the prior assessment and evidence when a technology becomes relevant or unknown", () => {
    const requirement = {
      ...asvsRequirements.find(r => r.id === "V17.1.1")!,
      status: "Implemented" as const,
      notes: "Reviewed evidence",
    };
    const excluded = applyTriageAnswers([requirement], { "triage-webrtc": false });
    assert.equal(excluded[0].status, "N/A");
    assert.equal(excluded[0].notes, "Reviewed evidence");
    assert.equal(excluded[0].triagePreviousStatus, "Implemented");
    for (const answers of [{ "triage-webrtc": true }, {}]) {
      const restored = applyTriageAnswers(excluded, answers);
      assert.equal(restored[0].status, "Implemented");
      assert.equal(restored[0].notes, "Reviewed evidence");
      assert.equal(restored[0].triageReason, undefined);
    }
  });

  test("overlapping exclusions survive until every applicable reason is removed", () => {
    const requirement = asvsRequirements[0];
    const questions = ["first", "second"].map(id => ({
      id, category: id, question: id, description: id, targetScope: "custom" as const,
      reqIds: [requirement.id], affectsLabel: "",
    }));
    const excluded = applyTriageAnswers([requirement], { first: false, second: false }, questions);
    const oneLeft = applyTriageAnswers(excluded, { first: true, second: false }, questions);
    assert.equal(oneLeft[0].status, "N/A");
    assert.deepEqual(oneLeft[0].triageRuleIds, ["second"]);
    assert.equal(applyTriageAnswers(oneLeft, {}, questions)[0].status, "Pending");
    const manual = { ...requirement, status: "N/A" as const, notes: "Manual justification" };
    assert.deepEqual(applyTriageAnswers([manual], { first: false }, questions), [manual]);
  });

  test("legacy automatic and unjustified N/A are reassessed without losing notes or manual decisions", () => {
    const legacy = [
      { ...asvsRequirements[0], assessmentModelVersion: undefined, status: "N/A" as const, notes: "Old evidence" },
      { ...asvsRequirements[1], assessmentModelVersion: undefined, status: "N/A" as const, triageReason: "Vylúčené triážou: SIEM" },
      { ...asvsRequirements[2], assessmentModelVersion: undefined, status: "N/A" as const, notes: "Odôvodnenie N/A: no input" },
      { ...asvsRequirements[3], assessmentModelVersion: undefined, status: "Implemented" as const, notes: "Evidence" },
    ];
    const result = migrateAsvsRequirements(legacy);
    assert.equal(result.migrated, true);
    assert.equal(result.requirements[0].status, "Pending");
    assert.equal(result.requirements[0].notes, "Old evidence");
    assert.equal(result.requirements[1].status, "Pending");
    assert.equal(result.requirements[1].triageReason, undefined);
    assert.equal(result.requirements[2].status, "N/A");
    assert.equal(result.requirements[3].status, "Implemented");
    assert.equal(migrateAsvsRequirements(result.requirements).migrated, false);
  });

test("startup migrates legacy project exclusions atomically and leaves unrelated storage alone", () => {
  const values = new Map<string, string>([
    ["atap_analyses", JSON.stringify([{ id: "p" }])],
    ["atap_asvs_v5_p", JSON.stringify([{ id: asvsRequirements[0].id, status: "N/A", notes: "" }])],
    ["atap_triage_v5_p", JSON.stringify({ "triage-key-vault": false })],
    ["unrelated", "unchanged"],
  ]);
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => values.clear(),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
  };
  assert.equal(migrateStoredAsvsWorkspaces(store), 1);
  assert.equal(JSON.parse(values.get("atap_asvs_v5_p")!)[0].status, "Pending");
  assert.equal(values.has("atap_triage_v5_p"), false);
  assert.equal(values.get("unrelated"), "unchanged");
  assert.equal(migrateStoredAsvsWorkspaces(store), 0);
});

test("failed startup migration restores the original requirements and triage answers", () => {
  const original = JSON.stringify([{ id: asvsRequirements[0].id, status: "N/A", notes: "" }]);
  const values = new Map([
    ["atap_analyses", JSON.stringify([{ id: "p" }])],
    ["atap_asvs_v5_p", original],
    ["atap_triage_v5_p", '{"triage-key-vault":false}'],
  ]);
  let fail = true;
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => {
      if (key === "atap_triage_v5_p" && fail) { fail = false; throw new Error("storage unavailable"); }
      values.delete(key);
    },
    clear: () => values.clear(),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
  };
  assert.throws(() => migrateStoredAsvsWorkspaces(store), /storage unavailable/);
  assert.equal(values.get("atap_asvs_v5_p"), original);
  assert.equal(values.get("atap_triage_v5_p"), '{"triage-key-vault":false}');
});

test("exports localized report labels without changing chapter names or project text", async () => {
  const savedBlobs: Blob[] = [];
  const originalSaveAs = FileSaver.saveAs;
  Object.defineProperty(FileSaver, "saveAs", {
    configurable: true,
    value: (data: Blob | string) => {
      assert.ok(data instanceof Blob);
      savedBlobs.push(data);
    }
  });
  try {
    const { exportASVSToCSV, exportASVSToExcel } = await import("./exportToExcel");
    const requirement = { ...asvsRequirements[0], notes: "=poznámka používateľa" };
    for (const language of ["sk", "en"] as const) {
      exportASVSToCSV([requirement], { language });
      const csvBlob = savedBlobs.pop()!;
      assert.deepEqual([...new Uint8Array(await csvBlob.arrayBuffer()).slice(0, 3)], [0xef, 0xbb, 0xbf]);
      const csv = await csvBlob.text();
      assert.match(csv, language === "sk" ? /^ID požiadavky,/ : /^Requirement ID,/);
      assert.ok(csv.includes(requirement.chapterName!));
      assert.ok(csv.includes("\"'=poznámka používateľa\""));

      const missingMethods = asvsRequirements.find(req => req.id === "V12.2.1")!;
      await exportASVSToExcel([requirement, missingMethods], {
        language, analysisId: "test", analysisName: "Projekt", includeThreats: false
      });
      const workbook = new ExcelJS.Workbook();
      const data = await savedBlobs.pop()!.arrayBuffer();
      await workbook.xlsx.load(data);
      const summary = workbook.getWorksheet(language === "sk" ? "Prehľad auditu" : "Audit overview");
      const details = workbook.getWorksheet(language === "sk" ? "AVERT ASVS 5.0 Požiadavky" : "AVERT ASVS 5.0 Requirements");
      assert.ok(summary);
      assert.ok(details);
      assert.equal(details.getCell("H2").value, "SAST");
      assert.equal(details.getCell("M2").value, "DAST");
      assert.equal(details.getCell("H3").value, "");
      assert.equal(details.getCell("M3").value, "");
      assert.equal(summary.getCell("A3").value, language === "sk" ? "Názov projektu / analýzy:" : "Project / analysis name:");
      assert.equal(summary.getCell("A12").value, language === "sk" ? "Identifikované bezpečnostné nedostatky (Gaps)" : "Identified security gaps");
      const chapterHeader = summary.getRows(1, summary.rowCount)?.find(row => row.getCell(1).value === (language === "sk" ? "Kapitola" : "Chapter"));
      assert.equal(chapterHeader?.getCell(5).value, language === "sk" ? "Nedostatky (Gaps)" : "Gaps");
      assert.match(String(details.getCell("B2").value), /Encoding and Sanitization/);
      assert.equal(details.getCell("J2").value, requirement.notes);
      assert.equal(details.getCell("I2").value, getVerificationGuide(requirement, language).keyQuestion);

      await exportASVSToExcel([requirement], {
        language, analysisId: "test", includeSummary: false, includeThreats: false
      });
      const detailsOnly = new ExcelJS.Workbook();
      await detailsOnly.xlsx.load(await savedBlobs.pop()!.arrayBuffer());
      assert.deepEqual(detailsOnly.worksheets.map(sheet => sheet.name), [language === "sk" ? "AVERT ASVS 5.0 Požiadavky" : "AVERT ASVS 5.0 Requirements"]);
    }
  } finally {
    Object.defineProperty(FileSaver, "saveAs", { configurable: true, value: originalSaveAs });
  }
});

test("spreadsheet exports match the selected scope and regenerate metrics after changes", async () => {
  const savedBlobs: Blob[] = [];
  const originalSaveAs = FileSaver.saveAs;
  Object.defineProperty(FileSaver, "saveAs", {
    configurable: true,
    value: (data: Blob | string) => {
      assert.ok(data instanceof Blob);
      savedBlobs.push(data);
    }
  });
  try {
    const { exportASVSToCSV, exportASVSToExcel, getExportRequirements } = await import("./exportToExcel");
    const requirements = [
      { ...asvsRequirements[0], level: 1, status: "Implemented" as const },
      { ...asvsRequirements[1], level: 1, status: "Partial" as const },
      { ...asvsRequirements[2], level: 2, status: "Missing" as const },
      { ...asvsRequirements[3], level: 2, status: "N/A" as const },
      { ...asvsRequirements[4], level: 3, status: "Implemented" as const },
    ];
    const opts = { analysisId: "1", targetLevel: 2, onlyGaps: true, language: "en" as const };
    const { scoped, detail } = getExportRequirements(requirements, opts.targetLevel, true);
    assert.equal(scoped.length, 4);
    assert.deepEqual(detail.map(req => req.id), [requirements[1].id, requirements[2].id]);

    exportASVSToCSV(requirements, opts);
    const csv = await savedBlobs.pop()!.text();
    assert.ok(csv.includes("\r\n"));
    assert.ok(csv.includes(requirements[1].id) && csv.includes(requirements[2].id));
    assert.ok(!csv.includes(requirements[0].id) && !csv.includes(requirements[4].id));

    await exportASVSToExcel(requirements, opts);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await savedBlobs.pop()!.arrayBuffer());
    const summary = workbook.getWorksheet("Audit overview")!;
    const detailSheet = workbook.getWorksheet("AVERT ASVS 5.0 Requirements")!;
    const threatSheet = workbook.getWorksheet("STRIDE Threat register")!;
    assert.equal(detailSheet.rowCount, 3);
    assert.equal(detailSheet.getCell("A2").value, requirements[1].id);
    assert.equal(detailSheet.getCell("A3").value, requirements[2].id);
    assert.equal(detailSheet.getRow(2).height, undefined);
    assert.equal(summary.getCell("B10").value, 4);
    assert.equal(summary.getCell("B12").value, 2);
    assert.equal(summary.getCell("C15").value, "50%");
    assert.equal(threatSheet.rowCount, getInitialThreatsForAnalysis("1").length + 1);
    const totalThreats = summary.getRows(1, summary.rowCount)!.find(row => row.getCell(1).value === "Total threats")!;
    assert.equal(totalThreats.getCell(2).value, 4);

    const changed = requirements.map((req, index) => index === 2 ? { ...req, status: "Implemented" as const } : req);
    const changedThreat = { ...getInitialThreatsForAnalysis("1")[0], status: "Open", likelihood: "Frequently", impact: "Critical", risk: "Critical" };
    storage.setItem("atap_threats_1", JSON.stringify([changedThreat]));
    await exportASVSToExcel(changed, opts);
    const updated = new ExcelJS.Workbook();
    await updated.xlsx.load(await savedBlobs.pop()!.arrayBuffer());
    assert.equal(updated.getWorksheet("Audit overview")!.getCell("C15").value, "83%");
    assert.equal(updated.getWorksheet("AVERT ASVS 5.0 Requirements")!.rowCount, 2);
    const updatedThreats = updated.getWorksheet("STRIDE Threat register")!;
    assert.equal(updatedThreats.getCell("G2").value, "Critical");
    const updatedRiskCount = updated.getWorksheet("Audit overview")!.getRows(1, summary.rowCount)!.find(row => row.getCell(1).value === "Open High / Critical")!;
    assert.equal(updatedRiskCount.getCell(2).value, 1);

    storage.setItem("atap_threats_1", "[]");
    await exportASVSToExcel([], { analysisId: "1", language: "en", includeSummary: false, includeRequirements: false });
    const emptyRegister = new ExcelJS.Workbook();
    await emptyRegister.xlsx.load(await savedBlobs.pop()!.arrayBuffer());
    assert.deepEqual(emptyRegister.worksheets.map(sheet => sheet.name), ["STRIDE Threat register"]);
    assert.equal(emptyRegister.worksheets[0].rowCount, 1);
  } finally {
    Object.defineProperty(FileSaver, "saveAs", { configurable: true, value: originalSaveAs });
  }
});

test("findings CSV uses the interface language and protects user text", () => {
  const finding = { id: "F-1", title: "=formula", description: "detail", severity: "High" as const, status: "Closed" as const, asvsRef: "V1.1.1" };
  const slovak = createFindingsCsv([finding], "sk");
  const english = createFindingsCsv([finding], "en");
  assert.match(slovak, /^\uFEFF"ID","Zistenie","Popis","Závažnosť","Stav","Referencia ASVS"/);
  assert.match(english, /^\uFEFF"ID","Finding","Description","Severity","Status","ASVS Reference"/);
  assert.ok(slovak.includes("\"'=formula\"") && english.includes("\"Closed\""));
});

test("generates findings only from current ASVS gaps and preserves matching statuses", () => {
  const requirements = [
    { ...asvsRequirements[0], id: "V1.1.1", title: "Missing control", level: 3, status: "Missing" as const },
    { ...asvsRequirements[1], id: "V1.1.2", title: "Partial control", level: 2, status: "Partial" as const },
    { ...asvsRequirements[2], id: "V1.1.3", title: "Implemented control", status: "Implemented" as const },
  ];
  const existing = [{
    id: "F-OLD",
    title: "Outdated title",
    description: "Outdated description",
    severity: "Low" as const,
    status: "In Progress" as const,
    asvsRef: "V1.1.2",
  }, {
    id: "F-STALE",
    title: "No longer a gap",
    description: "Old finding",
    severity: "High" as const,
    status: "Open" as const,
    asvsRef: "V9.9.9",
  }];

  assert.deepEqual(generateFindingsFromAsvs(requirements, existing), [
    {
      id: "F-V1.1.1",
      title: "Missing control",
      description: requirements[0].description,
      severity: "High",
      status: "Open",
      asvsRef: "V1.1.1",
    },
    {
      id: "F-OLD",
      title: "Partial control",
      description: requirements[1].description,
      severity: "Medium",
      status: "In Progress",
      asvsRef: "V1.1.2",
    },
  ]);
  assert.deepEqual(generateFindingsFromAsvs([], existing), []);
});

test("calculates ASVS coverage consistently with target-level scope and partial weight", () => {
  assert.equal(calculateAsvsCoverage([
    { level: 1, status: "Implemented" },
    { level: 1, status: "Partial" },
    { level: 2, status: "Missing" },
    { level: 2, status: "N/A" },
    { level: 3, status: "Implemented" }
  ], 2), 50);
  assert.equal(calculateAsvsCoverage([{ level: 1, status: "N/A" }]), 0);
});

test("identifies sections whose requirements start above the selected ASVS level", () => {
  const section = asvsRequirements.filter(requirement => requirement.sectionId === "V3.1");
  assert.equal(getFirstHigherAsvsLevel(section, 1), 3);
  assert.equal(getFirstHigherAsvsLevel(section, 2), 3);
  assert.equal(getFirstHigherAsvsLevel(section, 3), undefined);
  assert.equal(getFirstHigherAsvsLevel(section, "all"), undefined);
  assert.equal(getFirstHigherAsvsLevel([], 2), undefined);
  assert.equal(getFirstHigherAsvsLevel([{ level: 3 }, { level: 2 }], 1), 2);
  assert.equal(getFirstHigherAsvsLevel([{ level: 1 }, { level: 3 }], 2), undefined);
});

test("uses a stricter production CSP and development-only Vite allowances", () => {
  const productionPolicy = getContentSecurityPolicy(false);
  const developmentPolicy = getContentSecurityPolicy(true);
  assert.match(productionPolicy, /object-src 'none'/);
  assert.doesNotMatch(productionPolicy, /unsafe-eval|localhost/);
  assert.match(developmentPolicy, /unsafe-eval/);
  assert.match(developmentPolicy, /unsafe-inline/);
  assert.match(developmentPolicy, /ws:\/\/localhost:3000/);
  assert.match(developmentPolicy, /ws:\/\/127\.0\.0\.1:24678/);
  assert.doesNotMatch(getContentSecurityPolicy(false, false), /frame-ancestors/);
});

test("Apache deployment policy matches the production CSP and blocks identified crawlers before routing", () => {
  const config = readFileSync(new URL("../../deploy/websupport.htaccess", import.meta.url), "utf8");
  const csp = config.match(/^Header always set Content-Security-Policy "([^"]+)"$/m)?.[1];
  assert.equal(csp, `${getContentSecurityPolicy(false, false)}; frame-ancestors 'none'`);
  assert.match(config, /^Header always set X-Robots-Tag "noindex, nofollow, noarchive"$/m);
  const userAgentPattern = config.match(/^RewriteCond %\{HTTP_USER_AGENT\} (\([^\n]+\)) \[NC\]$/m)?.[1];
  assert.ok(userAgentPattern);
  const bots = new RegExp(userAgentPattern, "i");
  for (const agent of ["Googlebot", "GPTBot", "ClaudeBot", "ChatGPT-User", "Perplexity-User", "Claude-Web", "BingPreview crawler"]) {
    assert.match(agent, bots);
  }
  assert.doesNotMatch("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36", bots);
  assert.match(config, /RewriteCond %\{HTTP_USER_AGENT\}[^\n]*\nRewriteRule \^ - \[F,L\]/);
  assert.ok(config.indexOf("RewriteRule ^ - [F,L]") < config.indexOf("RewriteRule ^assets/ - [L]"));
});

test("loads only well-formed local activity log entries", () => {
  const valid = JSON.stringify([{ id: "1", action: "Renamed project", user: "Local user", time: "Just now" }]);
  assert.equal(parseActivityLogs(valid).length, 1);
  assert.deepEqual(parseActivityLogs("{invalid"), []);
  assert.deepEqual(parseActivityLogs(JSON.stringify([{ id: 1, action: "Malformed" }])), []);
});

test("stores a trimmed local profile name and rejects blank names", () => {
  assert.equal(getCurrentUserName(), "Local user");
  setCurrentUserName("  Peter  ");
  assert.equal(getCurrentUserName(), "Peter");
  assert.throws(() => setCurrentUserName("   "), /cannot be empty/);
});

test("compares removed ASVS requirements, threat details and version settings", () => {
  const requirement = asvsRequirements[0];
  const anotherRequirement = asvsRequirements[1];
  const threat = {
    id: "TR-1",
    title: "Test threat",
    description: "Original description",
    stride: "Spoofing",
    likelihood: "Unlikely",
    impact: "Moderate",
    risk: "Low",
    status: "Open",
    mitigation: "MFA",
    componentIds: ["api"],
    asvsRefs: [requirement.id],
  };
  const removedThreat = { ...threat, id: "TR-REMOVED" };
  const addedThreat = { ...threat, id: "TR-ADDED" };
  const baseSnapshot: AnalysisVersionSnapshot = {
    version: "1.0",
    createdAt: "2026-01-01T00:00:00.000Z",
    createdBy: "Test",
    status: "Final",
    asvsLevel: "2",
    metrics: { asvsCoverage: 0, totalOpenThreats: 1, criticalRisks: 0, openFindings: 0, totalImplemented: 0, totalReqs: 2 },
    data: {
      asvsReqs: [{ ...requirement, status: "Missing", notes: "old" }, anotherRequirement],
      threats: [threat, removedThreat],
      targetLevel: 2,
      systemType: "web",
      architecture: { components: [{ id: "api", name: "API" }], flows: [] },
    },
  };
  const nextSnapshot: AnalysisVersionSnapshot = {
    ...baseSnapshot,
    version: "2.0",
    data: {
      ...baseSnapshot.data,
      asvsReqs: [{ ...requirement, status: "Implemented", notes: "verified" }],
      threats: [{ ...threat, description: "Updated description", likelihood: "Probably", componentIds: ["gateway"] }, addedThreat],
      targetLevel: 3,
      systemType: "api",
      architecture: { components: [{ id: "gateway", name: "Gateway" }], flows: [] },
    },
  };

  const diff = computeVersionDiff(baseSnapshot, nextSnapshot);
  assert.ok(diff.asvsDiffs.some(item => item.id === anotherRequirement.id && item.changeType === "removed"));
  assert.ok(diff.asvsDiffs.some(item => item.id === requirement.id && item.changes?.some(change => change.field === "notes")));
  const threatDiff = diff.threatDiffs.find(item => item.id === threat.id);
  assert.ok(threatDiff?.changes?.some(change => change.field === "description"));
  assert.ok(threatDiff?.changes?.some(change => change.field === "likelihood"));
  assert.ok(threatDiff?.changes?.some(change => change.field === "componentIds"));
  assert.ok(diff.threatDiffs.some(item => item.id === "TR-REMOVED" && item.changeType === "removed" && item.changes?.some(change => change.field === "description")));
  assert.ok(diff.threatDiffs.some(item => item.id === "TR-ADDED" && item.changeType === "added"));
  assert.ok(diff.settingsDiffs.some(item => item.field === "targetLevel"));
  assert.ok(diff.settingsDiffs.some(item => item.field === "systemType"));
  assert.ok(diff.settingsDiffs.some(item => item.field === "architectureComponents"));

  const englishDiff = computeVersionDiff(baseSnapshot, nextSnapshot, "en");
  assert.equal(englishDiff.totalChangesCount, diff.totalChangesCount);
  assert.deepEqual(englishDiff.asvsDiffs.find(item => item.id === requirement.id)?.changes?.find(change => change.field === "notes"), {
    field: "notes", label: "Notes", oldValue: "old", newValue: "verified",
  });

  const unnamed = { ...baseSnapshot, data: { ...baseSnapshot.data, architecture: {
    components: [{ id: "api" }], flows: [{ id: "flow", from: "api", to: "db" }],
  } } };
  const named = { ...unnamed, data: { ...unnamed.data, architecture: {
    components: [{ id: "api", name: "Unnamed" }], flows: [{ id: "flow", from: "api", to: "db", protocol: "no protocol" }],
  } } };
  for (const language of ["sk", "en"] as const) {
    const localized = computeVersionDiff(unnamed, named, language);
    assert.ok(localized.settingsDiffs.some(item => item.field === "architectureComponents"));
    assert.ok(localized.settingsDiffs.some(item => item.field === "architectureFlows"));
  }
});

test("suggests ASVS controls from STRIDE threat details", () => {
  const injectionSuggestions = suggestThreatAsvsRequirements(
    "Tampering",
    "SQL injection in search",
    "An attacker injects SQL into a database query through the search input."
  );
  assert.ok(injectionSuggestions.some(suggestion => suggestion.id === "V1.2.4"));

  const bruteForceSuggestions = suggestThreatAsvsRequirements(
    "Spoofing",
    "Brute force against admin login",
    "Credential stuffing may compromise administrator accounts."
  );
  assert.ok(bruteForceSuggestions.some(suggestion => suggestion.sectionName.toLowerCase().includes("authentication")));
  assert.ok(bruteForceSuggestions.length <= 5);
  assert.deepEqual(suggestThreatAsvsRequirements("Spoofing", "", ""), []);
});

test("generates contextual STRIDE suggestions for cross-zone flows without duplicates", () => {
  const flows: ArchitectureThreatFlow[] = [{
    id: "flow-1",
    from: "client",
    to: "api",
    dataClassification: "Restricted",
    encrypted: true
  }];
  const components: ArchitectureThreatComponent[] = [
    { id: "client", name: "Client", zoneId: "internet" },
    { id: "api", name: "API", zoneId: "internal" }
  ];
  const zones: ArchitectureThreatZone[] = [
    { id: "internet", name: "Internet" },
    { id: "internal", name: "Internal" }
  ];

  const first = syncArchitectureThreats([], flows, components, zones);
  const second = syncArchitectureThreats(first, flows, components, zones);

  assert.deepEqual(first.map(threat => threat.architectureFlowStride), [
    "Elevation of Privilege",
    "Denial of Service",
    "Spoofing",
    "Repudiation"
  ]);
  assert.ok(first.every(threat => threat.architectureFlowId === "flow-1"));
  assert.ok(first.every(threat => JSON.stringify(threat.componentIds) === JSON.stringify(["client", "api"])));
  assert.ok(first.every(threat => threat.impact === "Critical" && threat.risk === "High"));
  assert.ok(first.every(threat => threat.architectureReviewed === false));
  assert.equal(second.length, first.length);
});

test("updates and removes generated threats with their boundary flow while preserving manual threats", () => {
  const flow: ArchitectureThreatFlow = {
    id: "flow-1",
    from: "client",
    to: "api",
    dataClassification: "Confidential",
    encrypted: false
  };
  const components: ArchitectureThreatComponent[] = [
    { id: "client", name: "Client", zoneId: "internet" },
    { id: "api", name: "API", zoneId: "internal" }
  ];
  const zones: ArchitectureThreatZone[] = [
    { id: "internet", name: "Internet" },
    { id: "internal", name: "Internal" }
  ];
  const manualThreat: Threat = {
    id: "TR-100",
    title: "Manual threat",
    description: "Manually recorded",
    stride: "Spoofing",
    likelihood: "Unlikely",
    impact: "Minor",
    risk: "Low",
    status: "Open",
    mitigation: ""
  };
  const generated = syncArchitectureThreats([manualThreat], [flow], components, zones);
  const resolved = syncArchitectureThreats(generated, [flow], [
    components[0],
    { ...components[1], zoneId: "internet" }
  ], zones);

  assert.equal(generated.length, 7);
  assert.match(generated.find(threat => threat.architectureFlowStride === "Tampering")?.description ?? "", /unencrypted/);
  assert.deepEqual(resolved, [manualThreat]);
});

test("preserves reviewed customized architecture scenarios and removes obsolete generated scenarios", () => {
  const flow: ArchitectureThreatFlow = {
    id: "flow-1",
    from: "client",
    to: "api",
    dataClassification: "Confidential",
    encrypted: true,
    authenticated: true
  };
  const components: ArchitectureThreatComponent[] = [
    { id: "client", name: "Client", zoneId: "internet" },
    { id: "api", name: "API", zoneId: "internal" }
  ];
  const zones: ArchitectureThreatZone[] = [
    { id: "internet", name: "Internet" },
    { id: "internal", name: "Internal" }
  ];
  const generated = syncArchitectureThreats([], [flow], components, zones);
  const editedThreat: Threat = {
    ...generated[0],
    title: "Reviewed title",
    architectureReviewed: true,
    architectureCustomized: true
  };
  const synced = syncArchitectureThreats([editedThreat, ...generated.slice(1)], [flow], components, zones);

  assert.equal(synced[0].title, "Reviewed title");
  assert.equal(synced[0].architectureReviewed, true);
  assert.equal(synced[0].architectureCustomized, true);
  assert.equal(synced.length, generated.length);
});

test("recommends flow threats based on authentication, encryption, and classification", () => {
  assert.deepEqual(getSuggestedStrideCategories({
    id: "secure",
    from: "client",
    to: "api",
    dataClassification: "Public",
    encrypted: true,
    authenticated: true
  }), ["Elevation of Privilege", "Denial of Service"]);
  assert.ok(getSuggestedStrideCategories({
    id: "sensitive",
    from: "client",
    to: "api",
    dataClassification: "Restricted",
    encrypted: false,
    authenticated: false
  }).includes("Information Disclosure"));
});

test("routes parallel flows around each other and identifies layout overlaps", () => {
  const from = { id: "a", name: "A", x: 0, y: 0, width: 190, height: 100 };
  const to = { id: "b", name: "B", x: 400, y: 0, width: 190, height: 100 };
  const firstPath = getFlowPathGeometry(from, to, 0, 2);
  const secondPath = getFlowPathGeometry(from, to, 1, 2);
  const reversePath = getFlowPathGeometry(to, from, 1, 2);
  assert.ok(firstPath && secondPath);
  assert.ok(reversePath);
  assert.notEqual(firstPath.path, secondPath.path);
  assert.notEqual(firstPath.labelY, secondPath.labelY);
  assert.notEqual(firstPath.labelY, reversePath.labelY);
  assert.equal(getFlowPathGeometry(from, from), null);
  const detour = getFlowPathGeometry(from, to, 0, 1, [{
    id: "obstacle",
    name: "Obstacle",
    x: 260,
    y: 20,
    width: 80,
    height: 60
  }]);
  assert.ok(detour);
  assert.deepEqual(detour.obstructedComponentIds, []);
  assert.notEqual(detour.labelY, (from.y + to.y) / 2 + from.height / 2);

  const issues = getDiagramLayoutIssues(
    [{ ...from, id: "zone-1" }, { ...to, id: "zone-2", x: 100 }],
    [from, { ...to, x: 100 }]
  );
  assert.equal(issues.overlappingZones.length, 1);
  assert.equal(issues.overlappingComponents.length, 1);
});

test("calculates architecture threat risk using the same threat-register scale", () => {
  assert.equal(calculateThreatRisk("Unlikely", "Critical"), "High");
  assert.equal(calculateThreatRisk("Frequently", "Critical"), "Critical");
  assert.equal(calculateThreatRisk("Exceptionally", "Minor"), "Very Low");
  assert.equal(calculateThreatRisk("Unlikely", "Minor"), "Low");
  assert.equal(calculateThreatRisk("Unlikely", "Moderate"), "Medium");
  assert.equal(calculateThreatRisk("Probably", "Critical"), "Critical");
});

test("uses consistent threat counts and avoids reusing IDs after deletions", () => {
  const summary = summarizeThreats([
    { status: "Open", risk: "High" },
    { status: "Open", risk: "Critical" },
    { status: "Mitigated", risk: "Critical" },
    { status: "Accepted", risk: "High" },
    { status: "Remediated", risk: "Low" }
  ]);
  assert.deepEqual(summary, { total: 5, open: 2, openHighOrCritical: 2, mitigated: 1 });
  assert.equal(getNextThreatId([{ id: "TR-001" }, { id: "TR-004" }, { id: "ATAP-flow-DOS" }]), "TR-005");
  assert.equal(getNextThreatId([]), "TR-001");
  assert.equal(getInitialThreatsForAnalysis("1").length, 4);
  assert.deepEqual(getInitialThreatsForAnalysis("new-project"), []);
});

after(() => {
  if (originalLocalStorage === undefined) delete (globalThis as { localStorage?: Storage }).localStorage;
  else Object.defineProperty(globalThis, "localStorage", { configurable: true, value: originalLocalStorage });
  if (originalWindow === undefined) delete (globalThis as { window?: Window }).window;
  else Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
});
