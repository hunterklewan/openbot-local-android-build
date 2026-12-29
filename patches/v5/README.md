# V5 project folders / engine integration — staged, not a release
This patch reuses the pinned OpenBot project's own AgentFolders screen and folder capability. It wires the Termux Team API to the existing service and restricts browsing/addition to the user's Android shared storage. Symlink escapes, the root itself, and private Android folders are rejected. Linking and unlinking use additionalFolders, not workspacePath replacement, so deleting an agent does not recursively delete linked project files. The test uses temporary folders and a fake folder service; it does not claim Android device or provider verification.

Files: project-folders.ts, apply-v5-folders.py, folder-fixture.mjs.
Exact upstream: Z43L/openbot-termux commit 95c1dac22dd75fc8df6334f0be843dadfc1e797f. Reuse the V3 snapshot patch for existing local installations. The installer must back up the backend source before any changes and must not restart it while a task is running.

Offline validation:
```sh
node --experimental-strip-types folder-fixture.mjs
python apply-v5-folders.py /path/to/isolated/upstream-checkout
```

The engine integration is not included in this patch. A separate, authenticated loopback adapter must be tested against the real Android local OpenCode service; ACP launches a separate private server and does not attach to an existing shared server. No credentials, private source, binary payloads, provider limit handling, or proxy changes are included. The public patch is subject to the pinned upstream license and notice; it is not an independently relicensed upstream distribution.
