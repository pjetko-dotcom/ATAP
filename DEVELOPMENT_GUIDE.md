# AVERT Developer Guide

This guide is the practical reference for setting up, running, testing, and
releasing AVERT from a fresh clone. For the product overview see
[README.md](./README.md); for the product and UX rules see
[PRODUCT_DESIGN_MANUAL.md](./PRODUCT_DESIGN_MANUAL.md) and
[UX_RECOMMENDATIONS.md](./UX_RECOMMENDATIONS.md); for release security see
[RELEASE_SECURITY_CHECKLIST.md](./RELEASE_SECURITY_CHECKLIST.md); for Windows
Electron packaging see [BUILD_ELECTRON.md](./BUILD_ELECTRON.md).

## Requirements

Use the Node.js and npm versions declared in [`package.json`](./package.json):
Node.js `>=22.12.0` and npm `>=10.0.0`. Electron is a development/build
dependency and is packaged with the desktop app.
On Windows, lint, tests and the standard build were verified with Node.js
`26.15.0` LTS and npm `12.2.1`. Prefer a current security-patched LTS release;
this tested combination does not change the minimum versions above.

## Start from a fresh clone

```sh
git clone <repository-url> atap
cd atap
npm ci
npm run lint
npm test
npm run dev
```

The development server normally listens on `http://localhost:3000`. To run the
desktop development app instead:

```sh
npm run electron:dev
```

Do not copy `node_modules/`, `dist/`, `public/`, or `release/` between machines.
They are generated locally and ignored by Git.

## Supported project commands

| Command                    | Purpose                                                                          |
| -------------------------- | -------------------------------------------------------------------------------- |
| `npm run dev`              | Run Express with Vite middleware for web development.                            |
| `npm run lint`             | Type-check the TypeScript project (`tsc --noEmit`).                              |
| `npm test`                 | Run the Node test suite in `src/utils/security.test.ts`.                         |
| `npm run build`            | Create the production web assets and bundle the Express server into `dist/`.     |
| `npm run build:websupport` | Generate static Apache assets for `/avert/` in `public/`, including `.htaccess`. |
| `npm run start`            | Serve the production build; run `npm run build` first.                           |
| `npm run electron:dev`     | Run the web dev server and Electron together.                                    |
| `npm run electron:preview` | Build and open the production renderer in Electron without making installers.    |
| `npm run electron:build`   | Build and package the Electron application for the host platform.                |

Before submitting changes, run `npm run lint`, `npm test`, and `npm run build`.
For changes to Electron startup, routing, or packaging, also use
`npm run electron:preview` or `npm run electron:build`. Before distribution,
complete the [release security checklist](./RELEASE_SECURITY_CHECKLIST.md).

## Source layout

- `src/App.tsx`: routes; screen modules are loaded lazily.
- `src/components/`: application screens and shared UI.
- `src/hooks/`: local workspace and analysis state.
- `src/context/`: version history and snapshot navigation state.
- `src/data/asvsData.ts`: ASVS 5.0.0 catalog and triage data used by the UI. The
  source CSV is `asvs_5.0.0_en.csv`.
- `src/data/userGuide.ts` and `src/components/UserGuide.tsx`: bilingual in-app
  guide content and accessible expandable topic navigation.
- `src/utils/`: backup/restore, exports, CSV sanitization, findings, version
  comparisons, and other shared logic.
- `src/db/` and `server.ts`: Drizzle/PostgreSQL schema and the Express
  server/API.
- `start.cjs`: forces production mode before loading the bundled server for
  `npm run start`.
- `electron/`: Electron main process and preload bridge.
- `contentSecurityPolicy.ts`: shared Content Security Policy construction.
- `PRODUCT_DESIGN_MANUAL.md`, `UX_RECOMMENDATIONS.md`, and
  `RELEASE_SECURITY_CHECKLIST.md`: product behavior, interaction principles, and
  release gates.
- `dist/`, `public/`, and `release/`: generated build output; never edit or
  commit these as source. The Websupport build removes `public/assets/` before
  generating fresh assets; it does not clean other files in `public/`.
  `deploy/websupport.htaccess` is the tracked source for the Apache
  configuration.

## Component map

### 1. Vizuálna mapa vrstiev aplikácie

Schéma zachytáva aktuálny projekt, nie všeobecnú full-stack aplikáciu. Vývojové
a build nástroje pripravujú frontend; nie sú jeho súčasťou pri bežnom používaní.

```text
                         POUŽÍVATEĽ
                              │
                              ▼
             PREHLIADAČ alebo ELECTRON RENDERER
       ┌─────────────────────────────────────────────┐
       │ React: komponenty, hooky a používateľské UI  │
       │ TypeScript/TSX: zdrojový jazyk a typy       │
       │ Tailwind CSS: utility triedy a štýly        │
       └──────────────────────┬──────────────────────┘
                              │ stav a údaje projektu
                              ▼
                    localStorage prehliadača

       VÝVOJ A BUILD                         VOLITEĽNÉ SERVEROVÉ API
 ┌─────────────────────────────┐         ┌─────────────────────────────┐
 │ Node.js + Vite              │         │ Node.js + Express           │
 │ dev middleware, HMR, build  │         │ /api/health, /api/analyses  │
 │ React a Tailwind pluginy    │         │ Drizzle ORM + pg pool       │
 └─────────────────────────────┘         └──────────────┬──────────────┘
                                                       │
                                                       ▼
                                                  PostgreSQL
```

Používateľské rozhranie aktuálne ukladá pracovné údaje do `localStorage`, nie do
PostgreSQL cez API. Express API je samostatná, obmedzená serverová
funkcionalita; samotné spustenie servera preto nevytvorí synchronizovaný
viacpoužívateľský pracovný priestor. Pri statickom nasadení na Apache API ani
PostgreSQL nie sú súčasťou balíka.

### 2. Kategorizácia technológií

| Kategória        | Technológia        | Úloha v AVERT                                                          | Súbory                                           |
| ---------------- | ------------------ | ---------------------------------------------------------------------- | ------------------------------------------------ |
| Vývoj a build    | Vite               | Vývojový middleware, HMR a zostavenie frontendu                        | `vite.config.ts`, `server.ts`                    |
| Jazyk a typy     | TypeScript         | Typy a zdrojový kód frontendu aj backendu; kontrola cez `tsc --noEmit` | `tsconfig.json`, `.ts`, `.tsx`                   |
| UI knižnica      | React              | Komponenty, hooky a aktualizácia rozhrania                             | `src/main.tsx`, `src/App.tsx`, `src/components/` |
| Štýly            | Tailwind CSS       | Utility triedy a generovanie CSS cez Vite plugin                       | `src/index.css`, `vite.config.ts`                |
| Runtime          | Node.js            | Spúšťa vývojové nástroje a Express server                              | `package.json`, `server.ts`                      |
| Webový framework | Express            | HTTP API, middleware a obsluha webu                                    | `server.ts`                                      |
| DB klient a ORM  | `pg` a Drizzle ORM | Pripojenie, connection pool a databázové dotazy                        | `src/db/index.ts`, `src/db/schema.ts`            |
| Databáza         | PostgreSQL         | Perzistencia pre existujúce serverové API                              | `src/db/schema.ts`, `src/db/migrations/`         |
| Desktop          | Electron           | Desktopový obal a samostatné lokálne úložisko                          | `electron/`                                      |

### 3. `.tsx` vs. `.jsx` vs. `.ts` vs. `.js`

| Prípona | Obsahuje JSX | Typické použitie                               |
| ------- | ------------ | ---------------------------------------------- |
| `.tsx`  | Áno          | React komponent v TypeScripte                  |
| `.jsx`  | Áno          | React komponent v JavaScripte                  |
| `.ts`   | Nie          | TypeScript logika, typy, utility alebo backend |
| `.js`   | Nie          | JavaScript logika alebo konfigurácia           |

Ak súbor obsahuje JSX, použite `.tsx` pre TypeScript alebo `.jsx` pre
JavaScript. Nasledujúce príklady ilustrujú rozdiel, nejde o súbory projektu:

```tsx
// UserCard.tsx: komponent obsahuje JSX
type Props = { name: string };

export function UserCard({ name }: Props) {
  return <div className="p-4">{name}</div>;
}
```

```ts
// formatName.ts: funkcia bez JSX
export function formatName(name: string): string {
  return name.trim();
}
```

### 4. Dátový tok: od kliknutia po uloženie

Bežná práca s projektom aktuálne prebieha lokálne:

```text
Klik v React komponente
        │
        ▼
Handler / hook ──► zmena stavu Reactu ──► aktualizácia UI
        │                                 (štýly aplikuje prehliadač)
        ▼
localStorage prehliadača alebo Electronu
```

Samostatné Express API má vlastnú cestu k databáze; súčasné pracovné rozhranie
naň svoje údaje neukladá:

```text
HTTP klient ──► Express /api/analyses ──► Drizzle ORM ──► pg ──► PostgreSQL
                    │                                            │
                    └────────────── JSON odpoveď ◄───────────────┘
```

`/api/health` je kontrolný endpoint a databázový dotaz nepotrebuje. API nemá
autentifikáciu ani autorizáciu; nevystavujte ho nedôveryhodnej sieti bez ich
doplnenia. V produkcii môže Express obsluhovať aj zostavený frontend, zatiaľ čo
pri vývoji používa Vite ako middleware, nie ako proxy na samostatný backend.

### 5. Štruktúra projektu

```text
ATAP/
├── package.json              npm skripty a závislosti
├── vite.config.ts            Vite a pluginy React/Tailwind
├── tsconfig.json             nastavenie TypeScriptu
├── server.ts                 Express API a Vite middleware
├── src/
│   ├── main.tsx              vstupný bod Reactu
│   ├── App.tsx               koreňové rozhranie a routovanie
│   ├── index.css             Tailwind import a spoločné štýly
│   ├── components/           obrazovky a UI komponenty
│   ├── hooks/                stav pracovného priestoru a analýz
│   ├── utils/                zálohy, exporty a spoločná logika
│   └── db/                   Drizzle schéma, pripojenie a migrácie
├── electron/                 desktopový obal
└── deploy/                   konfigurácia statického nasadenia
```

### 6. Závislosti a bezpečnostná hranica

```text
TypeScript/TSX ──► React komponenty ──► Tailwind triedy a CSS
Vite + pluginy ──► vývoj a build frontendu
Express ──► Node.js
Express ──► Drizzle ORM ──► pg ──► PostgreSQL
React pracovný priestor ──► localStorage
```

**Pravidlo:** Ak má frontend pracovať s PostgreSQL, musí na to použiť
dôveryhodný backend API, nie priame databázové pripojenie z prehliadača.
Databázové prihlasovacie údaje nesmú byť súčasťou kódu ani konfigurácie
odosielanej do prehliadača.

## Data and persistence

The interactive workspace currently persists primarily in browser/Electron
`localStorage`, scoped by analysis ID. Browser data is origin-specific; web and
Electron data stores are not automatically synchronized.

AVERT 1.0 retains the legacy `atap_*` storage keys, Electron `appId`
(`com.atap.threatanalysis`), and previous ATAP `userData` directory so upgrades
keep existing analysis data. Backup filenames use AVERT branding, while their
internal `atap_full_backup` type remains unchanged for import compatibility. See
the [migration guide](./MIGRATION_AND_DEVELOPMENT.md) before changing these
identifiers.

Important keys include:

- `atap_analyses`: analysis metadata and version snapshots.
- `atap_asvs_v5_<id>`: ASVS requirement status, evidence, and traceability. The
  legacy `atap_asvs_<id>` key is read in selected compatibility paths.
- `atap_threats_<id>` and `atap_architecture_<id>`: threat register and DFD
  model.
- `atap_context_<id>`: application context.
- `atap_triage_v5_<id>`, `atap_asvs_target_level_<id>`, and `atap_logs_v5_<id>`:
  triage, target level, and activity history.
- `atap_findings_<id>`: findings derived from ASVS requirements marked Missing
  or Partial.

In the Threat Register, ASVS links are suggested from a threat's STRIDE
category, title, and description. Suggestions are heuristic and require review;
users can edit the references directly or append suggestions without replacing
existing links. The free-text mitigation plan is stored separately from ASVS
references.

### Architecture model and trust zones

The Architecture Model stores components, data flows, and trust zones together
in `atap_architecture_<id>`. The four starter zones are defaults for a new
model; users can add, rename, recolor, move, resize, and remove zones. At least
one zone must remain. Removing a zone moves its components to another zone.
Components are positioned and dragged within their assigned zone; changing a
component's zone places it inside the new boundary.

Flows can be created or edited with their protocol, synchronous/asynchronous
transfer type, data description and classification, encryption, and sender
authentication. Protocols and component technology stacks use alphabetized
selectors with native keyboard type-to-select; custom values and older saved
values remain supported. TLS flows can additionally record an NIST-listed
AES-GCM cipher suite and a separate NIST key-exchange/KEM proposal. The PQC
design status is derived as unknown, classical, or post-quantum; it records
intent only and does not verify the deployed TLS configuration. See
[NIST SP 800-52 Rev. 2](https://csrc.nist.gov/pubs/sp/800/52/r2/final) and
[FIPS 203](https://csrc.nist.gov/pubs/fips/203/final) for the algorithm basis.

Protocol labels distinguish plaintext `HTTP / REST` from `HTTPS` carried over
TLS. Mutual TLS is represented as `mTLS` on a TLS-based protocol (for example,
`Internal HTTPS / mTLS` or `gRPC over mTLS (HTTP/2)`); it is TLS handshake
authentication, not an HTTP header. Legacy labels that incorrectly described
mTLS as an HTTP header, or conflated a protocol with application-level
token/HMAC behavior, are normalized when saved models are loaded.

Clicking a flow connector opens its editor; the connector is also
keyboard-accessible with Enter or Space. The canvas supports horizontal/vertical
scrolling, 50–200% zoom, and Ctrl+mouse-wheel zooming. An optional, on-demand
DFD review reports encryption/authentication concerns and unspecified TLS/PQC
proposal details. It never blocks editing or saving; its findings are prompts,
not confirmed vulnerabilities, and can be dismissed with Cancel or Escape.

Older saved flows remain readable; missing security attributes are treated as
unknown/unset rather than assumed secure. Parallel connections are curved apart,
and the renderer tries alternate curves to route around intervening components.
Flows crossing between trust zones are highlighted in orange. The canvas reports
and highlights overlapping zones/components and reports any remaining flow
obstructions.

A flow crosses a trust boundary when its source and target components belong to
different zones. Each such flow gets STRIDE scenario suggestions linked to both
component IDs in `atap_threats_<id>`. Suggestions adapt to encryption,
authentication, classification, and transfer type; they are review prompts, not
confirmed vulnerabilities. The Threat Register marks them as needing review and
allows marking them reviewed. Editing a generated scenario preserves its link
and status and marks it as customized, so synchronization will not overwrite the
user's changes. Unmodified generated scenarios track the current flow details
and are removed when the flow is deleted, no longer crosses zones, or no longer
warrants that STRIDE category. Removing a component also removes its connected
flows; manually entered threats are not removed by DFD synchronization.

Threat metrics use one shared definition: **open** means status `Open`; **open
high/critical** additionally requires a `High` or `Critical` risk. `Mitigated`,
`Remediated`, and `Accepted` threats do not contribute to open-risk totals. The
seeded example analysis (`id=1`) has sample threats; newly created analyses
start without sample threats. See the
[product manual](./PRODUCT_DESIGN_MANUAL.md) for risk and ASVS formulas.

Use the JSON backup/restore feature when moving local workspace data between
browsers or machines. A production deployment of the Express API is not, by
itself, a synchronized multi-user workspace: the React workspace uses local
storage, and the API/database integration is limited. The API has no
authentication or authorization and must not be exposed to an untrusted network
without adding them.

JSON project backups include the separate `atap_findings_<id>` list and its
statuses, project version history, and workspace settings. Full archives also
include supported global settings. Backups are not encrypted by the application;
findings CSV is not a restorable JSON backup.

New backups use format 1.2. Import supports 1.0, 1.1, and 1.2; unknown versions
are rejected. Since 1.0 did not store findings, overwriting from it preserves
existing findings, while restoring as a new project leaves them absent. Older
application versions may not read 1.2. Preserve version-specific validation and
restoration semantics when evolving the format.

Backups can also contain `categorizationAnswers` from
`atap_project_categorization_<id>`. Older backups without this optional field
leave existing answers unchanged on overwrite and do not supply answers for a
new project. Older application versions may ignore this field. Complete
snapshots capture findings, categorization answers, ASVS state and phase,
architecture, threats, context, logs, and workspace preferences. Final and
historical versions are read-only; incomplete older snapshots cannot be safely
restored as a working version.

ASVS triage stores explicitly confirmed exclusions and their previous statuses.
An unknown answer remains unanswered. The Initial, Targeted, and Deep phases are
workspace views, independent of the selected target level and export scope; they
are not an official OWASP Top 10 mapping. Version 1.4.0 migrates old automatic
or unjustified N/A results to Pending for reassessment.

## In-app user guide

The **Help & Documentation** navigation link opens the SPA guide independently
of a project. From an open project, the `analysis` query parameter preserves its
context and enables links back to that project's screens. `topic` deep-links to
an expanded guide section in both browser and Electron routing; ordinary
expandable sections work with mouse and keyboard.

Maintain both languages and cross-topic IDs in `src/data/userGuide.ts`. The ASVS
overview uses canonical English chapter names from `asvsData.ts`; add or update
the explanations for both languages when those chapters change. Keep the
guidance aligned with actual behavior, especially risk formulas, generated
suggestions, backup limitations, and the difference between a report and a
certification.

## Environment and database

`PORT`, `HOST`, and `NODE_ENV` control the Express server. The server defaults
to port `3000` and host `0.0.0.0`; its API is unauthenticated. For a local-only
server, explicitly bind `HOST=127.0.0.1`. Review the deployment and security
implications before using a network-reachable host.

The optional PostgreSQL connection uses `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`,
and `SQL_DB_NAME`; Drizzle configuration may also use `SQL_ADMIN_USER` and
`SQL_ADMIN_PASSWORD`. Database schema lives in `src/db/schema.ts`. The current
package scripts do not provide a database migration command. The `.env.example`
contains server, host, and optional PostgreSQL placeholders; it is not a
complete deployment guide. Do not put real secrets in tracked files.

## Tests and changes

The current automated suite covers backup validation/rollback, CSV sanitization,
export scopes and metrics, executive report data and empty states, CSP behavior,
local profile/activity data, findings generation, version diffs, DFD flow
geometry/overlaps, and architecture STRIDE synchronization. Add a regression
test when changing these utilities. For UI work, also test the affected route
and interaction in a browser; a successful TypeScript check alone does not
verify user behavior.

Keep changes focused. Do not edit generated output under `dist/`, `public/`, or
`release/`. Preserve local-storage compatibility and backup import compatibility
when changing persisted data shapes.

## Verzia 1.1

The 1.1 release adds centralized local-storage helpers, a workspace schema
migration marker, save-status/error feedback, guided assessment progress, threat
bulk-review controls, component/ASVS/threat traceability links, and
keyboard/zoom improvements for the DFD. Bundle splitting for ExcelJS remains out
of scope.

## Versioning and releases

The application version is stored in `package.json`, `package-lock.json`, and
the Electron preload bridge in `electron/preload.cjs`. The UI reads the package
version; Electron Builder uses it in the generated product filenames. Update the
preload version to match when releasing; the test suite checks it.

For a patch release, update both manifests together, for example:

```sh
npm version patch --no-git-tag-version
```

Update the Electron preload version and add a release entry to
[CHANGELOG.md](./CHANGELOG.md). Then run the checks above and build:

```sh
npm run build
npm run electron:build
```

The configured release targets are NSIS installer and portable executable for
Windows, DMG for macOS, and AppImage for Linux. Native packaging/signing
requirements vary by operating system. Unsigned Windows binaries can trigger
SmartScreen warnings. Build output is placed in the ignored `release/`
directory; attach release artifacts through the project’s chosen distribution
mechanism rather than committing generated binaries.
