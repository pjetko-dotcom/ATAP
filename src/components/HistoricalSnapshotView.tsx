import type { AnalysisVersionSnapshot } from "../types/versioning";
import { useLanguage } from "../context/LanguageContext";

export function HistoricalSnapshotView({ snapshot }: { snapshot: AnalysisVersionSnapshot }) {
  const { t } = useLanguage();
  const sections: Array<{ key: keyof AnalysisVersionSnapshot["data"]; label: string }> = [
    { key: "context", label: t("Kontext", "Context") },
    { key: "architecture", label: t("Architektúra vrátane zón", "Architecture including zones") },
    { key: "asvsReqs", label: t("ASVS požiadavky", "ASVS requirements") },
    { key: "triageAnswers", label: t("Odpovede triáže", "Triage answers") },
    { key: "asvsPhase", label: t("Fáza ASVS", "ASVS phase") },
    { key: "targetLevel", label: t("Cieľová úroveň ASVS", "ASVS target level") },
    { key: "systemType", label: t("Typ systému", "System type") },
    { key: "categorization", label: t("Kategorizácia", "Categorization") },
    { key: "threats", label: t("Hrozby", "Threats") },
    { key: "findings", label: t("Zistenia", "Findings") },
    { key: "logs", label: t("Auditná stopa", "Audit log") },
  ];

  return (
    <article className="space-y-4 rounded-xl border border-amber-200 bg-white p-4">
      <h2 className="text-lg font-bold text-slate-900">
        {t("Obsah archivovaného snapshotu", "Archived snapshot contents")} v{snapshot.version}
      </h2>
      <p className="text-sm text-slate-600">
        {t("Zobrazené sú iba uložené údaje snapshotu. Chýbajúce údaje nemožno odvodiť z aktuálnej analýzy.",
          "Only data saved in the snapshot is shown. Missing data cannot be inferred from the current analysis.")}
      </p>
      {sections.map(({ key, label }) => {
        const value = snapshot.data?.[key];
        const missing = value === undefined || value === null;
        const recordedAbsent = snapshot.workspace?.format === 1 && !!snapshot.workspace.values &&
          Object.prototype.hasOwnProperty.call(snapshot.workspace.values, key) &&
          snapshot.workspace.values[key] === null;
        return (
          <details key={key} className="rounded-lg border border-slate-200 p-3">
            <summary className="cursor-pointer font-semibold text-slate-800">
              {label}{missing ? ` — ${recordedAbsent ? t("neuložené", "not stored") : t("nedostupné", "unavailable")}` : ""}
            </summary>
            {missing ? (
              <p className="mt-2 text-sm text-slate-600">
                {recordedAbsent
                  ? t("Pri vytvorení snapshotu táto hodnota nebola uložená.", "This value was not stored when the snapshot was created.")
                  : t("Snapshot tento údaj neobsahuje.", "This snapshot does not contain this data.")}
              </p>
            ) : (
              <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-3 text-xs text-slate-800">{JSON.stringify(value, null, 2)}</pre>
            )}
          </details>
        );
      })}
    </article>
  );
}
