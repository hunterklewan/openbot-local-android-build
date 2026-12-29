#!/usr/bin/env python3
"""Generate V6 source-only backend installer with known V3 and V5 baselines.
Known baseline checks prevent overwriting local user modifications. Talk to no network, touch no DB.
"""
import base64,hashlib,json,sys,subprocess
from pathlib import Path
root,baseline,v5,out=map(Path,sys.argv[1:5])
files=["src/termux/main.ts","src/termux/team-api.ts","src/termux/project-folders.ts","src/termux/inf-gateway.ts","src/termux/inf-http-adapter.mjs","src/termux/inf-http-adapter.d.mts","src/termux/dock-status.ts"]
sha=lambda x:hashlib.sha256(x).hexdigest()
spec=[]
for file in files:
    data=(root/file).read_bytes()
    if file in files[:2]:
        before=(baseline/Path(file).name).read_bytes()
        upstream=subprocess.check_output(["git","show","HEAD:"+file],cwd=root)
        known=list(set([sha(before),sha(upstream),sha((v5/file).read_bytes())]))
    else: known=[sha((v5/file).read_bytes())] if (v5/file).exists() else []
    spec.append(dict(path=file,known=known,required=file in files[:2],sha=sha(data),data=base64.b64encode(data).decode()))
header='''#!/data/data/com.termux/files/usr/bin/sh
set -eu
cd "${OPENBOT_SOURCE_DIR:-$HOME/openbot-termux}"
command -v bun >/dev/null || { echo "Bun not installed"; exit 1; }
# Source-only patch; the service is not restarted automatically.
bun - <<'INSTALL_V6'
import {readFileSync,writeFileSync,mkdirSync,renameSync,existsSync,copyFileSync,unlinkSync} from "node:fs";
import {createHash} from "node:crypto";
import {dirname,join} from "node:path";
const files='''
footer=''';
const sha=(bytes)=>createHash("sha256").update(bytes).digest("hex");
const plan=[];
for(const f of files){
  const actual=existsSync(f.path)?sha(readFileSync(f.path)):null;
  if(actual===f.sha)continue;
  if(actual===null?f.required:!f.known.includes(actual))
    throw new Error("Source differs from known V3/upstream: "+f.path+". Not changed; review local modifications first.");
  const bytes=Buffer.from(f.data,"base64");
  if(sha(bytes)!==f.sha)throw new Error("Invalid packaged patch: "+f.path);
  plan.push({f,bytes,existing:actual!==null});
}
if(!plan.length){console.log("V6 backend source already installed; no restart performed.");process.exit(0)}
const backup=join(".openbot-v6-source-backup",String(Date.now()));
mkdirSync(backup,{recursive:true,mode:0o700});
const written=[];
try{
  for(const {f,existing} of plan)if(existing){const dest=join(backup,f.path);mkdirSync(dirname(dest),{recursive:true,mode:0o700});copyFileSync(f.path,dest)}
  for(const {f,bytes,existing} of plan){
    const tmp=f.path+".v6-stage-"+process.pid;
    writeFileSync(tmp,bytes,{mode:0o600});renameSync(tmp,f.path);written.push({f,existing});
  }
  console.log("V6 source patch installed. Backup: "+backup);
  console.log("Existing OpenBot database and account settings untouched. When all agents are idle, restart the service once.");
}catch(error){
  for(const {f,existing} of written.reverse()){
    if(existing)copyFileSync(join(backup,f.path),f.path);else if(existsSync(f.path))unlinkSync(f.path);
  }
  throw error;
}
INSTALL_V6
'''
out.write_text(header+json.dumps(spec,separators=(",",":"))+footer)
out.chmod(0o700)
