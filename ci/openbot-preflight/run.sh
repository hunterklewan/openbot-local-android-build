#!/usr/bin/env bash
set -euo pipefail
dir=/data/local/tmp/openbot-preflight-ci
trap 'adb shell rm -rf "$dir" >/dev/null 2>&1 || true' EXIT
adb shell mkdir -p "$dir/probe-root" "$dir/home"
adb push runtime-bun "$dir/bun"
adb push ci/openbot-preflight/probe.ts "$dir/probe.ts"
adb shell chmod 700 "$dir/bun"
adb shell "env HOME=$dir/home TMPDIR=$dir/home OPENBOT_PROBE_ROOT=$dir/probe-root $dir/bun $dir/probe.ts" | tee preflight.log
grep -F '"sqlite":"ok"' preflight.log
grep -F '"mockAcp":"ok"' preflight.log
grep -F '"loopback":"ok"' preflight.log
