# Stevey's build

This private repository is `pingdotgg/t3code` with Stevey's changes on the `stevey` branch. `main` mirrors upstream `main`. The remotes are `origin` (this repository) and `upstream` (pushes to it are disabled).

`stevey` starts from an upstream nightly tag. `git describe --tags --match 'v*-nightly.*' --abbrev=0 stevey` prints which one. The following commits apply in order.

- Keep the local build settings, Android packaging script, agent instructions and server scheduling priority.
- Add a Linux tray, close to tray and `--hidden` startup.
- Name the installed app T3 Code and keep the dev label on development builds.
- Keep sudo working after a Linux self-restart. #35441
- Start with a locked Linux keyring. #35065
- Handle SIGTERM during Linux shutdown. #38620
- Support Ctrl+Space shortcuts on Wayland. #38692
- Respect disabled Hyprland animations during capture. #35978
- Find the Linux keyring key when importing Microsoft Edge cookies.
- Release device sessions and pending opens on settlement. #32524
- Let a parent stop or interrupt its children even when their modes differ. #40209
- Finish a Claude turn when the last unread steer fails or Claude drops it. #39444
- Mark typed Claude prompts as human input. #40107
- Keep an agent running when one of its tools is OOM-killed.
- Run the device hub, its emulators and the agent daemon in their own scopes.
- Remind agents to release devices when they finish.
- Let Claude ask questions without stopping its turn.
- Chart usage limits across the current cycle.
- Suspend the notification audio context while no alert plays.
- Open chat links to local HTML files in the default browser.
- Translate the fork's own text into Chinese.
- Preserve the sender on agent commands and in handoff history.
- Open a thread in its own window from a `t3code://threads/<environment>/<thread>?popout=1` link and leave the main window alone.
- Record the active patches and checks in this file.

## Keep patches easy to rebase

Every nightly update replays these commits onto new upstream code. Checked on 2026-12-17 against ten older nightlies, the files that conflicted most were upstream tests the fork edits, shared lists such as `t3McpToolPresentation.ts`, and upstream functions the fork changes from inside. Rework alone removed about 15% of those conflicts, so also ask whether a patch is still worth carrying. When you add or rework a patch:

- **Put fork code in its own file.** The upstream file gets an import and a one-line call, as `UsageLimitsPooled.tsx` does with `LimitCycleChart.tsx`.
- **Leave upstream lines as they are.** Insert next to them. An extra indent level, a moved block, a renamed variable or a reworded comment makes git treat the whole block as changed. If the formatter reindents a function, change the hook so that it stops.
- **Prefer an optional parameter or field** whose absence keeps upstream's behavior. A second copy of an upstream function goes stale without a conflict.
- **Put fork tests in new `it` blocks or files.** Change an upstream test only where the fork changes the behavior it asserts, and only those lines.
- **Carry only what this build runs.** Leave out upstream user docs, evals and the updater. When you carry an upstream pull request, drop those parts of it too.
- **Keep one feature per commit, and fold fixes into it** with `git commit --fixup` and `git rebase --autosquash`. Then a feature that upstream ships can be dropped by dropping one commit.
- **Drop the patch when upstream covers it.** Check this at each conflict before you resolve it. Record the drop under "Patch maintenance".

Before committing, run `git diff <upstream tag> -- <file>` on each upstream file you touched. Explain every `-` line by the behavior change, or restore it. If a patch conflicts in two updates, rework it by these rules instead of resolving it a third time.

## Patch maintenance

The original stack is on `stevey-backup-20261214`. The second cleanup starts from `stevey-backup-20261214-pre-trim`. The fork now uses upstream ACP and Antigravity, usage reporting and Claude steering during compaction (#50129). Nightly 6171 includes Claude command backgrounding (#54965), so the fork uses the upstream implementation.

Dropped 2026-12-17: the usage cache throttling. Nightly 6329 includes #56751, which saves only the changed transcripts instead of the whole scan cache.

Reworked 2026-12-17: every patch was reduced to small insertions. The stack before that is on the local branch `stevey-backup-20261217-pre-patch-review`. #35441 no longer includes its updater changes, and the async question commit no longer includes docs or evals.

Home routing, watches, held delivery and the composer statistics chip are gone. Existing Home threads and messages stay in the database. The fork no longer hides their internal reports.

## Build, check and install

`~/project/t3/t3-mods/bin/t3-build --update` rebases `stevey` onto the newest nightly tag, runs the checks below, builds, runs the launch test and installs the build for the launcher. Its README gives the exit codes. When the rebase stops on a conflict, resolve it here commit by commit, run `git rebase --continue`, then `bin/t3-build` without `--update`.

## Check by hand

```sh
export TZ=UTC LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
effect-tsgo vp check $(git ls-files | cut -d/ -f1 | sort -u)
(cd packages/contracts && npx vp test run src/orchestrationV2.test.ts)
(cd packages/provider-core && npx vp test run src/server/orchestrationInstructions.test.ts)
(cd packages/shared && npx vp test run src/toolOutput.test.ts src/usageLimits.test.ts)
(cd apps/server && npx vp test run src/mcp src/usage src/device src/process/agentScope.test.ts \
  src/provider/AgentContextBudget.test.ts \
  src/orchestration-v2/Adapters/ClaudeAdapter.test.ts \
  stories/SteeringAndStop.story.ts \
  src/orchestration-v2/ProjectionStore.test.ts \
  src/orchestration-v2/runtimeLayer.test.ts \
  src/orchestration-v2/ThreadSettlementService.test.ts)
(cd apps/desktop && npx vp test run)
(cd apps/web && npx vp test run --project unit src/components/chat src/threadNotifications.test.ts \
  src/components/usage/limitCycle.logic.test.ts src/i18n/initializeI18n.test.ts src/keybindings.test.ts)
```

The static check uses `effect-tsgo` from `node_modules/.bin` and skips ignored directories. The usage banner tests assume UTC and an English locale. Keep these commands in sync with `t3-mods/bin/t3-build`. Run the browser tests separately with Playwright.

The pre-commit hook runs `vp fmt`, `vp lint` and knip. Knip rejects an export nothing imports. The lint rule `t3code/no-global-process-runtime` rejects `process.platform` and `os.platform()`. Take the platform from `HostProcess.Platform`.

## Build by hand

```sh
T3CODE_GLIBC_BUILD_CEILING=$(getconf GNU_LIBC_VERSION | cut -d' ' -f2) PATH=$PWD/node_modules/.bin:$PATH \
  vp run dist:desktop:artifact --platform linux --target dir --arch x64 --build-version <tag without the v> --verbose
env -u WAYLAND_DISPLAY -u HYPRLAND_INSTANCE_SIGNATURE XDG_SESSION_TYPE=x11 ELECTRON_OZONE_PLATFORM_HINT=x11 \
  xvfb-run -a -s "-screen 0 1920x1080x24 -extension GLX" \
  node scripts/smoke-desktop-app.ts --executable "$PWD/release/linux-unpacked/t3code"
```

Upstream's packaging refuses native modules that need a newer glibc than its Ubuntu 24.04 release builders (2.39), and `node-pty` built on this PC needs 2.42. `T3CODE_GLIBC_BUILD_CEILING` raises that ceiling to this PC's glibc, which is fine because the build only runs here; `bin/t3-build` sets it the same way.

The app lands in `release/linux-unpacked/`. The launch test uses a throwaway T3 home and does not touch `~/.t3`. Without the Ozone and session overrides, Electron tries Wayland under Xvfb and exits.

Measured 2026-11-10: `pnpm install` 67 s, a cold build 166 s (mostly the Rust helpers), `bin/t3-build` with warm caches 68 s.

A `dir` build has no `app-update.yml` and no AppImage, so the updater turns itself off.

## Android

`scripts/stevey/build-android.sh` builds a signed release APK of `apps/mobile` on this PC without EAS or any login. The APK carries its JavaScript bundle, so it runs without Metro. Run it from the repository root:

```sh
scripts/stevey/build-android.sh
```

The last line of output is the APK path, `release/android/t3code-<variant>-<version>-<short sha>.apk`. `release/` and the generated `apps/mobile/android/` are gitignored. The script runs `pnpm install --frozen-lockfile`, `expo prebuild --clean --platform android`, then `./gradlew app:assembleRelease`, and re-signs the result with the local key.

Prerequisites are JDK 21 at `/usr/lib/jvm/java-21-openjdk` and the Android SDK at `~/Android/Sdk` with platform `android-37`. The system default JDK 27 was not tried with Gradle 9.4.1; the script sets `JAVA_HOME` to JDK 21 itself (override with `JAVA_HOME_ANDROID`). AGP installs a missing NDK on its own because the SDK licenses are accepted; the first build installed NDK `27.1.12297006`.

Environment overrides: `APP_VARIANT` (default `preview`), `ANDROID_ABIS` (default `arm64-v8a,x86_64`, which covers phones and this PC's x86_64 emulator; `arm64-v8a` alone gives a smaller phone-only APK), `JAVA_HOME_ANDROID`, `ANDROID_HOME` and `T3_ANDROID_KEY_DIR`.

### Variant and application id

The default `preview` variant gives application id `com.t3tools.t3code.preview`, the name "T3 Code Preview", the nightly icon and the `t3code-preview://` scheme. It installs next to the Google Play app (`com.t3tools.t3code`) with its own data. Upstream also distributes preview builds internally through EAS; one of those would clash with this APK's signature and must be uninstalled first.

Sign-in and links depend on things this build cannot change:

- Clerk's native Android sign-in returns to `clerk://com.t3tools.t3code.preview.callback`. Upstream's `docs/operations/connect-setup.md` lists that callback for the preview variant, but whether the maintainers' Clerk instance allows it is checked only on a device. If sign-in fails with "redirect url ... does not match", only that Clerk instance's administrator can fix it.
- `https://app.t3.codes/threads/...` links use Android App Links verification, which checks the signing certificate against `app.t3.codes/.well-known/assetlinks.json`. That file lists upstream's certificates, so these links open in the browser. Android 12+ lets you add the link manually under the app's "Open by default" settings.
- Anything else Google ties to the signing certificate (passkeys for `clerk.t3.codes`, Google sign-in with an Android client id) is unverified for the same reason.
- Push notifications need a Firebase `google-services.json` through `T3CODE_ANDROID_GOOGLE_SERVICES_FILE` (see `docs/operations/android-notifications.md`). This build has none.

`APP_VARIANT=production` would give the Play app's id and its Clerk callback, but Android refuses to install it over the Play app because the signatures differ, and uninstalling the Play app deletes its data. `development` builds a dev client that needs Metro.

The script sets `T3CODE_MOBILE_UPDATES_ENABLED=0`, so the APK never downloads upstream's Expo OTA updates over this fork's JavaScript. The Clerk publishable key, JWT template and relay URL come from the root `.env` through `app.config.ts` and land in the APK's `assets/app.config`. The version is `2.2.0` (`T3CODE_MOBILE_VERSION` overrides it) and `versionCode` is always 1, so a newer APK installs over an older one with `adb install -r`.

### Signing

The first run creates `~/.config/t3code-android/release.p12` (PKCS12, alias `t3code`, RSA 4096, valid 100 years) and its random password in `~/.config/t3code-android/keystore-password`. The directory is mode 700 and both files mode 600. Neither is in the repository. Back them up: an APK signed with a different key cannot update the installed app, so losing the key means uninstalling, which deletes the app's data. Certificate SHA-256: `6a:a3:e2:77:47:89:c2:98:6e:21:af:09:a0:3a:63:f7:72:91:e2:b6:06:ad:b3:b7:55:8e:4d:52:b7:bf:f3:80`.

### Checking an APK without a device

```sh
bt=~/Android/Sdk/build-tools/37.0.0
$bt/aapt2 dump badging <apk> | grep -E '^package|native-code'
JAVA_HOME=/usr/lib/jvm/java-21-openjdk $bt/apksigner verify --print-certs <apk>
```

### Time and memory

Measured 2026-11-10 at `a245cb757a`: with the generated `android/` folder deleted but `~/.gradle` already populated, a build took 228 s (Gradle 3 min 43 s). A repeat build with nothing changed took 194 s; Metro bundling, R8 and the regenerated project still run. The very first build also downloads Gradle 9.4.1, the Maven dependencies and the NDK. The APK is 157 MB with two ABIs.

Gradle runs with `--no-daemon`, `--max-workers=8`, a 4 GiB Gradle heap and a 3 GiB Kotlin daemon heap, because this PC's agents share T3's agent slice limits: `MemoryHigh` at RAM minus 6 GiB and `MemoryMax` at RAM minus 4 GiB (about 25 and 27 GiB here), plus a 16 GiB swap cap from `t3-mods`. Don't run it next to another heavy build.

### Known problems

- `prebuild --clean` deletes `apps/mobile/android/` on every run. The script moves `android/.gradle` and `android/app/.cxx` to `apps/mobile/.android-cache/` (gitignored) and back so CMake and Gradle keep their caches. A run that fails between the two moves leaves the caches there, and the next run moves them back. Edits to `apps/mobile/android/` are lost; native changes go into `app.config.ts` or `apps/mobile/plugins/`.
- Gradle prints many Kotlin deprecation warnings and a Gradle 10 deprecation notice. They don't fail the build.
- Checked 2026-11-10: `adb install -r` of the preview APK on Stevey's Android 16 phone succeeded. Launch, sign-in and pairing on a device are not tested yet. Use T3's device tools for that.
