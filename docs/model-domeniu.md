# Modelul de domeniu, v0.2 (draft, 2026-11-16; portofelul de grup adaugat 2026-12-14)

Draft de validat cu utilizatorul; intrebarile din `intrebari-deschise.md` sectiunea A pot schimba detalii (validarea
din 2026-11-20 a adaugat A11-A16: venituri istorice, sold initial la trecere, plan cu venituri / transferuri, transferuri
intre monede, imprumuturi in transe, recurenta; se aplica in v0.2 dupa raspuns). Numele
entitatilor sunt in romana aici, tabelele / tipurile din cod vor fi in engleza (ex. `wallet`, `account`, `transaction`).
Principii: fiecare rand are `portofel_id` (politica de acces = esti membru al portofelului), `id` UUID generat pe client,
`creat_la`, `actualizat_la`, `sters_la` (stergere logica), `creat_de`; sumele sunt `numeric(14,2)` in moneda contului
plus `suma_baza` in RON la cursul zilei.

## 1. Portofel si membri
| Entitate | Campuri | Note |
|---|---|---|
| **portofel** | nume, moneda_baza (RON), moneda_raportare (EUR) | un singur portofel la inceput |
| **membru** | utilizator_auth_id, nume_afisat, rol (admin / membru), activ, drepturi (json: sectiune -> nimic / citire / scriere) | sectiuni: venituri, cheltuieli, conturi, imprumuturi, plan, depozite, administrare (A2) |
| **jurnal** | membru_id, la, entitate, entitate_id, actiune, valori_vechi (json), valori_noi (json), dispozitiv | scris de trigger in baza, niciodata blocant (A4); citit in aplicatie in cardul „Jurnal” al oricarui portofel |

## 2. Conturi
| Entitate | Campuri | Note |
|---|---|---|
| **cont** | membru_id (proprietar; gol = comun), nume, tip, institutie, moneda, sold_initial, data_sold_initial, activ, ordine, nota | tip: curent, economii, numerar, card_credit, bonuri_masa, depozit, valuta_numerar, crypto, altul (B1, B2) |
| cont.card_credit | limita, zi_extras, zi_scadenta | soldul negativ = datoria; rambursarea = transfer (C5) |
| cont.depozit | suma_constituita, data_constituire, data_scadenta, dobanda_pct, autoprelungire, cont_lichidare_id, data_lichidare | o constituire = transfer in contul depozit (B4) |
| **punct_control_sold** | cont_id, data, sold_real, nota | „sunt”; diferenta = sold_real - sold_calculat(data) (B5) |
| **curs_valutar** | data, moneda, curs, sursa (BNR / manual) | pentru suma_baza si pentru averea in EUR (G1) |

Soldul unui cont la o data = sold_initial + suma tranzactiilor (venituri si intrari de transfer cu plus, cheltuieli si
iesiri cu minus) pana la data; nu se stocheaza, se calculeaza (view).

## 3. Clasificare
| Entitate | Campuri | Note |
|---|---|---|
| **categorie** | nume, tip (cheltuiala / venit), parinte_id, ordine, culoare, activ | seed cheltuieli: cele 8 din xlsx + Bacsis; seed venituri: Salariu, Prima, Chirie, Dobanda, Cashback, Rambursari primite, Altele (C3, intrebarea A4) |
| **eticheta** | nume, persoana_id (optional), culoare | many-to-many cu tranzactia prin **tranzactie_eticheta** (C4) |
| **comerciant** | nume, aliasuri (lista), categorie_implicita_id, platforma_livrare (bool), cont_implicit_id | platforma_livrare activeaza campul bacsis in formular (C2); aliasurile hranesc regulile de import (D3) |
| **persoana** | nume, relatie, nota, activ | pentru imprumuturi si pentru etichete de tip „ajutor X” (F1, C4) |

## 4. Tranzactii
| Entitate | Campuri | Note |
|---|---|---|
| **tranzactie** | tip, data, cont_id, cont_destinatie_id, suma, moneda, suma_baza, bacsis, comerciant_id, categorie_id, membru_id (cine), descriere, nota, stare (efectuata / planificata), linie_plan_id, imprumut_id, tranzactie_parinte_id, sursa (manual / import / migrare), linie_extras_id, luna_buget | tip: cheltuiala, venit, transfer, imprumut_dat, imprumut_primit, restituire_primita, restituire_data (C1, C5) |
| **tranzactie_eticheta** | tranzactie_id, eticheta_id | |

Reguli: `cont_destinatie_id` doar la transfer si imprumut; `bacsis` doar la cheltuiala (se raporteaza separat, nu intra in
suma categoriei); `tranzactie_parinte_id` leaga retururile si rambursarile de cumparatura initiala (C6); `luna_buget`
este implicit luna din `data`, dar poate fi alta (ex. intretinerea platita pe 2 pentru luna trecuta; la migrare = luna
coloanei din xlsx).

## 5. Plan lunar
| Entitate | Campuri | Note |
|---|---|---|
| **sablon_recurent** | descriere, categorie_id, comerciant_id, suma_asteptata, cont_implicit_id, frecventa (lunar / anual), zi, activ, de_la, pana_la | genereaza liniile lunii noi (E2) |
| **linie_plan** | luna (YYYY-MM), sablon_id, descriere, categorie_id, suma_asteptata, cont_id, ordine, stare (asteptata / partial / platita / anulata) | suma_platita = suma tranzactiilor cu `linie_plan_id` (E1) |

Proiectia „ar ramane” pentru luna L = (soldurile conturilor curente la inceputul lui L) + (veniturile asteptate in L)
- (totalul liniilor de plan din L). Xlsx-ul o calcula pe randul 110 (`yn` = total - estimat); in aplicatie e un view.

## 6. Imprumuturi
| Entitate | Campuri | Note |
|---|---|---|
| **imprumut** | persoana_id, directie (dat / primit), tranzactie_initiala_id, suma, moneda, data, scadenta, nota, stare (deschis / inchis) | sold_deschis = suma - suma restituirilor (tranzactii cu `imprumut_id`) (F1) |

Un imprumut dat scade contul sursa printr-o tranzactie `imprumut_dat`; restituirile sunt tranzactii `restituire_primita`
in contul in care intra banii, legate de imprumut. Soldul deschis al tuturor imprumuturilor intra in avere (F2).

## 7. Import extrase
| Entitate | Campuri | Note |
|---|---|---|
| **extras_import** | cont_id, profil_banca, fisier_nume, importat_la, importat_de, nr_linii | un fisier incarcat (D1) |
| **linie_extras** | extras_id, data, data_valuta, descriere_bruta, suma, sold_dupa, referinta, hash_dedup, stare (noua / potrivita / creata / ignorata), tranzactie_id, scor_potrivire | hash_dedup = cont + data + suma + descriere, impotriva reimportului (D2) |
| **regula_categorisire** | tip_potrivire (contine / incepe / regex), text, comerciant_id, categorie_id, etichete (lista), prioritate, activ | aplicate in ordine la fiecare linie noua (D3) |
| **profil_banca** | nume, format (csv / xlsx), separator, coloane (json: data, descriere, debit, credit, sold), format_data | unul per banca, configurat o singura data |

Potrivirea manual vs. extras (C7, D2): pentru o linie noua se cauta tranzactiile `manual` din acelasi cont cu suma egala
(sau in +/- 2%) si data in +/- 1 zi; utilizatorul confirma, iar linia primeste `tranzactie_id` in loc sa creeze una noua.

## 8. Vederi (calculate, nu stocate)
- **sold_cont(data)**, **solduri_curente**;
- **avere_lunara**: pe luna, suma soldurilor pe tip de cont (RON si EUR), imprumuturi deschise, total in EUR la cursul
  lunii, economisit = diferenta fata de luna anterioara (G1; randurile 110-122 din xlsx);
- **plan_vs_platit** pe luna: estimat, platit, „ar ramane” (E1);
- **bacsis_lunar** pe platforma (C2); **cheltuieli_pe_eticheta** (C4); **cheltuieli_pe_categorie** pe luna (G2).

## 9. Maparea xlsx -> model (pentru migrare, G3)
| In xlsx | In model |
|---|---|
| rand de categorie: `ce` + `valoare` + `yn` + `cheltuit` | o **linie_plan** (suma_asteptata = `valoare`, stare din `yn`) + una sau mai multe **tranzactii** (sursa = migrare, luna_buget = luna coloanei, nota = formula originala) |
| codurile din `ce` (`bm`/`b`, `rf`, `cc`, `r`/`rl`, `sr`, `si`, `li`) | `cont_id` al tranzactiei |
| zilele din `ce` (`lidl 9.21|26.28`) | `data` tranzactiei, cand numarul de zile = numarul de termeni din formula |
| `|` in `ce` | tranzactii separate pe conturi diferite (stanga = sursa obisnuita a randului, dreapta = alt cont) |
| termeni mici la platformele de livrare (`+5`, `+3`) | `bacsis` (prag de confirmat, intrebarea A2) |
| termeni negativi (`-501.5`, `retur`) | tranzactie cu suma negativa legata prin `tranzactie_parinte_id` |
| randurile `cc` si `Datorii / card` | cont `card_credit`; rambursarea lunara = transfer |
| `Datorii / depozit`, `eur` | transferuri in conturi depozit / valuta_numerar |
| `Datorii / imprumut X`, randul 107 `imprumut`, comentariile „primit de la ...” | **imprumut** + restituiri |
| randul 108 `chirie N ...` | venit categoria Chirie, data = ziua N, cont din sufix (`s-r`, `rL`), eticheta imobil |
| randurile 94-103 (`lup`, `lup rev`, `scuf ing` ...) | **cont**; `valoare` din ian 2019 = sold_initial; coloana `cheltuit` lunara = **punct_control_sold** |
| randul 112 `EUR` | curs_valutar (sursa = manual) |
| `B` / `B -` / `E imprumut` (randurile 119-121) | cont crypto (Binance) si imprumut in EUR; de lamurit mai tarziu (decizie 2026-11-16: zona de sub randul 115 ramane pe mai incolo) |
| 144-154 lista depozitelor | conturi depozit, introduse la final cu datele la zi |
| comentarii pe celule | `nota` pe tranzactie / punct de control |

## 10. Portofelul de grup (adaugat 2026-12-14)
Un al doilea fel de portofel (`wallets.kind = 'group'`), pentru cheltuieli comune cu prietenii, dupa modelul Tricount.
Nu are conturi, categorii sau solduri de cont; reia membrii, invitatiile, regula de acces si jurnalul.
| Entitate (tabel) | Campuri | Note |
|---|---|---|
| **portofel** (`wallets`) | + kind (personal / group); moneda = `base_currency`, aleasa la creare | felul si moneda nu se schimba dupa creare |
| **participant** (`group_people`) | nume (unic in grup), user_id (optional) | legat de un cont la primirea invitatiei (`wallet_invites.person_id`); poate ramane doar un nume |
| **cheltuiala de grup** (`group_entries`) | kind (expense / transfer), data, ce, suma, a_platit (participant), nota, creat_de, modificat_de, sters_la | transfer = rambursare de la `a_platit` catre singurul participant din parti |
| **parte** (`group_shares`) | cheltuiala, participant, suma, fixata (bool) | suma partilor = suma cheltuielii, verificat de baza la sfarsitul fiecarei tranzactii |
| **poza** (`group_photos`) | cheltuiala, cale (`<grup>/<cheltuiala>/<id>.jpg` in spatiul privat `receipts`), marime, creat_de, sters_la | poza micsorata in browser (1600 px, JPEG); scoaterea e logica; fisierele se sterg doar odata cu grupul |
Reguli: soldul participantului = cat a platit + ce a dat ca rambursare - partea lui - ce a primit; suma soldurilor = 0.
Impartirea: egal intre cei bifati; partile fixate raman, restul se imparte egal, banii ramasi merg la primii din lista.
Scrierea doar prin functii (`save_group_entry`, `delete_group_entry`, `save_group_person`, `remove_group_person`,
`create_group`, `delete_group`); orice membru scrie orice cheltuiala, doar administratorul gestioneaza participantii.

## Istoric versiuni
- v0.1 (2026-11-16): prima versiune, din analiza xlsx-ului si raspunsurile de pana acum.
- v0.2 (2026-12-14): sectiunea 10, portofelul de grup. Tot atunci: pozele bonurilor (`group_photos`, 0009). 2026-12-15: exportul grupului in xlsx (fara schimbari de schema).
