import {randomUUID} from 'node:crypto';

import {name as preset} from './identity.mjs';
const belongs=(header,parent)=>header?.origin==='subagent'&&header.parentSession===parent.id&&header.agentPreset===preset;
const authority=agent=>({kind:'ancestor',agent});

// Read only DSH-attributed system blocks in this invocation. No disk access,
// inherited prompt, tools, other plugin messages or unlabelled history.
const promptNames=new Set(['dsh-purge','dsh-purge-tail','dsh-purge:post','dsh-purge-boost']);
export function withPurge(request,source,call,enabled=true){
  if(!enabled){call.purge={disabled:true};return request}
  const active=new Map();
  for(const msg of source.messages??[]){
    if(msg?.role!=='system'||msg.source?.kind!=='system-prompt')continue;
    const meta=msg.source;
    if(meta.reset||!Array.isArray(meta.sections))active.clear();
    if(!Array.isArray(meta.sections))continue;
    for(const section of meta.sections){
      if(!promptNames.has(section?.name))continue;
      const {name,state,order,contentIndex}=section;
      active.delete(name);
      if(state!=='active'||!Number.isInteger(contentIndex)||!Array.isArray(msg.content))continue;
      const block=msg.content[contentIndex];
      if(block?.type==='text'&&typeof block.text==='string'&&block.text.trim())
        active.set(name,{order:Number.isFinite(order)?order:0,text:block.text});
    }
  }
  const parts=[...active.values()].sort((a,b)=>a.order-b.order);
  const text=parts.map(s=>s.text).join('\n\n');
  // The journal / UI needs a delivery receipt, never a copy of private prompts.
  call.purge={sections:parts.length,chars:text.length};
  if(!text)return request;
  return {...request,messages:[{role:'system',content:[{type:'text',text}]},...request.messages]};
}

// DSH owns each durable child. Activations and per-call requests are short lived.
// The catalog is scoped to the direct parent (not inherited by a DSH fork).
export class ActorRuntime {
  #jobs=new Map();
  #reservations=new Set();
  constructor(ctx){
    this.ctx=ctx;
    ctx.on('subagent/start',info=>{
      const job=this.#jobs.get(info.id);
      if(job?.continuation&&info.local&&info.provider==='spawn'&&info.parentSessionId===job.parent.id)
        job.runId=info.runId;
    },{global:true});
    ctx.on('agent/inbox/claimed',({agent,message})=>{
      const job=this.#jobs.get(agent.id);
      if(job?.continuation&&message.source?.kind==='agent-message'&&message.source.senderSessionId===job.parent.id)
        job.claimId=message.id;
    },{global:true});
    // A cold sendMessage posts a settlement to the creator before subagent/end.
    // Its output already flowed through #perform. Consume just this receipt,
    // leaving every user message and other agent notification in the queue.
    ctx.on('agent/inbox/inserted',({agent,message})=>{
      if(message.source?.kind!=='subagent-settled')return;
      const job=this.#jobs.get(message.source.senderSessionId);
      if(job?.runId&&job.parent===agent&&!job.ended)agent.inbox.remove(message.id);
    },{global:true,prepend:true});
    ctx.on('subagent/end',info=>{
      const job=this.#jobs.get(info.id);
      if(!job?.runId||job.runId!==info.runId||info.parentSessionId!==job.parent.id)return;
      job.ended=true;
      job.continuation.resolve(info);
    },{global:true});
  }
  available(){
    const service=this.ctx.get('subagents');
    const spawn=service?.getProvider?.('spawn');
    return !!(service?.startActivation&&service.sendMessage&&service.interrupt&&
      this.ctx.get('sessionProjections')?.getProjections&&this.ctx.get('sessionPersistence')?.stat&&
      this.ctx.get('sessionQuery')&&spawn?.continuable&&spawn.inheritsParentContext===false);
  }
  bind(session,model,root,labels={}){
    if(!this.available())return model;
    const parent=this.ctx.get('agents')?.get(session.id);
    if(!parent||parent.session!==session||!parent.inbox?.remove)return model;
    return {
      adapterStream:req=>model.adapterStream(req),
      actorStream:(req,call,purge)=>this.#start(parent,req,call,root,purge,labels[call.name]||call.name)
    };
  }
  intercept(model,options){
    const job=this.#jobs.get(options.sessionId);
    if(!job||options.purpose)return;
    return this.#perform(model,options,job);
  }
  async *#perform(model,options,job){
    // Admission can finish after the child's first synchronous inbox claim.
    if(job.continuation)await job.admitted.promise;
    const child=this.ctx.get('agents')?.get(options.sessionId);
    if(job.claimed||!belongs(child?.session.header,job.parent)||
        job.continuation&&(!job.messageId||job.messageId!==job.claimId))
      throw Error('角色子会话与调度记录不一致');
    job.claimed=true;
    const signal=AbortSignal.any([options.signal,job.signal].filter(Boolean));
    signal.throwIfAborted();
    // Never concatenate the child's DSH transcript. The request is reconstructed
    // from the selected branch, effective memories and this actor's witnesses.
    const request=withPurge({...job.request,signal},options,job.call,job.purge);
    for await(const part of model.adapterStream(request)){
      signal.throwIfAborted();
      if(part.type.startsWith('tool-')||part.type==='block-start'&&part.block?.type==='tool-call')
        throw Error('角色子会话不执行工具');
      job.emit(part);
      yield part;
    }
  }
  async #lookup(parent,prefix,label,signal){
    const projections=this.ctx.get('sessionProjections');
    const snapshot=projections.getProjections(parent.session,['subagentCatalog']);
    const list=snapshot?.values?.subagentCatalog;
    if(snapshot?.error||!Array.isArray(list))throw Error('无法读取角色派遣目录');
    // Names are unique within an opening, including a guest re-introduced by
    // regenerating its first appearance. Only accept this story's cast namespace.
    const entry=list.findLast(e=>e.mode==='continuable'&&e.label===label&&
      e.name===prefix+e.id.slice(0,8));
    if(!entry)return;
    const stored=await this.ctx.get('sessionPersistence').stat(entry.id,{signal});
    signal.throwIfAborted();
    if(this.#jobs.has(entry.id)||this.ctx.get('agents').get(entry.id))throw Error('角色子会话正在使用');
    if(!stored)return; // Removed by the user. Never replace on a read error.
    if(!belongs(stored.header,parent)||stored.header.id!==entry.id)throw Error('角色子会话来源不符');
    return {id:entry.id,name:entry.name,header:stored.header};
  }
  async #resume(service,entry,job,prompt){
    const {parent,request,signal}=job;
    const {provider,model,reasoningEffort}=request;
    const route=this.ctx.get('sessionProjections').getProjectionsFromCache?.(entry.header,['modelSelection'])?.values?.modelSelection?.next;
    if(service.selectModel&&(!route||route.provider!==provider||route.model!==model||route.reasoningEffort!==reasoningEffort)){
      await service.selectModel(entry.id,{provider,model,reasoningEffort},authority(parent),signal);
    }
    signal.throwIfAborted();
    job.continuation=Promise.withResolvers();
    job.admitted=Promise.withResolvers();
    try{
      job.messageId=await service.sendMessage(parent,entry.id,prompt,{signal});
    }finally{
      job.admitted.resolve();
    }
    return {name:entry.name,result:job.continuation.promise,dispose:async()=>{
      if(job.ended)return;
      const agent=this.ctx.get('agents')?.get(entry.id);
      if(agent&&job.messageId&&!job.claimed)agent.inbox.remove(job.messageId);
      service.interrupt(entry.id,authority(parent));
      await job.continuation.promise;
    }};
  }
  async *#start(parent,request,call,root,purge,original){
    const service=this.ctx.get('subagents');
    const controller=new AbortController();
    const signal=AbortSignal.any([request.signal,controller.signal].filter(Boolean));
    signal.throwIfAborted();
    const slot=JSON.stringify([parent.id,root,original]);
    if(this.#reservations.has(slot))throw Error('该角色正在接话，请稍后重试');
    this.#reservations.add(slot);
    const frames=[];
    let wake=Promise.withResolvers(),closed=false,failure,receipt,childId;
    const emit=part=>{frames.push(part);wake.resolve()};
    const job={parent,request,signal,emit,claimed:false,call,purge};
    const abort=()=>wake.resolve();
    signal.addEventListener('abort',abort,{once:true});
    try{
      const prefix='cast-'+root.slice(0,12)+'-';
      const entry=await this.#lookup(parent,prefix,original,signal);
      signal.throwIfAborted();
      childId=entry?.id??randomUUID();
      this.#jobs.set(childId,job);
      call.childId=childId;
      call.reused=!!entry;
      const {model,provider,reasoningEffort,maxTokens,temperature}=request;
      const prompt=[{type:'text',text:'本次扮演「'+call.name+'」。本轮的可见资料和角色要求由故事模式单独提供。'}];
      receipt=entry?await this.#resume(service,entry,job,prompt):await service.startActivation({
        parent,childId,provider:'spawn',delivery:'caller',signal,
        name:prefix+childId.slice(0,8),label:original,
        agentPreset:preset,maxDepth:service.resolveMaxDepth(),
        agentOptions:{provider,model,reasoningEffort,maxTokens,temperature},prompt
      });
      call.agentName=receipt.name;
      receipt.result.then(result=>{
        if(result.stopReason!=='completed'||!job.claimed)failure=Error('角色子会话没有完成，本轮未写入。');
        closed=true;wake.resolve();
      },e=>{failure=e;closed=true;wake.resolve()});
      for(;;){
        signal.throwIfAborted();
        if(frames.length){yield frames.shift();continue}
        if(closed)break;
        await wake.promise;
        wake=Promise.withResolvers();
      }
      if(failure)throw failure;
    }catch(error){
      if(request.signal?.aborted)request.signal.throwIfAborted();
      const code=/^[A-Z_]{2,60}$/.test(error.code)?'（'+error.code+'）':'';
      throw Error('角色「'+call.name+'」的 DSH 子智能体未完成'+code+'，本轮未写入。请重试或在会话设置关闭原生子智能体。',{cause:error});
    }finally{
      signal.removeEventListener('abort',abort);
      controller.abort();
      try{await receipt?.dispose()}finally{
        if(this.#jobs.get(childId)===job)this.#jobs.delete(childId);
        this.#reservations.delete(slot);
      }
    }
  }
}
