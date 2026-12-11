#!/usr/bin/env bash
# Signed-in end-to-end tests against the Firebase emulators, with Cor925's real Firestore rules.
#   COR925_RULES=path/to/cor925/firestore.rules scripts/e2e-cloud.sh [playwright args]
# By default the rules are read from a Flexingg/cor925 checkout next to this repository.
set -euo pipefail
cd "$(dirname "$0")/.."
RULES="${COR925_RULES:-../../../cor925/firestore.rules}"
if [ ! -f "$RULES" ]; then
  echo "No Cor925 rules at $RULES. Check out Flexingg/cor925 next to this repository or set COR925_RULES." >&2
  exit 1
fi
DIR="$(mktemp -d)"
trap 'rm -rf "$DIR"' EXIT
cp "$RULES" "$DIR/firestore.rules"
cat > "$DIR/firebase.json" <<'JSON'
{
  "firestore": { "rules": "firestore.rules" },
  "emulators": {
    "auth": { "port": 9099 },
    "firestore": { "port": 8180 },
    "ui": { "enabled": false },
    "singleProjectMode": true
  }
}
JSON
VITE_COR925_EMULATORS=1 pnpm vite build --outDir dist-emu >/dev/null
FIREBASE="${FIREBASE_BIN:-npx -y firebase-tools@14}"
$FIREBASE emulators:exec --config "$DIR/firebase.json" --project demo-cor925 --only auth,firestore \
  "pnpm exec playwright test -c playwright.cloud.config.ts $*"
