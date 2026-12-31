#!/usr/bin/env bash
# Runs only on an empty, ephemeral CI emulator. Never use a personal account.
set -euo pipefail
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
image="system-images;android-35;google_apis;x86_64"
sdkmanager --install "$image" > "$RUNNER_TEMP/tv-sdk.log" || { tail "$RUNNER_TEMP/tv-sdk.log"; exit 1; }
echo no | avdmanager create avd --name hvtv --package "$image"
sudo setfacl -m "u:$USER:rw" /dev/kvm
emulator -avd hvtv -no-window -no-snapshot -no-boot-anim -no-audio -gpu swiftshader_indirect -memory 2560 -skin 1280x720 > "$RUNNER_TEMP/tv-avd.log" 2>&1 &
emu=$!
trap 'kill "$emu" 2>/dev/null || true' EXIT
if ! timeout 240 bash -c 'adb wait-for-device; until adb shell getprop sys.boot_completed | grep -q 1; do sleep 2; done'; then
    tail -40 "$RUNNER_TEMP/tv-avd.log"
    exit 1
fi
adb shell wm size 1280x720
adb shell wm density 160
adb shell settings put system accelerometer_rotation 0
adb shell input keyevent 82
adb shell dumpsys webviewupdate | grep -i 'Current WebView' || true
adb install "$1"
for attempt in 1 2; do
    adb logcat -c
    adb shell am start -W -n it.helloview.tv/.TvActivity
    for _ in {1..55}; do
        if adb logcat -d -s HelloViewTV:I | grep -q 'Core ready'; then break; fi
        sleep 1
    done
    adb logcat -d -s HelloViewTV:I AndroidRuntime:E | tail -55
    adb shell input keyevent KEYCODE_DPAD_DOWN
    sleep 3
    adb exec-out screencap -p > "tv-screen-$attempt.png"
    adb logcat -d -s HelloViewTV:I | grep -q 'Core ready'
    adb shell pidof it.helloview.tv
    adb shell am force-stop it.helloview.tv
    echo "Cold launch $attempt passed with real Stremio Core"
done
