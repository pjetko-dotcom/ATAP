# Bezpečnostné zmeny a následné kroky

## Implementované v aktuálnej iterácii

### Verzia 1.5.0

- Aktualizované priame závislosti, `unzipper` pre ExcelJS a priame použitie
  `tar` v Electron builderi. Starší `tar` zostáva v `node-gyp` kvôli
  streamovému API; zvyšné nálezy a rozsah testovania uvádza bezpečnostný profil
  v README.
- Na Windows overené lint, 81 testov a bežný build s Node.js `26.15.0` LTS
  a npm `12.2.1`. Táto aktualizácia hostiteľa nemení Node.js pribalený
  v Electrone ani neodstraňuje upozornenia npm závislostí.

### Verzia 1.4.0

- Aktualizované Electron, Vite a vybrané závislosti; odstránený kritický nález v
  `cross-spawn`. Zostávajúce nálezy v nepriamych závislostiach `tar` a `glob` a
  obmedzenia ich opravy sú uvedené v
  [bezpečnostnom profile](./README.md#-bezpečnostný-profil).
- Rozšírený prenos záloh a snapshotov vrátane nastavení pracovného priestoru;
  neúplné historické snapshoty sa nedajú bezpečne obnoviť ako pracovná verzia.
  JSON zálohy aplikácia nešifruje.

### Verzia 1.1

1. **Robustnejšie lokálne úložisko:** spoločná dátová vrstva ošetruje čítanie,
   zápis, JSON parsing a kvótu úložiska bez tichého zlyhania.
2. **Bezpečnejšie identifikátory:** nové projekty používajú UUID alebo
   kryptograficky generovanú lokálnu náhodnú identifikáciu namiesto časovej
   pečiatky.
3. **Migrácia schémy:** startup vykonáva migráciu starších ASVS kľúčov na
   aktuálny `atap_asvs_v5_<id>` namespace a zaznamenáva schému `1.1`.
4. **Upozornenie na citlivé zálohy:** exportné dialógy jasne uvádzajú citlivý
   charakter architektúry, dôkazov, hrozieb a poznámok.

5. **Bind servera a API:** Express štandardne binduje na `0.0.0.0` (port
   `3000`), nie iba na localhost. Nastavte `HOST=127.0.0.1` pre lokálne
   použitie. API zostáva bez autentifikácie a nie je určené na vzdialené
   zdieľané nasadenie.
6. **Electron navigácia a sandbox:** renderer používa sandbox, bez Node
   integrácie a s izolovaným kontextom. Produkčné navigácie sú obmedzené na
   aplikáciu; HTTPS externé odkazy sa otvárajú v predvolenom prehliadači.
7. **Content Security Policy:** centrálna CSP sa poskytuje serverovou hlavičkou
   aj HTML meta tagom. Vývojové zdroje Vite/HMR sú odlíšené od produkcie.
8. **Activity log — obmedzenie:** odstránená je falošná pevná identita; log
   zobrazuje skutočné lokálne záznamy a označuje sa výslovne ako upraviteľný.
   Autor verzie je lokálne zadaný a neoverený. Záznamy nie sú autentifikované
   ani nemenné, a preto nejde o dôkazný alebo dôveryhodný bezpečnostný audit.
9. **Bezpečnejšia obnova záloh:** kontrola formátu, nebezpečných kľúčov, limitov
   veľkosti a počtu projektov, odstránenie zastaraných kľúčov pri overwrite a
   rollback uložených hodnôt pri chybe zápisu.
10. **CSV formula injection:** všetky exportované bunky sa citujú, escapujú
    úvodzovky a vzorce začínajúce po whitespace/control znakoch sa neutralizujú.

## Zostávajúce odporúčania

Tieto návrhy neboli súčasťou implementovanej bezpečnostnej iterácie. Pred
realizáciou je vhodné určiť rozsah nasadenia a požadovanú úroveň integrity dát.

1. **Dôveryhodný audit trail:** ak je potrebný bezpečnostný audit, zaviesť
   autentifikáciu a identitu používateľa, serverové append-only úložisko,
   autorizáciu, časové pečiatky generované serverom a exportovateľný auditný
   záznam. Klientsky log neprezentovať ako nemenný.
2. **Zjednotenie dátovej vrstvy:** rozhodnúť, či produkčným úložiskom bude
   localStorage/offline režim alebo PostgreSQL API. Odstrániť nejednoznačnosť
   medzi klientskymi dátami a samostatnými serverovými tabuľkami/API.
3. **Robustnosť úložiska:** centralizovať prístup k `localStorage`, ošetriť
   kvóty a poškodené JSON dáta s viditeľnou chybou a pridať obnoviteľný režim
   pri zlyhaní úložiska.
4. **Migrácie a kompatibilita záloh:** verzovať schémy dát, zaviesť explicitné
   migrácie záloh a testovať importy naprieč vydaniami vrátane duplicitných ID a
   konfliktov.
5. **Automatické zálohy a neuložené zmeny:** definovať politiku automatických
   snapshotov, indikáciu neuložených zmien, retenciu a bezpečné obnovenie po
   páde.
6. **Väčšie dátové objemy:** vyhodnotiť migráciu z localStorage na IndexedDB
   alebo serverové úložisko podľa očakávanej veľkosti projektov, životného cyklu
   záloh a požiadaviek na multi-user prístup.
7. **Regresné pokrytie:** rozšíriť testy na Electron navigačné pravidlá,
   hlavičky CSP v HTTP odpovediach, Vite HTML CSP, poškodené/starnúce zálohy a
   rollback pri zlyhaní viacerých druhov úložiska.
