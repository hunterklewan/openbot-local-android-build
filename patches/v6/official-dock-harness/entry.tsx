import {render} from "@solidjs/web";
import {createEffect,createMemo,createSignal,onSettled,Show} from "solid-js";
import {installPointerFocusGuard} from "@openbot/ui/pointer-focus";
import {AgentDock,type AgentDockSeat,type AgentDockSeatRef,type AgentDockChannel,type AgentDockChatModel} from "@openbot/ui/features/agent-dock/AgentDock";
import type {ComposerAgent} from "@openbot/ui/data";
import type {AvatarMood} from "@openbot/ui/bloub-avatar";
import type {SidebarAgentState} from "@openbot/ui/features/sidebar/sidebar-types";
import {isAvatarHue} from "@openbot/contracts/ipc";
import {isAvatarColor} from "@openbot/contracts/avatar-color";
import {StaticI18nProvider} from "../src/renderer/src/i18n-context";
import "../src/renderer/src/styles.css";
import "./harness.css";
import {type DockEvent,type DockSnapshot,type SeatRef,type DockAgent,type DockChannel,canSend,defaultSeats,isFresh,knownSeat,parseReceipt,sanitizeSnapshot,seatKey} from "./protocol";

declare global{
  interface Window {
    OpenBotNativeDock?:{postMessage(data:string):void};
    ReactNativeWebView?:{postMessage(data:string):void};
    OpenBotDockHost?:{
      applySnapshot(snapshot:unknown):boolean;
      setSide(side:unknown):boolean;
      close():void;
      replySend(requestId:unknown,result:unknown):boolean;
    };
  }
}
function post(event:DockEvent):boolean{
  // Never include a password/token, URL, provider details, or arbitrary commands.
  const bridge=window.OpenBotNativeDock??window.ReactNativeWebView;
  if(!bridge)return false;
  try{bridge.postMessage(JSON.stringify(event));return true;}catch{return false;}
}
function composerAgent(a:DockAgent):ComposerAgent{
  return {
    id:a.id,name:a.name,title:"",description:"",avatarSeed:a.avatarSeed,
    avatarHue:isAvatarHue(a.avatarHue)?a.avatarHue:null,
    avatarColor:isAvatarColor(a.avatarColor)?a.avatarColor:null,avatarUrl:null,
  };
}
function channelAgent(c:DockChannel):AgentDockChannel{
  return {id:c.id,name:c.name,title:"",members:c.memberAgentIds.map(agentId=>({agentId})),icon:null,imageUrl:null};
}
function sidebarState(x:DockAgent|DockChannel,fresh:boolean):SidebarAgentState|undefined{
  if(!fresh)return undefined;
  if(["working","responding","background"].includes(x.state))return {kind:"working"};
  if(x.state==="waiting"&&x.wait)return {kind:"waiting",reason:x.wait,detail:null};
  if(x.state==="limited")return {kind:"limited",resetsAt:null};
  if(x.unread>0)return {kind:"unread",count:x.unread};
  if(x.state==="completed"||x.state==="responded")return {kind:"responded"};
  return undefined;
}
function mood(x:DockAgent,fresh:boolean):AvatarMood{
  if(!fresh||x.state==="unknown"||x.state==="stale")return"connecting";
  if(["working","responding","background"].includes(x.state))return"working";
  if(x.state==="waiting"||x.state==="limited")return"waiting";
  if(x.state==="failed")return"failed";
  if(x.state==="completed"||x.state==="responded")return"responded";
  return"idle";
}
function App(){
  const [snapshot,setSnapshot]=createSignal<DockSnapshot>(sanitizeSnapshot(null));
  const [clock,setClock]=createSignal(Date.now());
  const [selected,setSelected]=createSignal<SeatRef[]>([]);
  const [closeRequest,setCloseRequest]=createSignal(0);
  const [side,setSide]=createSignal<"left"|"right">("right");
  const [open,setOpen]=createSignal<SeatRef|null>(null);
  let initialized=false;
  let boundMode:DockSnapshot["mode"]|null=null;
  let trustedAt=-Infinity;
  const pending=new Map<string,{resolve:(value:{messageId:string}|{error:string})=>void;timer:number}>();
  const fresh=()=>isFresh(snapshot(),clock());
  const agents=createMemo(()=>snapshot().agents.map(composerAgent));
  const channels=createMemo(()=>snapshot().channels.map(channelAgent));
  const keys=createMemo(()=>new Set(selected().map(seatKey)));
  const seats=createMemo<AgentDockSeat[]>(()=>selected().flatMap((ref):AgentDockSeat[]=>{
    if(ref.kind==="agent"){
      const model=snapshot().agents.find(x=>x.id===ref.id);
      const agent=agents().find(x=>x.id===ref.id);
      return model&&agent?[{kind:"agent",agent,mood:mood(model,fresh()),state:sidebarState(model,fresh())}]:[];
    }
    const model=snapshot().channels.find(x=>x.id===ref.id);
    const channel=channels().find(x=>x.id===ref.id);
    return model&&channel?[{kind:"channel",channel,state:sidebarState(model,fresh())}]:[];
  }));
  function chat(ref:AgentDockSeatRef):AgentDockChatModel{
    const current=snapshot();
    const value=current.mode==="in-app"?current.chats.find(x=>seatKey(x)===seatKey(ref)):undefined;
    return {messages:value?.messages??[],working:fresh()&&value?.working===true,wait:fresh()?value?.wait??null:null,
      loadFailed:current.mode==="in-app"&&!value};
  }
  const add=(ref:SeatRef)=>{
    if(!knownSeat(snapshot(),ref)||keys().has(seatKey(ref))||selected().length>=24)return;
    setSelected(old=>[...old,ref]);
  };
  const remove=(ref:SeatRef)=>setSelected(old=>old.filter(x=>seatKey(x)!==seatKey(ref)));
  function move(ref:SeatRef,before:SeatRef|null){
    if(!keys().has(seatKey(ref)))return;
    const next=selected().filter(x=>seatKey(x)!==seatKey(ref));
    const index=before?next.findIndex(x=>seatKey(x)===seatKey(before)):-1;
    next.splice(index<0?next.length:index,0,ref);setSelected(next);
  }
  function openInMain(seat:SeatRef){
    if(knownSeat(snapshot(),seat))post({type:"openInMain",seat});
  }
  function openChanged(seat:SeatRef|null){
    const known=seat&&knownSeat(snapshot(),seat)?seat:null;
    setOpen(known);document.documentElement.dataset.panelOpen=known?"true":"false";post({type:"openChanged",seat:known});
  }
  function captureGesture(event:Event){
    if(!event.isTrusted||!(event.target instanceof Element)||!event.target.closest(".agent-dock-panel"))return;
    if(event.type==="keydown"&&!(event instanceof KeyboardEvent&&event.key==="Enter"&&!event.shiftKey))return;
    if(event.type==="click"&&!event.target.closest("button,[role=button]"))return;
    trustedAt=performance.now();
  }
  function send(seat:SeatRef,text:string,attachments:string[]):Promise<{messageId:string}|{error:string}>{
    const actualGesture=performance.now()-trustedAt<=1500;
    trustedAt=-Infinity; // a single deliberate composer action authorizes one bridge request.
    if(!canSend(snapshot(),seat,text,attachments,actualGesture)||open()?.id!==seat.id||open()?.kind!==seat.kind)
      return Promise.resolve({error:"Open the full app to send; the dock is read-only here or its state is stale."});
    const requestId=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,"0")).join("");
    return new Promise(resolve=>{
      const timer=window.setTimeout(()=>{
        pending.delete(requestId);
        resolve({error:"Send status unknown. Check the main chat before trying again."});
      },20000);
      pending.set(requestId,{resolve,timer});
      if(!post({type:"send",requestId,seat,text})){
        window.clearTimeout(timer);pending.delete(requestId);
        resolve({error:"Host unavailable. Open the full app to send."});
      }
    });
  }
  let lastShape="",lastShapeAt=0;
  function shape(parts:readonly {x:number;y:number;width:number;height:number}[]|null){
    // Advisory geometry only; never instruct the host to move outside its own overlay bounds.
    const result=parts===null?null:parts.slice(0,20).filter(p=>
      [p.x,p.y,p.width,p.height].every(Number.isFinite)&&p.width>0&&p.height>0&&
      [p.x,p.y,p.width,p.height].every(x=>Math.abs(x)<4096)).map(p=>({
        x:Math.round(p.x),y:Math.round(p.y),width:Math.round(p.width),height:Math.round(p.height)}));
    const json=JSON.stringify(result);const now=performance.now();
    if(json===lastShape||now-lastShapeAt<100)return;
    lastShape=json;lastShapeAt=now;post({type:"shape",parts:result});
  }
  createEffect(()=>selected(),value=>{if(initialized)post({type:"seats",seats:value});});
  onSettled(()=>{
    document.addEventListener("click",captureGesture,true);
    document.addEventListener("keydown",captureGesture,true);
    const interval=window.setInterval(()=>setClock(Date.now()),1000);
    // The official desktop popup is portalled into the body. Its host window must expand
    // before the popup is usable on Android, then shrink when it closes.
    let lastMenu=false;
    const setScale=()=>document.documentElement.style.setProperty("--dock-scale",String(Math.min(1,Math.max(.45,window.innerWidth/462),Math.max(.45,window.innerHeight/560))));
    setScale();window.addEventListener("resize",setScale);
    const syncMenu=()=>{
      const trigger=document.querySelector(".agent-dock-add");
      const menu=Boolean(trigger?.getAttribute("aria-expanded")==="true"||document.querySelector(".agent-dock-add-menu[data-expanded]"));
      if(menu!==lastMenu){lastMenu=menu;post({type:"menu",open:menu});}
    };
    const menus=new MutationObserver(syncMenu);
    menus.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["aria-expanded","data-expanded"]});
    window.OpenBotDockHost=Object.freeze({
      applySnapshot(raw:unknown){
        const next=sanitizeSnapshot(raw);
        // Different modes use separate native WebViews; do not repurpose a chat-loaded page as
        // an overlay (existing original component draft/pending state could retain chat text).
        if(boundMode!==null&&boundMode!==next.mode){
          setSnapshot({...snapshot(),connected:false,chats:[],agents:[],channels:[]});
          setSelected([]);setCloseRequest(n=>n+1);return false;
        }
        boundMode=next.mode;
        const online=isFresh(next,Date.now());
        // Disconnected host snapshots intentionally omit private names and chat; keep local
        // pin references until real data returns, without persisting an empty transient list.
        const visible=online?next:next.mode==="in-app"
          ?{...next,agents:next.agents.map(x=>({...x,state:"unknown" as const})),channels:next.channels.map(x=>({...x,state:"unknown" as const}))}
          :{...next,agents:[],channels:[],chats:[]};
        setSnapshot(visible);setClock(Date.now());setSide(next.side);
        document.documentElement.dataset.openbotColorScheme=next.colorScheme;
        document.documentElement.dataset.dockMode=next.mode;
        if((online||next.mode==="in-app")&&(next.agents.length||next.channels.length)){
          if(!initialized){initialized=true;setSelected(defaultSeats(next));}
          else setSelected(old=>old.filter(ref=>knownSeat(next,ref)));
        }
        if(open()&&!knownSeat(visible,open()!))setCloseRequest(n=>n+1);
        return true;
      },
      setSide(value:unknown){if(value!=="left"&&value!=="right")return false;setSide(value);return true;},
      close(){setCloseRequest(n=>n+1);},
      replySend(key:unknown,result:unknown){
        if(typeof key!=="string")return false;
        const record=pending.get(key);if(!record)return false;
        pending.delete(key);window.clearTimeout(record.timer);
        record.resolve(parseReceipt(result));return true;
      },
    });
    post({type:"ready"});
    return ()=>{
      document.removeEventListener("click",captureGesture,true);document.removeEventListener("keydown",captureGesture,true);
      window.clearInterval(interval);
      menus.disconnect();window.removeEventListener("resize",setScale);
      for(const record of pending.values()){window.clearTimeout(record.timer);record.resolve({error:"Dock closed. Check the full app."});}
      pending.clear();
      delete window.OpenBotDockHost;
    };
  });
  return <>
    <div class="dock-host-status" data-show={!fresh()?"":undefined} role="status" aria-live="polite">
      {snapshot().connected?"Waiting for fresh status":"Disconnected / awaiting host"}
    </div>
    <Show when={snapshot().mode==="overlay"&&open()}>
      <div class="dock-overlay-hint">Use OpenBot to view or send chat messages.</div>
    </Show>
    <AgentDock seats={seats()}
      available={agents().filter(a=>!keys().has(seatKey({kind:"agent",id:a.id})))}
      availableChannels={channels().filter(c=>!keys().has(seatKey({kind:"channel",id:c.id})))}
      chat={chat} onOpenChange={openChanged} onAdd={add} onRemove={remove} onMove={move}
      onSend={send} onOpenInMain={openInMain} onSelectAgent={id=>openInMain({kind:"agent",id})}
      onOpenLink={()=>undefined} onOpenSettings={()=>post({type:"settings"})} onHide={()=>post({type:"hide"})}
      agents={agents()} side={side()} closeRequest={closeRequest()} onDrag={phase=>post({type:"drag",phase})}
      onShapeChange={shape}/>
  </>;
}
document.documentElement.dataset.surface="agent-dock";
document.documentElement.dataset.openbotColorScheme="dark";
document.documentElement.dataset.dockMode="overlay";
installPointerFocusGuard();
const root=document.getElementById("root");
if(root)render(()=><StaticI18nProvider locale="en"><App/></StaticI18nProvider>,root);
