import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { LanguageProvider } from "../context/LanguageContext";
import type { AnalysisVersionSnapshot } from "../types/versioning";
import { HistoricalSnapshotView } from "./HistoricalSnapshotView";

test("historical view renders captured values and identifies unavailable or absent fields", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true, value: { getItem: () => "en" },
  });
  try {
    const snapshot: AnalysisVersionSnapshot = {
      version: "1.0", createdAt: "", createdBy: "", status: "Final", asvsLevel: "2",
      metrics: { asvsCoverage: 0, totalOpenThreats: 0, criticalRisks: 0, openFindings: 0, totalImplemented: 0, totalReqs: 0 },
      data: { architecture: { zones: [{ id: "historic-zone" }] } },
      workspace: {
        format: 1, values: { findings: null },
        metadata: { name: "Old", businessOwners: "", asvsLevel: "2", systemType: "api", demoScenario: null },
      },
    };
    const html = renderToStaticMarkup(<LanguageProvider><HistoricalSnapshotView snapshot={snapshot} /></LanguageProvider>);
    assert.match(html, /historic-zone/);
    assert.match(html, /Findings — not stored/);
    assert.match(html, /ASVS requirements — unavailable/);
    assert.match(html, /Missing data cannot be inferred/);
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
