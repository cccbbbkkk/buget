# Instructiuni de lucru (copia canonica, independenta de unealta)

Fisier citit la inceputul oricarei sesiuni, impreuna cu `D:\work\ses\buget\work\intrebari-deschise.md`.
`CLAUDE.md` din radacina este doar un pointer spre acest fisier.

**Documentele de lucru nu sunt in acest repo** (repo-ul e public). Din 2026-12-15 stau in repo-ul git **privat**,
separat, `D:\work\ses\` (cate un folder pe proiect). Pentru acest proiect, in `D:\work\ses\buget\`: jurnalele de
sesiune si `prompturi.md`, iar in `work\` documentele `intrebari-deschise.md`, `cerinte.md`, `analiza-chelt.md` si
`model-domeniu.md`. Le citesti si le scrii acolo, cu caile complete; din acest repo nu se leaga spre ele.
Commit-urile in repo-ul privat le face tot utilizatorul.

## Ce este proiectul
Aplicatie de buget personal / familial care inlocuieste `chelt.xlsx` (tinut manual din ian 2019). Detalii:
`README.md` (stare, structura) si, in documentele de lucru, `cerinte.md` (cerinte numerotate), `analiza-chelt.md`
(sursa decodata), `model-domeniu.md` (modelul de domeniu). Proiectul este **independent**: dintr-o aplicatie anterioara s-au
preluat doar principiile de autentificare si audit (o singura politica de acces, jurnal cine / cand / ce cu valori
vechi / noi, jurnalizare care nu arunca niciodata exceptii), nu cod si nu tema vizuala.

## Reguli de lucru (din colaborarea de pana acum)
- **Utilizatorul face commit-urile.** Nu comite niciodata in numele lui; lasa munca necomisa si spune-i ce e de comis.
- **Datele personale raman in `data/private/`** (ignorat de git). Nicio suma reala, nume de persoana sau sold nu intra
  in fisiere comise, pentru ca repo-ul poate deveni public (GitHub Pages). Exemplele din documentatie folosesc valori
  din xlsx doar cat e nevoie pentru a explica o conventie.
- **Substituenti in loc de sume sensibile (regula din 2026-11-27).** Veniturile, soldurile si averea nu se scriu in
  clar in documente: se folosesc nume explicite intre `<>` (`<salariu_A>`, `<salariu_B>`, `<prima_A>`,
  `<sold_cont>`; `<v>` pentru o suma oarecare) plus coordonata celulei (`IT94`), ca valoarea reala sa poata fi
  verificata in dump-ul din `data/private/`. Regula priveste documentele; codul nu contine oricum date.
- **Intai modelul, datele la final.** Lista reala a conturilor, depozitelor si bancilor se introduce la sfarsit, in
  aplicatie, nu in documente.
- Documentele si interfata sunt in **romana**; codul si identificatorii tehnici in engleza.
- Nu repropune stack-ul decat daca utilizatorul cere; deciziile si alternativele sunt in `intrebari-deschise.md`.
- Pune intrebarile **cu propunerea implicita** langa fiecare, grupate dupa momentul in care e nevoie de raspuns
  (acum pentru model / inainte de schelet / la import), ca utilizatorul sa poata raspunde doar cu „ok”.
- Utilizatorul raspunde in reprize, uneori la saptamani distanta: consemneaza fiecare raspuns imediat in documentul
  potrivit (analiza, cerinte, intrebari) ca sa nu depinda de contextul conversatiei.
- Cand utilizatorul cere coordonate sau dovezi, citeaza celulele din xlsx (`NI8`, `KR19`) ca sa poata fi verificate
  in dump; nu afirma conventii nedemonstrate.
- Orice fel de portofel (personal, grup si cele noi) are cardul „Jurnal” (`B.jurnal.card` din `app/js/jurnal.js`) si
  butonul „Istoric” pe randurile listei; un tabel nou primeste trigger de jurnal (`write_audit`) si frazele lui in
  `jurnal.js` (decis 2026-12-15).

## Conventii de fisiere (documentele de lucru, in `D:\work\ses\buget\work\`)
- `analiza-chelt.md`: se adauga sectiuni datate la final (`## ... (YYYY-MM-DD)`), nu se rescrie istoricul.
- `intrebari-deschise.md`: cand o intrebare primeste raspuns, se muta in sectiunea „Decise”, cu data.
- `model-domeniu.md`: versionat in antet (v0.1, v0.2 ...), cu lista schimbarilor.
- `cerinte.md`: cerinte numerotate pe litere (A1, B2 ...), cu starea decis / propus / deschis.

## Unelte locale
Masina nu are Python (stub Windows Store), node, LibreOffice sau Java modern. Xlsx-ul se citeste cu
`tools/xlsx-dump/dump.ps1` (PowerShell 5.1, iesire pe stdout, redirectata din Git Bash) si se interogheaza cu
`tools/xlsx-dump/an.awk`; vezi README-ul din acel folder. Cand incepe scheletul aplicatiei, node se instaleaza
(ex. `winget install OpenJS.NodeJS.LTS`) si se noteaza aici versiunea. Comenzile Bash lungi (peste ~5 KB) se
trunchiaza in unealta; fisierele mari se scriu cu unealta de scriere, nu prin heredoc.

Aplicatia din `app/` este JavaScript simplu, fara pas de build (scripturi clasice, nu module, ca sa mearga si
deschisa direct din fisier). Se verifica cu `tools/selftest.sh [cale/fisier.xlsx]`, care ruleaza
`app/dev/selftest.html` in Edge fara interfata; ruleaza-l dupa orice modificare in `app/js/`. Cu
`--extras data/private/<banca>/*.xlsx` citeste si extrase de cont reale (`app/js/extras.js`) si afiseaza doar numaratori,
nicio suma; extrasul din test e inventat (nume si IBAN-uri fictive). Capturi de ecran pentru
verificare vizuala: `msedge --headless=new --screenshot=... "file:///.../app/index.html?demo&tab=luna"`.

## Jurnalul de sesiune
La cererea „scrie sesiunea”: `D:\work\ses\buget\sesiune-<subiect>-<yymmddHHMM>.md`, **in afara repo-ului**; `<subiect>`
e un indiciu scurt, camelCase, despre ce a fost sesiunea (ex. `sesiune-tipPortofelGrup-2612151708.md`) (repo-ul e public,
discutiile nu se publica; vezi `D:\work\ses\README.md`). Timestamp curent, nu se suprascrie un fisier
vechi; o a doua salvare din acelasi chat = fisier nou cu ce s-a intamplat de la prima, cu link la ea. In romana, cu
sectiunile: Context, Analiza, Decizii ale utilizatorului, Modificari aplicate, Verificari, Probleme intalnite si
cauze, Ramas de facut, Input pentru sesiunea urmatoare. Promptul de reluare se adauga si in
`D:\work\ses\buget\prompturi.md` (cel mai nou sus). Din repo se pot lega doar fisierele din repo, nu jurnalele.

## Reluarea unei sesiuni
Deschide cu: „Citeste `docs/agent-instructions.md` si `D:\work\ses\buget\work\intrebari-deschise.md`, apoi continua de la [task].”
In promptul de reluare include:
1. problema / etapa exacta la care s-a ramas;
2. ultimul document actualizat si ce s-a schimbat in el;
3. ultima decizie a utilizatorului si ce intrebari asteapta raspuns;
4. ultima verificare facuta (ex. interogarea awk sau, mai tarziu, comanda de build / URL testat);
5. urmatorul pas asteptat;
6. starea mediului (mai tarziu: proiect Supabase activ / in pauza, node instalat, `npm run dev` pe ce port);
7. modificarile locale necomise (`git status --short`) pe care sesiunea noua le continua, nu le arunca.
Prompt scurt si specific; nu re-explica istoria proiectului decat daca utilizatorul cere.

## Supabase
Proiectul `buget` (regiune West EU); adresa si cheia publica sunt in `app/js/config.js`. Asistentul nu are parola
bazei si nici cheia secreta, si nu le cere: schimbarile de schema se scriu ca fisier nou numerotat in
`supabase/migrations/` si le ruleaza utilizatorul in SQL Editor. Fara cont in proiect, asistentul poate verifica doar
ce nu cere login (pagina se incarca, proiectul raspunde); restul il confirma utilizatorul. Adresele permise pentru
linkul de login se seteaza in Supabase la Authentication -> URL Configuration.
Ecranul de dupa login se verifica vizual cu `app/dev/portofel-preview.html` (Supabase inlocuit cu un fals cu date
fictive; `?edit` deschide formularul de cont), prin captura de ecran in Edge fara interfata.
Exista un **cont de test** in proiect (creat de utilizator, 2026-12-09); datele lui sunt in
`data/private/test-account.txt` (e-mail pe randul 1, parola pe randul 2, necomis). `tools/e2e.sh` ruleaza
`app/dev/e2e.html`: test cap-coada pe baza reala, doar in portofelul contului de test, cu curatenie la final. Ruleaza-l
dupa orice migrare noua si dupa orice schimbare a apelurilor din `app/js/portofel.js`, si adauga-i verificari pentru
ce e nou. Testul nu apasa butoanele din pagina: formularele raman de confirmat de utilizator.
