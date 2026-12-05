import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { useAnalyses } from "./useAnalyses";

class MemoryStorage {
  data = new Map<string, string>();
  failOnce: string | null = null;
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) {
    if (this.failOnce === key) { this.failOnce = null; throw new Error("quota"); }
    this.data.set(key, value);
  }
  removeItem(key: string) { this.data.delete(key); }
}

test("finalize and clone preserve complete state, history, and fail atomically", () => {
  const storage = new MemoryStorage();
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const events: string[] = [];
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  Object.defineProperty(globalThis, "window", {
    configurable: true, value: { dispatchEvent: (event: Event) => { events.push(event.type); return true; } },
  });
  try {
    storage.setItem("atap_analyses", JSON.stringify([{
      id: "p", name: "Original", systemType: "api", asvsLevel: "2", businessOwners: "Team",
      createdAt: "date", status: "Draft", currentVersion: "1.0", versions: [],
    }]));
    storage.setItem("atap_asvs_v5_p", JSON.stringify([{
      id: "V1", level: 1, status: "N/A", assessmentModelVersion: "1.4",
      triageRuleIds: ["rule"], triagePreviousStatus: "Partial",
    }]));
    storage.setItem("atap_architecture_p", '{"components":[],"flows":[],"zones":[{"id":"z"}]}');
    storage.setItem("atap_asvs_phase_p", "targeted");
    storage.setItem("atap_asvs_target_level_p", "all");
    storage.setItem("atap_logs_v5_p", '[{"id":"original"}]');

    let hook!: ReturnType<typeof useAnalyses>;
    function App() { hook = useAnalyses(); return null; }
    renderToString(createElement(App));
    const beforeFinalize = new Map(storage.data);
    storage.failOnce = "atap_analyses";
    assert.throws(() => hook.finalizeVersion("p", {}), /quota/);
    assert.deepEqual(storage.data, beforeFinalize);
    const final = hook.finalizeVersion("p", {});
    assert.equal(final.workspace?.values.asvsPhase, "targeted");
    assert.deepEqual(final.data.architecture?.zones, [{ id: "z" }]);
    storage.setItem("atap_findings_p", '[{"id":"stale"}]');
    storage.setItem("atap_asvs_phase_p", "deep");
    const before = new Map(storage.data);
    storage.failOnce = "atap_analyses";
    assert.throws(() => hook.createNewVersion("p", "1.1", { cloneFromVersion: "1.0" }), /quota/);
    assert.deepEqual(storage.data, before);
    assert.equal(hook.createNewVersion("p", "1.1", { cloneFromVersion: "1.0" }), true);
    assert.equal(storage.getItem("atap_findings_p"), null);
    assert.equal(storage.getItem("atap_asvs_phase_p"), "targeted");
    assert.equal(storage.getItem("atap_asvs_target_level_p"), "all");
    assert.equal(JSON.parse(storage.getItem("atap_asvs_v5_p")!)[0].triagePreviousStatus, "Partial");
    const analysis = JSON.parse(storage.getItem("atap_analyses")!)[0];
    assert.equal(analysis.currentVersion, "1.1");
    assert.equal(analysis.versions.length, 1);
    assert.equal(JSON.parse(storage.getItem("atap_logs_v5_p")!)[1].id, "original");
    assert.ok(events.includes("atap_backup_restored"));
    assert.throws(() => hook.createNewVersion("p", "1.2", { cloneFromVersion: "missing" }), /not found/);
  } finally {
    if (previousStorage) Object.defineProperty(globalThis, "localStorage", previousStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
