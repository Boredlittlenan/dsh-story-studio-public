import {maxBytes} from './openings.mjs';
import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {NativeStories} from './native.mjs';
import {ActorRuntime} from './actor-runtime.mjs';

import {name,route,dataFolder} from './identity.mjs';
export {name,route};
export const inject=[];

export function handler(getStage,attached){
  const respond=(obj,status=200)=>Response.json(obj,{status,headers:{'cache-control':'no-store'}});
  return async request=>{
    if(request.method!=='POST'||request.headers.get('content-type')?.split(';')[0]!=='application/json')
      return respond({error:'只接受 JSON 请求'},415);
    let p;
    try{
      const raw=await request.text();
      if(raw.length>maxBytes+4096)return respond({error:'输入过长'},413);
      p=JSON.parse(raw);
      if(raw.length>48000&&!['checkOpening','importOpening','saveWorldbook','saveTemplate'].includes(p?.op))return respond({error:'输入过长'},413);
    }catch{return respond({error:'无效请求'},400)}
    const session=typeof p?.sessionId==='string'&&p.sessionId&&attached(p.sessionId);
    if(!session||p.op==='adopt'&&(typeof p.parent!=='string'||!attached(p.parent)))
      return respond({error:'请先打开一个 DSH 本地会话'},403);
    try{return respond({value:await getStage().handle(p.sessionId,p,session,request.signal,attached)})}
    catch(e){
      const message=typeof e?.message==='string'&&/^[\u4e00-\u9fff]/.test(e.message)?e.message:
        e.name==='AbortError'?'已停止生成':
        '未保存这次改动，请检查输入、旧版本或模型状态';
      return respond({error:message},409);
    }
  };
}
export function apply(ctx){
  let stage;
  const actors=new ActorRuntime(ctx);
  const getStage=()=>{
    if(stage)return stage;
    const dir=join(resolve(process.env.DSH_HOME||join(homedir(),'.dsh')),dataFolder);
    mkdirSync(dir,{recursive:true});
    // An empty conversation can change presets after its immutable header was created.
    return stage=new NativeStories(join(dir,'stories.sqlite'),dir,
      session=>ctx.get('agentPresets')?.presetForSession(session)??session.header.agentPreset,actors);
  };
  ctx.effect(()=>()=>stage?.close(),'story-studio storage');
  ctx.on('session/event',(session,e)=>{
    if(session.header.origin==='subagent')return;
    if(['agent-preset/selected','turn/start','turn/end','user/message','assistant/message'].includes(e.type))getStage().event(session,e);
  },{global:true});
  ctx.on('llm/stream',function(options,next){
    if(!options.sessionId||options.purpose)return next();
    const acting=actors.intercept(this,options);
    if(acting)return acting;
    const session=ctx.get('sessions')?.get(options.sessionId)??ctx.get('agents')?.get(options.sessionId)?.session;
    if(!session)return next();
    return getStage().route(this,session,options,next);
  },{global:true,prepend:true});
  ctx.inject(['connection'],scope=>{
    scope.effect(()=>scope.connection.fetch.register({
      path:route,methods:['POST'],requestBody:'buffered',
      fetch:handler(getStage,id=>{
        if(scope.get('remoteAccess')?.allows({kind:'session',id})===false)return;
        return scope.get('agents')?.get(id)?.session??scope.get('sessions')?.get(id);
      })
    }),'story-studio session tools');
  });
}
