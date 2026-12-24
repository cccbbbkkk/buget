# app/ - prima versiune: analiza datelor incarcate

Pagina statica, fara server, fara instalare si fara biblioteci externe. Citeste fisierul `.xlsx` de buget **direct in
browser** si arata ce a inteles din el. Fisierul nu este trimis nicaieri.

## Cum o deschizi
- **Pe calculator**: dublu-click pe `app/index.html` (Edge, Chrome sau Firefox la zi).
- **Fara fisier**: butonul „Deschide datele demonstrative (fictive)” sau direct `index.html?demo`.
- **Pe telefon**: dupa publicare (GitHub Pages serveste folderul ca atare; nu exista pas de build).

## Reluarea de la zero
- „Incarca alt fisier” inlocuieste datele curente cu cele din fisierul nou.
- „Sterge datele” goleste tot ce a pastrat pagina in browser (ultimul fisier, tinut local in IndexedDB ca sa nu-l
  reincarci la fiecare deschidere). Fisierul original nu este atins.

## Ce arata
| Tab | Continut |
|---|---|
| Rezumat | perioada, total si medie, venituri, transferuri, bacsis; grafic pe luni; total pe categorii |
| Grafice | filtru pe perioada / an / luna; inel pe categorii, categorii pe ani sau luni, venituri fata de cheltuieli, top comercianti, bacsis pe platforma; pe toata perioada: evolutia averii in EUR, an peste an, harta termica a lunilor. Fiecare grafic are si tabelul cu valorile |
| Avere | luna aleasa pas cu pas (adus din luna dinainte, intrat, cheltuit, pus in depozite, ce ar trebui sa ramana, ce s-a gasit); soldurile gasite ale lunilor noi (lei si EUR, la cursul lunii), din extrase sau scrise de mana; „La vedere”, „Pus deoparte” si „Avere” in timp; toate lunile, pe ani (`js/avere.js`) |
| Pe luni | estimat, cheltuit, venituri, „ar ramane”, sold real si verificarea totalului pentru fiecare luna |
| Detaliu luna | liniile lunii pe categorii, cu termenii formulei (bacsisul marcat), conturile si veniturile detectate ; vederea „Ca in Excel” arata luna cu randurile si coloanele din foaie |
| Comercianti | total, numar de luni, medie si bacsis pe comerciant; pragul de bacsis se poate schimba |
| Venituri si solduri | incasat / neincasat, cheltuit, „ar trebui sa fie”, sold real, diferenta, curs |
| Verificari | ce structura a fost recunoscuta, totaluri recalculate fata de fisier, linii de verificat |

## Cum recunoaste structura
Nu foloseste numere de rand fixe, ca sa mearga si pe o versiune a fisierului cu randuri in plus sau in minus:
- foaia `chelt` (altfel prima foaie);
- randul de antet = cel cu celulele `ce`, `valoare`, `yn`, `cheltuit`, `t/cat`; fiecare `ce` deschide o luna;
- prima luna din data aflata deasupra antetului, apoi cate o luna pe bloc;
- categoriile = etichetele din coloana A, pana la randul `TOTAL`;
- zona de solduri = de sub `TOTAL` pana la randul cu `SUM(...)` in coloana `valoare`;
- veniturile = termenii adunati la soldul lunii trecute in formulele conturilor (flagul `*1` / `*0` = incasat / nu).

Daca ceva nu este recunoscut, tabul „Verificari” spune ce lipseste.

## Fisiere
| Fisier | Rol |
|---|---|
| `js/zip.js` | cititor ZIP minimal (xlsx este o arhiva) |
| `js/xlsx.js` | foaia -> celule (valoare + formula) si comentarii |
| `js/formula.js` | descompune formulele in termeni si grupuri |
| `js/chelt.js` | recunoaste structura si construieste setul de date |
| `js/demo.js` | date demonstrative fictive, in aceeasi forma ca foaia reala |
| `js/store.js` | pastrarea locala a ultimului fisier |
| `js/bridge.js` | puntea portofel -> analiza: reface din miscarile si constatarile din baza setul de date al taburilor de analiza (`index.html?sursa=portofel`) |
| `js/xlsxwrite.js` | scriitor minimal de .xlsx (ZIP + foi cu antet fixat, filtru, numere si date), fara biblioteci |
| `js/export.js` | exportul (backup) intregului portofel in .xlsx: o foaie pe tabel, si randurile sterse, cu id-urile din baza |
| `js/version.js` | versiunea publicata (in repo `null`; o rescrie workflow-ul de publicare, impreuna cu `version.json`) |
| `js/footer.js` | subsolul paginii: commitul publicat si, pe site, anuntul cand s-a publicat altul („Reincarca pagina”) |
| `js/import.js` | importul foii in portofel: planul de miscari si de constatari lunare (solduri, curs, avere), scrierea in transe, stergerea in bloc |
| `js/charts.js` | graficele (SVG, fara biblioteci), folosite si de portofel; culorile sunt variabilele `--s1..--s8` din `css/app.css` |
| `js/exportgrup.js` | exportul portofelului de grup in .xlsx: cheltuielile cu partea fiecaruia pe coloane, partile, soldurile si „cine cui da”, participantii, lista pozelor, jurnalul |
| `js/grup.js` | portofelul de grup (cheltuieli impartite cu prietenii): impartirea, soldurile, rambursarile propuse, filtrul „doar ale mele”, sortarea si ecranul lui |
| `js/exportpontaj.js` | exportul portofelului de timp in .xlsx: zilele (cu norma, suplimentarul, lipsa, venitul), lunile cu soldul cumulat, zilele nepontate, configurarile, membrii, jurnalul |
| `js/pontaj.js` | portofelul de timp (pontaj): durate, sarbatori legale, perioada de configurare a unei zile, suplimentar / lipsa, luna pe saptamani, zile programate si ecranul lui |
| `js/jurnal.js` | cardul „Jurnal”, acelasi in orice fel de portofel: randurile din `audit_log` stranse in operatii si spuse in cuvinte, cate 15, cele mai noi sus; „Istoric” pe o miscare |
| `js/ui.js` | interfata |
| `dev/selftest.html` | autotest |

## Autotest
```bash
tools/selftest.sh                                   # formule + date demonstrative
tools/selftest.sh data/private/chelt-2025-10.xlsx   # si pe fisierul real; afiseaza numaratori, nu sume
```
Ruleaza pagina `dev/selftest.html` in Edge fara interfata si afiseaza `REZULTAT: TOATE AU TRECUT` sau ce a esuat.
Verificarea principala: totalurile recalculate pe fiecare luna sunt egale cu cele din randul `TOTAL` al fisierului.

## Portofel (`portofel.html`)
A doua pagina: datele stau in baza de date Supabase, nu in browser. Login cu link pe e-mail, creare portofel,
cheltuieli, venituri si transferuri intre conturi (cu etichete), corectare si stergere;
conturi cu sold de pornire si sold curent calculat („ce bani am si unde”).
Lista „Ultimele miscari” e scurta (8 randuri, „Mai multe” pana la cele mai noi 50), ca sectiunile de sub ea sa ramana
aproape. Restul se vad in ecranul separat „Toate miscarile”: doar lista, cate o luna pe rand (se cere bazei numai luna
aleasa), cu cautare in luna si aceleasi „Modifica / Istoric / Sterge”. Cu bifa „cauta in toate lunile” cautarea se face
in baza (comerciant, nota, numele categoriei sau al contului; fara etichete; cele mai noi 200 de potriviri).
Previzualizare: `dev/portofel-preview.html?multe` (`&maimulte`, `&toate`, `&toate&inapoi`, `&toate&caut=text`,
`&toate&caut=text&peste`, `&toate&modific`).
Schema si regulile de acces: `supabase/migrations/`. Conectarea: `js/config.js`; biblioteca: `vendor/supabase.js`
(@supabase/supabase-js 2.120.0, copiata local).

Un portofel poate fi si **de grup** (`supabase/migrations/0007_grup.sql`, `js/grup.js`): participanti (cu sau fara cont in
aplicatie), cheltuieli platite de unul si impartite egal intre cei bifati (orice parte se poate fixa, restul se imparte
egal), rambursari, soldul fiecaruia, rambursari propuse, filtrul „doar ale mele” si sortarea listei. Orice membru
scrie orice cheltuiala; jurnalul tine toate operatiile. Pozele bonurilor (0009) stau in spatiul privat `receipts`, micsorate in
browser; exportul in xlsx (`js/exportgrup.js`) poate fi facut de orice membru; graficele grupului: a platit / partea fiecaruia, pe zile (sau luni) dupa cine a platit, cele mai mari cheltuieli. Previzualizare: `dev/portofel-preview.html?grup`
(`&corectez`, `&rambursare`, `&mele`, `&participanti`, `&tastez`, `&poze`, `&grafice`, `&exporta`, `&jurnal`, `&istoric`, `&latime&ingust`).

Un portofel poate fi si **de timp** (`supabase/migrations/0010_pontaj.sql`, `js/pontaj.js`): pontajul unei persoane la un loc
de munca, cel mult un pontaj pe zi. „Ponteaza 4:00” bifeaza norma zilei de azi; orice zi se poate ponta sau corecta (timp
scris ca 3:20, interval de la - pana la, nota) ori marca „zi libera”. Norma pe zi, tariful pe ora, sporul si intervalul
precompletat stau in configurari cu istoric („valabila de la”); suplimentarul / lipsa unei zile se calculeaza in pagina, cu
perioada in care cade data ei. Weekendul si sarbatorile legale (calculate in cod, cu Pastele ortodox) nu au norma. Orice
membru ponteaza si corecteaza; configurarea si membrii tin de administrator. Cardul „Situatia” arata luna curenta (timp, sold, sold cumulat, zile nepontate, venit realizat si asteptat), „Pe luni” are un rand
pe luna, iar „Grafice” timpul pe zile si pe luni, soldul cumulat si venitul. Exportul in xlsx (`js/exportpontaj.js`, orice
membru) are foile Despre, Zile, Luni, Zile nepontate, Configurari, Membri, Jurnal; duratele sunt durate Excel (`[h]:mm`),
soldurile ore cu zecimale, fara adrese de e-mail.
Cardul „Luna” este un calendar pe saptamani (de luni pana duminica): pe ecran lat grila lunii, cu timpul, diferenta fata de
norma, intervalul si nota in casuta si totalul saptamanii in dreapta; sub 720 px o saptamana, zilele una sub alta, cu
„Luna intreaga” pentru grila cu casute mici. Ziua atinsa se deschide sub calendar (detalii, „Modifica”, „Istoric” sau direct
formularul). O zi de azi sau viitoare se poate **programa** (`supabase/migrations/0011_pontaj_program.sql`, felul `plan`): tine
doar intervalul si nota, nu intra in timpul lucrat, sold sau venit, iar cand vine ziua se confirma cu „Ponteaza 10:00 – 14:00”
(acelasi rand devine zi lucrata); trecuta si neconfirmata, ramane zi nepontata.
Previzualizare: `dev/portofel-preview.html?pontaj` (`&azi`, `&formular`, `&corectez`, `&liber`, `&luna`, `&situatia`, `&nepontate`, `&peluni`, `&grafice`, `&configurare`,
`&membri`, `&exporta`, `&jurnal`, `&istoric`, `&nou`, `&tastez`, `&programat`, `&programez`, `&program`, `&intreaga`, `&inainte`, `&latime&ingust`).

Orice portofel are cardul **Jurnal** (`js/jurnal.js`): cine, cand si ce a schimbat, in cuvinte (de ex. „Dan a corectat
cheltuiala „Cina”: suma 448,00 → 486,50; parti: ...”), cate 15 operatii, cu „Mai multe”. Randurile scrise in aceeasi
tranzactie a bazei, si etichetele / partile / pozele puse imediat dupa miscarea lor, sunt o singura operatie. Butonul
„Istoric” de pe fiecare rand din lista arata doar jurnalul acelei miscari. Adresele de e-mail nu apar. Previzualizare:
`dev/portofel-preview.html?jurnal`, `?istoric` (si `?grup&jurnal`, `?grup&istoric`).
