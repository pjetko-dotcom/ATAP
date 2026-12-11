# História zmien

Zmeny sú zoradené od najnovšej verzie. Priebežné zmeny sa zaznamenávajú do
sekcie **Nevydané** a pri vydaní sa presunú pod číslo príslušnej verzie.

## Nevydané

## 1.5.0 — 2026-12-11

- Metódy overenia ASVS sú viditeľné priamo v tabuľke aj mobilných kartách;
  filter vyhľadáva primárnu aj sekundárnu metódu a umožňuje zobraziť
  požiadavky bez metódy. Filter nemení export.
- Príručka spresňuje obnovu triážových odpovedí a rozdiel medzi projektovou
  zálohou a metódami ASVS dodávanými s aplikáciou.
- Aktualizované Electron, Vite, Lucide a vývojové závislosti. ExcelJS používa
  opravený `unzipper`; pre priame použitie v Electron builderi je nastavený
  novší `tar`. Overený je export, streamové čítanie Excelu aj Windows build.
- V `node-gyp` zostáva starší `tar` kvôli kompatibilite streamového API;
  zostávajúce upozornenia `npm audit` pre `tar` a `glob` sú popísané v README.
- Lint, testy a bežný build overené na Windows s Node.js 26.15.0 LTS a npm
  12.2.1; minimálne požiadavky projektu sa nemenia.

## 1.4.4 — 2026-12-11

- Doplnené primárne a sekundárne metódy overenia ASVS podľa dodaného zošita,
  vrátane Excel exportu; chýbajúce metódy sa nedopĺňajú odhadom.
- Otázky o verejnom nahrávaní a získavaní súborov zaznamenávajú odpovede
  bez automatického vylúčenia požiadaviek.

## 1.4.3 — 2026-12-06

- Register hrozieb ponecháva tabuľke minimálny priestor a na menších
  obrazovkách umožňuje posúvanie k jej spodnej časti.
- Doplnená dvojjazyčná výhrada práv k vlastným častiam AVERT a upozornenie na
  licencie tretích strán; odstránené označenie Apache-2.0 z aplikačného súboru.
- Doplnené poradie Electron a Websupport buildu, aby výsledný `dist/` obsahoval
  statický balík s `.htaccess` pripravený na nasadenie.

## 1.4.2 — 2026-12-06

- Manažérsky report dopĺňa kontext, prioritné otvorené riziká so zaznamenanými
  opatreniami a ďalšie kroky; technický prehľad tvorí prílohu. Zodpovednosti a
  termíny pre opatrenia treba evidovať mimo aplikácie.
- Zobrazené sú najviac tri otvorené hrozby podľa evidovaného rizika a ID.
  Neoverené automatické návrhy sú označené a poradie aj opatrenia vyžadujú
  odborné posúdenie; chýbajúce údaje report priznáva.
- Spresnená tlačová úprava, dvojjazyčná príručka a testy výberu rizík.
  Dlhý používateľský text môže manažérske zhrnutie rozšíriť na viac strán.

## 1.4.1 — 2026-12-06

- Panel „Prehľad analýzy“ jasnejšie pomenúva priebeh overovania, prepojenia
  komponentov a auditnú stopu; jeho funkcia a ovládanie sú vysvetlené aj v
  príručke.
- Príručka dokumentuje porovnávanie verzií, výber základného a porovnávaného
  stavu, dostupné rozdiely a obmedzenia neúplných snapshotov.

## 1.4.0 — 2026-12-05

- Zjednotené akčné tlačidlá, navigácia a panely, jemné interakcie a
  čitateľnejšie štítky pri zachovaní kompaktného pracovného priestoru.
- Aktualizované Electron, Vite a vybrané závislosti vrátane opravy kritického
  nálezu v `cross-spawn`; známe zostávajúce nálezy sú popísané v bezpečnostnom
  profile.
- Dvojjazyčný postupný ASVS sprievodca s odpoveďou Neviem, kontrolou vylúčených
  požiadaviek a vetvením OAuth. Automatické pravidlá používajú iba technologicky
  špecifické oblasti.
- Nevyhodnotené kontroly začínajú ako Pending. Staré automatické alebo
  neodôvodnené N/A sa pri spustení vrátia na posúdenie; poznámky a dôkazy
  zostávajú zachované. Triáž uchováva pôvodné stavy.
- Tri fázy zobrazovania, oddelené od cieľovej úrovne a exportu; pridaný počet
  čakajúcich kontrol.
- Rozšírený prenos dát a verzií pomocou JSON zálohy. Záloha nie je šifrovaná
  aplikáciou.

## 1.3.6 — 2026-11-28

- ASVS vysvetľuje sekcie bez požiadaviek na zvolenej úrovni, ak obsahujú
  požiadavky na vyššej úrovni.
- Opravený dátum vytvorenia dvoch ukážkových analýz AVERT na 28. 11. 2026 aj v
  existujúcich lokálnych kópiách s pôvodným dátumom.

## 1.3.5 — 2026-11-28

### Pridané

- Dve upraviteľné ukážkové analýzy AVERT: statická aplikácia s lokálnym
  úložiskom a manuálnymi JSON zálohami a modelovaný návrh PHP API s MariaDB.
  Súčasťou sú kontext, DFD, STRIDE, riziká, ASVS L2 a prepojené zistenia.
- Sekcia ukážkových projektov na Prehľade. Ukážky sa jednorazovo pridajú do
  lokálneho úložiska bez prepísania existujúcich projektov; po odstránení ich
  možno znovu pridať.
- Stav a filter ASVS **Na posúdenie (Pending)** pre nevyhodnotené kontroly.
- Priebežná história zmien a testy ukážok, väzieb a obnovy.

### Zmenené a opravené

- ASVS ponúka zbalenie prehľadu a panelu kapitol; na nižších obrazovkách je
  prehľad predvolene skrytý. Komponenty v detailoch ASVS a kontextovom paneli
  pochádzajú z príslušného modelu DFD. Pridané odkazy zo zistení na požiadavky
  ASVS a z kontextového panela na komponenty DFD.
- Pri prepínaní projektov sa pracovný priestor načíta pre správny projekt a
  neprepisuje architektúru predchádzajúcimi dátami.
- JSON zálohy obsahujú aj odpovede kategorizácie. Pri prepise staršou zálohou
  bez týchto odpovedí sa existujúce odpovede zachovajú; staršie verzie aplikácie
  ich nemusia obnoviť.
- Websupport build pred zostavením čistí lokálny `public/assets/`; ostatný obsah
  `public/` nemaže, no `index.html` a `.htaccess` prepíše. Server sa tým
  automaticky nemení.
- Zosúladená verzia v Electron preload bridge a doplnená kontrola zhody s
  manifestom.

Ukážky sú pracovné predpoklady, nie vykonaný audit ani potvrdenie súladu. PHP
backend a databáza sú návrh, nie implementácia; TLS 1.3 a CSP treba overiť pri
skutočnom nasadení. Údaje projektov sú lokálne v prehliadači a treba ich
zálohovať.

### Už zahrnuté po 1.3.1

- Prísnejšie Apache hlavičky a obmedzenie známych crawlerov pre Websupport.
- Vizuálna mapa komponentov a dátových tokov v sprievodcovi pre vývojárov.

## 1.3.1 — 2026-11-28

- JSON zálohy zahŕňajú zistenia a ich stavy; staršie zálohy zostávajú
  podporované.
- Statický build pre Apache a nasadenie do `/avert/`.
- Spresnené voľby exportov, výpočty a manažérsky report vrátane vysvetlenia
  rozsahu a obmedzení.

## 1.3.0 — 2026-11-28

- Dvojjazyčná SPA príručka s rozbaľovacími sekciami, vzájomnými odkazmi a
  vysvetlením celého pracovného postupu vrátane DFD, STRIDE a všetkých kapitol
  ASVS.

## 1.2.1 — 2026-11-27

- Zjednotené posuvníky a slovenská terminológia „zistenia a nedostatky“.

## 1.2.0 — 2026-11-27

- Prepínanie rozhrania a nápovede medzi slovenčinou a angličtinou a samostatná
  voľba jazyka reportov.
- Názvy kapitol a oficiálne požiadavky ASVS zostávajú v angličtine;
  používateľské údaje sa automaticky neprekladajú.

## 1.1.0 — 2026-11-27

- Zlepšenia priebehu analýzy, ukladania, dostupnosti DFD a väzieb medzi
  komponentmi, hrozbami a ASVS.

## 1.0.0 — 2026-11-24

- Premenovanie aplikácie na AVERT so zachovaním kompatibility existujúcich
  lokálnych dát.
