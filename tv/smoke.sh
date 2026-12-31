#!/usr/bin/env bash
# Runs only on an empty, ephemeral CI emulator. Never use a personal account.
set -euo pipefail
manager=$(find "$ANDROID_HOME/cmdline-tools" -type f -name sdkmanager | sort -V | tail -1)
export PATH="$(dirname "$manager"):$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
command -v sdkmanager
command -v avdmanager
image="system-images;android-35;google_apis;x86_64"
sdkmanager --install "emulator" "$image" > "$RUNNER_TEMP/tv-sdk.log" || { tail "$RUNNER_TEMP/tv-sdk.log"; exit 1; }
export ANDROID_AVD_HOME="$RUNNER_TEMP/avds"
mkdir -p "$ANDROID_AVD_HOME"
avdmanager create avd --force --name hvtv --device pixel --package "$image" --path "$ANDROID_AVD_HOME/hvtv.avd" <<< no
test -s "$ANDROID_AVD_HOME/hvtv.avd/config.ini"
# Some command-line tools write the index in their own preferences directory.
if [[ ! -s "$ANDROID_AVD_HOME/hvtv.ini" ]]; then
    printf 'avd.ini.encoding=UTF-8\npath=%s/hvtv.avd\ntarget=android-35\n' "$ANDROID_AVD_HOME" > "$ANDROID_AVD_HOME/hvtv.ini"
fi
emulator -list-avds | grep -Fx hvtv
if [[ ! -w /dev/kvm ]]; then sudo chown "$USER" /dev/kvm; fi
# The hosted machine has no GPU. Avoid the deprecated indirect graphics path
# and Vulkan when the WebView presents H.264 frames to the emulator.
emulator -avd hvtv -no-window -no-snapshot -no-boot-anim -no-audio -gpu software -feature -Vulkan -cores 2 -memory 3072 -skin 1280x720 > "$RUNNER_TEMP/tv-avd.log" 2>&1 &
emu=$!
trap 'kill "$emu" 2>/dev/null || true' EXIT
booted=0
for _ in {1..120}; do
    if ! kill -0 "$emu" 2>/dev/null; then break; fi
    if adb shell getprop sys.boot_completed 2>/dev/null | grep -q 1; then booted=1; break; fi
    sleep 2
done
if [[ "$booted" != 1 ]]; then
    tail -40 "$RUNNER_TEMP/tv-avd.log"
    exit 1
fi
adb shell wm size 1280x720
adb shell wm density 160
adb shell svc power stayon true
adb shell settings put system screen_off_timeout 1800000
adb shell settings put system accelerometer_rotation 0
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
adb shell input keyevent 82
adb shell dumpsys webviewupdate | grep -i 'Current WebView' || true
# The CI debug certificate is disposable. Sign an exact copy of the release
# output for two cold starts; instrumentation runs separately on the debug app.
signer=$(find "$ANDROID_HOME/build-tools" -type f -name apksigner | sort -V | tail -1)
keystore="$RUNNER_TEMP/emulator-only.p12"
keytool -genkeypair -alias emulator -keyalg RSA -keysize 2048 -validity 1 \
    -dname "CN=Disposable emulator" -storetype PKCS12 -keystore "$keystore" -storepass android
"$signer" sign --ks "$keystore" --ks-pass pass:android --key-pass pass:android --out smoke-release.apk HelloView-TV-unsigned.apk
adb install --no-incremental smoke-release.apk
checkResponsive() {
    adb logcat -d -b events -s am_anr:I am_crash:I > "$RUNNER_TEMP/system-events.log"
    if grep -F 'it.helloview.tv' "$RUNNER_TEMP/system-events.log"; then
        echo "HelloView failed Android responsiveness checks"
        return 1
    fi
}
for attempt in 1 2; do
    adb logcat -c
    adb logcat -b events -c
    adb shell am start -W -n it.helloview.tv/.TvActivity
    for _ in {1..55}; do
        if adb logcat -d -s HelloViewTV:I | grep -q 'Core ready'; then break; fi
        sleep 1
    done
    adb logcat -d -s HelloViewTV:I AndroidRuntime:E | tail -55
    sleep 2
    # Keep pairing codes out of screenshots. The instrumented run tests OK separately.
    adb shell input keyevent KEYCODE_DPAD_LEFT
    adb shell input keyevent KEYCODE_DPAD_DOWN
    adb shell input keyevent 111 # Dismiss keyboard, if shown.
    sleep 3
    adb exec-out screencap -p > "tv-screen-$attempt.png"
    checkResponsive
    adb logcat -d -s HelloViewTV:I > "$RUNNER_TEMP/startup.log"
    grep -q 'Core ready' "$RUNNER_TEMP/startup.log"
    if grep -Eq 'Script type error|Script syntax error|Startup failure|Policy denied' "$RUNNER_TEMP/startup.log"; then
        echo "Unexpected startup error on launch $attempt"
        exit 1
    fi
    adb shell pidof it.helloview.tv
    adb shell am force-stop it.helloview.tv
    echo "Cold launch $attempt passed with real Stremio Core"
done
# Clear the test installation before switching to Gradle's separate debug key.
adb uninstall it.helloview.tv
adb install --no-incremental -t "$1"
adb install --no-incremental -t "$2"
# Keep each case in its own instrumentation process. A failure on one external
# source cannot obscure the result of the other one.
failed=0
for test in remoteAndWorker liveMovie liveEpisode; do
    echo "Testing $test"
    adb logcat -c
    adb logcat -b events -c
    adb logcat -s TVTest:I HelloViewTV:E AndroidRuntime:E > "$RUNNER_TEMP/live.log" &
    logger=$!
    result=0
    timeout 240 adb shell am instrument -w -e class "it.helloview.tv.AndroidTvTest#$test" \
        it.helloview.tv.test/androidx.test.runner.AndroidJUnitRunner | tee "$RUNNER_TEMP/it.log" || result=$?
    kill "$logger" 2>/dev/null || true
    tail -60 "$RUNNER_TEMP/live.log"
    if [[ "$result" != 0 ]] || ! grep -Eq 'OK \(1 tests?\)' "$RUNNER_TEMP/it.log"; then
        echo "$test failed (adb exit $result)"
        failed=1
        if ! kill -0 "$emu" 2>/dev/null; then
            echo 'Emulator exited unexpectedly'
            tail -10 "$RUNNER_TEMP/tv-avd.log"
            exit 1
        fi
        if ! timeout 15 adb get-state; then
            tail -15 "$RUNNER_TEMP/tv-avd.log"
            free -m
            ps -p "$emu" -o pid,pcpu,rss,state,comm
            exit 1
        fi
    fi
    checkResponsive
done
exit "$failed"
