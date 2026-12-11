import React from "react";
import { asvsVerificationMethods } from "../data/asvsVerificationMethods";
import { useLanguage } from "../context/LanguageContext";

export function VerificationMethods({ requirementId }: { requirementId: string }) {
  const { t } = useLanguage();
  const methods = asvsVerificationMethods[requirementId];
  return (
    <div className="text-xs text-slate-700">
      <p><strong>{t("Primárna metóda", "Primary method")}:</strong> {methods?.[0] ?? t("Neuvedená", "Not specified")}</p>
      <p><strong>{t("Sekundárna metóda", "Secondary method")}:</strong> {methods?.[1] ?? t("Neuvedená", "Not specified")}</p>
    </div>
  );
}
