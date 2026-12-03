# Buget - aplicatie de buget personal / familial

Mini-aplicatie separata care inlocuieste fisierul `chelt.xlsx` tinut manual din
ianuarie 2019. Telefon-first: introducere rapida a cheltuielilor cash, import de extrase de cont cu categorisire,
portofel comun pentru doi membri (drepturi pe sectiuni), imprumuturi pe persoane, depozite, plan lunar vs. platit,
avere in EUR, etichete multiple pe cheltuiala.

## Stare (2026-11-16)
Faza de **analiza si model**. Nu exista cod. Xlsx-ul sursa este decodat complet (`docs/analiza-chelt.md`), cerintele
sunt consolidate (`docs/cerinte.md`), modelul de domeniu v0.1 este scris ca draft de validat (`docs/model-domeniu.md`).
Urmeaza: raspunsurile la `docs/intrebari-deschise.md` sectiunea A, validarea modelului, apoi deciziile tehnice
(sectiunea B) si scheletul aplicatiei.

## Unde sunt lucrurile
| Cale | Rol |
|---|---|
| `docs/agent-instructions.md` | cum se lucreaza in acest repo (reguli, conventii, reluarea unei sesiuni) |
| `docs/cerinte.md` | cerintele consolidate din discutii, numerotate |
| `docs/analiza-chelt.md` | analiza xlsx-ului sursa: structura, conventii, legenda codurilor, raspunsuri |
| `docs/model-domeniu.md` | modelul de domeniu v0.1 (entitati, campuri, maparea xlsx -> model) |
| `docs/intrebari-deschise.md` | ce mai e de decis, fiecare cu propunerea implicita |
| `docs/ses/` | jurnalele de sesiune (`sesiune-buget-<yymmddHHMM>.md`) si `xInputExample.md` (prompt de reluare) |
| `data/private/` | date personale: xlsx-ul si dump-urile lui. **Ignorat de git, nu se comite niciodata.** |
| `tools/xlsx-dump/` | parser PowerShell pentru xlsx (fara Excel / Python / node) + interogari awk |

## Stack recomandat (de confirmat in sectiunea B din intrebari)
PWA (Vite + React + TypeScript + Tailwind) gazduita gratuit (GitHub Pages sau Cloudflare Pages), Supabase (Postgres +
Auth + Row Level Security + audit prin triggere) ca backend gratuit, Apache ECharts pentru grafice, SheetJS + PapaParse
pentru import. Schema pregatita pentru sincronizare (UUID generate pe client, `updated_at`, `deleted_at`,
`portofel_id` pe fiecare rand); local-first (SQLite + Capacitor) doar ca faza ulterioara, daca se publica in store.
