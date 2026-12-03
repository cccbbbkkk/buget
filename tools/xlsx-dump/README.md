# tools/xlsx-dump

Parser pentru xlsx fara Excel, LibreOffice, Python sau node (niciuna nu exista pe masina de lucru): dezarhiveaza
fisierul si citeste XML-ul cu PowerShell 5.1. Iesirea merge pe stdout si se redirecteaza din Git Bash (scrierea
directa in fisier din PowerShell a produs fisiere goale in sesiunea din 2026-10-17).

```bash
SP=/d/work/buget/data/private
mkdir -p $SP/x && cd $SP/x && unzip -o -q ../chelt-2025-10.xlsx
cd /d/work/buget/tools/xlsx-dump
powershell.exe -NoProfile -ExecutionPolicy Bypass -File dump.ps1 -S "$SP/x" -Mode cells    > $SP/cells.tsv
powershell.exe -NoProfile -ExecutionPolicy Bypass -File dump.ps1 -S "$SP/x" -Mode comments > $SP/comments.tsv
```

`dump.ps1` citeste `xl/sharedStrings.xml` si `xl/worksheets/sheet1.xml` (foaia `chelt`); coloanele TSV:
`rand, index coloana, litere coloana, tip (s = string), valoare, formula`.

`an.awk` construieste harta coloana -> luna (din datele de pe randul 1, in ordine: ian 2019 = prima) si coloana ->
rol (`ce` / `valoare` / `yn` / `cheltuit` / `t/cat`, din randul 2), apoi raspunde la interogari dupa variabila `Q`:

```bash
awk -v Q=check                 -f an.awk cells.tsv cells.tsv   # verificare harta
awk -v Q=b                     -f an.awk cells.tsv cells.tsv   # celulele `ce` cu codul b
awk -v Q=yn                    -f an.awk cells.tsv cells.tsv   # yn fractionar
awk -v Q=rows  -v R=19         -f an.awk cells.tsv cells.tsv   # un rand, toate lunile
awk -v Q=rowsM -v R1=94 -v R2=122 -v M=2025-03 -f an.awk cells.tsv cells.tsv   # un bloc de randuri, o luna
awk -v Q=find  -v P='ramb'     -f an.awk cells.tsv cells.tsv   # cauta in valori (regex)
awk -v Q=findf -v P='SUM'      -f an.awk cells.tsv cells.tsv   # cauta in formule
awk -v Q=lab2                  -f an.awk cells.tsv cells.tsv   # etichetele randurilor 93-160 (prima/ultima luna)
```
Fisierul se da de doua ori pentru ca prima trecere construieste hartile. Scriptul `Q=codes` nu afiseaza (blocul END
iese devreme); de reparat daca mai e nevoie de statistica pe coduri.
