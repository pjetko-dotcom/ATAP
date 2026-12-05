import assert from "node:assert/strict";
import { test } from "node:test";
import type { AnalysisVersionSnapshot } from "../types/versioning";
import { captureVersionWorkspace, commitVersionWrites, versionRestoreWrites, VERSION_WORKSPACE_KEYS } from "./versionWorkspace";

class MemoryStorage {
  data = new Map<string, string>();
  failOnce: string | null = null;
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) {
    if (this.failOnce === key) { this.failOnce = null; throw new Error("quota"); }
    this.data.set(key, value);
  }
  removeItem(key: string) {
    if (this.failOnce === key) { this.failOnce = null; throw new Error("remove failed"); }
    this.data.delete(key);
  }
}

const storage = (s: MemoryStorage) => s as unknown as Storage;

function snapshot(s: MemoryStorage): AnalysisVersionSnapshot {
  const { values, data } = captureVersionWorkspace(storage(s), "one");
  return {
    version: "1.0", createdAt: "", createdBy: "", status: "Final", asvsLevel: "2",
    metrics: { asvsCoverage: 0, totalOpenThreats: 0, criticalRisks: 0, openFindings: 0, totalImplemented: 0, totalReqs: 0 },
    data,
    workspace: {
      format: 1, values,
      metadata: { name: "Original", systemType: "api", asvsLevel: "2", businessOwners: "Team", demoScenario: null },
    },
  };
}

test("snapshot restores all captured values and removes keys absent at capture", () => {
  const s = new MemoryStorage();
  const requirement = { id: "V1", status: "N/A", assessmentModelVersion: "1.4", triageRuleIds: ["rule"], triagePreviousStatus: "Partial" };
  const architecture = { components: [{ id: "c", zoneId: "z", custom: true }], flows: [{ id: "f", encrypted: true }], zones: [{ id: "z", x: 42 }] };
  const captured: Record<string, string> = {
    asvsReqs: JSON.stringify([requirement]), triageAnswers: '{"q":false}',
    asvsPhase: "targeted", targetLevel: "all", architecture: JSON.stringify(architecture),
    context: '{"businessPurpose":"Original"}', threats: '[{"id":"t"}]',
    findings: '[{"id":"f","status":"Closed"}]', categorization: '{"q":"yes"}',
    logs: '[{"id":"l"}]', legacyAsvsReqs: "[]", activeRequirement: "V1",
    viewPreferences: '{"filter":"all"}', panelLocked: "true",
  };
  for (const [name, raw] of Object.entries(captured)) {
    s.setItem(VERSION_WORKSPACE_KEYS[name as keyof typeof VERSION_WORKSPACE_KEYS] + "one", raw);
  }
  s.setItem("atap_analyses", '{"history":"untouched"}');
  s.setItem("atap_findings_two", "other analysis");
  const snap = snapshot(s);
  assert.deepEqual(snap.data.architecture, architecture);
  assert.deepEqual(snap.data.asvsReqs, [requirement]);
  assert.equal(snap.data.asvsPhase, "targeted");
  for (const prefix of Object.values(VERSION_WORKSPACE_KEYS)) s.setItem(prefix + "one", "stale");
  commitVersionWrites(storage(s), versionRestoreWrites(snap, "one"));
  for (const [name, raw] of Object.entries(captured)) {
    assert.equal(s.getItem(VERSION_WORKSPACE_KEYS[name as keyof typeof VERSION_WORKSPACE_KEYS] + "one"), raw);
  }
  assert.equal(s.getItem("atap_analyses"), '{"history":"untouched"}');
  assert.equal(s.getItem("atap_findings_two"), "other analysis");

  const missing = new MemoryStorage();
  const missingSnapshot = snapshot(missing);
  s.setItem("atap_asvs_phase_one", "deep");
  s.setItem("atap_findings_one", "stale");
  commitVersionWrites(storage(s), versionRestoreWrites(missingSnapshot, "one"));
  assert.equal(s.getItem("atap_asvs_phase_one"), null);
  assert.equal(s.getItem("atap_findings_one"), null);
});

test("incomplete and corrupt historical snapshots cannot be restored", () => {
  const s = new MemoryStorage();
  const snap = snapshot(s);
  const legacy = { ...snap, workspace: undefined };
  assert.throws(() => versionRestoreWrites(legacy, "one"), /incomplete/);
  delete snap.workspace!.values.architecture;
  assert.throws(() => versionRestoreWrites(snap, "one"), /architecture/);
  snap.workspace!.values.architecture = "{";
  assert.throws(() => versionRestoreWrites(snap, "one"), SyntaxError);
  s.setItem("atap_asvs_phase_one", "unknown");
  assert.throws(() => snapshot(s), /phase/);
});

test("failed writes or removals roll back data and analysis history", () => {
  for (const failingKey of ["atap_findings_one", "atap_analyses"]) {
    const s = new MemoryStorage();
    const snap = snapshot(s);
    s.setItem("atap_asvs_v5_one", '[{"id":"current"}]');
    s.setItem("atap_findings_one", '[{"id":"current"}]');
    s.setItem("atap_analyses", "history before");
    const before = new Map(s.data);
    const writes = versionRestoreWrites(snap, "one");
    writes.set("atap_analyses", "history after");
    s.failOnce = failingKey;
    assert.throws(() => commitVersionWrites(storage(s), writes), /failed|quota/);
    assert.deepEqual(s.data, before);
  }
});

test("rollback failure is surfaced instead of reporting success", () => {
  const s = new MemoryStorage();
  s.setItem("a", "old");
  const store = storage(s);
  let count = 0;
  store.setItem = () => { if (++count >= 2) throw new Error("unavailable"); };
  assert.throws(() => commitVersionWrites(store, new Map([["a", "new"], ["b", "new"]])), /rollback was incomplete/);
});
