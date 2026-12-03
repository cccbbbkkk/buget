# Sesiune buget - analiza, model v0.1 si workspace nou (2026-10-17 -> 2026-11-16)

Un singur chat, reluat in trei reprize: 2026-10-17 (cerere initiala + xlsx), 2026-11-10 / 11 (raspunsuri, legenda
codurilor), 2026-11-16 (raspunsuri finale, workspace nou). Chat-ul a pornit in workspace-ul altui proiect; de la 2026-11-16 proiectul
are workspace propriu: `D:\work\buget`.

## Context
- Utilizatorul a cerut, pornind de la o aplicatie existenta, o analiza strict pe autentificare, audit si
  tema vizuala, apoi tehnologii si un plan pentru o **mini-aplicatie separata de buget personal / familial**:
  telefon-first, introducere rapida a cheltuielilor cash, upload de extrase cu categorisire, detectare dubluri intre
  manual si extras, gazduire gratuita „gen pe GitHub” cu o baza mica si cunoscuta, optional date pe telefon daca se
  publica in store, portofel cu doi utilizatori (el + sotia) si ulterior familie cu drepturi separate pe venituri vs.
  cheltuieli, depozite (total, scadente), grafice.
- A furnizat `chelt.xlsx` (doar foaia `chelt` conteaza): luni pe orizontala in blocuri de 5 coloane, categorii pe
  verticala, solduri / reconciliere / avere dedesubt, ian 2019 - oct 2025. A semnalat ca liniile de hrana sunt pe
  comerciant si ca sumele mici de la bolt / glovo / freshful / bringo sunt **bacsis** pentru livrator, de evidentiat separat.
- Masina nu are Python, node, LibreOffice; xlsx-ul s-a citit prin dezarhivare + PowerShell (XML), iesire pe stdout.

## Analiza
- **Aplicatia de pornire**: s-au analizat autentificarea si auditul ei. Concluzie: **principiile se refolosesc, codul
  nu** (o singura politica de acces, roluri, blocare dupa incercari esuate, jurnal cu valori vechi / noi care nu
  arunca niciodata exceptii). Tema ei vizuala este desktop-first si prea veche pentru o PWA de telefon: se iau doar
  ideile de grafice.
- **Stack recomandat**: PWA (Vite + React + TypeScript + Tailwind) pe GitHub Pages / Cloudflare Pages, Supabase (Postgres +
  Auth + RLS + audit prin triggere), ECharts, SheetJS + PapaParse pentru import, schema pregatita pentru sincronizare
  (UUID client, `updated_at`, `deleted_at`, `portofel_id`), local-first doar ca faza ulterioara. Alternative notate:
  Firebase (offline incorporat, NoSQL), Cloudflare Pages + D1. Avertismente: Supabase gratuit intra in pauza dupa 7 zile
  (keep-alive prin GitHub Actions), GitHub Pages gratuit cere repo public, conturile de store costa.
- **Xlsx-ul decodat complet** (`docs/analiza-chelt.md`): geometrie (A1:OV168, 82 luni), randurile categoriilor (Hrana 3-19
  ... Datorii 85-90, TOTAL 92), solduri 94-108, reconciliere 110-114 („ar tre sa fie”, „ar ramane”, „sunt”, „nu sunt”,
  curs EUR, Casa EUR, „in this mth”), avere 116-122, depozite 144-154; conventii: `ce` = comerciant + cod sursa + zile,
  `valoare` = suma de termeni grupati pe sursa, bacsisul = termeni mici, randuri `cc` per categorie + `Datorii / card`,
  `Datorii` = transferuri si imprumuturi, `|` = doua surse de plata.
- **Legenda codurilor** confirmata de utilizator si verificata in celule: `bm` / `b` bonuri de masa (`b` doar mai-oct
  2024: `LK5`, `LP15`), `rf` Raiffeisen (`NI5`), `cc` card de credit, `r` apoi `rl` Revolut Lup, `sr` Scuf Revolut
  (`NI8`), `si` Scuf ING, `li` probabil Libra (`ME15`). `yn` fractionar (14 celule, 2019-2020, ex. `AN3` 0.33) = plata
  partiala. `lup w` (randul 19) = pranz la munca, nota grupului minus partile colegilor (`KR19`), datorii inchise.
  `ramb pc` (`AG89`, iul 2019) = rambursare anticipata a creditului ipotecar: **motivul pentru care exista xlsx-ul** este
  proiectia „ar ramane”. `s3` / `s2` la impozite = imobilul 1 (detinut in comun) / imobilul 2 (al lui scuf). `B` / `B -` /
  `E imprumut` (`IN119:IO121`) = Binance + imprumut in EUR, lasate pe mai incolo. Randul 107 `imprumut` = soldul
  banilor dati, purtat lunar; randul 108 `chirie` = venit din chirie cu ziua si contul in eticheta.

## Decizii ale utilizatorului
- 2026-11-10: `lup` / `scuf` = cei doi membri, ambii cu venituri, evidenta pe fiecare cont / card; contul = entitate
  normalizata editabila; bancile concrete la final; `Datorii` = imprumuturi catre / de la persoane, restituite partial in
  alte luni, cu situatia „ce bani am si unde sunt dati”; lista depozitelor la final; **etichete multiple** pe o
  cheltuiala pe langa categorie („ajutor tata / bunici / unchi”); intai modelul, datele la final.
- 2026-11-11: legenda codurilor (de mai sus); `lup w` = „lup Work”; `ramb pc` = credit ipotecar.
- 2026-11-16: `|` = doua surse de plata (`x | y` = luna fara bolt); zona de sub randul 115 pe mai incolo, `B` = Binance;
  `lup w` net, datorii inchise; `s3` / `s2` = cele doua imobile; **se migreaza tot ce se poate**, urmeaza o versiune a xlsx-ului
  cu luni in plus, apoi completare din extrase si cash; bonuri fizic / card irelevant, extras disponibil; cere
  **jurnalul sesiunii in folder dedicat**, **workspace nou pentru proiect** cu tot ce e necesar din discutie si un
  **exemplu de prompt** spre analiza, totul **in afara proiectului de pornire**; intrebarile tehnice se analizeaza ulterior.

## Modificari aplicate
- Workspace nou `D:\work\buget` (git init, fara commit): `README.md`, `CLAUDE.md` (pointer), `.gitignore`
  (`data/private/`, `*.xlsx`, `*.tsv`, `.env`, `node_modules`), `buget.code-workspace`; `docs/agent-instructions.md`
  (reguli, conventii, reluare), `docs/cerinte.md` (A1-H3, decis / propus / deschis), `docs/analiza-chelt.md` (copia
  canonica a analizei + sectiunea 2026-11-16), `docs/model-domeniu.md` (v0.1: portofel, membru, jurnal, cont +
  card_credit / depozit, punct_control_sold, curs_valutar, categorie, eticheta, comerciant, persoana, tranzactie +
  tranzactie_eticheta, sablon_recurent, linie_plan, imprumut, extras_import, linie_extras, regula_categorisire,
  profil_banca, vederi, maparea xlsx -> model), `docs/intrebari-deschise.md` (A1-A10 model, B1-B7 tehnice, C import,
  D decise), `docs/ses/` (acest fisier + `xInputExample.md`), `data/README.md`, `data/private/` (xlsx copiat ca
  `chelt-2025-10.xlsx`, `cells.tsv` 26.143 randuri, `comments.tsv` 216), `tools/xlsx-dump/` (`dump.ps1`, `an.awk`, README).
- In proiectul de pornire: copia veche a analizei a primit o nota „Mutat pe 2026-11-16” spre noul workspace si poate
  fi stearsa de acolo.
- Memoria asistentului: `buget-personal-app` actualizata (workspace, decizii, intrebari deschise); regula jurnalului
  de sesiune extinsa cu locatia pentru proiectul buget.

## Verificari
- Dump regenerat pe 2026-11-11: 26.143 celule, 6.808 formule, 216 comentarii; 82 celule-data pe randul 1 (prima
  43466 = ian 2019); rolurile coloanelor din randul 2 (`ce`, `valoare`, `yn`, `cheltuit`, `t/cat`) confirmate.
- Fiecare afirmatie din legenda a fost verificata prin interogari awk pe dump, cu coordonate (ex. `b` apare in 20 de
  celule, 18 in mai-oct 2024 pe randurile 5-16; `yn` fractionar in 14 celule; `lup w` iun 2022 - mar 2025).
- Fisierele noului workspace listate dupa scriere; `head` / `tail` pe `analiza-chelt.md` dupa copiere si append.

## Probleme intalnite si cauze
- `python` este stub Windows Store; nu exista node / LibreOffice / POI: s-a scris un parser PowerShell peste XML-ul xlsx.
- Xlsx-ul era blocat de LibreOffice (`ZipFile.OpenRead` esua): copiat in scratchpad cu `cp`, apoi `unzip`.
- Scrierea TSV-urilor mari din PowerShell (`Set-Content`, `WriteAllLines`) producea fisiere goale: iesire pe stdout,
  redirectata din Bash.
- Scratchpad-ul sesiunii s-a pierdut dupa pauza de 3 saptamani (si s-a mutat la 2026-11-16); de aceea parserul si
  dump-urile stau acum in workspace (`tools/`, `data/private/`).
- Un heredoc Bash de ~9 KB a fost trunchiat de unealta („unexpected EOF”, linia 60): fisierele mari se scriu cu
  unealta de scriere; heredoc doar pentru append-uri scurte.
- `sed` pe fisierul de memorie a stricat o linie (2026-11-10): rescris integral.

## Ramas de facut
1. Raspunsurile la `docs/intrebari-deschise.md` sectiunea A (granularitatea migrarii, pragul de bacsis, split pe membru,
   categorii de venit, imobilele 1 / 2 si chiria, nume afisate, versiunea noua a xlsx-ului, definitia „ar ramane”,
   drepturi initiale, monede) si eventualele intrebari noi ale utilizatorului.
2. Validarea `model-domeniu.md` -> v0.2; apoi schema SQL (tabele, politici de acces, trigger de audit, vederi).
3. Sectiunea B (tehnice): backend, login, gazduire / repo, keep-alive, curs BNR, offline, node.
4. Scheletul: repo pe GitHub, PWA pe gazduire, proiect Supabase, login, portofel cu doi membri, conturi, prima
   tranzactie de pe telefon.
5. Scriptul de migrare a istoricului (pe versiunea noua a xlsx-ului), apoi import extrase (profiluri pe banca), dashboard.

## Input pentru sesiunea urmatoare
Vezi `docs/ses/xInputExample.md` (acelasi text).

> Citeste `docs/agent-instructions.md` si `docs/intrebari-deschise.md`, apoi continua de la **raspunsurile la sectiunea A
> si validarea `docs/model-domeniu.md`**.
> 1. Etapa: analiza si model; nu exista cod. Ultima sesiune: `docs/ses/sesiune-buget-2611160007.md`.
> 2. Ultimele documente: `model-domeniu.md` v0.1 (draft complet), `intrebari-deschise.md` (A1-A10 asteapta raspuns,
>    B1-B7 pentru sesiunea tehnica), `analiza-chelt.md` (sectiunile 11-10, 11-11, 11-16 cu raspunsurile utilizatorului).
> 3. Ultima decizie: migram tot ce se poate; zona de sub randul 115 din xlsx ramane pe mai incolo; urmeaza o versiune
>    noua a xlsx-ului (se pune in `data/private/chelt-2026-MM.xlsx`, se regenereaza dump-urile cu `tools/xlsx-dump`).
> 4. Ultima verificare: interogarile awk pe `data/private/cells.tsv` (coordonatele din analiza sunt reproductibile).
> 5. Urmatorul pas: consemneaza raspunsurile la A in `intrebari-deschise.md` (sectiunea Decise) + `cerinte.md`, ridica
>    modelul la v0.2, apoi deschide discutia tehnica B cu propunerile implicite.
> 6. Mediu: fara node, Python, LibreOffice pe masina; doar PowerShell 5.1 + Git Bash. Nimic de pornit.
> 7. `git status --short`: tot workspace-ul este necomis (repo abia initializat). Nu face commit; utilizatorul comite.
>    `data/private/` nu se comite niciodata.
