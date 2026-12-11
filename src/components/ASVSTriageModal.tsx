import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, CircleHelp, Shield, X } from "lucide-react";
import {
  asvsTriageQuestions,
  type ASVSTriageQuestion,
  type ASVSRequirement,
  getRequirementsForTriage,
} from "../data/asvsData";
import { useDialogFocus } from "../hooks/useDialogFocus";
import { useLanguage } from "../context/LanguageContext";
import { englishTriageQuestions } from "../data/asvsTriageEnglish";

interface ASVSTriageModalProps {
  isOpen: boolean;
  onClose: () => void;
  triageAnswers: Record<string, boolean>;
  onSetAnswer: (questionId: string, isRelevant: boolean) => void;
  onResetAnswer: (questionId: string) => void;
  reqs: ASVSRequirement[];
  currentLevel?: string;
  onApplyLevel?: (level: string) => void;
  analysisId?: string;
  initialTab?: string;
  hasStorageError?: boolean;
}

type WizardScreen = "intro" | "question" | "summary";

const oauthChildQuestionIds = new Set([
  "triage-oauth-auth-server",
  "triage-openid-provider",
  "triage-oauth-client",
  "triage-oauth-resource-server",
  "triage-oidc-client",
]);

export function ASVSTriageModal({
  isOpen,
  onClose,
  triageAnswers,
  onSetAnswer,
  onResetAnswer,
  reqs,
  hasStorageError = false,
}: ASVSTriageModalProps) {
  const { t, language } = useLanguage();
  const [screen, setScreen] = useState<WizardScreen>("intro");
  const [activeQuestionId, setActiveQuestionId] = useState<string | null>(null);
  const [pendingNoQuestionId, setPendingNoQuestionId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const screenHeadingRef = useRef<HTMLHeadingElement>(null);
  const questionLegendRef = useRef<HTMLLegendElement>(null);
  useDialogFocus(isOpen, dialogRef, onClose);

  const questions = language === "en" ? englishTriageQuestions : asvsTriageQuestions;
  const eligibleQuestions = questions.filter((question) => {
    return !(
      oauthChildQuestionIds.has(question.id) &&
      triageAnswers["triage-oauth-oidc"] === false
    );
  });
  const skippedQuestions = questions.filter((question) => !eligibleQuestions.includes(question));
  const foundQuestionIndex = eligibleQuestions.findIndex(
    (question) => question.id === activeQuestionId,
  );
  const currentQuestionIndex = foundQuestionIndex < 0 ? 0 : foundQuestionIndex;
  const currentQuestion = eligibleQuestions[currentQuestionIndex];
  const requirementById = new Map(reqs.map((requirement) => [requirement.id, requirement]));
  const scopedOutCount = reqs.filter((requirement) => requirement.status === "N/A").length;
  const unansweredQuestions = eligibleQuestions.filter(
    (question) => triageAnswers[question.id] === undefined,
  );

  useEffect(() => {
    if (isOpen) {
      setScreen("intro");
      setPendingNoQuestionId(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (screen === "question") questionLegendRef.current?.focus();
    else screenHeadingRef.current?.focus();
  }, [currentQuestion?.id, isOpen, screen]);

  if (!isOpen) return null;

  const startQuestions = () => {
    setActiveQuestionId(eligibleQuestions[0]?.id ?? null);
    setScreen(eligibleQuestions.length > 0 ? "question" : "summary");
  };

  const goToNextQuestion = () => {
    if (pendingNoQuestionId === currentQuestion?.id) return;
    const nextQuestion = eligibleQuestions[currentQuestionIndex + 1];
    if (nextQuestion) {
      setActiveQuestionId(nextQuestion.id);
    } else {
      setScreen("summary");
    }
  };

  const goToPreviousQuestion = () => {
    setPendingNoQuestionId(null);
    if (currentQuestionIndex > 0) {
      setActiveQuestionId(eligibleQuestions[currentQuestionIndex - 1].id);
    } else {
      setScreen("intro");
    }
  };

  const reviewUnanswered = () => {
    const firstUnanswered = unansweredQuestions[0];
    if (firstUnanswered) {
      setActiveQuestionId(firstUnanswered.id);
      setScreen("question");
    }
  };

  const getAffectedRequirements = (question: ASVSTriageQuestion) => {
    return getRequirementsForTriage(question, reqs)
      .map((id) => requirementById.get(id))
      .filter((requirement): requirement is ASVSRequirement => requirement !== undefined);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="asvs-triage-title"
        tabIndex={-1}
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 bg-slate-900 p-4 text-white sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-500/30 bg-blue-600/20 text-blue-300">
              <Shield size={22} aria-hidden="true" />
            </div>
            <div>
              <h2 id="asvs-triage-title" className="text-base font-bold">
                {t("ASVS 5.0 — sprievodca rozsahom", "ASVS 5.0 — scoping guide")}
              </h2>
              <p className="mt-1 text-xs text-slate-300">
                {t(
                  "Odpovedzte postupne na otázky o technológiách a funkciách aplikácie.",
                  "Answer questions about the application's technologies and features, one at a time.",
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Zavrieť ASVS triáž", "Close ASVS triage")}
            className="rounded-lg p-2 text-slate-300 hover:bg-slate-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-300"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {hasStorageError && (
            <p role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
              {t("Odpoveď sa nepodarilo uložiť. Skontrolujte úložisko a skúste to znova.", "The answer could not be saved. Check storage and try again.")}
            </p>
          )}
          {screen === "intro" && (
            <section aria-labelledby="triage-intro-heading">
              <h3
                ref={screenHeadingRef}
                id="triage-intro-heading"
                tabIndex={-1}
                className="text-lg font-bold text-slate-900 focus:outline-none"
              >
                {t("Pred začiatkom", "Before you begin")}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">
                {t(
                  "Pri otázkach s dopadom na rozsah sa N/A použije až po výslovnom potvrdení neprítomnosti technológie v celom rozsahu. Informačné otázky iba zaznamenávajú odpoveď.",
                  "For scoping questions, N/A is applied only after explicit confirmation that the technology is absent throughout the boundary. Informational questions only record the answer.",
                )}
              </p>
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                {t(
                  "Triáž navrhuje rozsah kontrol; nepotvrdzuje ich splnenie ani nenahrádza overenie dôkazov.",
                  "Triage suggests the scope of controls; it does not confirm they are satisfied or replace evidence-based verification.",
                )}
              </p>

              <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {t(
                    "Cieľovú úroveň a fázu ASVS vyberte samostatne v pracovnom priestore. Tento sprievodca mení iba rozsah podľa odpovedí a nemení cieľovú úroveň.",
                    "Choose the ASVS target level/phase separately in the workspace. This guide only scopes controls based on answers and does not change the target level.",
                  )}
                </p>
                <p className="mt-3 text-xs text-slate-600">
                  {t("Požiadavky v analýze:", "Requirements in this analysis:")}{" "}
                  <strong>{reqs.length}</strong>
                  {" · "}
                  {t("aktuálne označené N/A:", "currently marked N/A:")}{" "}
                  <strong>{scopedOutCount}</strong>
                </p>
              </div>

              <div className="mt-5 rounded-lg border border-blue-200 bg-blue-50 p-4">
                <h4 className="text-sm font-bold text-blue-950">
                  {t("Ako postupovať", "How to proceed")}
                </h4>
                <p className="mt-1 text-sm leading-relaxed text-blue-900">
                  {t(
                    "Prejdite otázky jednu po druhej. Pri otázkach s dopadom na rozsah si pozrite dotknuté kontroly; odpoveď možno kedykoľvek zmeniť.",
                    "Go through the questions one at a time. Review affected controls for scoping questions; you can change an answer at any time.",
                  )}
                </p>
              </div>
            </section>
          )}

          {screen === "question" && currentQuestion && (
            <section aria-labelledby="triage-question-heading">
              <div className="mb-5">
                <div className="mb-2 flex items-center justify-between gap-3 text-xs text-slate-600">
                  <span aria-live="polite" aria-atomic="true">
                    {t("Otázka", "Question")} {currentQuestionIndex + 1} {t("z", "of")}{" "}
                    {eligibleQuestions.length}
                  </span>
                  <span>
                    {currentQuestion.informational
                      ? t("Iba zaznamenanie odpovede", "Answer recorded only")
                      : t("Áno/Neviem hneď · Nie po potvrdení", "Yes/Don't know now · No after confirmation")}
                  </span>
                </div>
                <progress
                  aria-label={t("Priebeh triáže", "Triage progress")}
                  value={currentQuestionIndex + 1}
                  max={Math.max(eligibleQuestions.length, 1)}
                  className="h-2 w-full accent-blue-700"
                />
              </div>

              <div className="mb-5 flex flex-wrap items-center gap-2">
                <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
                  {currentQuestion.category}
                </span>
                <span className="rounded-md border border-blue-100 bg-blue-50 px-2 py-1 text-xs text-blue-800">
                  {currentQuestion.affectsLabel}
                </span>
              </div>

              <fieldset className="min-w-0">
                <legend
                  ref={questionLegendRef}
                  id="triage-question-heading"
                  tabIndex={-1}
                  className="text-lg font-bold leading-snug text-slate-900 focus:outline-none"
                >
                  {currentQuestion.question}
                </legend>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {currentQuestion.description}
                </p>

                <div className="mt-5 space-y-2">
                  {([
                    {
                      value: "yes",
                      checked: triageAnswers[currentQuestion.id] === true,
                      label: t("Áno — používa sa", "Yes — it is used"),
                    },
                    {
                      value: "no",
                      checked: triageAnswers[currentQuestion.id] === false ||
                        pendingNoQuestionId === currentQuestion.id,
                      label: t("Nie — overil/a som, že sa nepoužíva", "No — I verified it is not used"),
                    },
                    {
                      value: "unknown",
                      checked: triageAnswers[currentQuestion.id] === undefined &&
                        pendingNoQuestionId !== currentQuestion.id,
                      label: t("Neviem — ponechať nezodpovedané", "Don't know — leave unanswered"),
                    },
                  ] as const).map((option) => (
                    <label
                      key={option.value}
                      className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm text-slate-800 hover:border-blue-400 hover:bg-blue-50/50 focus-within:ring-2 focus-within:ring-blue-600"
                    >
                      <input
                        type="radio"
                        name={`triage-answer-${currentQuestion.id}`}
                        value={option.value}
                        checked={option.checked}
                        onChange={() => {
                          if (option.value === "yes") {
                            setPendingNoQuestionId(null);
                            onSetAnswer(currentQuestion.id, true);
                          }
                          if (option.value === "no") {
                            if (currentQuestion.informational) {
                              setPendingNoQuestionId(null);
                              onSetAnswer(currentQuestion.id, false);
                            } else if (triageAnswers[currentQuestion.id] === false) {
                              setPendingNoQuestionId(null);
                            } else {
                              setPendingNoQuestionId(currentQuestion.id);
                            }
                          }
                          if (option.value === "unknown") {
                            setPendingNoQuestionId(null);
                            onResetAnswer(currentQuestion.id);
                          }
                        }}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-blue-700"
                      />
                      <span>{option.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              {!currentQuestion.informational && <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-sm font-semibold text-slate-800">
                  {t("Dotknuté kontroly v analýze", "Affected controls in the analysis")}
                </p>
                {(() => {
                  const affected = getAffectedRequirements(currentQuestion);
                  const currentlyNa = affected.filter((requirement) => Boolean(requirement.triageReason)).length;
                  const noAnswer = triageAnswers[currentQuestion.id] === false;
                  const awaitingNoConfirmation = pendingNoQuestionId === currentQuestion.id;
                  return (
                    <>
                      <p className="mt-1 text-sm text-slate-700">
                        {affected.length} {t("kontrol", "controls")}
                        {" · "}
                        {t("aktuálne vylúčené triážou:", "currently excluded by triage:")} {currentlyNa}
                      </p>
                      {noAnswer && (
                        <p className="mt-2 text-xs leading-relaxed text-amber-900">
                          {t(
                            "Odpoveď „Nie“ už bola uložená. Počet kontrol vylúčených triážou nevyjadruje počet nových zmien.",
                            "The “No” answer is already saved. The number of controls excluded by triage is not a count of newly changed controls.",
                          )}
                        </p>
                      )}
                      {awaitingNoConfirmation && (
                        <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3">
                          <p className="text-xs leading-relaxed text-amber-950">
                            {t(
                              `Pred potvrdením skontrolujte zoznam ${affected.length} dotknutých kontrol. Potvrdenie uloží odpoveď „Nie“ a použije existujúce N/A mapovanie; zobrazený počet nie je počtom novo zmenených kontrol.`,
                              `Review the ${affected.length} affected controls below before confirming. Confirmation saves “No” and applies the existing N/A mapping; the displayed count is not a count of newly changed controls.`,
                            )}
                          </p>
                        </div>
                      )}
                      {!noAnswer && !awaitingNoConfirmation && triageAnswers[currentQuestion.id] !== true && (
                        <p className="mt-2 text-xs leading-relaxed text-slate-600">
                          {t(
                            "Výber „Nie“ zatiaľ nemení odpoveď ani označenia. Najprv skontrolujte kontroly a potvrďte rozhodnutie.",
                            "Choosing “No” does not yet change the answer or markings. Review the controls and confirm the decision first.",
                          )}
                        </p>
                      )}
                      <details className="mt-3" open={awaitingNoConfirmation || noAnswer}>
                        <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-semibold text-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700">
                          <ChevronDown size={14} aria-hidden="true" />
                          {t("Zobraziť dotknuté kontroly", "Show affected controls")}
                        </summary>
                        {affected.length > 0 ? (
                          <ul className="mt-3 max-h-48 space-y-2 overflow-y-auto border-t border-slate-200 pt-3">
                            {affected.map((requirement) => (
                              <li key={requirement.id} className="flex items-start gap-3 text-xs">
                                <span className="shrink-0 font-mono font-semibold text-slate-800">
                                  {requirement.id}
                                </span>
                                <span className="min-w-0 flex-1 text-slate-600">
                                  {requirement.description}
                                </span>
                                <span className="shrink-0 rounded bg-slate-200 px-1.5 py-0.5 text-slate-700">
                                  L{requirement.level}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-3 border-t border-slate-200 pt-3 text-xs text-slate-600">
                            {t("V analýze sa nenašli dotknuté kontroly.", "No affected controls found in the analysis.")}
                          </p>
                        )}
                      </details>
                      {awaitingNoConfirmation && (
                        <div className="mt-4 flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setPendingNoQuestionId(null)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                          >
                            {t("Zrušiť výber", "Cancel selection")}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSetAnswer(currentQuestion.id, false);
                              setPendingNoQuestionId(null);
                            }}
                            className="rounded-lg bg-amber-800 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-800"
                          >
                            {t("Potvrdiť „Nie“ a N/A", "Confirm “No” and N/A")}
                          </button>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>}

              <p className="mt-4 text-xs text-slate-600">
                <CircleHelp size={14} className="mr-1 inline" aria-hidden="true" />
                {currentQuestion.informational ? t(
                  "Odpoveď nemení rozsah ani stav požiadaviek.",
                  "This answer does not change requirement scope or status.",
                ) : t(
                  "„Áno“ a „Neviem“ sa uložia okamžite. „Nie“ sa použije až po potvrdení; výber môžete zrušiť alebo zmeniť.",
                  "“Yes” and “Don't know” are saved immediately. “No” is applied only after confirmation; you can cancel or change the selection.",
                )}
              </p>
            </section>
          )}

          {screen === "summary" && (
            <section aria-labelledby="triage-summary-heading">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="text-emerald-700" size={24} aria-hidden="true" />
                <h3
                  ref={screenHeadingRef}
                  id="triage-summary-heading"
                  tabIndex={-1}
                  className="text-lg font-bold text-slate-900 focus:outline-none"
                >
                  {t("Súhrn triáže", "Triage summary")}
                </h3>
              </div>
              <p className="mt-2 text-sm text-slate-700">
                {t("kontroly v analýze:", "controls in analysis:")} {reqs.length}
                {" · "}
                {t("aktuálne N/A:", "currently N/A:")} {scopedOutCount}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {t(
                  "Odpovede sú uložené priebežne. Triáž upravuje rozsah a N/A označenia; výsledky neznamenajú, že kontroly boli overené.",
                  "Answers are saved as you go. Triage adjusts scope and N/A markings; it does not mean controls have been verified.",
                )}
              </p>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                  <h4 className="text-sm font-bold text-amber-950">
                    {t(`Nezodpovedané (${unansweredQuestions.length})`, `Unanswered (${unansweredQuestions.length})`)}
                  </h4>
                  {unansweredQuestions.length > 0 ? (
                    <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-amber-950">
                      {unansweredQuestions.map((question) => (
                        <li key={question.id}>{question.category}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-amber-950">
                      {t("Všetky zobrazené otázky majú odpoveď Áno/Nie.", "All displayed questions have a Yes/No answer.")}
                    </p>
                  )}
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <h4 className="text-sm font-bold text-slate-900">
                    {t(`Preskočené (${skippedQuestions.length})`, `Skipped (${skippedQuestions.length})`)}
                  </h4>
                  {skippedQuestions.length > 0 ? (
                    <>
                      <p className="mt-1 text-xs text-slate-600">
                        {t(
                          "OAuth doplňujúce otázky boli preskočené, pretože OAuth/OIDC bolo označené ako nepoužívané.",
                          "OAuth follow-up questions were skipped because OAuth/OIDC was marked as unused.",
                        )}
                      </p>
                      <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-slate-700">
                        {skippedQuestions.map((question) => (
                          <li key={question.id}>{question.category}</li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p className="mt-2 text-xs text-slate-600">
                      {t("Žiadne otázky neboli preskočené.", "No questions were skipped.")}
                    </p>
                  )}
                </div>
              </div>
              <p className="mt-4 text-xs text-slate-600">
                {t(
                  "Cookies a externé skripty sa posudzujú samostatne aj vtedy, keď aplikácia nemá webové používateľské rozhranie.",
                  "Cookies and external scripts are assessed separately, including when the application has no browser-based user interface.",
                )}
              </p>
            </section>
          )}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-6">
          {screen === "intro" && (
            <>
              <span className="text-xs text-slate-600">
                {t(
                  `${eligibleQuestions.length} otázok · ${scopedOutCount} kontrol aktuálne označených N/A`,
                  `${eligibleQuestions.length} questions · ${scopedOutCount} controls currently marked N/A`,
                )}
              </span>
              <button
                type="button"
                onClick={startQuestions}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                {t("Začať", "Start")} <ArrowRight size={16} aria-hidden="true" />
              </button>
            </>
          )}
          {screen === "question" && currentQuestion && (
            <>
              <button
                type="button"
                onClick={goToPreviousQuestion}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                <ArrowLeft size={16} aria-hidden="true" /> {t("Späť", "Back")}
              </button>
              <button
                type="button"
                onClick={goToNextQuestion}
                disabled={pendingNoQuestionId === currentQuestion.id}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {currentQuestionIndex === eligibleQuestions.length - 1
                  ? t("Zobraziť súhrn", "View summary")
                  : t("Ďalej", "Next")}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </>
          )}
          {screen === "summary" && (
            <>
              <button
                type="button"
                onClick={() => {
                  const lastQuestion = eligibleQuestions[eligibleQuestions.length - 1];
                  setActiveQuestionId(lastQuestion?.id ?? null);
                  setScreen(lastQuestion ? "question" : "intro");
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                <ArrowLeft size={16} aria-hidden="true" /> {t("Späť k otázkam", "Back to questions")}
              </button>
              <div className="flex flex-wrap gap-2">
                {unansweredQuestions.length > 0 && (
                  <button
                    type="button"
                    onClick={reviewUnanswered}
                    className="rounded-lg border border-blue-700 bg-white px-4 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                  >
                    {t("Skontrolovať nezodpovedané", "Review unanswered")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                >
                  {t("Hotovo", "Done")}
                </button>
              </div>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
