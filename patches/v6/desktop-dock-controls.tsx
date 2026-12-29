import {useCallback,useEffect,useState} from "react";
import {AppState,Modal,NativeModules,Platform,Pressable,StyleSheet,Text,View} from "react-native";
import {readLocalTermuxServers} from "@/features/workspace/model/local-termux-server";
import {useDesktopPalette} from "./desktop-palette";

type DockState={supported:boolean;permissionGranted:boolean;running:boolean;enabled:boolean;sourceStatus?:string};
type NativeDock={getState():Promise<DockState>;requestPermission():Promise<boolean>;enable(showNames:boolean):Promise<boolean>;enableWithSource?(showNames:boolean,endpoint:string,token:string):Promise<boolean>;disable():Promise<boolean>;setAppForeground?(foreground:boolean):Promise<boolean>};
const native=NativeModules.OpenBotDock as NativeDock|undefined;
export function DesktopDockControls({open,onClose,serverId}:{open:boolean;onClose():void;serverId:string}) {
 const p=useDesktopPalette();
 const statusLabels:Record<string,string>={ready:"เชื่อมต่อแล้ว",legacy:"เชื่อมต่อ backend เดิม",polling:"กำลังเชื่อมต่อ",stale:"รอข้อมูล",auth:"ตรวจสิทธิ์เชื่อมต่อ",unsupported:"backend ไม่รองรับ",push:"รอข้อมูล"};
 const [state,setState]=useState<DockState|null>(null),[names,setNames]=useState(false),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const refresh=useCallback(async()=>{if(native&&Platform.OS==="android")try{setState(await native.getState())}catch{setState(null)}},[]);
 useEffect(()=>{if(open)void refresh()},[open,refresh]);
 useEffect(()=>{
  const report=(value:string)=>{if(native?.setAppForeground)void native.setAppForeground(value==="active").catch(()=>{});if(value==="active")void refresh();};
  report(AppState.currentState);const sub=AppState.addEventListener("change",report);return()=>sub.remove();
 },[refresh]);
 async function action(fn:()=>Promise<unknown>){if(busy)return;setBusy(true);setError("");try{await fn();await refresh()}catch{setError("เปิด Dock ไม่สำเร็จ ตรวจสิทธิ์ Android และการเชื่อมต่อ Local server")}finally{setBusy(false)}}
 async function enable(){
   if(!native)return;
   if(!state?.permissionGranted){await native.requestPermission();return;}
   const config=(await readLocalTermuxServers()).find(s=>s.id===serverId);
   if(!config||!native.enableWithSource)throw new Error("V6 local backend required");
   const endpoint=config.url.replace(/^http:\/\/localhost:/,"http://127.0.0.1:");
   // Existing local owner token from the platform secure store goes only to native memory, never a log/file.
   if(!await native.enableWithSource(names,endpoint,config.token))throw new Error("Dock could not start");
   if(native.setAppForeground)await native.setAppForeground(true);
 }
 const button=(label:string,fn:()=>void)=> <Pressable disabled={busy} accessibilityRole="button" onPress={fn} style={[styles.button,{backgroundColor:p.active,opacity:busy ? 0.5 : 1}]}><Text style={{color:p.text,fontWeight:"700"}}>{label}</Text></Pressable>;
 return <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}><View style={styles.backdrop}><View style={[styles.modal,{backgroundColor:p.surface,borderColor:p.border}]}>
  <Text style={{color:p.text,fontSize:19,fontWeight:"800"}}>Floating Dock</Text>
  <Text style={{color:p.secondary,lineHeight:20}}>แถบด้านข้างที่อยู่ต่อเมื่อสลับแอป แสดงเฉพาะชื่อ/สถานะ Agent และกลุ่ม ไม่อ่านหรือกดหน้าจอแอปอื่น</Text>
  <Text style={{color:p.muted}}>สิทธิ์แสดงทับแอป: {state?.permissionGranted?"อนุญาตแล้ว":"ยังไม่ได้อนุญาต"} · {state?.running?"กำลังทำงาน":"หยุด"}{state?.sourceStatus?" · "+(statusLabels[state.sourceStatus]??state.sourceStatus):""}</Text>
  {!native?<Text style={{color:p.wait}}>Native overlay ไม่พร้อมใน build นี้</Text>:null}
  {state?.running?<Text style={{color:p.muted}}>หยุดแล้วเปิดใหม่เพื่อเปลี่ยนการแสดงชื่อ</Text>:<Pressable accessibilityRole="checkbox" accessibilityState={{checked:names}} onPress={()=>setNames(v=>!v)} style={[styles.button,{borderWidth:1,borderColor:p.border}]}><Text style={{color:p.text}}>{names?"☑":"☐"} แสดงชื่อจริง Agent/กลุ่ม (จะบล็อกการแคปเฉพาะแถบลอย)</Text></Pressable>}
  {error?<Text style={{color:p.bad}}>{error}</Text>:null}
  {native?state?.running?button("หยุด Floating Dock",()=>void action(()=>native.disable())):button(state?.permissionGranted?"เปิด Floating Dock":"อนุญาตแสดงทับแอปอื่น",()=>void action(enable)):null}
  {button("ปิด",onClose)}
 </View></View></Modal>;
}
const styles=StyleSheet.create({backdrop:{flex:1,backgroundColor:"#0008",alignItems:"center",justifyContent:"center",padding:20},modal:{width:"100%",maxWidth:430,borderWidth:1,borderRadius:16,padding:18,gap:12},button:{padding:12,borderRadius:9}});
