import {router,useGlobalSearchParams,useSegments} from "expo-router";
import {memo,type PropsWithChildren,useCallback,useMemo,useState} from "react";
import {FlatList,Modal,Pressable,StyleSheet,Text,View,useWindowDimensions} from "react-native";
import Animated,{FadeIn,FadeOut,LinearTransition,ReduceMotion} from "react-native-reanimated";
import Svg,{Circle} from "react-native-svg";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {BloubAvatarPreview} from "@/features/agents/components/bloub-avatar";
import {ChannelAvatar} from "@/features/channels/components/channel-avatar";
import {InfPanel} from "@/features/agents/components/inf-panel";
import {useChannels} from "@/features/channels/components/use-channels";
import {useAgentListActivity,useAgentListUnreadCount} from "@/features/workspace/components/use-agent-activity";
import {type MobileAgent,useMobileWorkspaceSelector} from "@/features/workspace/context/mobile-workspace-context";
import {agentActivityMood} from "@/features/workspace/model/agent-activity";
import {contextUsageRatio,useLocalBoardContext,useLocalBoardOutcome,useLocalBoardSync} from "@/features/workspace/model/local-board-sync";
import {showsOnline} from "@/features/workspace/model/server-status";
import {useColumnWidth} from "@/shared/components/adaptive-split";
import {useReducedMotion} from "@/shared/lib/motion";
import {useDesktopPalette,type DesktopPalette} from "./desktop-palette";
import {desktopDockMetrics,desktopCanShow,desktopGroupState} from "./desktop-metrics";
import {DesktopDockControls} from "./desktop-dock-controls";
import {OfficialDockWeb} from "./official-dock-web";

const transition=LinearTransition.duration(180).reduceMotion(ReduceMotion.System);
const TokenRing=memo(function TokenRing({serverId,agentId,ready,p}:{serverId:string;agentId:string;ready:boolean;p:DesktopPalette}){
 const state=useLocalBoardContext(serverId,agentId);
 const ratio=ready?contextUsageRatio(state):null;
 const color=ratio===null?p.muted:ratio>=.9?p.bad:ratio>=.75?p.wait:p.accent;
 return <View accessibilityLabel={ratio===null?"Context unknown":"Context "+Math.round(ratio*100)+" percent"} style={styles.context}>
  <Svg width={34} height={34} style={StyleSheet.absoluteFill}><Circle cx={17} cy={17} r={14} stroke={p.border} fill="none" strokeWidth={3}/>{ratio!==null?<Circle cx={17} cy={17} r={14} stroke={color} strokeWidth={3} fill="none" strokeLinecap="round" strokeDasharray={[Math.PI*28,Math.PI*28]} strokeDashoffset={Math.PI*28*(1-ratio)} rotation="-90" origin="17,17"/>:null}</Svg>
  <Text style={{fontSize:9,color:p.text,fontWeight:"700"}}>{ratio===null?"–":(state?.usage?.estimated?"~":"")+Math.round(ratio*100)+"%"}</Text>
 </View>;
});
const AgentDockRow=memo(function AgentDockRow({agent,ready,p,selected,onOpen}:{agent:MobileAgent;ready:boolean;p:DesktopPalette;selected:boolean;onOpen():void}){
 const activity=useAgentListActivity(agent.id),outcome=useLocalBoardOutcome(agent.serverId,agent.id),unread=useAgentListUnreadCount(agent.id);
 const phase=!ready?"unknown":activity?.phase==="waiting"?"waiting":outcome==="limited"?"limited":activity?"working":outcome??"idle";
 const color=phase==="unknown"?p.muted:phase==="working"||phase==="background"?p.good:phase==="waiting"||phase==="limited"?p.wait:phase==="failed"?p.bad:p.muted;
 const mood=!ready?"idle":phase==="failed"?"failed":phase==="completed"?"responded":phase==="limited"?"waiting":phase==="background"?"working":agentActivityMood(activity);
 return <Animated.View layout={transition}><Pressable accessibilityRole="button" accessibilityState={{selected}} onPress={onOpen} style={({pressed})=>[styles.agent,{backgroundColor:selected?p.active:pressed?p.raised:"transparent"}]}>
  <BloubAvatarPreview agentId={agent.id} serverId={agent.serverId} seed={agent.avatarSeed} hue={agent.avatarHue} color={agent.avatarColor} size={45} animateIdle={ready} mood={mood} disconnected={!ready} rings/>
  <View style={{flex:1,minWidth:0}}><Text numberOfLines={1} style={{color:p.text,fontWeight:"600",fontSize:12}}>{agent.name}</Text><View style={styles.status}><View style={[styles.dot,{backgroundColor:color}]}/><Text numberOfLines={1} style={{color,fontSize:10,flex:1}}>{phase==="unknown"?"Syncing":phase==="background"?"Subagent":phase==="working"?"Working":phase==="waiting"?"Waiting":phase==="limited"?"Limited":phase==="failed"?"Failed":"Ready"}</Text></View></View>
  {unread>0?<Text style={{color:p.accent,fontSize:10,fontWeight:"800"}}>{Math.min(unread,99)}</Text>:null}
  <TokenRing serverId={agent.serverId} agentId={agent.id} ready={ready} p={p}/>
 </Pressable></Animated.View>;
});
export function DesktopFrameDock({children,enabled}:PropsWithChildren<{enabled:boolean}>){
 const p=useDesktopPalette(),insets=useSafeAreaInsets(),reduce=useReducedMotion();
 const {width:windowWidth,height:windowHeight}=useWindowDimensions(),column=useColumnWidth(),[measured,setMeasured]=useState(0),[measuredHeight,setMeasuredHeight]=useState(0);
 const width=measured>0?measured:Math.min(column,windowWidth),metrics=desktopDockMetrics(width);
 const server=useMobileWorkspaceSelector(w=>w.activeServer),all=useMobileWorkspaceSelector(w=>w.activeAgents),hidden=useMobileWorkspaceSelector(w=>w.hiddenChannelIds);
 const local=useLocalBoardSync(server.id),ready=showsOnline(server)&&!server.resuming&&(server.kind!=="termux"||local);
 const channels=useChannels(server.id);
 const groups=useMemo(()=>channels.channels.filter(g=>!g.archived&&!hidden.includes(g.id)),[channels.channels,hidden]);
 const agents=useMemo(()=>all.filter(a=>a.serverId===server.id),[all,server.id]),byId=useMemo(()=>new Map(agents.map(a=>[a.id,a])),[agents]);
 const params=useGlobalSearchParams<{agentId?:string;channelId?:string}>();
 const segments=useSegments(),selectedAgent=segments.includes("chat" as never)&&typeof params.agentId==="string"?params.agentId:null;
 const selectedGroup=segments.includes("channel" as never)&&typeof params.channelId==="string"?params.channelId:null;
 const group=groups.find(g=>g.id===selectedGroup);
 const [expanded,setExpanded]=useState(false),[drawer,setDrawer]=useState(false),[inf,setInf]=useState(false),[overlay,setOverlay]=useState(false);
 const visible=desktopCanShow(enabled);
 const ordered=useMemo(()=>group?[...agents.filter(a=>group.members.some(m=>m.agentId===a.id)),...agents.filter(a=>!group.members.some(m=>m.agentId===a.id))]:agents,[group,agents]);
 const openAgent=useCallback((id:string)=>{setDrawer(false);if(id!==selectedAgent){if(router.canDismiss())router.dismissAll();router.push({pathname:"/chat/[agentId]",params:{agentId:id}})}},[selectedAgent]);
 const openGroup=useCallback((id:string)=>{setDrawer(false);if(id!==selectedGroup){if(router.canDismiss())router.dismissAll();router.push({pathname:"/channel/[channelId]",params:{channelId:id,serverId:server.id}})}},[selectedGroup,server.id]);
 const press=(label:string,fn:()=>void)=> <Pressable accessibilityRole="button" accessibilityLabel={label} style={({pressed})=>[styles.tool,{backgroundColor:pressed?p.active:p.surface}]} onPress={fn}><Text style={{color:p.text,fontSize:11,fontWeight:"600"}}>{label}</Text></Pressable>;
 const dock=<View style={[styles.dock,{backgroundColor:p.sidebar,borderColor:p.border,paddingTop:8}]}>
  <View style={[styles.dockHeader,{borderColor:p.border}]}><View style={{flex:1}}><Text style={{color:p.text,fontWeight:"700",fontSize:13}}>Agents</Text><Text style={{color:ready?p.good:p.muted,fontSize:10}}>{ready?"● Live":"○ Syncing"} · {agents.length}</Text></View>{press("×",()=>metrics.showColumn?setExpanded(false):setDrawer(false))}</View>
  <FlatList data={ordered} keyExtractor={a=>a.id} initialNumToRender={6} maxToRenderPerBatch={6} windowSize={3} contentContainerStyle={{padding:6}} renderItem={({item})=><AgentDockRow agent={item} ready={ready} p={p} selected={item.id===selectedAgent} onOpen={()=>openAgent(item.id)}/>} ListHeaderComponent={group?<Text numberOfLines={1} style={{color:p.muted,padding:4,fontSize:10}}>#{group.name} · Members first</Text>:null} ListEmptyComponent={<Text style={{padding:10,color:p.muted,fontSize:12}}>No agents</Text>}/>
  <View style={[styles.groupPanel,{borderColor:p.border}]}><Text style={{color:p.text,fontWeight:"700",fontSize:12,padding:8}}>Group chats</Text><FlatList data={groups} keyExtractor={g=>g.id} initialNumToRender={4} maxToRenderPerBatch={4} windowSize={3} renderItem={({item})=>{const state=ready?desktopGroupState(item.activeTasks,item.openTasks):"unknown";return <Pressable onPress={()=>openGroup(item.id)} accessibilityRole="button" accessibilityState={{selected: item.id===selectedGroup}} style={[styles.group,{backgroundColor:item.id===selectedGroup?p.active:"transparent"}]}><ChannelAvatar channel={item} agents={byId} size={31} disconnected={!ready}/><View style={{flex:1,minWidth:0}}><Text numberOfLines={1} style={{color:p.text,fontWeight:"600",fontSize:11}}>#{item.name}</Text><Text style={{color:p.muted,fontSize:10}}>{state==="working"?item.activeTasks+" active":state==="waiting"?"Waiting":state==="unknown"?"Syncing":item.members.length+" members"}</Text></View>{item.unreadCount>0?<Text style={{color:p.accent,fontSize:10,fontWeight:"700"}}>{Math.min(item.unreadCount,99)}</Text>:null}</Pressable>}} ListEmptyComponent={<Text style={{color:p.muted,fontSize:10,padding:8}}>No group chats</Text>}/></View>
 </View>;
 return <View key="desktop-v6" style={[styles.frame,{backgroundColor:p.frame}]} onLayout={event=>{setMeasured(event.nativeEvent.layout.width);setMeasuredHeight(event.nativeEvent.layout.height)}}>
   <View style={[styles.detail,{backgroundColor:p.canvas}]}>
    {visible?<View style={[styles.toolbar,{backgroundColor:p.sidebar,borderColor:p.border,paddingTop:Math.max(insets.top,6)}]}>
      <View style={{flex:1,minWidth:0}}><Text numberOfLines={1} style={{color:p.text,fontSize:13,fontWeight:"700"}}>{group?"# "+group.name:agents.find(a=>a.id===selectedAgent)?.name||"OpenBot"}</Text><Text style={{color:p.muted,fontSize:9}}>Desktop · V6 · {ready?"Live":"Syncing"}</Text></View>
      {selectedAgent?<TokenRing p={p} serverId={server.id} agentId={selectedAgent} ready={ready}/>:null}
      {server.kind==="termux"?press("INF",()=>setInf(true)):null}
      {server.kind==="termux"?press("Dock",()=>setOverlay(true)):null}
      {press(metrics.showColumn&&expanded?"Dock avatars":"All agents",()=>metrics.showColumn?setExpanded(v=>!v):setDrawer(true))}
    </View>:null}
    <View style={{flex:1,minHeight:0,paddingRight:visible&&!(metrics.showColumn&&expanded)?96:0}}>{children}</View>
   </View>
   {visible&&metrics.showColumn&&expanded?<Animated.View entering={reduce?undefined:FadeIn.duration(120)} exiting={reduce?undefined:FadeOut.duration(100)} style={{width:metrics.dockWidth,borderLeftWidth:StyleSheet.hairlineWidth,borderColor:p.border}}>{dock}</Animated.View>:visible?<OfficialDockWeb agents={agents} channels={groups} serverId={server.id} serverKind={server.kind} ready={ready} onOpenAgent={openAgent} onOpenGroup={openGroup} openMore={()=>metrics.showColumn?setExpanded(true):setDrawer(true)} height={measuredHeight||windowHeight} width={width}/>:null}
   <Modal visible={visible&&!metrics.showColumn&&drawer} transparent animationType={reduce?"none":"fade"} onRequestClose={()=>setDrawer(false)}><View style={styles.backdrop}><Pressable accessibilityLabel="ปิด Dock" style={StyleSheet.absoluteFill} onPress={()=>setDrawer(false)}/><View style={{width:Math.min(windowWidth*.8,300),height:"100%",paddingTop:insets.top,backgroundColor:p.sidebar}}>{dock}</View></View></Modal>
   <InfPanel visible={visible&&inf} onClose={()=>setInf(false)} serverId={server.id}/>
   <DesktopDockControls open={visible&&overlay} onClose={()=>setOverlay(false)} serverId={server.id}/>
 </View>;
}
const styles=StyleSheet.create({frame:{flex:1,flexDirection:"row"},detail:{flex:1,minWidth:0},toolbar:{flexDirection:"row",alignItems:"center",gap:6,borderBottomWidth:StyleSheet.hairlineWidth,paddingHorizontal:10,paddingBottom:6,minHeight:41},tool:{minWidth:28,paddingHorizontal:8,height:29,alignItems:"center",justifyContent:"center",borderRadius:6},context:{width:34,height:34,alignItems:"center",justifyContent:"center"},dock:{flex:1},dockHeader:{paddingHorizontal:9,paddingBottom:8,borderBottomWidth:StyleSheet.hairlineWidth,flexDirection:"row",alignItems:"center",gap:8},agent:{paddingHorizontal:4,paddingVertical:6,borderRadius:8,flexDirection:"row",gap:5,alignItems:"center",minHeight:52},status:{flexDirection:"row",alignItems:"center",gap:4,marginTop:3},dot:{width:6,height:6,borderRadius:3},groupPanel:{maxHeight:"40%",borderTopWidth:StyleSheet.hairlineWidth,paddingHorizontal:5,paddingBottom:6},group:{padding:5,borderRadius:6,flexDirection:"row",gap:5,alignItems:"center"},rail:{width:42,borderLeftWidth:StyleSheet.hairlineWidth,alignItems:"center",paddingTop:18},backdrop:{flex:1,flexDirection:"row",justifyContent:"flex-end",backgroundColor:"#0008"}});
