#!/usr/bin/env bash
# Writes the files that let https://gauntlet.cor925.com/j/<code> links open the app instead of the
# browser, into the web build. Fingerprints and the team id come from repository variables, so the
# files only appear once those are known:
#   ANDROID_CERT_SHA256  signing-certificate SHA-256 fingerprints, comma-separated (AB:CD:... form):
#                        the upload key and Play App Signing's key (Play Console > App signing).
#   APPLE_TEAM_ID        the Apple Developer team id (Phase 4).
set -euo pipefail
out="${1:-apps/web/dist}/.well-known"
mkdir -p "$out"

if [ -n "${ANDROID_CERT_SHA256:-}" ]; then
  fps="$(printf '%s' "$ANDROID_CERT_SHA256" | tr -d ' ' | tr ',' '\n' | sed '/^$/d; s/.*/"&"/' | paste -sd, -)"
  cat > "$out/assetlinks.json" <<JSON
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "com.cor925.gauntlet",
      "sha256_cert_fingerprints": [$fps]
    }
  }
]
JSON
  echo "Wrote $out/assetlinks.json"
else
  echo "ANDROID_CERT_SHA256 not set: no assetlinks.json (invite links open in the browser)"
fi

if [ -n "${APPLE_TEAM_ID:-}" ]; then
  cat > "$out/apple-app-site-association" <<JSON
{
  "applinks": {
    "details": [
      {
        "appIDs": ["${APPLE_TEAM_ID}.com.cor925.gauntlet"],
        "components": [{ "/": "/j/*" }]
      }
    ]
  }
}
JSON
  echo "Wrote $out/apple-app-site-association"
fi
