# Structura sheet-ului `chelt` din `chelt.xlsx` (analiza 2026-10-17)

> Copia canonica din 2026-11-16. Fisierul sursa: `data/private/chelt-2025-10.xlsx`;
> dump-urile: `data/private/cells.tsv`, `comments.tsv` (vezi `tools/xlsx-dump`).

Sursa pentru modelul de date al mini-aplicatiei de buget (vezi discutia din sesiunea 2026-10-17; stack-ul
recomandat: PWA React + Supabase + GitHub Pages). Fisierul are 4 sheet-uri (`chelt`, `avg`, `n`, `Sheet5`);
conteaza doar `chelt`, iar `n` tine numele celor 9 categorii citite de `chelt` prin formule (`=n!A3` etc.).

## Geometrie
- `A1:OV168`, 26.143 celule, 6.808 formule. Panou inghetat: coloana A + randurile 1-2.
- **Lunile stau pe orizontala**: randul 1 are data de 1 a lunii (serial Excel, format `mmm-yy`), ian 2019 -> oct 2025,
  82 de luni. Primul bloc (ian 2019) are 6 coloane (B-G), al doilea 7 (H-L + coloana `categ` repetata), de la
  mar 2019 fiecare luna are exact 5 coloane: `ce` (descriere), `valoare` (suma planificata), `yn` (platit?, 1/0),
  `cheltuit` (`=valoare*yn`), `t/cat` (totalul categoriei, `SUM` pe randurile grupului). Luna urmatoare se
  genereaza prin copierea blocului (`=OH1+31`).
- **Categoriile stau pe verticala**, randuri fixe (eticheta in coloana A, celule unite in `t/cat`):

  | Rânduri | Categorie      |
  |---------|----------------|
  | 3-19    | Hrana          |
  | 20-28   | Imbracaminte   |
  | 29-39   | Utilitati      |
  | 40-51   | Sanatate       |
  | 52-58   | Vicii          |
  | 59-66   | Recreere       |
  | 67-77   | Cadouri        |
  | 78-84   | Studii/cultura |
  | 85-90   | Datorii        |
  | 92      | TOTAL: `estimat` = SUM(valoare 3:91), `cheltuit` = SUM(cheltuit 3:91) |

- Comentariile de pe antetul `yn` spun `platit?`. Valori: 1 (5.229 celule), 0 (386), rar 0.75 / 0.5 / 0.33 / 0.2.

## Randurile de sub cheltuieli (conturi, reconciliere, avere)
- **94-108, solduri pe conturi**, ca sold curent purtat din luna in luna (`=<salariu_lup>*1+<luna trecuta>+<v>*0`,
  `=<luna trecuta>+22*20` la bonuri): `lup`, `lup rev` (Revolut), `lup ca$h`, `lup BT` (din sep 2022, pe randul
  fostului `bonuri scuf`), `bonuri lup`; `scuf`, `scuf ing`, `scuf rev`, `scuf libra`, `scuf cash`; `depo ron`,
  `imprumut`, `chirie` (venit chirie, cu ziua incasarii in eticheta: `chirie 13 s-r`).
- **110-114, reconciliere lunara**: 110 `valoare` = SUM(solduri) = „ar tre sa fie”; 110 `yn` = total - estimat =
  „ar ramane”; 110 `cheltuit` = total - cheltuit; 111 = „sunt” (soldurile reale); 112 = curs EUR (4.9293 fix din
  2023) si „nu sunt” = diferenta; 113 `Casa EUR` = total / curs; 114 `in this mth` = economisit luna asta, in EUR.
- **116-122, avere**: 116 `dep` = dep luna trecuta + randul 87 (`Datorii / depozit`, banii mutati in depozite luna
  asta; **nu scade la lichidari**, de aceea arata in oct 2025 `<dep_cumulat>`, mult peste lista reala); 117
  `dep r-e` = dep / curs; 118 `dep e` = depozite in EUR (`<dep_eur>`); 119-121 `B` `<B>` / `<B_blocat>` /
  `<imprumut_eur>` (formula: `(B - B_blocat) + imprumut_eur`); 122 `t E` = averea totala
  in EUR = (B - r120) + dep e + dep r-e + r121 + sunt/curs.
- **144-154, lista depozitelor** (din oct 2022): patru depozite in RON cu data constituirii in eticheta (forma
  `dep <zi><luna><an>`, sume `<depozit_1>` .. `<depozit_4>`; doua ajung la 0 din mar 2024 = lichidate); din mar 2025
  `plic EUR` `<plic_eur>`, `dep eur 1` `<depozit_eur_1>`, `dep eur 2` `<depozit_eur_2>`; 144 = suma listei
  (`<total_depozite>`). Nu coincide cu 116 (vezi mai sus).
- 123-143: note ocazionale (estimari, liste de cumparaturi mari, `scuf eur rev @28.05.2025`).

## Conventii in celule
- **`ce` impacheteaza comerciant + sursa platii + zilele**: `lidl rf14.17 bm.8.12 rl.16.23`,
  `bolt sr 21.17.16.15| y`, `penny b16.15.13 li3`, `mega bm.9 rl5.11 si.30.31`. Coduri vazute: `b`/`bm`, `r`/`rl`,
  `sr`, `lr`, `rf`, `si`, `s`, `cc`, `x| y` (sablon gol); `|` separa doua grupuri (de confirmat: ale cui).
- **`valoare` impacheteaza cumparaturile** ca suma de termeni, grupati cu paranteze pe sursa:
  `=263.19+161.91+(0)+150.52+22.88+(132.27+164.69)`. Termenii mici (`+5`, `+3`, `-1`) la bolt / glovo / tazz /
  bringo / fresh sunt **bacsisul** livratorului (`=99.45+5`, `=291.08+5+351.5-32.23`). Negative = retururi
  (`retur herm -501.5`). `12.24*2` = doua cumparaturi egale.
- **Cardul de credit**: fiecare categorie are un rand `cc` (3, 23, 32, 42, 60, 77); `Datorii / card` (86) =
  extrasul cardului minus randurile `cc` (`=<extras_cc>-ON77-ON32-ON42-ON60-ON23-ON3`).
- **`Datorii` amesteca transferuri cu plati**: `depozit` (constituiri, `<constituire_depozit>`), `eur` (cumparari de
  valuta, `<cumparare_eur>`), `rambursare` / `ramb pc` / `card` (rambursari de credit si card), `imprumut <persoana A>` / `pt <persoana B>`
  (imprumuturi date / primite). In aplicatie acestea sunt transferuri intre conturi, nu cheltuieli.
- `lup w` (Hrana, randul 19) are net negativ: `=(223.8+10-40.5*3-41-32)+...` — de clarificat.
- Randuri recurente (fixe) pe luna: `intretinere`, `digi`, `hidro`, `rata`, `asig`, `pisi`, `terapie`, `formare`,
  `card`, `depozit`, `tzig`, `vopsea`, `oje/mac`, `elefant`, `tata`, `<persoana C>`, `rochitza`, `orsay`, `reserved`.

## Comercianti frecventi (din etichetele `ce`, 2019-2025)
Hrana: lidl, mega, penny, auchan, carrefour (`crf`), kaufland, bolt, glovo (`glov`), tazz, bringo, freshful
(`fresh`), kfc, mc, 5toGo, cafea; Utilitati: intretinere, digi, hidro, rata, impozite, itp, casco, moto+bnz,
spalat masini, ikea, leroy, curier, nova; Sanatate: asig, farm tei, stomatolog, dentist, kineto, pisi, masti;
Vicii: tzigari, unghii, vopsea/vopsit, oje/mac, notino, cafea; Studii: terapie, formare, elefant, carti, teatru;
Cadouri: pe persoana (tata, bunici, fina, prenume de rude si prieteni ...).

## Intensitatea folosirii
Linii cu suma pe luna: 24-60 in 2019 - mar 2024, 14-28 pana in mar 2025 (44 in mar 2025, ultima luna completa),
3-11 din apr 2025. Oct 2025 e doar sablonul copiat (estimat 2.389, cheltuit 0).

## Ce inseamna pentru aplicatie
- O tranzactie = o cumparatura (data, cont / sursa platii, comerciant, categorie, suma, bacsis, cine, platit?).
  Xlsx-ul tine o linie pe comerciant pe luna; istoricul se migreaza la acea granularitate (o tranzactie pe rand
  si luna, data 1 a lunii, formula pastrata in nota), iar din momentul lansarii se introduc cumparaturile una cate una.
- Conturi = cele de la 94-108 + card de credit + fiecare depozit (RON / EUR, data constituirii, scadenta, dobanda)
  + plicul EUR + `B`. Soldul real introdus lunar („sunt”) devine un punct de control pe cont, iar „nu sunt”
  diferenta fata de ce rezulta din tranzactii.
- Plan vs platit: `valoare` + `yn` devin linii de plan lunar (recurente, cu suma asteptata) bifate la plata sau
  la potrivirea cu extrasul.
- Bacsis: camp separat pe tranzactie (sau tranzactie-copil cu categoria Bacsis), raportat pe luna si pe platforma.
- Averea in EUR (`t E`) si economisirea lunara (`in this mth`) au istoric din 2019 — primele grafice de migrat.
- Dictionarul de comercianti din etichete (lidl, mega, bolt, glovo ...) devine primul set de reguli de
  categorisire pentru extrasele de cont.

## Raspunsuri si decizii (2026-11-10)
- `lup` / `scuf` = cei doi membri ai familiei, ambii cu venituri; situatia se tine **pe fiecare cont / card al
  fiecarui membru**. Contul este o entitate normalizata (membru, banca, tip, moneda, sold initial, activ), editabila;
  nu toate conturile incaseaza venituri, unele se folosesc doar pentru anumite cheltuieli. Bancile concrete se
  introduc la final, nu conteaza pentru model.
- `Datorii` = transferuri si **imprumuturi catre / de la persoane**, date intr-o luna si restituite in alta, uneori
  partial. Cerinta: situatia exacta „ce bani am si unde sunt dati”, iar la restituire banii reapar in balanta globala
  cu provenienta vizibila. Model: persoana + imprumut (dat / primit, moneda, data, suma, scadenta optionala) +
  restituiri partiale; soldul deschis pe persoana intra in avere ca creanta / datorie.
- Depozitele: lista reala se introduce la final; acum conteaza doar modelul (cont de tip depozit, moneda, data
  constituirii, scadenta, dobanda, lichidare).
- **Etichete multiple pe o cheltuiala** (nou): o linie ramane in categoria ei (Cadouri, Sanatate ...) dar primeste
  si etichete ca „ajutor tata”, „ajutor bunici”, pentru analiza „cat am ajutat pe X” peste categorii. Many-to-many
  tranzactie-eticheta, etichete la nivel de portofel, cu autocomplete.
- Abordare: intai modelul bazei de date si al obiectelor, datele finale la sfarsit.
- Intrebarile 2, 4, 5, 6 de mai sus (legenda codurilor, `yn` fractionar, `lup w`, randurile `B`) nu mai blocheaza
  nimic: se trateaza la migrarea istoricului, ca note pe tranzactie.

## Legenda codurilor si clarificari (2026-11-11)
Raspunsurile utilizatorului + verificare in dump (coordonate = celula din sheet `chelt`).
- **Sursa platii in `ce`**: `bm` / `b` = bonuri de masa (`b` doar mai-oct 2024, ex. `LK5` `lidl b4.2`, `LP15`
  `penny b11.6.4.3`; din nov 2024 scris `bm`, ex. `MO5`, `NI5`); `rf` = Raiffeisen (`NI5`, `lup raiff` la `NI130`);
  `cc` = card de credit (si comentarii `cc` pe `AL9`, `AL34`); `r` = Revolut (dec 2023 - iul 2024, `KL5`, `LA8`),
  apoi `rl` = Revolut Lup, `sr` = Scuf Revolut (`NI8` `bolt rl.5.6... | sr 19.7`); `si` = Scuf ING (`NI9`, `NI17`);
  `li` = probabil Libra (`ME15` `penny b16... li3`). Zilele urmeaza dupa cod: `bm.8.12` = bonuri in 8 si 12.
- **`|` in `ce`** separa doua grupuri de zile, din apr 2022 (`GP8` `bolt 7.8.8|16`, `GU6` `tazz 2.7.14 | 4.10`);
  sablonul gol este `x| y` (`LP8`), iar in 2025 grupurile poarta coduri (`rl ... | sr ...`). Ipoteza: stanga = lup,
  dreapta = scuf (de confirmat). Parantezele din `valoare` grupeaza sumele pe aceeasi sursa.
- **`lup w`** (randul 19, iun 2022 - mar 2025) = pranzul la munca („lup Work”), buget unitar pe luna (20 zile
  lucratoare). Formulele arata nota de plata a grupului minus partile colegilor: `HK19` `(95.99-19.2-38.4)+(85-17)+...`,
  `KR19` `(223.8+10-40.5*3-41-32)+(10-40*3-50)+41` = -79.7 (net negativ cand colegii au platit mai mult);
  `GU19` `rambColegi` -161. In aplicatie: cheltuiala + rambursari legate (sau doar partea proprie), de decis.
- **`yn` fractionar** = linie de plan platita partial: `AN3`/`AN4` `serv lup est`/`serv scuf est` 25*21 cu 0.33
  (aug 2019), `AS3` 0.75, `BW3` 0.2; `BR41` fizioterapie 520 x 0.5; `BH53` tzigari 18*31 x 0.75; `Y78`/`AS78`/
  `BC78`/`CB78` terapie N*200 x 0.33-0.75. Model: plan cu suma asteptata + suma platita, fractia e derivata.
- **`ramb pc`** (`AG89` iul 2019, `BF89` dec 2019, `BK89`, `BP89`; sume `<ramb_pc>`) = rambursare anticipata
  credit ipotecar (inchis intre timp). **Acesta este motivul xlsx-ului**: previziunea platilor
  recurente / viitoare ca sa reiasa suma disponibila pentru rambursare anticipata luna urmatoare (= „ar ramane”, `FI110`).
  Randul 85 `rambursare` / `ramb ing` (`C85`, `I85`, `N85`, `S85`) = acelasi credit.
- **Randul 107 `imprumut`** = soldul banilor dati cu imprumut, purtat din luna in luna (`CP107` `=CM107`), intra in
  „ar tre sa fie” (`FH110` `SUM(FH94:FH109)`): `CK107` (iun 2020, prima aparitie), `EI107` `EF107+<dat>+<dat>-<restituit>`, `HZ107`
  `imprumut/ restituiti`, `KC107` `imprumut <persoana D>`, `KR107` `imprumut-<scop>`, `LQ107`
  `imprumut <persoana E>`, `LV107`/`MA107`/`MF107` `<persoana F> 30/11/3` (trei transe egale, cu ziua), `MP107`
  `imprumut arenda`. Sumele: `<imprumut_persoana_X>`, in dump.
- **Randul 108 `chirie`** = venit din chirie, cu ziua incasarii si contul in eticheta (`IN108` `chirie 1.13` =
  `<chirie>+<chirie>`, `chirie 13 s-r`, `chirie 12 rL`, `chirie 14 r cu hidro`); intra in acelasi SUM 94:109.
- **Randurile 119-121 (`B`, `B -`, `E imprumut`)**, din sep 2021: `FH119` `B` `<B>`; etichete explicite doar in
  ian-mar 2023: `IN119` `B`, `IN120` `B -` `<B_blocat>`, `IN121` `E imprumut` `=<imprumut_eur>-<imprumut_eur>`; in
  mar 2025 `NJ119`, `NJ120`, `NJ121` cu aceleasi trei valori. `t E` (`NJ122`) = `(B - B-) + dep e + dep r-e +
  E imprumut + sunt/curs`. Deci B pare un activ in EUR din care o parte (`B -`) nu e disponibila, iar `E imprumut`
  = EUR dati cu imprumut.
  Semnificatia lui `B` - de confirmat.
- Alte coduri nelamurite: `s3.s3.s2` la impozite (`KQ34` `impozite 10 s3.s3.s2`, `FV38`, `GA38`, `II38`);
  `3rf ... 28i` la terapie (`IN78`).
- Comentarii utile pe solduri: `AH94` „`<v>` datoria de la `<persoana A>`”, `ER96` „+`<v>` de la `<persoana C>`, raman `<v>`”,
  `AV99`..`GU99` „inclusiv ING / rev / Libra” (soldul `scuf` cumula si alte conturi inainte de a avea randuri separate).

## Raspunsuri (2026-11-16)
- **`|`** separa de regula **doua surse de plata** in aceeasi luna: `GP8` `bolt 7.8.8 | 16` = pe 7 si de doua ori pe 8
  dintr-un card, pe 16 din alt cont (al lui scuf); `x | y` = luna fara bolt; `r1.5.6 | 19.7` = Revolut-ul lui lup pe 1,
  5, 6, iar `sr` = Scuf Revolut. Parantezele din `valoare` grupeaza sumele pe aceeasi sursa.
- **Zona de sub randul 115** (`B`, `B -`, `E imprumut`, depozite): ramane pe mai incolo; `B` = probabil **Binance**.
- **`lup w`**: datoriile sunt inchise; notatia exista pentru ca se platea dintr-un cont si banii se primeau in altul.
  Se migreaza ca suma neta, cu formula in nota.
- **`s3` / `s2`** la impozite (`KQ34`, `FV38`, `GA38`, `II38`) = **cele doua imobile** (codul = zona): imobilul 1,
  detinut in comun (impozit platit separat de fiecare), si imobilul 2, al lui scuf. Numarul de dupa cod este ziua
  din luna, ca peste tot.
- **Migrare**: se migreaza tot ce se poate. Urmeaza o versiune a fisierului cu cateva luni in plus; dupa migrare,
  completare din extrasele conturilor bancare si introducere manuala pentru cash.
- **Bonuri de masa**: irelevant cand au trecut de la fizic la card; utilizatorul poate da si extrasul acelui cont.

## Validarea modelului: veniturile din formulele soldurilor (2026-11-20)
Verificat in dump pe mar 2019, iun 2021, mar 2023, mar 2025 (`awk -v Q=rowsM -v R1=94 -v R2=114 -v M=...`).
- **Randurile 94-103, coloana `valoare`** = soldul real de la sfarsitul lunii trecute (coloana `cheltuit` a lunii
  anterioare) **+ veniturile lunii**, ca termeni cu flag (sumele inlocuite aici cu `<v>`, valorile reale sunt in
  dump): `IT94` `=<v>*1+IQ94+<v>*1`, `ES97` `=EP97+(<v>-9)*1`, `NJ97` `=NG97+(<v>-11)*0`, `IT98` `=IQ98+<v>*1`,
  bonuri `NJ102` `=NG102+20*20`, `IT102` `=IQ102+20*20*1` (zile x valoare tichet). Flagul `*1` / `*0` joaca rolul
  lui `yn` pentru venituri. In 2019 sumele sunt constante (`N97` `=<v>+<v>`), fara referinta la luna trecuta.
- **Coloana `cheltuit`** a acelorasi randuri = soldul real la sfarsitul lunii, pe cont (`IV94`, `IV96` numerar numarat
  pe bancnote: `(200+8*100+(10)*50)+...`); `IV111` = suma lor („sunt”), `IV112` = „nu sunt” fata de `IV110`.
- Deci veniturile **pe cont si pe luna** sunt recuperabile din istoric; cheltuielile insa sunt atribuite pe cont doar
  prin codurile din `ce` (din 2022), iar reconcilierea este globala (randul 112), nu pe cont.
- Comentarii pe randul 94: primele anuale (`CU94`, `EX94`, `FW94`, `HK94`, `IE94`, `KM94`, `MU94`); pe randul 95
  (Revolut lup): `retururi` aproape lunar, `+ reward Revolut` (`FQ95`), `profit crypto` (`DX95`), `repart olx` (`FB95`).
- **Randul 107** nu e doar `imprumut`: eticheta variaza (`CY107` `alte IN`, `IS107` `imprumut eur rev`, `JH107`
  `cc eur +<v>`, `JW107` alt text liber) = rand de „alte intrari / creante” purtat lunar. Imprumuturile catre aceeasi
  persoana vin in transe (`LV107` / `MA107` / `MF107`, trei transe egale).
