// Independent client for the documented OpenCode v2 HTTP API. Node 24 / Bun compatible.
// No coupling to private INF source; no automatic retries, provider changes, limit operations, or shell.
import { realpath, stat } from "node:fs/promises";
import { relative, isAbsolute, sep } from "node:path";
import http from "node:http";

const MAX_JSON = 2 * 1024 * 1024;
const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const isString = (x) => typeof x === "string";
const safeInt = (x) => Number.isSafeInteger(x) && x >= 0;
const enc = encodeURIComponent;
export class InfError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = "InfError";
    this.code = code;
    this.status = status;
  }
}
const fail = (code, msg, status) => { throw new InfError(code, msg, status); };
function origin(input) {
  if (!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/?$/.test(input)) {
    fail("origin", "Use an explicitly paired IPv4 loopback endpoint.");
  }
  const url = new URL(input);
  if (!url.port) fail("origin", "An explicit non-default local port is required.");
  return url.origin;
}
function id(value, prefix) {
  if (!isString(value) || !new RegExp("^" + prefix + "_[A-Za-z0-9_-]{1,200}$").test(value))
    fail("id", "Invalid identifier.");
  return value;
}
function within(root, target) {
  const p = relative(root, target);
  return p !== "" && !isAbsolute(p) && p !== ".." && !p.startsWith(".." + sep);
}
async function projectPath(root, selected) {
  if (!isString(selected) || !isAbsolute(selected)) fail("project", "Choose an absolute project directory.");
  const canonicalRoot = await realpath(root).catch(() => null);
  const target = await realpath(selected).catch(() => null);
  if (!canonicalRoot || !target || !(await stat(target).catch(() => null))?.isDirectory()
      || !within(canonicalRoot, target) || target === canonicalRoot + sep + "Android"
      || within(canonicalRoot + sep + "Android", target)) {
    fail("project", "Project must be in accessible shared storage, outside Android private folders.");
  }
  return target;
}
function safeModel(value) {
  if (!isObject(value) || !isString(value.id) || !isString(value.providerID)
      || value.id.length > 200 || value.providerID.length > 100 || !value.id || !value.providerID) return null;
  return {id:value.id, providerID:value.providerID, ...(isString(value.variant) ? {variant:value.variant}: {})};
}
const modelKey = (m) => JSON.stringify([m.providerID, m.id, m.variant ?? ""]);
const blockedModel = (m) => /max[^a-z0-9]*plus/i.test([m.providerID,m.id,m.variant].join(" "));
function session(value) {
  if (!isObject(value) || !isObject(value.location) || !isString(value.location.directory))
    fail("schema", "Unrecognized session schema.");
  return {
    id:id(value.id,"ses"),
    title:isString(value.title) ? value.title.slice(0,512) : "",
    directory:value.location.directory,
    model:safeModel(value.model),
    outcome:["succeeded","failed","interrupted"].includes(value.outcome) ? value.outcome:null,
    updatedAt: safeInt(value.time?.updated) ? value.time.updated : null
  };
}
function data(value) {
  if (!isObject(value) || !Object.hasOwn(value,"data")) fail("schema","Unrecognized response envelope.");
  return value.data;
}
function page(value, map) {
  const rows = data(value);
  if (!Array.isArray(rows) || !isObject(value.cursor)) fail("schema","Unrecognized paginated response.");
  return {items:rows.map(map).filter(Boolean), next:isString(value.cursor.next) ? value.cursor.next:null};
}
async function requestLocal(base, path, {authorization, method="GET", body, timeoutMs=10000, unauthCheck=false}={}) {
  // Explicit IPv4 TCP connection with a dedicated Agent (never global/environment proxy).
  // No generic fetch, redirect following, retries, response cookies or credential in the URL.
  const url=new URL(path,base);
  if(url.origin!==base) fail("origin","Cross-origin request refused.");
  const agent=new http.Agent({keepAlive:false});
  const payload=body===undefined?null:JSON.stringify(body);
  const response = await new Promise((resolve,reject)=>{
    const req=http.request({
      protocol:"http:", hostname:"127.0.0.1", port:Number(url.port), path:url.pathname+url.search,
      method,agent, signal:AbortSignal.timeout(timeoutMs),
      headers:{Accept:"application/json","Accept-Encoding":"identity",
        ...(authorization?{Authorization:authorization}:{}),
        ...(payload!==null?{"Content-Type":"application/json","Content-Length":Buffer.byteLength(payload)}:{})}
    },resolve);
    req.on("error",()=>reject(new InfError(method==="GET"?"network":"uncertain-write",method==="GET"?
      "Local engine unreachable; reconnect or pair again.":
      "Write outcome uncertain. Inspect sessions/inbox before retrying; never retry automatically.")));
    req.end(payload??undefined);
  }).catch(e=>{agent.destroy();throw e;});
  try {
    const status=response.statusCode;
    if(unauthCheck) {response.destroy();return status;}
    if(status>=300&&status<400) {response.destroy();fail("network","Redirect refused; re-pair before connecting.");}
    if(status<200||status>=300) {
      response.destroy();
      if(method!=="GET"&&status>=500) fail("uncertain-write","Server failed after receiving a write; inspect before another action.",status);
      fail(status===401||status===403?"auth":"http","Local engine refused request.",status);
    }
    if(status===204) {response.resume();return null;}
    if(!response.headers["content-type"]?.toLowerCase().startsWith("application/json")||
       response.headers["content-encoding"] && response.headers["content-encoding"]!=="identity") {
      response.destroy();fail("schema","Expected uncompressed JSON response.");
    }
    if(Number(response.headers["content-length"])>MAX_JSON){
      response.destroy();fail("size","Response exceeds limit.");
    }
    const chunks=[];let size=0;
    for await(const chunk of response){
      size+=chunk.length;
      if(size>MAX_JSON){response.destroy();fail("size","Response exceeds limit.");}
      chunks.push(chunk);
    }
    try{return JSON.parse(Buffer.concat(chunks).toString("utf8"));}
    catch{fail("schema","Malformed JSON.");}
  }catch(e){
    // A malformed read receipt is still an uncertain write: do not resubmit.
    if(method!=="GET"&&!(e instanceof InfError&&["auth","http"].includes(e.code)))
      fail("uncertain-write","Write receipt uncertain. Inspect the existing session before another action.");
    if(e instanceof InfError)throw e;
    fail("network","Response read failed.");
  }finally{agent.destroy();}
}
function basic(username,password) {
  if (!isString(username) || !username || username.includes(":") || !isString(password) ||
      password.length < 12 || password.length > 4096 || /[\r\n\0]/.test(username+password))
    fail("auth","A nonempty explicit local server credential is required.");
  return "Basic "+Buffer.from(username+":"+password,"utf8").toString("base64");
}
export async function redeemPairingCode({endpoint,code,confirmed=false}) {
  if(confirmed!==true || !isString(code) || !/^[A-Za-z0-9_-]{4,160}$/.test(code))
    fail("confirm","An explicitly authorized, valid one-time server pairing code is required.");
  // This is the documented state-changing one-time redemption GET. Never auto-redeem/retry.
  const result=await requestLocal(origin(endpoint),"/auth/connect/"+enc(code));
  if(!isString(result?.token) || result.token.length<12) fail("schema","Server returned no usable pairing token.");
  return result.token; // Store in platform-protected local secret store only; do not log or send to UI.
}

export class InfHttpAdapter {
  #base; #authorization; #root; #directory; #connected=false; #identity=null; #policy; #linked=new Set();
  #allowed; #busy=new Set(); #sessionCursors=new Set(); #messageCursors=new Map();
  constructor({endpoint,username="opencode",password,projectRoot="/storage/emulated/0",
    allowedModels=[],writePolicyVerified=false}) {
    this.#base=origin(endpoint);
    this.#authorization=basic(username,password);
    this.#root=projectRoot;
    this.#policy=writePolicyVerified===true; // Must only be supplied by a trusted, validated backend (NOT a client body).
    this.#allowed=new Set(allowedModels.map(m=>{
      const parsed=safeModel(m); if(!parsed||blockedModel(parsed)) fail("model","Invalid or blocked model.");
      return modelKey(parsed);
    }));
  }
  async #req(path,opts={}) {
    if(!this.#connected) fail("connect","Pair and verify the local engine first.");
    try {return await requestLocal(this.#base,path,{authorization:this.#authorization,...opts});}
    catch(e) {
      if(e.code==="auth"||e.code==="network"||e.code==="uncertain-write") this.disconnect();
      throw e;
    }
  }
  async connect(selectedProject) {
    this.disconnect();
    const dir=await projectPath(this.#root,selectedProject);
    // Authentication is mandatory, even on loopback (all device apps share it).
    const status=await requestLocal(this.#base,"/api/session?limit=1&directory="+enc(dir),{unauthCheck:true});
    if(status!==401&&status!==403) fail("auth","Session API does not enforce authentication; will not attach.");
    const info=await requestLocal(this.#base,"/api/info",{authorization:this.#authorization});
    if(!isString(info?.version)||!safeInt(info.pid)||!Array.isArray(info.urls)) fail("schema","Not a compatible v2 server.");
    const check=await requestLocal(this.#base,"/api/session?limit=1&directory="+enc(dir),{authorization:this.#authorization});
    page(check,session); // fail closed on schema mismatch, never guess a fallback write API
    this.#directory=dir; this.#identity={pid:info.pid,version:info.version};
    this.#connected=true;
    return {...this.#identity,directory:dir};
  }
  disconnect() { this.#connected=false; this.#identity=null; this.#directory=undefined; this.#linked.clear(); this.#sessionCursors.clear(); this.#messageCursors.clear(); }
  async getSession(sessionId) {
    id(sessionId,"ses");
    const result=session(data(await this.#req("/api/session/"+enc(sessionId))));
    const canonical=await projectPath(this.#root,result.directory);
    if(result.id!==sessionId||canonical!==this.#directory) fail("scope","Session does not belong to the selected project.");
    return {...result,directory:canonical};
  }
  async listSessions({limit=50,cursor=null}={}) {
    if(!Number.isInteger(limit)||limit<1||limit>50) fail("limit","Page must contain 1–50 sessions.");
    if(cursor!==null&&(!isString(cursor)||cursor.length>4096||!this.#sessionCursors.has(cursor))) fail("cursor","Invalid cursor for current project.");
    const query=cursor===null?"limit="+limit+"&directory="+enc(this.#directory??""):"cursor="+enc(cursor)+"&limit="+limit;
    const result=page(await this.#req("/api/session?"+query),session);
    const items=[];
    for(const item of result.items) {
      try { if(await projectPath(this.#root,item.directory)===this.#directory) items.push({...item,directory:this.#directory}); }
      catch(e) {if(!(e instanceof InfError)) throw e;}
    }
    if(result.next!==null&&result.next.length<=4096&&this.#sessionCursors.size<100) this.#sessionCursors.add(result.next);
    else if(result.next!==null) return {items,next:null};
    return {items,next:result.next};
  }
  async listSessionStatuses(options={}) {
    const page=await this.listSessions(options),active=await this.#active();
    return {...page,items:page.items.map(item=>({...item,state:Object.hasOwn(active,item.id)?"working":"idle"}))};
  }
  async #active() {
    const result=data(await this.#req("/api/session/active"));
    if(!isObject(result)||Object.values(result).some(s=>s?.type!=="running"))
      fail("schema","Unrecognized active session map.");
    return result;
  }
  async status(sessionId) {
    await this.getSession(sessionId);
    return {id:sessionId,state:Object.hasOwn(await this.#active(),sessionId)?"working":"idle"};
  }
  async messages(sessionId,{limit=25,cursor=null}={}) {
    await this.getSession(sessionId);
    if(!Number.isInteger(limit)||limit<1||limit>50) fail("limit","Page must contain 1–50 messages.");
    if(cursor!==null&&(!isString(cursor)||cursor.length>4096||!this.#messageCursors.get(sessionId)?.has(cursor))) fail("cursor","Invalid cursor for current session.");
    const query="limit="+limit+(cursor===null?"&order=desc":"&cursor="+enc(cursor));
    const result=page(await this.#req("/api/session/"+enc(sessionId)+"/message?"+query),message=>{
      // Only visible user/assistant text, never reasoning, tool input, native blobs, or credentials.
      if(!isObject(message)) fail("schema","Unrecognized message.");
      if(message.type==="user"&&isString(message.text))
        return {id:id(message.id,"msg"),role:"user",text:message.text};
      if(message.type==="assistant"&&Array.isArray(message.content)) {
        const parts=message.content.filter(p=>p?.type==="text"&&isString(p.text));
        if(parts.length) return {id:id(message.id,"msg"),role:"assistant",text:parts.map(p=>p.text).join("")};
      }
      return null;
    });
    if(result.next!==null&&result.next.length<=4096&&this.#messageCursors.size<100) {
      const cursors=this.#messageCursors.get(sessionId)??new Set();
      if(cursors.size<100){cursors.add(result.next);this.#messageCursors.set(sessionId,cursors);}
      else return {...result,next:null};
    } else if(result.next!==null) return {...result,next:null};
    return result;
  }
  async context(sessionId) {
    await this.getSession(sessionId);
    let context;
    try {context=data(await this.#req("/api/experimental/session/"+enc(sessionId)+"/context/usage?topItems=1&includeText=false"));}
    catch(e){if(e instanceof InfError&&[404,405,501].includes(e.status))return null;throw e;}
    if(context?.sessionID!==sessionId || !safeInt(context.window?.measured)||!safeInt(context.window?.limit)||
       context.window.limit===0||!["live","estimated"].includes(context.prompt?.source)) return null;
    return {usedTokens:context.window.measured,windowTokens:context.window.limit,source:context.prompt.source};
  }
  // Link is an explicit local selection, not network mutation. On reconnect, explicitly select again.
  async linkSession(sessionId,{confirmed=false}={}) {
    if(confirmed!==true) fail("confirm","Select the session explicitly.");
    const selected=await this.getSession(sessionId);
    this.#linked.add(selected.id); return selected;
  }
  async #writeGate(confirmed) {
    if(confirmed!==true||!this.#policy) fail("confirm","Write disabled until explicitly approved and the server model/permission policy is validated.");
    // Recheck local engine identity before each write; re-pair if the engine restarted.
    const info=await this.#req("/api/info");
    if(await projectPath(this.#root,this.#directory)!==this.#directory) fail("scope","Project directory changed.");
    if(info?.pid!==this.#identity?.pid||info?.version!==this.#identity?.version) {
      this.disconnect(); fail("connect","Engine identity changed. Re-pair before writing.");
    }
  }
  #checkModel(value) {
    const m=safeModel(value);
    if(!m||blockedModel(m)||!this.#allowed.has(modelKey(m))) fail("model","An exact approved model must be set; no default or Max Plus.");
    return m;
  }
  async createSession({title,model,confirmed=false}={}) {
    await this.#writeGate(confirmed); const approved=this.#checkModel(model);
    if(!isString(title)||!title.trim()||title.length>256)fail("title","Explicit session title required.");
    if(this.#busy.has("create")) fail("busy","Session creation already in progress.");
    this.#busy.add("create");
    try {
      const result=session(data(await this.#req("/api/session",{method:"POST",body:{title,model:approved,location:{directory:this.#directory}}})));
      if(await projectPath(this.#root,result.directory)!==this.#directory ||
         modelKey(this.#checkModel(result.model))!==modelKey(approved)) fail("schema","Created session mismatch. Inspect existing sessions; no prompt sent.");
      this.#linked.add(result.id); return result;
    } finally {this.#busy.delete("create");}
  }
  async sendPrompt(sessionId,{text,messageId,confirmed=false}={}) {
    await this.#writeGate(confirmed);
    id(messageId,"msg"); id(sessionId,"ses");
    if(!this.#linked.has(sessionId)||this.#busy.has(sessionId))fail("scope","Select a linked idle session; no parallel sends.");
    if(!isString(text)||!text.trim()||text.length>30000)fail("prompt","Explicit plain-text prompt required.");
    this.#busy.add(sessionId);
    try{
      const current=await this.getSession(sessionId); this.#checkModel(current.model);
      if(Object.hasOwn(await this.#active(),sessionId))fail("busy","Session already active; no prompt queued.");
      // API prompt uses the existing session model. Actual server must enforce the allowlist
      // atomically; local preflight alone cannot prevent another app changing model in the race.
      const queued=data(await this.#req("/api/session/"+enc(sessionId)+"/prompt",
        {method:"POST",body:{text,id:messageId,resume:true}}));
      if(queued?.id!==messageId||queued?.sessionID!==sessionId)fail("schema","Unexpected queue receipt. Inspect inbox; don't retry automatically.");
      return {status:"queued",sessionId,messageId};
    }finally{this.#busy.delete(sessionId);}
  }
  async interrupt(sessionId,{confirmed=false}={}) {
    await this.#writeGate(confirmed);
    if(!this.#linked.has(sessionId))fail("scope","Select the session explicitly before interrupting.");
    await this.getSession(sessionId);
    const result=await this.#req("/api/session/"+enc(sessionId)+"/interrupt",{method:"POST"});
    if(typeof result?.interrupted!=="boolean")fail("schema","Unrecognized interrupt receipt. Inspect status.");
    return {sessionId,interrupted:result.interrupted};
  }
}
