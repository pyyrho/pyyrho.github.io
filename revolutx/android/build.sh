#!/usr/bin/env bash
# Build with Android SDK 36, Gradle 8.11.1 and JDK 17 or 21. Keep signing material outside the project.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tool="${BUILD_TOOLS:-${ANDROID_HOME:?}/build-tools/36.0.0}"
out="${1:-$PWD/Revolutx-13.10.apk}"
case "$out" in /*) ;; *) out="$PWD/$out";; esac
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
mkdir -p "$build/assets/studio"
cd "$here/.."
cp -R index.html manifest.webmanifest *.css icon-*.png icon.svg art fonts vendor js "$build/assets/studio/"
# The retired mesh and nucleus animation are only referenced by older versions.
rm -f "$build/assets/studio/art/"{mark.bin,nucleus.webp,nucleus-motion.webp}
rm -f "$build/assets/studio/art/companions/"*-{motion,brasa,granito,nimbo,lume,broto,gota}.webp
cp android/bridge.js "$build/assets/studio/"
if find "$build/assets" \( -type l -o -iname "*.pem" -o -iname "*.jks" -o -iname "*.p12" -o -iname ".env*" -o -iname "*.key" -o -iname "*.sqlite*" -o -name ".git" \) -print -quit | grep -q .; then
  echo "Um arquivo privado ou link simbólico foi incluído no pacote." >&2
  exit 1
fi
# Launch artwork is native. Do not start a second animation in WebView.
sed -i 's/<html lang="pt-BR">/<html lang="pt-BR" data-native-intro>/' "$build/assets/studio/index.html"
# This bootstrap is never served by the web version.
sed -i '/<script type="module" id="rx-entry"/i\    <script src="./bridge.js"></script>' "$build/assets/studio/index.html"
grep -q 'src="./bridge.js"' "$build/assets/studio/index.html"
cp -R android/res "$build/"
mkdir -p "$build/res/drawable-nodpi"
cp icon-512.png "$build/res/drawable-nodpi/mark.png"
# Gradle merges the official Android credential provider manifest and resources.
# The working directory only contains distributable assets and source code.
cp -R android/src android/build.gradle "$build/"
sed 's/ package="app.revolutx.android"//' android/AndroidManifest.xml > "$build/AndroidManifest.xml"
cd "$build"
echo "rootProject.name = 'studio'" > settings.gradle
printf '%s\n' android.useAndroidX=true android.suppressUnsupportedCompileSdk=36 > gradle.properties
gradle --console=plain assembleRelease
cp build/outputs/apk/release/*-unsigned.apk base.apk
"$tool/zipalign" -p -f 4 base.apk aligned.apk
"$tool/apksigner" sign --ks "${RX_KEYSTORE:?}" --ks-key-alias revolutx --ks-pass "file:${RX_PASSWORD_FILE:?}" --out "$out" aligned.apk
"$tool/apksigner" verify --verbose --print-certs "$out"
"$tool/zipalign" -c 4 "$out"
sha256sum "$out"

# Stage only a verified, signed package. The descriptor is the last file
# replaced, so a failed build never advertises an incomplete download.
if [[ "${RX_STAGE_RELEASE:-0}" == 1 ]]; then
  python3 "$here/stage.py" "$out"
fi
