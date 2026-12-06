# UX Recommendations

## Current usability improvements included

- Version 1.4.1 names the right-side workspace panel “Analysis overview” and
  documents its progress, traceability, activity, and pin/hover behavior. The
  user guide also explains version comparisons and their limits.
- Version 1.4.0 adds a Slovak/English, step-by-step ASVS triage wizard. Users
  can leave an answer unknown, review affected controls before confirming an
  exclusion, and revisit their answers; OAuth follow-up questions are skipped
  when OAuth/OIDC is not used.
- ASVS starts unevaluated controls as Pending and offers Initial (L1), Targeted
  (selected level), and Deep (L1–L3) views. These are display scopes, not an
  official OWASP Top 10 mapping; the target level and exports remain separate.
- Buttons, navigation, panels, dashboard, and ASVS use more consistent styling
  and subtle interactions. The layout remains compact for laptop screens,
  provides visible keyboard focus, and respects reduced-motion preferences.
- JSON backups include version history and additional workspace settings for
  transfers; the application does not encrypt the exported file. Final and
  historical versions are read-only; incomplete older snapshots cannot be safely
  restored to a working version.
- Verzia 1.1 pridáva stavy pokroku pre kontext, DFD, STRIDE, ASVS a findings
  priamo do analýzy.
- Zobrazuje stav uloženia a explicitne upozorňuje na chyby lokálneho úložiska
  alebo jeho kvóty.
- Záloha upozorňuje na citlivý obsah a zaznamenáva čas poslednej exportovanej
  zálohy.
- Threat register podporuje filter na neoverené návrhy, výber viacerých hrozieb
  a hromadné označenie ako skontrolované.
- ASVS a Threat Register obsahujú odkazy na súvisiace komponenty, hrozby a ASVS
  kontroly.
- DFD podporuje klávesové presúvanie komponentov, zameranie prekrývajúcich sa
  prvkov, zoom-to-fit a preskúmanie voliteľných upozornení.

- Help now describes AVERT's architecture, STRIDE, risk, ASVS, findings,
  reporting, and backups, and clarifies that generated scenarios require human
  review.
- Newly created analyses no longer inherit the seeded example threat register.
  The default sample analysis remains identifiable as the example.
- Threat totals consistently distinguish open items from open High/Critical
  items.
- Selecting a component in the DFD lists only threats explicitly linked to its
  ID; each threat is a direct link to its filtered Threat Register row.
- ASVS coverage now uses the same weighted Partial formula and target-level
  scope in the workspace, dashboard, reports, and version metrics.

## Proposed improvements, prioritized

### P1 — Make the assessment flow measurable

1. **Guided progress with meaningful completion criteria.** Replace binary “has
   any data” completion with step states such as Not started, In progress, Needs
   review, and Complete. Define completion for context, DFD, STRIDE review,
   ASVS, and findings, and let each state link to the unresolved work.
2. **Review generated STRIDE scenarios in context.** Add a DFD-focused review
   queue grouped by trust-boundary flow, showing the flow's source, destination,
   classification, encryption/authentication, suggested categories, and review
   status. Support accept, dismiss-with-reason, and edit without losing the
   source-flow link.
3. **Expose the risk calculation at entry time.** Show the 4×4 risk result as
   likelihood and impact change, include the score/threshold explanation, and
   make clear that the matrix counts only Open items.
4. **Extend saving and backup safety.** Build on the existing save-error
   indicator, last-backup time, and sensitive-data warning by evaluating whether
   a persistent saved/unsaved indicator and clearer recovery guidance are
   needed.

### P2 — Reduce navigation and data-entry effort

1. **Extend bidirectional traceability.** Build on the existing links between
   ASVS, threats, and components: open a threat's DFD flow with both endpoints
   highlighted and show actionable empty states when relationships are missing.
2. **Extend bulk threat review.** Build on the existing unreviewed filter and
   bulk reviewed action; evaluate additional high-risk/open filters and a
   confirmation or reason when dismissing a generated scenario.
3. **Extend autosuggest without overwriting.** Build on the Threat Register's
   heuristic ASVS-reference suggestions and append-without-replacing action;
   evaluate component-link suggestions while preserving user-entered values and
   explaining their limitations.
4. **Improve table operation.** Add sortable columns, visible active-filter
   chips, a one-click “clear filters” action, and a result count. Keep the
   current search term when opening and returning from a linked record.

### P3 — Improve accessibility and larger-diagram handling

1. **Extend keyboard DFD editing.** Build on keyboard movement and flow
   selection by evaluating keyboard connection creation and a list/table
   alternative to the canvas. Announce selection and connection changes to
   assistive technology.
2. **Extend canvas navigation.** Build on zoom controls, zoom-to-fit, and
   overlap/obstruction warnings; evaluate a minimap or outline and further focus
   actions for unresolved items.
3. **Accessibility review.** Verify contrast, keyboard focus/order, modal focus
   trapping, screen-reader names, zoom/reflow, and non-color status indicators
   with automated and manual checks.

Prioritize P1 before adding more workflow surface area. Confirm each proposal
with users who perform threat-model reviews and ASVS assessments, then validate
changes against the design principles in
[PRODUCT_DESIGN_MANUAL.md](./PRODUCT_DESIGN_MANUAL.md).
