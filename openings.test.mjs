import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Stage} from './stage.mjs';
import {StoryStore} from './story-store.mjs';
import {prepareOpening,readOpening} from './openings.mjs';

const here=fileURLToPath(new URL('./',import.meta.url));
import {testOpening as example} from './fixtures.mjs';
function scratch(t){
  const dir=mkdtempSync(join(tmpdir(),'story-io-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function stageTest(t,mode='blank'){
  const service=new Stage(':memory:');
  t.after(()=>service.close());
  let current;
  const call=async(op,params={})=>{
    const v=await service.handle('test',{mode:current?.mode??mode,op,rev:current?.rev,...params});
    if(v.branch)current=v;
    return v;
  };
  return {service,call};
}
test('开局检查拒绝重复名字、悬空引用、历史内容及未授权的公共范围',()=>{
  const malformed=[
    d=>d.characters.push(d.characters[0]),d=>d.relationships[0].to='无名氏',
    d=>d.addresses[0].use='unknown',d=>d.addresses[0].forms=['甲','甲'],
    d=>d.history=['SECRET'],d=>d.world[0].scope='everybody',d=>d.characters[0].thought='test'
  ];
  for(const mutate of malformed){const d=example();mutate(d);assert.throws(()=>prepareOpening(d))}
  assert.throws(()=>readOpening('not json'),/JSON/);
  assert.equal(prepareOpening(readOpening('\uFEFF'+JSON.stringify(example()))).summary.id,prepareOpening(example()).summary.id);
});
test('开局库导入不碰原局，主动角色私有记忆、世界范围、方向称呼和不同版本均可回读',async t=>{
  const {call,service}=stageTest(t);
  await call('view');const old=await call('say',{text:'原来的局',hearers:[]});
  const data=example();
  const check=await call('checkOpening',{data});assert.equal(check.exists,false);
  assert.equal(service.db.library().length,0);
  await assert.rejects(call('importOpening',{data:{...data,history:[]}}));
  assert.equal(service.db.library().length,0);
  const added=await call('importOpening',{data});
  assert.equal(added.imported.added,true);
  assert.equal((await call('importOpening',{data})).imported.added,false);
  assert.equal(added.branch,old.branch);
  assert.equal(added.rev,old.rev);
  const mode='book:'+added.imported.id;
  const start=await call('view',{mode});
  assert.equal(start.tip,0);
  const [a,b]=start.actors;
  const scope={target:a.id,scene:'日常',use:'direct'};
  const ctx=actor=>service.db.context(start.branch,actor,{address:scope});
  assert.match(ctx(a.id),/没署名/);
  assert.match(ctx(b.id),/两间票窗/);
  assert.match(ctx(b.id),/秦老师/);
  assert.doesNotMatch(ctx(b.id),/没署名|信封的封口|秦姐/);
  const v=await call('say',{text:'有人来取信封。',hearers:[a.id]});
  assert.match(JSON.stringify(service.db.directorContext(service.db.cursor(v.branch))),/封口完好/);
  await call('role',{name:'新人',text:'中途出场'});
  const changed=await call('importOpening',{data:{...data,title:'独立开局'}});
  assert.equal(changed.library.length,2);
  const seed=JSON.parse((await call('exportOpening')).text);
  assert.equal(prepareOpening(seed).summary.id,check.id);
  assert.doesNotMatch(JSON.stringify(seed),/中途出场|有人来取/);
  assert.match((await call('exportState')).text,/中途出场/);
  await call('rewind',{cut:1});
  assert.doesNotMatch((await call('exportState')).text,/中途出场/);
  assert.equal((await call('view',{mode:'blank'})).lines[0].body,'原来的局');
  assert.equal((await service.handle('separate',{op:'view',mode})).tip,0);
});
test('文本导出覆盖全部消息页，排除内心、私有导演设定和其他分支',async t=>{
  const {call}=stageTest(t);
  await call('view');
  const actor=(await call('role',{name:'夏',text:'私人卡片'})).actors[0].id;
  await call('note',{kind:'observation',actor,slot:'保密',text:'SECRET'});
  for(let i=0;i<32;i++)await call('say',{text:'台词_'+i+'。',hearers:[actor]});
  await call('reply',{actor,hearers:[],manual:true,type:'thought',text:'这是内心'});
  const v=await call('scene',{text:'夜色渐浓',hearers:[actor]});
  assert.ok(v.more);
  const {text}=await call('exportText',{showThoughts:true});
  assert.match(text,/台词_0。/);assert.match(text,/夜色渐浓/);
  assert.doesNotMatch(text,/SECRET|私人卡片|这是内心/);
  await call('rewind',{cut:4});
  assert.doesNotMatch((await call('exportText')).text,/夜色渐浓|台词_2。/);
});
test('CLI 预检不建库、导出不覆盖，在线备份可重开并切换历史',async t=>{
  const dir=scratch(t),file=join(dir,'work.sqlite');
  function run(args,success=true){
    const r=spawnSync(process.execPath,[join(here,'story-data.mjs'),'--db',file,...args],{encoding:'utf8',windowsHide:true});
    assert.equal(r.status,success?0:1,r.stderr);
    return JSON.parse(success?r.stdout:r.stderr);
  }
  const source=join(dir,'source.json');writeFileSync(source,JSON.stringify(example()));
  const info=run(['check',source]);
  assert.ok(!existsSync(file));
  const imported=run(['import',source]);
  assert.equal(info.id,imported.id);
  const out=join(dir,'opening.json');
  run(['export',info.id.slice(0,8),out]);
  run(['export',info.id,out],false);
  assert.equal(run(['import',out]).added,false);
  assert.equal(run(['list']).length,1);
  const service=new Stage(file);
  const send=(op,v,extra)=>service.handle('user',{mode:'blank',op,rev:v?.rev,...extra});
  const first=await send('view');
  const old=await send('say',first,{text:'以前',hearers:[]});
  const current=await send('rewind',old,{cut:0});
  const copy=join(dir,'safe.sqlite');
  try{run(['backup',copy]);run(['backup',copy],false)}finally{service.close()}
  const restored=new StoryStore(copy);
  try{
    assert.equal(restored.cursor(old.branch).branch,current.branch);
    const v=restored.switchTo(restored.cursor(old.branch),old.branch);
    assert.equal(restored.transcript(v)[0].body,'以前');
    assert.equal(restored.library()[0].id,info.id);
  }finally{restored.close()}
});
