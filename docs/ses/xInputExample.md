# Exemplu de input pentru o sesiune noua

Cel mai nou prompt sus. Se lipeste in chat-ul nou, deschis in workspace-ul `D:\work\buget` (fisierul
`buget.code-workspace`).

## 2026-12-14 - discutie despre un alt tip de portofel (sesiune separata)

Sesiunea anterioara: `docs/ses/sesiune-buget-2612141639.md`. Completeaza randul cu „Tipul de portofel”.

> Citeste `docs/agent-instructions.md` si `docs/intrebari-deschise.md` (sectiunea „D. Decise”, la zi pana la
> 2026-12-14), apoi `docs/ses/sesiune-buget-2612141639.md` si `docs/model-domeniu.md`.
>
> Vreau sa discutam o sectiune separata a aplicatiei: **un alt tip de portofel**.
> Tipul de portofel: [descrie aici, ex. „portofelul firmei / PFA”, „bani de buzunar ai copiilor”, „cheltuieli comune
> cu prietenii la o vacanta”, „investitii / crypto”, „gestiunea unui imobil inchiriat”]. Ce vreau sa vad in el: [...].
>
> Nu scrie cod inca. Intai intelege ce exista: portofelul din `app/portofel.html` (Supabase; schema in
> `supabase/migrations/0001`-`0006`: `wallets`, `wallet_members`, `accounts`, `categories`, `transactions`, `tags`,
> `balance_snapshots`, `wallet_invites`; acces prin `is_wallet_member`), situatiile din `index.html?sursa=portofel`
> (`app/js/bridge.js`), importul si exportul xlsx.
> Apoi, cate o intrebare pe rand, in ordinea importantei, fiecare cu propunerea ta implicita:
> 1. Este un portofel nou de acelasi fel (alt `wallet`, alti membri, aceleasi tabele) sau are nevoie de reguli /
>    tabele proprii? Ce s-ar refolosi si ce nu.
> 2. Cine are acces si cu ce drepturi (membrii de acum nu au drepturi pe sectiuni).
> 3. Ce situatii si grafice ii trebuie si daca intra in „Ce bani am si unde” al portofelului familiei.
> 4. Ce ar insemna in schema (migrare noua `0007_...sql`, pe care o rulez eu) si in interfata (de ex. alegerea
>    felului portofelului la creare).
> Fiecare decizie o notezi imediat in `docs/intrebari-deschise.md`.
> Nu face commit; eu comit. `data/private/` nu se comite niciodata. Fara sume sau nume reale in fisierele din repo.

## 2026-12-09 - cardul de credit (sesiune separata)

> Citeste docs/agent-instructions.md si docs/intrebari-deschise.md (sectiunea „Decise” la zi), apoi
> docs/model-domeniu.md si docs/analiza-chelt.md.
>
> Vreau sa discutam cum tratam cardul de credit in aplicatia de buget (portofelul din app/portofel.html, pe Supabase).
> Nu scrie cod inca. Vreau parerea ta, cu argumente, pe rand, cate o intrebare o data, in ordinea importantei:
> - cardul de credit e un cont cu sold negativ sau ceva separat?
> - cand apare cheltuiala: la cumparare sau la plata facturii cardului?
> - cum inregistrez plata catre card (transfer din contul curent?), dobanda, comisioanele, ratele fara dobanda,
>   perioada de gratie si limita de credit?
> - cum arata asta in „Ce bani am si unde” si in grafice?
> - cum se potriveste cu ce exista in xlsx (prescurtarea `cc` din etichete)?
>
> Pentru fiecare da-mi o recomandare implicita si ce ar insemna in schema bazei de date (migrare noua numerotata in
> supabase/migrations/, pe care o rulez eu). Decizia o noteaza imediat in docs/intrebari-deschise.md.
> Nu face commit; eu comit. data/private/ nu se comite niciodata.

## Continuare de la sesiunea 2026-11-16 (docs/ses/sesiune-buget-2611160007.md) - raspunsuri la sectiunea A si model v0.2

Contextul: proiectul inlocuieste `chelt.xlsx` (ian 2019 - oct 2025) cu o PWA de buget familial; xlsx-ul este decodat
complet in `docs/analiza-chelt.md`, cerintele sunt in `docs/cerinte.md`, modelul de domeniu v0.1 este in
`docs/model-domeniu.md`, iar ce mai e de decis in `docs/intrebari-deschise.md`. Stack recomandat (neconfirmat inca):
PWA React + Supabase + gazduire gratuita; nu il repropune, discuta-l la sectiunea B.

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

Raspunsurile mele la sectiunea A: [completeaza aici, ex. „A1 ok, A2 prag 10 lei, A5 da chiria e de la imobilul 1 ...”]
