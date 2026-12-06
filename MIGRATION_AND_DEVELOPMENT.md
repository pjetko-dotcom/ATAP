# Migrating and Developing AVERT

This document covers the practical steps for cloning the repository, moving user
data, and understanding deployment boundaries. The maintained setup, commands,
source layout, tests, and release procedure are documented in the
[Developer Guide](./DEVELOPMENT_GUIDE.md). Product rules are in
[PRODUCT_DESIGN_MANUAL.md](./PRODUCT_DESIGN_MANUAL.md), UX proposals in
[UX_RECOMMENDATIONS.md](./UX_RECOMMENDATIONS.md), release security gates in
[RELEASE_SECURITY_CHECKLIST.md](./RELEASE_SECURITY_CHECKLIST.md), and Windows
Electron packaging details in [BUILD_ELECTRON.md](./BUILD_ELECTRON.md).

## Set up a fresh clone

Install the Node.js and npm versions required by the `engines` field in
`package.json`, then run:

```sh
git clone <repository-url> atap
cd atap
npm ci
npm run lint
npm test
npm run dev
```

## What belongs in Git

Commit source code, configuration, lockfiles, product/security documentation,
and required source assets/data. The package name and npm lockfile identify the
product as `avert-security-assessment-platform`; the version is in
`package.json`. Do not copy or commit generated dependencies/builds
(`node_modules/`, `dist/`, `public/`, `release/`) or local secrets (`.env`).
Check `.gitignore` for the current exclusions. Use `npm ci` to recreate
dependencies from the lockfile rather than copying `node_modules` between
machines. Before publishing outside the organization, obtain an approved project
license and verify redistribution rights for bundled datasets, icons, and other
third-party assets; do not infer a license from dependencies or the Electron
runtime.

For a move to a new Git host or CI provider, transfer the complete tracked
repository and history, configure required secrets in the destination's secret
manager, provision supported Node.js/npm versions, then run `npm ci`,
`npm run lint`, `npm test`, and `npm run build`. Keep the destination's release
signing credentials and deployment settings out of source control. Review the
[security checklist](./RELEASE_SECURITY_CHECKLIST.md) before creating artifacts.

## Moving analysis data

Analysis workspaces are stored primarily in browser or Electron `localStorage`;
they are not automatically synchronized between browsers, machines, or the web
and desktop versions. Use the application's JSON backup/export and
restore/import flow to transfer workspace data, including project version
history. A full archive additionally includes supported global settings. Treat
backups as sensitive: they may contain architecture, threat, evidence, and
activity-log data and are not encrypted by the application.

The AVERT rebrand intentionally preserves the Electron `appId`
(`com.atap.threatanalysis`), the prior ATAP `userData` directory, `atap_*`
local-storage keys, and the JSON backup type `atap_full_backup`. Do not rename
these compatibility identifiers without a separate data migration and upgrade
plan. New backups use format 1.2; imports also accept supported 1.0 and 1.1
single-project and archive backups. Older backups can lack findings,
categorization answers, or complete version snapshots; older application
versions may not read 1.2 backups.

Final and historical versions are read-only. A complete snapshot can be used to
create a working version, but incomplete older snapshots cannot be safely
restored as one. Reassess automatically excluded or unjustified N/A controls
migrated to Pending in version 1.4.0.

The activity log and version history are client-side data and can be edited by a
user. They are useful for traceability but are not an immutable security audit.

## Environment and deployment boundaries

The `.env.example` file contains AI Studio placeholders and is not a complete
server or PostgreSQL configuration. Do not commit credentials. PostgreSQL
settings, when needed, use `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, and
`SQL_DB_NAME`; Drizzle configuration can additionally use `SQL_ADMIN_USER` and
`SQL_ADMIN_PASSWORD`.

The Express server reads `HOST` and `PORT` from its environment and defaults to
`0.0.0.0:3000`. Its API has no authentication or authorization. Bind to
`127.0.0.1` for local-only use; do not expose it to an untrusted network without
adding appropriate access controls. The database/API integration does not make
the local-storage workspace a synchronized multi-user application.

For versioning and release builds, update both `package.json` and
`package-lock.json`; see the release instructions in the
[Developer Guide](./DEVELOPMENT_GUIDE.md).
