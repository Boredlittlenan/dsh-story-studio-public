// Subscribe to new native turns, not message components (which virtualize and remount).
export function watchTurns(source,{start,finish,preset}){
  let waiting=false,last=-1;
  return source.subscribe(()=>{
    const {change}=source.getSnapshot();
    if(change.kind==='replace'){
      waiting=false;
      for(const {event:e} of change.entries)if(Number.isSafeInteger(e?.seq))last=Math.max(last,e.seq);
    }
    if(change.kind!=='append')return;
    for(const {event:e} of change.entries){
      if(!e||!Number.isSafeInteger(e.seq)||e.seq<=last)continue;
      last=e.seq;
      if(e.type==='agent-preset/selected')preset();
      if(e.type==='turn/start'){waiting=start();continue}
      if(e.type==='turn/end'){
        const armed=waiting;
        waiting=false;
        finish(e.seq,armed);
      }
    }
  });
}

export function selectLines(parts,kind){
  return parts.filter(p=>kind==='user'?['input','direction'].includes(p.type):
    kind==='dialogue'?p.type==='dialogue':['dialogue','scene','action'].includes(p.type));
}
export function voiceKey(part){
  if(part.type==='action'||part.type==='scene')return '@narrator';
  if(part.type==='direction')return '@director';
  return part.actor||'@player';
}

// Every manual play, version change or new turn invalidates pending requests too.
export function createReader({api,makeAudio=()=>new Audio(),notify=()=>{}}){
  let job,tag,release;
  const stop=id=>{
    if(!job||id&&job.id!==id)return;
    const previous=job;
    job=null;
    release?.();
    tag?.pause();
    notify(previous.id);
  };
  async function output(audio,current){
    if(job!==current)return;
    tag??=makeAudio();
    tag.src='data:audio/mpeg;base64,'+audio;
    await new Promise((resolve,reject)=>{
      function end(err){
        if(release!==finish)return;
        release=tag.onended=tag.onpause=tag.onerror=null;
        err?reject(err):resolve();
      }
      const finish=()=>end();
      release=tag.onended=finish;
      tag.onpause=()=>{if(tag.paused)finish()};
      tag.onerror=()=>end(Error('音频播放失败'));
      Promise.resolve().then(()=>job===current&&tag.play()).catch(err=>end(
        err.name==='NotAllowedError'?Error('浏览器限制自动播放，请先点一次消息旁的朗读按钮'):err));
    });
  }
  const play=async(id,{messageId,part,rev,kind='reply',seq,preview}={})=>{
    stop();
    const current=job={id,messageId,auto:seq!==undefined,preview};
    notify(id);
    try{
      if(preview){
        const {audio}=await api(id,'previewVoice',{voice:preview});
        await output(audio,current);
        return;
      }
      if(current.auto){
        const result=await api(id,'finished',{seq});
        if(job!==current||!result.ready)return;
        rev=result.rev;
        messageId=current.messageId=result.messageId;
        notify(id);
      }
      const [panel,detail]=await Promise.all([api(id,'panel'),part?null:api(id,'extra',{messageId})]);
      if(job!==current||rev!==panel.rev||!panel.speech||!panel.config.active)return;
      if(!part&&(!detail?.active||detail.hidden||detail.rev!==rev))return;
      for(const item of selectLines(part?[part]:detail.parts,kind)){
        const who=voiceKey(item);
        const {audio}=await api(id,'speak',{n:item.n,part:item.i,voice:panel.config.voices[who]||panel.defaults[who],rev});
        await output(audio,current);
        if(job!==current)return;
      }
    }catch(err){if(job===current)throw err}
    finally{if(job===current)stop()}
  };
  return {play,stop,current:()=>job};
}
