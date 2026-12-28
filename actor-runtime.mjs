import {randomUUID} from 'node:crypto';

// Only the reserved child may claim this request. Let DSH own the session,
// scheduling, transcript and lifecycle. Never forward a parent transcript,
// workspace tools or a child settlement notice into another story turn.
export class ActorRuntime {
  #jobs=new Map();
  constructor(ctx){this.ctx=ctx}
  available(){
    const service=this.ctx.get('subagents');
    const spawn=service?.getProvider?.('spawn');
    return !!(service?.startActivation&&spawn?.continuable&&spawn.inheritsParentContext===false);
  }
  bind(session,model){
    if(!this.available())return model;
    const parent=this.ctx.get('agents')?.get(session.id);
    if(!parent||parent.session!==session)return model;
    return {
      adapterStream:req=>model.adapterStream(req),
      actorStream:(req,call)=>this.#start(parent,req,call)
    };
  }
  intercept(model,options){
    const job=this.#jobs.get(options.sessionId);
    if(!job||options.purpose)return;
    return this.#perform(model,options,job);
  }
  async *#perform(model,options,job){
    const child=this.ctx.get('agents')?.get(options.sessionId);
    if(job.claimed||child?.session.header.origin!=='subagent'||child.session.header.parentSession!==job.parent)
      throw Error('角色子会话与调度记录不一致');
    job.claimed=true;
    const signal=AbortSignal.any([options.signal,job.signal].filter(Boolean));
    // The actor receives the same versioned, witness-filtered request in both
    // modes. The child model is called once. Its frames also drive the main UI.
    for await(const part of model.adapterStream({...job.request,signal})){
      signal.throwIfAborted();
      if(part.type.startsWith('tool-')||part.type==='block-start'&&part.block?.type==='tool-call')
        throw Error('角色子会话不执行工具');
      job.emit(part);
      yield part;
    }
  }
  async *#start(parent,request,call){
    const service=this.ctx.get('subagents');
    const controller=new AbortController();
    const signal=AbortSignal.any([request.signal,controller.signal].filter(Boolean));
    signal.throwIfAborted();
    const childId=randomUUID();
    const frames=[];
    let wake=Promise.withResolvers(),closed=false,failure,receipt;
    const emit=part=>{frames.push(part);wake.resolve()};
    const job={parent:parent.id,request,signal,emit,claimed:false};
    this.#jobs.set(childId,job);
    call.childId=childId;
    const abort=()=>wake.resolve();
    signal.addEventListener('abort',abort,{once:true});
    try{
      const {model,provider,reasoningEffort,maxTokens,temperature}=request;
      receipt=await service.startActivation({
        parent,childId,provider:'spawn',delivery:'caller',signal,
        name:'cast-'+childId.slice(0,10),label:call.name,
        agentPreset:'dsh-story-lab',maxDepth:service.resolveMaxDepth(),
        agentOptions:{provider,model,reasoningEffort,maxTokens,temperature},
        prompt:[{type:'text',text:'本次扮演「'+call.name+'」。本轮的可见资料和角色要求由故事模式单独提供。'}]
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
      try{await receipt?.dispose()}finally{this.#jobs.delete(childId)}
    }
  }
}
