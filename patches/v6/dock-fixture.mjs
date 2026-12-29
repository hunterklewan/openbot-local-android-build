import assert from "node:assert/strict";
import {buildDockStatus} from "./dock-status.ts";
import {desktopDockMetrics,desktopCanShow,desktopGroupState} from "./desktop-metrics.ts";
const snapshot={agents:[{id:"working",name:"Boss",preview:"PRIVATE"},{id:"waiting",name:"Worker",preview:"PRIVATE"},{id:"limited",name:"Other"},{id:"idle",name:"New"},{id:"failed",name:"Error"}],
activeTurns:[{agentId:"working"}],subagentTurns:[],pendingPrompts:[{agentId:"waiting",questions:[{question:"SECRET"}]}],pendingApprovals:[],pendingBrowserTakeovers:[],usageLimits:[{agentId:"limited"}],failedTurns:[{agentId:"failed"}],contextStates:[{agentId:"working",usage:{usedTokens:250,windowTokens:1000}},{agentId:"idle",usage:{usedTokens:500,windowTokens:1000,estimated:true}}],attentionComplete:true,latestMessages:[{text:"PRIVATE"}]};
const channels=[{name:"Xshot",archived:false,activeTasks:2,openTasks:3,unreadCount:4,lastMessage:{text:"PRIVATE"}},{name:"Old",archived:true,activeTasks:1,unreadCount:3}];
const anonym=buildDockStatus(snapshot,channels,false,1234);
assert.deepEqual(anonym.agents.map(a=>[a.label,a.state]),[["Agent 1","working"],["Agent 2","waiting"],["Agent 3","limited"],["Agent 4","idle"],["Agent 5","failed"]]);
assert.equal(anonym.agents[0].contextPercent,25);
assert.equal("contextPercent" in anonym.agents[3],false);
assert.equal(anonym.groups.length,1);assert.equal(anonym.groups[0].label,"Group 1");assert.equal(anonym.groups[0].state,"working");assert.equal(anonym.groups[0].unread,4);assert.match(anonym.agents[0].id,/^agent-[a-f0-9]{24}$/);
assert.equal(anonym.observedAtMs,1234);
assert.equal(JSON.stringify(anonym).includes("PRIVATE"),false);assert.equal(JSON.stringify(anonym).includes("SECRET"),false);
assert.equal(JSON.stringify(anonym).includes("Xshot"),false);
const named=buildDockStatus(snapshot,channels,true,1234);
assert.equal(named.groups[0].label,"Xshot");assert.equal(named.agents[0].label,"Boss");
assert.equal(buildDockStatus({...snapshot,attentionComplete:false},channels,false).agents[3].state,"unknown");
for(const width of [360,480,539])assert.equal(desktopDockMetrics(width).showColumn,false);
for(const width of [540,640,780,1000]){const m=desktopDockMetrics(width);assert.equal(m.showColumn,true);assert.ok(m.chatWidth>=340);}
assert.equal(desktopCanShow(true),true);assert.equal(desktopCanShow(false),false);
assert.equal(desktopGroupState(1,3),"working");assert.equal(desktopGroupState(0,2),"waiting");
console.log("PASS: 3-column width/rail, always-visible signed-in dock, real group/agent status, anonymized labels, no private text, unknown context");
