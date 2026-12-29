import {createHash} from "node:crypto";
import type { AgentRuntimeSnapshot, ChannelSummary } from "@openbot/contracts/ipc";
type DockState="working"|"waiting"|"limited"|"failed"|"idle"|"unknown";
const label=(name:string,fallback:string)=>name.replace(/[\x00-\x1f\x7f]/g," ").trim().slice(0,64)||fallback;
const opaque=(kind:string,id:string)=>kind+"-"+createHash("sha256").update(kind+":"+id).digest("hex").slice(0,24);
const safeSeed=(seed:string|undefined,id:string)=>typeof seed==="string"&&/^[A-Za-z0-9_.:-]{1,100}$/.test(seed)?seed:opaque("face",id);
export function buildDockStatus(snapshot:AgentRuntimeSnapshot,channels:readonly ChannelSummary[],showNames:boolean,observedAtMs=Date.now()){
 const waiting=new Set([...snapshot.pendingPrompts,...snapshot.pendingApprovals,...snapshot.pendingBrowserTakeovers].map(x=>x.agentId));
 const active=new Set([...snapshot.activeTurns,...(snapshot.subagentTurns??[])].map(x=>x.agentId));
 const limits=new Set((snapshot.usageLimits??[]).map(x=>x.agentId)),failed=new Set(snapshot.failedTurns.map(x=>x.agentId));
 const contexts=new Map((snapshot.contextStates??[]).map(c=>[c.agentId,c.usage]));
 function state(id:string):DockState{
   if(waiting.has(id))return "waiting";
   if(limits.has(id))return "limited";
   if(active.has(id))return "working";
   if(failed.has(id))return "failed";
   return snapshot.attentionComplete?"idle":"unknown";
 }
 const agents=snapshot.agents.slice(0,30).map((agent,i)=>{
   const usage=contexts.get(agent.id),actual=usage&&!usage.estimated&&Number.isFinite(usage.usedTokens)&&Number.isFinite(usage.windowTokens)&&usage.windowTokens>0;
   return {id:opaque("agent",agent.id),avatarSeed:safeSeed(agent.avatarSeed,agent.id),avatarHue:agent.avatarHue??null,label:showNames?label(agent.name,"Agent "+(i+1)):"Agent "+(i+1),state:state(agent.id),...(actual?{contextPercent:Math.min(100,Math.max(0,Math.round(100*usage.usedTokens/usage.windowTokens)))}:{})};
 });
 const groups=channels.filter(group=>!group.archived).slice(0,20).map((group,i)=>({id:opaque("channel",group.id??String(i)),memberAgentIds:(group.members??[]).slice(0,20).map(member=>opaque("agent",member.agentId)),label:showNames?label(group.name,"Group "+(i+1)):"Group "+(i+1),
   state:group.activeTasks>0?"working" as const:(group.openTasks??0)>0?"waiting" as const:"idle" as const,
   unread:Math.max(0,Math.min(999,Math.floor(group.unreadCount||0)))}));
 // Opaque aliases and avatar seeds only. No real IDs, messages, previews, prompts, paths, credentials or model access.
 return {connected:true,observedAtMs,agents,groups};
}
