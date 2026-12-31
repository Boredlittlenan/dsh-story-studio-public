import React,{useEffect,useRef,useState} from 'react';
import {Btn,Icon} from './icon.jsx';
import {Seal} from './illustration.jsx';

function Face({id,name,faces}){
  return faces?.[id]?<img alt="" src={faces[id]}/>:<Seal name={name}/>;
}

export function Viewpoints({data,read,roster,Pick,configure,memory,calls,busy}){
  const [director,change]=useState(false),[only,filter]=useState(false);
  const [result,show]=useState(),[pending,set]=useState(false),[error,fail]=useState(false);
  const seq=useRef(0);
  const enabled=data.config.offstage!==false;
  const key=data.branch+':'+data.rev+':'+director,ready=result?.key===key;
  const rows=ready?result.rows:[];
  const visible=only&&director?rows.filter(r=>r.away):rows;
  async function fetchPage(before){
    const token=++seq.current;
    set(true);fail(false);
    try{
      const next=await read('viewpoints',{perspective:director?'director':'player',before});
      if(token!==seq.current)return;
      if(!next||data.rev!==next.rev){fail(true);return}
      show({...next,key,rows:before?[...rows,...next.rows]:next.rows});
    }catch{if(token===seq.current)fail(true)}
    finally{if(token===seq.current)set(false)}
  }
  useEffect(()=>{fetchPage();return ()=>{++seq.current}},[key]);
  const target=ready?result.lens||'':'';
  async function choose(actor){
    const token=++seq.current;set(true);
    try{
      const ok=await read('lens',{actor});
      if(token===seq.current&&ok)show({...result,lens:actor});
    }catch{if(token===seq.current)fail(true)}
    finally{if(token===seq.current)set(false)}
  }
  return <div className="sl-perspectives">
    <div className="sl-sight">
      <div className="sl-row">
        <div className="sl-view-switch" role="group" aria-label="故事视角">
          <button aria-pressed={!director} onClick={()=>change(false)}><Icon i="eye"/>玩家视角</button>
          <button aria-pressed={director} onClick={()=>{if(!director&&window.confirm('导演视角会显示玩家尚未知晓的内容。进入查看吗？'))change(true)}}><Icon i="scene"/>导演视角</button>
        </div>
        <div className="sl-space"/>
        <Btn i="reload" label="刷新视角" disabled={pending} onClick={()=>fetchPage()}/>
      </div>
      {!director?<small>仅显示这条分支的现场片段。切到导演视角可看其他人正在做什么。</small>:
        <>
          <div className="sl-row sl-lens">
            <button type="button" className="sl-choice" role="switch" aria-label="场外剧情" aria-checked={enabled} disabled={busy||data.busy} onClick={()=>configure({offstage:!enabled})}>场外剧情<span/></button>
            <button type="button" className="sl-only" aria-pressed={only} onClick={()=>filter(!only)}><Icon i={only?'check':'list'} size={15}/>只看场外</button>
          </div>
          {enabled&&<div className="sl-row sl-track"><span>下轮跟拍</span><Pick label="下轮跟拍" value={target} disabled={pending||!ready||data.busy||!data.config.active}
            items={[[ '', '导演按需安排' ],...roster.filter(([id])=>id!==data.config.player)]} onChange={choose}/></div>}
          <small>{!enabled?'已暂停生成，原有经历保留。':target?'仅本分支下一轮有效。角色到场或没有新进展时不另记一幕。':'每轮至多增加一次模型调用。场外经历只有本人记得，回到现场不等于已经说出口。'}</small>
        </>}
    </div>
    {visible.map(({n,scene,speakers,round,messageId,away})=><article key={n} className="sl-cut" data-pair={!!away&&!only}>
      <div className="sl-row sl-cut-label"><i/>{round?'第 '+round+' 轮':'记录 '+n}<div className="sl-space"/>{messageId&&director&&<Btn i="inspect" label="查看本轮调用" onClick={()=>calls(messageId)}/>}</div>
      <div className="sl-takes">
        {(!director||!only)&&<section className="sl-here">
          <div className="sl-row sl-take-title"><Icon i="eye" size={16}/>现场</div>
          <p>{scene}</p>
          {speakers.map(p=><div className="sl-quote" key={p.actor}><Face id={p.actor} name={p.name} faces={data.faces}/><div><strong>{p.name}</strong><span>{p.type==='action'?'（'+p.text+'）':p.text}</span></div></div>)}
        </section>}
        {director&&away&&<section className="sl-there">
          <div className="sl-row sl-take-title"><Icon i="moon" size={16}/>同一时间 · 场外</div>
          <div className="sl-row sl-away-head"><Face id={away.actor} name={away.name} faces={data.faces}/><strong>{away.name}</strong><div className="sl-space"/><Btn label="查看这位角色的场外记忆" i="motion" onClick={()=>memory(away.actor)}/></div>
          <p>{away.text}</p>
          <small><Icon i={away.returned?'person':away.meet?'threads':'lock'} size={15}/>{away.returned?'后来已登场':away.meet?'想约见玩家':'仅本人知情'}</small>
        </section>}
      </div>
    </article>)}
    {!visible.length&&!pending&&!error&&<div className="sl-view-empty"><Icon i="scene" size={26}/>{rows.length?'已加载的片段中没有场外行动':'下一轮完成后，这里会出现故事片段'}</div>}
    {error?<button onClick={()=>fetchPage()}>重新读取</button>:pending?<small role="status">正在读取…</small>:ready&&result.more?<button className="sl-older" onClick={()=>fetchPage(rows.at(-1).n)}>查看更早的片段</button>:null}
  </div>;
}
