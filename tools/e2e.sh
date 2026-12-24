#!/usr/bin/env bash
# Test cap-coada pe baza de date reala, cu contul de test (Git Bash, Windows, Edge fara interfata).
# Datele contului stau in data/private/test-account.txt (ignorat de git), pe doua randuri:
#   randul 1 = e-mailul contului de test
#   randul 2 = parola
# Contul se creeaza in Supabase: Authentication -> Users -> Add user -> Create new user (Auto Confirm User bifat).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FILE="$ROOT/data/private/test-account.txt"
[ -f "$FILE" ] || { echo "Lipseste $FILE (randul 1 = e-mail, randul 2 = parola)"; exit 1; }
EMAIL="$(sed -n '1p' "$FILE" | tr -d '\r\n ')"
PASS="$(sed -n '2p' "$FILE" | tr -d '\r\n')"
[ -n "$EMAIL" ] && [ -n "$PASS" ] || { echo "Fisierul trebuie sa aiba e-mailul pe randul 1 si parola pe randul 2."; exit 1; }
enc() { printf '%s' "$1" | od -An -tx1 | tr -d ' \n' | sed 's/../%&/g'; }
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
PROFILE="$(cygpath -w "${TMPDIR:-/tmp}/buget-e2e-edge")"
URL="file:///$(cygpath -m "$ROOT")/app/dev/e2e.html?email=$(enc "$EMAIL")&password=$(enc "$PASS")"
# Optional, al doilea cont (acelasi format), pentru primirea invitatiei in portofel: data/private/test-account-2.txt
FILE2="$ROOT/data/private/test-account-2.txt"
if [ -f "$FILE2" ]; then
  EMAIL2="$(sed -n '1p' "$FILE2" | tr -d '\r\n ')"
  PASS2="$(sed -n '2p' "$FILE2" | tr -d '\r\n')"
  [ -n "$EMAIL2" ] && [ -n "$PASS2" ] && URL="$URL&email2=$(enc "$EMAIL2")&password2=$(enc "$PASS2")"
fi
"$EDGE" --headless=new --disable-gpu --no-first-run --user-data-dir="$PROFILE" --allow-file-access-from-files \
  --timeout=200000 --virtual-time-budget=200000 --dump-dom "$URL" 2>/dev/null |
  sed -n '/<pre/,/<\/pre>/p' | sed -e 's/<[^>]*>//g' -e 's/&gt;/>/g' -e 's/&lt;/</g' -e 's/&amp;/\&/g'
