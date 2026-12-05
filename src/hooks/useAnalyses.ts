import { useState, useEffect, useCallback } from 'react';
import { AnalysisVersionSnapshot } from '../types/versioning';
import { asvsRequirements, type ASVSRequirement } from '../data/asvsData';
import { getCurrentUserName, LOCAL_ACTIVITY_ACTOR } from '../utils/activityLog';
import { getInitialThreatsForAnalysis, summarizeThreats, type Threat } from '../utils/threatModel';
import { calculateAsvsCoverage } from '../utils/asvsMetrics';
import { createLocalId, safeGetItem, writeJson } from '../utils/storage';
import { captureVersionWorkspace, commitVersionWrites, versionRestoreWrites } from '../utils/versionWorkspace';

export interface Analysis {
  id: string;
  name: string;
  systemType: string;
  asvsLevel: string;
  businessOwners: string;
  createdAt: string;
  status: string; // "Draft" | "Final" | "In Review"
  currentVersion: string; // e.g. "1.0" or "1.1"
  versions?: AnalysisVersionSnapshot[];
  demoScenario?: "avert-backend" | "avert-local";
}

const STORAGE_KEY = 'atap_analyses';

function readCurrentAnalyses(): Analysis[] {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === null) throw new Error("Analysis workspace is unavailable.");
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("Invalid analysis workspace.");
  return parsed;
}

function reportVersionError(error: unknown): never {
  const message = error instanceof Error ? error.message : "Version update failed.";
  console.error("Analysis version update failed", error);
  window.dispatchEvent(new CustomEvent("storage_workspace_update", {
    detail: { type: "storage-error", message },
  }));
  throw error instanceof Error ? error : new Error(message);
}

const SEED_V1_THREATS: Threat[] = [
  {
    id: "TR-001",
    title: "Session Hijacking via XSS",
    description: "An attacker could steal session cookies if XSS vulnerabilities exist in the user profile inputs.",
    stride: "Elevation of Privilege",
    likelihood: "Probably",
    impact: "Major",
    risk: "High",
    status: "Open",
    mitigation: "V4.3.1 (HttpOnly cookies), V5.1.1 (Output encoding)"
  },
  {
    id: "TR-002",
    title: "Parameter Tampering on Checkout",
    description: "Manipulation of product prices during checkout process via intercepting proxy.",
    stride: "Tampering",
    likelihood: "Probably",
    impact: "Major",
    risk: "High",
    status: "Open",
    mitigation: "V5.1.4 (Server-side validation)"
  },
  {
    id: "TR-003",
    title: "Brute Force of Admin Login",
    description: "Automated credential stuffing against the administrative portal.",
    stride: "Spoofing",
    likelihood: "Frequently",
    impact: "Major",
    risk: "Critical",
    status: "Open",
    mitigation: "V2.2.1 (Anti-automation), V2.3.1 (MFA)"
  }
];

const SEED_V1_ASVS_REQS: ASVSRequirement[] = asvsRequirements.map((req, idx) => {
  if (req.id === "V2.1.1") {
    return { ...req, status: "Missing", notes: "Chýba validácia komplexity hesiel na backend API." };
  }
  if (req.id === "V3.2.1") {
    return { ...req, status: "Partial", notes: "Tokeny nemajú nastavenú automatickú rotáciu." };
  }
  if (idx % 3 === 0) {
    return { ...req, status: "Implemented" };
  }
  return { ...req, status: req.status || "Missing" };
});

const SEED_V1_SCOPED_REQS = SEED_V1_ASVS_REQS.filter(requirement => requirement.level <= 2);
const SEED_V1_THREAT_SUMMARY = summarizeThreats(SEED_V1_THREATS);

// Seed initial baseline snapshot for Retail Banking API v1.0
const SEED_V1_SNAPSHOT: AnalysisVersionSnapshot = {
  version: "1.0",
  label: "Iniciálny bezpečnostný baseline",
  createdAt: "2026-03-10T10:00:00.000Z",
  createdBy: LOCAL_ACTIVITY_ACTOR,
  status: "Final",
  changeSummary: "Iniciálna verzia bezpečnostnej analýzy pred vstupom do auditu. Identifikované kľúčové riziká v autentifikácii a parameter tampering.",
  asvsLevel: "2",
  metrics: {
    asvsCoverage: calculateAsvsCoverage(SEED_V1_ASVS_REQS, 2),
    totalOpenThreats: SEED_V1_THREAT_SUMMARY.open,
    criticalRisks: SEED_V1_THREAT_SUMMARY.openHighOrCritical,
    openFindings: SEED_V1_SCOPED_REQS.filter(requirement =>
      requirement.status === "Missing" || requirement.status === "Partial"
    ).length,
    totalImplemented: SEED_V1_SCOPED_REQS.filter(requirement => requirement.status === "Implemented").length,
    totalReqs: SEED_V1_SCOPED_REQS.length
  },
  data: {
    context: {
      businessPurpose: "E-commerce & retail banking platform for end-customers.",
      dataClassification: "Confidential",
      complianceRequirements: ["GDPR"],
      userTypes: ["Unauthenticated", "Customer", "Admin"],
      internetFacing: true
    },
    threats: SEED_V1_THREATS,
    asvsReqs: SEED_V1_ASVS_REQS
  }
};

const DEFAULT_ANALYSIS: Analysis = {
  id: "1",
  name: "Retail Banking API v2.4",
  systemType: "api",
  asvsLevel: "2",
  businessOwners: "team@example.com",
  createdAt: "2026-03-10T10:00:00.000Z",
  status: "Draft",
  currentVersion: "1.1",
  versions: [SEED_V1_SNAPSHOT]
};

function normalizeAnalyses(items: any[]): Analysis[] {
  return items.map(item => {
    const currentVer = item.currentVersion || (item.versions && item.versions.length > 0 ? item.versions[item.versions.length - 1].version : "1.0");
    const versionsList = Array.isArray(item.versions) ? item.versions : [];
    
    // If analysis id is 1 and has no versions, inject baseline v1.0
    if (item.id === "1" && versionsList.length === 0) {
      versionsList.push(SEED_V1_SNAPSHOT);
    }
    
    return {
      ...item,
      currentVersion: currentVer,
      versions: versionsList,
      status: item.status || "Draft"
    };
  });
}

export function useAnalyses() {
  const [analyses, setAnalyses] = useState<Analysis[]>(() => {
    if (typeof window === 'undefined') return [DEFAULT_ANALYSIS];
    try {
      const stored = safeGetItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const normalized = normalizeAnalyses(parsed);
          writeJson(STORAGE_KEY, normalized);
          return normalized;
        }
      }
    } catch (e) {
      console.error('Failed to parse stored analyses', e);
    }
    const initial: Analysis[] = [DEFAULT_ANALYSIS];
    try {
      writeJson(STORAGE_KEY, initial);
    } catch (e) {}
    return initial;
  });

  useEffect(() => {
    const syncFromStorage = () => {
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            setAnalyses(normalizeAnalyses(parsed));
          }
        }
      } catch (e) {}
    };

    window.addEventListener('storage_workspace_update', syncFromStorage);
    window.addEventListener('storage', syncFromStorage);
    return () => {
      window.removeEventListener('storage_workspace_update', syncFromStorage);
      window.removeEventListener('storage', syncFromStorage);
    };
  }, []);

  const saveAnalysis = (analysis: Omit<Analysis, 'id' | 'createdAt' | 'status' | 'currentVersion' | 'versions'>) => {
    const newAnalysis: Analysis = {
      ...analysis,
      id: createLocalId("analysis"),
      createdAt: new Date().toISOString(),
      status: 'Draft',
      currentVersion: '1.0',
      versions: []
    };
    const updated = [...analyses, newAnalysis];
    setAnalyses(updated);
    try {
      if (!writeJson(STORAGE_KEY, updated)) return;
    } catch (e) {}
    window.dispatchEvent(new Event('storage_workspace_update'));
    return newAnalysis;
  };

  const updateAnalysis = useCallback((id: string, updates: Partial<Analysis>) => {
    const updated = analyses.map(a => a.id === id ? { ...a, ...updates } : a);
    try {
      if (!writeJson(STORAGE_KEY, updated)) return false;
    } catch (error) {
      console.error("Failed to save updated analysis", error);
      return false;
    }

    setAnalyses(updated);
    setTimeout(() => {
      window.dispatchEvent(new Event("storage_workspace_update"));
    }, 0);
    return true;
  }, [analyses]);

  const deleteAnalysis = (id: string) => {
    const updated = analyses.filter(a => a.id !== id);
    setAnalyses(updated);
    try {
      writeJson(STORAGE_KEY, updated);
    } catch (e) {}
    window.dispatchEvent(new Event('storage_workspace_update'));
  };

  /**
   * Rename an existing analysis and record an audit trail event.
   */
  const renameAnalysis = useCallback((id: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return false;

    setAnalyses(prev => {
      const target = prev.find(a => a.id === id);
      const oldName = target ? target.name : "";
      const updated = prev.map(a => a.id === id ? { ...a, name: trimmed } : a);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch (e) {
        console.error('Failed to save renamed analysis', e);
      }

      // Add audit log
      const logsKey = `atap_logs_v5_${id}`;
      try {
        const storedLogs = localStorage.getItem(logsKey);
        const prevLogs = storedLogs ? JSON.parse(storedLogs) : [];
        const newLog = {
          id: Date.now().toString(),
          action: oldName ? `Projekt premenovaný z "${oldName}" na "${trimmed}".` : `Projekt premenovaný na "${trimmed}".`,
          user: getCurrentUserName(),
          time: "Práve teraz"
        };
        localStorage.setItem(logsKey, JSON.stringify([newLog, ...prevLogs]));
      } catch (e) {}

      setTimeout(() => {
        window.dispatchEvent(new Event('storage_workspace_update'));
        window.dispatchEvent(new Event('storage'));
      }, 0);

      return updated;
    });

    return true;
  }, []);

  /**
   * Finalize the current version of an analysis into an immutable snapshot.
   */
  const finalizeVersion = useCallback((
    analysisId: string,
    params: {
      versionNumber?: string;
      label?: string;
      changeSummary?: string;
      createdBy?: string;
    }
  ) => {
    try {
      const current = readCurrentAnalyses();
      const targetAnalysis = current.find(a => a.id === analysisId);
      if (!targetAnalysis) throw new Error("Analysis not found.");
      const versionNumber = params.versionNumber || targetAnalysis.currentVersion || "1.0";
      const existingVersions = targetAnalysis.versions || [];
      if (existingVersions.some(v => v.version === versionNumber)) {
        throw new Error(`Version ${versionNumber} already exists and cannot be overwritten.`);
      }

      const { values, data } = captureVersionWorkspace(localStorage, analysisId);
      const reqsList = data.asvsReqs ?? (values.legacyAsvsReqs === null
        ? asvsRequirements : JSON.parse(values.legacyAsvsReqs));
      const threatsList = data.threats ?? getInitialThreatsForAnalysis(analysisId);
      const assessmentLevel = data.targetLevel ?? (Number(targetAnalysis.asvsLevel) || 2);
      const assessmentRequirements = reqsList.filter((r: ASVSRequirement) =>
        assessmentLevel === "all" || r.level <= assessmentLevel
      );
      const threatSummary = summarizeThreats(threatsList as Threat[]);
      const snapshot: AnalysisVersionSnapshot = {
        version: versionNumber,
        label: params.label || `Finálna verzia ${versionNumber}`,
        createdAt: new Date().toISOString(),
        createdBy: params.createdBy || getCurrentUserName(),
        status: "Final",
        changeSummary: params.changeSummary || `Verzia ${versionNumber} bola finalizovaná a uzatvorená.`,
        asvsLevel: targetAnalysis.asvsLevel || "2",
        metrics: {
          asvsCoverage: calculateAsvsCoverage(assessmentRequirements),
          totalOpenThreats: threatSummary.open,
          criticalRisks: threatSummary.openHighOrCritical,
          openFindings: assessmentRequirements.filter((r: ASVSRequirement) => r.status === "Missing" || r.status === "Partial").length,
          totalImplemented: assessmentRequirements.filter((r: ASVSRequirement) => r.status === "Implemented").length,
          totalReqs: assessmentRequirements.length,
        },
        data: { ...data, systemType: targetAnalysis.systemType },
        workspace: {
          format: 1,
          values,
          metadata: {
            name: targetAnalysis.name,
            businessOwners: targetAnalysis.businessOwners,
            systemType: targetAnalysis.systemType,
            asvsLevel: targetAnalysis.asvsLevel,
            demoScenario: targetAnalysis.demoScenario ?? null,
          },
        },
      };
      versionRestoreWrites(snapshot, analysisId);
      const versions = [...existingVersions, snapshot].sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }));
      const updated = current.map(a => a.id === analysisId
        ? { ...a, status: "Final", currentVersion: versionNumber, versions } : a);
      const auditLog = {
        id: Date.now().toString(),
        action: `Verzia v${versionNumber} bola úspešne finalizovaná a uzamknutá (Status: Final).`,
        user: params.createdBy || getCurrentUserName(),
        time: "Práve teraz",
      };
      commitVersionWrites(localStorage, new Map([
        [`atap_logs_v5_${analysisId}`, JSON.stringify([auditLog, ...(data.logs ?? [])])],
        [STORAGE_KEY, JSON.stringify(updated)],
      ]));
      setAnalyses(updated);
      window.dispatchEvent(new Event("storage_workspace_update"));
      return snapshot;
    } catch (error) {
      return reportVersionError(error);
    }
  }, []);

  /**
   * Create a new version continuing from the previous state.
   */
  const createNewVersion = useCallback((
    analysisId: string,
    newVersionNumber: string,
    params?: {
      changeSummary?: string;
      label?: string;
      cloneFromVersion?: string;
    }
  ) => {
    try {
      const current = readCurrentAnalyses();
      const targetAnalysis = current.find(a => a.id === analysisId);
      if (!targetAnalysis) throw new Error("Analysis not found.");
      if (!newVersionNumber || newVersionNumber === targetAnalysis.currentVersion ||
          targetAnalysis.versions?.some(v => v.version === newVersionNumber)) {
        throw new Error("The new version number must be unique.");
      }
      const snapshot = params?.cloneFromVersion
        ? targetAnalysis.versions?.find(v => v.version === params.cloneFromVersion) : undefined;
      if (params?.cloneFromVersion && !snapshot) throw new Error("Source version not found.");
      const writes = snapshot ? versionRestoreWrites(snapshot, analysisId) : new Map<string, string | null>();
      const metadata = snapshot?.workspace?.metadata;
      const logsKey = `atap_logs_v5_${analysisId}`;
      const rawLogs = snapshot ? writes.get(logsKey) : localStorage.getItem(logsKey);
      const prevLogs = rawLogs === null || rawLogs === undefined ? [] : JSON.parse(rawLogs);
      if (!Array.isArray(prevLogs)) throw new Error("Invalid audit log in workspace.");
      const newLog = {
        id: Date.now().toString(),
        action: `Vytvorená nová pracovná verzia v${newVersionNumber} (zo stavu v${snapshot?.version ?? targetAnalysis.currentVersion}).`,
        user: getCurrentUserName(),
        time: "Práve teraz"
      };
      writes.set(logsKey, JSON.stringify([newLog, ...prevLogs]));
      const updated = current.map(a => {
        if (a.id !== analysisId) return a;
        const restored = metadata ? { ...a, ...metadata, demoScenario: metadata.demoScenario ?? undefined } : a;
        return { ...restored, currentVersion: newVersionNumber, status: "Draft" };
      });
      writes.set(STORAGE_KEY, JSON.stringify(updated));
      commitVersionWrites(localStorage, writes);
      setAnalyses(updated);
      window.dispatchEvent(new Event("storage_workspace_update"));
      if (snapshot) window.dispatchEvent(new Event("atap_backup_restored"));
      return true;
    } catch (error) {
      return reportVersionError(error);
    }
  }, []);

  return { 
    analyses, 
    saveAnalysis, 
    updateAnalysis, 
    renameAnalysis,
    deleteAnalysis, 
    finalizeVersion, 
    createNewVersion 
  };
}
