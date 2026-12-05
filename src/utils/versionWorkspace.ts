import type { AnalysisVersionSnapshot, VersionSnapshotData } from "../types/versioning";

// These suffixes are intentionally explicit: global preferences and version history
// must never be replaced when cloning an analysis.
export const VERSION_WORKSPACE_KEYS = {
  asvsReqs: "atap_asvs_v5_",
  legacyAsvsReqs: "atap_asvs_",
  triageAnswers: "atap_triage_v5_",
  asvsPhase: "atap_asvs_phase_",
  targetLevel: "atap_asvs_target_level_",
  context: "atap_context_",
  architecture: "atap_architecture_",
  threats: "atap_threats_",
  categorization: "atap_project_categorization_",
  findings: "atap_findings_",
  logs: "atap_logs_v5_",
  activeRequirement: "atap_active_req_v5_",
  viewPreferences: "atap_asvs_view_v1_",
  panelLocked: "atap_analysis_panel_locked_",
} as const;

type WorkspaceKey = keyof typeof VERSION_WORKSPACE_KEYS;
type Values = Record<string, string | null>;
const rawKeys: WorkspaceKey[] = ["asvsPhase", "targetLevel", "activeRequirement", "panelLocked"];

export function captureVersionWorkspace(storage: Storage, analysisId: string): {
  values: Values;
  data: VersionSnapshotData;
} {
  const values: Values = {};
  const data: Record<string, unknown> = {};
  for (const [name, prefix] of Object.entries(VERSION_WORKSPACE_KEYS)) {
    const raw = storage.getItem(prefix + analysisId);
    values[name] = raw;
    if (raw === null) continue;
    if (name === "asvsPhase") {
      if (!["initial", "targeted", "deep"].includes(raw)) throw new Error("Invalid ASVS phase in workspace.");
      data[name] = raw;
    } else if (name === "targetLevel") {
      if (!["1", "2", "3", "all"].includes(raw)) throw new Error("Invalid ASVS target level in workspace.");
      data[name] = raw === "all" ? raw : Number(raw);
    } else if (!rawKeys.includes(name as WorkspaceKey)) {
      data[name] = JSON.parse(raw);
    }
  }
  for (const name of ["asvsReqs", "legacyAsvsReqs", "threats", "findings", "logs"]) {
    if (data[name] !== undefined && !Array.isArray(data[name])) {
      throw new Error(`Invalid ${name} in workspace.`);
    }
  }
  for (const name of ["context", "architecture", "triageAnswers", "categorization", "viewPreferences"]) {
    if (data[name] !== undefined && (data[name] === null || typeof data[name] !== "object" || Array.isArray(data[name]))) {
      throw new Error(`Invalid ${name} in workspace.`);
    }
  }
  return { values, data: data as VersionSnapshotData };
}

export function versionRestoreWrites(snapshot: AnalysisVersionSnapshot, analysisId: string): Map<string, string | null> {
  const workspace = snapshot.workspace;
  if (!workspace || workspace.format !== 1 || !workspace.values || !workspace.metadata) {
    throw new Error("This historical snapshot is incomplete and cannot be restored safely.");
  }
  const metadata = workspace.metadata;
  if (typeof metadata.name !== "string" || typeof metadata.businessOwners !== "string" ||
      typeof metadata.systemType !== "string" || typeof metadata.asvsLevel !== "string" ||
      ![null, "avert-backend", "avert-local"].includes(metadata.demoScenario)) {
    throw new Error("This snapshot has incomplete analysis metadata.");
  }
  const writes = new Map<string, string | null>();
  for (const [name, prefix] of Object.entries(VERSION_WORKSPACE_KEYS)) {
    if (!Object.prototype.hasOwnProperty.call(workspace.values, name) ||
        (workspace.values[name] !== null && typeof workspace.values[name] !== "string")) {
      throw new Error(`This snapshot is missing workspace state: ${name}.`);
    }
    writes.set(prefix + analysisId, workspace.values[name]);
  }
  // Validate captured payloads as well as presence before writing anything.
  const simulatedStorage = {
    getItem: (key: string) => writes.get(key) ?? null,
  } as Storage;
  captureVersionWorkspace(simulatedStorage, analysisId);
  return writes;
}

/** Apply all writes, rolling back earlier changes on failure. */
export function commitVersionWrites(storage: Storage, writes: Map<string, string | null>): void {
  const previous = new Map<string, string | null>();
  for (const key of writes.keys()) previous.set(key, storage.getItem(key));
  const attempted: string[] = [];
  try {
    for (const [key, value] of writes) {
      attempted.push(key);
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
    }
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    for (const key of attempted.reverse()) {
      try {
        const value = previous.get(key);
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value!);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    if (rollbackErrors.length) {
      throw new AggregateError([error, ...rollbackErrors], "Version update failed and rollback was incomplete.");
    }
    throw error;
  }
}
