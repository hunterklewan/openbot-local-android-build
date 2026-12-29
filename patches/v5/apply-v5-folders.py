#!/usr/bin/env python3
"""Apply the V5 existing OpenBot project-folder capability to a pinned checkout.
Never touches workspace data, and refuses unknown source anchors before writing.
"""
from pathlib import Path
import sys
root=Path(sys.argv[1]).resolve()
adapter=Path(__file__).with_name("project-folders.ts").read_text()
updates={}
def edit(path, pairs):
    p=root/path
    content=p.read_text()
    for old,new in pairs:
        if content.count(old)!=1:
            raise RuntimeError(f"Unexpected anchor in {path}: {old[:80]}")
        content=content.replace(old,new,1)
    updates[p]=content
edit("src/termux/main.ts",[
 ('import { handleTeamRequest } from "./team-api";','import { handleTeamRequest } from "./team-api";\nimport { createAgentFolders, type AgentFolders } from "../main/agent-folders";\nimport { restrictProjectFolders } from "./project-folders";'),
 ('import { type DynamicRecord','import { AGENT_FOLDERS_CAPABILITY } from "@openbot/contracts/team-protocol/agent-folders-v1";\nimport { type DynamicRecord'),
 ('  workflows: TermuxWorkflows;','  workflows: TermuxWorkflows;\n  folders: AgentFolders;'),
 ('    workflows,\n    mailbox,','    workflows,\n    folders: restrictProjectFolders(createAgentFolders({service,userDataPath:dataDirectory})),\n    mailbox,'),
 ('      state.workflows,\n      state.mailbox,','      state.workflows,\n      state.mailbox,\n      state.folders,'),
 ('writeJson(response, 200, { agents: state.service.listAgents() });','writeJson(response, 200, { agents: state.service.listAgents(), localCapabilities: [AGENT_FOLDERS_CAPABILITY] });')
])
edit("src/termux/team-api.ts",[
 ('import { routeAgentTasks }','import type { AgentFolders } from "../main/agent-folders";\nimport { routeAgentFolders } from "../main/team-api/route-agent-folders";\nimport { routeAgentTasks }'),
 ('  mailbox: MailboxStore,\n): Promise<void>','  mailbox: MailboxStore,\n  folders: AgentFolders,\n): Promise<void>'),
 ('const outcome = await route(context, agents, workflows, mailbox);','const outcome = await route(context, agents, workflows, mailbox, folders);'),
 ('  mailbox: MailboxStore,\n): Promise<"handled" | "unmatched">','  mailbox: MailboxStore,\n  folders: AgentFolders,\n): Promise<"handled" | "unmatched">'),
 ('    () => routeAgentTasks(context, agents, NO_HIDDEN_AGENTS),','    () => routeAgentFolders(context, { folders }, NO_HIDDEN_AGENTS),\n    () => routeAgentTasks(context, agents, NO_HIDDEN_AGENTS),')
])
edit("apps/mobile/src/features/workspace/model/local-termux-server.ts",[
 ('import type { VoiceLiveEvent }','import { AGENT_FOLDERS_CAPABILITY } from "@openbot/contracts/team-protocol/agent-folders-v1";\nimport type { VoiceLiveEvent }'),
 ('export const LOCAL_TERMUX_CAPABILITIES: readonly string[] = [','export const LOCAL_TERMUX_CAPABILITIES: readonly string[] = [\n  AGENT_FOLDERS_CAPABILITY,')
])
edit("apps/mobile/src/features/workspace/model/local-termux-transport.ts",[
 ('import { isDynamicRecord','import { AGENT_FOLDERS_CAPABILITY } from "@openbot/contracts/team-protocol/agent-folders-v1";\nimport { isDynamicRecord'),
 ('  #connected = false;','  #connected = false;\n  #foldersSupported = false;\n\n  localCapabilities(): readonly string[] {\n    return LOCAL_TERMUX_CAPABILITIES.filter((item) => item !== AGENT_FOLDERS_CAPABILITY || this.#foldersSupported);\n  }'),
 ('    if (!hasAgentList(await agents.json()))','    const manifest = await agents.json();\n    this.#foldersSupported = isDynamicRecord(manifest) && Array.isArray(manifest.localCapabilities) && manifest.localCapabilities.includes(AGENT_FOLDERS_CAPABILITY);\n    if (!hasAgentList(manifest))'),
 ('    this.#connected = false;\n  }','    this.#connected = false;\n    this.#foldersSupported = false;\n  }'),
 ('LOCAL_TERMUX_CAPABILITIES.join(",")','this.localCapabilities().join(",")')
])
edit("apps/mobile/src/features/workspace/components/remote-team-transport.tsx",[
 ('export interface RemoteTeamTransportRef {','export interface RemoteTeamTransportRef {\n  /** Authenticated local backend capabilities; absent on remote transports. */\n  localCapabilities?(): readonly string[];')
])
edit("apps/mobile/src/features/workspace/context/mobile-workspace-context.tsx",[
 ('const capabilities = [...LOCAL_TERMUX_CAPABILITIES];','const capabilities = [...(client.localCapabilities?.() ?? LOCAL_TERMUX_CAPABILITIES.filter((item) => item !== AGENT_FOLDERS_CAPABILITY))];')
])
updates[root/"src/termux/project-folders.ts"]=adapter
for path,content in updates.items(): path.write_text(content)
print("V5 folder capability wired; no data files touched.")
