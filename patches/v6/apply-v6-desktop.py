#!/usr/bin/env python3
"""Replace V4/V5 toolbar+board shell with actual desktop-style native shell, preserving all chat routes.
V6 keeps V5's project-folder and scoped INF adapter; adds only an authenticated, read-only sanitized dock endpoint.
"""
from pathlib import Path
import sys
root=Path(sys.argv[1]).resolve()
here=Path(__file__).parent
updates={}
def edit(path,pairs):
    p=root/path;s=p.read_text()
    for old,new in pairs:
        if s.count(old)!=1:raise RuntimeError(f"Unexpected anchor in {path}: {old[:120]}")
        s=s.replace(old,new,1)
    updates[p]=s
edit("apps/mobile/src/app/(app)/_layout.tsx",[
 ('import { AgentBoardShell } from "@/features/agents/components/agent-board-shell";','import { DesktopFrameDock } from "@/features/agents/components/desktop-frame-dock";\nimport { DesktopSidebar } from "@/features/agents/components/desktop-sidebar";'),
 ('          <ConnectedScreen variant="pane" />','          {onboarding.active ? <ConnectedScreen variant="pane" /> : <DesktopSidebar />}'),
 ('<AgentBoardShell enabled={!onboarding.active}>{children}</AgentBoardShell>','<DesktopFrameDock enabled={!onboarding.active}>{children}</DesktopFrameDock>'),
])
edit("apps/mobile/src/shared/components/adaptive-split.tsx",[
 ('const PANE_MIN_WIDTH = 320;','const PANE_MIN_WIDTH = 244;'),
 ('const PANE_MAX_WIDTH = 400;','const PANE_MAX_WIDTH = 320;'),
 ('const PANE_WIDTH_FRACTION = 0.36;','const PANE_WIDTH_FRACTION = 0.27;'),
 ('const PANE_RAIL_WIDTH = 76;','const PANE_RAIL_WIDTH = 64;'),
 ('const DETAIL_MIN_WIDTH = 380;','const DETAIL_MIN_WIDTH = 340;')
])
edit("apps/mobile/src/features/workspace/model/local-board-sync.ts",[
 ('export function getLocalBoardOutcome(serverId: string, agentId: string) { return states.get(serverId)?.[agentId]; }','export function getLocalBoardOutcome(serverId: string, agentId: string) { return states.get(serverId)?.[agentId]; }\nconst NO_BOARD_OUTCOMES: Readonly<Record<string,BoardOutcome>> = Object.freeze({});\nexport function useLocalBoardOutcomes(serverId:string) { const read=useCallback(()=>states.get(serverId)??NO_BOARD_OUTCOMES,[serverId]); return useSyncExternalStore(subscribe,read,read); }')
])
edit("src/termux/main.ts",[
 ('import { createInfGateway } from "./inf-gateway";','import { createInfGateway } from "./inf-gateway";\nimport { buildDockStatus } from "./dock-status";'),
 ('  if (path.startsWith("/api/inf/")) {','  if (request.method === "GET" && path === "/api/dock/status") {\n    // Local owner Bearer already verified. Expose ONLY the sanitized runtime projection.\n    const showNames = new URL(request.url ?? "/", "http://127.0.0.1").searchParams.get("names") === "1";\n    const snapshot = state.service.getRuntimeSnapshot();\n    const groups = state.service.channels.store.list("termux-local-owner");\n    writeJson(response, 200, buildDockStatus(snapshot, groups, showNames));\n    return;\n  }\n  if (path.startsWith("/api/inf/")) {')
])
for name in ("desktop-metrics.ts","desktop-palette.ts","desktop-sidebar.tsx","desktop-frame-dock.tsx","desktop-dock-controls.tsx","official-dock-motion.ts","official-dock-web.tsx","dock-chat-projection.ts"):
    updates[root/"apps/mobile/src/features/agents/components"/name]=(here/name).read_text()
updates[root/"src/termux/dock-status.ts"]=(here/"dock-status.ts").read_text()
for path,data in updates.items():path.write_text(data)
print("V6 desktop frame and real authenticated dock status wired.")

# INF-only Local build. Retain all saved records, but never start a legacy
# background connection. Startup selects the most recently verified INF entry.
workspace=root/"apps/mobile/src/features/workspace/context/mobile-workspace-context.tsx"
src=workspace.read_text()
for old,new in [
 ('setActiveServerId((current) => current ?? items[0]?.id ?? null);',
  'const inf = [...items].reverse().find(item => item.url === "http://127.0.0.1:48787");\n        setActiveServerId((current) => inf?.id ?? current ?? items[0]?.id ?? null);'),
 ('active={foreground && (!othersHeld || config.id === activeServerId)}',
  'active={foreground && config.id === activeServerId && config.url === "http://127.0.0.1:48787"}'),
 ('if (!startupFallback.current) return;',
  'if (!startupFallback.current || localTermuxServersRef.current.some(item => item.id === activeServerId && item.url === "http://127.0.0.1:48787")) return;'),
]:
    assert src.count(old)==1,old
    src=src.replace(old,new)
workspace.write_text(src)

# Keep protocol IDs intact. Expo rejects ':' in key names before any native I/O.
model=workspace.parent.parent/"model"
keys=model/"local-termux-server.ts"
s=keys.read_text()
for expr in ("item.id","config.id","id"):
    old='`${TOKEN_PREFIX}${'+expr+'}`'
    assert s.count(old)==1
    s=s.replace(old,"tokenKey("+expr+")")
s+='\nfunction tokenKey(id: string): string { return TOKEN_PREFIX + id.replace(/:/g, ".colon."); }\n'
keys.write_text(s)
src=workspace.read_text()
for old,new in [
 ('const id = `termux:${Crypto.randomUUID()}`;', 'const prior = url === "http://127.0.0.1:48787" ? localTermuxServersRef.current.find(c => c.url === url && c.name === name) : undefined;\n        const id = prior?.id ?? `termux:${Crypto.randomUUID()}`;'),
 ('await saveLocalTermuxServer(config);','try { await saveLocalTermuxServer(config); } catch { throw new Error("INF_STORAGE"); }'),
 ('const next = [...localTermuxServersRef.current, config];','const next = [...localTermuxServersRef.current.filter(c => c.id !== id), config];')]:
    assert src.count(old)==1,old
    src=src.replace(old,new)
workspace.write_text(src)
transport=model/"local-termux-transport.ts"
s=transport.read_text()
start=s.index('    const response = await this.#fetch("/health", false);')
end=s.index('    this.#connected = true;',start)
body=s[start:end].replace('if (!response.ok)', 'stage = "INF_HEALTH_" + response.status;\n    if (!response.ok)').replace('const agents = await', 'stage = "INF_ROSTER_NETWORK";\n    const agents = await').replace('if (agents.status === 401)', 'stage = "INF_ROSTER_" + agents.status;\n    if (agents.status === 401)')
transport.write_text(s[:start]+'    let stage = "INF_HEALTH_NETWORK";\n    try {\n'+body+'    } catch { throw new Error(stage); }\n'+s[end:])
