#!/bin/bash
set -e

DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" >/dev/null 2>&1 && pwd )"
cd "$DIR"

if [ "${1:-}" = "--prod" ]; then
  export NODE_ENV=production
fi

export PORT="${PORT:-3000}"

run_db_push() {
  local push_output code
  push_output=$(npx prisma db push --skip-generate 2>&1)
  code=$?
  if [ "$code" -eq 0 ]; then
    echo "      Datenbank-Schema ist aktuell."
    return 0
  fi
  if printf '%s' "$push_output" | grep -qi "data loss"; then
    printf '%s\n' "$push_output"
    echo ""
    echo "  ABBRUCH: Schema-Update wuerde veraltete Spalten/Tabellen entfernen."
    echo "  Bitte zuerst Backup sichern (Admin -> Backup) und dann freigeben:"
    echo "    OPENBON_ALLOW_DATA_LOSS=1 $0"
    exit 1
  fi
  printf '%s\n' "$push_output"
  return "$code"
}

APPVER=$(node -p "require('./package.json').version" 2>/dev/null || echo "unbekannt")
echo "========================================================"
echo "  OPENBON KASSENSYSTEM - VERSION v${APPVER}"
echo "========================================================"
echo ""
echo "[1/3] Pruefe und synchronisiere Datenbank-Schema..."
run_db_push

echo "[2/3] Pruefe Sitzungsschluessel..."
node scripts/ensure-secret.js || true

echo ""
echo "[3/3] Starte OpenBon Server auf Port ${PORT}..."
echo "========================================================"
echo "  Lokal im Browser:    http://localhost:${PORT}"
echo "  Tablets / Mobil:     http://[DEINE-IP]:${PORT}"
echo "  Hinweis: Mit \"./start.sh --prod\" im Produktionsmodus starten."
echo "========================================================"
echo ""

exec node server.js
