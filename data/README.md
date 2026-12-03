# data/

`data/private/` tine datele personale ale familiei si este **ignorat de git** (vezi `.gitignore`). Continut asteptat:

| Fisier | Ce este |
|---|---|
| `chelt-2025-10.xlsx` | fisierul sursa, versiunea cu luni pana in oct 2025 |
| `cells.tsv` | dump-ul foii `chelt`: `rand  col  litere  tip  valoare  formula` (26.143 celule), generat cu `tools/xlsx-dump` |
| `comments.tsv` | comentariile celulelor (`ref  text`, 216 randuri) |

Cand utilizatorul da versiunea noua a xlsx-ului (cateva luni in plus), se pune aici cu sufixul lunii ultime
(`chelt-2026-MM.xlsx`) si se regenereaza dump-urile; migrarea istoricului se face pe versiunea cea mai noua.
Extrasele de cont pentru import (CSV / XLSX de la banci, bonuri de masa) se pun tot aici, intr-un subfolder pe banca.
