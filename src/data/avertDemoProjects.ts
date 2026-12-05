import { asvsRequirements, asvsTriageQuestions, getRequirementsForTriage, type ASVSRequirement } from "./asvsData";
import type { ArchComponent, DataFlow, TrustZone } from "../components/ArchitectureModel";
import type { ProjectBackupData } from "../utils/backupRestore";
import { generateFindingsFromAsvs, type Finding } from "../utils/findings";
import { calculateThreatRisk, syncArchitectureThreats, type Threat } from "../utils/threatModel";

export const AVERT_DEMO_DATE = "2026-11-28T10:00:00.000Z";
const TRACE_COLOR = "bg-indigo-50 text-indigo-700 border border-indigo-200";

type Scenario = "avert-backend" | "avert-local";
type Model = { components: ArchComponent[]; zones: TrustZone[]; flows: DataFlow[] };

function zone(id: string, name: string, x: number): TrustZone {
  return {
    id, name, x, y: 40, width: 380, height: 480,
    color: "text-blue-700", borderColor: "border-blue-300", bgTint: "bg-blue-50/20",
  };
}

function flow(id: string, from: string, to: string, protocol: string, encrypted: boolean, authenticated: boolean, dataDescription: string, dataClassification: DataFlow["dataClassification"] = "Confidential"): DataFlow {
  return {
    id, from, to, protocol, encrypted, authenticated, dataDescription,
    dataClassification, transferType: "Synchronous", pqcStatus: "unknown",
  };
}

const chapterNotes: Record<number, string> = {
  1: "Overiť kontextové kódovanie výstupu a spracovanie vstupov vrátane importovaného JSON.",
  2: "Overiť validáciu údajov analýzy, veľkostí a väzieb pred uložením alebo obnovou.",
  3: "Overiť bezpečnosť DOM, CSP a ďalších hlavičiek; CSP je iba predpoklad nasadenia.",
  4: "Posúdiť HTTP rozhrania a správanie servera podľa skutočného nasadenia.",
  5: "Overiť import JSON a export súborov vrátane limitov a bezpečného spracovania názvov.",
  6: "Posúdiť autentifikáciu podľa hraníc tohto scenára, nie podľa predpokladanej existencie účtov.",
  7: "Posúdiť životný cyklus relácií iba tam, kde budú používané.",
  8: "Overiť oddelenie prístupu k analýzam a administrátorským operáciám.",
  9: "Samostatné tokeny nie sú súčasťou tohto modelu.",
  10: "OAuth ani OIDC nie sú súčasťou tohto modelu.",
  11: "Posúdiť použitie kryptografie a správu kľúčov; samotný návrh nie je dôkaz.",
  12: "Samostatná HTTPS URL a TLS 1.3 sú predpoklad, konfiguráciu a certifikát treba overiť.",
  13: "Zdokumentovať komunikáciu a konfiguráciu hostingu a závislostí.",
  14: "Posúdiť citlivosť analýz, prístup k nim, uchovávanie a ochranu záloh.",
  15: "Preskúmať závislosti, bezpečnú architektúru, aktualizácie a dostupnosť.",
  16: "Overiť zaznamenávanie udalostí, ich integritu a ochranu citlivých údajov.",
  17: "WebRTC v tomto scenári nie je použité.",
};

const refs: Record<string, string[]> = {
  "Spoofing": ["V6.1.1", "V8.2.1"],
  "Tampering": ["V1.1.1", "V2.1.1"],
  "Repudiation": ["V16.2.1", "V16.1.1"],
  "Information Disclosure": ["V14.1.2", "V14.2.4"],
  "Denial of Service": ["V5.2.1", "V15.1.3", "V15.2.2"],
  "Elevation of Privilege": ["V8.1.1", "V8.2.1", "V8.3.1"],
};

const strideText: Record<string, [string, string]> = {
  "Spoofing": ["Vydávanie sa za dôveryhodného účastníka", "Overiť identitu účastníka a spôsob priradenia operácií."],
  "Tampering": ["Neoprávnená zmena analýzy alebo prenášaných dát", "Validovať vstupy, integritu a chrániť príslušnú hranicu."],
  "Repudiation": ["Spochybnenie vykonanej operácie", "Navrhnúť primerané a chránené záznamy udalostí bez citlivého obsahu."],
  "Information Disclosure": ["Sprístupnenie dôverných analýz", "Minimalizovať údaje a overiť ochranu prenosu aj uloženia."],
  "Denial of Service": ["Vyčerpanie kapacity spracovaním dát", "Overiť limity veľkosti, zdrojov a obnoviteľnosť."],
  "Elevation of Privilege": ["Prístup k operáciám mimo oprávnenia", "Posúdiť autorizáciu na dôveryhodnej hranici a najnižšie oprávnenia."],
};

function buildModel(scenario: Scenario): Model {
  const backend = scenario === "avert-backend";
  const prefix = backend ? "be" : "local";
  const zones = [
    zone(`${prefix}-client-zone`, "Prehliadač používateľa", 20),
    zone(`${prefix}-host-zone`, backend ? "Websupport – navrhovaná webová vrstva" : "Statický hosting", 440),
    zone(`${prefix}-data-zone`, backend ? "Navrhované dátové úložisko" : "Lokálne úložisko zariadenia", 860),
  ];
  const components: ArchComponent[] = backend ? [
    { id: "be-browser", name: "AVERT v prehliadači", type: "client", zoneId: zones[0].id, tech: "React / TypeScript", x: 70, y: 140 },
    { id: "be-host", name: "Apache / statický web", type: "service", zoneId: zones[1].id, tech: "Websupport / Apache", x: 490, y: 100 },
    { id: "be-api", name: "Navrhované PHP API", type: "service", zoneId: zones[1].id, tech: "PHP – hypotetický návrh", x: 490, y: 300 },
    { id: "be-db", name: "Navrhovaná MariaDB", type: "database", zoneId: zones[2].id, tech: "MariaDB – hypotetický návrh", x: 910, y: 140 },
  ] : [
    { id: "local-browser", name: "AVERT v prehliadači", type: "client", zoneId: zones[0].id, tech: "React / Vite / TypeScript", x: 70, y: 140 },
    { id: "local-host", name: "Apache / statické súbory", type: "external", zoneId: zones[1].id, tech: "Websupport / Apache", x: 490, y: 140 },
    { id: "local-storage", name: "localStorage prehliadača", type: "database", zoneId: zones[2].id, tech: "Web Storage / origin", x: 910, y: 110 },
    { id: "local-file", name: "Manuálna JSON záloha", type: "external", zoneId: zones[2].id, tech: "Súbor na zariadení používateľa", x: 910, y: 300 },
  ];
  const flows = backend ? [
    flow("be-api-flow", "be-browser", "be-host", "HTTPS / TLS 1.3 (REST) – predpoklad", true, false,
      "Načítanie aplikácie a navrhované požiadavky API; TLS 1.3, CSP aj prihlásenie vyžadujú overenie."),
    flow("be-php-flow", "be-host", "be-api", "Interné rozhranie Apache / PHP", false, false,
      "Navrhované odovzdanie požiadavky PHP aplikácii; spôsob integrácie a izoláciu treba overiť."),
    flow("be-db-flow", "be-api", "be-db", "MariaDB / TCP – ochrana neoverená", false, false,
      "Navrhované čítanie a zápis analýz; šifrovanie a identita databázového klienta nie sú potvrdené."),
  ] : [
    flow("local-host-flow", "local-host", "local-browser", "HTTPS / TLS 1.3 – predpoklad", true, false,
      "Načítanie statického kódu; samostatná URL, TLS 1.3 a CSP nie sú overenou konfiguráciou.", "Public"),
    flow("local-storage-flow", "local-browser", "local-storage", "Web Storage API", false, false,
      "Analýzy sa ukladajú v localStorage daného originu; logická hranica perzistencie, nie sieťový prenos."),
    flow("local-file-flow", "local-browser", "local-file", "Manuálny export/import JSON", false, false,
      "Používateľ prenáša JSON zálohu ručne; obsah nie je automaticky šifrovaný aplikáciou."),
  ];
  return { components, zones, flows };
}

function buildThreats(model: Model, scenario: Scenario): Threat[] {
  const generated = syncArchitectureThreats([], model.flows, model.components, model.zones);
  return generated.map(threat => {
    const dataFlow = model.flows.find(item => item.id === threat.architectureFlowId)!;
    const [title, mitigation] = strideText[threat.stride];
    const likelihood = ["Denial of Service", "Information Disclosure", "Elevation of Privilege"].includes(threat.stride) ? "Probably" : "Unlikely";
    const impact = threat.stride === "Information Disclosure" || threat.stride === "Elevation of Privilege" ? "Major" : "Moderate";
    return {
      ...threat,
      title: `${title}: ${dataFlow.id}`,
      description: `DEMO, ${scenario === "avert-backend" ? "hypotetický návrh" : "lokálny scenár"}: ${dataFlow.dataDescription} Scenár ${title.toLowerCase()} predstavuje riziko na modelovanej hranici, nie potvrdený útok ani auditný nález.`,
      likelihood, impact, risk: calculateThreatRisk(likelihood, impact),
      mitigation: `${mitigation} Návrh opatrenia, účinnosť nie je overená.`,
      asvsRefs: [...refs[threat.stride]],
      architectureCustomized: true,
      architectureReviewed: false,
    };
  });
}

function buildRequirements(model: Model, threats: Threat[], scenario: Scenario): { requirements: ASVSRequirement[]; findings: Finding[]; triageAnswers: Record<string, boolean> } {
  const backend = scenario === "avert-backend";
  const client = model.components[0].id;
  const service = backend ? "be-api" : "local-browser";
  const store = backend ? "be-db" : "local-storage";
  const file = backend ? "be-browser" : "local-file";
  const componentForChapter: Record<number, string> = {
    1: client, 2: service, 3: client, 4: backend ? "be-host" : "local-host",
    5: file, 6: service, 7: service, 8: service, 9: service, 10: service,
    11: store, 12: backend ? "be-host" : "local-host", 13: backend ? service : "local-host",
    14: store, 15: client, 16: service, 17: client,
  };
  const exclusions: Record<string, string> = {
    "triage-webrtc": "V modelovanom rozsahu nie je WebRTC ani TURN.",
    "triage-jwt-tokens": backend
      ? "Návrh neobsahuje samostatné tokeny JWT ani PASETO; uvažuje stavové relácie."
      : "Lokálny model neobsahuje samostatné tokeny JWT ani PASETO.",
    "triage-oauth-oidc": "Model nepoužíva OAuth ani OpenID Connect.",
  };
  const triageAnswers: Record<string, boolean> = {
    "triage-webrtc": false, "triage-jwt-tokens": false, "triage-oauth-oidc": false,
    "triage-csv-formula-export": true,
  };
  const excluded = new Map<string, { reason: string; ruleIds: string[] }>();
  for (const [id, reason] of Object.entries(exclusions)) {
    const question = asvsTriageQuestions.find(item => item.id === id)!;
    for (const reqId of getRequirementsForTriage(question)) {
      excluded.set(reqId, {
        reason: `Vylúčené triážou: ${question.category}. ${reason}`,
        ruleIds: [...(excluded.get(reqId)?.ruleIds || []), id],
      });
    }
  }
  const gaps: Record<string, [string, string]> = backend ? {
    "V6.1.1": ["Ochrana prihlásenia nie je navrhnutá", "DEMO: V hypotetickom návrhu zatiaľ chýba špecifikácia ochrany proti hádaniu hesiel; pred realizáciou navrhnúť limity a overiť ich."],
    "V8.1.1": ["Nie je definovaná matica oprávnení", "DEMO: Návrh zatiaľ neurčuje pravidlá prístupu používateľov k jednotlivým analýzam. Doplniť a overiť autorizáciu."],
    "V14.1.2": ["Chýbajú pravidlá ochrany analýz", "DEMO: Pre hypotetickú databázu a zálohy treba ešte určiť retenciu, oprávnenia a šifrovanie."],
    "V16.1.1": ["Chýba návrh bezpečnostných záznamov", "DEMO: Inventár udalostí, retencia a ochrana záznamov nie sú v návrhu stanovené."],
  } : {
    "V8.3.1": ["Lokálny režim nemá dôveryhodnú serverovú autorizáciu", "DEMO: Statický režim pracuje v prehliadači a nepredstavuje serverovú hranicu autorizácie. Nezdieľať origin ani zariadenie medzi nedôveryhodnými osobami."],
    "V14.1.2": ["Ochrana manuálnych záloh nie je definovaná", "DEMO: JSON export obsahuje údaje projektu bez šifrovania aplikáciou. Určiť ochranu súboru, retenciu a bezpečné uloženie."],
    "V16.2.1": ["Lokálna história nie je nezávislý audit", "DEMO: Lokálne záznamy nemajú nezávisle overenú identitu ani ochranu pred úpravou. Nepovažovať ich za dôkaz auditovateľnosti."],
    "V15.1.3": ["Chýba plán obmedzenia náročných operácií", "DEMO: Pre import a spracovanie rozsiahlych analýz treba zdokumentovať limity zdrojov a postup obnovy dostupnosti. Ručne vytvárané zálohy treba pravidelne skúšať obnoviť."],
  };
  const requirements: ASVSRequirement[] = asvsRequirements.map(req => {
    const exclusion = excluded.get(req.id);
    const reason = exclusion?.reason;
    const gap = gaps[req.id];
    return {
      ...req,
      status: reason ? "N/A" : gap ? "Missing" : "Pending",
      traceability: reason ? [] : [...new Set([
        componentForChapter[req.chapterId],
        ...threats.filter(threat => threat.asvsRefs?.includes(req.id)).flatMap(threat => threat.componentIds ?? []),
      ])].map(id => ({ id, color: TRACE_COLOR })),
      notes: reason ? `DEMO – rozsah: ${reason}` : gap ? gap[1] :
        `DEMO – neoverené (Pending), nie dôkaz splnenia: ${chapterNotes[req.chapterId]} ${backend ? "PHP a MariaDB sú navrhované, neexistencia dôkazu nie je výsledok auditu." : "Lokálny režim: ochranu zariadenia a záloh treba posúdiť samostatne."}`,
      ...(reason ? { triageReason: reason, triageRuleIds: exclusion!.ruleIds, triagePreviousStatus: "Pending" as const } : {}),
    };
  });
  const evaluated = requirements.filter((req): req is ASVSRequirement => req.status === "Missing");
  const findings = generateFindingsFromAsvs(evaluated, []).map(finding => ({
    ...finding, title: gaps[finding.asvsRef][0], description: gaps[finding.asvsRef][1],
    severity: "Medium" as const,
  }));
  return { requirements, findings, triageAnswers };
}

/** Returns fresh, deterministic backup objects; it does not access browser storage. */
export function createAvertDemoProjects(): ProjectBackupData[] {
  return (["avert-backend", "avert-local"] as const).map(scenario => {
    const backend = scenario === "avert-backend";
    const model = buildModel(scenario);
    const threats = buildThreats(model, scenario);
    const { requirements, findings, triageAnswers } = buildRequirements(model, threats, scenario);
    return {
      version: "1.1",
      exportedAt: AVERT_DEMO_DATE,
      project: {
        id: `demo-${scenario}`, demoScenario: scenario,
        name: backend ? "DEMO: AVERT – hypotetický PHP backend" : "DEMO: AVERT – lokálna statická aplikácia",
        systemType: "web", asvsLevel: "2", businessOwners: "Ukážkový vlastník",
        createdAt: AVERT_DEMO_DATE, status: "Draft", currentVersion: "1.0", versions: [],
      },
      context: {
        businessPurpose: backend
          ? "DEMO: návrh AVERT so samostatnou HTTPS URL na Websupporte, hypotetickým PHP API a MariaDB. Cieľom je zdieľanie bezpečnostných analýz; backend ani jeho kontroly nie sú potvrdené. Kategorizácia predpokladá prístup ku kódu a tímu pri budúcom overení; ide o pracovný predpoklad, nie vykonaný audit."
          : "DEMO: statická aplikácia AVERT ukladá analýzy do localStorage prehliadača; používateľ ručne exportuje a obnovuje JSON zálohy. Nejde o viacpoužívateľskú serverovú službu. Kategorizácia predpokladá prístup ku kódu a tímu pri budúcom overení; ide o pracovný predpoklad, nie vykonaný audit.",
        dataClassification: "Confidential", complianceRequirements: ["GDPR"],
        userTypes: backend ? ["Unauthenticated", "Customer", "Admin", "Auditor"] : ["Unauthenticated"],
        internetFacing: true,
      },
      targetLevel: 2,
      architecture: model,
      threats,
      asvsReqs: requirements,
      findings,
      triageAnswers,
      categorizationAnswers: {
        "cat-1-data-type": "internal-pii",
        "cat-2-criticality": "standard-app",
        "cat-3-regulations": "gdpr-dora-pci",
        "cat-4-trust": "code-review-threat-model",
        "cat-5-practical-resources": "full-access-code",
      },
      auditLogs: [],
    };
  });
}
