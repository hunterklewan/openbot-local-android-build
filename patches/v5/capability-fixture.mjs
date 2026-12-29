import assert from "node:assert/strict";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir=await mkdtemp(join(tmpdir(),"openbot-v5-capability-"));
try {
  const src=await readFile((process.env.OPENBOT_TEST_SOURCE || "check")+"/apps/mobile/src/features/workspace/model/local-termux-transport.ts","utf8");
  const lines=src.split("\n");
  const prefix=`const AGENT_FOLDERS_CAPABILITY="agent-folders-v1";
const LOCAL_TERMUX_CAPABILITIES=["base",AGENT_FOLDERS_CAPABILITY];
const normalizeLoopbackUrl=(x:string)=>x;
const currentText=()=>({t:(x:string)=>x});
const isDynamicRecord=(x:unknown)=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const isString=(x:unknown)=>typeof x==="string";
`;
  const body=lines.filter(line=>!line.startsWith("import ")).join("\n");
  await writeFile(join(dir,"transport.ts"),prefix+body);
  const {LocalTermuxTransport}=await import(join(dir,"transport.ts"));
  let advertised=false;
  globalThis.fetch=async url => new Response(JSON.stringify(String(url).endsWith("/health")?{status:"ok",backend:"openbot-agent-service"}:{agents:[],...(advertised?{localCapabilities:["agent-folders-v1"]}:{})}),{status:200});
  const transport=new LocalTermuxTransport({url:"http://127.0.0.1:8787",token:"fixture"});
  await transport.connect();
  assert.deepEqual(transport.localCapabilities(),["base"]);
  advertised=true;await transport.connect();
  assert.deepEqual(transport.localCapabilities(),["base","agent-folders-v1"]);
  await transport.disconnect();
  assert.deepEqual(transport.localCapabilities(),["base"]);
  console.log("PASS: old backend hides project folders, patched backend enables, disconnect clears");
} finally {await rm(dir,{recursive:true,force:true})}
