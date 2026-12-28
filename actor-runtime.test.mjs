import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActorRuntime} from './actor-runtime.mjs';

function fixture(run){
  const id='root',session={id,header:{cwd:'/test'}},parent={id,session};
  const agents=new Map([[id,parent]]);
  const starts=[],disposed=[],frames=[];
  const services={agents,subagents:{
    getProvider:n=>n==='spawn'?{continuable:true,inheritsParentContext:false}:undefined,
    resolveMaxDepth:()=>2,
    async startActivation(spec){
      const {childId}=spec;
      starts.push(spec);
      agents.set(childId,{session:{header:{origin:'subagent',parentSession:id}}});
      const result=run(spec,bridge,frames);
      return {name:spec.name,result,async dispose(){disposed.push(childId);agents.delete(childId)}};
    }
  }};
  const bridge=new ActorRuntime({get:key=>services[key]});
  const model={adapterStream:()=>assert.fail('must not retry against the parent')};
  const engine=bridge.bind(session,model);
  return {bridge,engine,starts,disposed,frames,services,model,session};
}
const props={provider:'test',model:'model-a',temperature:0.67,messages:[{role:'user',content:[{type:'text',text:'本轮受限视角'}]}]};
test('原生派遣每次开启独立子会话，只让指定子会话执行一次，流式帧与用量保留',async()=>{
  let n=0;
  const {bridge,engine,starts,disposed,frames}=fixture(async(spec,runtime,out)=>{
    const model={async *adapterStream(request){
      n++;
      assert.deepEqual(request.messages,props.messages);
      assert.equal(request.temperature,props.temperature);
      assert.equal(request.tools,undefined);
      yield {type:'text-delta',text:'动作｜转身。'};
      yield {type:'usage',usage:{inputTokens:50,outputTokens:4}};
      yield {type:'finish',reason:{kind:'stop'}};
    }};
    const options={sessionId:spec.childId,tools:[{name:'unused'}],messages:[{role:'system',content:'other history'}]};
    assert.equal(runtime.intercept(model,{...options,purpose:'title'}),undefined);
    for await(const chunk of runtime.intercept(model,options))out.push(chunk);
    await assert.rejects(Array.fromAsync(runtime.intercept(model,options)),/调度记录/);
    return {stopReason:'completed'};
  });
  for(let i=0;i<2;i++){
    const call={name:'方理'};
    const streamed=await Array.fromAsync(engine.actorStream(props,call));
    assert.deepEqual(streamed,frames.slice(i*3));
    const spec=starts[i];
    assert.equal(spec.parent.id,'root');
    assert.equal(spec.provider,'spawn');
    assert.equal(spec.delivery,'caller');
    assert.equal(spec.agentPreset,'dsh-story-lab');
    assert.equal(call.childId,spec.childId);
    assert.equal(spec.label,call.name);
    assert.equal(spec.agentOptions.model,props.model);
    assert.equal(spec.agentOptions.temperature,props.temperature);
    assert.doesNotMatch(JSON.stringify(spec.prompt),/本轮受限视角/);
    assert.equal(bridge.intercept({}, {sessionId:spec.childId}),undefined);
  }
  assert.equal(n,2);
  assert.equal(new Set(disposed).size,2);
});
test('主会话中止会取消在途演员，未完成的原生请求不能隐式重试或提交',async()=>{
  const stop=new AbortController();
  const {engine,starts,disposed}=fixture(async spec=>{
    setImmediate(()=>stop.abort());
    await new Promise(resolve=>spec.signal.addEventListener('abort',resolve,{once:true}));
    return {stopReason:'aborted'};
  });
  await assert.rejects(Array.fromAsync(engine.actorStream({...props,signal:stop.signal},{name:'秦禾'})),{name:'AbortError'});
  assert.equal(starts.length,1);assert.equal(disposed.length,1);
  const failed=fixture(async()=>({stopReason:'error'}));
  await assert.rejects(Array.fromAsync(failed.engine.actorStream(props,{name:'方理'})),/未完成/);
  assert.equal(failed.starts.length,1);assert.equal(failed.disposed.length,1);
});
test('缺少独立 spawn 后端时保留轻量模式，不允许继承父会话',()=>{
  const {bridge,model,session,services}=fixture(()=>assert.fail());
  services.subagents.getProvider=()=>({continuable:true,inheritsParentContext:true});
  assert.equal(bridge.bind(session,model),model);
  delete services.subagents;
  assert.equal(bridge.bind(session,model),model);
});
