import React, { useState, useMemo, useEffect } from "react";
import { X, GitBranch, ArrowRight, Sparkles, History } from "lucide-react";
import { useAnalysisVersion } from "../context/AnalysisVersionContext";
import { useLanguage } from "../context/LanguageContext";

export function NewVersionModal() {
  const { t } = useLanguage();
  const { 
    currentWorkingVersion, 
    allVersions, 
    isNewVersionModalOpen, 
    setIsNewVersionModalOpen, 
    createNewVersion 
  } = useAnalysisVersion();

  // Compute smart version suggestions
  const { suggestedMinor, suggestedMajor } = useMemo(() => {
    const vStr = currentWorkingVersion || "1.0";
    const parts = vStr.split(".").map(p => parseInt(p, 10));
    if (parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      return {
        suggestedMinor: `${parts[0]}.${parts[1] + 1}`,
        suggestedMajor: `${parts[0] + 1}.0`
      };
    }
    return {
      suggestedMinor: "1.1",
      suggestedMajor: "2.0"
    };
  }, [currentWorkingVersion]);

  const [selectedType, setSelectedType] = useState<"minor" | "major" | "custom">("minor");
  const [customVersion, setCustomVersion] = useState("");
  const [cloneFromVersion, setCloneFromVersion] = useState("");
  const [changeSummary, setChangeSummary] = useState(() => t("Pravidelná revízia bezpečnostného stavu a zapracovanie dodatočných kontrol.", "Regular review of the security posture and addition of further controls."));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isNewVersionModalOpen) {
      setCloneFromVersion("");
      setError(null);
    }
  }, [isNewVersionModalOpen]);

  if (!isNewVersionModalOpen) return null;

  const targetVersionNumber = selectedType === "minor" 
    ? suggestedMinor 
    : selectedType === "major" 
    ? suggestedMajor 
    : customVersion.trim();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetVersionNumber) return;

    setIsSubmitting(true);
    setError(null);
    try {
      createNewVersion(targetVersionNumber, {
        changeSummary: changeSummary.trim(),
        cloneFromVersion: cloneFromVersion || undefined
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : t("Vytvorenie verzie zlyhalo.", "Could not create the version."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-blue-700 to-indigo-800 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 border border-white/30 flex items-center justify-center text-white shrink-0">
              <GitBranch size={22} />
            </div>
            <div>
              <h3 className="text-base font-bold text-white tracking-tight">{t("Vytvoriť novú verziu analýzy", "Create a new analysis version")}</h3>
              <p className="text-xs text-blue-100">{t("Pokračovanie z predchádzajúceho stavu", "Continue from previous state")} v{currentWorkingVersion}</p>
            </div>
          </div>
          <button 
            onClick={() => setIsNewVersionModalOpen(false)}
            className="text-white/70 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-2">{t("Zvoľte typ novej verzie", "Choose the new version type")}</label>
            <div className="grid grid-cols-2 gap-3">
              {/* Minor increment */}
              <button
                type="button"
                onClick={() => setSelectedType("minor")}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  selectedType === "minor"
                    ? "border-blue-600 bg-blue-50/70 ring-2 ring-blue-500/20"
                    : "border-slate-200 hover:border-slate-300 bg-white"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">{t("Menšia revízia (Minor)", "Minor revision")}</span>
                  <span className="text-xs font-extrabold text-blue-600">v{suggestedMinor}</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                  {t("Odporúčané pre bežné iterácie, dopĺňanie testov a priebežné úpravy stavu.", "Recommended for regular iterations, added tests and incremental changes.")}
                </p>
              </button>

              {/* Major increment */}
              <button
                type="button"
                onClick={() => setSelectedType("major")}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  selectedType === "major"
                    ? "border-blue-600 bg-blue-50/70 ring-2 ring-blue-500/20"
                    : "border-slate-200 hover:border-slate-300 bg-white"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">{t("Hlavná verzia (Major)", "Major version")}</span>
                  <span className="text-xs font-extrabold text-indigo-600">v{suggestedMajor}</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                  {t("Pre zásadné architektonické zmeny, nový release alebo prepracovaný rozsah.", "For major architectural changes, a new release or revised scope.")}
                </p>
              </button>
            </div>

            {/* Custom version toggle */}
            <div className="mt-2.5 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => setSelectedType("custom")}
                className={`text-xs font-medium cursor-pointer underline ${
                  selectedType === "custom" ? "text-blue-700 font-bold" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {t("Zadať vlastné číslo verzie...", "Enter a custom version number...")}
              </button>
            </div>

            {selectedType === "custom" && (
              <div className="mt-2">
                <input 
                  type="text"
                  placeholder={t("napr. 1.2-rc1 alebo 2.1", "e.g. 1.2-rc1 or 2.1")}
                  value={customVersion}
                  onChange={(e) => setCustomVersion(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-800 focus:bg-white focus:border-blue-500 focus:outline-none"
                  required
                />
              </div>
            )}
          </div>

          {/* Clone source if multiple snapshots exist */}
          {allVersions.length > 0 && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">{t("Vychádzať z verzie", "Base on version")}</label>
              <select
                value={cloneFromVersion}
                onChange={(e) => setCloneFromVersion(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:bg-white focus:border-blue-500 focus:outline-none cursor-pointer"
              >
                <option value="">{t("Aktuálny rozpracovaný stav", "Current working state")} (v{currentWorkingVersion})</option>
                {allVersions.map(v => (
                  <option key={v.version} value={v.version}>
                    v{v.version} ({v.label || t("Archivovaný snapshot", "Archived snapshot")} - {new Date(v.createdAt).toLocaleDateString()})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">{t("Dôvod vytvorenia novej verzie (Zámer)", "Reason for creating the new version")}</label>
            <textarea 
              rows={3}
              value={changeSummary}
              onChange={(e) => setChangeSummary(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs text-slate-800 focus:bg-white focus:border-blue-500 focus:outline-none resize-none"
              placeholder={t("Aké zmeny plánujete v tejto verzii zapracovať?", "What changes are planned for this version?")}
              required
            />
          </div>

          {/* Visual transition reminder */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs text-slate-600">
            <span className="font-medium text-slate-500">{t("Prechod:", "Transition:")}</span>
            <div className="flex items-center gap-2 font-bold text-slate-800">
              <span className="px-2 py-0.5 bg-slate-200 rounded text-slate-700">v{currentWorkingVersion}</span>
              <ArrowRight size={14} className="text-blue-600" />
              <span className="px-2 py-0.5 bg-blue-100 text-blue-800 rounded font-extrabold">v{targetVersionNumber} (Draft)</span>
            </div>
          </div>

          {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</p>}

          {/* Actions */}
          <div className="pt-3 flex items-center justify-end gap-3 border-t border-slate-100">
            <button 
              type="button"
              onClick={() => setIsNewVersionModalOpen(false)}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              {t("Zrušiť", "Cancel")}
            </button>
            <button 
              type="submit"
              disabled={isSubmitting || !targetVersionNumber}
              className="ui-button flex items-center gap-2 px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-sm disabled:opacity-50"
            >
              <Sparkles size={15} />
              <span>{isSubmitting ? t("Vytváram...", "Creating...") : t(`Vytvoriť verziu v${targetVersionNumber}`, `Create version v${targetVersionNumber}`)}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
