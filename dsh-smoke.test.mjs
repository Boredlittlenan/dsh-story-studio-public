import {advancePins,identity,nextScene,agreedCut} from './continuity.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NativeStories} from './native.mjs';
import {importFiles} from './tavern.mjs';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {isFeedback,readTurn,selectCast,roleLabels,onStage} from './staging.mjs';
import {testOpening} from './fixtures.mjs';
import {pathLayout} from './ui/paths.mjs';
import {dialogueMood} from './script.mjs';
const book=testOpening();
const opts={model:'chosen-model',provider:'host-route',reasoningEffort:'high',tools:[{name:'never'}]};
const session={id:'main',header:{cwd:'/story',createdAt:10}};
const plan={version:1,scene:'雨落在售票亭的玻璃上。',newActors:[],cast:['秦禾','方理']};
function fixture(t,file=':memory:'){
  const instance=new NativeStories(file);
  t.after(()=>instance.close());
  const mode='book:'+instance.db.installOpening(book).id;
  const api=(op,p={},s=session)=>instance.handle(s.id,{op,...p},s);
  const enable=()=>api('configure',{mode,active:true,thoughts:false,player:'',project:true});
  return {instance,api,enable};
}
function generator(answers,sent){
  return {async *adapterStream(request){
    sent.push(request);
    const text=answers.shift();
    yield {type:'reasoning-delta',index:0,text:'mock reasoning'};
    for(const c of text)yield {type:'text-delta',index:1,text:c};
    yield {type:'usage',usage:{inputTokens:4,outputTokens:7}};
    yield {type:'finish',reason:{kind:'stop'}};
  }};
}
test('空白会话的模式双向切换保留开局资料，预设不接管普通聊天和子任务',async t=>{
  const {api,instance}=fixture(t);
  let current='dsh-story-studio';
  instance.preset=()=>current;
  assert.equal((await api('status')).active,true);
  assert.equal(instance.config({id:'s',header:{origin:'subagent'}}).active,false);
  const book='book:'+instance.db.installOpening(testOpening()).id;
  await api('configure',{mode:book,active:true,thoughts:true,player:''});
  for(const choice of ['standard','dsh-story-studio','chat','dsh-story-studio']){
    current=choice;
    instance.event(session,{type:'agent-preset/selected',data:{agentPreset:choice}});
    const {config}=await api('panel');
    assert.equal(config.active,choice==='dsh-story-studio');
    assert.equal(config.mode,book);
    assert.equal(config.thoughts,true);
  }
});
test('改写较早的发言在同一个会话生成分支，重新选回时恢复原来的后文',async t=>{
  const {api,instance,enable}=fixture(t);
  await enable();
  instance.stage.speech=async()=> 'test';
  await run(instance,1,{text:'今天查旧车次'});
  await run(instance,2,{text:'下一站是哪里'});
  const old=await api('panel');
  const source=await api('editSource',{rev:old.rev,messageId:'u1'});
  assert.deepEqual(source,{prompt:'今天查旧车次',branch:true});
  const request={rev:old.rev,messageId:'u1',prompt:'改查明天的班次'};
  await assert.rejects(api('edit',{...request,messageId:'a1'}),/发言/);
  await assert.rejects(api('edit',{...request,prompt:'  '}),/16000/);
  await assert.rejects(api('edit',{...request,rev:-1}),/版本/);
  const draft=await api('edit',request);
  assert.equal((await api('tree')).versions.length,1);
  const {sent}=await run(instance,3,{text:draft.prompt});
  assert.doesNotMatch(JSON.stringify(sent),/今天查旧车次|下一站是哪里/);
  const v=await api('panel');
  assert.notEqual(old.branch,v.branch);
  assert.equal((await api('tree')).versions.length,2);
  assert.equal((await api('extra',{messageId:'u2'})).hidden,true);
  assert.equal((await api('extra',{messageId:'u3'})).options.length,2);
  assert.deepEqual(await api('finished',{seq:70}),{ready:true,messageId:'a3',rev:v.rev});
  assert.equal((await api('status')).busy,false);
  await api('choosePath',{branch:old.branch,rev:v.rev});
  assert.equal((await api('finished',{seq:70})).ready,false);
  assert.equal((await api('extra',{messageId:'a3'})).hidden,true);
  assert.equal((await api('panel')).tip,old.tip);
  assert.equal((await api('extra',{messageId:'u2'})).active,true);
  await assert.rejects(api('edit',{...request,rev:(await api('panel')).rev,messageId:'u3'}),/发言/);
});
test('未完成的末条消息支持原位重发，失败不会占用新版本，试音只发固定句',async t=>{
  const {api,instance,enable}=fixture(t);
  const p=await enable();
  const reads=[];
  instance.stage.speech=async(text,voice)=>{reads.push({text,voice});return 'audio'};
  await api('previewVoice',{voice:p.voices[0],text:'不允许传入的正文'});
  assert.equal(reads.length,1);assert.doesNotMatch(reads[0].text,/正文/);
  await assert.rejects(api('previewVoice',{voice:'x'}),/声线/);
  assert.equal(reads.length,1);
  await run(instance,1,{text:'错别字',commit:false});
  assert.equal((await api('finished',{seq:30})).ready,false);
  const request={rev:p.rev,messageId:'u1',prompt:'修订后'};
  assert.deepEqual(await api('editSource',request),{prompt:'错别字',branch:false});
  const first=await api('edit',request);
  await api('cancelRetry',{key:first.key});
  assert.equal((await api('editSource',request)).prompt,'错别字');
  await api('edit',request);
  await run(instance,2,{text:request.prompt,commit:false});
  assert.equal((await api('extra',{messageId:'u1',user:true})).hidden,true);
  await assert.rejects(api('edit',request),/发言/);
  await api('edit',{...request,messageId:'u2',prompt:'我改好了'});
  await run(instance,3,{text:'我改好了'});
  const panel=await api('panel');
  assert.equal(panel.branch,p.branch);
  assert.equal(panel.versions.length,1);
  assert.equal((await api('finished',{seq:70})).ready,true);
  assert.equal((await api('extra',{messageId:'u3'})).options.length,1);
  assert.equal((await api('extra',{messageId:'u2',user:true})).hidden,true);
});
async function run(instance,n,{answers=[JSON.stringify(plan),'动作｜她把票放好。\n内心｜蓝色的暗记。\n对白｜钥匙在钟楼。','对白｜我去拿。'],text='我想找一张车票。',sent=[],s=session,commit=true}={}){
  const base=20*n;
  const head={...s,readEvents:async()=>[{type:'agent/inbox/spliced',seq:base-2,data:{inserted:[{id:'u'+n}]}}]};
  const event=(type,data,seq)=>instance.event(head,{type,data,seq});
  event('turn/start',{},base);
  event('user/message',{id:'u'+n,source:{kind:'user'},content:[{type:'text',text}]},base+2);
  event('user/message',{id:'noise',source:{kind:'runtime-context'},content:[{type:'text',text:'UNRELATED_PLUGIN'}]},base+3);
  const stream=instance.route(generator(answers,sent),head,opts,()=>assert.fail('unexpected fallback'));
  const chunks=[];
  try{
    for await(const c of stream)chunks.push(c);
    event('assistant/message',{message:{id:'a'+n},interrupted:!commit},base+8);
  }finally{event('turn/end',{},base+10)}
  return {sent,chunks,visible:chunks.filter(c=>c.type==='text-delta').map(c=>c.text).join('')};
}
test('情绪仅作用于紧邻的对白，不投射隐私、不混入正文和下一名演员的请求',async t=>{
  const {api,instance,enable}=fixture(t);await enable();
  const {sent,visible}=await run(instance,1,{answers:[JSON.stringify(plan),
    '内心｜我很害怕。\n情绪｜愤怒\n对白｜住手！\n对白｜先等等。\n情绪｜紧张\n动作｜我站起来。\n对白｜去哪？',
    '情绪｜随便的词\n对白｜坐下吧。\n情绪｜激动对白｜我做到了！']});
  assert.doesNotMatch(visible,/情绪|愤怒|激动|害怕/);
  const info=await api('extra',{messageId:'a1',script:true});
  assert.deepEqual(info.parts.filter(p=>p.type==='dialogue').map(p=>p.mood),['愤怒',undefined,undefined,undefined,'激动']);
  assert.ok(info.parts.every(p=>p.type==='dialogue'||!p.mood));
  assert.ok((await api('extra',{messageId:'a1'})).parts.every(p=>!p.mood));
  assert.doesNotMatch(JSON.stringify(sent.at(-1)).split('角色当前可用资料').at(-1).slice(-500),/"mood"/);
  for(const text of ['你很紧张。','我没有紧张。','我好害怕吗？','我很害怕他会来。','她说她很生气。','我不生气了。'])
    assert.equal(dialogueMood({type:'dialogue',text}),undefined);
  for(const mood of ['压抑','紧张','兴奋','渴望','依恋','克制','羞怯','情动'])
    assert.equal(dialogueMood({type:'dialogue',text:'我很'+mood+'。'}),mood);
  assert.equal(dialogueMood({type:'thought',text:'我很激动。'}),undefined);
  assert.equal(dialogueMood({type:'dialogue',text:'我一点都不紧张！',mood:'紧张'}),undefined);
  assert.equal(dialogueMood({type:'dialogue',text:'我开心。',mood:'惊喜'}),'惊喜');
  assert.ok(!(await api('tree')).nodes.some(n=>JSON.stringify(n).includes('害怕')));
});
test('故事树按实际共同轮次分叉。删除可恢复，保留后代、分页与旧版本隔离',async t=>{
  const {api,instance,enable}=fixture(t);await enable();
  await run(instance,1);await run(instance,2);
  const initial=await api('tree');
  const set=async(op,p={})=>api(op,{rev:(await api('tree')).rev,...p});
  await assert.rejects(set('deletePath',{branch:initial.current}),/至少/);
  const second=await set('forkPath',{messageId:'a1',title:'新方向'});
  await run(instance,3);
  const third=await set('forkPath',{messageId:'a1'});
  await run(instance,4);
  await set('renamePath',{branch:third.branch,title:'到站'});
  const tree=await api('tree');
  assert.equal(tree.versions[2].title,'到站');
  assert.deepEqual(tree.versions.map(v=>v.end),['a2','a3','a4']);
  for(const horizontal of [true,false]){
    const layout=pathLayout(tree,{horizontal});
    const parent=layout.nodes.find(n=>n.round?.answerId==='a1');
    assert.equal(parent.children.length,3);
    assert.equal(new Set(parent.children.map(n=>horizontal?n.y:n.x)).size,3);
    assert.ok(parent.children.every(n=>horizontal?n.x>parent.x:n.y>parent.y));
  }
  await set('deletePath',{branch:initial.current});
  await assert.rejects(set('choosePath',{branch:initial.current}));
  assert.equal((await api('extra',{messageId:'a2'})).hidden,true);
  assert.ok(!(await api('extra',{messageId:'a1'})).hidden);
  assert.deepEqual((await api('extra',{messageId:'a1'})).options,[third.branch]);
  assert.deepEqual((await api('extra',{messageId:'a4'})).options,[second.branch,third.branch]);
  assert.deepEqual((await api('tree')).nodes.map(n=>n.answerId),['a1','a3','a4']);
  await set('deletePath',{branch:third.branch});
  assert.equal((await api('tree')).current,second.branch);
  await set('restorePath',{branch:initial.current});
  assert.equal((await api('tree')).current,initial.current);
  assert.ok(!(await api('extra',{messageId:'a2'})).hidden);
  await assert.rejects(api('renamePath',{rev:tree.rev,branch:second.branch,title:'错版'}),/版本/);
  await assert.rejects(set('forkPath',{messageId:'a4'}),/当前/);
  await assert.rejects(set('restorePath',{branch:'outside'}));
  await set('forkPath',{start:true});
  assert.equal((await api('tree')).rounds.length,0);
});
test('删除后优先回到最近的可用祖先，导演指令也可以只修改公开场景',async t=>{
  const {api,instance,enable}=fixture(t);await enable();
  const set=async(op,p={})=>api(op,{rev:(await api('tree')).rev,...p});
  const text='/director 两名站员到场';
  await run(instance,1,{text});
  const {parts}=await api('extra',{messageId:'a1',script:true});
  assert.ok(parts.find(p=>p.type==='direction'));
  const {n}=parts.find(p=>p.type==='scene');
  await set('rewrite',{messageId:'a1',edits:[{n,i:0,text:'天色很暗。'}]});
  const {visible}=await run(instance,2,{answers:[],text});
  assert.match(visible,/天色很暗/);
  assert.doesNotMatch(visible,/director|站员到场/);
  const grandparent=(await api('tree')).current;
  const parent=await set('forkPath');
  const child=await set('forkPath');
  await set('deletePath',{branch:parent.branch});
  await set('deletePath',{branch:child.branch});
  assert.equal((await api('tree')).current,grandparent);
});
test('直接改写正文沿用原收听范围。原路径不变，取消不提交，不调用模型',async t=>{
  const {api,instance,enable}=fixture(t);await enable();
  await run(instance,1);await run(instance,2);
  const tree=await api('tree');
  const edit=edits=>api('rewrite',{messageId:'a1',rev:tree.rev,edits});
  const {parts}=await api('extra',{messageId:'a1',script:true});
  const {n,i}=parts.find(x=>x.type==='dialogue');
  const scene=parts.find(x=>x.type==='scene');
  for(const item of [{n,i:i-1},{n:1,i:0},{n:50,i:0}])await assert.rejects(edit([{...item,text:'测试'}]),/公开/);
  const edits=[{n,i,text:'钥匙在车库。'},{n:scene.n,i:0,text:'雨停了。'}];
  const {prompt}=await edit(edits);
  await run(instance,3,{text:prompt,answers:[],commit:false});
  assert.equal((await api('tree')).versions.length,1);
  await edit(edits);
  const result=await run(instance,4,{text:prompt,answers:[]});
  assert.equal(result.sent.length,0);
  assert.match(result.visible,/雨停了。.*钥匙在车库。/s);
  assert.doesNotMatch(result.visible,/蓝色的暗记|钟楼/);
  const current=await api('tree');
  assert.equal(current.versions[1].action,'rewrite');
  assert.equal(current.nodes.at(-1).reply,'钥匙在车库。');
  assert.deepEqual(current.rounds.map(x=>x[0]),['a4']);
  const c=instance.cursor(session.id,instance.j.get(session.id));
  const saved=instance.db.recentPerformance(c,'role-1');
  assert.ok(saved.some(e=>e.body==='钥匙在车库。'));
  assert.ok(!saved.some(e=>/蓝色的暗记|钟楼/.test(e.body)));
  assert.deepEqual((await api('inspect',{messageId:'a4'})).calls,[]);
  await api('choosePath',{branch:tree.current,rev:current.rev});
  assert.ok((await api('extra',{messageId:'a1',script:true})).parts.some(p=>p.text==='钥匙在钟楼。'));
  assert.equal((await api('tree')).rounds.length,2);
});
test('长篇故事按需展开每轮，概览只留分岔与落点',()=>{
  const nodes=Array.from({length:5000},(_,i)=>({answerId:i+1,previous:i,selected:true}));
  const tree={nodes,current:'a',versions:[{branch:'a',end:nodes.length}]};
  assert.equal(pathLayout(tree).nodes.length,2);
  assert.equal(pathLayout(tree,{detail:true}).nodes.length,5001);
});
test('原生项目按宿主选择分开调用导演和角色，保留流式推理、观看权限与记忆边界',async t=>{
  const {api,instance,enable}=fixture(t);
  const init=await enable();
  const {sent,chunks,visible}=await run(instance,1);
  assert.equal(sent.length,3);
  for(const req of sent){
    assert.equal(req.model,opts.model);assert.equal(req.provider,opts.provider);assert.equal(req.reasoningEffort,'high');
    assert.ok(!req.tools&&!req.sessionId);assert.doesNotMatch(JSON.stringify(req),/UNRELATED_PLUGIN/);
  }
  assert.match(JSON.stringify(sent[1]),/没署名/);
  assert.doesNotMatch(JSON.stringify(sent[2]),/蓝色的暗记|没署名/);
  assert.match(JSON.stringify(sent[2]),/钥匙在钟楼/);
  assert.match(visible,/秦禾[\s\S]+方理/);assert.doesNotMatch(visible,/蓝色|内心｜|mock reasoning/);
  assert.equal(chunks.filter(x=>x.type==='reasoning-delta').length,3);
  assert.equal(chunks.at(-2).usage.outputTokens,21);
  assert.deepEqual(chunks.filter(x=>x.type==='block-start').map(x=>x.index),chunks.filter(x=>x.type==='block-end').map(x=>x.index));
  const v=await api('panel');assert.equal(v.tip,4);assert.equal(v.versions.length,1);
  assert.doesNotMatch(JSON.stringify(v),/蓝色/);
  assert.equal((await api('cut',{messageId:'a1'})).atSeq,17);
  assert.equal((await api('cut',{messageId:'a1',after:true})).atSeq,28);
  await api('configure',{...init.config,thoughts:true});
  assert.match(JSON.stringify(await api('extra',{messageId:'a1'})),/蓝色/);
  const child={id:'new',header:{cwd:'/story',createdAt:Date.now()+1}};
  assert.equal((await api('status',{},child)).active,true);
  assert.equal((await api('panel',{},child)).tip,0);
  assert.equal((await api('status',{},{id:'other',header:{cwd:'/other'}})).active,false);
});
test('取消、格式错误与未启用的普通会话都不会写入故事',async t=>{
  const {api,instance,enable}=fixture(t);
  let result='';
  for await(const value of instance.route({},session,opts,()=>['ordinary']))result+=value;
  assert.equal(result,'ordinary');
  await enable();
  await run(instance,1,{commit:false});
  await assert.rejects(run(instance,2,{answers:[JSON.stringify(plan),'无标记的台词']}),/分行/);
  assert.equal((await api('panel')).tip,0);
  assert.equal(instance.j.last('main'),undefined);
});
test('手改正文、标签、关键词和删除按人物生效，重建及重启后保持，回退重试只继承截止点',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'story-native-'));
  const file=join(dir,'test.sqlite');
  const {api,instance,enable}=fixture(t,file);
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  await enable();await run(instance,1);
  const initial=await api('panel');
  const [a,b]=initial.actors.map(x=>x.id);
  const db=instance.db;
  const search=(v,actor,query)=>api('search',{actor,query,rev:v.rev});
  const hit=(await search(initial,a,'钟楼')).rows[0];
  const v=await api('editMemory',{rev:initial.rev,actor:a,key:hit.key,text:'钥匙在天台。',tags:['收藏'],words:['青铜']});
  assert.equal(v.tip,initial.tip);
  assert.equal((await search(v,a,'青铜')).rows.length,1);
  assert.equal((await search(v,a,'收藏')).rows.length,1);
  assert.equal((await search(v,a,'钟楼')).rows.length,0);
  assert.equal((await search(v,b,'钟楼')).rows.length,1);
  assert.match(db.context(v.branch,a,{live:true}),/天台/);
  assert.doesNotMatch(db.context(v.branch,a,{live:true}),/钟楼/);
  await assert.rejects(api('deleteMemory',{actor:a,key:hit.key,rev:initial.rev}),/版本/);
  await assert.rejects(api('deleteMemory',{actor:b,key:hit.key,rev:v.rev}),/没有/);
  const hidden=db.recall(v.branch,a,'蓝色')[0];
  await assert.rejects(api('editMemory',{actor:a,key:hidden.key,text:'猜测',rev:v.rev}),/没有/);
  await run(instance,2);
  const after=await api('panel');
  const deleted=await api('deleteMemory',{rev:after.rev,actor:a,key:hit.key});
  assert.equal((await search(deleted,a,'天台')).rows.length,0);
  assert.deepEqual(db.trace(deleted.branch,a,hit.key),[]);
  db.reindex();
  assert.equal(db.recall(deleted.branch,a,'青铜').length,0);
  assert.equal(db.recall(v.branch,a,'青铜').length,1);
  const child={id:'child',inheritedEventCount:38,header:{isSeeded:true},readEvents:async()=>[{type:'assistant/message',data:{message:{id:'a1'}}}]};
  const resumed=await api('adopt',{parent:'main',messageId:'a2',after:false},child);
  assert.equal(resumed.tip,4);
  assert.equal(db.recall(resumed.branch,a,'青铜').length,1);
  assert.match((await api('exportText',{rev:deleted.rev})).text,/钟楼/);
  const copy=new NativeStories(file);
  try{
    assert.equal(copy.db.recall(resumed.branch,a,'青铜').length,1);
    assert.equal(copy.db.recall(deleted.branch,a,'天台').length,0);
  }finally{copy.close()}
});
test('开局记忆、公共事实、长文与翻页的修改独立，原始包不变',async t=>{
  const {api,instance,enable}=fixture(t);
  const v=await enable(),[a,b]=v.actors.map(c=>c.id);
  const db=instance.db;
  const shared=db.recall(v.branch,a,'排片表')[0];
  const edited=await api('editMemory',{rev:v.rev,actor:a,key:shared.key,text:'我只看到海报。'});
  assert.doesNotMatch(db.context(edited.branch,a),/排片表/);
  assert.match(db.context(edited.branch,b),/排片表/);
  const prior=db.recall(edited.branch,a,'没署名')[0];
  const deleted=await api('deleteMemory',{rev:edited.rev,actor:a,key:prior.key});
  assert.doesNotMatch((await api('exportState',{rev:deleted.rev})).text,/没署名/);
  assert.match((await api('exportOpening',{rev:deleted.rev})).text,/没署名/);
  const long='钟'.repeat(790)+'檀木匣';
  for(let i=1;i<=6;i++)await run(instance,i,{text:i===1?long:'又来了'+i});
  const head=await api('panel');
  const find=(query,offset)=>api('search',{actor:a,query,offset,rev:head.rev});
  const first=await find('',0),second=await find('',20);
  assert.ok(first.more&&second.rows.length);
  assert.equal((await find('匣',0)).rows[0].body,long);
  assert.equal(new Set([...first.rows,...second.rows].map(r=>r.key)).size,20+second.rows.length);
});
test('上一幕出场名单、称呼依据和私有证据不跨人、不跨版本',async t=>{
  const {api,instance,enable}=fixture(t);
  const head=await enable();
  const actor=head.actors[1].id;
  const first={...plan,cast:['方理','秦禾']};
  await run(instance,1,{answers:[JSON.stringify(first),'对白｜以后当面都叫你秦老师。','内心｜午夜才开另一扇门。\n对白｜就这样吧。']});
  const evidence={kind:'address',owner:'方理',target:'秦禾',slot:'日常',forms:[{name:'秦老师',when:'在单位'}],
    sourceN:3,quote:'以后当面都叫你秦老师'};
  const solo={...plan,cast:['方理'],changes:[evidence]};
  const {sent}=await run(instance,2,{answers:[JSON.stringify(solo),'对白｜秦老师。']});
  const payload=r=>JSON.parse(r.messages[0].content[0].text.split('\n').at(-1));
  assert.deepEqual(payload(sent[0]).previousCast,['方理','秦禾']);
  assert.equal(payload(sent[1]).addresses.length,1);
  const panel=await api('panel');
  const addr=panel.fields.find(x=>x.kind==='address');
  assert.match(addr.body,/秦老师/);
  assert.equal(instance.db.trace(panel.branch,actor,addr.key).length,2);
  const hidden={...evidence,quote:'午夜才开另一扇门',sourceN:4};
  const valid={kind:'profile',owner:'方理',slot:'轮班',text:'今晚值夜班',quote:'今晚值夜班'};
  const thirdPlan={...solo,changes:[hidden,null,{...evidence,quote:'今晚值夜班',sourceN:null,forms:[{}]},valid]};
  const kept=await run(instance,3,{text:'方理今晚值夜班。',answers:[JSON.stringify(thirdPlan),'对白｜好。']});
  const saved=await api('panel');
  assert.match(kept.visible,/好。/);
  assert.doesNotMatch(JSON.stringify(kept.sent[1]),/午夜才开/);
  assert.equal(saved.fields.find(x=>x.kind==='address').key,addr.key);
  assert.equal(saved.fields.find(x=>x.kind==='profile').body,'今晚值夜班');
  const third=await run(instance,4);
  assert.deepEqual(payload(third.sent[0]).previousCast,['方理']);
  const prior={id:'before',header:{isSeeded:true},inheritedEventCount:38,readEvents:async()=>[{type:'assistant/message',data:{message:{id:'a1'}}}]};
  const restored=await api('adopt',{parent:'main',messageId:'a2',after:false},prior);
  assert.match(restored.fields.find(x=>x.kind==='address').body,/秦姐/);
  assert.equal(instance.db.trace(restored.branch,actor,addr.key).length,0);
});
test('导演补充不成为台词，临时人选不进入新局，导入资料不污染当前进度',async t=>{
  const {api,instance,enable}=fixture(t);
  const initial=await enable();
  const cmd='导演，场外记录甲乙丙。';
  const draft={...plan,cast:['钟师傅'],newActors:[{name:'钟师傅',card:'值班电工'}]};
  const {sent}=await run(instance,1,{text:cmd,answers:[JSON.stringify(draft),'对白｜我来看看。']});
  assert.doesNotMatch(JSON.stringify(sent[1]),/甲乙丙/);
  const panel=await api('panel');
  const id=panel.actors.at(-1).id;
  assert.equal(instance.db.recall(panel.branch,id,'甲乙丙').length,0);
  await api('configure',{...initial.config,player:id,project:true});
  const next={id:'fresh',header:{cwd:session.header.cwd,createdAt:Date.now()+100}};
  const unopened=await api('panel',{},next);
  assert.equal(unopened.config.player,'');
  assert.equal(unopened.config.active,true);
  assert.equal(unopened.actors.length,2);
  const newBook=await api('importOpening',{data:{...book,title:'另一个开局'}});
  await assert.rejects(api('configure',{...initial.config,mode:'book:'+newBook.book}),/新建会话/);
  assert.equal((await api('panel')).branch,panel.branch);
  const ordinary={id:'ordinary',header:{cwd:'/another',createdAt:Date.now()+100}};
  assert.equal((await api('status',{},ordinary)).active,false);
  assert.equal((await api('status',{}, {...ordinary,id:'old',header:{cwd:'/story',createdAt:0}})).active,false);
});
test('酒馆 V2、V3 与独立世界书合并，不执行扩展、不引入历史问候',async t=>{
  const {api}=fixture(t);
  const entry={comment:'车站',content:'夜里关闭。',keys:['车站']};
  const card=name=>({name,description:'乘客',personality:'细心',first_mes:'不该导入的往事',extensions:{secret:'不该导入的脚本'},character_book:{entries:[entry]}});
  const pack=importFiles([{spec:'chara_card_v2',data:card('林一')},{spec:'chara_card_v3',data:card('林二')},
    {entries:{0:{comment:'车站',content:entry.content,key:entry.keys},1:{comment:'废弃',content:'不使用',disable:true}}}]);
  assert.equal(pack.world.length,2);assert.equal(pack.world[1].enabled,false);
  assert.equal(pack.characters.length,2);
  assert.doesNotMatch(JSON.stringify(pack),/不该导入/);
  const v=await api('importOpening',{data:pack});
  assert.equal(v.library[0].publicWorld,0);
  assert.throws(()=>importFiles([{}]),/请选择|请单独/);
});
test('同名公共设定在当前轮覆盖，导出与回退仍能分别取得现在和开局',async t=>{
  const {api,instance,enable}=fixture(t);
  const initial=await enable();
  const next='旧电影院今晚已经暂停营业。';
  const changes=[{kind:'world',slot:'旧电影院',text:'今晚已经暂停营业。',quote:next}];
  const {sent}=await run(instance,1,{answers:[JSON.stringify({...plan,changes}),'对白｜门关了。','对白｜那我们走吧。'],text:'导演，公开设定：'+next});
  assert.doesNotMatch(JSON.stringify(sent[1]),/排片表/);
  assert.match(JSON.stringify(sent[1]),/旧电影院 · 今晚已经暂停营业/);
  const v=await api('panel');
  assert.equal(v.world.filter(w=>w.title==='旧电影院').length,0);
  assert.doesNotMatch(instance.db.context(v.branch,v.actors[0].id,{live:true}),/排片表/);
  const exported=JSON.parse((await api('exportState',{rev:v.rev})).text);
  assert.equal(exported.world.filter(w=>w.title==='旧电影院').length,1);
  assert.match((await api('exportOpening',{rev:v.rev})).text,/排片表/);
  const child={id:'first',header:{isSeeded:true},inheritedEventCount:18,readEvents:async()=>[{seq:7,type:'assistant/message',data:{message:{id:'ordinary-before-story'}}}]};
  const before=await api('adopt',{parent:'main',messageId:'a1',after:false},child);
  assert.deepEqual(before.world,initial.world);
  assert.match(instance.db.context(before.branch,before.actors[0].id),/排片表/);
});
test('现场事件只有见证者记得，缺席角色不会被写入私人经历或通过世界书读到',async t=>{
  const {api,instance,enable}=fixture(t);
  const initial=await enable(),[a,b]=initial.actors.map(x=>x.id);
  const line='当前编号是测试序列';
  const changes=[{kind:'world',slot:'现场',text:line,quote:line},
    {kind:'observation',owner:'方理',slot:'号码',text:line,quote:line}];
  await run(instance,1,{text:line,answers:[JSON.stringify({...plan,cast:['秦禾'],changes}),'对白｜看到了。']});
  const v=await api('panel');
  assert.ok(instance.db.recall(v.branch,a,line).length);
  assert.equal(instance.db.recall(v.branch,b,line).length,0);
  assert.doesNotMatch(instance.db.context(v.branch,b,{query:line,live:true}),/测试序列/);
  assert.equal(v.fields.find(e=>e.n===1&&e.kind==='world').owner,'@director');
  const exported=JSON.parse((await api('exportState',{rev:v.rev})).text);
  assert.equal(exported.world.find(w=>w.title==='现场').scope,'director');
  const {sent}=await run(instance,2,{answers:[JSON.stringify({...plan,cast:['方理']}),'对白｜你在看什么？']});
  assert.match(JSON.stringify(sent[0]),/测试序列/);
  assert.doesNotMatch(JSON.stringify(sent[1]),/测试序列/);
});
test('老存档中误列为公共的现场事件在重建和分支时继续隔离，不改写历史原文',async t=>{
  const {instance,enable}=fixture(t);
  const v=await enable(),db=instance.db;
  const initial=instance.cursor('main',v.config);
  const [a,b]=v.actors.map(x=>x.id);
  const old='临时号码九十八';
  const c=db.say(initial,{text:old,hearers:[a],events:[{key:'old-screen',owner:'@world',kind:'world',body:old,slot:'manual.world.现场'}]});
  db.reindex();
  db.fork(c.branch,'older-child',c.tip);
  for(const branch of [c.branch,'older-child']){
    assert.match(db.context(branch,a,{query:old,live:true}),/九十八/);
    assert.doesNotMatch(db.context(branch,b,{query:old,live:true}),/九十八/);
    assert.equal(db.recall(branch,b,old).length,0);
    assert.equal(db.snapshot(branch).fields.find(x=>x.key==='old-screen').owner,'@director');
    assert.equal(db.trace(branch,'@director','old-screen')[0].body,old);
  }
});
test('同一原生会话的重试、版本轮换、取消、树形切换与逐个调用快照',async t=>{
  const {api,instance,enable}=fixture(t);
  await enable();
  await run(instance,1);
  await run(instance,2,{text:'前一条路径'});
  const old=await api('panel');
  const prepare=()=>api('retry',{messageId:'a1',rev:old.rev});
  await prepare();
  await run(instance,3,{commit:false});
  assert.equal((await api('panel')).branch,old.branch);
  assert.equal((await api('tree')).versions.length,1);
  await prepare();
  const generation=await run(instance,4,{answers:[JSON.stringify(plan),'对白｜另一条路径。','对白｜好的。']});
  const newest=await api('panel');
  assert.notEqual(newest.branch,old.branch);
  assert.equal(newest.tip,4);
  assert.equal((await api('tree')).versions.length,2);
  const info=await api('extra',{messageId:'a4'});
  assert.deepEqual(info.options,[old.branch,newest.branch]);
  assert.equal(info.index,1);
  assert.equal((await api('extra',{messageId:'u2'})).hidden,true);
  await assert.rejects(api('inspect',{messageId:'a2'}));
  const log=await api('inspect',{messageId:'a4'});
  assert.equal(log.calls.length,3);
  assert.deepEqual(log.calls.map(c=>c.context),generation.sent.map(r=>r.messages[0].content[0].text));
  assert.equal(log.calls[1].reasoning,'mock reasoning');
  assert.doesNotMatch(JSON.stringify(log),/前一条路径/);
  await api('choosePath',{rev:newest.rev,branch:old.branch});
  assert.equal((await api('panel')).tip,8);
  assert.doesNotMatch((await api('exportText',{rev:(await api('panel')).rev})).text,/另一条路径/);
  await api('rollback',{rev:(await api('panel')).rev,messageId:'u2'});
  const back=await api('panel');
  assert.equal(back.tip,4);
  assert.ok(!JSON.stringify(back.lines).includes('前一条路径'));
  await run(instance,5,{text:'分歧'});
  assert.equal((await api('extra',{messageId:'u5'})).options.length,2);
  assert.equal((await api('extra',{messageId:'u1'})).index,0);
  assert.equal((await api('tree')).versions.length,3);
  assert.equal(instance.j.db.prepare('SELECT count(*) AS n FROM story_bindings').get().n,1);
});
test('定向表演资料只给指定角色，副关键词缺失时不投放',async t=>{
  const {api,instance}=fixture(t);
  const data=testOpening();
  data.world.push({title:'专项',text:'蓝色提示',keys:['秦禾'],performers:['秦禾'],secondaryKeys:['试演']},
    {title:'公共表演规则',text:'舞台标签',constant:true,performers:['*']});
  const mode='book:'+instance.db.installOpening(data).id;
  await api('configure',{mode,active:true,thoughts:false,player:''});
  const a=await run(instance,1,{text:'秦禾，你好'});
  assert.doesNotMatch(JSON.stringify(a.sent),/蓝色提示/);
  const b=await run(instance,2,{text:'准备试演'});
  assert.match(JSON.stringify(b.sent[1]),/蓝色提示/);
  assert.doesNotMatch(JSON.stringify(b.sent[2]),/蓝色提示/);
  for(const request of b.sent)assert.match(JSON.stringify(request),/舞台标签/);
  const out=importFiles([{entries:[{key:['A'],keysecondary:['B'],selective:true,content:'规则'}]}]);
  assert.deepEqual(out.world[0].secondaryKeys,['B']);
});


test('世界书按版本更新，公共设定和初始档不变，回到更新前会恢复原来的规则',async t=>{
  const {api,instance,enable}=fixture(t);
  const base=await enable();
  await run(instance,1);
  const old=await api('panel');
  const next=testOpening();
  next.characters[0].card='不应替换';
  next.world[0].text='不应替换';
  next.world[1]={title:'新版',text:'新版表演规则',constant:true,performers:['*']};
  const book=instance.db.installOpening(next).id;
  const updated=await api('updateWorld',{book,rev:old.rev});
  assert.equal(updated.currentBook,book);
  assert.deepEqual(updated.cards,base.cards);
  assert.match(updated.world[0].text,/排片表/);
  assert.equal(updated.versions.at(-1).action,'world');
  assert.doesNotMatch((await api('exportOpening',{rev:updated.rev})).text,/新版表演规则/);
  assert.match((await api('exportState',{rev:updated.rev})).text,/新版表演规则/);
  const {sent}=await run(instance,2);
  for(const req of sent)assert.match(JSON.stringify(req),/新版表演规则/);
  const v=await api('panel');
  await api('rollback',{messageId:'u1',rev:v.rev});
  assert.equal((await api('status')).tip,0);
  assert.deepEqual((await api('panel')).world,base.world);
  await api('choosePath',{rev:(await api('panel')).rev,branch:updated.branch});
  assert.equal((await api('panel')).currentBook,book);
  assert.equal((await api('status')).tip,v.tip);
});
test('旧版继承会话重试首轮后可以在自己的会话切回原回答',async t=>{
  const {api,instance,enable}=fixture(t);await enable();await run(instance,1);
  const child={id:'child',header:{isSeeded:true},inheritedEventCount:29,readEvents:async()=>[{seq:28,type:'assistant/message',data:{message:{id:'a1'}}}]};
  const v=await api('panel',{},child);
  await api('retry',{messageId:'a1',rev:v.rev},child);
  await run(instance,2,{s:child});
  const a=await api('extra',{messageId:'a2'},child);
  assert.equal(a.options[0],v.branch);
  await api('choosePath',{branch:a.options[0],rev:a.rev},child);
  assert.equal((await api('panel',{},child)).branch,v.branch);
  assert.equal((await api('extra',{messageId:'a1'},child)).index,0);
  assert.equal((await api('tree')).versions.length,1);
});

test('角色倾向、场景投放和与会者隔离随当前版本回切，未发出的提示不进入调用',async t=>{
  const {api,instance}=fixture(t);
  const data=testOpening();
  data.characters.push({name:'丙',card:'成年旅客'});
  data.world.push(
    {title:'节奏',text:'心动时刻',trigger:'attraction',performers:['秦禾'],keys:['秦禾'],secondaryKeys:['拥吻']},
    {title:'回应',text:'明确回应',trigger:'intimacy',performers:['*']},
    {title:'现场',text:'处理冲突',trigger:'violence',performers:['*']});
  const mode='book:'+instance.db.installOpening(data).id;
  await api('configure',{mode,active:true,thoughts:false,player:'role-2'});
  const text='秦禾，我靠近了一点。';
  const first=await run(instance,1,{text});
  assert.doesNotMatch(JSON.stringify(first.sent),/心动时刻/);
  const v=await api('panel');
  await api('note',{rev:v.rev,actor:'role-0',kind:'profile',slot:'亲密倾向',text:'长期压抑'});
  const next=await run(instance,2,{text});
  assert.match(JSON.stringify(next.sent[0]),/心动时刻/);
  assert.match(JSON.stringify(next.sent[1]),/心动时刻/);
  assert.doesNotMatch(JSON.stringify(next.sent[2]),/心动时刻|长期压抑|明确回应/);
  assert.equal((await api('inspect',{messageId:'a2'})).calls[1].delivery.trace[0].via,'心动与试探');
  const last=await api('panel');
  await api('retry',{rev:last.rev,messageId:'a1'});
  const replay=await run(instance,3,{text});
  assert.doesNotMatch(JSON.stringify(replay.sent),/心动时刻|长期压抑/);
  assert.equal((await api('panel')).cards[0].desire,'自然');
  await api('choosePath',{branch:last.branch,rev:(await api('panel')).rev});
  assert.equal((await api('panel')).cards[0].desire,'长期压抑');
  const refusal=await run(instance,4,{text:'秦禾，别靠近我！'});
  assert.doesNotMatch(JSON.stringify(refusal.sent),/心动时刻|明确回应/);
  const fight=await run(instance,5,{text:'他们扭打起来。'});
  for(const call of fight.sent)assert.match(JSON.stringify(call),/处理冲突/);
  assert.doesNotMatch(JSON.stringify(fight.sent),/心动时刻|明确回应/);
});

test('旁观时同场演员能直接互问并在续写时换序，私下想法仍不进入下一人的材料',async t=>{
  const {instance,enable}=fixture(t);
  await enable();
  const payload=req=>JSON.parse(req.messages[0].content[0].text.split('\n').at(-1));
  const first=await run(instance,1,{text:'我在秦禾和方理旁边，没插话。',answers:[
    JSON.stringify(plan),'对白｜方理，票根在哪？\n内心｜千万别提后门。','动作｜我拿出票根。\n对白｜秦禾，背后的号码你认得吗？'
  ]});
  const speaker=payload(first.sent[1]),other=payload(first.sent[2]);
  assert.ok(payload(first.sent[0]).exchange);
  assert.deepEqual(speaker.exchange.others,['方理']);
  assert.equal(other.exchange.lastSpeaker,'秦禾');
  assert.equal(other.visible[0].text,'方理，票根在哪？');
  assert.doesNotMatch(JSON.stringify(other),/千万别提后门/);
  const next=await run(instance,2,{text:'继续',answers:[
    JSON.stringify({...plan,cast:['方理','秦禾']}),'对白｜是十二号。','对白｜我去找站长。'
  ]});
  assert.ok(payload(next.sent[0]).exchange);
  assert.match(payload(next.sent[1]).facts,/票根在哪/);
  assert.equal(payload(next.sent[2]).exchange.lastSpeaker,'方理');
  const solo=await run(instance,3,{text:'我单独跟秦禾说话。',answers:[JSON.stringify({...plan,cast:['秦禾']}),'对白｜你说。']});
  assert.ok(!payload(solo.sent[1]).exchange);
});

test('动作对白黏行且标签跨流式分片时，仍然按段落分开并隐藏内心',async t=>{
  const {instance,enable}=fixture(t);
  await enable();
  const {visible,sent}=await run(instance,1,{answers:[JSON.stringify(plan),
    '动作｜我站起身。对白｜好。内心｜私下的顾虑。动作｜我挥手。对白｜行动','对白｜对']});
  assert.match(visible,/\*我站起身。\*\n\n好。\n\n\*我挥手。\*\n\n行动/);
  assert.ok(visible.endsWith('对'));
  assert.doesNotMatch(visible,/私下的顾虑|[｜]/);
  assert.doesNotMatch(JSON.stringify(sent[2]),/私下的顾虑/);
});

test('主动邀请和表演习惯来自当前分支本人可见的记录，接受、删除和回退互不串线',async t=>{
  const {api,instance}=fixture(t);
  const data=testOpening();
  data.characters[0].card='28岁，性格活泼。';
  data.characters[1].card='25岁。';
  data.relationships.push({from:'秦禾',to:'方理',relation:'情侣'});
  const mode='book:'+instance.db.installOpening(data).id;
  await api('configure',{mode,active:true,thoughts:false,player:'role-1'});
  const take=async(n,text,answer)=>{
    const {sent}=await run(instance,n,{text,answers:[JSON.stringify({...plan,cast:['秦禾']}),answer]});
    return JSON.parse(sent[1].messages[0].content[0].text.split('\n').at(-1));
  };
  const first=await take(1,'屋里只有我们两个。','动作｜我用指尖轻敲桌子。\n对白｜我想亲你。');
  assert.match(first.sceneGuide,/交往/);
  const silence=await take(2,'继续','对白｜外头还有人吗？');
  assert.match(silence.sceneGuide,/到此为止/);
  assert.match(silence.deliveryHints,/敲桌子/);
  const saved=await api('panel');
  await api('rollback',{rev:saved.rev,messageId:'a2'});
  const accepted=await take(3,'好呀。','对白｜过来。');
  assert.match(accepted.sceneGuide,/兑现/);
  const after=await take(4,'继续','动作｜我往前挪了半步。');
  assert.match(after.sceneGuide,/已经回应/);
  await api('choosePath',{branch:saved.branch,rev:(await api('panel')).rev});
  const actor='role-0';
  for(const query of ['敲桌子','想亲你']){
    const rev=(await api('panel')).rev;
    const hit=(await api('search',{rev,actor,query})).rows.find(r=>r.body.includes(query));
    await api('deleteMemory',{actor,key:hit.key,rev});
  }
  const erased=await take(5,'继续','对白｜说说你的想法。');
  assert.doesNotMatch(erased.deliveryHints,/敲桌子/);
  assert.match(erased.sceneGuide,/主动把日常/);
});

test('仅独立续写指令当作幕后输入，承接场景但不伪造玩家对白、同意或记忆',async t=>{
  const {api,instance,enable}=fixture(t);
  await enable();
  const take=(n,text,answer,changes=[])=>run(instance,n,{text,answers:[
    JSON.stringify({...plan,cast:['秦禾'],changes}),answer
  ]});
  await take(1,'我轻轻回吻她。','对白｜我想再待一会儿。');
  const invalid=[{kind:'relationship',owner:'秦禾',target:'方理',slot:'关系',text:'对象',quote:'继续'}];
  const {sent}=await take(2,'继续','动作｜我垂下眼睛。',invalid);
  const payload=req=>JSON.parse(req.messages[0].content[0].text.split('\n').at(-1));
  assert.equal(payload(sent[0]).direction,true);
  const actor=payload(sent[1]);
  assert.ok(actor.transition&&!actor.heard&&!actor.speaker);
  assert.match(actor.facts,/我轻轻回吻她/);
  assert.ok(!actor.changes.some(s=>s.includes('对象')));
  const call=(await api('inspect',{messageId:'a2'})).calls[1];
  assert.ok(call.delivery.signals[0].channels.includes('intimacy'));
  assert.equal(instance.j.round(session.id,'a2').prompt,'继续');
  const spoken=await take(3,'“继续。”','对白｜好。');
  const next=payload(spoken.sent[1]);
  assert.equal(next.heard,'“继续。”');
  assert.doesNotMatch(next.facts,/玩家说\] 继续/);
  assert.match(next.facts,/我垂下眼睛/);
  const long=await take(4,'我说，继续。','对白｜嗯。');
  assert.equal(payload(long.sent[1]).heard,'我说，继续。');
});

test('上一位演员口述旧事时，后一位接着做笔录，不重开冲突',async t=>{
  const {instance,enable,api}=fixture(t);await enable();
  await run(instance,1,{text:'有人过来找当事人登记。',answers:[
    JSON.stringify(plan),'对白｜刚才那人一拳打到我了。','对白｜知道了。'
  ]});
  const {calls}=await api('inspect',{messageId:'a1'});
  for(const call of calls)for(const s of call.delivery.signals)assert.deepEqual(s.channels,['aftermath']);
});

test('登记时只给本人核对录制起点，晚到者没有现场记忆，删除记忆后重新计算',async t=>{
  const {instance,enable,api}=fixture(t);await enable();
  const solo={...plan,cast:['秦禾']};
  await run(instance,1,{text:'灯光师突然挥拳。',answers:[
    JSON.stringify(solo),'动作｜我按下录音键。'
  ]});
  await run(instance,2,{text:'保安把双方拉开了。',answers:[
    JSON.stringify(solo),'动作｜我按停录音。'
  ]});
  const text='有人来找当事人登记。';
  const answers=()=>[JSON.stringify(plan),'对白｜我只记得后半段。','对白｜我刚到。'];
  await run(instance,3,{text,answers:answers()});
  const calls=(await api('inspect',{messageId:'a3'})).calls;
  const guide=call=>call.delivery.signals[0].guide;
  assert.match(guide(calls[1]),/录制前.*挥拳.*按下录音.*按停录音/);
  assert.match(guide(calls[2]),/没有参加上一轮/);
  const actor=JSON.parse(calls[2].context.split('\n').at(-1));
  assert.equal(actor.perspective.self,'方理');
  assert.equal(actor.perspective.wasInLastScene,false);
  assert.match(guide(calls[2]),/不能认作自己/);
  assert.doesNotMatch(calls[2].context,/录音键|灯光师/);
  const c=instance.cursor(session.id,instance.j.get(session.id));
  const m=instance.db.recall(c.branch,'role-0','录音键',10).find(e=>e.body==='我按下录音键。');
  instance.db.changeMemory(c,'role-0',m.key,null);
  await run(instance,4,{text,answers:answers()});
  assert.doesNotMatch((await api('inspect',{messageId:'a4'})).calls[1].context,/录音键|录制前的现场信息/);
});

const payload=req=>JSON.parse(req.messages[0].content[0].text.split('\n').at(-1));
test('场外反馈不调用模型，不占用轮次、不触发朗读或新增未完成的发言',async t=>{
  const {api,instance,enable}=fixture(t);
  const before=await enable();
  for(const [i,text] of ['反馈：界面遮住了车站名','/ooc 和编剧说一下','（插件按钮失效了）','编队里看不到角色了','DSH 怎么不显示缓存命中率'].entries()){
    const {visible,sent}=await run(instance,i+1,{text,answers:[]});
    assert.deepEqual(sent,[]);
    assert.match(visible,/场外反馈/);
    assert.equal((await api('extra',{messageId:'u'+(i+1),user:true})).active,false);
    assert.equal((await api('finished',{seq:(i+1)*20+10})).ready,false);
  }
  assert.equal((await api('panel')).tip,before.tip);
  assert.equal((await api('panel')).rev,before.rev);
  assert.deepEqual((await api('tree')).rounds,[]);
  assert.equal(isFeedback('“这个插件按钮失效了。”'),false);
  assert.equal(isFeedback('导演，安排他们讨论插件的问题。'),false);
  assert.equal(isFeedback('有几个问题想让 Codex 你来的时候检查一下。'),true);
  const {sent}=await run(instance,6);
  assert.doesNotMatch(JSON.stringify(sent),/界面遮住|和编剧说|看不到角色/);
});
test('同一括号内分别处理进场、离场、主观判断，内心与导演说明不进公开台词',async t=>{
  const {api,instance,enable}=fixture(t);
  await enable();
  await run(instance,1,{text:'（我跟着秦禾离开，只有我们两个）'});
  const {sent}=await run(instance,2,{text:'（方理从路口走过来，秦禾有事先离开。方理不知道我的代号是青玉，以为我在等车）（我抬头，心里想，藏好那串钥匙）（别替我回应）来找我吗？'});
  assert.equal(sent.length,2);
  const director=payload(sent[0]),actor=payload(sent[1]);
  assert.deepEqual(director.blocking.offstage,['秦禾']);
  assert.deepEqual(director.blocking.arrivals,['方理']);
  assert.equal(director.blocking.instructions,'别替我回应');
  assert.doesNotMatch(JSON.stringify(director),/青玉|藏好|等车/);
  assert.equal(actor.name,'方理');
  assert.equal(actor.heard,'来找我吗？');
  assert.match(actor.playerAction,/路口.*离开.*抬头/);
  assert.equal(actor.privateCue,'我以为玩家在等车');
  assert.doesNotMatch(JSON.stringify(actor),/青玉|藏好|别替我回应/);
  const v=await api('panel');
  const recall=async name=>(await api('search',{rev:v.rev,actor:v.actors.find(x=>x.name===name).id,query:'等车'})).rows;
  assert.equal((await recall('秦禾')).length,0);
  assert.equal((await recall('方理')).length,1);
  const next=await run(instance,3,{text:'（只和秦禾聊）等我一下。'});
  assert.doesNotMatch(JSON.stringify(next.sent),/藏好|青玉|我以为玩家在等车/);
});
test('独处不让旁人听见，提到别人不算进场，重生成和切分支分别恢复在场范围',async t=>{
  const {instance,enable,api}=fixture(t);
  await enable();
  const first=await run(instance,1,{text:'（我跟着方理离开）'});
  assert.deepEqual(first.sent.slice(1).map(x=>payload(x).name),['方理']);
  const second=await run(instance,2,{text:'秦禾过来了吗？'});
  assert.deepEqual(second.sent.slice(1).map(x=>payload(x).name),['方理']);
  assert.equal(payload(second.sent[0]).blocking.aloneWith,'方理');
  const prefix=await api('panel');
  await run(instance,3,{text:'（秦禾从后门进来，方理先走了）'});
  const original=await api('panel');
  assert.equal(instance.db.lastFocus(original.branch),'-');
  const request=await api('retry',{messageId:'a3',rev:original.rev});
  await run(instance,4,{text:request.prompt});
  const retry=await api('panel');
  assert.notEqual(original.branch,retry.branch);
  assert.equal(instance.db.lastFocus(retry.branch),'-');
  await api('rollback',{rev:retry.rev,messageId:'a4'});
  const rolled=await api('panel');
  assert.equal(rolled.tip,prefix.tip);
  assert.equal(instance.db.lastFocus(rolled.branch),'方理');
  assert.deepEqual((await api('crew')).calls.map(x=>x.name),['导演','方理']);
  await api('choosePath',{rev:rolled.rev,branch:original.branch});
  assert.deepEqual((await api('crew')).calls.map(x=>x.name),['导演','秦禾']);
  assert.equal(instance.db.lastFocus(original.branch),'-');
});
test('换地点和明确接待动作解除上轮独处，职业不唯一、回忆、转述、尚未到场均不派遣',()=>{
  const labels=roleLabels([['秦禾','秦禾\n【秦禾 · 剧院的检票员】'],['方理','方理\n身份：放映员']]);
  const read=text=>readTurn(text,plan.cast,['方理'],{solo:'方理',labels});
  assert.equal(read('（回到方理的家）好大。').focus,'');
  assert.equal(read('（我们走进大厅）').focus,'');
  assert.equal(read('（来到剧院，我只跟方理说）').focus,'方理');
  for(const text of ['你认识秦禾吗？','（我想起秦禾站在门口的样子）','（如果秦禾走过来）','（我等秦禾进来）','（秦禾还没进来）','（我心里想起秦禾）','（我没看见秦禾）']){
    assert.equal(read(text).focus,'方理',text);
  }
  for(const text of ['（秦禾已经备好了票，招呼我进场）','（秦禾站在门口候着）','（一名检票员递来两张票）']){
    const turn=read(text);
    assert.equal(turn.focus,'',text);
    assert.ok(selectCast({...plan,cast:['方理']},turn,'玩家').includes('秦禾'),text);
  }
  const room='灯下，一名检票员已经站在门口候着。';
  assert.deepEqual(onStage(room,plan.cast,labels),['秦禾']);
  assert.deepEqual(onStage('方理提到“秦禾在门口候着”。',plan.cast,labels),[]);
  assert.deepEqual(onStage('另一名检票员站在门口。',plan.cast,labels),[]);
  const ambiguous=roleLabels(plan.cast.map(n=>[n,'职业：检票员']));
  assert.deepEqual(onStage(room,plan.cast,ambiguous),[]);
});
test('旁观和双人进场允许接话，只有环境时允许零演员，点名排除优先',async t=>{
  const names=plan.cast;
  const turn=readTurn('（方理朝这里走来，秦禾喊我看车，我没插话）',names);
  assert.deepEqual(selectCast({...plan,cast:['方理']},turn,'玩家'),['方理','秦禾']);
  const aside=readTurn('（只对秦禾说，方理不要出现）你觉得方理呢？',names);
  assert.deepEqual(selectCast(plan,aside,'玩家'),['秦禾']);
  assert.equal(aside.stage,'');
  const privateTalk=readTurn('（只想和方理单独对话）你见过秦禾吗？',names);
  assert.deepEqual(selectCast(plan,privateTalk,'玩家'),['方理']);
  const topic=readTurn('这里只有你认识方理吗？',names,['秦禾'],{solo:'秦禾'});
  assert.deepEqual(selectCast(plan,topic,'玩家'),['秦禾']);
  assert.equal(readTurn('（我向外走）那就走吧。',names).shortReply,true);
  assert.equal(readTurn('“这句话（还有括号）就是台词”',names).heard,'“这句话（还有括号）就是台词”');
  assert.equal(readTurn('明天还会来吗？',names).fast,false);
  const {instance,api,enable}=fixture(t);
  await enable();
  const {sent,visible}=await run(instance,1,{text:'导演，只写雨后的空街。',answers:[JSON.stringify({...plan,cast:[]})]});
  assert.equal(sent.length,1);
  assert.match(visible,/雨/);
  assert.equal((await api('panel')).tip,2);
});
test('会话编队只公布状态，调用详情随生成刷新，原生用量每次只计最后一帧',async t=>{
  const {instance,api,enable}=fixture(t);
  await enable();
  const event=(type,data,seq)=>instance.event(session,{type,data,seq});
  event('turn/start',{},1);
  event('user/message',{id:'user',source:{kind:'user'},content:[{type:'text',text:'我在等车。'}]},2);
  const answers=[JSON.stringify(plan),'对白｜到了。','对白｜上车吧。'];
  const runtime={async *adapterStream(){
    const i=3-answers.length;
    yield {type:'reasoning-delta',index:0,text:'临时片段'};
    const crew=await api('crew'),live=await api('inspect',{live:true});
    assert.equal(crew.busy,true);
    assert.equal(crew.calls[i].status,'running');
    if(i===1)assert.equal(crew.calls[2].status,'waiting');
    assert.doesNotMatch(JSON.stringify(crew),/临时片段|context|reasoning|performanceNotes/);
    assert.equal(live.calls[i].reasoning,'临时片段');
    yield {type:'usage',usage:{inputTokens:2,outputTokens:1}};
    yield {type:'text-delta',index:1,text:answers.shift()};
    yield {type:'usage',usage:{inputTokens:6,outputTokens:2,cacheReadTokens:i===0?0:18,cacheWriteTokens:1,reasoningTokens:1}};
    yield {type:'finish',reason:{kind:'stop'}};
  }};
  const chunks=[];
  for await(const c of instance.route(runtime,session,opts,()=>assert.fail()))chunks.push(c);
  event('assistant/message',{message:{id:'reply'}},3);
  event('turn/end',{},4);
  assert.deepEqual(chunks.at(-2).usage,{inputTokens:18,outputTokens:6,cacheReadTokens:36,cacheWriteTokens:3,reasoningTokens:3,totalTokens:63});
  const summary=await api('crew');
  assert.equal(summary.messageId,'reply');
  assert.equal(summary.busy,false);
  assert.deepEqual(summary.calls.map(c=>c.status),['done','done','done']);
  const {calls}=await api('inspect',{live:true});
  assert.equal(calls[0].usage.cacheReadTokens,0);
  assert.equal(calls[1].usage.totalTokens,27);
  assert.ok(calls.every(c=>c.firstMs>=0&&c.firstMs<=c.ms));
});
test('导演新建的人也能当轮独处，重报旧名字不会改写旧卡',async t=>{
  const {instance,api,enable}=fixture(t);
  await enable();
  const newActor={name:'阿初',card:'临时售票员'};
  const scene={...plan,newActors:[newActor,{name:'秦禾',card:'误写的新卡'}],cast:['秦禾','阿初']};
  const {sent}=await run(instance,1,{text:'（我只跟阿初单独说）快下班了吗？',answers:[JSON.stringify(scene),'对白｜还早。']});
  assert.deepEqual(sent.slice(1).map(x=>payload(x).name),['阿初']);
  const next=await run(instance,2,{text:'是吗？',answers:[JSON.stringify(plan),'对白｜还得一个小时。']});
  assert.deepEqual(next.sent.slice(1).map(x=>payload(x).name),['阿初']);
  const v=await api('panel');
  assert.equal(v.actors.length,3);
  assert.doesNotMatch(JSON.stringify(next.sent),/误写的新卡/);
});
test('点名两人交谈，导演遗漏其中一个仍交给本人接话，切换到独处后旧搭档不跟来',async t=>{
  const {instance,api}=fixture(t);
  await api('configure',{mode:'blank',active:true,player:'',thoughts:false});
  const first={...plan,newActors:[{name:'秦禾',card:'车站值班员'}],cast:['秦禾']};
  const {sent}=await run(instance,1,{text:'（秦禾是车站值班员，方理是末班车司机，两人互相对话核对发车时间，我在一旁听。）',
    answers:[JSON.stringify(first),'对白｜几点发车？','对白｜差一刻十点。']});
  assert.deepEqual(payload(sent[0]).requiredCast,['秦禾','方理']);
  assert.deepEqual(sent.slice(1).map(s=>payload(s).name),['秦禾','方理']);
  assert.match(payload(sent[1]).turnGoal,/方理/);
  assert.match(JSON.stringify(payload(sent[2]).visible),/几点发车/);
  const second=await run(instance,2,{text:'（只和秦禾单独说）稍等。'});
  assert.deepEqual(second.sent.slice(1).map(s=>payload(s).name),['秦禾']);
});

test('长场景按亲历保留开局与待办，删除、结清、回退和重生成遵守选中的路径',async t=>{
  const {instance,enable,api}=fixture(t);
  await enable();
  const payload=r=>JSON.parse(r.messages[0].content[0].text.split('\n').at(-1));
  const take=async(n,text,answer,who='秦禾',changes=[])=>{
    const {sent}=await run(instance,n,{text,answers:[JSON.stringify({...plan,cast:[{name:who,move:'跟进'}],changes}),answer]});
    return sent.map(payload);
  };
  await take(1,'（我来到北侧候车室）你好','动作｜我合上书。\n对白｜明天十点到西门取铜牌。\n内心｜藏在抽屉里的私章。');
  for(let i=2;i<19;i++)await take(i,'我数到'+i,'对白｜下一位。');
  const [director,outsider]=await take(19,'方理，你看得见吗？','对白｜没看见。','方理');
  assert.ok(director.pending.includes(3));
  assert.match(JSON.stringify(director.earlier),/西门取铜牌/);
  assert.doesNotMatch(JSON.stringify(director.earlier),/私章/);
  assert.doesNotMatch(JSON.stringify(outsider),/铜牌|私章|北侧候车室/);
  const [,back]=await take(20,'（上午）','对白｜我在这里。');
  assert.match(back.facts,/北侧候车室/);
  assert.match(back.facts,/西门取铜牌/);
  assert.match(back.turnGoal,/未竟/);
  const original=await api('panel'),actor='role-0';
  const hit=(await api('search',{actor,query:'铜牌',rev:original.rev})).rows.find(r=>r.body.includes('西门'));
  await api('deleteMemory',{actor,key:hit.key,rev:original.rev});
  const [desk,erased]=await take(21,'我来了','对白｜收到。','秦禾',[{kind:'resolved',sourceN:3}]);
  assert.doesNotMatch(erased.facts,/西门取铜牌/);
  assert.doesNotMatch(JSON.stringify(desk),/西门取铜牌/);
  assert.ok(director.witnesses.some(([start,end,who])=>start<=3&&end>=3&&who.includes('秦禾')&&!who.includes('方理')));
  assert.ok(!instance.db.storyPins((await api('panel')).branch).pending.includes(3));
  await api('rollback',{rev:(await api('panel')).rev,messageId:'a21'});
  assert.ok(instance.db.storyPins((await api('panel')).branch).pending.includes(3));
  await api('retry',{messageId:'a1',rev:(await api('panel')).rev});
  const [start]=await take(22,'（我来到北侧候车室）你好','对白｜晚点见。');
  assert.deepEqual(start.pending,[]);
  assert.deepEqual(start.earlier,[]);
  assert.doesNotMatch(JSON.stringify(start),/铜牌/);
});

test('局部调度只接受已知意图，传递公开交接，不带入他人独白',async t=>{
  const {instance,enable}=fixture(t);
  await enable();
  const cast=[{name:'秦禾',move:'发起'},{name:'方理',move:'后台未公开的指示'}];
  const {sent}=await run(instance,1,{text:'（我接过围巾，站在两人旁边）',answers:[
    JSON.stringify({...plan,cast}),'动作｜我把伞递给方理。\n内心｜我很担心那扇门。','对白｜谢谢。']});
  const payload=i=>JSON.parse(sent[i].messages[0].content[0].text.split('\n').at(-1));
  assert.match(payload(1).turnGoal,/动机/);
  assert.match(payload(2).continuity,/玩家：我接过围巾/);
  assert.match(payload(2).continuity,/秦禾：我把伞递给方理/);
  assert.doesNotMatch(JSON.stringify(payload(2)),/担心那扇门|后台未公开/);
});

test('导演格式故障只补一次、只提交一轮，第二次故障不留残片',async t=>{
  const {instance,enable,api}=fixture(t);
  await enable();
  const {sent}=await run(instance,1,{answers:['{"version":',JSON.stringify(plan),'对白｜接上了。','对白｜好的。']});
  assert.equal(sent.length,4);
  assert.equal((await api('panel')).tip,4);
  assert.equal((await api('inspect',{messageId:'a1'})).calls.length,4);
  await assert.rejects(run(instance,2,{answers:['{}','坏格式']}),/导演返回的场景格式/);
  assert.equal((await api('panel')).tip,4);
  assert.equal(readTurn('（下周六下午三点）',['甲'],['甲'],{solo:'甲'}).fast,true);
  assert.equal(readTurn('（我看了看表）下午三点见。',['甲']).fast,false);
});

test('候选待办区分拒绝与独立从句，离场提示不替玩家应约',()=>{
  const planFor=body=>advancePins({pending:[],settings:[]},[{events:[{kind:'input',body}]},{events:[{kind:'scene',body:'微风'}]}],0);
  assert.deepEqual(planFor('我没答应你。别等我。假如明早见面。').pending,[]);
  assert.deepEqual(planFor('明早九点见，不用带伞。').pending,[1]);
  const trail={pending:[3],lines:[[3,'甲',[{text:'那就明早见。'}]]]};
  assert.match(nextScene(trail,readTurn('（我挥手告别）',[])),/不能替玩家/);
  assert.equal(nextScene(trail,readTurn('去哪里？',[])),'');
  assert.deepEqual(identity('乙','乙\n【普通角色】\n28岁，男，爱读书。'),{name:'乙',gender:'男'});
  assert.deepEqual(identity('甲','甲\n我的朋友是女性。'),{name:'甲'});
});

test('告别后建议带过空档，不能把取消、待定或单方面告别变成自动跳时',()=>{
  const line=(n,text)=>[n,'秦禾',[{type:'dialogue',text}]];
  const lines=[[4,'input','好，明天我来。'],[5,'scene','窗边。'],line(6,'明天就在这里，先回去吧。'),
    [7,'input','明天见。'],[8,'scene','门外。'],line(9,'嗯，慢走。')];
  const leave=readTurn('（挥手，转身）好，那我先走了。',['秦禾']);
  const trail={lines,pending:[4,6],witnesses:[[4,9,['秦禾']]]};
  assert.match(nextScene(trail,leave),/不能替玩家/);
  assert.equal(agreedCut(leave,trail,['秦禾']),'');
  for(const words of ['明天取消。','明天别来，先回去吧。','明天不用过来。','明天来不了。','明天不来了。','明天不去。']){
    const other={...trail,lines:lines.with(2,line(6,words))};
    assert.equal(nextScene(other,leave),'');
    assert.equal(agreedCut(leave,other,['秦禾']),'');
  }
  assert.equal(nextScene(trail,readTurn('我可没答应。',[])),'');
  assert.equal(nextScene({...trail,lines:[line(6,'她昨天回去了。')]},readTurn('好',[])),'');
});

test('当前的保留意见优先于导演的执行提示和角色行动',async t=>{
  const {instance,enable}=fixture(t);
  await enable();
  const go=JSON.stringify({...plan,cast:[{name:'秦禾',move:'落实',beat:'执行'}]});
  const {sent}=await run(instance,1,{text:'好，我没答应。',answers:[go,'对白｜那先等等。']});
  const [director,actor]=sent.map(r=>JSON.parse(r.messages[0].content[0].text.split('\n').at(-1)));
  assert.match(director.next,/留在当下/);
  assert.equal(director.next,director.blocking.pace);
  assert.match(actor.turnGoal,/不替人答应/);
  assert.doesNotMatch(actor.performAs,/连贯动作做到有结果/);
});

test('只有同一对当事人说出相同的定时告别才切到约定时刻',async t=>{
  const trail={lines:[[3,'秦禾',[{type:'dialogue',text:'那就周四见。'}]]],witnesses:[[1,3,['秦禾']]]};
  const cut=(text,t=trail)=>agreedCut(readTurn(text,['秦禾']),t,['秦禾']);
  assert.equal(cut('（挥手）好，周四见！'),'周四');
  for(const other of ['周五见。','周四见？','周四见，但先别走。','嗯好','（我还要等人）周四见。','我尽量，周四见。','说不准，周四见。','（迟疑）周四见。'])assert.equal(cut(other),'');
  assert.equal(cut('周四见。',{...trail,lines:[[3,'秦禾',[{type:'dialogue',text:'我争取，周四见。'}]]]}),'');
  assert.equal(cut('周四见',{...trail,witnesses:[]}), '');
  const {instance,enable}=fixture(t);
  await enable();
  const solo=JSON.stringify({...plan,cast:['秦禾']});
  await run(instance,1,{text:'我会来的。',answers:[solo,'对白｜周四见。']});
  const {sent}=await run(instance,2,{text:'好，周四见。',answers:[JSON.stringify(plan),'对白｜准备好了。']});
  assert.equal(sent.length,2);
  assert.match(sent[0].messages[0].content[0].text,/约定时间是「周四」/);
  const after=JSON.parse(sent[1].messages[0].content[0].text.split('\n').at(-1));
  assert.match(after.turnGoal,/告别属于上一场/);
  assert.match(after.performAs,/玩家还没到/);
  assert.equal(after.previousFarewell,'好，周四见。');
  assert.ok(!after.heard&&!after.playerAction);
  const next=await run(instance,3,{text:'（秦禾和方理两人相互交谈，我在旁边听）'});
  assert.equal(next.sent.length,3);
});

test('在分支、记忆修订和回退后按实际亲历的原话重算意图',async t=>{
  const {instance,api}=fixture(t);
  const data=testOpening();
  data.characters[0].card='28岁，性格爽朗。';
  data.characters[1].card='26岁。';
  data.world.push({title:'衣饰',text:'注意衣着',keys:['衣领'],scope:'director',performers:['*'],trigger:'attraction'});
  const mode='book:'+instance.db.installOpening(data).id;
  await api('configure',{mode,active:true,thoughts:false,player:'role-1'});
  const take=async(n,text,answer)=>{
    const {sent}=await run(instance,n,{text,answers:[JSON.stringify({...plan,cast:['秦禾']}),answer]});
    return sent.map(r=>JSON.parse(r.messages[0].content[0].text.split('\n').at(-1)));
  };
  const [first,own]=await take(1,'（秦禾借着整理衣领撩我）嗯？','对白｜我真正想带你去听昆曲。');
  assert.ok(first.directorNotes.some(s=>s.includes('注意衣着')));
  assert.ok(own.performanceNotes.some(s=>s.includes('注意衣着')));
  const orig=await api('panel');
  const fork=await api('forkPath',{rev:orig.rev,messageId:'a1'});
  const [d,a]=await take(2,'你来定。','对白｜我想换成皮影戏。');
  assert.match(a.undertaking,/昆曲/);
  assert.match(d.sceneFocus,/\[3\]/);
  const p=await api('panel');
  const hit=(await api('search',{rev:p.rev,actor:'role-0',query:'昆曲'})).rows.find(r=>r.body.includes('昆曲'));
  await api('deleteMemory',{actor:'role-0',rev:p.rev,key:hit.key});
  const [revised,erased]=await take(3,'行。','对白｜好。');
  assert.doesNotMatch(erased.undertaking,/昆曲/);
  assert.doesNotMatch(JSON.stringify(revised),/昆曲/);
  assert.match(erased.undertaking,/皮影戏/);
  await api('choosePath',{rev:(await api('panel')).rev,branch:orig.branch});
  const [,restored]=await take(4,'你来定。','对白｜我去取票。');
  assert.match(restored.undertaking,/昆曲/);
  assert.doesNotMatch(JSON.stringify(restored),/皮影戏/);
  assert.notEqual(fork.branch,orig.branch);
  const end=await api('panel');
  await api('rollback',{rev:end.rev,messageId:'a1',after:false});
  const [start,other]=await take(5,'（我整了整衣领）你好。','对白｜你好。');
  assert.doesNotMatch(JSON.stringify([start,other]),/皮影戏|昆曲|注意衣着/);
});

const solo=(action='我收好一封封蜡信。',person='方理')=>[
  JSON.stringify({...plan,cast:['秦禾'],elsewhere:person}),'对白｜票我收好了。',
  JSON.stringify({place:'小邮局',action,seek:true})
];
async function timeline(api,perspective='director',p={}){
  return api('viewpoints',{rev:(await api('panel')).rev,perspective,...p});
}

test('场外当事人独有，回退、重试、切线和记忆修订使用同一条历史',async t=>{
  const {api,instance,enable}=fixture(t);
  const start=await enable(),actor='role-1';
  await api('lens',{rev:start.rev,actor});
  assert.equal((await timeline(api)).lens,actor);
  const r=await run(instance,1,{text:'大厅有人叫出了暗号蓝桔。',answers:solo(undefined,'')});
  assert.equal(r.sent.length,3);
  assert.doesNotMatch(JSON.stringify(r.sent.at(-1)),/蓝桔|票我收好了/);
  assert.doesNotMatch(JSON.stringify(r.chunks),/封蜡信|小邮局/);
  const first=await timeline(api);
  assert.equal(first.lens,undefined);
  assert.equal(first.rows[0].round,1);
  assert.equal(first.rows[0].messageId,'a1');
  assert.equal(first.rows[0].away.actor,actor);
  assert.match(first.rows[0].away.text,/封蜡信/);
  assert.equal(first.rows[0].away.meet,1);
  for(const perspective of ['player','invalid']){
    const publicRows=await timeline(api,perspective);
    assert.ok(!('away' in publicRows.rows[0]));
    assert.doesNotMatch(JSON.stringify(publicRows),/封蜡信|小邮局/);
  }
  const search=async actor=>api('search',{actor,query:'场外',rev:(await api('panel')).rev});
  const hit=(await search(actor)).rows.find(r=>r.body.includes('封蜡信'));
  assert.ok(hit);
  assert.doesNotMatch(JSON.stringify(await search('role-0')),/封蜡信/);
  const again=await run(instance,2,{text:'两位好。'});
  assert.doesNotMatch(JSON.stringify(again.sent.slice(0,2)),/封蜡信|小邮局/);
  assert.match(JSON.stringify(again.sent[2]),/封蜡信/);
  assert.equal((await timeline(api)).rows[1].away.returned,1);
  const original=await api('panel');
  await api('rollback',{rev:original.rev,messageId:'a1',after:false});
  assert.equal((await timeline(api)).rows.length,0);
  assert.doesNotMatch(JSON.stringify(await search(actor)),/封蜡信/);
  const select=async branch=>api('choosePath',{rev:(await api('panel')).rev,branch});
  await select(original.branch);
  assert.match((await timeline(api)).rows[1].away.text,/封蜡信/);
  const retry=await api('retry',{rev:(await api('panel')).rev,messageId:'a1'});
  await run(instance,3,{text:retry.prompt,answers:solo('我寄出一张明信片。')});
  const alternate=await api('panel');
  assert.match((await timeline(api)).rows[0].away.text,/明信片/);
  assert.doesNotMatch(JSON.stringify(await search(actor)),/封蜡信/);
  await select(original.branch);
  await api('editMemory',{rev:(await api('panel')).rev,actor,key:hit.key,text:'我把信交还邮局。'});
  const edited=(await timeline(api)).rows[1].away;
  assert.equal(edited.text,'我把信交还邮局。');
  assert.equal(edited.meet,0);
  await api('deleteMemory',{rev:(await api('panel')).rev,actor,key:hit.key});
  assert.equal((await timeline(api)).rows[1].away,undefined);
  assert.doesNotMatch(JSON.stringify(await search(actor)),/封蜡信|交还邮局/);
  await select(alternate.branch);
  assert.match((await timeline(api)).rows[0].away.text,/明信片/);
});

test('没有提交、无效场外结果、在场或禁用时不写入场外经历',async t=>{
  const {api,instance,enable}=fixture(t);
  const start=await enable();
  await assert.rejects(api('lens',{actor:'missing',rev:start.rev}),/非玩家/);
  await run(instance,1,{commit:false,answers:solo()});
  assert.equal((await timeline(api)).rows.length,0);
  const bad=solo();bad[2]='not-json';
  await run(instance,2,{answers:bad});
  assert.equal((await timeline(api)).rows[0].away,undefined);
  assert.equal((await run(instance,3,{answers:solo(undefined,'秦禾')})).sent.length,2);
  await api('configure',{...start.config,offstage:false,rev:(await api('panel')).rev});
  assert.equal((await run(instance,4,{answers:solo()})).sent.length,2);
  assert.ok((await timeline(api)).rows.every(r=>!r.away));
  await assert.rejects(api('viewpoints',{rev:start.rev}),/版本/);
});

function chapterBook(){
  const seed=testOpening();
  seed.world.push({title:'回信',text:'只在拆封后看见的文字。',after:'打开信件',constant:true});
  seed.books=[{format:'dsh-story/worldbook-v1',title:'寄件人',actors:['秦禾'],world:[
    {title:'任务',text:'设法把信交给收件人。',constant:true,performers:['秦禾'],until:'打开信件',evidence:['拆开了信封']},
    {title:'下文',text:'红色的火漆封印。',constant:true,performers:['秦禾'],after:'打开信件'}
  ]}];
  return seed;
}
test('开局自带角色书，进度只认当轮完成的玩家动作，取消、回退、复原与手动校正相互隔离',async t=>{
  const {instance,api}=fixture(t),db=instance.db;
  const seed=chapterBook(),{id}=db.installOpening(seed);
  assert.equal(db.installOpening(db.readOpening(id)).id,id);
  const start=await api('configure',{mode:'book:'+id,active:true,thoughts:false,player:''});
  assert.equal(start.shelf.length,1);
  assert.deepEqual(start.links,[{id:start.shelf[0].id,actors:['role-0']}]);
  assert.equal(start.progress[0].done,false);
  const step=async (n,text,commit=true)=>(await run(instance,n,{text,commit})).sent.map(x=>JSON.stringify(x));
  const a=await step(1,'（我差点拆开了信封）要是我拆开了信封就麻烦了。');
  assert.match(a[1],/交给收件人/);
  assert.doesNotMatch(a[2],/交给收件人/);
  assert.doesNotMatch(a.join(),/火漆封印|拆封后看见/);
  await step(2,'（我拆开了信封）',false);
  assert.equal((await api('panel')).progress[0].done,false);
  const b=await step(3,'（我拆开了信封）');
  assert.match(b[0],/拆封后看见/);assert.match(b[1],/火漆封印/);
  assert.doesNotMatch(b[2],/火漆封印/);
  assert.doesNotMatch(b.join(),/交给收件人/);
  const end=await api('panel');
  assert.equal(end.progress[0].done,true);
  const context=n=>db.directorContext(instance.cursor(session.id,end.config),n).directorNotes.join();
  assert.doesNotMatch(context(0),/火漆封印/);assert.match(context(end.tip),/火漆封印/);
  const undo=await api('setMilestone',{name:'打开信件',done:false,rev:end.rev});
  assert.equal(undo.progress[0].done,false);assert.notEqual(undo.branch,end.branch);
  await assert.rejects(api('setMilestone',{name:'打开信件',done:true,rev:end.rev}));
  const select=async branch=>api('choosePath',{rev:(await api('panel')).rev,branch});
  await select(end.branch);
  await api('rollback',{rev:(await api('panel')).rev,messageId:'a3',after:false});
  assert.equal((await api('panel')).progress[0].done,false);
  await select(end.branch);
  assert.equal((await api('panel')).progress[0].done,true);
  assert.match((await step(4,'你怎么看？'))[1],/火漆封印/);
});
test('未在场的角色不会收到完成后的表演提示，导演进度不代替亲历',async t=>{
  const {instance,api}=fixture(t),seed=chapterBook();
  const id=instance.db.installOpening(seed).id;
  await api('configure',{mode:'book:'+id,active:true,thoughts:false,player:''});
  await run(instance,1,{text:'（秦禾离开了，我拆开了信封）',answers:[JSON.stringify({...plan,cast:['方理']}),'对白｜谢谢。']});
  assert.equal((await api('panel')).progress[0].done,true);
  const next=await run(instance,2,{text:'（秦禾回来，方理也在）两位好。'});
  assert.match(JSON.stringify(next.sent[0]),/红色的火漆/);
  assert.doesNotMatch(JSON.stringify(next.sent.slice(1)),/红色的火漆/);
});
test('旁白不能代替玩家完成目标，完成后再次展示可让后来到场的人接上',async t=>{
  const {instance,api}=fixture(t),seed=chapterBook();
  seed.characters.push({name:'信差',card:'送信'});
  Object.assign(seed.books[0].world[0],{subject:'信差',evidence:['拆开了信封','展示拆好的信封']});
  const id=instance.db.installOpening(seed).id;
  await api('configure',{mode:'book:'+id,active:true,thoughts:false,player:'role-2'});
  const atDoor=()=>[JSON.stringify({...plan,scene:'信差信步走到面前，信差展示拆好的信封。'}),'对白｜谢谢。','对白｜嗯。'];
  const early=await run(instance,1,{text:'早。',answers:atDoor()});
  assert.doesNotMatch(JSON.stringify(early.sent),/红色的火漆/);
  assert.equal((await api('panel')).progress[0].done,false);
  await run(instance,2,{text:'（秦禾离开了，我拆开了信封）',answers:[JSON.stringify({...plan,cast:['方理']}),'对白｜谢谢。']});
  const back=await run(instance,3,{text:'（秦禾走回来，我把信拿给她看）',answers:atDoor()});
  assert.match(JSON.stringify(back.sent[1]),/红色的火漆/);
  assert.match(JSON.stringify((await run(instance,4,{text:'两位好。'})).sent[1]),/红色的火漆/);
});
test('开门走到指定角色面前，门外的目击者与其他听众分开判断',async t=>{
  const {instance,api}=fixture(t),seed=chapterBook();
  seed.books[0].actors.push('方理');
  seed.books[0].world[1].performers=['*'];
  const id=instance.db.installOpening(seed).id;
  await api('configure',{mode:'book:'+id,active:true,thoughts:false,player:''});
  const result=await run(instance,1,{text:'（我拆开了信封，开门，大大方方走到秦禾面前）看。',
    answers:[JSON.stringify({...plan,scene:'门开了。秦禾仍站在门外，没往里迈；信差已经出来，停在窗前。'}),'对白｜谢谢。','对白｜嗯。']});
  assert.equal(result.sent.length,3);
  assert.match(JSON.stringify(result.sent[1]),/红色的火漆/);
  assert.doesNotMatch(JSON.stringify(result.sent[2]),/红色的火漆/);
});
test('预关联书拒绝越权、无效阶段和重复引用，非法输入不污染书库',t=>{
  const {instance}=fixture(t);
  for(const mutate of [b=>b.actors=['方理'],b=>b.world[0].after='其他',b=>b.world[0].evidence=['好'],b=>b.world[0].scope='public',b=>b.books=[]]){
    const s=chapterBook();mutate(s.books[0]);assert.throws(()=>instance.db.installOpening(s));
  }
  const s=chapterBook();s.books.push(s.books[0]);assert.throws(()=>instance.db.installOpening(s));
  assert.deepEqual(instance.db.worldbooks(),[]);
});
test('书库按内容复用，分支独立关联多本，关键词、角色限制和版本跟随存档',async t=>{
  const {api,instance,enable}=fixture(t);
  const start=await enable();
  const save=async (title,world)=>api('saveWorldbook',{data:{format:'dsh-story/worldbook-v1',title,world}});
  const source={title:'车站',text:'站后有一株白梅。',constant:true,performers:['秦禾']};
  const {saved:a,shelf}=await save('站务册',[source]);
  assert.deepEqual(shelf[0].eligible,['秦禾']);
  assert.equal((await save('站务册',[source])).saved.added,false);
  const {saved:b}=await save('检修册',[{title:'车库',text:'备用车停在南库。',keys:['车票'],performers:['*']},
    {title:'内部',text:'路牌背后另有编号。',constant:true}]);
  const {saved:updated}=await save('站务册',[{...source,text:'站后有两棵葡萄藤。'}]);
  assert.notEqual(a.id,updated.id);
  assert.equal((await api('panel')).library.length,1);
  assert.equal((await api('panel')).shelf.length,3);
  assert.equal((await api('readWorldbook',{book:a.id})).world[0].text,source.text);
  await assert.rejects(save('不适用',[{title:'公开',text:'公开',scope:'public'}]),/导演/);
  const set=async links=>api('setWorldLinks',{rev:(await api('panel')).rev,links});
  await assert.rejects(set([{id:a.id,actors:['role-1']}]),/条目范围/);
  await assert.rejects(set([{id:a.id,actors:['role-0']},{id:a.id,actors:[]}]),/重复/);
  await assert.rejects(set([{id:b.id,actors:['nobody']}]),/关联/);
  assert.equal((await api('panel')).rev,start.rev);
  const both=[{id:a.id,actors:['role-0']},{id:b.id,actors:['role-1']}];
  const linked=await set(both);
  assert.equal((await set(both)).rev,linked.rev);
  assert.ok(!JSON.stringify(instance.db.directorContext(instance.cursor(session.id,linked.config),0)).includes('白梅'));
  const {sent}=await run(instance,1);
  const [d,x,y]=sent.map(r=>JSON.stringify(r));
  assert.match(d,/白梅/);assert.match(d,/南库/);
  assert.match(x,/白梅/);assert.doesNotMatch(x,/南库/);
  assert.match(y,/南库/);assert.doesNotMatch(y,/白梅/);
  assert.match(d,/路牌背后/);assert.doesNotMatch(x+y,/路牌背后/);
  const original=await api('panel');
  const data=async op=>JSON.parse((await api(op,{rev:(await api('panel')).rev})).text);
  assert.doesNotMatch(JSON.stringify(await data('exportOpening')),/白梅/);
  const out=await data('exportState');
  assert.deepEqual(out.world.find(w=>w.title==='车站').performers,['秦禾']);
  assert.doesNotMatch(JSON.stringify(out),/sourceBook/);
  await set([{id:updated.id,actors:[]}]);
  const alt=await run(instance,2);
  assert.match(JSON.stringify(alt.sent[0]),/葡萄藤/);
  assert.doesNotMatch(JSON.stringify(alt.sent.slice(1)),/葡萄藤|白梅|南库/);
  await api('choosePath',{branch:original.branch,rev:(await api('panel')).rev});
  assert.deepEqual((await api('panel')).links,both);
  await api('choosePath',{branch:start.branch,rev:(await api('panel')).rev});
  assert.deepEqual((await api('panel')).links,[]);
  assert.doesNotMatch(JSON.stringify((await api('panel')).world),/白梅|南库/);
});

test('空白局也能单独挂书，导演从第一轮起收到条目',async t=>{
  const {api,instance}=fixture(t);
  const before=await api('configure',{mode:'blank',active:true,thoughts:false,player:''});
  const {saved}=await api('saveWorldbook',{data:{format:'dsh-story/worldbook-v1',title:'约定',world:[
    {title:'时间',text:'正午交班。',constant:true}
  ]}});
  const linked=await api('setWorldLinks',{rev:before.rev,links:[{id:saved.id,actors:[]}]});
  assert.equal(linked.world.length,1);
  const {sent}=await run(instance,1,{answers:[JSON.stringify({...plan,cast:[],scene:'日光照进来。'})]});
  assert.match(JSON.stringify(sent[0]),/正午交班/);
});

test('场外只按本人见闻重新检索，现场命中和他人条目都不传给场外演员',async t=>{
  const {api,instance,enable}=fixture(t);
  const start=await enable();
  const {saved}=await api('saveWorldbook',{data:{format:'dsh-story/worldbook-v1',title:'值班簿',world:[
    {title:'甲',text:'甲用旧钥匙。',performers:['秦禾'],constant:true},
    {title:'乙',text:'乙用新钥匙。',performers:['方理'],constant:true},
    {title:'丙',text:'杜鹃的编号是七。',keys:['暗号'],performers:['方理']}
  ]}});
  await api('setWorldLinks',{rev:start.rev,links:[{id:saved.id,actors:['role-0','role-1']}]});
  const {sent,visible}=await run(instance,1,{answers:solo(),text:'暗号是什么？'});
  const [director,here,there]=sent.map(r=>JSON.stringify(r));
  assert.match(director,/杜鹃/);
  assert.match(here,/旧钥匙/);
  assert.doesNotMatch(here,/新钥匙|杜鹃|封蜡信/);
  assert.match(there,/新钥匙/);
  assert.doesNotMatch(there,/旧钥匙|杜鹃|暗号|售票亭|票我收好了/);
  assert.doesNotMatch(visible,/封蜡信/);
});

test('上一幕明确说有事要办且本人离开后，可独立接续自己的决定',async t=>{
  const {api,instance,enable}=fixture(t);await enable();
  await run(instance,1,{answers:[JSON.stringify(plan),'对白｜先看排班吧。','对白｜我去邮局查挂号信。']});
  const {sent}=await run(instance,2,{text:'（方理离开了，我低头看表）秦禾，钟表慢了吗？',answers:solo('我在邮局找到了回执。','')});
  assert.equal(sent.length,3);
  assert.match(JSON.stringify(sent[2]),/查挂号信/);
  assert.doesNotMatch(JSON.stringify(sent[2]),/看表|钟表慢了/);
  assert.match((await timeline(api)).rows[0].away.text,/回执/);
});

test('两名演员可混用声源，语气跟随一条对白，不传给下一人或旁白，服务器决定朗读内容',async t=>{
  const {instance,api,enable}=fixture(t);
  const view=await enable(),[a,b]=view.actors;
  const clips=[],azure=[],sent=[];
  instance.breeze={ready:true,settings:{},info:()=>({ready:true}),
    speak:async(text,cast,part)=>{clips.push({text,cast,part});return 'audio'}};
  instance.stage.speech=async(text,voice)=>{azure.push({text,voice});return 'audio'};
  await api('configure',{...view.config,spatial:true,casting:{[a.id]:{provider:'breeze',voice:'voc_actor',level:'rich'}}});
  const {visible}=await run(instance,1,{sent,answers:[JSON.stringify(plan),
    '内心｜这是秘密。\n声场｜左耳\n语气｜耳语情绪｜紧张对白｜别作声。\n对白｜有人来了。\n语气｜自由内容\n对白｜走。',
    '声场｜隔门\n语气｜低声\n对白｜谁在那边？']});
  assert.doesNotMatch(visible,/耳语|紧张|语气|秘密|左耳|隔门|自由内容/);
  assert.match(JSON.stringify(sent[1]),/voiceCue/);
  assert.doesNotMatch(JSON.stringify(sent.at(-1)),/voiceCue|耳语|秘密/);
  const {parts,rev}=await api('extra',{messageId:'a1',script:true});
  const effects=[];
  for(const {n,i,type} of parts)if(['scene','dialogue','action'].includes(type)){
    const {space}=await api('speak',{n,part:i,rev,voice:'fake',text:'不要发送',mood:'惊喜',space:'远处'});
    if(space)effects.push(space);
  }
  assert.deepEqual(effects,['左耳','隔门']);
  assert.deepEqual(clips.map(r=>r.part.delivery),['耳语',undefined,undefined]);
  assert.deepEqual(clips.map(r=>r.part.mood),['紧张',undefined,undefined]);
  assert.equal(clips[0].cast.voice,'voc_actor');
  assert.equal(azure.at(-1).voice,view.defaults[b.id]);
  assert.equal(azure[0].voice,view.defaults['@narrator']);
  assert.doesNotMatch(JSON.stringify([clips,azure]),/秘密|不要发送|自由内容/);
  const first=parts.find(p=>p.type==='dialogue');
  await assert.rejects(api('speak',{n:first.n,rev,part:0}),/不朗读/);
});

test('随卡音色和头像在新会话自动生效，局内覆盖不会传播',async t=>{
  const {instance,api,enable}=fixture(t);
  const p=await enable(),actor='role-0',mode=p.config.mode;
  const later={id:'later',header:{...session.header,createdAt:Date.now()+100}};
  const cast={provider:'breeze',voice:'sample-id',label:'样音',level:'rich',direction:'轻松'};
  const spec={actor,mode,rev:p.rev,cast,saveDefault:true};
  const photo='data:image/webp;base64,QUJD';
  await api('voiceSetting',spec);
  await api('portrait',{actor,rev:p.rev,photo,saveDefault:true});
  const first=await api('panel',{},later);
  assert.deepEqual(first.sound.casting[actor],cast);
  assert.equal(first.faces[actor],photo);
  assert.deepEqual(first.config.casting,{});
  await run(instance,1);
  const now=await api('panel');
  await assert.rejects(api('voiceSetting',{...spec,rev:now.rev}),/本局/);
  await assert.rejects(api('portrait',{actor,rev:now.rev,photo,saveDefault:true}),/本局/);
  const options={...spec,saveDefault:false,rev:now.rev,cast:{provider:'azure'},azure:p.voices[0]};
  const changed=await api('voiceSetting',options);
  assert.equal(changed.sound.voices[actor],p.voices[0]);
  assert.equal(changed.sound.sources[actor].local,true);
  await api('configure',{...changed.config,project:true});
  assert.deepEqual(instance.j.project('/story').config.casting,{});
  assert.deepEqual((await api('panel',{},later)).sound.casting[actor],cast);
  const back=await api('voiceSetting',{...options,reset:true});
  assert.deepEqual(back.sound.casting[actor],cast);
  assert.equal(back.sound.sources[actor].local,false);
  const switched=await api('configure',{...first.config,player:actor},later);
  assert.deepEqual(switched.sound.casting['@player'],cast);
  await api('voiceSetting',{...spec,actor:'@player',rev:switched.rev,reset:true},later);
  assert.equal((await api('panel')).sound.casting[actor],undefined);
  assert.equal((await api('panel')).faces[actor],photo);
});
test('资料识别不依赖行号，跨开局不会串用局内声音与头像，维护操作只复制指定音色',async t=>{
  const {api,enable,instance}=fixture(t);
  const p=await enable(),actor='role-0',mode=p.config.mode,photo='data:image/webp;base64,QUJD';
  const cast={provider:'breeze',voice:'sample',label:'样音',level:'subtle',direction:'平静'};
  const local=await api('voiceSetting',{actor,mode,cast,rev:p.rev});
  await api('portrait',{actor,photo,rev:local.rev});
  assert.deepEqual(instance.saveDefaults(session.id,[actor,'role-1']),[actor]);
  const other=testOpening();
  other.characters.reverse();other.characters[0].card+='第二版';
  const next='book:'+(await api('importOpening',{data:other})).book;
  const v=await api('configure',{...local.config,mode:next});
  assert.equal(v.faces[actor],undefined);
  assert.equal(v.sound.casting[actor],undefined);
  assert.deepEqual(v.sound.casting['role-1'],cast);
  assert.equal(v.sound.sources['role-1'].local,false);
  const back=await api('configure',{...v.config,mode});
  assert.equal(back.faces[actor],photo);
  assert.equal(back.sound.sources[actor].local,true);
  assert.deepEqual(back.config.casting[actor],cast);
});
test('修改角色卡、关系、称呼及世界设定生成分支，移除后不再注入，原版可找回',async t=>{
  const {api,enable,instance}=fixture(t);
  let v=await enable();
  const initial=v.branch;
  const actor='role-1',target='role-0',field=kind=>v.fields.find(f=>f.kind===kind);
  const update=async(op,p)=>v=await api(op,{branch:v.branch,rev:v.rev,...p});
  const edit=(type,p)=>update('editSetting',{type,key:field(type)?.key,...p});
  const current=async()=>JSON.parse((await api('exportState',{rev:v.rev})).text);
  await assert.rejects(update('note',{actor,target,kind:'relationship',text:'甲'.repeat(241)}));
  await update('note',{actor,target,slot:'日常',use:'direct',kind:'address',text:'站长'});
  const forms=JSON.parse(field('address').body).forms;
  assert.equal(forms.length,3);assert.equal(forms[0].if.旁人,false);
  await edit('address',{scene:'日常',use:'direct',forms:[forms[0],forms[2]]});
  assert.equal((await current()).addresses[0].forms.length,2);
  await edit('relationship',{text:'搭档'});
  await edit('role',{actor:target,name:'秦老师',text:'车站负责人'});
  assert.equal(v.actors.find(x=>x.id===target).name,'秦老师');
  assert.deepEqual((await current()).relationships[0],{from:'方理',to:'秦老师',relation:'搭档'});
  await assert.rejects(edit('profile',{actor,text:'不应生效'}),/条目/);
  await update('note',{actor,kind:'profile',slot:'标记',text:'旧内容'});
  await edit('profile',{title:'新标记',text:'新内容'});
  assert.doesNotMatch(JSON.stringify(await current()),/旧内容/);
  await edit('profile',{remove:true});
  assert.doesNotMatch(JSON.stringify(await current()),/新内容/);
  await edit('world',{title:'新站点',text:'自助购票'});
  assert.doesNotMatch(JSON.stringify(await current()),/旧电影院/);
  await edit('world',{remove:true});
  assert.doesNotMatch(JSON.stringify(await current()),/自助购票|旧电影院/);
  const i=v.world.findIndex(w=>w.title==='信封');
  const rule={index:v.ruleIndices[i],title:'信封'};
  await edit('rule',{...rule,text:'新版规则',enabled:true});
  assert.equal(v.world.find(w=>w.title==='信封').text,'新版规则');
  await edit('rule',{...rule,remove:true});
  assert.equal(v.world.find(w=>w.title==='信封').enabled,false);
  await edit('rule',{...rule,reset:true});
  assert.match(v.world.find(w=>w.title==='信封').text,/完好/);
  await edit('role',{actor:target,remove:true});
  assert.equal(v.actors.length,1);
  assert.equal((await current()).relationships.length,0);
  assert.equal((await current()).addresses.length,0);
  assert.doesNotMatch(JSON.stringify(instance.db.context(v.branch,actor)),/搭档|新内容/);
  await api('choosePath',{branch:initial,rev:v.rev});
  v=await api('panel');
  assert.equal(v.actors.length,2);
  assert.equal(v.actors.find(a=>a.id===target).name,'秦禾');
  assert.equal((await current()).relationships[0].relation,'同事');
});
test('归档、恢复、替换独立书版本及丢弃中断草稿均不影响已保存历史',async t=>{
  const {api,instance,enable}=fixture(t);
  const p=await enable();
  const save=async text=>(await api('saveWorldbook',{data:{format:'dsh-story/worldbook-v1',title:'手册',world:[{title:'说明',text,constant:true,performers:['*']}]}})).saved.id;
  const a=await save('早班'),b=await save('晚班');
  const attach=(rev,...ids)=>api('setWorldLinks',{rev,links:ids.map(id=>({id,actors:['role-0']}))});
  const old=await attach(p.rev,a);
  await assert.rejects(attach(old.rev,a,b),/同名/);
  const now=await attach(old.rev,b);
  const hidden=await api('archive',{kind:'book',book:a,remove:true});
  assert.equal(hidden.shelf.length,1);
  assert.equal(hidden.archive.book[0].id,a);
  assert.equal((await api('archive',{kind:'book',book:a,remove:false})).shelf.length,2);
  await run(instance,1,{commit:false});
  await api('discardDraft',{messageId:'u1',branch:now.branch,rev:now.rev});
  assert.ok((await api('extra',{messageId:'u1',user:true})).hidden);
  assert.equal((await api('panel')).links[0].id,b);
});

test('移除单段同时移除听众副本，原分支不变',async t=>{
  const {api,instance,enable}=fixture(t);await enable();
  await run(instance,1);
  const {branch,rev}=await api('panel');
  const {parts}=await api('extra',{messageId:'a1',script:true});
  const remove=parts.filter(p=>p.type==='dialogue').map(({n,i})=>({n,i,remove:true}));
  const {prompt}=await api('rewrite',{messageId:'a1',rev,edits:remove});
  const {visible}=await run(instance,2,{text:prompt,answers:[]});
  assert.doesNotMatch(visible,/钥匙在钟楼|我去拿/);
  const newer=await api('panel');
  for(const {id} of newer.actors)assert.doesNotMatch(JSON.stringify(instance.db.context(newer.branch,id)),/钥匙在钟楼|我去拿/);
  await api('choosePath',{branch,rev:newer.rev});
  assert.ok((await api('extra',{messageId:'a1',script:true})).parts.some(p=>p.text==='钥匙在钟楼。'));
});
