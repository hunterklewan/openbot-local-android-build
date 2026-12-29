// Authenticated local OpenBot API surface. Mount only AFTER existing Bearer-token validation.
// The INF credential remains in memory in Termux; never returns to UI or appears in logs.
import type { AgentFolders } from "../main/agent-folders";
import { InfError, InfHttpAdapter, redeemPairingCode } from "./inf-http-adapter.mjs";

type PairInfo = {pid:number;version:string;directory:string};
type Input = Record<string, unknown>;
export function createInfGateway(folders: AgentFolders) {
  let linked: InfHttpAdapter | null = null;
  let identity: PairInfo | null = null;
  let serial=0;
  const disconnected=()=>({connected:false,writeEnabled:false});
  function drop() { serial++; linked?.disconnect(); linked=null; identity=null; }
  function get() {
    if(!linked || !identity) throw new InfError("connect","Pair local INF first.");
    return linked;
  }
  return {
    async call(method:string,path:string,body:Input|null):Promise<{status:number;value:unknown}> {
      try {
        const ok=(value:unknown)=>({status:200,value});
        if(method==="GET" && path==="/api/inf/state") return ok(identity?{connected:true,writeEnabled:false,...identity}:disconnected());
        if(method==="POST" && path==="/api/inf/projects") return ok(await folders.browse(typeof body?.path==="string"?body.path:null));
        if(method==="POST" && path==="/api/inf/disconnect") {drop();return ok(disconnected());}
        if(method==="POST" && path==="/api/inf/connect") {
          if(body?.confirmed!==true || typeof body.endpoint!=="string" || typeof body.project!=="string" ||
              typeof body.credential!=="string" || typeof body.mode!=="string" || !["code","token"].includes(body.mode))
            return {status:400,value:{error:"invalid_pairing"}};
          drop();const current=serial;
          const endpoint=body.endpoint, project=body.project, username="opencode";
          const chosen=await folders.browse(project);
          if(!chosen || chosen.path===chosen.home) return {status:400,value:{error:"select_project_subfolder"}};
          const password=body.mode==="code"?await redeemPairingCode({endpoint,code:body.credential,confirmed:true}):body.credential;
          const adapter=new InfHttpAdapter({endpoint,username,password,writePolicyVerified:false});
          const info=await adapter.connect(chosen.path);
          if(current!==serial) {adapter.disconnect();return {status:409,value:{error:"pairing_replaced"}};}
          linked=adapter;identity=info;
          return ok({connected:true,writeEnabled:false,...info});
        }
        if(method==="POST" && path==="/api/inf/sessions") {
          const adapter=get();
          const page=await adapter.listSessionStatuses({limit:30,cursor:typeof body?.cursor==="string"?body.cursor:null});
          // One bounded page; selected session details fetched separately.
          return ok(page);
        }
        if(method==="POST" && path==="/api/inf/detail" && typeof body?.id==="string") {
          const adapter=get(),id=body.id;
          const [session,state,messages,context]=await Promise.all([adapter.getSession(id),adapter.status(id),adapter.messages(id,{limit:30}),adapter.context(id)]);
          return ok({session,state,messages,context,writeEnabled:false});
        }
        // Never expose generic OpenCode forwarding or unauthenticated writes.
        return {status:404,value:{error:"route_not_supported"}};
      } catch(error) {
        if(error instanceof InfError) {
          if(["auth","network","connect","uncertain-write"].includes(error.code)) drop();
          const status=error.status===401||error.status===403?403: error.code==="connect"?409: error.code==="network"?503:400;
          return {status,value:{error:error.code,message:error.message}};
        }
        // Do not stringify an unknown error (it could contain credentials or request bodies).
        return {status:503,value:{error:"inf_unavailable",message:"Local INF request failed."}};
      }
    }
  };
}
