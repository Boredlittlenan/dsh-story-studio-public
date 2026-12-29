#!/usr/bin/env node
// This entry point is for DSH and local scripts. It never starts a model.
import {readFileSync,statSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {dataFolder} from './identity.mjs';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {prepareOpening,exportSettings,readOpening} from './openings.mjs';
import {importFiles} from './tavern.mjs';
import {initialPack} from './pack.mjs';
import {StoryStore} from './story-store.mjs';

const guide=`故事导演 · 本地资料管理
  node story-data.mjs check <设定.json 或资料目录>
  node story-data.mjs convert <设定.json 或资料目录> <新文件.story.json>
  node story-data.mjs import <设定.json 或资料目录>
  node story-data.mjs list
  node story-data.mjs world-import <独立世界书.json>
  node story-data.mjs world-list
  node story-data.mjs world-export <世界书 ID 或唯一前缀> <新文件.json>
  node story-data.mjs export <开局 ID 或唯一前缀> <新文件.story.json>
  node story-data.mjs backup <新文件.sqlite>
默认使用 DSH_HOME 下的故事库。加 --preview 访问旧版 preview.sqlite，或用 --db <文件> 选择独立测试库。
check、convert 不碰数据库。相同内容重复导入会复用，修改后生成新开局，不覆盖已有故事。
备份含所有故事和私人记录，导出的设定含角色私有资料。`;

function load(src){
  if(!statSync(src).isDirectory())return importFiles([readOpening(readFileSync(src,'utf8'))]);
  const {pack,initial}=initialPack(src);
  return exportSettings(pack,initial.map(x=>({...x,n:0})));
}
function output(dest,data){
  const path=resolve(dest);
  writeFileSync(path,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
  return path;
}
async function run(){
  const {positionals:[cmd,a,b,...extra],values:opts}=parseArgs({allowPositionals:true,options:{
    db:{type:'string'},preview:{type:'boolean'},help:{type:'boolean',short:'h'}
  }});
  if(!cmd||opts.help||cmd==='help'){console.log(guide);return}
  const counts={check:1,convert:2,import:1,export:2,list:0,backup:1,'world-import':1,'world-list':0,'world-export':2};
  if(!Object.hasOwn(counts,cmd)||extra.length||counts[cmd]!==[a,b].filter(x=>x!==undefined).length||opts.db&&opts.preview)
    throw Error('参数错误，请用 --help 查看用法');
  const file=opts.db?resolve(opts.db):opts.preview?fileURLToPath(new URL('./preview.sqlite',import.meta.url)):
    resolve(process.env.DSH_HOME||join(homedir(),'.dsh'),dataFolder,'stories.sqlite');
  const prepared=['check','convert','import'].includes(cmd)?prepareOpening(load(a)):null;
  if(cmd==='check')return prepared.summary;
  if(cmd==='convert')return {...prepared.summary,path:output(b,prepared.data)};
  const writing=cmd==='import'||cmd==='world-import';
  if(!existsSync(file)&&!writing){
    if(cmd==='list'||cmd==='world-list')return [];
    throw Error('还没有故事库，请先导入开局或打开故事导演');
  }
  if(writing)mkdirSync(dirname(file),{recursive:true});
  const db=new StoryStore(file);
  try{
    if(cmd==='world-import')return db.saveWorldbook(load(a));
    if(cmd==='world-list')return db.worldbooks();
    if(cmd==='world-export'){
      const rows=db.worldbooks().filter(x=>x.id.startsWith(a));
      if(rows.length!==1||a.length<8)throw Error('请从 world-list 选择至少八位且唯一的编号');
      return {...rows[0],path:output(b,db.readWorldbook(rows[0].id))};
    }
    if(cmd==='import')return db.installOpening(prepared.data);
    if(cmd==='list')return db.library();
    if(cmd==='export'){
      const rows=db.library().filter(x=>x.id.startsWith(a));
      if(rows.length!==1||a.length<8)throw Error('请从 list 选择至少八位且唯一的开局 ID');
      return {...rows[0],path:output(b,db.readOpening(rows[0].id))};
    }
    const dest=resolve(a);
    writeFileSync(dest,'',{flag:'wx',mode:0o600});
    await db.backupTo(dest);
    return {path:dest,bytes:statSync(dest).size};
  }finally{db.close()}
}
try{const out=await run();if(out)console.log(JSON.stringify(out,null,2))}
catch(e){
  console.error(JSON.stringify({error:e.code==='EEXIST'?'目标文件已经存在，请换一个新文件名':e.message}));
  process.exitCode=1;
}
