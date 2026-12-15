# Buget - aplicatie de buget personal / familial

Mini-aplicatie separata care inlocuieste fisierul `chelt.xlsx` tinut manual din
ianuarie 2019. Telefon-first: introducere rapida a cheltuielilor cash, import de extrase de cont cu categorisire,
portofel comun pentru doi membri (drepturi pe sectiuni), imprumuturi pe persoane, depozite, plan lunar vs. platit,
avere in EUR, etichete multiple pe cheltuiala.

## Stare (2026-11-27)
Exista o **prima versiune** in `app/`: o pagina care citeste fisierul xlsx direct in browser si arata analiza lui
(luni, categorii, comercianti, venituri, solduri, verificari). Se deschide cu dublu-click pe `app/index.html`; are si
date demonstrative fictive. Nu are inca baza de date, login sau introducere de cheltuieli: vezi `app/README.md`.
Analiza xlsx-ului, cerintele, modelul de domeniu si deciziile sunt documente de lucru private, in afara acestui repo
(vezi mai jos).

## Unde sunt lucrurile
| Cale | Rol |
|---|---|
| `app/` | aplicatia: analiza foii xlsx si portofelul pe Supabase (`app/README.md`) |
| `docs/agent-instructions.md` | cum se lucreaza in acest repo (reguli, conventii, reluarea unei sesiuni) |
| `supabase/migrations/` | schema bazei si regulile de acces, cate un fisier numerotat |
| `D:\work\ses\buget\` | in repo-ul **privat** `D:\work\ses\`, separat, nepublicat: jurnalele de sesiune, `prompturi.md` si, in `work\`, documentele de lucru (decizii, cerinte, analiza xlsx-ului, modelul de domeniu) |
| `data/private/` | date personale: xlsx-ul si dump-urile lui. **Ignorat de git, nu se comite niciodata.** |
| `tools/xlsx-dump/` | parser PowerShell pentru xlsx (fara Excel / Python / node) + interogari awk |

## Stack recomandat (de confirmat in sectiunea B din intrebari)
PWA (Vite + React + TypeScript + Tailwind) gazduita gratuit (GitHub Pages sau Cloudflare Pages), Supabase (Postgres +
Auth + Row Level Security + audit prin triggere) ca backend gratuit, Apache ECharts pentru grafice, SheetJS + PapaParse
pentru import. Schema pregatita pentru sincronizare (UUID generate pe client, `updated_at`, `deleted_at`,
`portofel_id` pe fiecare rand); local-first (SQLite + Capacitor) doar ca faza ulterioara, daca se publica in store.
