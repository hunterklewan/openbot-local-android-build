import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, mkdir, symlink, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {InfHttpAdapter, redeemPairingCode} from "./inf-http-adapter.mjs";

test("v2 local API fixture: pairing, scoped read/board, explicit writes, and fail-closed cases",async()=>{
  const root=await mkdtemp(join(tmpdir(),"inf-adapter-"));
  const project=join(root,"Project");
  const other=join(root,"Other");
  const escape=join(root,"Escape");
  const denied=join(root,"Android");
  const external=await mkdtemp(join(tmpdir(),"inf-external-"));
  await Promise.all([mkdir(project),mkdir(other),mkdir(denied),symlink(external,escape)]);
  const token="fixture-server-secret-not-a-real-key";
  const auth="Basic "+Buffer.from("opencode:"+token).toString("base64");
  const allowed={providerID:"opencode",id:"deepseek-v4.1-flash-free",variant:"high"};
  const sess = (id, directory, model=allowed)=>({id,title:id,location:{directory},model,outcome:"succeeded",time:{updated:100},credentialID:"MUST_NOT_LEAK",metadata:{secret:"MUST_NOT_LEAK"}});
  const sessions=new Map([
    ["ses_existing",sess("ses_existing",project)],
    ["ses_other",sess("ses_other",other)],
    ["ses_escape",sess("ses_escape",escape)],
    ["ses_max",sess("ses_max",project,{providerID:"openai",id:"max-plus"})]
  ]);
  const active={ses_existing:{type:"running"}};
  let writes=[],requests=[],serverPid=1234, authRequired=true, pairRedeemed=false, brokenActive=false, failPrompt=false, malformedContext=false,redirect=false;
  const msgId="msg_fixture_send";
  const server=http.createServer(async(req,res)=>{
    const path=new URL(req.url,"http://127.0.0.1").pathname;
    const json=(code,value)=>{res.writeHead(code,{"content-type":"application/json"});res.end(JSON.stringify(value));};
    requests.push({path,method:req.method,authorized:req.headers.authorization===auth});
    if(path==="/auth/connect/fixture-pair") {
      if(pairRedeemed)return json(403,{error:"used"});
      pairRedeemed=true;return json(200,{token});
    }
    if(authRequired&&req.headers.authorization!==auth)return json(401,{error:"private"});
    if(redirect){res.writeHead(302,{location:"/not-allowed"});return res.end();}
    if(path==="/api/info")return json(200,{version:"2.4.4-fixture",pid:serverPid,urls:[]});
    if(path==="/api/session/active")return json(200,{data:brokenActive?{ses_existing:{type:"unknown"}}:active});
    if(path==="/api/session"&&req.method==="GET")return json(200,{data:[...sessions.values()],cursor:{next:null}});
    if(path==="/api/session"&&req.method==="POST"){
      const body=JSON.parse(await read(req));writes.push({path,body});
      const result=sess("ses_created",body.location.directory,body.model);sessions.set(result.id,result);return json(200,{data:result});
    }
    const match=path.match(/^\/api\/session\/(ses_[a-z]+)(?:\/(message|prompt|interrupt))?$/);
    if(match){
      const [,id,action]=match;
      if(!sessions.has(id))return json(404,{error:"missing"});
      if(!action)return json(200,{data:sessions.get(id)});
      if(action==="message")return json(200,{data:[
        {id:"msg_a",type:"assistant",content:[{type:"reasoning",text:"MUST_NOT_LEAK"},{type:"tool",state:{input:"MUST_NOT_LEAK"}},{type:"text",text:"hi"}],credentialID:"MUST_NOT_LEAK"},
        {id:"msg_b",type:"user",text:"hello"},
        {id:"msg_c",type:"system",text:"MUST_NOT_LEAK"}
      ],cursor:{next:null}});
      if(action==="prompt"){
        const body=JSON.parse(await read(req));writes.push({path,body});
        if(failPrompt==="500")return json(500,{secret:"MUST_NOT_LEAK"});
        if(failPrompt)return req.socket.destroy();
        active[id]={type:"running"};return json(200,{data:{id:body.id,sessionID:id,type:"user"}});
      }
      if(action==="interrupt"){
        writes.push({path});const interrupted=Object.hasOwn(active,id);delete active[id];return json(200,{interrupted});
      }
    }
    if(path==="/api/experimental/session/ses_existing/context/usage"){
      return json(200,{data:{sessionID:"ses_existing",window:{measured:3000,limit:12000},prompt:{source:malformedContext?"unknown":"live",system:[{text:"MUST_NOT_LEAK"}]}}});
    }
    return json(404,{error:"unknown route"});
  });
  async function read(req){let s="";for await(const part of req)s+=part;return s;}
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  const endpoint="http://127.0.0.1:"+server.address().port;
  const options={endpoint,password:token,projectRoot:root,allowedModels:[allowed],writePolicyVerified:true};
  try{
    // No request is made to invalid/external origins or unknown paths.
    assert.throws(()=>new InfHttpAdapter({...options,endpoint:"http://localhost:"+server.address().port}),{code:"origin"});
    assert.throws(()=>new InfHttpAdapter({...options,endpoint:endpoint+"@evil.test"}),{code:"origin"});
    assert.throws(()=>new InfHttpAdapter({...options,endpoint:endpoint+"/api/info"}),{code:"origin"});
    assert.throws(()=>new InfHttpAdapter({...options,allowedModels:[{providerID:"openai",id:"max-plus"}]}),{code:"model"});
    assert.throws(()=>new InfHttpAdapter({...options,password:""}),{code:"auth"});
    await assert.rejects(redeemPairingCode({endpoint,code:"fixture-pair"}),{code:"confirm"});
    assert.equal(await redeemPairingCode({endpoint,code:"fixture-pair",confirmed:true}),token);
    await assert.rejects(redeemPairingCode({endpoint,code:"fixture-pair",confirmed:true}),{code:"auth"});
    const client=new InfHttpAdapter(options);
    await assert.rejects(client.connect(escape),{code:"project"});
    await assert.rejects(client.connect(denied),{code:"project"});
    authRequired=false;
    await assert.rejects(client.connect(project),{code:"auth"});
    authRequired=true;
    const wrong=new InfHttpAdapter({...options,password:"not-valid-password"});
    await assert.rejects(wrong.connect(project),{code:"auth"});
    assert.equal((await client.connect(project)).version,"2.4.4-fixture");
    const list=await client.listSessions();
    assert.deepEqual(list.items.map(s=>s.id),["ses_existing","ses_max"]);
    assert.equal(JSON.stringify(list).includes("MUST_NOT_LEAK"),false);
    await assert.rejects(client.listSessions({cursor:"forged"}),{code:"cursor"});
    await assert.rejects(client.messages("ses_existing",{cursor:"forged"}),{code:"cursor"});
    assert.deepEqual(await client.status("ses_existing"),{id:"ses_existing",state:"working"});
    assert.deepEqual((await client.listSessionStatuses()).items.map(x=>[x.id,x.state]),[["ses_existing","working"],["ses_max","idle"]]);
    const messages=await client.messages("ses_existing");
    assert.deepEqual(messages.items,[{id:"msg_a",role:"assistant",text:"hi"},{id:"msg_b",role:"user",text:"hello"}]);
    assert.deepEqual(await client.context("ses_existing"),{usedTokens:3000,windowTokens:12000,source:"live"});
    malformedContext=true;assert.equal(await client.context("ses_existing"),null);malformedContext=false;
    await assert.rejects(client.messages("ses_other"),{code:"scope"});
    await assert.rejects(client.messages("ses_escape"),{code:"project"});
    await assert.rejects(client.messages("ses_existing/../other"),{code:"id"});
    brokenActive=true;await assert.rejects(client.status("ses_existing"),{code:"schema"});brokenActive=false;
    await assert.rejects(client.createSession({title:"test",model:allowed}),{code:"confirm"});
    const readOnly=new InfHttpAdapter({...options,writePolicyVerified:false});
    await readOnly.connect(project);
    await assert.rejects(readOnly.createSession({title:"test",model:allowed,confirmed:true}),{code:"confirm"});
    assert.equal(writes.length,0);
    await assert.rejects(client.sendPrompt("ses_existing",{text:"fixture",messageId:msgId,confirmed:true}),{code:"scope"});
    await client.linkSession("ses_existing",{confirmed:true});
    await assert.rejects(client.sendPrompt("ses_existing",{text:"fixture",messageId:msgId,confirmed:true}),{code:"busy"});
    await client.linkSession("ses_max",{confirmed:true});
    await assert.rejects(client.sendPrompt("ses_max",{text:"fixture",messageId:msgId,confirmed:true}),{code:"model"});
    await assert.rejects(client.interrupt("ses_other",{confirmed:true}),{code:"scope"});
    assert.equal(writes.length,0);
    const created=await client.createSession({title:"fixture",model:allowed,confirmed:true});
    assert.equal(created.id,"ses_created");
    assert.equal(writes.length,1);
    assert.deepEqual(writes[0].body,{title:"fixture",model:allowed,location:{directory:project}});
    assert.deepEqual(await client.sendPrompt(created.id,{text:"fixture only",messageId:msgId,confirmed:true}),
      {status:"queued",sessionId:created.id,messageId:msgId});
    assert.equal(writes.length,2);
    assert.deepEqual(writes[1].body,{text:"fixture only",id:msgId,resume:true});
    assert.deepEqual(await client.status(created.id),{id:created.id,state:"working"});
    assert.deepEqual(await client.interrupt(created.id,{confirmed:true}),{sessionId:created.id,interrupted:true});
    assert.equal(writes.length,3);
    assert.equal((await client.status(created.id)).state,"idle");
    // A transport failure never retries. It disconnects instead of sending elsewhere.
    failPrompt=true;
    await assert.rejects(client.sendPrompt(created.id,{text:"transport fault",messageId:"msg_fault",confirmed:true}),{code:"uncertain-write"});
    assert.equal(writes.length,4);
    await assert.rejects(client.status(created.id),{code:"connect"});
    await client.connect(project); await client.linkSession(created.id,{confirmed:true});
    serverPid++;
    await assert.rejects(client.sendPrompt(created.id,{text:"restart",messageId:"msg_restart",confirmed:true}),{code:"connect"});
    assert.equal(writes.length,4);
    await client.connect(project);await client.linkSession(created.id,{confirmed:true});
    failPrompt="500";
    await assert.rejects(client.sendPrompt(created.id,{text:"server fault",messageId:"msg_server_fault",confirmed:true}),{code:"uncertain-write"});
    assert.equal(writes.length,5);
    await client.connect(project);redirect=true;
    await assert.rejects(client.listSessions(),{code:"network"});
    assert.equal(requests.some(r=>r.path==="/not-allowed"),false);
  } finally {await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});await rm(external,{recursive:true,force:true});}
});
