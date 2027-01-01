import {triggers} from '../scene.mjs';
import React,{useState,useEffect,useRef} from 'react';
import {Btn,Icon} from './icon.jsx';
import {Seal} from './illustration.jsx';
export {Paths} from './paths.jsx';
function Sections({text}){
  const index=text.lastIndexOf('\n');
  let data;
  try{data=JSON.parse(text.slice(index+1))}catch{return <pre>{text}</pre>}
  const names={offstage:'本人的场外经历',awayCasting:'场外调度',sceneGuide:'场景与表演节奏',actors:'候选角色',player:'玩家',input:'本轮输入',direction:'幕后指令',previousCast:'上次登场',current:'人物与称呼',lines:'近期记录',
    world:'公开世界',privateWorld:'导演笔记',directorNotes:'命中世界书',performanceNotes:'表演提示',name:'角色',facts:'个人资料与记忆',addresses:'称呼',
    changes:'变化',scene:'场景',cast:'本轮出场',visible:'此前的公开台词与动作',speaker:'玩家身份',heard:'亲耳听到',
    channel:'通讯方式',peer:'通讯对象',previousPresent:'此前在场',communications:'通讯调度',present:'现场人员',witnessed:'亲历内容',incoming:'刚收到的私信',notes:'本人适用条目',
    playerAction:'现场所见',privateCue:'本人的主观认知',blocking:'本轮调度',turnGoal:'本轮任务',exchange:'角色接话',deliveryHints:'表达提示',sceneRhythm:'近期节奏',transition:'承接上文',performAs:'本次扮演'};
  return <><details><summary>格式与扮演要求<Icon i="down"/></summary><pre>{text.slice(0,index)}</pre></details>
    {Object.entries(data).map(([key,value])=><details key={key}>
      <summary>{names[key]||key}<small>{Array.isArray(value)?value.length+' 项':''}</small><Icon i="down"/></summary>
      <pre>{typeof value==='string'?value:JSON.stringify(value,null,2)}</pre>
    </details>)}
    <details><summary>完整请求正文<Icon i="down"/></summary><pre>{text}</pre></details></>
}
function Delivery({delivery}){
  if(!delivery)return null;
  if(delivery.offstage)return <div className="sl-row"><Icon i="moon"/>场外 · {delivery.outcome||'生成中'}</div>;
  const {signals,trace}=delivery;
  const actual=trace.filter(t=>t.sent);
  const cues=signals.filter(s=>s.why.length);
  return <section className="sl-delivery">
    {delivery.mail&&<div className="sl-row"><Icon i="phone"/>私信 · {delivery.outcome||'独立通讯'}</div>}
    {cues.map((s,i)=><div key={i}>
      <div className="sl-row"><strong>{s.name||'场景'}</strong>
      {s.channels.length?s.channels.map(k=><span key={k} className="sl-signal" data-kind={k}>{triggers[k]}</span>):<span className="sl-signal">{s.reaction?'剧情反应':'暂停推进'}</span>}</div>
      <small>{s.why.join(' · ')}</small>
    </div>)}
    <details>
      <summary><Icon i="book" size={16}/>已发送的世界书条目<span className="sl-space"/><strong>{actual.length}</strong><Icon i="down"/></summary>
      {trace.map(({title,via,sent,sourceBook},i)=><div className="sl-row" key={i}><span className="sl-space">{title}{sourceBook&&<small> · 书 {sourceBook.slice(0,6)}</small>}</span><small>{sent?via:'超出预算，已跳过'}</small></div>)}
      {!trace.length&&<small>没有匹配的世界书条目</small>}
    </details>
  </section>
}
function CallStats({call}){
  const {usage:u,ms,firstMs}=call;
  if(!u)return null;
  const input=(u.inputTokens??0)+(u.cacheReadTokens??0)+(u.cacheWriteTokens??0);
  const rate=ms>0&&u.outputTokens>0?+(u.outputTokens*1000/ms).toFixed(1):null;
  const hit=input&&u.cacheReadTokens!=null?Math.min(100,100*u.cacheReadTokens/input).toFixed(1)+'%':'未返回';
  return <div className="sl-call-stats">
    <span>输入<b>{input.toLocaleString()}</b></span>
    <span>输出<b>{u.outputTokens?.toLocaleString()??'—'}</b></span>
    <span title="缓存读取量占本次总输入的比例">缓存命中<b>{hit}</b></span>
    <span title="输出 token 除以本次请求用时，包含首字等待">平均速度<b>{rate==null?'—':rate+' t/s'}</b></span>
    {firstMs!=null&&<small>首个片段 {(firstMs/1000).toFixed(2)} 秒{u.cacheReadTokens!=null?'　已读缓存 '+u.cacheReadTokens.toLocaleString()+' tokens':''}</small>}
  </div>
}
export function Inspect({data,read,messageId,Pick,request}){
  const [history,setHistory]=useState(),[turn,setTurn]=useState(messageId||''),[info,load]=useState(),[active,focus]=useState(0);
  const rounds=history?.rounds??[];
  useEffect(()=>{setTurn(messageId||'');focus(request?.index??0)},[messageId,request]);
  useEffect(()=>{
    let live=true;
    read('tree').then(tree=>{
      if(!live||!tree)return;
      setHistory(tree);
      if(turn&&!tree.rounds.some(r=>r[0]===turn))setTurn('');
    });
    return ()=>{live=false}
  },[data.rev]);
  useEffect(()=>{
    let live=true,timer;load(null);
    if(history?.rev!==data.rev)return;
    if(turn&&!rounds.some(r=>r[0]===turn)){setTurn('');return}
    async function update(){
      const v=await read('inspect',turn?{messageId:turn}:{live:true});
      if(!live)return;
      load(v||{calls:[]});
      if(!turn&&v?.busy)timer=setTimeout(update,1000);
    }
    update();
    return ()=>{live=false;clearTimeout(timer)};
  },[turn,data.rev,data.busy,history]);
  const selected=info?.calls[active]?active:0,call=info?.calls[selected];
  return <div className="sl-inspect">
    <Pick label="选择轮次" items={[[ '',info?.busy?'当前生成中':'最近一轮' ],...rounds]} value={turn} onChange={v=>{focus(0);setTurn(v)}}/>
    {!info||info.busy&&!call?<small>正在读取调用记录…</small>:!call?<div className="sl-empty"><Icon i="inspect" size={28}/>这一轮没有调用快照<small>只有升级后完成的故事轮次会记录请求。</small></div>:<>
      <div className="sl-row sl-callers">{info.calls.map((c,i)=><button key={i} aria-pressed={i===selected} onClick={()=>focus(i)}><Seal name={c.name}/>{c.delivery?.offstage?'场外 · ':c.delivery?.mail?'通讯 · ':''}{c.name}{c.ms==null&&' · 生成中'}</button>)}</div>
      <section className="sl-group"><div className="sl-row"><strong>{call.name}</strong><small>{call.model}</small><span className="sl-space"/><small>{call.ms==null?'生成中':(call.ms/1000).toFixed(1)+' 秒'}{call.tokens?' · '+call.tokens+' tokens':''}</small></div>
        {call.childId&&<small className="sl-agent" title={call.childId}>DSH 子智能体 · {call.agentName||'启动中'}{call.reused!==undefined&&call.agentName&&(call.reused?' · 续接':' · 首次')}</small>}
        <CallStats call={call}/>
        {call.purge&&<small className="sl-purge">Purge · {call.purge.disabled?'本会话已关闭':call.purge.sections?call.purge.sections+' 段 · '+call.purge.chars.toLocaleString()+' 字符':'DSH 本次未提供提示段'}</small>}
        <Delivery delivery={call.delivery}/>
        <details className="sl-reason"><summary><Icon i="thought"/><span className="sl-space">模型返回的思考</span><Icon i="down"/></summary><pre>{call.reasoning||'本次模型没有向 DSH 返回可展示的思考内容。'}</pre></details>
        <strong><Icon i="data"/>本次上下文</strong>
        <div className="sl-context" key={active+'-'+turn}><Sections text={call.context}/></div>
      </section>
      <small>请求可能包含角色私密记忆与幕后设定。模型返回的思考和命中记录只在这里查看，不会作为其他角色的记忆。</small>
    </>}
  </div>
}
export function Portrait({name,id,photo,update,scope,started}){
  const ref=useRef(),[error,warn]=useState(''),[local,setLocal]=useState(false);
  async function choose(e){
    const file=e.target.files[0];e.target.value='';
    if(!file)return;
    warn('');
    try{
      if(file.size>8*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error();
      const src=await createImageBitmap(file);
      const surface=document.createElement('canvas'),size=Math.min(src.width,src.height);
      surface.width=surface.height=144;
      surface.getContext('2d').drawImage(src,(src.width-size)/2,(src.height-size)/2,size,size,0,0,144,144);
      src.close();await update(id,surface.toDataURL('image/webp',.84),!started&&!local);
    }catch{warn('请选择不超过 8 MiB 的 PNG、JPEG 或 WebP 图片。')}
  }
  return <><button className="sl-photo" aria-label="上传角色头像" title="上传角色头像" onClick={()=>ref.current.click()}>
    {photo?<img src={photo} alt=""/>:<Seal name={name} large/>}<Icon i="edit" size={14}/></button>
    <input ref={ref} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={choose}/>
    {!started&&<Btn i={local?'user':'save'} label={local?'头像仅用于本局':'头像存到角色卡'} onClick={()=>setLocal(!local)}>{local?'仅本局':'默认头像'}</Btn>}
    {photo&&scope?.local&&<Btn i="close" label="恢复默认头像" onClick={()=>update(id,'')}/>}{!started&&scope?.inherited&&!scope.local&&<Btn i="trash" label="清除角色卡默认头像" onClick={()=>{if(window.confirm('清除这张卡的默认头像？'))update(id,'',true)}}/>}{error&&<small role="alert">{error}</small>}</>
}
