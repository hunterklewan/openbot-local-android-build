#!/usr/bin/env python3
"""Wire isolated INF companion read API & native panel onto the existing V4 + folders source.
No provider credential export, no arbitrary shell, no auto-write/limit change.
"""
from pathlib import Path
import sys
root=Path(sys.argv[1]).resolve()
here=Path(__file__).parent
updates={}
def edit(path,pairs):
    p=root/path;s=p.read_text()
    for old,new in pairs:
        if s.count(old)!=1: raise RuntimeError(f"Unexpected anchor in {path}: {old[:100]}")
        s=s.replace(old,new,1)
    updates[p]=s
edit("src/termux/main.ts",[
 ("import { restrictProjectFolders } from \"./project-folders\";","import { restrictProjectFolders } from \"./project-folders\";\nimport { createInfGateway } from \"./inf-gateway\";"),
 ("  folders: AgentFolders;","  folders: AgentFolders;\n  inf: ReturnType<typeof createInfGateway>;"),
 ("  const state: ServerState = {","  const folders = restrictProjectFolders(createAgentFolders({service,userDataPath:dataDirectory}));\n  const state: ServerState = {"),
 ("    folders: restrictProjectFolders(createAgentFolders({service,userDataPath:dataDirectory})),","    folders,\n    inf: createInfGateway(folders),"),
 ("  if (path.startsWith(\"/v1/\")) {","  if (path.startsWith(\"/api/inf/\")) {\n    // This route is reached only after constant-time local Bearer authentication.\n    const body = request.method === \"POST\" ? await readJsonRecord(request) : null;\n    const result = await state.inf.call(request.method ?? \"GET\", path, body);\n    writeJson(response, result.status, result.value);\n    return;\n  }\n\n  if (path.startsWith(\"/v1/\")) {")
])
edit("apps/mobile/src/features/agents/components/agent-board-shell.tsx",[
 ('import { BloubAvatarPreview }','import { InfPanel } from "./inf-panel";\nimport { BloubAvatarPreview }'),
 ('  const [drawer, setDrawer] = useState(false);','  const [drawer, setDrawer] = useState(false);\n  const [infOpen, setInfOpen] = useState(false);'),
 ('          {selected ? <ToolbarContext','          <Pressable accessibilityRole="button" accessibilityLabel="OpenCode INF local engine" onPress={() => setInfOpen(true)} style={styles.toolbarButton}><Text style={styles.toolbarButtonText}>INF</Text></Pressable>\n          {selected ? <ToolbarContext'),
 ('      <Modal visible={showDrawer}','      <InfPanel visible={eligible && infOpen} onClose={() => setInfOpen(false)} serverId={server.id}/>\n      <Modal visible={showDrawer}')
])
for dest,src in [
 ("src/termux/inf-gateway.ts","inf-gateway.ts"),
 ("src/termux/inf-http-adapter.mjs","inf-adapter/inf-http-adapter.mjs"),
 ("src/termux/inf-http-adapter.d.mts","inf-adapter/inf-http-adapter.d.mts"),
 ("apps/mobile/src/features/agents/components/inf-panel.tsx","inf-panel.tsx")]:
    updates[root/dest]=(here/src).read_text()
for path,s in updates.items(): path.parent.mkdir(parents=True,exist_ok=True);path.write_text(s)
print("V5 INF companion UI and restricted local backend wired; writes disabled until native verification.")
