import { asvsRequirements, type ASVSRequirement } from "../data/asvsData";
import { calculateAsvsCoverage } from "./asvsMetrics";
import { getInitialThreatsForAnalysis, summarizeThreats, type Threat } from "./threatModel";

type ReportRequirement = Omit<ASVSRequirement, "status"> & { status: ASVSRequirement["status"] | "Pending" };
export type ReportThreat = Pick<Threat, "status" | "risk"> & {
  id: string;
  title: string;
  mitigation: string;
  needsReview: boolean;
};

type ReportContext = { businessPurpose: string; dataClassification: string };
type ReportThreatSource = Pick<Threat, "status" | "risk"> &
  Partial<Pick<Threat, "id" | "title" | "mitigation" | "architectureFlowId" | "architectureReviewed">>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function loadRequirements(raw: string | null): { requirements: ReportRequirement[]; defaultIds: Set<string> } {
  if (!raw) return { requirements: asvsRequirements, defaultIds: new Set(asvsRequirements.map(r => r.id)) };
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("Invalid ASVS data");
  const saved = new Map<string, Record<string, unknown>>();
  for (const item of parsed) {
    if (!isRecord(item) || typeof item.id !== "string" || saved.has(item.id) ||
      (item.status != null && item.status !== "" && !["Implemented", "Partial", "Missing", "N/A", "Pending"].includes(String(item.status))) ||
      (item.notes != null && typeof item.notes !== "string")) {
      throw new Error("Invalid ASVS requirement");
    }
    saved.set(item.id, item);
  }
  const defaultIds = new Set<string>();
  const requirements = asvsRequirements.map(requirement => {
    const item = saved.get(requirement.id);
    if (!item?.status) defaultIds.add(requirement.id);
    return {
      ...requirement,
      status: (item?.status || requirement.status) as ReportRequirement["status"],
      notes: (item?.notes || requirement.notes) as string,
    };
  });
  return { requirements, defaultIds };
}

function loadThreats(raw: string | null, analysisId: string): ReportThreat[] {
  const parsed: unknown = raw === null ? getInitialThreatsForAnalysis(analysisId) : JSON.parse(raw);
  if (!Array.isArray(parsed) || !parsed.every((item: unknown): item is ReportThreatSource =>
    isRecord(item) &&
    typeof item.status === "string" && ["Open", "Mitigated", "Remediated", "Accepted"].includes(item.status) &&
    typeof item.risk === "string" && ["Very Low", "Low", "Medium", "High", "Critical"].includes(item.risk) &&
    ["id", "title", "mitigation", "architectureFlowId"].every(key => item[key] == null || typeof item[key] === "string") &&
    (item.architectureReviewed == null || typeof item.architectureReviewed === "boolean")
  )) throw new Error("Invalid threat data");
  return parsed.map(item => ({
    id: item.id?.trim() || "",
    title: item.title?.trim() || "",
    mitigation: item.mitigation?.trim() || "",
    status: item.status,
    risk: item.risk,
    needsReview: !!item.architectureFlowId && item.architectureReviewed !== true,
  }));
}

function loadContext(raw: string | null): ReportContext | null {
  if (raw === null) return null;
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) ||
      (parsed.businessPurpose != null && typeof parsed.businessPurpose !== "string") ||
      (parsed.dataClassification != null && typeof parsed.dataClassification !== "string")) {
    throw new Error("Invalid context data");
  }
  return {
    businessPurpose: typeof parsed.businessPurpose === "string" ? parsed.businessPurpose.trim() : "",
    dataClassification: typeof parsed.dataClassification === "string" ? parsed.dataClassification.trim() : "",
  };
}

export function getExecutiveReportData(storage: Pick<Storage, "getItem">, analysisId: string, asvsLevel: string | number) {
  const { requirements: reqs, defaultIds } = loadRequirements(storage.getItem(`atap_asvs_v5_${analysisId}`));
  const storedLevel = storage.getItem(`atap_asvs_target_level_${analysisId}`);
  const fallbackLevel = Number(asvsLevel);
  const targetLevel = storedLevel === "all" ? "all" :
    storedLevel && ["1", "2", "3"].includes(storedLevel) ? Number(storedLevel) :
    [1, 2, 3].includes(fallbackLevel) ? fallbackLevel : 2;
  if (storedLevel && storedLevel !== "all" && !["1", "2", "3"].includes(storedLevel)) {
    throw new Error("Invalid ASVS target level");
  }
  const scoped = reqs.filter(r => targetLevel === "all" || r.level <= targetLevel);
  const rawThreats = storage.getItem(`atap_threats_${analysisId}`);
  const threats = loadThreats(rawThreats, analysisId);
  const riskOrder: Record<Threat["risk"], number> = { Critical: 0, High: 1, Medium: 2, Low: 3, "Very Low": 4 };
  const priorityThreats = threats.filter(threat => threat.status === "Open")
    .sort((a, b) => riskOrder[a.risk] - riskOrder[b.risk] || a.id.localeCompare(b.id, undefined, { numeric: true }))
    .slice(0, 3);
  return {
    targetLevel, scoped, threatSummary: summarizeThreats(threats), priorityThreats,
    context: loadContext(storage.getItem(`atap_context_${analysisId}`)),
    defaultCount: scoped.filter(r => defaultIds.has(r.id)).length,
    usesDemoThreats: rawThreats === null && analysisId === "1",
  };
}

export function getExecutiveCoverage(requirements: readonly ReportRequirement[]) {
  const evaluated = requirements.filter(r => ["Implemented", "Partial", "Missing"].includes(r.status)).length;
  return {
    evaluated,
    score: evaluated ? calculateAsvsCoverage(requirements) : null,
    pending: requirements.filter(r => r.status === "Pending").length,
  };
}
