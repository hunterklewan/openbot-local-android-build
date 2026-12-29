import assert from "node:assert/strict";
import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const tmp=await mkdtemp(join(tmpdir(),"openbot-inf-gateway-"));
try {
 const stub=`export class InfError extends Error {constructor(code,message,status){super(message);this.code=code;this.status=status}}
 export async function redeemPairingCode(){return "fake-token-1234"}
 export class InfHttpAdapter {constructor(options){if(options.writePolicyVerified!==false)throw Error("write enabled unexpectedly")}
  async connect(directory){return {pid:9,version:"mock",directory}}
  disconnect(){}
  async listSessionStatuses(){return {items:[{id:"ses_x",state:"working"}],next:null}}
  async getSession(id){return {id,title:"mock"}}
  async status(id){return {id,state:"working"}}
  async messages(){return {items:[{id:"msg_x",role:"assistant",text:"mock"}],next:null}}
  async context(){return null}
 }`;
 await writeFile(join(tmp,"inf-http-adapter.mjs"),stub);
 await writeFile(join(tmp,"inf-gateway.ts"),await readFile(new URL("./inf-gateway.ts",import.meta.url)));
 const {createInfGateway}=await import(join(tmp,"inf-gateway.ts"));
 const gateway=createInfGateway({browse:async path=>({path:path??"/storage/emulated/0",home:"/storage/emulated/0",entries:[]})});
 assert.deepEqual((await gateway.call("GET","/api/inf/state",null)).value,{connected:false,writeEnabled:false});
 assert.equal((await gateway.call("POST","/api/inf/connect",{endpoint:"http://127.0.0.1:1234",project:"/storage/emulated/0/Xshot",credential:"fake",mode:"code"})).status,400);
 const connected=await gateway.call("POST","/api/inf/connect",{endpoint:"http://127.0.0.1:1234",project:"/storage/emulated/0/Xshot",credential:"fake",mode:"code",confirmed:true});
 assert.equal(connected.value.connected,true);assert.equal(connected.value.writeEnabled,false);assert.equal(JSON.stringify(connected).includes("fake"),false);
 assert.equal((await gateway.call("POST","/api/inf/sessions",{})).value.items[0].state,"working");
 assert.equal((await gateway.call("POST","/api/inf/detail",{id:"ses_x"})).value.context,null);
 for(const name of ["send","prompt","interrupt","switch","shell","create"])assert.equal((await gateway.call("POST","/api/inf/"+name,{})).status,404);
 await gateway.call("POST","/api/inf/disconnect",{});
 assert.equal((await gateway.call("POST","/api/inf/sessions",{})).status,409);
 console.log("PASS: explicit pairing, no returned credential, project read, no write routes, disconnected state");
}finally{await rm(tmp,{recursive:true,force:true})}
