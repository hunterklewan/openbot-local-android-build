#!/usr/bin/env bash
set -euo pipefail
apk=OpenBot-Runtime-Probe-TEST.apk
pkg=ai.openbot.runtimeprobe
trap 'adb uninstall "$pkg" >/dev/null 2>&1 || true' EXIT
adb install "$apk"
adb shell am start -n "$pkg/.ProbeActivity"
status=""
for i in $(seq 1 100); do
 status="$(adb shell run-as "$pkg" cat files/result.txt 2>/dev/null || true)"
 if [[ "$status" == PASS:* || "$status" == FAIL:* ]]; then break; fi
 sleep 1
done
printf '%s\n' "$status"
[[ "$status" == PASS:* ]]
grep -q '"agentService":"ready"' <<< "$status"
grep -q '"shutdown":"ok"' <<< "$status"
