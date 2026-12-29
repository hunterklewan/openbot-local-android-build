import assert from "node:assert/strict";
import {mkdir,mkdtemp,readFile,rm,chmod,stat} from "node:fs/promises";
import {join,resolve} from "node:path";
import {spawn} from "node:child_process";
assert.equal(Bun.version,"1.4.2");
assert.equal(process.platform,"android");
const root=process.env.OPENBOT_PROBE_ROOT;
assert(root&&root.endsWith("/ai.openbot.runtimeprobe/files/probe-root"),"dedicated app-private probe path required");
const tmp=await mkdtemp(join(root,"run-"));await chmod(tmp,0o700);
const home=join(tmp,"home"),data=join(tmp,"data"),workspace=join(tmp,"OpenBot");
for(const p of [home,data,workspace,join(tmp,"cache"),join(tmp,"config"),join(tmp,"tmp")])await mkdir(p,{recursive:true,mode:0o700});
const env={HOME:home,XDG_DATA_HOME:data,XDG_CONFIG_HOME:join(tmp,"config"),XDG_CACHE_HOME:join(tmp,"cache"),TMPDIR:join(tmp,"tmp"),PATH:"/system/bin",SHELL:"/system/bin/sh",NODE_ENV:"production",OPENBOT_TERMUX_DATA_DIR:data,OPENBOT_TERMUX_HOME:workspace,...Object.fromEntries(Object.entries(process.env).filter(([k])=>["ANDROID_ROOT","ANDROID_DATA","LD_LIBRARY_PATH"].includes(k)))};
let child,exited=false,out="",err="";
try{
 child=spawn(process.execPath,[resolve(process.argv[2])],{env,cwd:resolve(process.argv[2],".."),stdio:["ignore","pipe","pipe"]});
 child.stdout.on("data",x=>{out=(out+x).slice(-24000)});
 child.stderr.on("data",x=>{err=(err+x).slice(-24000)});
 const done=new Promise((ok,no)=>{child.on("error",no);child.on("exit",(code,signal)=>{exited=true;ok({code,signal})})});
 const until=Date.now()+60000;let port;
 while(Date.now()<until&&!exited){
  const m=out.match(/OpenBot Termux API: http:\/\/127\.0\.0\.1:(\d+)/);if(m){port=Number(m[1]);break;}await Bun.sleep(200);
 }
 if(!port)throw new Error("AgentService never became ready: "+(err.slice(-4000)+" "+out.slice(-4000)).replace(/[A-Za-z0-9_-]{43,}/g,"[redacted]"));
 const origin="http://127.0.0.1:"+port;
 const health=await fetch(origin+"/health",{signal:AbortSignal.timeout(5000)});assert.equal(health.status,200);const state=await health.json();
 assert.equal(state.status,"ok");assert.equal(state.backend,"openbot-agent-service");
 assert.equal(state.dependencies.agentService,"ready");assert.equal(state.dependencies.agentStore,"ready");assert.equal(state.dependencies.sqlite,"ok");
 const providers=state.dependencies.providers;
 assert(Array.isArray(providers)&&providers.length>0);assert(providers.every(p=>p.state==="not-started"||p.state==="disabled"||p.state==="not-installed"),"providers were not disabled");
 assert.equal((await fetch(origin+"/api/agents")).status,401);
 const token=(await readFile(join(data,"server-token"),"utf8")).trim();assert.match(token,/^[A-Za-z0-9_-]{43}$/);assert.equal((await stat(join(data,"server-token"))).mode&0o777,0o600);
 const roster=await fetch(origin+"/api/agents",{headers:{authorization:"Bearer "+token}});assert.equal(roster.status,200);assert.deepEqual((await roster.json()).agents,[]);
 assert.equal((await fetch(origin+"/api/agents",{headers:{authorization:"Bearer "+token,origin:"https://invalid.example"}})).status,403);
 child.kill("SIGTERM");
 const settled=await Promise.race([done,Bun.sleep(15000).then(()=>null)]);assert(settled,"AgentService did not stop within 15s");
 assert.equal(settled.code,0);
 console.log(JSON.stringify({stage:"real-agentservice",runtime:Bun.version,platform:process.platform,arch:process.arch,sqlite:"ok",agentService:"ready",emptyRoster:"ok",unauthenticated:"401",originGuard:"403",providers:"off",shutdown:"ok"}));
}catch(e){console.error("AgentService preflight failed:",String(e));throw e;}finally{
 if(child&&!exited)child.kill("SIGKILL");if(child&&!exited)await Bun.sleep(200);
 await rm(tmp,{recursive:true,force:true});
}
