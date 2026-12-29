import assert from "node:assert/strict";
import {sanitizeSnapshot,isFresh,defaultSeats,canSend,knownSeat,parseReceipt} from "./protocol.ts";
const now=Date.now();
const raw={mode:"in-app",connected:true,observedAtMs:now,password:"do-not-retain",
  agents:[{id:"agent-a",name:"A",state:"working",avatarHue:100,avatarColor:"#FF0000",providerKey:"do-not-retain"},
    {id:"agent-a",name:"duplicate"}, {id:"https://evil.test",name:"bad id"}, {id:"agent-b",state:"invalid",name:"B"}],
  channels:[{id:"channel-a",name:"Group",state:"waiting",wait:"approval",memberAgentIds:["agent-a","unknown","agent-a"]}],
  chats:[{kind:"agent",id:"agent-a",working:true,messages:[{id:"msg1",author:"you",body:"Hi",time:"12:00",credential:"do-not-retain"},
    {id:"msg2",author:"agent",body:"sk-proj-example_secret"},{id:"msg3",author:"system",body:"do-not-retain"}]}]};
const snapshot=sanitizeSnapshot(raw);
assert.equal(snapshot.agents.length,2);
assert.equal(snapshot.agents[0].avatarColor,"#ff0000");
assert.equal(snapshot.agents[1].state,"unknown");
assert.deepEqual(snapshot.channels[0].memberAgentIds,["agent-a"]);
assert.equal(snapshot.chats[0].messages.length,2);
assert.equal(snapshot.chats[0].messages[1].body,"[redacted]");
assert.equal(JSON.stringify(snapshot).includes("do-not-retain"),false);
assert.equal(isFresh(snapshot,now),true);
assert.equal(isFresh(snapshot,now+30001),false);
assert.equal(isFresh(sanitizeSnapshot({...raw,observedAtMs:now+5001}),now),false);
const seat={kind:"agent",id:"agent-a"};
assert.equal(knownSeat(snapshot,seat),true);
assert.deepEqual(defaultSeats(snapshot),[seat,{kind:"agent",id:"agent-b"},{kind:"channel",id:"channel-a"}]);
assert.equal(canSend(snapshot,seat,"fixture",[],true,now),true);
assert.equal(canSend(snapshot,seat,"fixture",[],false,now),false);
assert.equal(canSend(snapshot,seat,"fixture",["attachment"],true,now),false);
assert.equal(canSend(snapshot,{kind:"agent",id:"unknown"},"fixture",[],true,now),false);
assert.equal(canSend(snapshot,seat,"fixture",[],true,now+30001),false);
const overlay=sanitizeSnapshot({...raw,mode:"overlay"});
assert.deepEqual(overlay.chats,[]);
assert.equal(canSend(overlay,seat,"fixture",[],true,now),false);
assert.deepEqual(parseReceipt({messageId:"msg-ok"}),{messageId:"msg-ok"});
assert.deepEqual(parseReceipt({messageId:"msg-ok",error:"ambiguous"}),{error:"Send not confirmed. Check the full app before trying again."});
assert.deepEqual(parseReceipt({error:"private-token=abc"}),{error:"Send not confirmed. Check the full app before trying again."});
console.log("PASS: real-ID scope, no credentials, alias-safe projection, overlay read-only, stale/trusted-send gates, receipt sanitization");
