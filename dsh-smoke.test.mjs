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
async function postOffice(t,opts={}){
  const fixtureData=fixture(t),{api,instance}=fixtureData;
  const data=testOpening();
  data.characters.push({name:'齐筝',card:'同事，在另一座城市。'},{name:'白简',card:'玩家'});
  data.world.push({title:'并非现场信息',text:'勿泄露这一条定向提示',keys:['青金石'],performers:['*']});
  const mode='book:'+instance.db.installOpening(data).id;
  const init=await api('configure',{mode,active:true,thoughts:false,player:'role-3',offstage:false,...opts});
  const pos=()=>instance.cursor(session.id,instance.config(session));
  const box=async(director=false,p={})=>(await api('mailbox',{...pos(),perspective:director?'director':'player',...p})).rows;
  const facts=i=>instance.db.context(pos().branch,'role-'+i,{live:true,maxChars:24000});
  const play=(n,text,answers,commit=true)=>run(instance,n,{text,answers,commit});
  return {...fixtureData,init,pos,box,facts,play};
}
const written=text=>JSON.stringify({text});
const dispatch=(from,to,extra={})=>JSON.stringify({...plan,cast:['秦禾'],present:['秦禾','方理'],contact:{from,to},...extra});
const requestData=req=>JSON.parse(req.messages.at(-1).content.at(-1).text.split('\n').at(-1));
test('逐字流式输出遇到加粗标签、缺换行和回车时，私密段落不进入对白或旁听者记忆',async t=>{
  const {play,api,facts}=await postOffice(t);
  const {visible,sent}=await play(1,'继续。',[JSON.stringify(plan),
    '对白｜请进。**内心**：备份在夹层。**对白**｜坐吧。\r**内心**｜暗号是银河。\r对白｜喝茶吗？','对白｜好。']);
  const secret=/夹层|银河|内心\*/;
  for(const text of [visible,JSON.stringify(sent[2]),facts(1),JSON.stringify((await api('extra',{messageId:'a1',script:true})).parts)])
    assert.doesNotMatch(text,secret);
  assert.match(facts(0),/夹层/);
  assert.match(facts(0),/银河/);
  assert.match(visible,/请进。[\s\S]*坐吧。[\s\S]*喝茶吗？/);
});
test('长局中按本人条件找回私下的约定，已完成、取消、改记忆和重演各走自己的路径',async t=>{
  const {api,instance,pos,play}=await postOffice(t,{proactive:false});
  const promise='等停电通知到了，我答应把橡木匣子送给你。';
  const scene=JSON.stringify({...plan,scene:'影院大厅的灯还亮着。'});
  const act=async(n,text,response='对白｜好。')=>{
    const {sent}=await play(n,text,[scene,response,'对白｜还在值班。']);
    assert.equal(sent.length,3);
    const others=JSON.stringify([sent[0],sent[2]]);
    assert.ok(!others.includes('收纳盒')&&!others.includes('我答应把橡木匣子'));
    if(n<=22)assert.ok(!others.includes('橡木匣子'));
    return requestData(sent[1]);
  };
  await play(1,'【私信·秦禾】能替我保管一下吗？',[written(promise)]);
  for(let i=2;i<=21;i++)await act(i,'刚才那场电影有'+i+'位观众。');
  const trigger='（广播响起，影院接到停电通知。）';
  const before=pos(),actor='role-0',key=instance.db.recall(before.branch,actor,'橡木匣子')[0].key;
  const cue=await act(22,trigger);
  assert.match(cue.facts,/橡木匣子/);
  assert.match(cue.facts,/待核对/);
  assert.match(cue.deliveryHints,/亲历的变化/);
  await act(23,'（有人路过）','动作｜看到停电通知，我把雨伞递给你。');
  assert.match((await act(24,trigger)).facts,/待核对/);
  const done='动作｜我把橡木匣子交给你。';
  await act(25,'（我在原地等着）',done);
  const after=await act(26,trigger);
  assert.doesNotMatch(after.facts,/待核对/);
  assert.doesNotMatch(after.deliveryHints,/亲历的变化/);
  const complete=pos();
  await api('rollback',{rev:pos().rev,messageId:'a22'});
  await play(27,'【私信·秦禾】橡木匣子的约定取消了，不用送了。',['{}']);
  assert.doesNotMatch((await act(28,trigger)).facts,/待核对/);
  await api('rollback',{rev:pos().rev,messageId:'a27'});
  assert.match((await act(29,trigger)).facts,/待核对/);
  await api('editMemory',{rev:pos().rev,actor,key,text:promise.replace('橡木匣子','收纳盒')});
  const changed=await act(30,trigger);
  assert.match(changed.facts,/收纳盒/);
  assert.doesNotMatch(changed.facts,/橡木匣子/);
  await api('deleteMemory',{rev:pos().rev,actor,key});
  assert.doesNotMatch((await act(31,trigger)).facts,/待核对|橡木匣子|收纳盒/);
  await api('choosePath',{rev:pos().rev,branch:complete.branch});
  assert.doesNotMatch((await act(32,trigger)).facts,/待核对/);
  await api('retry',{rev:pos().rev,messageId:'a22'});
  assert.match((await act(33,trigger)).facts,/待核对/);
});
test('旁听者按私信约定主动报信，未满足条件、关闭主动联系和重复通知不额外派遣',async t=>{
  const {api,pos,play,box,init}=await postOffice(t);
  const note='等改道广播响起，我就发消息通知你去接车。';
  await play(1,'【私信·方理】记得联络我。',[written(note)]);
  await api('openMail',{...pos(),id:(await box())[0].id});
  const act=async(n,text,extra=[])=>{
    const {sent}=await play(n,text,[JSON.stringify({...plan,cast:['秦禾'],present:['秦禾','方理']}),'对白｜好。',...extra]);
    assert.doesNotMatch(JSON.stringify(sent.slice(0,2)),/去接车/);
    return sent;
  };
  assert.equal((await act(2,'（改道广播还没响起。）')).length,2);
  assert.equal((await act(3,'如果改道广播响起呢？')).length,2);
  for(const [i,text] of ['（改道广播响起之前，没人动。）','（众人仍在等待改道广播响起。）','改道广播响起就提醒我。','（并没有改道广播响起。）'].entries())
    assert.equal((await act(4+i,text)).length,2,text);
  const changed='（改道广播响起，改走东门。）';
  await api('configure',{...init.config,proactive:false});
  assert.equal((await act(8,changed)).length,2);
  await api('configure',{...init.config,proactive:true});
  const reply=JSON.stringify({text:'去东门接车吧。',evidence:'改道广播响起'});
  const sent=await act(9,changed,[reply]);
  assert.equal(sent.length,3);
  const sender=requestData(sent[2]);
  assert.equal(sender.name,'方理');
  assert.match(sender.facts,/去接车/);
  assert.equal((await box())[0].text,undefined);
  await api('openMail',{...pos(),id:(await box())[0].id});
  assert.equal((await act(10,changed)).length,2);
  await api('rollback',{rev:pos().rev,messageId:'a9'});
  await act(11,changed,[written('东门见。')]);
  assert.equal((await box()).length,2);
  await act(12,changed,[reply]);
  assert.equal((await box()).length,3);
});
test('主动联络和导演提名重合时仍校验亲历，只履行一次，取消后不会误发',async t=>{
  const {play,api,pos,box}=await postOffice(t);
  await play(1,'【私信·方理】请通知我。',[written('等交接铃响起，我会通知你。还有别的事吗？')]);
  await api('openMail',{...pos(),id:(await box())[0].id});
  const changed='（交接铃响起。）',contact=dispatch('方理','白简'),report=written('你可以过来了。');
  await play(2,changed,[contact,'对白｜好。',report]);
  assert.equal((await box()).length,2);
  await play(3,changed,[contact,'对白｜好。',JSON.stringify({text:'你可以过来了。',evidence:'交接铃响起'})]);
  assert.equal((await box()).length,3);
  await api('openMail',{...pos(),id:(await box())[0].id});
  const scene=JSON.stringify({...plan,cast:['秦禾'],present:['秦禾','方理']});
  assert.equal((await play(4,changed,[scene,'对白｜好。'])).sent.length,2);
  await api('rollback',{rev:pos().rev,messageId:'a2'});
  await play(5,'【私信·方理】不用再通知我了。',['{}']);
  assert.equal((await play(6,changed,[scene,'对白｜好。'])).sent.length,2);
});
test('同轮撤销、无关转述和已删的个人约定不会触发自动报信',async t=>{
  const {play,api,pos,box,instance}=await postOffice(t);
  await play(1,'【私信·方理】请通知我。',[written('等交接铃响起，我会通知你。')]);
  await api('openMail',{...pos(),id:(await box())[0].id});
  const changed='（交接铃响起。）',scene=JSON.stringify({...plan,cast:['秦禾'],present:['秦禾','方理']});
  const report=JSON.stringify({text:'你可以过来了。',evidence:'交接铃响起'});
  const act=(n,text)=>play(n,text,[scene,'对白｜好。',report]);
  assert.equal((await act(2,'我听说交接铃响起了。')).sent.length,2);
  const active=pos();
  assert.equal((await act(3,changed+'不用再通知我了。')).sent.length,2);
  assert.equal((await act(4,changed)).sent.length,2);
  await api('rollback',{rev:pos().rev,messageId:'a3'});
  const actor='role-1',key=instance.db.recall(active.branch,actor,'交接铃').find(r=>r.key.startsWith('outbox-')).key;
  await api('deleteMemory',{rev:pos().rev,actor,key});
  assert.equal((await act(5,changed)).sent.length,2);
  assert.equal((await box()).length,2);
});
test('原生会话从旧回答继承时，按回答所属路径恢复正文、信件与人物记忆',async t=>{
  const {api,instance,pos,play}=await postOffice(t);
  await play(1,'【私信·齐筝】代号冰川。',[written('蓝色。')]);
  const first=pos();
  await api('edit',{rev:first.rev,messageId:'u1',prompt:'【私信·齐筝】代号云海。'});
  await play(2,'【私信·齐筝】代号云海。',[written('白色。')]);
  const second=pos();
  const preview=await api('tree',{rev:second.rev});
  assert.doesNotMatch(JSON.stringify(preview),/代号冰川|代号云海|私信·齐筝|蓝色。|白色。/);
  assert.equal((await api('panel')).branch,second.branch);
  const child=(id,n)=>({id,header:{isSeeded:true},inheritedEventCount:20*n+9,
    readEvents:async()=>[{type:'assistant/message',seq:20*n+8,data:{message:{id:'a'+n}}}]});
  const check=async(s,n,text,absent,adopt=false)=>{
    const v=adopt?await api('adopt',{parent:'main',messageId:'a'+n,after:true},s):await api('panel',{},s);
    const mail=await api('mailbox',{branch:v.branch,rev:v.rev,perspective:'director'},s);
    assert.equal(mail.rows.length,2);
    assert.match(JSON.stringify(mail.rows),text);
    assert.doesNotMatch(JSON.stringify(mail.rows),absent);
    assert.match(instance.db.context(v.branch,'role-2',{live:true}),text);
    assert.deepEqual((await api('tree',{},s)).rounds.map(r=>r[0]),['a'+n]);
  };
  await check(child('first-child',1),1,/冰川/,/云海/);
  await api('link',{child:'queued-child',messageId:'a2',after:true});
  await api('choosePath',{branch:first.branch,rev:second.rev});
  await check(child('queued-child',2),2,/云海/,/冰川/);
  await check(child('second-child',2),2,/云海/,/冰川/,true);
  assert.equal(pos().branch,first.branch);
});
test('混合两种收件人写法时拒绝整轮，绝不把较早的私信当作现场对白',async t=>{
  const {play,pos}=await postOffice(t);
  for(const text of [
    '给方理发消息：保密一号。\n【私信·齐筝】二号。',
    '【私信·齐筝】一号。\n给方理发消息：保密二号。',
    '（我给齐筝发消息：一号。）（给方理发消息：二号。）'
  ])await assert.rejects(play(1,text,[JSON.stringify(plan),'对白｜好。','对白｜好。','{}']),/一轮只能/);
  assert.equal(pos().tip,0);
});
test('已离场者的旧信仍可查阅，延迟来信不可让已移除的原发信人重新出场',async t=>{
  const {api,play,pos,box}=await postOffice(t,{channel:'书信'});
  await play(1,'列车晚点。',[dispatch('方理','齐筝'),'对白｜好。',written('先去售票厅。')]);
  await api('editSetting',{...pos(),type:'role',actor:'role-1',remove:true});
  const {sent}=await play(2,'继续',[JSON.stringify({...plan,cast:[]})]);
  assert.equal(sent.length,1);
  assert.equal((await box(true))[0].status,'已读');
  assert.doesNotMatch(JSON.stringify(sent),/方理|先去售票厅/);
});
test('从旧消息回复时核对当前角色和版本，曾用名、已移除联系人和停用的私信不能误发',async t=>{
  const {play,api,pos,box}=await postOffice(t);
  await play(1,'【私信·秦禾】明天见。',[written('明天见。')]);
  const [received,sent]=await box();
  const target=(id=received.id,p=pos())=>api('replyAddress',{...p,id});
  await assert.rejects(target(),/已读/);
  await api('openMail',{...pos(),id:received.id});
  await assert.rejects(target(sent.id),/已读/);
  assert.equal((await target()).name,'秦禾');
  const before=pos();
  const updated=await api('editSetting',{...pos(),type:'role',actor:'role-0',name:'秦站长',text:'新任站长'});
  await assert.rejects(target(received.id,before),/版本/);
  assert.equal((await target()).name,'秦站长');
  assert.equal((await box())[0].sender,'秦禾');
  await api('configure',{...updated.config,channel:'关闭'});
  await assert.rejects(target(),/通讯/);
  await api('configure',{...updated.config,channel:'手机'});
  await api('editSetting',{...pos(),type:'role',actor:'role-0',remove:true});
  await assert.rejects(target(),/联系人/);
});
test('现场旁听者能记住公开发言，场外私信不看现场、不进旁白或自动朗读',async t=>{
  const {api,instance,pos,box,facts,play}=await postOffice(t);
  const first=await play(1,'（方理默默旁听。）代号松枝九。',[dispatch('齐筝','白简'),'内心｜抽屉中有底片。\n对白｜那就从东口走。',written('我已订好咖啡。')]);
  assert.match(facts(1),/东口走/);assert.match(facts(1),/松枝九/);
  assert.doesNotMatch(facts(1),/底片|咖啡/);
  assert.doesNotMatch(first.visible,/咖啡/);
  assert.doesNotMatch(JSON.stringify(first.sent.at(-1)),/底片|松枝九|东口走|售票亭/);
  assert.equal(first.sent.length,3);
  const [inbound]=await box();
  assert.equal(inbound.text,undefined);
  assert.equal((await box(true))[0].text,'我已订好咖啡。');
  assert.equal((await api('status')).unread,true);
  assert.doesNotMatch(facts(3),/咖啡/);
  const start=pos();
  await api('openMail',{...pos(),id:inbound.id});
  assert.equal((await box())[0].status,'已读');
  assert.match(facts(3),/咖啡/);
  await assert.rejects(api('openMail',{...start,id:inbound.id}),/版本/);
  const second=await play(2,'【私信·齐筝】青金石在哪？',[written('在我这里。')]);
  assert.equal(second.sent.length,1);
  assert.match(JSON.stringify(second.sent),/青金石/);
  assert.doesNotMatch(JSON.stringify(second.sent),/松枝九|东口走/);
  assert.doesNotMatch(facts(0)+facts(1),/青金石/);
  assert.match(facts(2),/私信.*青金石/);
  assert.equal((await api('extra',{messageId:'a2'})).parts.length,0);
  assert.deepEqual((await api('extra',{messageId:'a2',script:true})).parts.map(p=>p.type),['message','message']);
  assert.deepEqual(instance.db.lastPresent(pos().branch),['role-0','role-1']);
  const third=await play(3,'走吧。',[JSON.stringify({...plan,cast:['秦禾']}),'对白｜出发。']);
  assert.doesNotMatch(JSON.stringify(third.sent),/青金石|订好咖啡|勿泄露这一条/);
  assert.doesNotMatch((await api('exportText',{rev:pos().rev})).text,/青金石|订好咖啡/);
});
test('角色可以互发私信，导演只能指派收发人，玩家没有正文、未读、收据或旁听权限',async t=>{
  const {api,box,play,pos,facts}=await postOffice(t);
  const plan=dispatch('方理','齐筝',{contact:{from:'方理',to:'齐筝',text:'不应传入的导演原文'}});
  const {sent,visible}=await play(1,'麻烦通知同事，金桂厅停电。',[plan,'内心｜发票有问题。\n对白｜我去找手电。',written('在西街等，不要过来。'),written('我在书店等。')]);
  assert.equal(sent.length,4);
  assert.match(JSON.stringify(sent[2]),/金桂厅停电/);
  assert.doesNotMatch(JSON.stringify(sent[2]),/发票有问题|不应传入/);
  assert.match(JSON.stringify(sent[3]),/在西街等/);
  assert.doesNotMatch(JSON.stringify(sent[3]),/停电|手电|发票有问题|不应传入/);
  assert.doesNotMatch(visible+facts(0),/在西街等|在书店等/);
  assert.match(facts(1),/在书店等/);assert.match(facts(2),/在西街等/);
  assert.deepEqual(await box(),[]);assert.equal((await api('status')).unread,false);
  const all=await box(true);
  assert.equal(all.length,2);
  await assert.rejects(api('openMail',{...pos(),id:all[0].id}),/未读/);
  const result=await api('search',{actor:'role-2',query:'在西街等',rev:pos().rev});
  assert.ok(result.rows[0].tags.includes('私信'));
  await api('deleteMemory',{actor:'role-2',key:result.rows[0].key,rev:pos().rev});
  const reply=await play(2,'【私信·齐筝】还记得吗？',[written('不清楚。')]);
  assert.doesNotMatch(JSON.stringify(reply.sent),/在西街等/);
  assert.match(facts(1),/在西街等/);
});
test('私信重试、编辑、切回旧分支、回退、取消时，原文、个人记忆、未读和历史同时切换',async t=>{
  const {api,play,box,pos,facts}=await postOffice(t);
  await play(1,'【私信·齐筝】暗号石榴。',[written('记下红色。')]);
  const [letter]=await box();
  await api('openMail',{...pos(),id:letter.id});
  const saved=pos(),original=await box();
  const retry=await api('retry',{rev:saved.rev,messageId:'a1'});
  const fresh=await play(2,retry.prompt,[written('收到。')]);
  assert.doesNotMatch(JSON.stringify(fresh.sent),/记下红色/);
  assert.equal((await box()).length,2);assert.equal((await api('status')).unread,true);
  const edit=await api('edit',{rev:pos().rev,messageId:'u2',prompt:'【私信·齐筝】新号蜻蜓。'});
  const changed=await play(3,edit.prompt,[written('确认新号。')]);
  assert.doesNotMatch(JSON.stringify(changed.sent),/暗号石榴|记下红色|收到。/);
  assert.match(facts(2),/新号蜻蜓/);
  await play(4,'【私信·齐筝】作废字样',[written('错误回信。')],false);
  assert.doesNotMatch(facts(2),/作废字样|错误回信/);
  await api('rollback',{rev:pos().rev,messageId:'a3'});
  assert.deepEqual(await box(true),[]);assert.doesNotMatch(facts(2),/石榴|蜻蜓/);
  await api('choosePath',{rev:pos().rev,branch:saved.branch});
  assert.deepEqual(await box(),original);assert.match(facts(2),/记下红色/);
  assert.doesNotMatch(facts(2),/蜻蜓/);assert.equal((await api('status')).unread,false);
});
test('混合输入只将标记前的台词留在现场。收件人无效、标记不完整、关闭时绝不广播',async t=>{
  const {api,pos,play,box,facts,init}=await postOffice(t);
  const turn=await play(1,'公开通知。\n【私信·齐筝】编号天青七。',[JSON.stringify(plan),'对白｜收到了。','对白｜明白。','{}']);
  assert.doesNotMatch(JSON.stringify(turn.sent.slice(0,-1)),/天青七/);
  assert.doesNotMatch(JSON.stringify(turn.sent.at(-1)),/公开通知|售票亭/);
  assert.match(facts(0),/公开通知/);assert.doesNotMatch(facts(0),/天青七/);
  assert.equal((await box()).length,1);
  for(const text of ['【私信·齐筝】','【私信·白简】私事','【私信·未知】私事','【私信·齐筝','【私信·齐筝】一【私信·方理】二'])
    await assert.rejects(play(2,text,[]),/发给|正文|收件人/);
  await api('configure',{...init.config,channel:'关闭'});
  await assert.rejects(play(3,'【私信·齐筝】别外传',[]),/启用/);
  const next=await play(4,'你先走吧。',[dispatch('方理','齐筝'),'对白｜好。']);
  assert.equal(next.sent.length,2);assert.equal((await box(true)).length,1);
  assert.ok(pos().tip>0);
});
test('书信在下一幕抵达，回退后恢复在途，重演只投递一次，不产生无限回信',async t=>{
  const {api,play,box,pos,facts}=await postOffice(t,{channel:'书信'});
  assert.equal((await play(1,'【私信·齐筝】密码苍松。',[])).sent.length,0);
  assert.equal((await box())[0].status,'在途');assert.doesNotMatch(facts(2),/苍松/);
  const scene=JSON.stringify({...plan,cast:[]});
  await play(2,'（天黑了。）',[scene,written('蓝信纸收到。')]);
  assert.match(facts(2),/苍松/);assert.equal((await box()).length,1);
  assert.equal((await api('status')).unread,false);
  await api('rollback',{rev:pos().rev,messageId:'a2'});
  assert.equal((await box())[0].status,'在途');assert.doesNotMatch(facts(2),/苍松/);
  await play(3,'（次日。）',[scene,written('这封没有署名。')]);
  const last=await play(4,'继续',[scene]);
  assert.equal(last.sent.length,1);
  assert.equal((await box())[0].status,'已送达');
  assert.equal((await api('status')).unread,true);
  assert.equal((await api('extra',{messageId:'a4',script:true})).parts.filter(p=>p.type==='message').length,1);
});
test('电话联络不构成到场，玩家独处优先于导演在场名单',async t=>{
  const {play,facts}=await postOffice(t);
  const first=await play(1,'（齐筝打来电话。我没接。）白板是粉红色的。',[JSON.stringify({...plan,cast:['秦禾','齐筝'],present:['秦禾','齐筝']}), '对白｜嗯。']);
  assert.doesNotMatch(facts(2),/粉红色/);
  assert.equal(first.sent.length,2);
  await play(2,'（只跟秦禾独处。）淡黄色。',[JSON.stringify({...plan,present:['秦禾','方理','齐筝']}),'对白｜好。']);
  assert.doesNotMatch(facts(1)+facts(2),/淡黄色/);
});
test('旁白里站在一旁不构成必须发言，联络时也不会给远程角色派发现场台词',async t=>{
  const {play,box,facts}=await postOffice(t);
  const {sent}=await play(1,'改往东口。',[dispatch('方理','齐筝',{cast:['秦禾','齐筝'],scene:'方理站在旁边，没插话。'}),
    '对白｜我带路。',written('在东口等。'),written('好。')]);
  assert.equal(sent.length,4);
  assert.match(facts(1),/我带路/);
  assert.doesNotMatch(facts(2),/我带路/);
  assert.equal((await box(true)).length,2);
});
test('继承未读来信时各分支独立签收，旧页面的已读请求无法越过版本边界',async t=>{
  const {api,play,pos,facts,box}=await postOffice(t);
  await play(1,'行李到了。',[dispatch('齐筝','玩家'),'对白｜先核对票。',written('法院街下车。')]);
  const initial=pos(),[m]=await box();
  await api('forkPath',{branch:initial.branch,rev:initial.rev,title:'只在这里读'});
  await assert.rejects(api('openMail',{...initial,id:m.id}),/版本/);
  await api('openMail',{...pos(),id:m.id});
  const read=pos();
  assert.match(facts(3),/法院街/);
  await api('choosePath',{branch:initial.branch,rev:read.rev});
  assert.equal((await box())[0].text,undefined);
  assert.doesNotMatch(facts(3),/法院街/);
  await api('choosePath',{branch:read.branch,rev:pos().rev});
  assert.equal((await box())[0].status,'已读');
  assert.match(facts(3),/法院街/);
});
test('改写混合轮的现场只保留玩家原信，旧路径保留原回信和双方记忆',async t=>{
  const {api,play,pos,box,facts}=await postOffice(t);
  await play(1,'票在这。\n【私信·齐筝】我要去机场。',[JSON.stringify(plan),'对白｜行。','对白｜好。',written('停车场见。')]);
  const [m]=await box();
  await api('openMail',{...pos(),id:m.id});
  const old=pos(),letters=await box(true);
  const {parts}=await api('extra',{messageId:'a1',script:true});
  const {n}=parts.find(x=>x.type==='scene');
  const {prompt}=await api('rewrite',{messageId:'a1',rev:pos().rev,edits:[{n,i:0,text:'雨停了。'}]});
  await play(2,prompt,[]);
  assert.equal((await box(true)).length,1);
  assert.match(facts(2),/去机场/);
  assert.doesNotMatch(facts(2)+facts(3),/停车场/);
  await api('choosePath',{branch:old.branch,rev:pos().rev});
  assert.deepEqual(await box(true),letters);
  assert.match(facts(3),/停车场/);
});
test('转述依据只在发信人的现场或有效记忆中核对，不让对方看见依据',async t=>{
  const {play,box,facts}=await postOffice(t);
  const route=dispatch('方理','齐筝');
  await play(1,'还在等通知。',[route,'对白｜等一会儿。',JSON.stringify({text:'到西口。',evidence:'已改到西口'})]);
  assert.equal((await box(true)).length,0);
  const r=await play(2,'现改到北门，有内部凭条。',[route,'对白｜好。',JSON.stringify({text:'北门见。',evidence:'现改到北门，有内部凭条'}),'{}']);
  assert.equal((await box(true)).length,1);
  assert.match(facts(2),/北门见/);
  assert.doesNotMatch(JSON.stringify(r.sent.at(-1))+facts(2),/内部凭条/);
});
test('私信报信不能把格式字段或旧约定中的假设当作已发生的依据',async t=>{
  const {play,box}=await postOffice(t);
  await play(1,'【私信·方理】有消息请联系。',[written('等交接铃响起，我会通知你。')]);
  const route=dispatch('方理','齐筝');
  for(const [i,evidence] of ['action','交接铃响起',{},'  '].entries()){
    await play(i+2,'（大厅一片寂静。）',[route,'对白｜好。',JSON.stringify({text:'可以走了。',evidence}),'{}']);
    assert.equal((await box(true)).length,2,JSON.stringify(evidence));
  }
});
test('行尾括号内明确写出的手机消息也不交给现场角色',async t=>{
  const {play,box,facts}=await postOffice(t);
  const r=await play(1,'明天见。（我低头给齐筝发了条消息：只带绿伞。）',[JSON.stringify(plan),'对白｜好。','对白｜好。','{}']);
  assert.equal((await box())[0].text,'只带绿伞。');
  assert.doesNotMatch(JSON.stringify(r.sent.slice(0,-1))+facts(0)+facts(1),/绿伞/);
  assert.match(facts(2),/绿伞/);
});
test('连续私信不会挤走导演的现场记录，通讯分页按当前分支读取，不截断同轮对话',async t=>{
  const {play,box,api,pos}=await postOffice(t);
  await play(1,'租车票留在抽屉。',[JSON.stringify({...plan,cast:[]})]);
  for(let i=2;i<67;i++)await play(i,'【私信·齐筝】单独通信第'+i+'条',[written('第'+i+'条已收')]);
  const all=await api('mailbox',{...pos(),unreadOnly:true});
  assert.deepEqual(all.unread.map(r=>({...r})),[{peer:'role-2',count:65}]);
  assert.deepEqual(all.peers,['role-2']);
  assert.equal(all.rows.length,24);
  assert.ok(all.more&&all.rows.every(r=>!r.opened&&!('text' in r)));
  const first=await box(),second=await box(false,{before:first.at(-1).n});
  assert.equal(first.length,24);assert.equal(second.length,24);
  assert.ok(first.at(-1).n>second[0].n);
  const r=await play(67,'继续',[JSON.stringify({...plan,cast:[]})]);
  assert.match(JSON.stringify(r.sent),/租车票留在抽屉/);
  assert.doesNotMatch(JSON.stringify(r.sent),/单独通信第/);
});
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
    assert.equal(layout.rounds.get('a4').shared,2);
    assert.equal(layout.rounds.get('a3').shared,1);
    assert.equal(layout.rounds.get('a2').shared,1);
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
test('导入开局只变更所选资料，保留刚启用的故事模式和其他设置',async t=>{
  const {api}=fixture(t);
  const {book}=await api('importOpening',{data:testOpening(),newStory:true});
  await api('configure',{mode:'blank',active:true,player:'',thoughts:false});
  await api('configure',{partial:true,thoughts:true,channel:'书信'});
  const mode='book:'+book;
  const {config}=await api('configure',{partial:true,mode,player:'',expectedMode:'blank'});
  assert.equal(config.mode,mode);
  assert.equal(config.active,true);
  assert.equal(config.thoughts,true);
  assert.equal(config.channel,'书信');
  await assert.rejects(api('configure',{partial:true,mode:'blank',expectedMode:'blank'}),/故事已切换/);
  await assert.rejects(api('configure',{mode:'blank'}),/设置不完整/);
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

test('演员的反应依据随重生成、回退和本人记忆改动重新计算',async t=>{
  const {instance,api}=fixture(t);
  const data=testOpening();
  data.characters[0].card='28岁。';
  data.characters[1].card='26岁。';
  data.relationships.push({from:'秦禾',to:'方理',relation:'伴侣'});
  const mode='book:'+instance.db.installOpening(data).id;
  await api('configure',{mode,active:true,player:'role-1',thoughts:false});
  const rev=async()=>(await api('panel')).rev;
  const play=async(n,text,scene,words)=>{
    await run(instance,n,{text,answers:[JSON.stringify({...plan,scene,cast:['秦禾']}),'对白｜'+words]});
    const {calls}=await api('inspect',{messageId:'a'+n});
    return calls.map(c=>c.delivery.signals[0]);
  };
  const first=await play(1,'秦禾，我想亲吻你，你愿意吗？','她退开一步。','请停下。');
  assert.ok(first[0].channels.includes('intimacy'));
  assert.ok(first[1].channels.includes('intimacy'));
  assert.equal(first[1].reaction,true);
  assert.deepEqual(first[1].why,['导演旁白中的角色反应']);
  const saved=await api('panel');
  const retry=await api('retry',{rev:saved.rev,messageId:'a1'});
  const again=await play(2,retry.prompt,'她把窗户轻轻推开。','我听见下雨了。');
  assert.ok(again[1].channels.includes('intimacy'));
  await api('choosePath',{branch:saved.branch,rev:await rev()});
  const next=n=>play(n,'我听见了。','窗外还在下雨。','我们喝茶吧。');
  assert.deepEqual((await next(3))[1].why,['近期经历中的角色反应']);
  await api('rollback',{rev:await rev(),messageId:'a3'});
  const actor='role-0';
  const hit=(await api('search',{actor,rev:await rev(),query:'请停下'})).rows.find(r=>r.body.includes('请停下'));
  assert.ok(hit);
  await api('editMemory',{actor,rev:await rev(),key:hit.key,text:'窗外还在下雨。'});
  const after=(await next(4))[1];
  assert.ok(!after.why.includes('近期经历中的角色反应'));
  assert.ok(!after.channels.includes('intimacy'));
  const line='导演：暂停亲密互动';
  const quoted=await play(5,'“'+line+'”','她往旁边退了半步。','我听见了。');
  assert.ok(quoted.every(s=>!s.guide.includes('按本轮幕后指令')));
  const role=await play(6,'我不舒服，别碰我。','她退开了一步。','等一下。');
  for(const s of role){
    assert.equal(s.reaction,true);
    assert.ok(!s.actorLead);
    assert.doesNotMatch(s.guide,/立刻停下|收束亲密互动/);
  }
  const control=await play(7,line,'钟响了一声。','该出发了。');
  for(const s of control){
    assert.deepEqual(s.channels,[]);
    assert.deepEqual(s.why,['导演指令暂停亲密互动']);
    assert.match(s.guide,/按本轮幕后指令/);
  }
  const actorRequest=JSON.parse((await api('inspect')).calls[1].context.split('\n').at(-1));
  assert.ok(!actorRequest.heard&&!actorRequest.playerAction);
  assert.match(actorRequest.sceneGuide,/收束亲密互动/);
  assert.ok((await next(8)).every(s=>!s.guide.includes('按本轮幕后指令')));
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
test('普通的数量、条件、单独做事和引文不建立独处，明确私聊仍会保留',()=>{
  const read=text=>readTurn(text,plan.cast,['方理']);
  for(const text of ['（方理数了数，票箱里只有三张存根）','（只有方理知道开场时间）',
    '（方理只剩下半张票）','（方理单独核对班次）','（方理说“只跟我聊”）',
    '（如果我跟着方理离开）','（我跟着方理的指示走到柜台）','（我阻止方理离开）']){
    const t=read(text);
    assert.equal(t.focus,'',text);
    assert.deepEqual(t.except,[],text);
  }
  for(const text of ['（现在只剩我和方理两个人）','（这里只有方理和我）','（只跟方理聊）',
    '（我和方理单独说话）','（我跟着方理上楼）','（方理带着我离开了大厅）','（只有我们俩）']){
    const t=read(text);
    assert.equal(t.focus,'方理',text);
    assert.deepEqual(selectCast(plan,t,'玩家'),['方理'],text);
  }
});
test('动作按人和发生顺序判断，换楼层、再靠近与同路同行分别处理',()=>{
  const read=text=>readTurn(text,plan.cast,['方理'],{solo:'方理',room:['方理']});
  for(const text of ['（方理上了楼。秦禾收好票根下楼，穿过长廊，朝这边看了看，笑着凑过去问候）',
    '（方理上了楼，秦禾乘电梯下楼，在大厅听见音乐，忍不住凑过去听）',
    '（方理回了房间，秦禾刚走下楼梯，随后来到我身边）','（方理转身走出大厅。秦禾从门外走了进来）',
    '（方理走出去了，秦禾从值班室走出来）',
    '（秦禾下楼来到我跟前，方理上楼了）','（方理走开了。秦禾走进来又离开，随后折回来）']){
    const t=read(text);
    assert.equal(t.focus,'',text);
    assert.deepEqual(t.except,['方理'],text);
    assert.deepEqual(t.arrivals,['秦禾'],text);
    assert.deepEqual(selectCast({...plan,cast:['方理']},t,'玩家'),['秦禾'],text);
  }
  for(const text of ['（方理上楼前又坐下）','（方理没上楼）','（方理还没走出大厅）',
    '（方理打算回房间）','（如果方理上楼，秦禾就会走过来）','（我回忆秦禾凑过来）',
    '（我读到“秦禾走进来，方理上楼”）','（秦禾下楼买票）','（秦禾下楼，我凑过去翻书）',
    '（方理和我一起上楼）','（我跟着方理下楼）','（方理上楼，我也跟了上去）',
    '（我上了楼，方理跟着我上楼）','（如果方理上楼，秦禾走过来）','（秦禾进来前，我收好车票）']){
    const t=read(text);
    assert.equal(t.focus,'方理',text);
    assert.deepEqual(t.arrivals,[],text);
    assert.deepEqual(t.except,[],text);
  }
  const back=read('（方理上了楼，又走回来）');
  assert.deepEqual(back.except,[]);
  assert.deepEqual(selectCast(plan,back,'玩家'),['方理']);
  const phone=read('（我在电话里听见秦禾喊我）');
  assert.deepEqual(phone.arrivals,[]);
  assert.deepEqual(phone.except,['秦禾']);
  assert.equal(phone.focus,'方理');
});
test('离场后名单本身不构成返回，明确转场、点名或新一轮的实际折返才重新进场',async t=>{
  const {instance,api,enable}=fixture(t);
  await enable();
  const read=text=>readTurn(text,plan.cast,['方理'],{away:['秦禾']});
  for(const text of ['（来到剧院）','（明天）','秦禾，你看这张。','（只跟秦禾说）','（秦禾从门口进来）'])
    assert.deepEqual(read(text).away,[],text);
  for(const text of ['秦禾回来了吗？','继续','（方理提到秦禾会回来）','（秦禾打来电话）'])
    assert.deepEqual(read(text).away,['秦禾'],text);
  await run(instance,1,{text:'（秦禾离开了）',answers:[JSON.stringify({...plan,scene:'秦禾走回来。雨停了。'}),'对白｜好。']});
  const stage=async (n,scene)=>run(instance,n,{text:'继续',answers:[JSON.stringify({...plan,scene}),'对白｜好。','对白｜好。']});
  const quiet=await stage(2,'方理提到“秦禾走回来”。');
  assert.deepEqual(quiet.sent.slice(1).map(s=>payload(s).name),['方理']);
  const back=await stage(3,'秦禾推门走了进来。');
  assert.deepEqual(back.sent.slice(1).map(s=>payload(s).name),plan.cast);
  assert.deepEqual(instance.db.lastPresent((await api('panel')).branch),['role-0','role-1']);
});
test('演员交接优先于旧名单，离场、重新入场和独处按分支恢复，旁听不代为发言',async t=>{
  const {instance,api,enable}=fixture(t),{db}=instance;
  await enable();
  const speak=(n,text,stage,commit=true)=>run(instance,n,{text,commit,answers:[
    JSON.stringify({...plan,...stage}),'对白｜收到。','对白｜听到了。']});
  const voices=r=>r.sent.slice(1).map(x=>payload(x).name);
  await speak(1,'（只对方理说）密码是松树。');
  const first=await api('panel');
  const cross='（方理回了房间。秦禾下楼，穿过雨廊，走到我面前）取票号是紫铜。';
  const stale={cast:['方理'],present:['方理'],scene:'方理坐下来问我。灯亮了。'};
  const draft=await speak(2,cross,stale,false);
  assert.deepEqual(voices(draft),['秦禾']);
  assert.equal((await api('panel')).tip,first.tip);
  assert.equal(db.lastFocus(first.branch),'方理');
  assert.deepEqual(db.lastBlocking(first.branch,true).away,[]);
  const second=await speak(3,cross,stale);
  assert.deepEqual(voices(second),['秦禾']);
  assert.doesNotMatch(second.visible,/方理/);
  assert.doesNotMatch(JSON.stringify(second.sent[1]),/松树/);
  const before=await api('panel');
  assert.deepEqual(db.lastPresent(before.branch),['role-0']);
  assert.deepEqual(db.lastBlocking(before.branch).away,['role-1']);
  assert.equal(db.recall(before.branch,'role-1','紫铜').length,0);
  const retry=await api('retry',{messageId:'a3',rev:before.rev});
  assert.deepEqual(voices(await speak(4,retry.prompt,stale)),['秦禾']);
  const replay=await api('panel');
  assert.notEqual(replay.branch,before.branch);
  await api('rollback',{rev:replay.rev,messageId:'a4'});
  const restored=await api('panel');
  assert.equal(db.lastFocus(restored.branch),'方理');
  assert.deepEqual(db.lastBlocking(restored.branch).away,[]);
  await api('choosePath',{rev:restored.rev,branch:before.branch});
  const chosen=await api('panel'),actor='role-0',key=db.recall(chosen.branch,actor,'紫铜')[0].key;
  await api('editMemory',{rev:chosen.rev,actor,key,text:'取票号是锡纸。'});
  const next=await speak(5,'继续',{present:plan.cast});
  assert.deepEqual(voices(next),['秦禾']);
  assert.deepEqual(payload(next.sent[0]).blocking.offstage,['方理']);
  assert.doesNotMatch(JSON.stringify(next.sent[1]),/紫铜|松树/);
  const watch=await speak(6,'（方理走回来，站在一旁静静听）末班车改道。');
  assert.deepEqual(voices(watch),['秦禾']);
  const end=await api('panel');
  assert.deepEqual(db.lastPresent(end.branch),['role-0','role-1']);
  assert.equal(db.recall(end.branch,'role-1','末班车改道').length,1);
  assert.equal(db.recall(end.branch,'role-1','紫铜').length,0);
  assert.deepEqual(voices(await speak(7,'两位好。')),plan.cast);
});
test('旧版独处与最后一轮的明确换人冲突，继续只纠正下一场，不补发上一场的内容',async t=>{
  const {instance,api,enable}=fixture(t),{db}=instance;
  await enable();
  const record=db.recordRound.bind(db);
  // Emulate a pre-upgrade scene in this isolated fixture.
  db.recordRound=(c,round,save)=>{
    round[0].events[0].body='（方理上了楼。秦禾下楼，随后走到我身边）';
    round[1].events=round[1].events.filter(e=>e.slot!=='story-away');
    return record(c,round,save);
  };
  await run(instance,1,{text:'（我跟着方理离开）',answers:[JSON.stringify(plan),'对白｜象牙色的信封。']});
  db.recordRound=record;
  const previous=await api('panel');
  assert.equal(db.lastFocus(previous.branch),'方理');
  assert.deepEqual(db.lastPresent(previous.branch),['role-1']);
  const next=await run(instance,2,{text:'继续',answers:[JSON.stringify({...plan,cast:['方理'],present:['方理']}),'对白｜早上好。']});
  assert.equal(next.sent.length,2);
  const director=payload(next.sent[0]);
  assert.deepEqual(director.blocking.arrivals,['秦禾']);
  assert.deepEqual(director.blocking.offstage,['方理']);
  assert.equal(director.blocking.aloneWith,undefined);
  assert.equal(payload(next.sent[1]).name,'秦禾');
  assert.doesNotMatch(JSON.stringify(next.sent[1]),/象牙色/);
  const end=await api('panel');
  assert.equal(db.lastFocus(end.branch),'-');
  assert.equal(db.recall(end.branch,'role-0','象牙色').length,0);
  assert.equal(db.recall(end.branch,'role-1','象牙色').length,1);
  assert.deepEqual(db.lastPresent(end.branch),['role-0']);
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
async function costumeScene(t){
  const {instance,api}=fixture(t),seed=testOpening();
  seed.characters.push({name:'齐筝',card:'剧团成员'});
  seed.books=[{format:'dsh-story/worldbook-v1',title:'后台',actors:['秦禾','方理'],world:[
    {title:'开场',text:'提醒领舞试穿。',constant:true,performers:['*'],until:'换好戏服',subject:'齐筝',
      evidence:['穿上红靴子','穿上了那双大红靴']},
    {title:'接下来',text:'准备开幕。',constant:true,performers:['*'],after:'换好戏服'}
  ]}];
  const db=instance.db,mode='book:'+db.installOpening(seed).id;
  await api('configure',{mode,active:true,thoughts:false,player:'role-2'});
  const text='（我带着红靴到后台，脱下布鞋穿上靴）';
  const play=async(n,opts={})=>(await run(instance,n,opts)).sent.map(r=>JSON.parse(r.messages[0].content[0].text.split('\n').at(-1)));
  // Emulate a pre-fix save at the writer boundary. Leave the stored
  // public input, scene, personal memories and branch path intact.
  const legacy=async(n,{omitPlayer=true,fact='齐筝把那双“登台”红靴穿上了。',scene=plan.scene,reply='好。'}={})=>{
    const write=db.recordRound;
    db.recordRound=function(c,round,save){
      if(omitPlayer)delete round[0].player;
      round[0].events=round[0].events.filter(e=>!e.slot?.startsWith('@step.'));
      return write.call(this,c,round,save);
    };
    try{
      const changes=fact?[{kind:'world',slot:'登台',quote:'穿上靴',text:fact}]:[];
      await play(n,{text,answers:[JSON.stringify({...plan,scene,changes}),'对白｜'+reply,'对白｜嗯。']});
    }finally{db.recordRound=write}
  };
  return {api,instance,db,play,legacy,text};
}
test('简称在当轮切换阶段，取消和重生成仍从所选分支判断',async t=>{
  const {api,play,text}=await costumeScene(t);
  const check=([d,a])=>{
    assert.equal(d.unfinished,undefined);assert.equal(a.objective,undefined);
    assert.match(d.directorNotes.join(),/准备开幕/);assert.match(a.performanceNotes.join(),/准备开幕/);
    assert.doesNotMatch(JSON.stringify([d.directorNotes,a.performanceNotes]),/提醒领舞/);
  };
  check(await play(1,{text,commit:false}));
  assert.equal((await api('panel')).progress[0].done,false);
  check(await play(2,{text}));
  const end=await api('panel');
  assert.deepEqual(end.progress,[{name:'换好戏服',done:true}]);
  await api('retry',{messageId:'a2',rev:end.rev});
  check(await play(3,{text}));
  const current=await api('panel');
  assert.notEqual(current.branch,end.branch);
  await api('rollback',{rev:current.rev,messageId:'a3',after:false});
  const [d,a]=await play(4,{text:'（我打算穿上红靴子）'});
  assert.ok(d.unfinished&&a.objective);
});
test('旧分支从同轮动作和主体佐证恢复，进度校正、回退和个人记忆编辑不串线',async t=>{
  const {api,instance,db,play,legacy}=await costumeScene(t);
  await legacy(1);
  const end=await api('panel'),p=()=>api('panel');
  assert.deepEqual(end.progress,[{name:'换好戏服',done:true,recovered:true}]);
  const c=instance.cursor(session.id,end.config);
  assert.match(db.directorContext(c,0).directorNotes.join(),/提醒领舞/);
  assert.match(db.directorContext(c).directorNotes.join(),/准备开幕/);
  assert.equal(db.journal.db.prepare("SELECT count(*) n FROM history WHERE save=? AND slot GLOB '@step.*'").get(c.branch).n,0);
  const [d,a]=await play(2,{commit:false});
  assert.equal(d.unfinished,undefined);assert.equal(a.objective,undefined);
  assert.deepEqual(d.completed.steps,['换好戏服']);
  assert.equal(a.completed,undefined);
  assert.match(a.performanceNotes.join(),/准备开幕/);
  const actor='role-0',key=db.recall(c.branch,actor,'红靴').find(x=>x.kind==='action').key;
  await api('editMemory',{rev:end.rev,actor,key,text:'我只看见了门口的挂钟。'});
  const [d2,a2,b2]=await play(3,{commit:false});
  assert.match(d2.directorNotes.join(),/准备开幕/);
  assert.doesNotMatch(JSON.stringify(a2.performanceNotes??[]),/准备开幕|提醒领舞/);
  assert.match(b2.performanceNotes.join(),/准备开幕/);
  const undo=await api('setMilestone',{name:'换好戏服',done:false,rev:(await p()).rev});
  assert.equal(undo.progress[0].done,false);
  assert.ok((await play(4,{commit:false}))[1].objective);
  await api('choosePath',{branch:end.branch,rev:(await p()).rev});
  assert.equal((await p()).progress[0].recovered,true);
  await api('rollback',{rev:(await p()).rev,messageId:'a1',after:false});
  assert.equal((await p()).progress[0].done,false);
});
test('新动作完成后删除一个人的目击记忆，不回退全局进度或其他人的见闻',async t=>{
  const {api,db,play,text}=await costumeScene(t);
  await play(1,{text});
  const {branch,rev}=await api('panel'),actor='role-0';
  const key=db.recall(branch,actor,'红靴').find(r=>r.kind==='action').key;
  await api('deleteMemory',{actor,key,rev});
  const [d,a,b]=await play(2);
  assert.match(d.directorNotes.join(),/准备开幕/);
  assert.doesNotMatch(JSON.stringify(a.performanceNotes??[]),/准备开幕|提醒领舞/);
  assert.match(b.performanceNotes.join(),/准备开幕/);
});
test('隐蔽动作只召回当事人自己说过的相关话，删掉对白后不借进度恢复',async t=>{
  const {api,db,legacy,play}=await costumeScene(t);
  const reply='靴是你自己穿的。',text='秦禾，方理，刚才说穿什么？';
  await legacy(1,{scene:'门外没人看见。',reply});
  const [d,a,b]=await play(2,{text,commit:false});
  assert.ok(d.completed);
  assert.equal(a.earlierReply.text,reply);
  assert.equal(b.earlierReply,undefined);
  assert.doesNotMatch(JSON.stringify(a.performanceNotes??[]),/提醒领舞|准备开幕/);
  const {branch,rev}=await api('panel'),actor='role-0';
  const key=db.recall(branch,actor,'靴').find(x=>x.body===reply).key;
  await api('deleteMemory',{actor,key,rev});
  const [director,next]=await play(3,{text,commit:false});
  assert.ok(director.completed);
  assert.equal(next.earlierReply,undefined);
  assert.equal(next.objective,undefined);
});
test('旧记录不借用当前身份，不采信错人、未遂或孤立旁白，隐蔽动作不解锁演员提示',async t=>{
  const {api,legacy,play}=await costumeScene(t);
  for(const [i,fact] of ['','方理把红靴穿上了。','齐筝没有穿上红靴。','齐筝说“我穿上红靴”。'].entries()){
    await legacy(i+1,{fact});
    assert.equal((await api('panel')).progress[0].done,false);
  }
  await legacy(5,{omitPlayer:false,fact:'',scene:'演员们都在门外，没人看见。'});
  assert.equal((await api('panel')).progress[0].done,true);
  const [d,a,b]=await play(6);
  assert.match(d.directorNotes.join(),/准备开幕/);
  for(const actor of [a,b]){
    assert.equal(actor.objective,undefined);
    assert.doesNotMatch(JSON.stringify(actor.performanceNotes??[]),/提醒领舞|准备开幕/);
  }
});
test('开局与附带的角色书原子导入，写入失败不残留书目且可以重试',t=>{
  const {instance}=fixture(t),db=instance.db,sql=db.journal.db;
  const before=[db.library(),db.worldbooks()];
  sql.exec("CREATE TEMP TRIGGER fail_import BEFORE INSERT ON openings BEGIN SELECT RAISE(ABORT,'import interrupted'); END");
  assert.throws(()=>db.installOpening(chapterBook()),/import interrupted/);
  assert.deepEqual([db.library(),db.worldbooks()],before);
  sql.exec('DROP TRIGGER fail_import');
  assert.ok(db.installOpening(chapterBook()).added);
  assert.equal(db.worldbooks().length,before[1].length+1);
});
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
test('未见证的阶段条目也不能通过角色倾向间接触发表演',async t=>{
  const {instance,api}=fixture(t),seed=chapterBook();
  seed.characters[0].card='成年旅客';
  seed.books[0].world.push({title:'新心境',text:'拆信之后的心情。',trigger:'attraction',temperament:'restrained',after:'打开信件',performers:['秦禾']});
  const mode='book:'+instance.db.installOpening(seed).id;
  await api('configure',{mode,active:true,thoughts:false,player:''});
  await run(instance,1,{text:'（秦禾离开了，我拆开了信封）',answers:[JSON.stringify({...plan,cast:['方理']}),'对白｜谢谢。']});
  await run(instance,2,{text:'（秦禾回来，方理也在）两位好。'});
  const next=await run(instance,3,{text:'秦禾，我靠近了一点。'});
  assert.doesNotMatch(JSON.stringify(next.sent.slice(1)),/拆信之后的心情|想靠近又克制/);
  const {calls}=await api('inspect',{messageId:'a3'});
  assert.ok(!calls[1].delivery.signals[0].why.includes('长期压抑'));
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

test('新故事复制同名同正文的卡，不共享分支、个性化默认值与导演版本',async t=>{
  const {api,instance,enable}=fixture(t);
  const first=await enable();
  const actor='role-0',photo='data:image/webp;base64,QUJD';
  await api('portrait',{actor,photo,rev:first.rev,saveDefault:true});
  await api('voiceSetting',{actor,mode:first.config.mode,cast:{provider:'azure'},azure:first.voices[0],saveDefault:true,rev:first.rev});
  const create=async data=>(await api('importOpening',{data,newStory:true})).book;
  const id=await create(testOpening()),seed=instance.db.readOpening(id);
  assert.notEqual(id,first.config.mode.slice(5));
  assert.notEqual((await create(seed)),id);
  assert.equal((await api('panel')).branch,first.branch);
  assert.equal(instance.db.installOpening(seed).id,id);
  assert.throws(()=>instance.db.installOpening({...seed,storyId:'bad'}),/故事标识/);
  const mode='book:'+id;
  const p=await api('configure',{...first.config,mode});
  assert.notEqual(p.branch,first.branch);
  assert.equal(p.faces[actor],undefined);
  assert.equal(p.sound.sources[actor].inherited,false);
  await assert.rejects(api('setWorldLinks',{rev:p.rev,links:[],expectedMode:first.config.mode}),/故事已切换/);
  await assert.rejects(api('updateWorld',{rev:p.rev,book:first.config.mode.slice(5)}),/同一故事/);
  const secondPhoto='data:image/webp;base64,REVG';
  await api('portrait',{actor,photo:secondPhoto,rev:p.rev,saveDefault:true});
  const v=await api('note',{rev:p.rev,actor,kind:'observation',slot:'新故事专用',text:'新局记忆测试'});
  const exported=JSON.parse((await api('exportOpening',{rev:v.rev})).text);
  assert.equal(exported.storyId,seed.storyId);
  const revised=structuredClone(seed);
  revised.world[1].text='这封信的落款用红笔写成。';
  const revision=(await api('importOpening',{data:revised})).book;
  const next=await api('updateWorld',{rev:v.rev,book:revision});
  assert.equal(next.currentBook,revision);
  assert.equal(next.faces[actor],secondPhoto);
  const old=await api('configure',first.config);
  assert.equal(old.faces[actor],photo);
  assert.equal(old.sound.sources[actor].inherited,true);
  assert.equal(old.branch,first.branch);
  assert.doesNotMatch(JSON.stringify(instance.db.context(old.branch,actor)),/新局记忆测试/);
});

test('多书多角色按条目范围取交集，移除一个关联不改他人或旧分支',async t=>{
  const {api,instance}=fixture(t);
  const {toggleVolume,setRecipients}=await import('./ui/roster.mjs');
  const volume=(title,actors,world)=>({format:'dsh-story/worldbook-v1',title,world,actors});
  const rule=(text,performers)=>({title:text,text,constant:true,performers});
  const seed={...testOpening(),books:[
    volume('场景册',['秦禾','方理'],[rule('所有接收者',['*']),rule('只给秦禾',['秦禾']),rule('缺席者',['局外人']),rule('仅导演',[])]),
    volume('演员册',['秦禾'],[rule('只有演员册',['*'])])
  ]};
  const {book}=await api('importOpening',{data:seed,newStory:true});
  const p=await api('configure',{mode:'book:'+book,active:true,thoughts:false,player:''});
  const [one,two]=p.links;
  assert.deepEqual(setRecipients(p.links,one.id,[]),[{id:one.id,actors:[]},two]);
  assert.deepEqual(setRecipients(p.links,one.id,null),[two]);
  assert.deepEqual(setRecipients(p.links,one.id,['role-1','role-0','role-0']),p.links);
  const {lore}=await import('./openings.mjs');
  const lines=(view,who)=>lore(instance.db.activeWorld(view.branch),[],{actor:view.actors.find(a=>a.id===who).name}).join('\n');
  assert.deepEqual(one.actors,['role-0','role-1']);
  assert.deepEqual(two.actors,['role-0']);
  assert.match(lines(p,'role-0'),/所有接收者/);
  assert.match(lines(p,'role-0'),/只给秦禾/);
  assert.match(lines(p,'role-0'),/只有演员册/);
  assert.doesNotMatch(lines(p,'role-0'),/仅导演|缺席者/);
  assert.match(lines(p,'role-1'),/所有接收者/);
  assert.doesNotMatch(lines(p,'role-1'),/只给秦禾|只有演员册|仅导演|缺席者/);
  const tentative=toggleVolume(p.links,'new-book','role-0');
  assert.deepEqual(toggleVolume(tentative,'new-book','role-0',p.links),p.links);
  assert.deepEqual(toggleVolume(p.links,two.id,'role-0',p.links)[1].actors,[]);
  const links=toggleVolume(toggleVolume(p.links,one.id,'role-0'),two.id,'role-1');
  const q=await api('setWorldLinks',{rev:p.rev,links});
  assert.deepEqual(q.links[0].actors,['role-1']);
  assert.doesNotMatch(lines(q,'role-0'),/所有接收者|只给秦禾/);
  assert.match(lines(q,'role-1'),/只有演员册/);
  assert.match(lines(p,'role-0'),/只给秦禾/);
  await api('choosePath',{rev:q.rev,branch:p.branch});
  assert.deepEqual((await api('panel')).links,p.links);
  const {sent}=await run(instance,1);
  assert.match(JSON.stringify(sent[1]),/只有演员册/);
  assert.doesNotMatch(JSON.stringify(sent[2]),/只有演员册|只给秦禾|缺席者|仅导演/);
  const standalone=await api('importOpening',{newStory:true,data:{format:seed.format,title:'只读书',books:[{...seed.books[0],actors:[]}]}});
  assert.ok(standalone.book);
  await assert.rejects(api('importOpening',{data:{...seed,books:[{...seed.books[0],actors:['局外人']}]}}),/超出/);
});

test('卡片副本只取显式选择的开局记忆，当前分支只取卡片正文',async()=>{
  const {copyCard,branchCard}=await import('./ui/roster.mjs');
  const source={name:'甲',card:'原卡',memories:['入场前'],private:'私信测试'};
  const copy=copyCard(source,true);
  copy.memories.push('新记忆');copy.card='改写';
  assert.deepEqual(source.memories,['入场前']);
  assert.deepEqual(copyCard(source),{name:'甲',card:'原卡',memories:[]});
  const data={actors:[{id:'a',name:'甲'}],cards:[{id:'a',body:'甲\n原卡'}],fields:[source]};
  assert.deepEqual(branchCard(data,'a'),copyCard(source));
  data.actors[0].name='乙';
  assert.equal(branchCard(data,'a'),null);
});

test('故事库按独立故事归类，保留同名版本、标签和附着会话边界',async t=>{
  const {api,instance,enable}=fixture(t);
  const p=await enable(),legacy=p.config.mode.slice(5);
  const create=async()=> (await api('importOpening',{data:testOpening(),newStory:true})).book;
  const item=await create(),other=await create(),data=instance.db.readOpening(item);
  const revision=(await api('importOpening',{data:{...data,title:'测试开局修订'}})).book;
  const details={category:'旅行',favorite:true,cover:'lake',tags:['车站',' 车站 ','  '],description:'分类专用备注'};
  const set=(item,version,details)=>api('annotate',{kind:'opening',item,version,details});
  const label=await set(item,0,details);
  assert.deepEqual(label.tags,['车站']);
  assert.equal(label.id,data.storyId);
  await assert.rejects(set(revision,0,details),/另一处修改/);
  assert.equal((await set(revision,1,details)).rev,2);
  const defaults=await set(legacy,0,{});
  assert.equal(defaults.id,legacy);
  assert.equal(defaults.cover,'night');
  await assert.rejects(set(other,0,{...details,tags:Array(13).fill('甲')}),/标签/);
  const snapshot=await api('catalog');
  assert.equal(snapshot.labels.length,2);
  assert.equal(snapshot.labels.find(l=>l.id===label.id).cover,'lake');
  assert.ok(!snapshot.labels.some(m=>m.id===instance.db.readOpening(other).storyId));
  assert.equal(snapshot.sessions[0].book,legacy);
  assert.equal(snapshot.sessions[0].played,0);
  assert.equal(snapshot.sessions[0].versions.length,1);
  const {sent}=await run(instance,1);
  const updated=await api('panel');
  assert.doesNotMatch(JSON.stringify([sent,updated,await api('exportOpening',{rev:updated.rev})]),/分类专用备注/);
  const stranger={id:'other',header:{cwd:'/other',createdAt:11}};
  const view=attached=>instance.handle(stranger.id,{op:'catalog',sessions:['main','main','private']},stranger,undefined,attached);
  assert.deepEqual((await view()).sessions,[]);
  const visible=(await view(s=>s===session.id?session:null)).sessions;
  assert.equal(visible.length,1);
  assert.equal(visible[0].id,session.id);
  assert.ok(visible[0].played>0);
  assert.deepEqual(Object.keys(visible[0]).sort(),['book','id','played','versions']);
});

test('同名角色模板独立保存，归档恢复、并发保护和按需读取不影响已用的卡',async t=>{
  const {api,enable,instance}=fixture(t);
  const {branch,rev}=await enable();
  const card={name:'秦禾',card:'新模板私有正文',memories:['仅模板知晓']};
  const a=await api('saveTemplate',{card,source:'branch',branch,rev});
  const b=await api('saveTemplate',{card});
  assert.notEqual(a.id,b.id);
  const ref={item:a.id,version:a.version};
  const list=(await api('catalog')).templates;
  assert.doesNotMatch(JSON.stringify(list),/仅模板知晓|新模板私有正文/);
  assert.equal(list.length,2);
  assert.match(list.find(t=>t.id===a.id).origin,/测试开局/);
  const saved=await api('template',ref);
  const story=await api('importOpening',{newStory:true,data:{format:book.format,title:'模板的副本',characters:[saved]}});
  const edited=await api('saveTemplate',{...ref,card:{...card,card:'模板第二版'}});
  assert.equal(edited.version,2);
  assert.match((await api('catalog')).templates.find(t=>t.id===a.id).origin,/测试开局/);
  await assert.rejects(api('template',ref),/另一处/);
  await assert.rejects(api('saveTemplate',{...ref,card}),/另一处/);
  await assert.rejects(api('archiveTemplate',{...ref,remove:true}),/另一处/);
  await assert.rejects(api('saveTemplate',{card:{...card,mail:[]}}),/characters/);
  for(const remove of [true,false]){
    await api('archiveTemplate',{item:a.id,version:2,remove});
    assert.equal((await api('catalog')).templates.find(t=>t.id===a.id).archived,remove);
  }
  assert.deepEqual(instance.db.readOpening(story.book).characters,[card]);
  assert.deepEqual(await api('template',{item:b.id,version:b.version}),card);
  const {sent}=await run(instance,1);
  await assert.rejects(api('saveTemplate',{source:'branch',branch,rev,card}),/变化/);
  assert.doesNotMatch(JSON.stringify([sent,await api('panel')]),/仅模板知晓|新模板私有正文|模板第二版/);
});

test('复制媒体必须逐项指定，错误目标整次回滚，分支头像和默认声线按值复制',async t=>{
  const {api,instance,enable}=fixture(t);
  const first=await enable(),actor='role-0',photo='data:image/webp;base64,QUJD',local='data:image/webp;base64,REVG';
  await api('portrait',{actor,photo,rev:first.rev,saveDefault:true});
  await api('voiceSetting',{actor,mode:first.config.mode,cast:{provider:'azure'},azure:first.voices[0],saveDefault:true,rev:first.rev});
  await api('portrait',{actor,photo:local,rev:first.rev});
  const source={kind:'opening',id:first.config.mode.slice(5),index:0};
  const branch={kind:'branch',branch:first.branch,actor,rev:first.rev};
  const data=testOpening();data.characters[0].card='修改之后的卡片';
  const create=personal=>api('importOpening',{data,newStory:true,personal});
  const before=instance.db.library();
  await assert.rejects(create([{index:0,source,portrait:true},{index:4,source,sound:true}]),/重新选择/);
  await assert.rejects(create([{index:0,source},{index:0,source}]),/目标角色/);
  await assert.rejects(create([{index:0,source:{...branch,rev:-1},portrait:true}]),/来源分支/);
  await assert.rejects(api('importOpening',{data,personal:[{source,index:0}]}),/仅新建/);
  assert.deepEqual(instance.db.library(),before);
  const {book,copied}=await create([{index:0,source,portrait:true},{index:1,source:branch,portrait:true,sound:true}]);
  assert.equal(copied,3);
  assert.doesNotMatch(JSON.stringify(instance.db.readOpening(book)),/webp|azure|transfer/);
  const next=await api('configure',{...first.config,mode:'book:'+book});
  assert.equal(next.faces[actor],photo);
  assert.equal(next.faces['role-1'],local);
  assert.equal(next.sound.sources[actor].inherited,false);
  assert.equal(next.sound.voices['role-1'],first.voices[0]);
  await api('portrait',{actor,photo:local,rev:next.rev,saveDefault:true});
  assert.equal((await api('configure',first.config)).faces[actor],local);
  assert.equal(instance.j.defaults(instance.db.cardKeys(first.branch)[actor]).portrait,photo);
});

test('批量拷贝的关系和称呼只保留所选端点，平行故事默认不复制个人选项和授予关系',async t=>{
  const {appendCards,copyCard,parallelDraft,compileDraft,relink}=await import('./ui/roster.mjs');
  const {api,instance}=fixture(t);
  const seed=testOpening();
  seed.books=[{format:'dsh-story/worldbook-v1',title:'列车时刻',world:[{title:'站名',text:'台城站',performers:['*']}],actors:['秦禾']}];
  const {book:id}=await api('importOpening',{data:seed,newStory:true}),source=instance.db.readOpening(id);
  const draft=parallelDraft(source,id);
  const clean=compileDraft(draft);
  assert.deepEqual(clean.personal,[]);
  assert.deepEqual(clean.data.books,[]);
  assert.deepEqual(clean.data.characters,seed.characters.map(c=>copyCard(c)));
  assert.deepEqual(clean.data.world,source.world);
  assert.equal(clean.data.storyId,undefined);
  assert.equal(clean.data.relationships,undefined);
  assert.deepEqual(parallelDraft({format:seed.format,title:'城市志',characters:[],world:seed.world},id).characters,[]);
  const all=parallelDraft(source,id,{memories:true,books:true,relations:true,portrait:true});
  const compiled=compileDraft(all);
  for(const field of ['characters','relationships','addresses','books'])assert.deepEqual(compiled.data[field],source[field]);
  assert.equal(compiled.personal.length,2);
  assert.equal(compiled.personal[1].source.index,1);
  const fork=await api('importOpening',{...compiled,newStory:true});
  assert.notEqual(instance.db.readOpening(fork.book).storyId,source.storyId);
  all.characters[0].memories[0]='改写';all.books[0].actors.pop();all.addresses[0].forms[0].name='改称';
  assert.deepEqual(instance.db.readOpening(id),source);
  const existing={characters:[source.characters[0]]},added=appendCards(existing,[source.characters[1]],source);
  assert.equal(added.relationships,undefined);
  assert.equal(added.addresses,undefined);
  assert.throws(()=>appendCards(existing,source.characters,source),/没有被覆盖/);
  assert.equal(existing.characters.length,1);
  const renamed=relink(source,'秦禾','秦雨');
  assert.equal(renamed.relationships[0].to,'秦雨');
  assert.deepEqual(renamed.books[0].actors,[]);
  assert.deepEqual(relink(source,'秦禾',null).addresses,[]);
  const rules={world:JSON.stringify([{performers:['秦禾'],subject:'秦禾',text:'原文秦禾'}, {performers:['秦禾','方理']}])};
  const editing=relink({...all,...rules},'秦禾','');
  const renamedWorld=JSON.parse(relink({...all,...editing},'','秦雨').world);
  assert.deepEqual(renamedWorld[0],{performers:['秦雨'],subject:'秦雨',text:'原文秦禾'});
  const removed=JSON.parse(relink({...all,...rules},'秦禾',null).world);
  assert.equal(removed[0].enabled,false);
  assert.deepEqual(removed[1].performers,['方理']);
  assert.throws(()=>relink({...all,...rules},'秦禾','*'),/全体/);
});

test('批量用书尊重范围和玩家身份，优先级与发送来源随分支切换，重复条目只提示',async t=>{
  const {api,instance,enable}=fixture(t);
  const {assignReaders,bookConflicts,reorder}=await import('./ui/roster.mjs');
  const {lore}=await import('./openings.mjs');
  const start=await enable();
  const save=async(title,text,performers)=>(await api('saveWorldbook',{data:{format:'dsh-story/worldbook-v1',title,
    world:[{title:'候车厅',constant:true,text,performers}]}})).saved.id;
  const left=await save('甲册','左门开',['秦禾']),right=await save('乙册','右门开',['*']),none=await save('丙册','中门开',[]);
  const {actors,shelf}=await api('panel');
  const ids=actors.map(a=>a.id);
  const links=[left,right,none].map(id=>({id,actors:[]}));
  const assigned=assignReaders(links,shelf,actors,'',ids,true);
  assert.deepEqual(assigned.map(l=>l.actors),[[ids[0]],ids,[]]);
  assert.deepEqual(assignReaders(links,shelf,actors,ids[0],ids,true).map(l=>l.actors),[[],[ids[1]],[]]);
  assert.deepEqual(assignReaders(assigned,shelf,actors,'',[ids[1]],false).map(l=>l.actors),[[ids[0]],[ids[0]],[]]);
  const p=await api('setWorldLinks',{rev:start.rev,links:assigned});
  const [group]=bookConflicts(p.world,p.progress);
  assert.equal(group.length,3);
  assert.deepEqual(group.map(w=>w.sourceBook),[left,right,none]);
  const [a,b]=group;
  for(const change of [{enabled:false},{after:'检票'},{until:'进站'},{text:a.text},{sourceBook:a.sourceBook}])
    assert.deepEqual(bookConflicts([a,{...b,...change}],[{name:'进站',done:true}]),[]);
  const q=await api('setWorldLinks',{rev:p.rev,links:reorder(assigned,1,-1)});
  for(const [panel,winner] of [[p,left],[q,right]]){
    const trace=[],lines=lore(instance.db.activeWorld(panel.branch),[],{actor:'秦禾',trace,limit:10});
    assert.deepEqual(trace.map(t=>[t.sourceBook,t.sent]),[[winner,true],[winner===left?right:left,false]]);
    assert.deepEqual(lines,['候车厅 · '+(winner===left?'左门开':'右门开')]);
    assert.deepEqual(lore(panel.world,[],{actor:'方理'}),['候车厅 · 右门开']);
  }
  await api('choosePath',{branch:p.branch,rev:q.rev});
  const {sent}=await run(instance,1);
  assert.ok(!JSON.stringify(sent).includes(left));
  assert.doesNotMatch(JSON.stringify(sent[2]),/左门开|中门开/);
});

test('模型拒绝推理强度或达到输出上限时标明原因，不重试扣费也不提交半轮',async t=>{
  const {api,instance,enable}=fixture(t);
  const start=await enable();
  for(const [index,pattern] of [/推理强度/,/导演.*输出上限/,/秦禾.*输出上限/].entries()){
    let calls=0;
    const runtime={async *adapterStream(){
      calls++;
      if(index===0)throw Object.assign(Error('unsupported'),{code:'UNSUPPORTED_REASONING_EFFORT'});
      yield {type:'text-delta',index:0,text:calls===1?JSON.stringify(plan):'对白｜一段未完成的试演。'};
      yield {type:'finish',reason:{kind:calls===index?'max-tokens':'stop'}};
    }};
    instance.event(session,{type:'turn/start',seq:10*index});
    instance.event(session,{type:'user/message',seq:10*index+1,data:{id:'limit'+index,source:{kind:'user'},content:[{type:'text',text:'有人吗？'}]}});
    try{
      await assert.rejects(Array.fromAsync(instance.route(runtime,session,opts,()=>assert.fail('unexpected fallback'))),pattern);
    }finally{instance.event(session,{type:'turn/end',seq:10*index+3})}
    assert.equal(calls,Math.max(1,index));
    assert.equal((await api('panel')).tip,start.tip);
    assert.equal(instance.j.last(session.id),undefined);
  }
  await run(instance,4);
  assert.ok((await api('panel')).tip>start.tip);
});

test('手动联系人仅管玩家双向私信，拒绝手写地址与主动信，已送达信件仍可读',async t=>{
  const {api,pos,play,instance,box,facts,init}=await postOffice(t);
  assert.equal(init.contacts,null);
  await play(1,'【私信·齐筝】下雨了吗？',[written('窗外有雨。')]);
  const [letter]=await box(),original=pos();
  const allow=contacts=>api('setContacts',{...pos(),contacts});
  for(const invalid of [undefined,'齐筝',['role-3'],['@player'],['other'],['role-1','role-1']])
    await assert.rejects(allow(invalid),/联系人/);
  await assert.rejects(api('setContacts',{...pos(),contacts:[],player:''}),/玩家身份/);
  assert.deepEqual(pos(),original);
  const scoped=await allow(['role-1','role-0']);
  assert.notEqual(scoped.branch,original.branch);
  assert.deepEqual(scoped.contacts,['role-0','role-1']);
  assert.equal((await allow(scoped.contacts)).rev,scoped.rev);
  await assert.rejects(api('setContacts',{...original,contacts:null}),/分支/);
  await api('openMail',{...pos(),id:letter.id});
  assert.equal((await box())[0].text,'窗外有雨。');
  await assert.rejects(api('replyAddress',{...pos(),id:letter.id}),/手动联系人/);
  const sent=[],before=pos();
  for(const [i,text] of ['【私信·齐筝】保密。','我在门厅。\n给齐筝发消息：保密。'].entries())
    await assert.rejects(run(instance,2+i,{text,sent,answers:[]}),/手动联系人/);
  assert.deepEqual(sent,[]);
  assert.deepEqual(pos(),before);
  const blocked=await play(4,'沿着窗边走。',[dispatch('齐筝','白简'),'对白｜没事了。']);
  assert.equal(blocked.sent.length,2);
  assert.deepEqual(requestData(blocked.sent[0]).communications.playerContacts,['秦禾','方理']);
  assert.doesNotMatch(JSON.stringify(blocked.sent[1]),/playerContacts|@contacts|保密/);
  assert.equal((await box()).length,2);
  const other=await play(5,'雨还在下。',[dispatch('齐筝','方理'),'对白｜是啊。',written('我在车站。'),written('我知道了。')]);
  assert.equal(other.sent.length,4);
  assert.equal((await box(true)).length,4);
  assert.equal((await box()).length,2);
  assert.match(facts(1),/我在车站/);
  assert.doesNotMatch(facts(3),/我在车站/);
  assert.equal((await play(6,'【私信·方理】你在哪里？',['{}'])).sent.length,1);
  assert.equal((await allow(null)).contacts,null);
  assert.equal((await api('replyAddress',{...pos(),id:letter.id})).name,'齐筝');
});

test('手动联系人随分支回退、重演和改卡恢复，条件满足也不得绕过名单',async t=>{
  const {api,pos,play,box,instance}=await postOffice(t);
  const allow=contacts=>api('setContacts',{...pos(),contacts});
  const actor='role-1';
  await allow([actor]);
  await play(1,'【私信·方理】请通知我。',[written('等交接铃响起，我会通知你。')]);
  await api('openMail',{...pos(),id:(await box())[0].id});
  const before=pos();
  await allow([]);
  const trigger='（交接铃响起。）';
  const scene=JSON.stringify({...plan,cast:['秦禾'],present:['秦禾','方理']});
  const report=JSON.stringify({text:'你可以过来了。',evidence:'交接铃响起'});
  const act=(n,text=trigger)=>play(n,text,[scene,'对白｜好。',report]);
  assert.equal((await act(2)).sent.length,2);
  assert.equal((await box()).length,2);
  const disabled=pos(),key=instance.db.recall(disabled.branch,actor,'交接铃').find(r=>r.key.startsWith('outbox-')).key;
  const v=await api('editMemory',{rev:disabled.rev,actor,key,text:'等交接铃响起，我会告诉你。'});
  assert.deepEqual(v.contacts,[]);
  await allow(null);
  const retry=await api('retry',{rev:pos().rev,messageId:'a2'});
  assert.equal((await act(3,retry.prompt)).sent.length,2);
  assert.deepEqual((await api('panel')).contacts,[]);
  await api('rollback',{rev:pos().rev,messageId:'a3'});
  assert.deepEqual((await api('panel')).contacts,[]);
  await api('choosePath',{rev:pos().rev,branch:before.branch});
  assert.deepEqual((await api('panel')).contacts,[actor]);
  assert.equal((await act(4)).sent.length,3);
  const renamed=await api('editSetting',{...pos(),type:'role',actor,name:'方站长',text:'站长'});
  assert.deepEqual(renamed.contacts,[actor]);
  assert.equal((await play(5,'【私信·方站长】在吗？',['{}'])).sent.length,1);
  const removed=await api('editSetting',{...pos(),type:'role',actor,remove:true});
  assert.deepEqual(removed.contacts,[]);
  await api('role',{rev:pos().rev,name:'徐站长',text:'新角色'});
  await assert.rejects(play(6,'【私信·徐站长】新信。',[]),/手动联系人/);
  await api('choosePath',{rev:pos().rev,branch:disabled.branch});
  assert.deepEqual((await api('panel')).contacts,[]);
  assert.equal((await box()).length,2);
});

test('手动联系人变更不拦截已经寄出的信，回信须重新核对当前名单',async t=>{
  const {api,pos,play,box,facts}=await postOffice(t,{channel:'书信'});
  await play(1,'【私信·齐筝】封存青衣。',[]);
  assert.equal((await box())[0].status,'在途');
  await api('setContacts',{...pos(),contacts:[]});
  const {sent}=await play(2,'（推开大门）',[JSON.stringify({...plan,cast:[]})]);
  assert.equal(sent.length,1);
  assert.match(facts(2),/封存青衣/);
  assert.equal((await box())[0].status,'已读');
  assert.equal((await box()).length,1);
});

test('书信途中切换扮演身份，保留原信和已发回信，不向新身份回信或写入记忆',async t=>{
  const {api,pos,play,box,facts}=await postOffice(t,{channel:'书信'});
  const change=player=>api('configure',{partial:true,player});
  const scene=JSON.stringify({...plan,cast:[]}),answer=written('赤壁已收到。');
  await play(1,'【私信·方理】代号赤壁。',[]);
  await change('role-2');
  assert.equal((await play(2,'继续。',[scene,answer])).sent.length,1);
  assert.match(facts(1),/代号赤壁/);
  assert.equal((await box())[0].status,'已读');
  assert.equal((await box(true)).length,1);
  await api('rollback',{rev:pos().rev,messageId:'a2'});
  await change('role-3');
  const {sent}=await play(3,'继续。',[scene,answer]);
  assert.equal(requestData(sent.at(-1)).peer,'白简');
  const [reply]=await box(true);
  await change('role-2');
  await play(4,'继续。',[scene]);
  await api('openMail',{...pos(),id:reply.id});
  assert.equal((await box())[0].text,'赤壁已收到。');
  assert.match(facts(3),/赤壁已收到/);
  assert.doesNotMatch(facts(2),/赤壁/);
  const source=await api('mailSource',{...pos(),id:reply.id,perspective:'director'});
  assert.equal(source.rows[0].text,'代号赤壁。');
});

test('通讯追溯不能将两个不同玩家身份的信件关联为原信和回信',async t=>{
  const {api,instance,pos,play,box}=await postOffice(t,{channel:'书信'});
  await play(1,'【私信·方理】代号赤壁。',[]);
  const [original]=await box();
  const id='wrong-player';
  const body=JSON.stringify({id,from:'role-1',to:'@player',player:'role-2',replyTo:original.id,reply:true,text:'收到。'});
  instance.db.recordRound(pos(),[{source:'director',events:[{owner:'@director',kind:'plan',key:'mail-'+id,body}]}],()=>{});
  const source=await api('mailSource',{...pos(),id,perspective:'director'});
  assert.deepEqual(source.rows,[]);
});

test('导演可核对与停止跟进，切回原分支会恢复，删改个人依据不伪造新的来由',async t=>{
  const {api,instance,pos,play,box}=await postOffice(t);
  const actor='role-1',perspective='director';
  const pending=async()=>(await api('commitments',{...pos(),actor,perspective})).items;
  const sources=async id=>(await api('mailSource',{...pos(),id,perspective})).rows;
  await play(1,'【私信·方理】请联系我。',[written('等交接铃响起，我会通知你。')]);
  const [reply]=await box();
  assert.equal(reply.text,undefined);
  await assert.rejects(api('mailSource',{...pos(),id:reply.id}),/导演视角/);
  assert.deepEqual((await sources(reply.id)).map(r=>r.text),['请联系我。']);
  assert.equal((await box())[0].text,undefined);
  await api('openMail',{...pos(),id:reply.id});
  const original=pos();
  await assert.rejects(api('commitments',{...pos(),actor}),/私人记忆/);
  const [{key,peer}]=await pending();
  assert.equal(peer,'白简');
  await assert.rejects(api('dismissCommitment',{...pos(),actor:'role-0',key}),/待办/);
  await api('dismissCommitment',{...pos(),actor,key});
  const dismissed=pos();
  assert.notEqual(dismissed.branch,original.branch);
  assert.deepEqual(await pending(),[]);
  assert.ok(instance.db.recall(dismissed.branch,actor,'交接铃').some(r=>r.key===key));
  await api('editMemory',{...pos(),actor,key,text:'等闭馆铃响起，我会通知你。'});
  assert.match((await pending())[0].body,/闭馆/);
  await api('choosePath',{rev:pos().rev,branch:original.branch});
  assert.equal((await pending())[0].key,key);
  const scene=JSON.stringify({...plan,cast:['秦禾'],present:['秦禾','方理']});
  await play(2,'（交接铃响起。）',[scene,'对白｜好。',JSON.stringify({text:'来吧。',evidence:'交接铃响起'})]);
  const [report]=await box();
  assert.ok(report.id!==reply.id&&!('text' in report));
  assert.doesNotMatch(JSON.stringify(await box()),/pledgeHash|witness|replyTo/);
  assert.deepEqual(await pending(),[]);
  const rows=await sources(report.id);
  assert.equal(rows.length,2);
  assert.match(rows[0].text,/我会通知你/);
  assert.match(rows[1].text,/交接铃响起/);
  const witness=instance.db.recall(pos().branch,actor,'交接铃').find(r=>r.kind==='action');
  await api('deleteMemory',{...pos(),actor,key:witness.key});
  assert.match((await sources(report.id))[1].text,/无法核对/);
  await api('deleteMemory',{...pos(),actor,key:'outbox-'+report.id});
  assert.deepEqual(await pending(),[]);
  await api('choosePath',{rev:pos().rev,branch:dismissed.branch});
  await assert.rejects(sources(report.id),/本分支/);
});

test('玩家换身份后，同一角色的同文约定可各自保留和取消',async t=>{
  const {api,init,pos,play,instance}=await postOffice(t);
  const open=()=>instance.db.commitments(pos().branch,'role-1').map(r=>r.player);
  const ask=n=>play(n,'【私信·方理】请联系我。',[written('等交接铃响起，我会通知你。')]);
  await ask(1);
  await api('configure',{...init.config,player:'role-2'});
  await play(2,'不用再通知我了。',[JSON.stringify({...plan,cast:['秦禾'],present:['秦禾','方理']}),'对白｜好的。']);
  assert.deepEqual(open(),['role-3']);
  await ask(3);
  assert.deepEqual(open(),['role-3','role-2']);
  await play(4,'【私信·方理】不用再通知我了。',['{}']);
  assert.deepEqual(open(),['role-3']);
  await api('configure',init.config);
  await play(5,'【私信·方理】不用再通知我了。',['{}']);
  assert.deepEqual(open(),[]);
});

test('当面取消仅解除本人的约定，切换身份后交付同物不结清原私信',async t=>{
  const {api,init,pos,play,instance}=await postOffice(t);
  const open=()=>instance.db.commitments(pos().branch,'role-0');
  const promise='等闭馆通知到了，我答应把金钥匙交给你。';
  const scene=JSON.stringify({...plan,cast:['秦禾'],present:['秦禾']});
  const act=async(n,text,say='对白｜知道了。')=>requestData((await play(n,text,[scene,say])).sent[1]);
  await act(1,'能帮我保管吗？','对白｜'+promise);
  assert.equal(open()[0].peer,'@player');
  await act(2,'金钥匙的约定取消了。');
  assert.deepEqual(open(),[]);
  const after=await act(3,'（广播响起，影院收到闭馆通知。）');
  assert.doesNotMatch(after.deliveryHints,/亲历的变化/);
  await play(4,'【私信·秦禾】请把金钥匙交给我。',[written(promise)]);
  assert.equal(open()[0].player,'role-3');
  await api('configure',{...init.config,player:'role-2'});
  const cue=await act(5,'我需要金钥匙。','动作｜我把金钥匙交给你。');
  assert.doesNotMatch(cue.facts,/约定待核对/);
  assert.equal(open()[0].player,'role-3');
  await api('configure',init.config);
  await act(6,'我需要金钥匙。','动作｜我把金钥匙交给你。');
  assert.deepEqual(open(),[]);
  await api('rollback',{rev:pos().rev,messageId:'a6'});
  assert.equal(open()[0].player,'role-3');
});
