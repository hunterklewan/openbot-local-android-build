#!/usr/bin/env bash
# Usage: build-official-dock.sh <pinned-public-upstream-source> <asset-output-directory>
set -euo pipefail
harness="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
upstream="$(cd -- "$1" && pwd)"
assets="$(realpath -m "$2")"
pin=e848bffcb353eb56b72a88acd79bd9b37378c5ec
[[ "$(git -C "$upstream" rev-parse HEAD)" == "$pin" ]] || { echo "Wrong official source revision" >&2; exit 1; }
[[ -z "$(git -C "$upstream" diff --name-only)" ]] || { echo "Official source has local tracked modifications" >&2; exit 1; }
[[ "$(bun --version)" == "1.4.2" ]] || { echo "Use pinned upstream Bun 1.4.2" >&2; exit 1; }
work="$upstream/.openbot-dock-harness"
mkdir -p "$work"
for file in entry.tsx protocol.ts harness.css vite.config.ts tsconfig.json inline-bundle.mjs; do
  cp "$harness/$file" "$work/$file"
done
(
 cd "$upstream"
 bun install --frozen-lockfile --ignore-scripts
 node node_modules/vite/bin/vite.js build --config "$work/vite.config.ts"
)
node "$work/inline-bundle.mjs" "$work/out" "$assets"
# Preserve public source license/notice next to generated asset; no private source or credentials.
cp "$upstream/LICENSE" "$assets/LICENSE.openbot"
if [[ -f "$upstream/NOTICE" ]]; then cp "$upstream/NOTICE" "$assets/NOTICE.openbot"; fi
printf '%s\n' "$pin" > "$assets/UPSTREAM_COMMIT"
sha256sum "$assets/index.html"
