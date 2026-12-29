#!/usr/bin/env bash
set -euo pipefail

KEYSTORE_SRC="${1:-}"
if [[ -z "${KEYSTORE_SRC}" || ! -f "${KEYSTORE_SRC}" ]]; then
  echo "Usage: ./scripts/build-android-release.sh /path/to/totos-release.jks"
  exit 1
fi

: "${TOTOS_KEYSTORE_PASSWORD:?Missing TOTOS_KEYSTORE_PASSWORD}"
: "${TOTOS_KEY_ALIAS:?Missing TOTOS_KEY_ALIAS}"
: "${TOTOS_KEY_PASSWORD:?Missing TOTOS_KEY_PASSWORD}"

cp "${KEYSTORE_SRC}" android-app/app/totos-release.jks
chmod 600 android-app/app/totos-release.jks

SHA256=$(keytool -list -v -keystore android-app/app/totos-release.jks -alias "${TOTOS_KEY_ALIAS}" -storepass:env TOTOS_KEYSTORE_PASSWORD \
  | awk -F': ' '/SHA256:/ {gsub(/^[ \t]+|[ \t]+$/, "", $2); print $2; exit}')

if [[ -n "${SHA256}" ]]; then
  cat > public/.well-known/assetlinks.json <<EOF
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "com.totosgroup.app",
      "sha256_cert_fingerprints": ["${SHA256}"]
    }
  }
]
EOF
  echo "Updated public/.well-known/assetlinks.json with SHA-256 fingerprint."
fi

if [[ -n "${GRADLE_INIT_SCRIPT:-}" ]]; then
  ANDROID_HOME=/opt/android-sdk gradle -p android-app -I "${GRADLE_INIT_SCRIPT}" assembleRelease
else
  ANDROID_HOME=/opt/android-sdk gradle -p android-app assembleRelease
fi
APK_PATH="android-app/app/build/outputs/apk/release/app-release.apk"
/opt/android-sdk/build-tools/35.0.0/apksigner verify --print-certs "${APK_PATH}"
echo "Signed Release APK ready: ${APK_PATH}"
