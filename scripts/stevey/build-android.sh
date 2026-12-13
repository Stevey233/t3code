#!/usr/bin/env bash
# Builds a signed, self-contained release APK of apps/mobile on this machine, without EAS.
# Usage: scripts/stevey/build-android.sh
# Environment overrides:
#   APP_VARIANT     preview (default), production or development. See STEVEY.md before changing it.
#   ANDROID_ABIS    comma list, default arm64-v8a,x86_64 (phones and the x86_64 emulator).
#   JAVA_HOME_ANDROID  JDK for Gradle, default /usr/lib/jvm/java-21-openjdk (not JAVA_HOME, which may be 27).
#   ANDROID_HOME    default ~/Android/Sdk.
#   T3_ANDROID_KEY_DIR  default ~/.config/t3code-android. Holds the signing keystore.
# The last line of output is the APK path.
set -euo pipefail

repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
mobile=$repo/apps/mobile
android=$mobile/android

export APP_VARIANT=${APP_VARIANT:-preview}
export JAVA_HOME=${JAVA_HOME_ANDROID:-/usr/lib/jvm/java-21-openjdk}
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Android/Sdk}
export ANDROID_SDK_ROOT=$ANDROID_HOME
export PATH=$JAVA_HOME/bin:$mobile/node_modules/.bin:$repo/node_modules/.bin:$PATH
# An upstream OTA update must never replace this fork's bundled JavaScript.
export T3CODE_MOBILE_UPDATES_ENABLED=0
export EXPO_NO_GIT_STATUS=1
export NODE_ENV=production
export NODE_OPTIONS=${NODE_OPTIONS:---max-old-space-size=4096}
abis=${ANDROID_ABIS:-arm64-v8a,x86_64}
key_dir=${T3_ANDROID_KEY_DIR:-$HOME/.config/t3code-android}
keystore=$key_dir/release.p12
password_file=$key_dir/keystore-password
key_alias=t3code

log() { printf '[build-android] %s\n' "$*" >&2; }
die() {
  log "error: $*"
  exit 1
}

[[ -x $JAVA_HOME/bin/java ]] || die "no JDK at $JAVA_HOME (install jdk21-openjdk or set JAVA_HOME_ANDROID)"
[[ -d $ANDROID_HOME/platforms ]] || die "no Android SDK at $ANDROID_HOME"
build_tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)
[[ -x $build_tools/apksigner ]] || die "no apksigner in $ANDROID_HOME/build-tools"
if git -C "$repo" ls-files --error-unmatch apps/mobile/android >/dev/null 2>&1; then
  die "apps/mobile/android has tracked files; prebuild --clean would overwrite them"
fi

if [[ ! -f $keystore ]]; then
  log "creating signing keystore $keystore"
  mkdir -p "$key_dir"
  chmod 700 "$key_dir"
  (umask 077 && openssl rand -base64 32 | tr -d '\n' >"$password_file")
  keytool -genkeypair -noprompt -storetype PKCS12 -keystore "$keystore" \
    -storepass:file "$password_file" -alias "$key_alias" -keyalg RSA -keysize 4096 \
    -validity 36500 -dname "CN=T3 Code local build"
  chmod 600 "$keystore" "$password_file"
fi

start=$(date +%s)
log "variant=$APP_VARIANT abis=$abis java=$JAVA_HOME"

(cd "$repo" && pnpm install --frozen-lockfile)

# prebuild --clean deletes android/; keep the input-tracked Gradle and CMake caches across it.
# A run that failed after the move leaves its caches in $saved; reuse them when android/ has none.
saved=$mobile/.android-cache
caches=(.gradle app/.cxx)
for cache in "${caches[@]}"; do
  if [[ -d $android/$cache ]]; then
    rm -rf "${saved:?}/$cache"
    mkdir -p "$(dirname "$saved/$cache")"
    mv "$android/$cache" "$saved/$cache"
  fi
done
(cd "$mobile" && expo prebuild --clean --platform android --no-install)
for cache in "${caches[@]}"; do
  if [[ -d $saved/$cache && ! -e $android/$cache ]]; then
    mkdir -p "$(dirname "$android/$cache")"
    mv "$saved/$cache" "$android/$cache"
  fi
done
rm -rf "$saved"

# Metro defaults to 17 workers on 32 CPU threads, all inside one Node process, and NODE_OPTIONS caps each
# thread's heap separately. A cold bundle peaked at 12.1 GiB with 17 workers and 4.8 GiB with 8, 5 s slower.
sed -i 's|^\( *\)// extraPackagerArgs = \[\]$|\1extraPackagerArgs = ["--max-workers", "8"]|' "$android/app/build.gradle"
grep -q '^ *extraPackagerArgs = ' "$android/app/build.gradle" || die "build.gradle no longer has the extraPackagerArgs line"

# Lint vital is skipped as in eas.json's production profile. Memory is capped for shared machines.
(cd "$android" && ./gradlew app:assembleRelease \
  --no-daemon --max-workers=8 \
  "-Dorg.gradle.jvmargs=-Xmx4g -XX:MaxMetaspaceSize=1024m" \
  "-Pkotlin.daemon.jvmargs=-Xmx3g" \
  "-PreactNativeArchitectures=$abis" \
  -x lintVitalAnalyzeRelease -x lintVitalRelease)

unsigned=$android/app/build/outputs/apk/release/app-release.apk
[[ -f $unsigned ]] || die "Gradle finished without $unsigned"
version=$(cd "$mobile" && expo config --json --type public | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).version))')
sha=$(git -C "$repo" rev-parse --short HEAD)
out_dir=$repo/release/android
mkdir -p "$out_dir"
apk=$out_dir/t3code-$APP_VARIANT-$version-$sha.apk

# Gradle signs release with the template's debug key; replace that with the local key.
"$build_tools/apksigner" sign --ks "$keystore" --ks-pass "file:$password_file" \
  --ks-key-alias "$key_alias" --out "$apk" "$unsigned"
"$build_tools/apksigner" verify "$apk"
# Each APK is over 100 MB; keep only the newest one per variant.
find "$out_dir" -maxdepth 1 -name "t3code-$APP_VARIANT-*.apk" ! -path "$apk" -delete
rm -f "$apk.idsig"

log "built in $(($(date +%s) - start)) s"
echo "$apk"
