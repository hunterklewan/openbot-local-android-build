import { useEffect, useRef, useState } from "react";
import { Keyboard, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useThemeColor } from "heroui-native/hooks";
import { router } from "expo-router";
import { useMobileWorkspace } from "@/features/workspace/context/mobile-workspace-context";

const INF_URL = "http://127.0.0.1:48787";
export function InfPanel({visible,onClose}:{visible:boolean;onClose():void;serverId:string}) {
 const [background,foreground,muted]=useThemeColor(["background","foreground","muted"]);
 const {addLocalTermuxServer,selectServer}=useMobileWorkspace();
 const [endpoint,setEndpoint]=useState(INF_URL);
 const [credential,setCredential]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const pending=useRef(false);
 useEffect(()=>{if(!visible){setCredential("");setError("");setEndpoint(INF_URL)}},[visible]);
 function close(){if(!pending.current){setCredential("");onClose()}}
 async function connect(){
   if(pending.current||!credential.trim())return;
   const url=endpoint.trim();
   if(url!==INF_URL){setError("ใช้ "+INF_URL+" จาก Backend ใน OpenCode INF");return}
   pending.current=true;setBusy(true);setError("");Keyboard.dismiss();
   try{
     const id=await addLocalTermuxServer({name:"INF",url,token:credential.trim()});
     selectServer(id);
     setCredential("");onClose();
     if(router.canDismiss())router.dismissAll();

   }catch{
     setError("เชื่อมต่อไม่ได้ ตรวจว่า Backend ใน OpenCode INF พร้อม แล้วคัดลอก Token อีกครั้ง");
   }finally{pending.current=false;setBusy(false)}
 }
 const field={borderWidth:1,borderColor:muted,borderRadius:14,padding:14,color:foreground,fontSize:16};
 return <Modal visible={visible} animationType="slide" onRequestClose={close} transparent>
   <View style={{flex:1,justifyContent:"center",backgroundColor:"#0008",padding:18}}>
     <ScrollView keyboardShouldPersistTaps="handled" style={{flexGrow:0,width:"100%",maxWidth:490,alignSelf:"center",backgroundColor:background,borderRadius:24}} contentContainerStyle={{padding:22,gap:14}}>
       <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between"}}>
         <Text style={{fontSize:21,fontWeight:"700",color:foreground}}>เชื่อม OpenCode INF</Text>
         <Pressable accessibilityRole="button" accessibilityLabel="ปิด" disabled={busy} onPress={close} hitSlop={12}><Text style={{fontSize:24,color:foreground}}>×</Text></Pressable>
       </View>
       <Text style={{color:muted}}>URL</Text>
       <TextInput accessibilityLabel="URL" editable={!busy} value={endpoint} onChangeText={setEndpoint} autoCapitalize="none" autoCorrect={false} keyboardType="url" style={field}/>
       <Text style={{color:muted}}>Token จาก Backend ใน OpenCode INF</Text>
       <TextInput accessibilityLabel="Token" editable={!busy} secureTextEntry autoComplete="off" importantForAutofill="no" value={credential} onChangeText={setCredential} autoCapitalize="none" autoCorrect={false} onSubmitEditing={connect} style={field}/>
       {error?<Text accessibilityRole="alert" style={{color:foreground}}>{error}</Text>:null}
       <Pressable accessibilityRole="button" disabled={busy||!credential.trim()} onPress={connect} style={{padding:15,borderRadius:16,alignItems:"center",backgroundColor:foreground,opacity:busy||!credential.trim() ? 0.45 : 1}}>
         <Text style={{fontWeight:"700",color:background}}>{busy?"กำลังเชื่อมต่อ…":"เชื่อมต่อ"}</Text>
       </Pressable>
     </ScrollView>
   </View>
 </Modal>
}
