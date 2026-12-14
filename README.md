# Buget - aplicatie de buget personal / familial

Mini-aplicatie separata care inlocuieste fisierul `chelt.xlsx` tinut manual din
ianuarie 2019. Telefon-first: introducere rapida a cheltuielilor cash, import de extrase de cont cu categorisire,
portofel comun pentru doi membri (drepturi pe sectiuni), imprumuturi pe persoane, depozite, plan lunar vs. platit,
avere in EUR, etichete multiple pe cheltuiala.

## Stare (2026-11-27)
Exista o **prima versiune** in `app/`: o pagina care citeste fisierul xlsx direct in browser si arata analiza lui
(luni, categorii, comercianti, venituri, solduri, verificari). Se deschide cu dublu-click pe `app/index.html`; are si
date demonstrative fictive. Nu are inca baza de date, login sau introducere de cheltuieli: vezi `app/README.md`.
Analiza xlsx-ului (`docs/analiza-chelt.md`), cerintele (`docs/cerinte.md`) si modelul de domeniu v0.1
(`docs/model-domeniu.md`) raman baza pentru pasii urmatori; ce e de decis este in `docs/intrebari-deschise.md`.

## Unde sunt lucrurile
| Cale | Rol |
|---|---|
| `app/` | prima versiune a aplicatiei: analiza datelor incarcate, fara server (`app/README.md`) |
| `docs/agent-instructions.md` | cum se lucreaza in acest repo (reguli, conventii, reluarea unei sesiuni) |
| `docs/cerinte.md` | cerintele consolidate din discutii, numerotate |
| `docs/analiza-chelt.md` | analiza xlsx-ului sursa: structura, conventii, legenda codurilor, raspunsuri |
| `docs/model-domeniu.md` | modelul de domeniu v0.1 (entitati, campuri, maparea xlsx -> model) |
| `docs/intrebari-deschise.md` | ce mai e de decis, fiecare cu propunerea implicita |
| `D:\work\ses\buget\` | in afara repo-ului, nepublicate: jurnalele de sesiune (`sesiune-<yymmddHHMM>.md`) si `prompturi.md` |
| `data/private/` | date personale: xlsx-ul si dump-urile lui. **Ignorat de git, nu se comite niciodata.** |
| `tools/xlsx-dump/` | parser PowerShell pentru xlsx (fara Excel / Python / node) + interogari awk |

## Stack recomandat (de confirmat in sectiunea B din intrebari)
PWA (Vite + React + TypeScript + Tailwind) gazduita gratuit (GitHub Pages sau Cloudflare Pages), Supabase (Postgres +
Auth + Row Level Security + audit prin triggere) ca backend gratuit, Apache ECharts pentru grafice, SheetJS + PapaParse
pentru import. Schema pregatita pentru sincronizare (UUID generate pe client, `updated_at`, `deleted_at`,
`portofel_id` pe fiecare rand); local-first (SQLite + Capacitor) doar ca faza ulterioara, daca se publica in store.
