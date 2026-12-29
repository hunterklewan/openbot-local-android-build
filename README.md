# OpenBot Local Android — Studio build

A personal, noncommercial Android build of [OpenBot Termux](https://github.com/Z43L/openbot-termux), based on the pinned public source commit `95c1dac22dd75fc8df6334f0be843dadfc1e797f` (OpenBot v0.62.0). This repository contains only reproducible CI workflows and the local Android UI patch source. It does not include personal agent data, databases, accounts, keys, or device credentials.

## Builds

- [V2 standalone release build](https://github.com/hunterklewan/openbot-local-android-build/actions/runs/52527509381)
- [V3 Agent Board workflow](.github/workflows/build-agent-board-v3.yml): responsive tablet board and authenticated initial runtime snapshot.
- [V3.1 workflow](.github/workflows/build-agent-board-v31.yml): show board on channel, chat, task and browser screens.
- [V4 Studio workflow](.github/workflows/build-studio-v4.yml): visible studio toolbar, live context meter, status card and original native OpenBot avatar motion, plus build caching.

## Patch source

- [AgentBoardShell.tsx](patches/v4/agent-board-shell.tsx)
- [Local runtime snapshot/context state](patches/v4/local-board-sync.ts)
- [Offline event and route tests](patches/v4/board-test.ts)

The CI workflow is authoritative: it fetches exactly the pinned upstream commit, applies its visible patch, runs the fixture tests, and produces a signed ARM64 test APK. The V3 backend snapshot script is packaged with V3; V3.1 and V4 are APK-only updates for installations already patched. The Termux service remains independent; don't restart it while an agent is working.

## Build and download

Open **Actions**, choose a workflow and run it on a standard GitHub-hosted runner. The generated APK is a test artifact, not a store release. Check the platform, checksum and signing certificate before installing over an earlier build. The original Termux data and provider identities stay on the user's device. Android runtime UI and real provider compatibility require device testing, independently from CI fixture tests.

## License and provenance

Upstream [LICENSE](https://github.com/Z43L/openbot-termux/blob/95c1dac22dd75fc8df6334f0be843dadfc1e797f/LICENSE) and [NOTICE](https://github.com/Z43L/openbot-termux/blob/95c1dac22dd75fc8df6334f0be843dadfc1e797f/NOTICE) apply to the upstream and derivative components. The upstream OpenBot license is PolyForm Noncommercial; this is a source-available noncommercial build, not a claim of OSI-approved open-source licensing. No upstream licensing rights are changed by this repository. Preserve attribution and comply with component licenses.
