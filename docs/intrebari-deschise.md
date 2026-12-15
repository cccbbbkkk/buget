# Intrebari deschise (actualizat 2026-11-20)

Fiecare intrebare are propunerea implicita; „ok” inseamna propunerea. Raspunsurile se muta in „Decise” cu data si se
consemneaza in `cerinte.md` / `analiza-chelt.md` / `model-domeniu.md`.

## A. Pentru model (raspuns acum sau in prima sesiune pe acest workspace)
- **A1 Granularitatea migrarii.** O celula `valoare` are de obicei mai multi termeni (`=263.19+161.91+(0)+150.52`), iar
  eticheta are zilele si sursele (`lidl rf14.17 bm.8.12 rl.16.23`). Variante: (a) o tranzactie pe rand si luna, cu
  formula in nota; (b) spargerea termenilor in cumparaturi separate, cu zi si cont, acolo unde numarul de zile din
  eticheta = numarul de termeni, altfel (a). **Propun (b)**: mai multa munca la scriptul de migrare, dar istoricul 2022-2025
  devine comparabil cu datele noi.
- **A2 Bacsis in istoric.** Termenii de pana la 15 lei adunati dupa o suma mai mare la bolt / glovo / tazz / bringo /
  freshful se migreaza ca bacsis. **Propun pragul 15 lei**; ce e peste ramane cumparatura.
- **A3 Cheltuieli comune platite de un membru.** Analiza „pe membru” se face dupa contul platitor, fara impartire 50/50 a
  unei cheltuieli intre membri. **Propun fara split**; daca va fi nevoie, se adauga un camp „comuna / personala”.
- **A4 Categorii de venit.** Salariu, Prima, Chirie, Dobanda, Cashback / rewards, Rambursari primite, Altele. **Ok?**
- **A5 Imobile.** Impozitele `s3` (imobilul 1, detinut in comun) si `s2` (imobilul 2, al lui scuf) devin etichete „imobil 1” /
  „imobil 2” pe tranzactiile de impozit, intretinere, reparatii; **chiria (randul 108) vine de la imobilul 1?** Daca da,
  primeste aceeasi eticheta si se vede randamentul pe imobil.
- **A6 Nume afisate.** In aplicatie membrii apar ca „lup” si „scuf” sau cu prenumele? **Propun poreclele**, editabile.
- **A7 Versiunea noua a xlsx.** Cand o dai, migrarea se face pe ea. Are aceeasi structura (aceleasi randuri si blocuri
  de 5 coloane)? Se pune in `data/private/chelt-2026-MM.xlsx`.
- **A8 Definitia „ar ramane”.** Solduri conturi curente la inceput de luna + venituri asteptate - total plan luna
  (cum facea randul 110). Imprumuturile deschise si depozitele **nu** intra in „ar ramane”, doar in avere. **Ok?**
- **A9 Drepturi initiale.** Ambii membri cu scriere pe toate sectiunile; restrictiile se configureaza cand apar alti
  membri. **Ok?**
- **A10 Monede.** RON moneda de baza, EUR moneda de raportare; conturile pot fi in orice moneda (USD / USDT la Binance?).
  Cursurile zilnice din BNR, cu corectie manuala. **Ok?**

Din validarea modelului v0.1 pe dump (2026-11-20, detalii in `analiza-chelt.md`, sectiunea cu aceeasi data):
- **A11 Veniturile istorice.** Randurile 94-103 au in `valoare` veniturile lunii ca termeni cu flag (`IT94`, `ES97`,
  `NJ97`, `NJ102`). **Propun**: fiecare termen cu `*1` (sau fara flag) = tranzactie `venit` in contul randului, data 1 a
  lunii, categoria dedusa (suma mare recurenta = Salariu, `zile*tichet` la bonuri = Salariu / bonuri, decembrie cu
  comentariul `prima` = Prima); termenii cu `*0` = venit asteptat, neincasat (linie de plan fara tranzactie). Intrebari:
  `*0` inseamna „neincasat inca” sau „exclus din calcul”? Ce sunt `-9` / `-11` din `(<salariu>-9)` (comision, abonament)?
  **Propun** venitul net, cu formula in nota. Pe lista A4 adaug **Vanzari** (`repart olx`, `FB95`) si **Investitii**
  (`profit crypto`, `DX95`)?
- **A12 Soldurile in istoric.** Soldul real pe cont e cunoscut lunar (coloana `cheltuit` 94-103), dar cheltuielile sunt
  atribuite pe cont doar din 2022 (codurile din `ce`) si reconcilierea e globala. Variante: (a) `sold_initial` al
  fiecarui cont = soldul real la data trecerii (ultima luna din xlsx-ul nou); tranzactiile migrate dinainte servesc
  rapoartelor si nu intra in calculul soldului; istoricul averii vine din punctele de control; (b) sold initial din ian
  2019 + o tranzactie de ajustare pe cont si luna care inchide diferenta. **Propun (a)**: fara mii de ajustari
  artificiale, iar soldurile calculate sunt corecte de la lansare.
- **A13 Planul are si venituri si transferuri.** In xlsx, `ramb pc`, `depozit`, `card` erau linii de plan care scadeau
  „ar ramane”; cu `Datorii` scoasa din categorii, `linie_plan` primeste `tip` (cheltuiala / venit / transfer /
  imprumut), `categorie_id` devine optional si apare `cont_destinatie_id`. „Ar ramane” (A8) = solduri curente la
  inceput de luna + venituri planificate - cheltuieli planificate - transferuri planificate spre conturi care nu sunt
  curente (depozit, rambursare credit). **Ok?**
- **A14 Transferuri intre monede.** Cumpararea de EUR (`eur` in `Datorii`) iese in RON si intra in EUR: tranzactia
  primeste `suma_destinatie` (in moneda contului destinatie). Campul `moneda` de pe tranzactie dispare (= moneda
  contului); pentru plati cu cardul in alta moneda raman optionale `suma_originala` + `moneda_originala`, doar
  informativ. **Ok?**
- **A15 Imprumuturi in transe.** Aceeasi persoana primeste bani in mai multe transe (`LV107` / `MA107` / `MF107`).
  **Propun**: `imprumut` = dosarul (persoana, directie, moneda, scadenta, stare), fara `suma` si fara
  `tranzactie_initiala_id`; suma data = suma tranzactiilor `imprumut_dat` legate, sold deschis = date - restituiri.
  Tranzactiile de imprumut nu au `cont_destinatie_id` (banii ies la o persoana, nu intr-un cont al portofelului).
- **A16 Recurenta sabloanelor.** In loc de `lunar / anual`: `interval_luni` (1, 3, 6, 12) + `luna_start`, pentru
  impozite, ITP, asigurari, abonamente anuale. **Ok?**

## B. Tehnice (sesiunea urmatoare, inainte de schelet)
- **B1 Backend.** Supabase (Postgres, SQL, politici de acces pe rand, audit prin triggere, gratuit) vs. Firebase
  (Firestore, offline incorporat, NoSQL, reguli de securitate proprii). **Propun Supabase**; relatiile din model
  (tranzactie - plan - imprumut - etichete) sunt relationale, iar export / migrare SQL e simplu.
- **B2 Login.** Link pe e-mail (magic link) + Google, ambele active. **Ok?**
- **B3 Gazduire si repo.** GitHub Pages gratuit publica doar din repo public (codul nu contine date, `data/private/`
  e ignorat). Alternativa: repo privat + Cloudflare Pages, tot gratuit. **Propun GitHub Pages public** daca te simti
  confortabil cu codul public; altfel Cloudflare. Numele repo-ului? Workspace-ul local este `D:\work\buget` (creat).
- **B4 Pauza Supabase.** Proiectul gratuit intra in pauza dupa 7 zile fara trafic; keep-alive printr-un cron GitHub
  Actions care face un apel zilnic. **Ok?**
- **B5 Cursul BNR.** Preluare automata (necesita o functie pe server, Supabase Edge Function, din cauza CORS) vs.
  introducere manuala. **Propun automat cu corectie manuala.**
- **B6 Offline.** Faza 1: PWA cu cache si coada de scriere pentru introducerile facute fara semnal; local-first complet
  (SQLite pe dispozitiv) doar daca se publica in store. **Ok?**
- **B7 Unelte.** Instalare node LTS pe masina (winget) la inceputul scheletului. **Ok?**

## C. La import (mai tarziu)
- **C1** Lista bancilor / conturilor de importat si cate un extras exemplu per banca (CSV / XLSX), inclusiv bonuri de
  masa; se pun in `data/private/<banca>/`.
- **C2** Confirmarea primelor reguli de categorisire generate din dictionarul de comercianti.

## D. Decise
- **2026-11-10**: `lup` / `scuf` = cei doi membri, ambii cu venituri; conturi normalizate pe membru; `Datorii` =
  imprumuturi pe persoane cu restituiri partiale in alte luni; lista depozitelor la final; etichete multiple pe
  cheltuiala; intai modelul, datele la final.
- **2026-11-11**: legenda surselor de plata (`bm`/`b` bonuri de masa, `rf` Raiffeisen, `cc` card de credit, `r`/`rl`
  Revolut (Lup), `sr` Scuf Revolut, `s`/`si` Scuf / Scuf ING); `ramb pc` = rambursare anticipata a creditului ipotecar, motivul
  xlsx-ului; `lup w` = pranz la munca („lup Work”); `yn` fractionar = plata partiala; planul lunar ramane in model.
- **2026-11-16**: `|` separa doua surse de plata in aceeasi luna (`bolt 7.8.8 | 16`: 7 si 8 dintr-un cont, 16 din
  contul lui scuf; `x | y` = fara bolt luna aceea; `r1.5.6 | 19.7` = Revolut-ul meu pe 1, 5, 6); `B` = Binance; zona de
  sub randul 115 ramane pe mai incolo; `lup w`: datorii inchise, se migreaza net (se platea dintr-un cont si se primea
  in altul); `s3` / `s2` = impozit pe imobilul 1 (detinut in comun) / imobilul 2 (al lui scuf), numarul =
  ziua; se migreaza tot ce se poate; urmeaza o versiune a xlsx-ului cu cateva luni in plus, apoi completare din
  extrase de cont si introducere cash; bonuri de masa fizic / card irelevant, extras disponibil.
- **2026-11-27**: intrebarile se iau **cate una, in ordinea importantei** (utilizatorul revine rar la proiect);
  documentele folosesc **substituenti** in loc de sume sensibile si de nume (`<salariu_lup>`, `<persoana A>`; regula in
  `agent-instructions.md`); documentatia a fost anonimizata (sume, persoane, imobile, credit, proiectul de pornire) si
  repo-ul **reporneste fara istoric**, ca sa poata fi publicat pe github.com; primul commit = analiza, al doilea = o
  prima versiune a aplicatiei in care se pot **analiza datele incarcate**; datele de intrare pot fi fictive si trebuie
  sa poata fi **reluate de la zero** oricand (in testare), iar datele initiale „de productie” vor veni dintr-un xlsx
  nou, cu structura asemanatoare in proportie de peste 80% (deci citirea nu se bazeaza pe numere de rand fixe).
- **2026-11-27 (prima versiune)**: `app/` = pagina statica fara server si fara build, care citeste xlsx-ul in browser
  si il analizeaza; datele se pot sterge si reincarca oricand; exista date demonstrative fictive. Baza de date, loginul
  si introducerea de cheltuieli raman pentru pasii urmatori (sectiunea B). Constatare la verificare: in fisierul din
  oct 2025 totalurile recalculate sunt egale cu randul TOTAL in toate cele 82 de luni; 9 linii au celula `cheltuit`
  goala (apar in tabul „Verificari”).
- **2026-12-04 (B3 decis)**: repo **public** pe github.com, aplicatia publicata gratuit pe **GitHub Pages**
  (`.github/workflows/pages.yml` publica doar folderul `app/` la fiecare push pe `main`). Commit-urile folosesc adresa
  „noreply” de la GitHub, setata local in repo. Varianta cu repo doar local si Cloudflare Pages a fost abandonata.
- **2026-12-04 (B1 decis)**: backend = **Supabase** (Postgres + login + politici de acces pe rand). Utilizatorul vrea
  sa poata accesa baza si cu un client obisnuit de baze de date (DBeaver): se poate, fiind Postgres standard.
  Retusurile de afisare pe telefon se fac mai tarziu; pe datele demonstrative, in Firefox pe telefon, nu au aparut probleme.
- **2026-12-04 (portofel, pasul 1)**: proiect Supabase creat (regiune West EU); login prin **link pe e-mail**
  (B2, partea cu Google ramane pentru mai tarziu); schema in `supabase/migrations/0001_portofel.sql` (portofel, membri,
  conturi, categorii, tranzactii, jurnal, politici de acces pe rand), rulata de utilizator in SQL Editor; ecranul
  `app/portofel.html` = login, creare portofel, introducerea si stergerea unei cheltuieli. Biblioteca Supabase este
  copiata in `app/vendor/` (fara CDN). Neverificat de asistent: tot ce cere login (nu are cont in proiect).
- **2026-12-04 (confirmat de utilizator)**: migrarea `0001_portofel.sql` a rulat cu succes; loginul cu link pe
  e-mail, crearea portofelului si adaugarea unei cheltuieli din contul „Numerar” functioneaza pe adresa publicata.
  Urmeaza, in ordine propusa: conturi (adaugare / editare), invitarea celui de-al doilea membru.
- **2026-12-09 (precizari ale utilizatorului)**: conturile nu se definesc toate de la inceput: se adauga si se
  modifica oricand, **oricate** (inclusiv mai multe portofele de numerar); aplicatia trebuie sa arate in orice moment
  **ce bani sunt si unde**; **numarul de membri nu este limitat**; etichetele multiple pe cheltuiala (C4) servesc si
  la gruparea cheltuielilor facute pentru **alta gospodarie** (cadouri, sanatate etc.).
- **2026-12-09 (portofel, pasul 2)**: `supabase/migrations/0002_conturi_etichete.sql` (sold de pornire + data lui pe
  cont, vederea `account_balances`, `tags`, `transaction_tags`); in `app/portofel.html`: adaugare / modificare /
  dezactivare conturi, sold pe cont si total pe moneda, etichete la introducerea cheltuielii. Regula de sold: se
  aduna doar tranzactiile din ziua soldului de pornire sau de dupa (propunerea A12, aplicata la conturile noi).
  Verificat de asistent doar vizual, cu date fictive (`app/dev/portofel-preview.html`); salvarea reala o confirma
  utilizatorul. Lipsesc inca veniturile si transferurile intre conturi, deci soldul doar scade.
- **2026-12-09 (corectarea cheltuielilor)**: o cheltuiala introdusa gresit se poate **corecta** (suma, data, cont,
  categorie, comerciant, bacsis, nota, etichete), nu doar sterge; efectul se vede in luna ei si in solduri. Soldurile
  nu se stocheaza (nici cele de inceput de luna): se recalculeaza la fiecare afisare, deci o corectura se propaga
  singura. Cerut de utilizator; acceptat de el ca o inregistrare veche poate lipsi din lista ultimelor 50.
- **2026-12-09 (test cap-coada)**: utilizatorul a rulat `0002` si a creat un cont de test; `tools/e2e.sh` a trecut
  toate cele 27 de verificari pe baza reala: izolare intre portofele, conturi cu sold de pornire, etichete,
  cheltuiala mai veche decat soldul, corecturi de suma / data / cont cu sold recalculat, scrieri nepermise refuzate,
  stergere logica, jurnal cu valori vechi / noi. Rularea SQL ramane la utilizator (asistentul nu primeste token de cont).
- **2026-12-09 (portofel, pasul 3)**: `supabase/migrations/0003_venituri_transferuri.sql` (transfer intre
  conturi cu `to_account_id` si, la monede diferite, `to_amount`, adica propunerea A14; soldul include veniturile si
  transferurile; categorii de venit de pornire dupa propunerea A4 + Vanzari, Investitii, editabile ulterior); formularul
  din `app/portofel.html` are trei feluri de miscare: cheltuiala, venit, transfer. Migrarea a fost rulata de
  utilizator; `tools/e2e.sh` (extins cu venituri, transferuri, cumparare de valuta si refuzuri) trece 37 din 37.
- **2026-12-09 (grafice, G2)**: la cererea utilizatorului, graficele au trecut inaintea invitarii altor membri.
  `app/js/charts.js` deseneaza fara biblioteci: inel, coloane stivuite / alaturate, linii, bare orizontale, harta
  termica. Tab nou „Grafice” in pagina de analiza (filtru: toata perioada / an / luna) si card „Grafice” in portofel
  (bani pe conturi pe fiecare moneda, cheltuielile lunii pe categorii si pe etichete). Reguli alese: culoarea tine de
  categorie, nu de loc in clasament (primele 7 dupa totalul pe toata perioada, restul „Altele”); feliile sub 3% se
  aduna in „Altele”; niciun grafic cu doua axe; fiecare grafic are tabelul cu valorile. Cititorul de xlsx scoate acum
  si randurile `Casa EUR`, `in this mth`, `t E`. Verificat: `tools/selftest.sh` (si pe fisierul real), `tools/e2e.sh`
  38 din 38, capturi cu date fictive pe lat, pe telefon si pe fundal inchis. Neverificat: atingerile pe un telefon real.
- **2026-12-09 (luna „ca in Excel”)**: in tabul „Detaliu luna” din pagina de analiza exista vederea „Ca in Excel”:
  aceleasi randuri si coloane ca in foaie (numar de rand, litera coloanei, categ / ce / valoare / yn / cheltuit / t/cat,
  TOTAL, zona de solduri), formula la trecerea cu cursorul, doar citire. Lamurit cu utilizatorul: fisierul incarcat in
  pagina de analiza ramane in browser si nu ajunge in portofel; importul istoricului in portofel si stergerea in bloc
  nu exista inca.
- **2026-12-09 (import xlsx in portofel, in lucru)**: reguli confirmate de utilizator: (1) fiecare termen din formula
  unui rand devine o miscare, bacsisul se lipeste de comanda dinaintea lui; (2) ziua se ia din eticheta cand numarul
  de zile se potriveste cu numarul de plati, altfel **13 ale lunii** (ales de utilizator, ca miscarile fara zi sa fie
  usor de recunoscut); (3) contul vine din prescurtarea din eticheta, altfel „Neatribuit (import)”. In plus: randurile
  din Datorii devin transferuri catre „Imprumuturi si depozite (import)” (suma negativa = bani intorsi), veniturile
  vin din formulele soldurilor, lunile de dupa ultima cu cheltuieli nu se importa. Scaderile din formulele soldurilor
  (10 in fisierul real: ajustari mici si doua sume mari din 2024, inca nelamurite) **se pastreaza** ca venituri
  negative in categoria „Ajustari (import)”, cu nota „ajustare de lamurit” (cerut de utilizator; asa venitul lunii
  ramane cel din foaie). Ziua unui venit se ia din numele randului cand are tot atatea numere cati termeni are
  formula („cash 22-8” = 22 si 8; „chirie 12” = 12), altfel 13. Conturile
  create de import pornesc cu sold 0 la data importului, deci istoricul nu schimba soldurile de azi. Fiecare miscare
  are `source = 'import'` si `import_ref` (luna, celula, numarul platii); importul se sterge in bloc
  (`delete_imported`) si se reia; jurnalul primeste o linie pe import, nu una pe miscare. Cod: `app/js/import.js`,
  cardul „Import din fisierul xlsx” din portofel, `supabase/migrations/0004_import.sql` (rulat de utilizator; `tools/e2e.sh` trece, inclusiv sectiunea de import).
  Masurat pe fisierul real (`tools/selftest.sh`): 80 de luni, 7.096 miscari, cheltuielile si veniturile fiecarei luni egale cu foaia; doar
  988 au zi citita din eticheta si doar 227 au cont recunoscut, restul merg pe 13 si pe „Neatribuit (import)”.
  Urmeaza: vederea „Ca in Excel” in portofel, cu scriere (ceruta de utilizator). Cardul de credit se discuta intr-o
  sesiune separata.
- **2026-12-10 (cerute de utilizator, de programat)**: (1) **export / copie de siguranta** din portofel: un fisier
  descarcat din pagina cu toate miscarile, conturile, categoriile si etichetele, pentru backup periodic si pentru o
  eventuala schimbare de infrastructura; formatul preferat de utilizator este xlsx (CSV/JSON acceptabile). (2)
  **situatiile din zona de analiza, si pe datele din portofel**: utilizatorul a observat ca in portofel poate doar sa
  introduca date, fara taburile de analiza (rezumat, detaliu luna, „Ca in Excel”, comercianti, grafice). Cauza: acele
  vederi citesc setul de date produs de `chelt.js` din fisier, nu baza. Solutia propusa: un adaptor care construieste
  acelasi set de date din miscarile din baza, astfel incat vederile existente sa mearga neschimbate. Confirmat tot
  acum: randul „lichid depo ron5.17” inseamna zilele 5 si 17 (regula zilei din numele randului ramane).
- **2026-12-10 (constatari lunare, in lucru)**: utilizatorul a cerut ca averea totala si banii din conturi pe luni sa
  vina si ele din foaie, fara rescriere de mana. Hotarat: tabel nou `balance_snapshots`
  (`supabase/migrations/0005_constatari_lunare.sql`, de rulat de utilizator), cu un rand pe luna si pe fel: `account`
  (rand de cont de sub TOTAL: `expected` = cat ar fi trebuit, `amount` = cat era), `eur_rate`, `cash_eur`,
  `saved_eur`, `net_worth_eur`, `expected_total`, `remaining_total`, `actual_total`. Nu sunt miscari si nu intra in
  soldurile calculate. Importul le scrie cu `source = 'import'`, iar `delete_imported` le sterge odata cu miscarile;
  cele scrise de mana raman. Acelasi tabel va tine mai tarziu constatarile notate de aplicatie la sfarsit de luna
  (`source = 'auto'`). Masurat pe fisierul real: 1.327 de constatari in 80 de luni, avere totala in 48 dintre ele.
  Lunile de dupa ultima cu cheltuieli nu se importa nici aici (doua dintre ele au avere totala in foaie; de intrebat
  utilizatorul daca sunt cifre reale sau formule trase inainte). Urmeaza: puntea care construieste setul de date al
  paginii de analiza din baza, apoi „Ca in Excel” cu scriere.
- **2026-12-10 (situatii peste portofel, puntea)**: 0005 rulat de utilizator. `app/js/bridge.js` reface din baza
  (miscari + constatari lunare, citite in pagini de 1000) setul de date al paginii de analiza, deci taburile Rezumat,
  Grafice, Pe luni, Detaliu luna (cu „Ca in Excel”), Comercianti, Venituri si solduri merg peste portofel:
  `index.html?sursa=portofel` (legatura „Situatii si grafice” din portofel) sau butonul „Deschide datele din portofel”.
  Reguli: miscarile importate din aceeasi celula refac randul din foaie; cele de mana se strang pe luna + categorie +
  comerciant, cu zilele in eticheta („magazin 3.11.19”), pe randul pe care comerciantul il avea in foaie cand e liber;
  transferurile intre conturile proprii nu apar, cele importate din Datorii refac categoria Datorii; doar conturile in
  RON intra; „estimat” = cheltuit (portofelul nu tine estimari); randurile sunt renumerotate; tabul Verificari lipseste.
  Verificat: dus-intors pe fisierul real (80 de luni, 575 de comercianti, aceleasi cifre ca foaia), `tools/e2e.sh`
  51/51, previzualizare `app/dev/punte-preview.html?sursa=portofel`. Neverificat: cu sesiunea reala din browser.
  Urmeaza: „Ca in Excel” cu scriere; cardul de grafice din portofel sa nu mai dispara fara mesaj; export / backup.
- **2026-12-10 („Ca in Excel” cu scriere, peste portofel)**: in `index.html?sursa=portofel`, tabul Detaliu luna →
  „Ca in Excel”, un rand se deschide la atingere: platile lui (zi, suma, bacsis, cont) se corecteaza sau se sterg
  (stergere logica) si se adauga plati noi; un rand gol arata in gri comerciantul care sta acolo in alte luni si se
  completeaza la fel; „+ rand” adauga un comerciant nou in categorie. Ce se scrie devine o cheltuiala obisnuita in
  portofel (`source = 'manual'`); ziua propusa este 13 in lunile trecute si ziua de azi in luna curenta; contul
  propus este ultimul folosit (tinut in browser). O plata de mana la un comerciant care are deja rand importat in
  luna aceea se alatura acelui rand. Lunile merg pana la luna curenta, iar toate categoriile active apar, chiar goale.
  Doar de citit: categoria Datorii, zona de solduri de sub TOTAL, veniturile. Dupa o scriere pagina reface situatiile
  din randurile tinute local, fara a reciti baza. Cardul „Grafice” din portofel ramane mereu vizibil, spune ce ii
  lipseste si are legaturi catre „Luna ca in Excel” si catre toate graficele. Verificat: autotest (plata de mana se
  alatura randului importat), `tools/e2e.sh`, capturi pe `app/dev/punte-preview.html` (`&auto=rand|nou|gol`), cu baza
  simulata. Neverificat: scrierea din pagina reala, cu sesiunea utilizatorului. Urmeaza: export / backup; scriere si
  pentru solduri si venituri in aceeasi vedere, daca utilizatorul o cere.
- **2026-12-10 (intrare cu cod din e-mail)**: cerut de utilizator (linkul merge doar in browserul in care e deschis,
  incomod pe mai multe dispozitive). Pagina portofelului cere acum codul din e-mail (`verifyOtp`, tip `email`);
  linkul ramane valabil. Necesita o schimbare facuta de utilizator in Supabase: Authentication → Emails → sablonul
  „Magic Link” trebuie sa contina `{{ .Token }}`. Neverificat. Constatat de utilizator: Supabase permite editarea
  sabloanelor doar cu SMTP propriu (nu cere plan platit, cere un serviciu de e-mail: Gmail cu parola de aplicatie,
  Brevo, Resend). Pagina spune deocamdata „daca are un cod, scrie-l aici; daca are doar un link, deschide-l”.
  De hotarat: parola (fara serviciu extern) sau SMTP propriu (necesar oricum la invitarea membrilor).
- **2026-12-10 (intrare cu parola)**: hotarat de utilizator: parola, fara serviciu de e-mail extern. Ecranul de intrare
  are e-mail + parola („Intra”) si „Trimite-mi un link de intrare” (prima data sau parola uitata); butonul „Parola” din
  antet deschide cardul in care se pune sau se schimba parola (`updateUser`, minim 8 caractere). Membrii familiei:
  contul lor de aplicatie nu cere cont in panoul Supabase; il creeaza administratorul din Authentication → Users →
  Add user (cu „Auto Confirm User”), ca la contul de test, iar ei intra cu parola si o schimba. Ramane de facut:
  invitarea in portofel (azi un cont nou isi face portofel propriu). SMTP propriu doar daca vrem e-mailuri catre ei.
- **2026-12-10 (unificarea conturilor la import)**: cerut de utilizator (prea multe conturi create din randurile de
  venit). Numele de cont propus pentru un rand de venit pierde zilele si sumele („<nume> 11”, „<nume> 30” -> „<nume>”;
  „cash 22-8” -> „cash”), iar tot ce incepe cu „retur” merge pe „Retururi”; numele randului din foaie ramane in nota
  fiecarui venit. In tabelul de potrivire numele contului nou se poate scrie; randurile cu acelasi nume (fara diferenta
  de litere mari) ajung in acelasi cont, iar un rezumat arata pe loc ce conturi se vor crea. Pe fisierul real: 27 de
  randuri de venit -> 21 de conturi propuse, inainte de orice redenumire. Pentru a se aplica, importul existent se
  sterge si se reia.
- **2026-12-10 (invitatii in portofel)**: `supabase/migrations/0006_invitatii.sql` (rulata de utilizator): tabel
  `wallet_invites`, functiile `invite_member`, `cancel_invite`, `accept_invites`, `remove_member`, `is_wallet_admin`.
  Aplicatia nu trimite e-mailuri: administratorul scrie adresa si numele in cardul „Membri”; persoana devine membru la
  prima intrare in aplicatie cu acea adresa (doar adrese confirmate). Contul ei il poate crea administratorul in
  Supabase (Add user, Auto Confirm, parola temporara). Cine are mai multe portofele alege din cardul „Membri”;
  alegerea se tine in browser si o foloseste si pagina de situatii. Administratorul poate scoate un membru (nu pe sine);
  miscarile raman. Verificat in testul cap-coada cu un al doilea cont de test (`data/private/test-account-2.txt`):
  primirea, drepturile de membru obisnuit, scoaterea din portofel.
- **2026-12-10 (conturi ramase dupa stergerea importului)**: semnalat de utilizator: „Sterge tot ce a venit din import”
  sterge miscarile si constatarile, nu si conturile create de import, iar importul nou nu le uneste (refoloseste doar
  un cont cu exact acelasi nume). Solutie: cand nu exista import, cardul de import arata conturile fara nicio miscare
  (nici stearsa), fara constatari si cu sold de pornire 0, bifate, cu „Sterge conturile bifate” (stergere logica,
  `deleted_at`). Fara migrare noua. Stergerea unui cont oarecare din cardul „Conturi” ramane de discutat.
- **2026-12-10 (versiunea in subsolul paginii)**: cerut de utilizator, ca dupa push sa vada ca s-a publicat. Workflow-ul
  de publicare scrie `app/js/version.js` si `app/version.json` (commit, mesaj, ora publicarii); `js/footer.js` le arata
  jos in `index.html` si `portofel.html` si, pe site, verifica `version.json` (ocolind memoria browserului) la deschidere
  si la revenirea in pagina: daca s-a publicat alt commit, ofera „Reincarca pagina”. Publicarea ruleaza acum la orice
  push pe main (inainte doar cand se schimba `app/`), ca subsolul sa arate mereu ultimul commit.
- **2026-12-10 (export / backup in xlsx)**: cerut de utilizator (backup din cand in cand, eventuala mutare pe alta
  infrastructura; xlsx preferat). Cardul „Export (backup) in xlsx” din portofel descarca un fisier facut in browser
  (`js/xlsxwrite.js`, fara biblioteci) cu foile Despre, Miscari, Conturi, Categorii, Etichete, Constatari lunare, Membri,
  Jurnal. Intra toate randurile, si cele sterse logic (coloana „Sters la”); numele apar in clar, iar id-urile din baza
  raman la sfarsitul fiecarei foi, ca datele sa poata fi refacute. Datele sunt celule simple (fara formule), datele
  calendaristice sunt date Excel. Importul inapoi dintr-un astfel de fisier nu exista inca (de facut la nevoie).
  Verificat: autotest (fisierul se citeste inapoi), test cap-coada pe baza reala, pachetul validat cu .NET, deschis in
  OpenOffice Calc 4 (prin UNO): toate foile, datele ca date, sumele ca numere, si un fisier de 8000 de miscari.
  Confirmat de utilizator (2026-12-14): fisierul se deschide bine si in Microsoft Excel.
- **2026-12-14 (portofel de grup, primele decizii)**: cerut de utilizator: un al doilea tip de portofel, pentru
  cheltuieli comune cu prietenii (iesiri in oras, excursii; 7-8 persoane), dupa modelul Tricount, fara extra (plati cu
  card etc.). Constatat: in Tricount, filtrul „doar cheltuielile mele” („Personal mode” -> „Show my expenses only”) a
  fost scos odata cu renuntarea la Premium (versiunea 8), impreuna cu sortarea, exportul CSV/PDF si impartirea pe sume
  diferite (FAQ help.tricount.com). Decis: (1) **prietenii intra si ei in aplicatie**, fiecare cu contul lui; (2)
  **transparenta totala**: orice membru adauga, corecteaza si sterge orice cheltuiala a grupului, cu **jurnal pe toate
  operatiile** (cine / cand / valori vechi si noi); (3) portofelul are un **nume liber** („Excursia la munte 2024”) si
  se pot crea **oricate** portofele de grup; (4) participantii se invita **separat pe fiecare portofel**; (5) utile:
  filtrul „doar ale mele”, **sortarea** listei si **graficele**. Propunerea de pornire: grupul in tabele proprii
  (participanti, cheltuieli, parti), reluand `wallets`, membrii, invitatiile (0006), `is_wallet_member` si jurnalul;
  impartire egala intre cei bifati, solduri pe persoana, rambursari propuse, rambursarea ca transfer intre persoane.
- **2026-12-14 (portofel de grup, impartirea)**: o cheltuiala se imparte implicit **egal** intre participantii bifati;
  partea oricui se poate **edita**, iar restul (suma totala - partile editate) se imparte egal intre ceilalti bifati,
  ca in Tricount (doi editati -> ce ramane dupa ei se imparte egal la restul). La salvare se verifica **suma partilor =
  suma totala**. Conturile prietenilor: deocamdata modelul curent (E1).
- **2026-12-14 (portofel de grup, E2 si E3 acceptate)**: (E2) **pozele bonurilor** in Supabase Storage (gratuit: 1 GB
  in total, cel mult 50 MB pe fisier, 5 GB descarcari pe luna): poza se micsoreaza in browser inainte de trimitere
  (latura mare ~1600 px, JPEG, ~200-400 KB); spatiu de fisiere privat, cale `<portofel>/<cheltuiala>/...`, aceeasi
  regula de acces (doar membrii portofelului); mai multe poze pe cheltuiala; stergerea cheltuielii e logica si
  pastreaza pozele. Banii ramasi la impartirea egala (100 / 3 = 33,33 x 3 = 99,99) merg la primii din lista
  participantilor. (E3) **o singura moneda pe portofelul de grup**, aleasa la creare (RON implicit), fara conversii
  in prima versiune. Utilizatorul a cerut implementarea.
- **2026-12-14 (portofel de grup, pasul 1 scris)**: `supabase/migrations/0007_grup.sql` (de rulat de utilizator) +
  `app/js/grup.js` + integrarea in `portofel.js`: bara „Portofel” sus (alegerea portofelului, „+ Grup nou”), grupul cu
  situatia mea, cheltuiala noua / corectura cu parti (egal, fixate, restul egal), rambursare, lista cu filtrul „doar ale
  mele” / „unde apare X”, sortare si cautare, „cine cui datoreaza” cu rambursari propuse („Marcheaza ca platit”),
  participanti, stergerea grupului. Ales implicit de asistent (de confirmat): participantii ii adauga / invita /
  redenumeste doar administratorul; un participant fara cont ramane doar nume; stergerea definitiva a grupului doar de
  administrator, cu numele scris de mana; pagina de situatii (`index.html?sursa=portofel`) arata doar portofelul
  personal. Urmeaza: pasul 2 pozele bonurilor (E2), pasul 3 grafice si export pentru grup.
  Rulate de utilizator: 0007 si `0008_grup_stergere.sql` (corectura: stergerea grupului oprea pe cheia straina
  parti -> participanti, pentru ca cascada ajungea la participanti inainte de parti; acum se goleste explicit, in
  ordine). Verificat: `tools/selftest.sh` (si pe fisierul real; 14 verificari noi de calcul pentru grup), `tools/e2e.sh`
  99/99 pe baza reala, de doua ori la rand (sume refuzate, scrieri directe blocate, corectura cu parte fixata, solduri,
  jurnal, invitatie cu al doilea cont care corecteaza cheltuiala altuia, scoatere, stergerea grupului), capturi pe
  `app/dev/portofel-preview.html?grup`. Neverificat: formularele apasate de mana in pagina reala.
  Confirmat de utilizator dupa commit: „pare ca face”.
- **2026-12-14 (portofel de grup, pasii 2 si 3: poze si grafice)**: cerut de utilizator. `supabase/migrations/0009_grup_poze.sql`
  (de rulat de utilizator): spatiul privat `receipts` (cel mult 5 MB pe fisier, doar imagini), tabelul `group_photos`
  (cine si cand, cu jurnal), regulile: vad si adauga poze doar membrii grupului, nimeni nu inlocuieste o poza, fisierele
  le sterge definitiv doar administratorul, odata cu grupul (din pagina, inainte de `delete_group`, pentru ca Supabase
  nu permite stergerea fisierelor din SQL). In formularul cheltuielii: miniaturi (atinge = poza mare), „+ Adauga poze”
  (mai multe odata; la o cheltuiala noua pleaca dupa salvare), „Scoate” (logic); in lista, „2 poze” pe rand. Graficele
  grupului (card „Grafice”, doar cheltuieli): a platit / partea din cost pe participant, pe zile (pe luni peste 62 de
  zile) stivuit dupa cine a platit, cele mai mari 10 cheltuieli; culoarea tine de participant; fiecare cu tabel.
  Verificat: autotest (8 verificari noi: date de grafice, micsorare 3200x2000 -> 1600x1000 JPEG, fisier care nu e poza),
  capturi pe previzualizare (`?grup&poze`, `?grup&grafice`), latime de telefon. 0009 rulat de utilizator;
  `tools/e2e.sh` 113/113 pe baza reala, de trei ori la rand (14 verificari noi pentru poze: trimitere micsorata,
  citire prin legatura temporara, refuz in portofelul personal / cale gresita / inlocuire / autor fals / cont din afara
  grupului, scoatere logica cu jurnal, membru obisnuit care deschide si adauga dar nu sterge, stergerea fisierelor de
  catre administrator). Neverificat: poza facuta cu camera unui telefon real. Exportul grupului in xlsx ramane de facut.
- **2026-12-15 (portofel de grup, exportul in xlsx)**: cerut de utilizator; varianta propusa acceptata. Cardul „Export in
  xlsx” din ecranul grupului, pentru **orice membru**; fisierul `grup-<nume>-<data>.xlsx` (`js/exportgrup.js`), cu foile:
  Despre; Cheltuieli (un rand pe cheltuiala sau rambursare, **o coloana pe participant cu partea lui**, poze numarate,
  cine a adaugat / modificat, „Sters la”, id); Parti (un rand pe cheltuiala si persoana, cu „scrisa de mana”, pentru
  refacere); Solduri (a platit, partea din cost, rambursari trimise / primite, sold) si sub ele „cine cui da”;
  Participanti (are cont, invitatie in asteptare: vazuta doar de administrator, in rest coloana goala); Poze (lista, cu
  calea fisierului; **imaginile nu intra**, raman in aplicatie); Jurnal. Randurile sterse raman, marcate; soldurile nu
  le includ. **Fara adrese de e-mail** in fisier. Fara migrare noua. Verificat: autotest (17 verificari noi, pe un grup
  fictiv citit inapoi din xlsx), previzualizare `?grup&exporta`, `tools/e2e.sh` 118/118 pe baza reala (5 verificari noi:
  tot grupul citit in pagini, 7 foi, soldurile din fisier = cele din aplicatie, cheltuiala stearsa prezenta, un membru
  obisnuit exporta acelasi continut fara invitatii). Confirmat de utilizator (2026-12-15): se deschide bine in Excel.
- **2026-12-15 (jurnalul in aplicatie)**: semnalat de utilizator: jurnalul se scria in baza (`audit_log`, din 0001), dar
  nu se vedea nicaieri in aplicatie (doar in export si in Supabase). Hotarat: cardul **„Jurnal”** in **ambele**
  portofele si, ca **regula, in orice fel de portofel nou** (`js/jurnal.js`, comun); inchis implicit, **cate 15
  operatii** (nu 50, la cererea utilizatorului), cele mai noi sus, cu „Mai multe”; liniile in cuvinte, nu JSON; il vad
  toti membrii; adresele de e-mail din invitatii nu apar. **„Istoric”** pe fiecare rand din lista de cheltuieli /
  miscari: jurnalul doar al acelei miscari (cu etichetele, partile si pozele ei). O operatie = randurile aceluiasi om
  din aceeasi tranzactie a bazei, plus etichetele / partile / pozele puse in cateva secunde dupa miscarea lor; doua
  salvari ale aceleiasi miscari raman doua operatii. Importul apare ca o singura linie (asa se scrie in baza). Fara
  migrare noua. Ramas: jurnalul unui grup sters ramane in baza, dar nu mai poate fi citit din aplicatie (nu mai exista
  membri ai grupului); de discutat la nevoie (de exemplu export automat inainte de stergere). Verificat: autotest (16
  verificari noi: gruparea, frazele, fara e-mail, citirea pe pagini cu o operatie taiata intre pagini), capturi pe
  previzualizare (`?jurnal`, `?istoric`, `?grup&jurnal`, `?grup&istoric`, latime de telefon), `tools/e2e.sh` pe baza
  reala: toate trec (5 verificari noi: istoricul unei miscari personale cu etichetele ei, istoricul unei cheltuieli de
  grup cu partile si pozele, filtrul pe campurile JSON functioneaza in Supabase, cea mai noua operatie sus).

## E. Portofel de grup (in discutie)
- **E1 Conturile prietenilor (amanat).** Variante: (a) administratorul le creeaza in Supabase (Add user, Auto Confirm);
  (b) din aplicatie, printr-o functie pe server (Supabase Edge Function) care creeaza contul cu parola temporara si
  poate reseta parola; (c) inscriere libera + link de invitatie, cu confirmarea adresei oprita. Fara SMTP propriu,
  Supabase trimite e-mailuri doar adreselor din echipa proiectului. **2026-12-14, utilizatorul: ramane modelul curent
  (a)**; creeaza el 6-10 conturi la publicare; autentificarea se reia mai tarziu.
