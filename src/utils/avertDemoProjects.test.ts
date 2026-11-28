import assert from "node:assert/strict";
import { test } from "node:test";
import { asvsRequirements, asvsTriageQuestions, getRequirementsForTriage, type ASVSRequirement } from "../data/asvsData";
import { AVERT_DEMO_DATE, createAvertDemoProjects } from "../data/avertDemoProjects";
import { evaluateProjectCategorization, projectCategorizationQuestions } from "../data/projectCategorizationData";
import type { ArchComponent, DataFlow, TrustZone } from "../components/ArchitectureModel";
import { calculateAsvsCoverage } from "./asvsMetrics";
import { restoreBackup, validateBackup } from "./backupRestore";
import { generateFindingsFromAsvs, isFinding } from "./findings";
import { calculateThreatRisk, syncArchitectureThreats, type Threat } from "./threatModel";
import { getTraceComponents } from "./architectureTraceability";

type Requirement = ASVSRequirement;
type Model = { components: ArchComponent[]; flows: DataFlow[]; zones: TrustZone[] };

test("demo factory is deterministic, independent and does not access storage", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get: () => { throw new Error("storage access"); } });
  try {
    const first = createAvertDemoProjects();
    const second = createAvertDemoProjects();
    assert.deepEqual(first, second);
    assert.deepEqual(first.map(item => item.project.demoScenario), ["avert-backend", "avert-local"]);
    assert.ok(first.every(item => item.project.createdAt === AVERT_DEMO_DATE && item.exportedAt === AVERT_DEMO_DATE));
    assert.equal(AVERT_DEMO_DATE, "2026-11-28T10:00:00.000Z");
    assert.equal(new Set(first.map(item => item.project.id)).size, 2);
    first[0].project.name = "Changed";
    assert.notEqual(first[0].project.name, second[0].project.name);
    (first[0].asvsReqs![0] as Requirement).notes = "Changed";
    assert.notEqual((first[0].asvsReqs![0] as Requirement).notes, (second[0].asvsReqs![0] as Requirement).notes);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("ASVS traceability lists the actual model components and rejects malformed models", () => {
  for (const project of createAvertDemoProjects()) {
    const model = project.architecture as unknown as Model;
    assert.deepEqual(getTraceComponents(model), model.components.map(({ id, name }) => ({ id, name })));
  }
  assert.deepEqual(getTraceComponents(undefined), []);
  assert.deepEqual(getTraceComponents({}), []);
  assert.throws(() => getTraceComponents({ components: [{ id: "broken" }] }));
  assert.throws(() => getTraceComponents({ components: "invalid" }));
});

test("categorization choices cover every question and recommend L2", () => {
  for (const project of createAvertDemoProjects()) {
    const answers = project.categorizationAnswers!;
    for (const [id, value] of Object.entries(answers)) {
      assert.ok(projectCategorizationQuestions.find(question => question.id === id)?.options.some(option => option.id === value));
    }
    assert.equal(Object.keys(answers).length, projectCategorizationQuestions.length);
    assert.match(String(project.context?.businessPurpose), /predpokladá prístup ku kódu/);
    assert.equal(evaluateProjectCategorization(answers).recommendedLevel, "2");
  }
});

test("single and full backups validate and restore all project data", () => {
  const projects = createAvertDemoProjects();
  const archive = { backupFormatVersion: "1.1", type: "atap_full_backup", exportedAt: projects[0].exportedAt, projectsCount: 2, projects };
  for (const project of projects) assert.equal(validateBackup(JSON.stringify(project)), null);
  const json = JSON.stringify(archive);
  assert.equal(validateBackup(json), null);
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, String(value)); },
    removeItem: (key: string) => { data.delete(key); },
  };
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { dispatchEvent: () => true } });
  try {
    assert.equal(restoreBackup(json, "overwrite").importedCount, 2);
    for (const project of projects) {
      const id = project.project.id;
      assert.deepEqual(JSON.parse(data.get(`atap_architecture_${id}`)!), project.architecture);
      assert.deepEqual(JSON.parse(data.get(`atap_threats_${id}`)!), project.threats);
      assert.deepEqual(JSON.parse(data.get(`atap_asvs_v5_${id}`)!), project.asvsReqs);
      assert.deepEqual(JSON.parse(data.get(`atap_findings_${id}`)!), project.findings);
      assert.deepEqual(JSON.parse(data.get(`atap_triage_v5_${id}`)!), project.triageAnswers);
      assert.deepEqual(JSON.parse(data.get(`atap_project_categorization_${id}`)!), project.categorizationAnswers);
      assert.equal(JSON.parse(data.get(`atap_asvs_target_level_${id}`)!), 2);
    }
    const restored = JSON.parse(data.get("atap_analyses")!);
    assert.deepEqual(new Set(restored.map((p: { demoScenario: string }) => p.demoScenario)), new Set(["avert-backend", "avert-local"]));
  } finally {
    if (oldStorage) Object.defineProperty(globalThis, "localStorage", oldStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
    if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("models, risks, ASVS, findings and triage remain cross-linked after STRIDE synchronization", () => {
  for (const project of createAvertDemoProjects()) {
    const model = project.architecture as unknown as Model;
    const threats = project.threats as Threat[];
    const requirements = project.asvsReqs as Requirement[];
    const components = new Set(model.components.map(component => component.id));
    const zones = new Set(model.zones.map(zone => zone.id));
    const flows = new Map(model.flows.map(item => [item.id, item]));
    const reqs = new Map(requirements.map(req => [req.id, req]));
    assert.equal(reqs.size, asvsRequirements.length);
    assert.equal(new Set(threats.map(threat => threat.id)).size, threats.length);
    assert.equal(new Set(model.flows.map(item => item.id)).size, model.flows.length);
    assert.equal(new Set(model.components.map(item => item.id)).size, model.components.length);
    assert.equal(new Set(model.zones.map(item => item.id)).size, model.zones.length);
    assert.equal(project.targetLevel, 2);
    assert.equal(calculateAsvsCoverage(requirements, 2), 0);
    assert.ok(requirements.some(req => req.status === "Pending"));
    assert.ok(requirements.every(req => req.status !== "Implemented"));
    for (const component of model.components) assert.ok(zones.has(component.zoneId));
    for (const flow of model.flows) {
      assert.ok(components.has(flow.from));
      assert.ok(components.has(flow.to));
    }
    assert.deepEqual(new Set(threats.map(threat => threat.stride)), new Set([
      "Spoofing", "Tampering", "Repudiation", "Information Disclosure", "Denial of Service", "Elevation of Privilege",
    ]));
    assert.ok(threats.some(threat => threat.risk === "High"));
    for (const threat of threats) {
      const flow = flows.get(threat.architectureFlowId!);
      assert.ok(flow);
      assert.equal(threat.architectureFlowStride, threat.stride);
      assert.equal(threat.risk, calculateThreatRisk(threat.likelihood, threat.impact));
      assert.deepEqual(threat.componentIds, [flow.from, flow.to]);
      assert.ok(threat.asvsRefs?.length);
      for (const ref of threat.asvsRefs!) {
        const req = reqs.get(ref);
        assert.ok(req, ref);
        assert.notEqual(req.status, "N/A");
        for (const component of threat.componentIds!) assert.ok(req.traceability.some(trace => trace.id === component));
      }
    }
    assert.deepEqual(syncArchitectureThreats(threats, model.flows, model.components, model.zones), threats);
    for (const req of requirements) {
      assert.ok(asvsRequirements.some(canonical => canonical.id === req.id));
      for (const trace of req.traceability) assert.ok(components.has(trace.id));
      if (req.status === "N/A") assert.ok(req.triageReason && req.notes);
    }
    for (const [id, answer] of Object.entries(project.triageAnswers!)) {
      const question = asvsTriageQuestions.find(item => item.id === id);
      assert.ok(question);
      if (!answer) for (const reqId of getRequirementsForTriage(question)) assert.equal(reqs.get(reqId)?.status, "N/A");
    }
    const evaluated = requirements.filter((req): req is ASVSRequirement => req.status === "Missing" || req.status === "Partial");
    assert.deepEqual(new Set(generateFindingsFromAsvs(evaluated, []).map(item => item.asvsRef)),
      new Set(project.findings!.map(item => item.asvsRef)));
    for (const finding of project.findings!) {
      assert.ok(isFinding(finding));
      assert.ok(threats.some(threat => threat.asvsRefs?.includes(finding.asvsRef)));
      assert.equal(reqs.get(finding.asvsRef)?.status, "Missing");
    }
  }
});
