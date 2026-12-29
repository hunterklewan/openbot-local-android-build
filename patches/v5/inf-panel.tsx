import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useThemeColor } from "heroui-native/hooks";
import Svg, { Circle } from "react-native-svg";
import { BloubAvatarPreview } from "@/features/agents/components/bloub-avatar";
import { readLocalTermuxServers } from "@/features/workspace/model/local-termux-server";

type Session={id:string;title:string;directory:string;model?:{providerID:string;id:string}|null;outcome?:string|null;state?:"working"|"idle"};
type Detail={session:Session;state:{state:"working"|"idle"};messages:{items:{id:string;role:string;text:string}[]};context:{usedTokens:number;windowTokens:number;source:string}|null};
type Folders={path:string;home:string;parentPath:string|null;entries:{name:string;path:string}[]};
type Connection={connected:boolean;version?:string;directory?:string;writeEnabled?:boolean};
export function InfPanel({visible,onClose,serverId}:{visible:boolean;onClose():void;serverId:string}) {
 const [background,foreground,muted]=useThemeColor(["background","foreground","muted"]);
 const [endpoint,setEndpoint]=useState("http://127.0.0.1:");
 const [credential,setCredential]=useState("");
 const [mode,setMode]=useState<"code"|"token">("code");
 const [project,setProject]=useState("");
 const [folders,setFolders]=useState<Folders|null>(null);
 const [connection,setConnection]=useState<Connection|null>(null);
 const [sessions,setSessions]=useState<Session[]>([]);
 const [selected,setSelected]=useState<string|null>(null);
 const [detail,setDetail]=useState<Detail|null>(null);
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 const op=useRef(0), active=useRef(false);
 useEffect(()=>{op.current++;setConnection(null);setSessions([]);setSelected(null);setDetail(null);setCredential("");setProject("");setFolders(null);},[serverId]);
 const request=useCallback(async(path:string,body?:object) => {
   const config=(await readLocalTermuxServers()).find(item=>item.id===serverId);
   if(!config) throw new Error("ไม่พบ OpenBot Local server");
   // The endpoint is the saved authenticated OpenBot Termux server; never send the credential to an INF URL from RN.
   const res=await fetch(config.url+path,{method:body?"POST":"GET",headers:{authorization:"Bearer "+config.token,"content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
   const result=await res.json();
   if(!res.ok) throw new Error(typeof result.message==="string"?result.message:"เชื่อมต่อไม่ได้ ("+res.status+")");
   return result;
 },[serverId]);
 const perform=useCallback(async(fn:(ticket:number)=>Promise<void>)=>{
   if(active.current)return;active.current=true;const ticket=++op.current;setBusy(true);setError("");
   try{await fn(ticket)}catch(e){if(ticket===op.current){setError(e instanceof Error?e.message:"เชื่อมต่อไม่ได้");setDetail(null);setSessions(rows=>rows.map(row=>({...row,state:undefined})));}}
   finally{active.current=false;if(ticket===op.current)setBusy(false)}
 },[]);
 const refresh=useCallback(async()=> {
   if(active.current)return;
   await perform(async ticket=>{
     const state:Connection=await request("/api/inf/state");
     if(ticket!==op.current)return;
     setConnection(state);
     if(!state.connected){setSessions([]);setDetail(null);return}
     const page=await request("/api/inf/sessions",{});
     if(ticket!==op.current)return;
     setSessions(Array.isArray(page.items)?page.items:[]);
     if(selected && page.items.some((row:Session)=>row.id===selected)) {
       const result=await request("/api/inf/detail",{id:selected});
       if(ticket===op.current)setDetail(result);
     } else setDetail(null);
   });
 },[perform,request,selected]);
 useEffect(()=>{if(!visible){op.current++;setCredential("");setError("");setBusy(false);return}void refresh();},[visible,serverId,refresh]);
 useEffect(()=>{if(!visible||!connection?.connected)return;const timer=setInterval(()=>void refresh(),7000);return ()=>clearInterval(timer)},[visible,connection?.connected,refresh]);
 const browse=(path:string|null)=>perform(async ticket=>{const result=await request("/api/inf/projects",{path});if(ticket===op.current)setFolders(result)});
 const connect=()=>perform(async ticket=>{
   const result=await request("/api/inf/connect",{endpoint,credential,mode,project,confirmed:true});
   if(ticket===op.current){setCredential("");setConnection(result);setSelected(null);setDetail(null);setFolders(null);const page=await request("/api/inf/sessions",{});if(ticket===op.current)setSessions(page.items??[]);}
 });
 const disconnect=()=>perform(async ticket=>{await request("/api/inf/disconnect",{});if(ticket===op.current){setConnection({connected:false});setSessions([]);setSelected(null);setDetail(null);setCredential("")}});
 const button=(label:string,call:()=>void,disabled=false)=><Pressable disabled={disabled} onPress={call} style={[styles.button,{opacity:disabled?0.4:1}]}><Text style={styles.buttonText}>{label}</Text></Pressable>;
 const ratio=detail?.context&&detail.context.windowTokens>0?Math.min(1,detail.context.usedTokens/detail.context.windowTokens):null;
 return <Modal visible={visible} animationType="fade" onRequestClose={onClose}><View style={[styles.panel,{backgroundColor:background}]}>
   <View style={styles.header}><View style={{flex:1}}><Text style={styles.title}>OPENBOT • INF ENGINE</Text><Text style={{color:"#d1d5db"}}>{connection?.connected?"● เชื่อมต่อแล้ว • "+connection.version:"○ ยังไม่เชื่อมต่อ"}</Text></View>{button("ปิด",onClose)}</View>
   {error?<Text accessibilityRole="alert" style={styles.error}>{error}</Text>:null}
   {!connection?.connected?<FlatList data={folders?.entries??[]} keyExtractor={x=>x.path} ListHeaderComponent={<View style={{gap:10}}>
     <Text style={{color:foreground}}>เชื่อม native INF service เฉพาะบนเครื่องเดียวกัน</Text>
     <TextInput autoCapitalize="none" autoCorrect={false} value={endpoint} onChangeText={setEndpoint} placeholder="http://127.0.0.1:PORT" placeholderTextColor={muted} style={[styles.input,{color:foreground}]}/>
     <View style={styles.row}>{button(mode==="code"?"● Pairing code":"Pairing code",()=>setMode("code"))}{button(mode==="token"?"● Local server token":"Local server token",()=>setMode("token"))}</View>
     <TextInput secureTextEntry value={credential} onChangeText={setCredential} autoCapitalize="none" autoCorrect={false} placeholder="รหัสเชื่อมต่อใน INF (ไม่ใช่ API key)" placeholderTextColor={muted} style={[styles.input,{color:foreground}]}/>
     <Text style={{color:foreground}}>โปรเจกต์: {project||"ยังไม่ได้เลือก"}</Text>
     <View style={styles.row}>{button("เลือกโฟลเดอร์",()=>void browse(null),busy)}{folders?button("ใช้โฟลเดอร์นี้",()=>{setProject(folders.path);setFolders(null)},busy||folders.path===folders.home):null}</View>
     {folders?<Text style={{color:muted}}>{folders.path}</Text>:null}
     {folders?.parentPath?button("⬆ โฟลเดอร์ก่อนหน้า",()=>void browse(folders.parentPath),busy):null}
     {button("จับคู่และตรวจเซิร์ฟเวอร์",()=>void connect(),busy||!credential||!project)}
     <Text style={{color:muted}}>ยังไม่ส่งงานหรือเปลี่ยนโมเดลจนกว่า policy ของ engine ผ่านการทดสอบจริง</Text>
   </View>} renderItem={({item})=><Pressable onPress={()=>void browse(item.path)} style={styles.folder}><Text style={{color:foreground}}>📁 {item.name}</Text></Pressable>}/>
   :<View style={{flex:1}}>
     <View style={styles.row}><Text numberOfLines={1} style={{color:foreground,flex:1}}>{connection.directory}</Text>{button("รีเฟรช",()=>void refresh(),busy)}{button("ตัดการเชื่อมต่อ",()=>void disconnect(),busy)}</View>
     <View style={styles.content}>
       <FlatList style={{flex:1,maxWidth:320}} data={sessions} keyExtractor={s=>s.id} ListEmptyComponent={<Text style={{color:muted}}>ไม่มี session ในโปรเจกต์ที่เลือก</Text>} renderItem={({item})=><Pressable onPress={()=>{setSelected(item.id);setDetail(null)}} style={[styles.folder,{flexDirection:"row",gap:10,alignItems:"center",backgroundColor:selected===item.id?"#6366f122":"transparent"}]}>
         <BloubAvatarPreview seed={item.id} hue={null} size={42} rings mood={item.state==="working"?"working":item.outcome==="failed"?"failed":item.outcome==="succeeded"?"responded":"idle"} disconnected={!item.state} animateIdle={false}/><View style={{flex:1}}><Text numberOfLines={1} style={{color:foreground,fontWeight:"700"}}>{item.title||item.id}</Text><Text numberOfLines={1} style={{color:muted}}>{item.model?.id||"ไม่ทราบโมเดล"} · {item.state==="working"?"กำลังทำงาน":item.state==="idle"?"ว่าง":"ยังไม่ทราบสถานะ"}</Text></View>
       </Pressable>}/>
       <View style={{flex:2,minWidth:0,paddingLeft:12}}>
         {detail?<><View style={styles.row}>
           <Text style={{color:foreground,flex:1,fontWeight:"700"}}>{detail.session.title} · {detail.state.state==="working"?"กำลังทำงาน":"ว่าง"}</Text>
           <View style={{width:48,height:48,alignItems:"center",justifyContent:"center"}}><Svg width={48} height={48} style={StyleSheet.absoluteFill}><Circle cx={24} cy={24} r={20} stroke="#a78bfa33" strokeWidth={4} fill="none"/>{ratio!==null?<Circle cx={24} cy={24} r={20} stroke="#a78bfa" strokeWidth={4} fill="none" strokeDasharray={Math.PI*40} strokeDashoffset={Math.PI*40*(1-ratio)} rotation="-90" origin="24,24"/>:null}</Svg><Text style={{color:foreground,fontSize:11,fontWeight:"700"}}>{ratio===null?"–":Math.round(ratio*100)+"%"}</Text></View>
         </View><FlatList data={[...detail.messages.items].reverse()} keyExtractor={m=>m.id} renderItem={({item})=><View style={[styles.message,{backgroundColor:item.role==="user"?"#6366f122":"#64748b15"}]}><Text style={{color:muted,fontWeight:"700"}}>{item.role==="user"?"คุณ":"INF"}</Text><Text selectable style={{color:foreground}}>{item.text}</Text></View>}/></>:<Text style={{color:muted}}>เลือก Session เพื่อดูสถานะและแชตจริง</Text>}
         <Text style={{color:muted}}>โหมดตรวจสอบ: ยังไม่เปิดส่งข้อความจนกว่าจะยืนยัน policy ฝั่ง INF</Text>
       </View>
     </View>
   </View>}
 </View></Modal>;
}
const styles=StyleSheet.create({panel:{flex:1,padding:16,paddingTop:28,gap:12},header:{flexDirection:"row",alignItems:"center",gap:12,padding:12,borderRadius:14,backgroundColor:"#1d2440"},title:{color:"#f5f3ff",fontSize:18,fontWeight:"800"},row:{flexDirection:"row",alignItems:"center",gap:8},content:{flex:1,flexDirection:"row"},button:{backgroundColor:"#373572",paddingHorizontal:12,paddingVertical:10,borderRadius:10},buttonText:{color:"#f5f3ff",fontWeight:"700",fontSize:12},input:{borderWidth:1,borderColor:"#818cf8",borderRadius:10,padding:10},folder:{padding:11,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:"#818cf844"},message:{marginVertical:5,borderRadius:12,padding:10,gap:6},error:{color:"#f87171",fontSize:13}});
