# Cerinte consolidate (din discutiile 2026-10-17, 11-10, 11-11, 11-16)

Numerotate ca sa poata fi referite din model si din intrebari. „Decis” = confirmat de utilizator; „propus” = propunerea
mea, nerespinsa; „deschis” = in `intrebari-deschise.md`.

## A. Acces si membri
- **A1** (decis) Portofel comun cu utilizatori limitati: utilizatorul + sotia („lup” si „scuf” in xlsx), ambii cu venituri.
- **A2** (decis) Ulterior alti membri ai familiei, cu drepturi separate pe venituri vs. cheltuieli (citire / scriere pe
  sectiuni). Initial ambii membri au drepturi complete (propus).
- **A3** (propus) Login prin link pe e-mail si cont Google; fara parole proprii. Principiile dintr-o aplicatie anterioara (o singura politica
  de acces, blocare dupa incercari esuate) se preiau ca idee, codul e nou.
- **A4** (propus) Audit: fiecare inserare / modificare / stergere jurnalizata cu cine, cand, valori vechi / noi,
  dispozitiv; jurnalizarea nu blocheaza niciodata operatia.

## B. Conturi
- **B1** (decis) Contul este entitate normalizata si editabila: membru proprietar, banca / institutie, tip, moneda, sold
  initial, activ. Evidenta se tine **pe fiecare cont / card al fiecarui membru**; nu toate incaseaza venituri, unele se
  folosesc doar pentru anumite cheltuieli.
- **B2** (decis) Tipuri intalnite: curent (ING, BT, Libra, Raiffeisen), Revolut (sub-conturi pe moneda), numerar, card de
  credit, bonuri de masa (fizic sau card: irelevant, acelasi tip), depozit, numerar in EUR („plic”), exchange crypto
  (Binance, randul `B` din xlsx).
- **B3** (decis) Toate conturile portofelului sunt vizibile ambilor membri; drepturile difera doar la scriere.
- **B4** (decis) Depozite: cont de tip depozit cu moneda, data constituirii, scadenta, dobanda, lichidare; lista reala
  la final. Vedere de ansamblu: total, scadente.
- **B5** (propus) Sold real introdus periodic („sunt”) = punct de control pe cont; diferenta fata de soldul calculat
  („nu sunt”) afisata. Xlsx-ul are soldul real lunar pe fiecare cont (coloana `cheltuit` a randurilor 94-108).

## C. Tranzactii
- **C1** (decis) O tranzactie = o cumparatura: data, cont (sursa platii), comerciant, categorie, suma, bacsis, cine,
  nota. Introducere rapida pe telefon pentru cash.
- **C2** (decis) **Bacsisul** livratorilor (bolt, glovo, tazz, bringo, freshful) = sectiune evidentiata separat; in
  model camp separat pe tranzactie, raportat pe luna si pe platforma.
- **C3** (decis) Categoriile din xlsx raman (Hrana, Imbracaminte, Utilitati, Sanatate, Vicii, Recreere, Cadouri,
  Studii/cultura) + Bacsis; `Datorii` nu mai e categorie, ci transferuri / imprumuturi.
- **C4** (decis) **Etichete multiple** pe o tranzactie, pe langa categorie (ex. „ajutor tata”, „ajutor bunici”, „imobil
  1”), many-to-many, la nivel de portofel, cu autocomplete; analiza „cat am ajutat pe X” peste categorii.
- **C5** (decis) Transferuri intre conturi (alimentare depozit, cumparare valuta, rambursare card de credit, retrageri
  cash) nu sunt cheltuieli.
- **C6** (decis) Retururi = sume negative legate de cumparatura; rambursarile de la colegi (`lup w`) sunt istoric inchis
  si se migreaza ca suma neta cu nota.
- **C7** (propus) Validare la introducere manuala: avertizare daca exista o linie de extras sau o tranzactie cu suma
  egala / apropiata la +/- 1 zi, pentru a evita dublurile cash vs. extras.

## D. Import extrase
- **D1** (decis) Upload de extrase de cont (CSV / XLSX) cu categorisire pe reguli; manual se introduc doar cash si ce
  nu apare in extrase. Profil de coloane pe banca. Si extrasul contului de bonuri de masa (oferit de utilizator).
- **D2** (decis) Detectare dubluri intre tranzactii manuale si linii de extras (suma egala / apropiata, data apropiata),
  cu potrivire manuala sau automata.
- **D3** (propus) Dictionarul de comercianti din xlsx (lidl, mega, penny, bolt, glovo ...) = primul set de reguli.

## E. Plan lunar („ar ramane”)
- **E1** (decis; este motivul pentru care exista xlsx-ul) Previziunea platilor recurente / viitoare ca sa reiasa suma
  disponibila luna urmatoare (initial pentru rambursarea anticipata a creditului ipotecar). Linii de plan
  cu suma asteptata, bifate la plata sau la potrivirea cu extrasul; plata partiala posibila (fostul `yn` fractionar).
- **E2** (propus) Sabloane recurente (intretinere, digi, rata, asigurari, terapie ...) generate automat in luna noua.

## F. Imprumuturi si persoane
- **F1** (decis) Imprumuturi date / primite catre / de la persoane, restituite in alta luna, uneori partial. Situatia
  exacta „ce bani am si unde sunt dati”; la restituire banii reapar in balanta cu provenienta vizibila.
- **F2** (decis) Soldul deschis pe persoana intra in avere ca creanta / datorie.

## G. Avere si rapoarte
- **G1** (decis) Avere totala in EUR cu istoric lunar (solduri conturi + depozite + numerar valuta + crypto +
  imprumuturi deschise), economisire lunara; cursul EUR din BNR cu corectie manuala (propus).
- **G2** (decis) Grafice: categorii pe luna, evolutie avere, bacsis pe platforma, etichete (ajutor pe persoana);
  ideile dintr-o tema de administrare mai veche se refolosesc, codul nu.
- **G3** (decis) Istoric: se migreaza **tot ce se poate** din xlsx (2019 pana la ultima luna din versiunea noua a
  fisierului), la granularitatea pe care o permite fiecare celula.

## H. Platforma
- **H1** (decis) Acces de pe telefon (PWA instalabila), gazduire gratuita „gen pe GitHub”, baza de date mica si
  cunoscuta, gratuita.
- **H2** (decis) Optiune ulterioara: date pe dispozitiv (fisiere), daca se publica in store. Schema pregatita pentru
  sincronizare de la inceput.
- **H3** (partial decis, 2026-12-04) Gazduire: repo **public** pe GitHub + GitHub Pages. Backend: **Supabase** (decis 2026-12-04).
