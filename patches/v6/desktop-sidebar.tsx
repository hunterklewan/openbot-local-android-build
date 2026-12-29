import { router } from "expo-router";
import { memo, useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import Animated,{FadeIn,FadeOut,LinearTransition,ReduceMotion} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type {ChannelSummary} from "@openbot/contracts/ipc";
import { BloubAvatarPreview } from "@/features/agents/components/bloub-avatar";
import { ChannelAvatar } from "@/features/channels/components/channel-avatar";
import { useChannels } from "@/features/channels/components/use-channels";
import { ConnectedScreen } from "@/features/agents/screens/connected-screen";
import { openChatFromPane,useChatListPane } from "@/features/agents/components/chat-list-pane-context";
import { useAgentListActivity,useAgentListUnreadCount } from "@/features/workspace/components/use-agent-activity";
import { useMobileWorkspaceActions,useMobileWorkspaceSelector,type MobileAgent } from "@/features/workspace/context/mobile-workspace-context";
import { agentActivityMood } from "@/features/workspace/model/agent-activity";
import { useLocalBoardOutcome } from "@/features/workspace/model/local-board-sync";
import { showsOnline } from "@/features/workspace/model/server-status";
import {useSplitLayout} from "@/shared/components/adaptive-split";
import {useReducedMotion} from "@/shared/lib/motion";
import {useDesktopPalette,type DesktopPalette} from "./desktop-palette";
import {desktopGroupState} from "./desktop-metrics";

type Row={kind:"heading";id:string;name:string}|{kind:"agent";id:string;agent:MobileAgent}|{kind:"group";id:string;group:ChannelSummary};
const motion=LinearTransition.duration(180).reduceMotion(ReduceMotion.System);
function StatusDot({state,p}:{state:string;p:DesktopPalette}){return <View style={[styles.dot,{backgroundColor:state==="working"?p.good:state==="waiting"||state==="limited"?p.wait:state==="failed"?p.bad:p.muted}]}/>;}
const DesktopAgentRow=memo(function DesktopAgentRow({agent,selected,online,onPress,p}:{agent:MobileAgent;selected:boolean;online:boolean;onPress():void;p:DesktopPalette}){
 const activity=useAgentListActivity(agent.id),outcome=useLocalBoardOutcome(agent.serverId,agent.id),unread=useAgentListUnreadCount(agent.id);
 const state=!online?"unknown":activity?.phase==="waiting"?"waiting":outcome==="limited"?"limited":activity?"working":outcome??"idle";
 const mood=!online?"idle":state==="failed"?"failed":state==="completed"?"responded":state==="limited"?"waiting":state==="background"?"working":agentActivityMood(activity);
 return <Animated.View layout={motion}><Pressable accessibilityRole="button" accessibilityState={{selected}} onPress={onPress} style={({pressed})=>[styles.agentRow,{backgroundColor:selected?p.active:pressed?p.raised:"transparent"}]}>
  <BloubAvatarPreview agentId={agent.id} serverId={agent.serverId} seed={agent.avatarSeed} hue={agent.avatarHue} color={agent.avatarColor} mood={mood} disconnected={!online} animateIdle={online} size={38} rings/>
  <View style={{flex:1,minWidth:0}}><Text numberOfLines={1} style={[styles.label,{color:p.text,fontWeight:selected?"700":"500"}]}>{agent.name}</Text><Text numberOfLines={1} style={[styles.preview,{color:p.muted}]}>{!online?"Offline":state==="working"||state==="background"?"Working…":state==="waiting"?"Waiting":state==="limited"?"Limit":agent.model||agent.title||"Agent"}</Text></View>
  {unread>0?<View style={[styles.count,{backgroundColor:p.accent}]}><Text style={styles.countText}>{Math.min(unread,99)}</Text></View>:<StatusDot state={state==="background"?"working":state} p={p}/>}
 </Pressable></Animated.View>;
});
export function DesktopSidebar(){
 const mode=useSplitLayout()?.mode;
 const p=useDesktopPalette(),insets=useSafeAreaInsets(),reduced=useReducedMotion();
 const active=useMobileWorkspaceSelector(w=>w.activeServer),servers=useMobileWorkspaceSelector(w=>w.servers),all=useMobileWorkspaceSelector(w=>w.activeAgents);
 const hidden=useMobileWorkspaceSelector(w=>w.hiddenChannelIds),pins=useMobileWorkspaceSelector(w=>w.pinnedAgentIds),channelPins=useMobileWorkspaceSelector(w=>w.pinnedChannelIds);
 const {selectServer}=useMobileWorkspaceActions();
 const channels=useChannels(active.id);
 const pane=useChatListPane();
 const [query,setQuery]=useState(""),[filter,setFilter]=useState<"all"|"group"|"agent">("all"),[full,setFull]=useState(false);
 const online=showsOnline(active)&&!active.resuming;
 const groupItems=useMemo(()=>channels.channels.filter(x=>!x.archived&&!hidden.includes(x.id)),[channels.channels,hidden]);
 const agents=useMemo(()=>all.filter(a=>a.serverId===active.id),[all,active.id]);
 const byId=useMemo(()=>new Map(agents.map(a=>[a.id,a])),[agents]);
 const rows=useMemo(()=>{
   const needle=query.trim().toLowerCase(),match=(v:string)=>!needle||v.toLowerCase().includes(needle);
   const groups=filter!=="agent"?groupItems.filter(g=>match(g.name)):[];
   const people=filter!=="group"?agents.filter(a=>match(a.name)):[];
   const r:Row[]=[];
   const pinned=[...groups.filter(g=>channelPins.includes(g.id)).map(g=>({kind:"group" as const,id:"group:"+g.id,group:g})),...people.filter(a=>pins.includes(a.id)).map(a=>({kind:"agent" as const,id:"agent:"+a.id,agent:a}))];
   if(pinned.length)r.push({kind:"heading",id:"heading:pinned",name:"PINNED"},...pinned);
   const g=groups.filter(g=>!channelPins.includes(g.id));if(g.length)r.push({kind:"heading",id:"heading:groups",name:"CHANNELS"},...g.map(group=>({kind:"group" as const,id:"group:"+group.id,group})));
   const a=people.filter(a=>!pins.includes(a.id));if(a.length)r.push({kind:"heading",id:"heading:agents",name:"PEOPLE"},...a.map(agent=>({kind:"agent" as const,id:"agent:"+agent.id,agent})));
   return r;
 },[groupItems,agents,pins,channelPins,query,filter]);
 const navigate=(id:string,kind:"agent"|"group")=>{
   const go=()=>kind==="agent"?router.push({pathname:"/chat/[agentId]",params:{agentId:id}}):router.push({pathname:"/channel/[channelId]",params:{channelId:id,serverId:active.id}});
   if(pane)openChatFromPane(pane,id,go);else go();
 };
 if(mode==="rail")return <ConnectedScreen variant="pane"/>;
 if(full)return <View style={{flex:1,backgroundColor:p.sidebar}}><Pressable style={[styles.fullBack,{backgroundColor:p.active}]} accessibilityRole="button" onPress={()=>setFull(false)}><Text style={{color:p.text,fontWeight:"700"}}>‹ Desktop sidebar</Text></Pressable><ConnectedScreen variant="pane"/></View>;
 const icon=(label:string,onPress:()=>void)=> <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({pressed})=>[styles.icon,{backgroundColor:pressed?p.active:"transparent"}]}><Text style={{color:p.text,fontSize:17}}>{label}</Text></Pressable>;
 return <View style={[styles.container,{backgroundColor:p.sidebar,paddingTop:Math.max(insets.top,8),paddingBottom:insets.bottom}]}>
  <View style={[styles.serverRail,{backgroundColor:p.frame,borderColor:p.border}]}>
   <Text style={[styles.brand,{color:p.text}]}>OB</Text>
   <FlatList data={servers} keyExtractor={s=>s.id} renderItem={({item})=><Pressable accessibilityRole="button" accessibilityState={{selected:item.id===active.id}} accessibilityLabel={item.name} onPress={()=>{if(item.id!==active.id){if(router.canDismiss())router.dismissAll();selectServer(item.id);}}} style={[styles.serverButton,{backgroundColor:item.id===active.id?p.active:p.surface,borderColor:item.id===active.id?p.accent:p.border}]}>
     <Text numberOfLines={1} style={{color:p.text,fontWeight:"700",fontSize:15}}>{item.name.slice(0,2).toUpperCase()}</Text><View style={[styles.serverDot,{backgroundColor:showsOnline(item)&&!item.resuming?p.good:p.muted}]}/>
   </Pressable>}/>
   {icon("+",()=>router.push("/add-server"))}{icon("⚙",()=>router.push("/settings"))}
  </View>
  <View style={{flex:1,minWidth:0}}>
   <View style={[styles.top,{borderColor:p.border}]}>
    <Text style={[styles.serverTitle,{color:p.text}]} numberOfLines={1}>{active.name||"OpenBot"}</Text>
    {icon("⋯",()=>setFull(true))}
   </View>
   <View style={{paddingHorizontal:8,gap:8,paddingBottom:8}}>
    <View style={[styles.search,{backgroundColor:p.surface,borderColor:p.border}]}><Text style={{color:p.muted,fontSize:14}}>⌕</Text><TextInput accessibilityLabel="ค้นหา Agent หรือกลุ่ม" value={query} onChangeText={setQuery} placeholder="Search chats" placeholderTextColor={p.muted} autoCorrect={false} style={{flex:1,color:p.text,fontSize:13,padding:0}}/></View>
    <View style={[styles.tabs,{backgroundColor:p.surface}]}>{(["all","group","agent"] as const).map(key=><Pressable accessibilityRole="button" accessibilityState={{selected:filter===key}} key={key} onPress={()=>setFilter(key)} style={[styles.tab,{backgroundColor:filter===key?p.active:"transparent"}]}><Text style={{color:filter===key?p.text:p.muted,fontSize:10,fontWeight:"600"}}>{key==="all"?"All":key==="group"?"Groups":"Agents"}</Text></Pressable>)}</View>
   </View>
   <FlatList data={rows} keyExtractor={item=>item.id} initialNumToRender={10} maxToRenderPerBatch={8} windowSize={5} contentContainerStyle={{paddingHorizontal:6,paddingBottom:12}} ListEmptyComponent={<Text style={{color:p.muted,padding:12,fontSize:12}}>No chats</Text>} renderItem={({item})=>{
     if(item.kind==="heading")return <View style={styles.section}><Text style={{color:p.muted,fontWeight:"700",fontSize:10,letterSpacing:.6}}>{item.name}</Text>{item.name==="CHANNELS"?icon("+",()=>router.push({pathname:"/add-channel",params:{serverId:active.id}})):item.name==="PEOPLE"?icon("+",()=>router.push("/add-agent")):null}</View>;
     if(item.kind==="agent")return <DesktopAgentRow agent={item.agent} selected={pane?.selectedChatId===item.agent.id} online={online} onPress={()=>navigate(item.agent.id,"agent")} p={p}/>;
     const group=item.group,state=online?desktopGroupState(group.activeTasks,group.openTasks):"unknown",selected=pane?.selectedChatId===group.id;
     return <Animated.View layout={motion} entering={reduced?undefined:FadeIn.duration(150)} exiting={reduced?undefined:FadeOut.duration(120)}><Pressable accessibilityRole="button" accessibilityState={{selected}} onPress={()=>navigate(group.id,"group")} style={({pressed})=>[styles.agentRow,{backgroundColor:selected?p.active:pressed?p.raised:"transparent"}]}>
       <ChannelAvatar channel={group} agents={byId} size={36} disconnected={!online}/>
       <View style={{flex:1,minWidth:0}}><Text numberOfLines={1} style={[styles.label,{color:p.text,fontWeight:selected?"700":"500"}]}># {group.name}</Text><Text numberOfLines={1} style={[styles.preview,{color:p.muted}]}>{state==="working"?group.activeTasks+" active":state==="waiting"?"Queued / waiting":group.members.length+" members"}</Text></View>
       {group.unreadCount>0?<View style={[styles.count,{backgroundColor:p.accent}]}><Text style={styles.countText}>{Math.min(group.unreadCount,99)}</Text></View>:<StatusDot state={state} p={p}/>}
     </Pressable></Animated.View>;
   }}/>
   <View style={[styles.bottom,{borderColor:p.border}]}>
     <View style={[styles.dot,{backgroundColor:online?p.good:p.muted}]}/><Text style={{flex:1,color:p.muted,fontSize:10}} numberOfLines={1}>{online?"Local workspace online":"Offline / connecting"}</Text>
     <Text style={{color:p.muted,fontSize:9}}>V6</Text>
   </View>
  </View>
 </View>;
}
const styles=StyleSheet.create({container:{flex:1,flexDirection:"row"},serverRail:{width:56,borderRightWidth:StyleSheet.hairlineWidth,alignItems:"center",paddingVertical:9,gap:8},brand:{fontWeight:"800",fontSize:13,paddingVertical:8},serverButton:{width:43,height:43,borderRadius:13,borderWidth:1,alignItems:"center",justifyContent:"center",marginBottom:8},serverDot:{width:7,height:7,borderRadius:4,position:"absolute",bottom:3,right:3},top:{height:42,flexDirection:"row",alignItems:"center",paddingHorizontal:10,gap:4},serverTitle:{flex:1,fontWeight:"700",fontSize:14},icon:{width:27,height:27,borderRadius:7,alignItems:"center",justifyContent:"center"},search:{borderWidth:1,borderRadius:8,paddingHorizontal:8,height:32,flexDirection:"row",alignItems:"center",gap:6},tabs:{borderRadius:8,flexDirection:"row",padding:3,gap:2},tab:{flex:1,borderRadius:5,alignItems:"center",paddingVertical:6},section:{height:34,paddingHorizontal:7,flexDirection:"row",alignItems:"center",justifyContent:"space-between"},agentRow:{minHeight:44,borderRadius:8,paddingHorizontal:6,paddingVertical:4,flexDirection:"row",gap:6,alignItems:"center"},label:{fontSize:12},preview:{fontSize:10,marginTop:1},dot:{width:6,height:6,borderRadius:3},count:{borderRadius:9,paddingHorizontal:5,minWidth:17,height:17,alignItems:"center",justifyContent:"center"},countText:{color:"white",fontSize:10,fontWeight:"700"},bottom:{borderTopWidth:StyleSheet.hairlineWidth,paddingHorizontal:8,paddingVertical:10,flexDirection:"row",alignItems:"center",gap:5},fullBack:{padding:9}});
