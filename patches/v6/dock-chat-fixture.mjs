import assert from "node:assert/strict";
import {visibleMessages} from "./dock-chat-projection.ts";
const base={createdAt:"2026-12-29T12:00:00Z",text:"Hello"};
const messages=visibleMessages([
 {...base,id:"user-1",author:"user",itemType:"userMessage"},
 {...base,id:"agent-1",author:"assistant",itemType:"agentMessage",text:"Streaming bot response"},
 {...base,id:"hidden",author:"assistant",itemType:"reasoning"},
 {...base,id:"tool",author:"assistant",itemType:"toolCall"},
 {...base,id:"system",author:"system",itemType:"text"},
 {...base,id:"agent-2",author:"assistant",itemType:"agentMessage",text:"New text chunk"},
]);
assert.deepEqual(messages.map(m=>[m.id,m.author,m.body]),[["user-1","you","Hello"],["agent-1","agent","Streaming bot response"],["agent-2","agent","New text chunk"]]);
console.log("PASS: actual legacy agentMessage userMessage and streaming replies, no reasoning/tools/system");
