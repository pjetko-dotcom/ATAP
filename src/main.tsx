import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { migrateWorkspaceSchema } from './utils/storage';
import favicon from './assets/favicon.svg?inline';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { migrateStoredAsvsWorkspaces } from './utils/asvsTriage';

migrateWorkspaceSchema();
let migrationFailed = false;
try {
  migrateStoredAsvsWorkspaces(localStorage);
} catch (error) {
  migrationFailed = true;
  console.error("ASVS workspace migration failed", error);
}

function Application() {
  const { t } = useLanguage();
  return <>
    {migrationFailed && (
      <div role="alert" className="relative z-[100] bg-red-100 p-3 text-sm text-red-900">
        {t("Migrácia ASVS analýz zlyhala. Skontrolujte úložisko alebo použite predchádzajúcu verziu aplikácie na obnovenie zálohy.", "ASVS analysis migration failed. Check storage or use the previous application version to restore a backup.")}
      </div>
    )}
    {!migrationFailed && <App />}
  </>;
}

document.getElementById('app-favicon')?.setAttribute('href', favicon);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageProvider><Application /></LanguageProvider>
  </StrictMode>,
);
