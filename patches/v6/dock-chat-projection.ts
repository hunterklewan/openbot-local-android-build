// Match the pinned backend conversation-snapshots.ts newAssistantMessage format.
// Only authored visible text, never tool inputs, reasoning, hidden/system messages.
export type WireMessage={id:string;author:"you"|"agent";body:string;time:string};
const visibleKinds=new Set(["text","error","agentMessage","userMessage","assistantMessage"]);
export function visibleMessages(items:readonly {id:string;author:string;itemType?:string;text:string;createdAt:string}[]):WireMessage[]{
 return items.filter(m=>(m.author==="user"||m.author==="assistant"||m.author==="agent")&&(!m.itemType||visibleKinds.has(m.itemType))&&typeof m.text==="string"&&m.text.trim()).slice(-24).map(m=>({id:m.id,author:m.author==="user"?"you":"agent",body:m.text.slice(0,8000),time:new Date(m.createdAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}));
}
