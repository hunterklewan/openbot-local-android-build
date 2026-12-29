#!/usr/bin/env bash
set -euo pipefail
dir=/data/local/tmp/openbot-agentservice-ci
trap 'adb shell rm -rf "$dir" >/dev/null 2>&1 || true' EXIT
adb shell mkdir -p "$dir/probe-root" "$dir/home" "$dir/payload"
adb push runtime-bun "$dir/bun"
adb push payload/. "$dir/payload/"
adb push ci/agentservice/check.ts "$dir/check.ts"
adb shell chmod 700 "$dir/bun"
adb shell "env HOME=$dir/home TMPDIR=$dir/home OPENBOT_PROBE_ROOT=$dir/probe-root $dir/bun $dir/check.ts $dir/payload/agentservice.js" | tee agentservice.log
grep -F '"agentService":"ready"' agentservice.log
grep -F '"emptyRoster":"ok"' agentservice.log
grep -F '"shutdown":"ok"' agentservice.log
