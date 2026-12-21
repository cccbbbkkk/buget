#!/usr/bin/env bash
# Ruleaza autotestul aplicatiei in Edge fara interfata (Git Bash, Windows).
#   tools/selftest.sh                                   -> doar formule + date demonstrative
#   tools/selftest.sh data/private/chelt-2025-10.xlsx   -> si pe un fisier real (afiseaza numaratori, nu sume)
#   tools/selftest.sh [foaie.xlsx] --extras data/private/raiffeisen/*.xlsx
#                                                       -> si pe extrase de cont reale (numaratori, nu sume)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
PROFILE="$(cygpath -w "${TMPDIR:-/tmp}/buget-selftest-edge")"
URL="file:///$(cygpath -m "$ROOT")/app/dev/selftest.html"
SHEET="" EXTRAS=""
while [ $# -gt 0 ]; do
  case "$1" in
    --extras) shift; while [ $# -gt 0 ]; do EXTRAS="$EXTRAS${EXTRAS:+,}../../${1// /%20}"; shift; done ;;
    *) SHEET="$1"; shift ;;
  esac
done
Q=""
if [ -n "$SHEET" ]; then Q="f=../../$SHEET"; fi
if [ -n "$EXTRAS" ]; then Q="$Q${Q:+&}extras=$EXTRAS"; fi
if [ -n "$Q" ]; then URL="$URL?$Q"; fi
"$EDGE" --headless=new --disable-gpu --no-first-run --user-data-dir="$PROFILE" --allow-file-access-from-files \
  --virtual-time-budget=60000 --dump-dom "$URL" 2>/dev/null < /dev/null |
  sed -n '/<pre/,/<\/pre>/p' | sed -e 's/<[^>]*>//g' -e 's/&gt;/>/g' -e 's/&lt;/</g' -e 's/&amp;/\&/g'
