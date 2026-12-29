// Host for original OpenBot 0.97 AgentDock bundle. The upstream Solid component, CSS, and motion
// are built unmodified into app assets. Only this native bridge adapts OpenBot Local data and actions.
import {useCallback,useEffect,useMemo,useRef,useState,useSyncExternalStore} from "react";
import {AppState,Pressable,StyleSheet,Text,View} from "react-native";
import {WebView,type WebViewMessageEvent} from "react-native-webview";
import * as SecureStore from "expo-secure-store";
import type {ChannelSummary,ConversationMessage} from "@openbot/contracts/ipc";
import {type MobileAgent,useMobileWorkspaceActions,useMobileWorkspaceSelector} from "@/features/workspace/context/mobile-workspace-context";
import {useDesktopPalette} from "./desktop-palette";
import {readLocalTermuxServers} from "@/features/workspace/model/local-termux-server";
import {useLocalBoardOutcomes} from "@/features/workspace/model/local-board-sync";
import {useUniwind} from "uniwind";
import {desktopGroupState} from "./desktop-metrics";
import {DOCK_WIDTH,PANEL_WIDTH,PANEL_HEIGHT,PANEL_GAP,dockHeight} from "./official-dock-motion";

type Seat={kind:"agent"|"channel";id:string};
type WireMessage={id:string;author:"you"|"agent";body:string;time:string};
const LOCAL_ASSET="file:///android_asset/openbot-dock/index.html";
const EMPTY_ACTIVITY={};
const bounded=(s:unknown,limit:number)=>typeof s==="string"?s.slice(0,limit):"";
function visibleMessages(items:readonly ConversationMessage[]):WireMessage[]{
 return items.filter(m=>(m.author==="user"||m.author==="assistant"||m.author==="agent")&&(!m.itemType||m.itemType==="text"||m.itemType==="error")&&typeof m.text==="string").slice(-24).map(m=>({id:m.id,author:m.author==="user"?"you":"agent",body:m.text.slice(0,8000),time:new Date(m.createdAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}));
}
export function OfficialDockWeb({agents,channels,ready,serverId,onOpenAgent,onOpenGroup,openMore,height,width,serverKind}:{agents:readonly MobileAgent[];channels:readonly ChannelSummary[];ready:boolean;serverId:string;onOpenAgent(id:string):void;onOpenGroup(id:string):void;openMore():void;height:number;width:number;serverKind:string}){
 const p=useDesktopPalette(),workspace=useMobileWorkspaceActions(),live=useMobileWorkspaceSelector(w=>w.liveState),outcomes=useLocalBoardOutcomes(serverId);
 const {theme}=useUniwind();
 const [observed,setObserved]=useState(0);
 const activity=useSyncExternalStore(live.subscribe,()=>live.get().activityByServer[serverId]??EMPTY_ACTIVITY) as Record<string,{phase?:string;reason?:string}>;
 const unread=useSyncExternalStore(live.subscribe,()=>live.get().unreadCounts);
 const ref=useRef<WebView>(null),sent=useRef(new Set<string>());
 const [appActive,setAppActive]=useState(AppState.currentState==="active");
 const [loaded,setLoaded]=useState(false),[failed,setFailed]=useState(false),[seat,setSeat]=useState<Seat|null>(null),[chat,setChat]=useState<WireMessage[]>([]);
 const [dockSeats,setDockSeats]=useState<Seat[]|undefined>(undefined),[dockHidden,setDockHidden]=useState(false);
 const seatKey="openbot.v6.dock."+serverId.replace(/[^A-Za-z0-9._-]/g,"_").slice(0,120);
 useEffect(()=>{const sub=AppState.addEventListener("change",value=>{setAppActive(value==="active");if(value!=="active"){setLoaded(false);setSeat(null);setChat([]);}});return()=>sub.remove()},[]);
 useEffect(()=>{let disposed=false;setSeat(null);setChat([]);setDockSeats(undefined);setObserved(0);sent.current.clear();
  void SecureStore.getItemAsync(seatKey).then(raw=>{if(disposed||!raw)return;try{const saved=JSON.parse(raw);if(Array.isArray(saved))setDockSeats(saved.filter(s=>s&&(s.kind==="agent"||s.kind==="channel")&&typeof s.id==="string").slice(0,24))}catch{}}).catch(()=>{});
  return()=>{disposed=true};
 },[serverId,seatKey]);
 useEffect(()=>{
   if(!ready||!appActive){setObserved(0);return}
   if(serverKind!=="termux"){setObserved(Date.now());return}
   let disposed=false;
   const check=async()=>{
     try {
       const config=(await readLocalTermuxServers()).find(row=>row.id===serverId);
       if(!config)return;
       const response=await fetch(config.url+"/api/agents",{headers:{authorization:"Bearer "+config.token,accept:"application/json"}});
       if(!response.ok)throw new Error("offline");
       const info=await response.json();
       if(!Array.isArray(info.agents))throw new Error("invalid");
       if(!disposed)setObserved(Date.now());
     }catch{if(!disposed)setObserved(0)}
   };
   void check();const timer=setInterval(()=>void check(),12000);
   return()=>{disposed=true;clearInterval(timer)};
 },[ready,appActive,serverKind,serverId]);
 useEffect(()=>{if(ready&&appActive&&serverKind!=="termux")setObserved(Date.now())},[activity,ready,appActive,serverKind]);
 useEffect(()=>{
   let disposed=false;
   setChat([]);
   if(!seat||!ready)return;
   const id=seat.id;
   if(seat.kind==="agent"){
     const store=workspace.conversationStore,read=()=>{if(!disposed)setChat(visibleMessages(store.get(id)?.messages??[]))};
     const unsub=store.subscribe(id,read);void workspace.loadConversation(id,serverId).then(read).catch(()=>{if(!disposed)setChat([])});
     read();return()=>{disposed=true;unsub()};
   }
   const store=workspace.channelStore,read=()=>{if(!disposed)setChat(visibleMessages((store.get(serverId).pages.get(id)?.messages??[]).map(m=>m.message)))};
   const unobserve=store.observe(serverId,id),unsub=store.subscribe(serverId,read);read();return()=>{disposed=true;unobserve();unsub()};
 },[seat?.id,seat?.kind,serverId,ready,workspace]);
 // Read-only projection of this active workspace. The offline WebView receives no auth tokens or arbitrary file paths.
 const agentRows=useMemo(()=>agents.map(a=>({id:a.id,name:a.name,state:!ready?"unknown":activity[a.id]?.phase==="waiting"?"waiting":outcomes[a.id]==="limited"?"limited":activity[a.id]||outcomes[a.id]==="background"?"working":outcomes[a.id]??"idle",wait:activity[a.id]?.phase==="waiting"?activity[a.id]?.reason:null,unread:unread[a.id]??0,avatarSeed:a.avatarSeed,avatarHue:a.avatarHue,avatarColor:a.avatarColor})),[agents,activity,outcomes,ready,unread]);
 const channelRows=useMemo(()=>channels.map(c=>({id:c.id,name:c.name,state:ready?desktopGroupState(c.activeTasks,c.openTasks):"unknown",unread:c.unreadCount,memberAgentIds:c.members.map(m=>m.agentId)})),[channels,ready]);
 const snapshot=useMemo(()=>({connected:ready&&observed>0,observedAtMs:observed,colorScheme:theme==="light"?"light":"dark",agents:agentRows,channels:channelRows,side:"right",mode:"in-app",...(dockSeats!==undefined?{seats:dockSeats}:{}),chats:seat?[{...seat,messages:chat,working:seat.kind==="agent"?agentRows.find(a=>a.id===seat.id)?.state==="working":channelRows.find(c=>c.id===seat.id)?.state==="working"}]:[]}),[ready,observed,theme,agentRows,channelRows,seat,chat,dockSeats]);
 const inject=(expr:string)=>ref.current?.injectJavaScript(expr+";true;");
 useEffect(()=>{if(loaded&&!failed)inject("window.OpenBotDockHost?.applySnapshot("+JSON.stringify(snapshot).replace(/</g,"\\u003c")+")")},[snapshot,loaded,failed]);
 const allowed=useCallback((v:unknown):Seat|null=>{
   if(!v||typeof v!=="object")return null;
   const q=v as Record<string,unknown>;if(typeof q.id!=="string"||q.id.length>300)return null;
   if(q.kind==="agent"&&agents.some(a=>a.id===q.id))return {kind:"agent",id:q.id};
   if(q.kind==="channel"&&channels.some(g=>g.id===q.id))return {kind:"channel",id:q.id};return null;
 },[agents,channels]);
 const openNative=(s:Seat)=>{setSeat(null);if(s.kind==="agent")onOpenAgent(s.id);else onOpenGroup(s.id);};
 const message=async(e:WebViewMessageEvent)=>{
   if(e.nativeEvent.data.length>50000)return;
   let m:Record<string,unknown>;try{m=JSON.parse(e.nativeEvent.data);if(!m||typeof m!=="object")return;}catch{return}
   if(m.type==="ready"){setLoaded(true);return;}
   if(m.type==="hide"){setDockHidden(true);setSeat(null);return;}
   if(m.type==="openChanged"){setSeat(m.seat===null?null:allowed(m.seat));return;}
   if(m.type==="openInMain"){const s=allowed(m.seat);if(s)openNative(s);return;}
   if(m.type==="settings"){openMore();return;}
   if(m.type==="seats"&&Array.isArray(m.seats)){
       if(!loaded||observed===0||agents.length+channels.length===0)return;
       const next=m.seats.map(allowed).filter((x):x is Seat=>x!==null).slice(0,24);
       // Do not rewrite the current selection or storage in response to an identical host echo.
       if(JSON.stringify(next)!==JSON.stringify(dockSeats)){setDockSeats(next);void SecureStore.setItemAsync(seatKey,JSON.stringify(next)).catch(()=>{});}
       return;
     }
   if(m.type==="send"){
     const requestId=bounded(m.requestId,100),s=allowed(m.seat),text=typeof m.text==="string"&&m.text.length<=30000?m.text.trim():"";
     if(!requestId||sent.current.has(requestId))return;
     sent.current.add(requestId); if(sent.current.size>256) {const first=sent.current.values().next().value;if(first)sent.current.delete(first);}
     const reply=(value:object)=>inject("window.OpenBotDockHost?.replySend("+JSON.stringify(requestId)+","+JSON.stringify(value).replace(/</g,"\\u003c")+")");
     // Only this explicit composer event, for an open verified seat and current server, is accepted.
     // Group sends use the full native chat because the older channel API does not return the sent message ID.
     if(!ready||observed===0||Date.now()-observed>30000||AppState.currentState!=="active"||!seat||!s||s.kind!==seat.kind||s.id!==seat.id||!text){reply({error:"Open the chat in OpenBot before sending."});return;}
     if(s.kind!=="agent"){reply({error:"Open the group in OpenBot to send."});openNative(s);return;}
     const agent=agents.find(a=>a.id===s.id);
     if(!agent?.model||/max[^a-z0-9]*plus/i.test(String(agent.model))){reply({error:"Choose an allowed model in the main chat first."});return;}
     try{const messageId=await workspace.sendMessage(s.id,text,[],null,serverId);reply({messageId});}
     catch{reply({error:"Delivery uncertain. Check your main chat before trying again."});}
     return;
   }
 };
 if(!appActive)return null;
 if(failed||dockHidden)return <Pressable style={[styles.restore,{backgroundColor:p.surface}]} onPress={()=>{setDockHidden(false);if(failed)openMore()}}><Text style={{color:p.text,fontSize:10}}>{failed?"Dock unavailable":"◂ Dock"}</Text></Pressable>;
 const compactHeight=Math.min(height,Math.max(160,dockHeight(Math.min(8,dockSeats?.length??Math.min(3,agents.length)))+40));
 const expanded=seat!==null,w=expanded?Math.min(width,PANEL_WIDTH+PANEL_GAP+DOCK_WIDTH):DOCK_WIDTH+8,h=expanded?Math.min(height,PANEL_HEIGHT+64):compactHeight;
 return <View pointerEvents="box-none" style={[styles.root,{width:w,height:h,top:Math.max(0,(height-h)/2)}]}>
  <WebView ref={ref} source={{uri:LOCAL_ASSET}} originWhitelist={["file://*"]} onShouldStartLoadWithRequest={r=>r.url===LOCAL_ASSET||r.url==="about:blank"} onMessage={message}
   javaScriptEnabled domStorageEnabled={false} incognito allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false} mixedContentMode="never" javaScriptCanOpenWindowsAutomatically={false} setSupportMultipleWindows={false}
   style={{backgroundColor:"transparent",flex:1}} containerStyle={{backgroundColor:"transparent"}} overScrollMode="never" scrollEnabled={false} onError={()=>setFailed(true)} onHttpError={()=>setFailed(true)}
  />
 </View>;
}
const styles=StyleSheet.create({root:{position:"absolute",right:0,zIndex:90,elevation:4,backgroundColor:"transparent"},restore:{position:"absolute",right:0,top:"45%",padding:10,borderRadius:10,zIndex:90}});
