import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
const read=(file:string)=>readFileSync("apps/mobile/src/features/"+file,"utf8")
const panel=read("agents/components/inf-panel.tsx")
assert(!/readLocalTermuxServers|\/api\/inf|project|fetch\(/.test(panel))
assert(panel.includes("secureTextEntry")&&panel.includes("onPress={connect}"))
const workspace=read("workspace/context/mobile-workspace-context.tsx")
assert(workspace.includes('active={foreground && config.id === activeServerId && config.url === "http://127.0.0.1:48787"}'))
const active=workspace.split("localTermuxServers.map((config) =>")[1].split("active={")[1].split("}")[0]
const enabled=new Function("foreground","config","activeServerId","return "+active)
assert(!enabled(true,{id:"old",url:"http://127.0.0.1:8787"},"old"))
assert(enabled(true,{id:"inf",url:"http://127.0.0.1:48787"},"inf"))
assert(!enabled(true,{id:"inf",url:"http://127.0.0.1:48787"},"old"))
const transport=read("workspace/model/local-termux-transport.ts")
const handler=panel.slice(panel.indexOf("async function connect()"),panel.indexOf(" const field="))
const add=workspace.split("addLocalTermuxServer: async ")[1].split("\n      },")[0]+"\n}"
const verifier=transport.split("async connect(")[1].split("const t = currentText().t;")[1].split("this.#connected = true")[0].replaceAll("this.#fetch","request")
const storage=read("workspace/model/local-termux-server.ts")
const script=`
const INF_URL="http://127.0.0.1:48787"
const old={id:"old",url:"http://127.0.0.1:8787"}
const localTermuxServersRef={current:[old]}
let selected="old",saved=[],paths=[],closed=false,credential="fixture",endpoint=old.url
const pending={current:false},Keyboard={dismiss(){}},router={canDismiss:()=>false}
let error='';const setBusy=()=>{},setError=x=>error=x,setCredential=x=>credential=x,onClose=()=>closed=true
const Crypto=crypto,normalizeLoopbackUrl=x=>x,setActiveServerId=x=>selected=x,selectServer=setActiveServerId
const TOKEN_PREFIX="openbot.mobile.local-termux-token.",STORE_KEY="profiles"
const data=new Map(),readSavedServers=async()=>[old],notifyLocalTermuxServers=()=>{}
const SecureStore={setItemAsync:async(k,v)=>{assert(/^[a-zA-Z0-9._-]+$/.test(k));data.set(k,v);if(k===STORE_KEY)saved.push(JSON.parse(v)[1])}}
${storage.slice(storage.indexOf("function tokenKey("))}
${storage.slice(storage.indexOf("async function saveLocalTermuxServer"),storage.indexOf("export async function deleteLocalTermuxServer"))}
const setLocalTermuxServers=()=>{},setServers=()=>{}
const t=x=>x,isHealthy=x=>x.status==="ok",hasAgentList=x=>Array.isArray(x.agents)
const isDynamicRecord=x=>typeof x==='object'&&x!==null, AGENT_FOLDERS_CAPABILITY='agent-folders-v1'
class LocalTermuxTransport {
 #foldersSupported=false
 constructor(public config){}
 async connect(){
 const request=(path,auth=true)=>{
   paths.push(this.config.url+path)
   return fetch(this.config.url+path,{headers:auth?{Authorization:"Bearer "+this.config.token}:{}})
 }
 ${verifier}
 }
 async disconnect(){}
}
const addLocalTermuxServer=async ${add}
${handler}
await connect()
assert.equal(paths.length,0)
endpoint=INF_URL
credential="wrong"
await connect()
assert.equal(selected,"old")
assert.equal(saved.length,0);assert(error.includes("401")&&!error.includes("wrong"))
credential="fixture"
await Promise.all([connect(),connect()])
assert.equal(saved.length,1)
assert.equal(data.get(tokenKey(saved[0].id)),"fixture");assert.equal(JSON.parse(data.get(STORE_KEY))[0].url,old.url)
assert.equal(saved[0].name,"INF")
assert.equal(selected,saved[0].id)
assert.equal(old.url,"http://127.0.0.1:8787")
assert(paths.every(x=>x.startsWith(INF_URL+"/")))
assert(closed&&credential==="")
`
const server=Bun.serve({hostname:"127.0.0.1",port:48787,fetch(req){
 if(new URL(req.url).pathname==="/health")return Response.json({status:"ok",backend:"openbot-agent-service"})
 return req.headers.get("authorization")==="Bearer fixture"?Response.json({agents:[]}):new Response(null,{status:401})
}})
try{
 const code=new Bun.Transpiler({loader:"ts"}).transformSync("async function run(assert){"+script+"}")
 await new Function("assert",code+";return run(assert)")(assert)
 console.log("Direct panel: old profile retained, bad token rejected, only INF selected without project")
}finally{server.stop(true)}
