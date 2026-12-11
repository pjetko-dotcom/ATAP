import {
  asvsRequirements,
  asvsTriageQuestions,
  getRequirementsForTriage,
  type ASVSRequirement,
  type ASVSTriageQuestion,
} from "../data/asvsData";
import { commitVersionWrites } from "./versionWorkspace";
import { getEnglishTriageQuestion } from "../data/asvsTriageEnglish";

export function formatTriageReason(requirement: ASVSRequirement, language: "sk" | "en"): string {
  if (!requirement.triageRuleIds?.length) return requirement.triageReason || "";
  const categories = requirement.triageRuleIds.map(id => {
    const question = asvsTriageQuestions.find(item => item.id === id);
    if (!question) return id;
    return language === "en" ? getEnglishTriageQuestion(question).category : question.category;
  });
  return `${language === "en" ? "Not used" : "Nepoužíva sa"}: ${categories.join(", ")}`;
}

export function migrateStoredAsvsWorkspaces(storage: Storage): number {
  const raw = storage.getItem("atap_analyses");
  if (!raw) return 0;
  const analyses: unknown = JSON.parse(raw);
  if (!Array.isArray(analyses)) throw new Error("Invalid analysis list");
  const writes = new Map<string, string | null>();
  let count = 0;
  for (const analysis of analyses) {
    if (!analysis || typeof analysis.id !== "string") throw new Error("Invalid analysis identifier");
    const asvsKey = `atap_asvs_v5_${analysis.id}`;
    const stored = storage.getItem(asvsKey);
    if (!stored) continue;
    const requirements: unknown = JSON.parse(stored);
    if (!Array.isArray(requirements)) throw new Error(`Invalid ASVS data: ${analysis.id}`);
    const result = migrateAsvsRequirements(requirements);
    if (result.migrated) {
      writes.set(asvsKey, JSON.stringify(result.requirements));
      writes.set(`atap_triage_v5_${analysis.id}`, null);
      count++;
    }
  }
  commitVersionWrites(storage, writes);
  return count;
}

export function migrateAsvsRequirements(stored: readonly ASVSRequirement[]): {
  requirements: ASVSRequirement[];
  migrated: boolean;
} {
  const byId = new Map(stored.map(requirement => [requirement.id, requirement]));
  const migrated = stored.some(requirement => requirement.assessmentModelVersion !== 2);
  const requirements = asvsRequirements.map(canonical => {
    const old = byId.get(canonical.id);
    if (!old) return canonical;
    if (old.assessmentModelVersion === 2) return { ...canonical, ...old };

    const automatic = Boolean(old.triageReason?.startsWith("Vylúčené triážou:"));
    const justifiedManual = Boolean(old.triageReason && !automatic) ||
      Boolean(old.notes?.includes("Odôvodnenie N/A:"));
    const unjustified = old.status === "N/A" && !justifiedManual;
    return {
      ...canonical,
      status: automatic || unjustified ? "Pending" : old.status,
      notes: !automatic && old.triageReason && !old.notes?.includes(old.triageReason)
        ? [old.notes, old.triageReason].filter(Boolean).join("\n")
        : old.notes || "",
      traceability: old.traceability || [],
    };
  });
  return { requirements, migrated };
}

export function applyTriageAnswers(
  requirements: readonly ASVSRequirement[],
  answers: Readonly<Record<string, boolean>>,
  questions: readonly ASVSTriageQuestion[] = asvsTriageQuestions,
): ASVSRequirement[] {
  const rulesByRequirement = new Map<string, string[]>();
  for (const question of questions) {
    if (question.informational || answers[question.id] !== false) continue;
    for (const id of getRequirementsForTriage(question, [...requirements])) {
      const rules = rulesByRequirement.get(id) || [];
      rules.push(question.id);
      rulesByRequirement.set(id, rules);
    }
  }

  return requirements.map(requirement => {
    const rules = rulesByRequirement.get(requirement.id) || [];
    const wasAutomatic = Boolean(requirement.triageRuleIds?.length);
    if (rules.length && (wasAutomatic || requirement.status !== "N/A")) {
      return {
        ...requirement,
        status: "N/A",
        triagePreviousStatus: wasAutomatic ? requirement.triagePreviousStatus : requirement.status,
        triageRuleIds: rules,
        triageReason: `Triage: ${rules.join(", ")}`,
      };
    }
    if (wasAutomatic) {
      const { triageRuleIds, triagePreviousStatus, triageReason, ...rest } = requirement;
      return { ...rest, status: triagePreviousStatus || "Pending" };
    }
    return requirement;
  });
}
