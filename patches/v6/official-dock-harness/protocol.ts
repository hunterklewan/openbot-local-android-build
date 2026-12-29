/** Narrow, credential-free bridge contract for the official OpenBot AgentDock. */
export type SeatKind = "agent" | "channel";
export type SeatRef = {kind:SeatKind; id:string};
export type DockPhase = "working"|"responding"|"background"|"waiting"|"limited"|"failed"|"completed"|"responded"|"stopped"|"idle"|"unknown"|"stale";
export type WaitReason = "question"|"approval"|"takeover";
export type DockMode = "in-app"|"overlay";
export type DockAgent = {id:string;name:string;state:DockPhase;avatarSeed:string;avatarHue:number|null;avatarColor:string|null;unread:number;wait:WaitReason|null};
export type DockChannel = {id:string;name:string;state:DockPhase;memberAgentIds:string[];unread:number;wait:WaitReason|null};
export type DockMessage = {id:string;author:"you"|"agent";body:string;time:string};
export type DockChat = SeatRef & {messages:DockMessage[];working:boolean;wait:WaitReason|null};
export type DockSnapshot = {
  connected:boolean; observedAtMs:number; mode:DockMode; side:"left"|"right"; colorScheme:"dark"|"light";
  agents:DockAgent[];channels:DockChannel[];chats:DockChat[];seats?:SeatRef[];
};
export type DockEvent =
  | {type:"ready"}
  | {type:"menu";open:boolean}
  | {type:"seats";seats:SeatRef[]}
  | {type:"openInMain";seat:SeatRef}
  | {type:"openChanged";seat:SeatRef|null}
  | {type:"hide"|"settings"}
  | {type:"shape";parts:{x:number;y:number;width:number;height:number}[]|null}
  | {type:"drag";phase:"start"|"move"|"end"}
  | {type:"send";requestId:string;seat:SeatRef;text:string};
const empty:DockSnapshot={connected:false,observedAtMs:0,mode:"overlay",side:"right",colorScheme:"dark",agents:[],channels:[],chats:[]};
const HUES=[0,30,55,100,150,185,215,245,280,320];
const PHASES=new Set(["working","responding","background","waiting","limited","failed","completed","responded","stopped","idle","unknown","stale"]);
const object=(x:unknown): x is Record<string,unknown> => x!==null&&typeof x==="object"&&!Array.isArray(x);
const list=(x:unknown,max:number):unknown[]=>Array.isArray(x)?x.slice(0,max):[];
const id=(x:unknown):string|null=>typeof x==="string"&&/^[A-Za-z0-9_.:-]{1,180}$/.test(x)?x:null;
const phase=(x:unknown):DockPhase => typeof x==="string"&&PHASES.has(x)?x as DockPhase:"unknown";
const wait=(x:unknown):WaitReason|null=>x==="question"||x==="approval"||x==="takeover"?x:null;
const label=(x:unknown,max=80):string=>typeof x==="string"?x.replace(/[\u0000-\u001F\u007F-\u009F]/g," ").trim().slice(0,max):"";
const unread=(x:unknown):number=>typeof x==="number"&&Number.isFinite(x)?Math.min(99,Math.max(0,Math.floor(x))):0;
const safeBody=(x:unknown):string=>typeof x==="string"?x.slice(0,20_000).replace(/\b(?:sk-proj-|ghp_|github_pat_)[A-Za-z0-9_-]+/g,"[redacted]"):"";
function unique<T>(rows:T[],key:(x:T)=>string):T[]{
  const seen=new Set<string>();return rows.filter(x=>{const k=key(x);if(seen.has(k))return false;seen.add(k);return true;});
}
export const seatKey=(seat:SeatRef)=>seat.kind+":"+seat.id;
export function parseSeat(value:unknown):SeatRef|null {
  if(!object(value)||(value.kind!=="agent"&&value.kind!=="channel"))return null;
  const key=id(value.id);return key?{kind:value.kind,id:key}:null;
}
export function sanitizeSnapshot(raw:unknown):DockSnapshot {
  if(!object(raw))return {...empty};
  const mode:DockMode=raw.mode==="in-app"?"in-app":"overlay";
  const agents=unique(list(raw.agents,32).flatMap((a):DockAgent[]=>{
    if(!object(a))return [];const key=id(a.id);if(!key)return[];
    // The authorized host supplies aliases on overlay if names are not enabled.
    return [{id:key,name: label(a.name,80)||"Agent",state:phase(a.state),avatarSeed:label(a.avatarSeed,128)||key,
      avatarHue:typeof a.avatarHue==="number"&&HUES.includes(a.avatarHue)?a.avatarHue:null,
      avatarColor:typeof a.avatarColor==="string"&&/^#[\da-fA-F]{6}$/.test(a.avatarColor)?a.avatarColor.toLowerCase():null,
      unread:unread(a.unread),wait:wait(a.wait)}];
  }),a=>a.id);
  const knownAgents=new Set(agents.map(a=>a.id));
  const channels=unique(list(raw.channels,32).flatMap((c):DockChannel[]=>{
    if(!object(c))return [];const key=id(c.id);if(!key)return[];
    const memberAgentIds=[...new Set(list(c.memberAgentIds,16).flatMap(m=>{const member=id(m);return member&&knownAgents.has(member)?[member]:[];}))];
    return [{id:key,name:label(c.name,80)||"Group",state:phase(c.state),memberAgentIds,unread:unread(c.unread),wait:wait(c.wait)}];
  }),c=>c.id);
  const knownSeats=new Set([...agents.map(a=>seatKey({kind:"agent",id:a.id})),...channels.map(c=>seatKey({kind:"channel",id:c.id}))]);
  // The overlay must never display chat previews or accept composer sends.
  const chats=mode==="in-app"?unique(list(raw.chats,12).flatMap((c):DockChat[]=>{
    const seat=parseSeat(c);if(!seat||!object(c)||!knownSeats.has(seatKey(seat)))return[];
    const messages=unique(list(c.messages,30).flatMap((m):DockMessage[]=>{
      if(!object(m)||(m.author!=="you"&&m.author!=="agent"))return[];
      const key=id(m.id);const body=safeBody(m.body);
      return key&&body?[{id:key,author:m.author,body,time:label(m.time,24)}]:[];
    }),m=>m.id);
    return [{...seat,messages,working:c.working===true,wait:wait(c.wait)}];
  }),seatKey):[];
  const seats=Array.isArray(raw.seats)?unique(list(raw.seats,24).flatMap(s=>{
    const ref=parseSeat(s);return ref&&knownSeats.has(seatKey(ref))?[ref]:[];
  }),seatKey):undefined;
  return {
    connected:raw.connected===true,
    observedAtMs:typeof raw.observedAtMs==="number"&&Number.isSafeInteger(raw.observedAtMs)&&raw.observedAtMs>0?raw.observedAtMs:0,
    mode,side:raw.side==="left"?"left":"right",colorScheme:raw.colorScheme==="light"?"light":"dark",
    agents,channels,chats,...(seats===undefined?{}:{seats}),
  };
}
export function isFresh(snapshot:DockSnapshot,now=Date.now()):boolean{
  return snapshot.connected&&snapshot.observedAtMs<=now+5000&&now-snapshot.observedAtMs<=30000&&snapshot.observedAtMs>0;
}
export function defaultSeats(snapshot:DockSnapshot):SeatRef[]{
  if(snapshot.seats!==undefined)return snapshot.seats;
  // Initial local selection includes both real kinds, up to the dock's first visible group,
  // while all remaining real entries remain available in the official "+" picker.
  return [...snapshot.agents.slice(0,6).map(a=>({kind:"agent" as const,id:a.id})),
    ...snapshot.channels.slice(0,6).map(c=>({kind:"channel" as const,id:c.id}))];
}
export function knownSeat(snapshot:DockSnapshot,seat:SeatRef):boolean{
  return seat.kind==="agent"?snapshot.agents.some(x=>x.id===seat.id):snapshot.channels.some(x=>x.id===seat.id);
}
export function canSend(snapshot:DockSnapshot,seat:SeatRef,text:unknown,attachments:readonly string[],trustedGesture:boolean,now=Date.now()):boolean{
  return snapshot.mode==="in-app"&&isFresh(snapshot,now)&&knownSeat(snapshot,seat)&&trustedGesture&&
    typeof text==="string"&&text.trim().length>0&&text.length<=30000&&attachments.length===0;
}
export function parseReceipt(value:unknown):{messageId:string}|{error:string}{
  if(object(value)&&typeof value.messageId==="string"&&id(value.messageId)&&!("error" in value))
    return {messageId:value.messageId};
  // Host error body may contain internal details; never reflect arbitrary errors to WebView.
  return {error:"Send not confirmed. Check the full app before trying again."};
}
