import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, symlink, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir=await mkdtemp(join(tmpdir(),'openbot-v5-fixture-'));
try {
  const root=join(dir,'storage'), outside=join(dir,'private');
  await Promise.all([mkdir(root),mkdir(outside)]);
  await mkdir(join(root,'XshotReskin'));
  await mkdir(join(root,'Android'));
  await symlink(outside,join(root,'escape'));
  await writeFile(join(root,'XshotReskin','keep.txt'),'existing project');
  const calls=[];
  const base={
    async browse(path){return {path,parentPath:'/',home:'private',volumes:[],truncated:false,entries:(await readdir(path)).filter(x=>!x.endsWith('.txt')).map(name=>({name,path:join(path,name)}))}},
    async add(agent,path){calls.push([agent,path]);return {outcome:'added'}},
    async exclude(agent,path){calls.push([agent,path]);return {outcome:'excluded'}},
    async remove(){return {outcome:'removed'}}
  };
  const source=(await readFile(new URL('./project-folders.ts',import.meta.url),'utf8')).replace('import { HttpError } from "../main/team-api/http-error";','class HttpError extends Error { constructor(status: number, message: string){super(message);this.status=status;} status: number; }');
  const stub=join(dir,'project-folders.ts');await writeFile(stub,source);
  const {restrictProjectFolders}=await import(stub);
  const folders=restrictProjectFolders(base,root);
  const result=await folders.browse(null);
  assert.equal(result.parentPath,null);
  assert.deepEqual(result.entries.map(x=>x.name),['XshotReskin']);
  assert.deepEqual(result.volumes,[{name:'Shared storage',path:root}]);
  await assert.rejects(()=>folders.browse(outside),{status:403});
  await assert.rejects(()=>folders.browse(join(root,'Android')),{status:403});
  await assert.rejects(()=>folders.add('a',root),{status:403});
  await assert.rejects(()=>folders.add('a',join(root,'escape')),{status:403});
  await assert.rejects(()=>folders.add('a',join(root,'Android')),{status:403});
  await folders.add('a',join(root,'XshotReskin'));
  assert.deepEqual(calls,[['a',join(root,'XshotReskin')]]);
  await folders.remove('a',join(root,'XshotReskin'));
  assert.equal(await readFile(join(root,'XshotReskin','keep.txt'),'utf8'),'existing project');
  await assert.rejects(()=>restrictProjectFolders(base,join(root,'missing')).browse(null),{status:503});
  console.log('PASS: selection, parent root, symlink escape, Android private folder, no project deletion, missing storage');
} finally {await rm(dir,{recursive:true,force:true})}
