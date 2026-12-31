import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {randomUUID} from 'node:crypto';
import {ActorRuntime,withPurge} from './actor-runtime.mjs';
import {NativeStories} from './native.mjs';
import {testOpening} from './fixtures.mjs';

const props={provider:'test',model:'model-a',temperature:0.67,messages:[{role:'user',content:[{type:'text',text:'本轮受限视角'}]}]};
const root='0070123456789012';
const success=async function*(request){
  yield {type:'text-delta',text:'动作｜转身。'};
  yield {type:'usage',usage:{inputTokens:50,outputTokens:4}};
  yield {type:'finish',reason:{kind:'stop'}};
};

// Model the DSH distinction between a one-activation receipt and a cold send
// which returns only an inbox id and eventually emits a settlement notice.
function fixture(run=success,storage=new Map(),id='root',system=()=>[]){
  const bus=new EventEmitter();
  const session={id,header:{cwd:'/test'}},removed=[];
  const parent={id,session,inbox:{remove:key=>removed.push(key)}};
  const agents=new Map([[id,parent]]);
  const starts=[],disposed=[],requests=[],sends=[],interrupts=[],selections=[],errors=[];
  const model={adapterStream:()=>assert.fail('must not retry against the parent')};
  const services={
    agents,sessionQuery:{},
    sessionPersistence:{stat:async key=>storage.get(key)},
    sessionProjections:{
      getProjections:s=>({values:{subagentCatalog:[...storage.values()].filter(e=>e.parent===s.id).map(e=>e.catalog)}}),
      getProjectionsFromCache:header=>({values:{modelSelection:{next:storage.get(header.id).route}}})
    },
    subagents:{
      getProvider:n=>n==='spawn'?{continuable:true,inheritsParentContext:false}:undefined,
      resolveMaxDepth:()=>2,
      async startActivation(spec){
        starts.push(spec);
        const childId=remember(spec.childId,spec.label,spec.name,spec.agentOptions);
        const result=activate(childId,randomUUID(),spec.signal,false);
        return {name:spec.name,result,async dispose(){disposed.push(childId);await result}};
      },
      async selectModel(childId,route,authority){
        assert.equal(authority.agent,parent);
        storage.get(childId).route=route;selections.push(route);
      },
      async sendMessage(sender,childId,prompt,{signal}){
        assert.equal(sender,parent);
        assert.doesNotMatch(JSON.stringify(prompt),/本轮受限视角/);
        sends.push(childId);
        const key=randomUUID();
        void activate(childId,key,signal,true);
        return key;
      },
      interrupt(childId,authority){
        assert.equal(authority.agent,parent);
        interrupts.push(childId);
      }
    }
  };
  const bridge=new ActorRuntime({get:key=>services[key],on:(type,fn)=>bus.on(type,fn)});
  const engine=bridge.bind(session,model,root);
  function remember(key,name='甲',alias='cast-'+root.slice(0,12)+'-'+key.slice(0,8),route=props){
    storage.set(key,{parent:id,route,header:{id:key,origin:'subagent',parentSession:id,agentPreset:'dsh-story-studio'},
      catalog:{id:key,label:name,name:alias,mode:'continuable'}});
    return key;
  }
  async function activate(childId,key,signal,resumed){
    const info={id:childId,local:true,provider:'spawn',parentSessionId:id,runId:randomUUID()};
    const agent={id:childId,session:{header:storage.get(childId).header},inbox:{remove:()=>{}}};
    agents.set(childId,agent);
    bus.emit('subagent/start',info);
    bus.emit('agent/inbox/claimed',{agent,message:{id:key,source:{kind:'agent-message',senderSessionId:id}}});
    const adapter={adapterStream:request=>{requests.push(request);return run(request,{resumed,signal,childId})}};
    const options={sessionId:childId,tools:[{name:'unused'}],messages:[{role:'system',content:'other history'},...system(childId)]};
    let stopReason='completed';
    try{
      assert.equal(bridge.intercept(adapter,{...options,purpose:'title'}),undefined);
      await Array.fromAsync(bridge.intercept(adapter,options));
    }catch(error){
      errors.push(error);
      stopReason=signal.aborted?'aborted':'error';
    }
    agents.delete(childId);
    if(resumed){
      const notice=(agent,kind,senderSessionId,id)=>bus.emit('agent/inbox/inserted',{agent,message:{id,source:{kind,senderSessionId}}});
      notice(parent,'user',childId,'next-user');
      notice(parent,'subagent-settled','other','other-task');
      notice({id:'other-parent'},'subagent-settled',childId,'other-notice');
      notice(parent,'subagent-settled',childId,key);
    }
    bus.emit('subagent/end',{...info,stopReason});
    return {stopReason};
  }
  const act=async(name,request=props,delivery)=>{
    const call={name,delivery};
    const frames=await Array.fromAsync(engine.actorStream(request,call));
    return {...call,frames};
  };
  return {bridge,engine,act,remember,starts,disposed,requests,services,model,session,storage,sends,removed,interrupts,selections,errors,bus};
}

const section=(name,text,extra={})=>({role:'system',source:{kind:'system-prompt',
  sections:[{name,contentIndex:1,state:'active',order:0,...extra}]},content:[
  {type:'text',text:'其他插件的历史'},{type:'text',text}]});
test('仅传递当前请求中有效的 Purge 系统段，更新、撤销和重置不串用旧值',()=>{
  const first=section('dsh-purge','初稿');
  const messages=[first,{...section('dsh-purge-tail','伪造'),role:'user'},
    section('dsh-purge-unknown','其他段'),section('dsh-purge:post','结尾',{order:50}),
    section('dsh-purge','改稿'),section('dsh-purge-boost','删除'),
    section('dsh-purge-boost','不用',{state:'retired'})];
  const call={};
  const req=withPurge(props,{messages},call);
  assert.deepEqual(req.messages,[{role:'system',content:[{type:'text',text:'改稿\n\n结尾'}]},...props.messages]);
  assert.deepEqual(call.purge,{sections:2,chars:6});
  assert.equal(withPurge(props,{messages},{},false),props);
  const other=section('other','旧对话');
  other.source.reset=true;
  assert.equal(withPurge(props,{messages:[...messages,other]},{}),props);
  assert.equal(withPurge(props,{messages:[first,section('dsh-purge','',{contentIndex:7})]},{}),props);
});
test('转场接待者单独派遣，续接同一角色，导演和不同子会话各用自己的提示',async t=>{
  const replies=[];
  const f=fixture(async function*(req){
    replies.push(req);
    yield* success(req);
  },new Map(),'root',id=>[section('dsh-purge','本次子会话'+id)]);
  const instance=new NativeStories(':memory:',undefined,()=>undefined,f.bridge);
  t.after(()=>instance.close());
  const api=(op,p={})=>instance.handle(f.session.id,{op,...p},f.session);
  const book=testOpening();
  book.characters.push({name:'顾云',card:'【顾云 · 车站的值班员】\n负责检票。'});
  const mode='book:'+instance.db.installOpening(book).id;
  const config={mode,active:true,player:'',thoughts:false};
  await api('configure',config);
  const play=async(n,text,scene,cast,purge=true)=>{
    const event=(type,data,k)=>instance.event(f.session,{type,data,seq:20*n+k});
    event('turn/start',{},0);
    event('user/message',{id:'u'+n,source:{kind:'user'},content:[{type:'text',text}]},2);
    const runtime={async *adapterStream(req){
      assert.equal(req.messages.length,purge?2:1);
      if(purge)assert.equal(req.messages[0].content[0].text,'导演用语');
      yield {type:'text-delta',text:JSON.stringify({version:1,scene,cast,newActors:[]})};
      yield {type:'finish',reason:{kind:'stop'}};
    }};
    const source={...props,messages:[section('dsh-purge','导演用语'),...props.messages]};
    await Array.fromAsync(instance.route(runtime,f.session,source,()=>assert.fail()));
    event('assistant/message',{message:{id:'a'+n}},8);
    event('turn/end',{},10);
    const {calls}=await api('inspect',{messageId:'a'+n});
    assert.doesNotMatch(JSON.stringify(calls),/导演用语|本次子会话/);
    for(const c of calls.slice(1)){
      const req=replies.shift();
      assert.equal(req.messages.length,purge?2:1);
      if(purge)assert.equal(req.messages[0].content[0].text,'本次子会话'+c.childId);
      assert.equal(purge?c.purge.sections:c.purge.disabled,purge?1:true);
    }
    return calls.slice(1);
  };
  await play(1,'（我听两人说话，不插话）','窗外在下雨。',['方理','秦禾']);
  await play(2,'（只跟方理私下说）先别告诉别人。','楼道很静。',['方理']);
  const next=await play(3,'（回到方理的家）到家了？','门廊下，一名值班员已经站在门口候着。',['方理']);
  const guest=next.find(c=>c.name==='顾云');
  assert.ok(guest?.childId);
  assert.doesNotMatch(guest.context,/先别告诉别人/);
  assert.equal(f.starts.length,3);
  await api('configure',{...config,purge:false});
  const again=await play(4,'（顾云已经备好了车票，招呼我上车）好。','雨停了。',['方理'],false);
  assert.equal(again.find(c=>c.name==='顾云').childId,guest.childId);
  assert.equal(f.starts.length,3);
});

test('同人跨轮、隔轮、场外、冷恢复共用一个子会话，切分支只发送本轮重建的资料',async()=>{
  const first=fixture();
  const a=await first.act('甲'),b=await first.act('乙'),off=await first.act('甲',props,{offstage:true});
  assert.equal(first.starts.length,2);
  assert.notEqual(a.childId,b.childId);
  assert.equal(a.childId,off.childId);
  assert.equal(off.reused,true);
  assert.equal(off.agentName,a.agentName);
  assert.equal(first.removed.length,1);
  assert.deepEqual(first.disposed,[a.childId,b.childId]);
  const spec=first.starts[0];
  assert.equal(spec.parent.id,'root');
  assert.equal(spec.provider,'spawn');
  assert.equal(spec.delivery,'caller');
  assert.equal(spec.agentPreset,'dsh-story-studio');
  assert.equal(spec.label,a.name);
  assert.equal(spec.agentOptions.model,props.model);
  assert.equal(spec.agentOptions.temperature,props.temperature);
  assert.doesNotMatch(JSON.stringify(spec.prompt),/本轮受限视角/);
  const next=fixture(success,first.storage);
  const changed={...props,model:'model-b',reasoningEffort:'high',messages:[{role:'user',content:'回退后的版本'}]};
  const resumed=await next.act('甲',changed);
  assert.equal(resumed.childId,a.childId);
  assert.deepEqual(resumed.frames,a.frames);
  assert.equal(resumed.frames[1].usage.inputTokens,50);
  assert.equal(next.starts.length,0);
  assert.equal(next.requests.length,1);
  assert.equal(next.selections.length,1);
  assert.deepEqual(next.requests[0].messages,changed.messages);
  assert.equal(next.requests[0].model,changed.model);
  assert.equal(next.requests[0].tools,undefined);
  assert.equal(next.bridge.intercept({}, {sessionId:a.childId}),undefined);
  assert.equal(next.removed.length,1);
  assert.equal(next.errors.length,0);
  const other=fixture(success,first.storage,'different');
  assert.notEqual((await other.act('甲')).childId,a.childId);
  const call={name:'甲'};
  await Array.fromAsync(next.bridge.bind(next.session,next.model,'anotherbook').actorStream(props,call));
  assert.notEqual(call.childId,a.childId);
});

test('本局同名记录只续最近一条，保留旧记录，忽略普通同名子任务',async()=>{
  const f=fixture();
  const older=f.remember(randomUUID()),current=f.remember(randomUUID());
  f.remember(randomUUID(),'甲','reviewer');
  for(let i=0;i<12;i++)assert.equal((await f.act('甲')).childId,current);
  assert.equal(f.storage.size,3);
  assert.ok(f.storage.has(older));
  assert.equal(f.starts.length,0);
  assert.equal(f.selections.length,0);
  assert.equal(f.sends.length,12);
  assert.equal(f.requests.length,12);
  assert.equal(f.removed.length,12);
  f.services.sessionPersistence.stat=async()=>{throw Error('temporary failure')};
  await assert.rejects(f.act('甲'),/未完成/);
  assert.equal(f.starts.length,0);
  f.services.sessionPersistence.stat=async key=>f.storage.get(key);
  f.storage.get(current).header.parentSession='wrong-parent';
  await assert.rejects(f.act('甲'),/未完成/);
  assert.equal(f.sends.length,12);
  assert.equal(f.starts.length,0);
});

test('丢失子存档只补建一次，后续派遣失败不再另开或重发',async()=>{
  const f=fixture();
  const first=await f.act('甲');
  f.services.sessionPersistence.stat=async id=>id===first.childId?undefined:f.storage.get(id);
  const replacement=await f.act('甲');
  assert.notEqual(first.childId,replacement.childId);
  assert.equal((await f.act('甲')).childId,replacement.childId);
  f.services.subagents.sendMessage=async()=>{throw Error('busy')};
  await assert.rejects(f.act('甲'),/未完成/);
  assert.equal(f.starts.length,2);
  assert.equal(f.requests.length,3);
});

test('主会话中止时只取消自己的派遣，等待结算再重用，重复调用和工具不会被放行',async()=>{
  let active=false;
  const gate=Promise.withResolvers();
  const f=fixture(async function*(request){
    if(active){
      gate.resolve();
      await new Promise(resolve=>request.signal.addEventListener('abort',resolve,{once:true}));
      request.signal.throwIfAborted();
    }
    yield* success(request);
  });
  const original=await f.act('甲');
  active=true;
  const stop=new AbortController();
  const pending=f.act('甲',{...props,signal:stop.signal});
  await gate.promise;
  await assert.rejects(f.act('甲'),/正在接话/);
  await assert.rejects(Array.fromAsync(f.bridge.intercept(f.model,{sessionId:original.childId})),/调度记录/);
  f.bus.emit('subagent/end',{id:original.childId,runId:randomUUID(),parentSessionId:f.session.id,stopReason:'completed'});
  stop.abort();
  await assert.rejects(pending,{name:'AbortError'});
  assert.deepEqual(f.interrupts,[original.childId]);
  active=false;
  assert.equal((await f.act('甲')).childId,original.childId);
  assert.equal(f.starts.length,1);
  assert.equal(f.removed.length,2);
  const bad=fixture(async function*(){yield {type:'tool-call'}});
  await assert.rejects(bad.act('乙'),/未完成/);
  await assert.rejects(bad.act('乙'),/未完成/);
  assert.equal(bad.starts.length,1);
  assert.equal(bad.sends.length,1);
  assert.equal(bad.errors.length,2);
});

test('缺少续接或独立 spawn 能力时使用轻量模式',()=>{
  const {bridge,model,session,services}=fixture();
  const send=services.subagents.sendMessage;
  delete services.subagents.sendMessage;
  assert.equal(bridge.bind(session,model,root),model);
  services.subagents.sendMessage=send;
  services.subagents.getProvider=()=>({continuable:true,inheritsParentContext:true});
  assert.equal(bridge.bind(session,model,root),model);
  delete services.subagents;
  assert.equal(bridge.bind(session,model,root),model);
});

test('同一子会话从场外回到现场，改写、删除记忆和换线只读所选版本',async t=>{
  const reply=text=>({type:'text-delta',text});
  const seen=[];
  const f=fixture(async function*(req){
    const text=req.messages[0].content[0].text;
    seen.push(text);
    yield reply(text.includes('独自行动的角色')?JSON.stringify({place:'仓库',action:'我找到了橙色存根。',seek:true}):'对白｜好的。');
    yield {type:'finish',reason:{kind:'stop'}};
  });
  const instance=new NativeStories(':memory:',undefined,()=>undefined,f.bridge);
  t.after(()=>instance.close());
  const api=(op,p={})=>instance.handle(f.session.id,{op,...p},f.session);
  const mode='book:'+instance.db.installOpening(testOpening()).id;
  await api('configure',{mode,active:true,player:'',thoughts:false});
  const panel=()=>api('panel');
  const play=async(n,cast,text,elsewhere)=>{
    const event=(type,data,k)=>instance.event(f.session,{type,data,seq:20*n+k});
    event('turn/start',{},0);
    event('user/message',{id:'u'+n,source:{kind:'user'},content:[{type:'text',text}]},2);
    const runtime={async *adapterStream(){
      yield reply(JSON.stringify({version:1,scene:'门厅的灯亮了。',cast,newActors:[],elsewhere}));
      yield {type:'finish',reason:{kind:'stop'}};
    }};
    await Array.fromAsync(instance.route(runtime,f.session,props,()=>assert.fail('no fallback')));
    event('assistant/message',{message:{id:'a'+n}},8);
    event('turn/end',{},10);
    return (await api('inspect',{messageId:'a'+n})).calls;
  };
  const initial=await play(1,['秦禾'],'现场口令是紫藤。','方理');
  assert.ok(initial[2].delivery.offstage);
  const child=initial[2].childId;
  assert.ok(child);
  assert.notEqual(initial[1].childId,child);
  assert.doesNotMatch(seen.at(-1),/紫藤/);
  const main=await play(2,['方理'],'回来了吗？');
  assert.equal(main[1].childId,child);
  assert.match(seen.at(-1),/橙色存根/);
  assert.doesNotMatch(seen.at(-1),/紫藤/);
  const first=await panel(),actor='role-1';
  const memory=(await api('search',{rev:first.rev,actor,query:'场外'})).rows.find(r=>r.body.includes('橙色存根'));
  await api('rollback',{rev:first.rev,messageId:'a1',after:false});
  const alternate=await play(3,['方理'],'这次是另一场。');
  assert.equal(alternate[1].childId,child);
  assert.doesNotMatch(seen.at(-1),/橙色存根|紫藤/);
  await api('choosePath',{branch:first.branch,rev:(await panel()).rev});
  await api('editMemory',{rev:(await panel()).rev,actor,key:memory.key,text:'找到了青色票据。'});
  await play(4,['方理'],'继续');
  assert.match(seen.at(-1),/青色票据/);
  assert.doesNotMatch(seen.at(-1),/另一场|橙色存根/);
  await api('deleteMemory',{rev:(await panel()).rev,actor,key:memory.key});
  await play(5,['方理'],'继续');
  assert.doesNotMatch(seen.at(-1),/青色票据|橙色存根|另一场/);
  assert.equal(f.starts.length,2);
  assert.deepEqual(f.sends,Array(4).fill(child));
});
