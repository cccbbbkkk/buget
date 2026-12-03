#!/usr/bin/env bash
# Ruleaza autotestul aplicatiei in Edge fara interfata (Git Bash, Windows).
#   tools/selftest.sh                                   -> doar formule + date demonstrative
#   tools/selftest.sh data/private/chelt-2025-10.xlsx   -> si pe un fisier real (afiseaza numaratori, nu sume)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
PROFILE="$(cygpath -w "${TMPDIR:-/tmp}/buget-selftest-edge")"
URL="file:///$(cygpath -m "$ROOT")/app/dev/selftest.html"
if [ "${1:-}" != "" ]; then URL="$URL?f=../../$1"; fi
"$EDGE" --headless=new --disable-gpu --no-first-run --user-data-dir="$PROFILE" --allow-file-access-from-files \
  --virtual-time-budget=20000 --dump-dom "$URL" 2>/dev/null |
  sed -n '/<pre/,/<\/pre>/p' | sed -e 's/<[^>]*>//g' -e 's/&gt;/>/g' -e 's/&lt;/</g' -e 's/&amp;/\&/g'
