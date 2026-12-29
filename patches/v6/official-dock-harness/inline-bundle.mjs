import {readFile,writeFile,readdir,mkdir} from "node:fs/promises";
import {resolve,join} from "node:path";
import {createHash} from "node:crypto";
const directory=resolve(process.argv[2]);const target=resolve(process.argv[3]);
const files=await readdir(directory);
if(files.some(x=>x!=="dock.iife.js"&&x!=="dock.js"&&x!=="dock.css"))
  throw new Error("Unexpected external assets; refusing to ship a partially local bundle: "+files.join(","));
const jsName=files.find(x=>x==="dock.iife.js"||x==="dock.js");
if(!jsName||!files.includes("dock.css")||files.length!==2)throw new Error("Expected one bundled JS and one CSS.");
const js=(await readFile(join(directory,jsName),"utf8")).replace(/<\/script/gi,"<\\/script");
const css=(await readFile(join(directory,"dock.css"),"utf8")).replace(/<\/style/gi,"<\\/style");
if(!js.includes("OpenBotDockHost")||!css.includes(".agent-dock-panel"))throw new Error("Official dock or host contract missing.");
// All Vite output assets must be inlined. Source strings in third-party code may contain URLs,
// but runtime network is blocked by CSP and host navigation policy.
if(/@import\s+(?:url\()?(?:['"])?(?:https?:|\/\/)/i.test(css))
  throw new Error("Remote CSS import is forbidden.");
const hash=createHash("sha256").update(js).digest("base64");
const policy=[
  "default-src 'none'","script-src 'sha256-"+hash+"' 'wasm-unsafe-eval'","style-src 'unsafe-inline'",
  "img-src data: blob:","font-src data:","connect-src data: blob:","media-src data: blob:",
  "worker-src blob:","object-src 'none'","frame-src 'none'","base-uri 'none'","form-action 'none'"
].join("; ");
const html='<!doctype html>\n<html lang="en" data-surface="agent-dock"><head><meta charset="utf-8">'+
  '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">'+
  '<meta http-equiv="Content-Security-Policy" content="'+policy+'">'+
  '<title>OpenBot AgentDock</title><style>'+css+'</style></head><body><div id="root"></div><script type="module">'+js+'</script></body></html>\n';
await mkdir(target,{recursive:true});
await writeFile(join(target,"index.html"),html);
console.log("Single local HTML:",Buffer.byteLength(html),"bytes; CSP script SHA256:",hash);
