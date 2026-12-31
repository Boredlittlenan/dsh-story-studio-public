import React,{useLayoutEffect,useRef,useState} from 'react';
import {Btn,Icon} from './icon.jsx';
import {moodTones} from '../script.mjs';

// rc.5 groups each native turn under one flow. Leave process events, streaming,
// the composer and other conversations to DSH. Removing the projection restores the original.
let serial=0;
export function Projection({hidden,script}){
  const ref=useRef();
  useLayoutEffect(()=>{
    const el=ref.current,flow=el?.closest('[data-slot="conversation.chat.flow"]');
    const turn=el?.closest('[data-chat-turn]')?.dataset.chatTurn;
    if(!flow||!/^\d+$/.test(turn)||!hidden&&!script)return;
    const tag=flow.dataset.slScope||('flow-'+(++serial));flow.dataset.slScope=tag;
    const root='[data-sl-scope="'+tag+'"] [data-chat-turn="'+turn+'"]';
    const style=document.createElement('style');
    style.textContent=(hidden?root:root+'[data-chat-flow-kind="assistant-step"]:not([data-chat-group-part="process"]):not([data-chat-group-part="reasoning"])')+'{display:none!important}';
    document.head.appendChild(style);
    return ()=>style.remove();
  },[hidden,script]);
  return <span hidden ref={ref}/>;
}
export const shade=name=>Array.from(name).reduce((v,x)=>(v*7+x.codePointAt(0))%8,2)%8;
function Face({part,photos,play,onOpen}){
  const [playing,set]=useState(false),[error,warn]=useState('');
  const f=part.name||'旁白',color=shade(f);
  return <div className="sl-speech" data-shade={color}>
    <div className="sl-speaker">
      <button className="sl-character" title={'查看'+f+'的资料'} aria-label={'查看'+f+'的资料'} onClick={()=>onOpen(part.actor)}>
        {photos?.[part.actor]?<img alt="" src={photos[part.actor]}/>:Array.from(f)[0]}
      </button>
      {play&&<Btn cls="sl-audio" i={playing?'stop':'play'} label={playing?'停止朗读':'朗读这句'} onClick={async()=>{
        warn('');if(playing){play(null);set(false);return}
        set(true);try{await play(part)}catch(e){warn(e.message)}finally{set(false)}
      }}/>}
    </div>
    <div className="sl-spoken"><div className="sl-byline"><strong>{f}</strong>
      {part.mood&&<span className="sl-emotion" data-tone={moodTones[part.mood]}>{part.mood}</span>}
    </div><p>{part.text}</p>{error&&<small role="alert">{error}</small>}</div>
  </div>;
}
function Letter({part:p,readMail,replyMail}){
  const [error,warn]=useState(''),[busy,wait]=useState(false);
  async function use(fn){
    wait(true);warn('');
    try{await fn(p)}catch(e){warn(e.message)}finally{wait(false)}
  }
  if(p.outgoing)return <small className="sl-mail-sent"><Icon size={15} i="lock"/>{p.channel} · 仅发给 {p.name} · {p.status}</small>;
  return <div className="sl-mail-in" data-unread={!p.text}>
    <div><Icon i={p.channel==='手机'?'phone':'letter'}/><strong>{p.name}</strong><small>{p.channel} · 私信</small>
      {p.text?<Btn i="send" label={'私信回复'+p.name} disabled={busy} onClick={()=>use(replyMail)}/>:
        <Btn i="letter" label={'查看'+p.name+'的私信'} disabled={busy} onClick={()=>use(readMail)}>查看</Btn>}</div>
    {p.text&&<p>{p.text}</p>}{error&&<small role="alert">{error}</small>}
  </div>;
}
export function Cast({info,photos,play,onOpen,readMail,replyMail}){
  if(!info?.active)return null;
  if(info.hidden)return <Projection hidden/>;
  const parts=info.parts.filter(p=>!['input','direction'].includes(p.type));
  if(!parts.length)return null;
  let last;
  return <div className="sl-script">
    <Projection script/>
    {parts.map((p,i)=>{
      const key=p.n+'-'+p.i,show=p.name!==last;last=p.name;
      if(p.type==='message')return <Letter key={p.id} part={p} {...{readMail,replyMail}}/>;
      if(p.type==='dialogue')return <Face key={key} part={p} photos={photos} play={play} onOpen={onOpen}/>;
      if(p.type==='thought')return <div className="sl-thoughts" key={key}><div><Icon i="eye" size={14}/><strong>{p.name}</strong>{p.text}</div></div>;
      if(p.type==='scene')return <p className="sl-location" key={key}><Icon i="scene" size={16}/>{p.text}</p>;
      return <p key={key} className="sl-move">{show&&p.name&&!p.text.startsWith(p.name)&&<b>{p.name}</b>}{p.text}</p>
    })}
  </div>
}
export function Pager({info,change,busy}){
  const {index,options}=info;
  if(!(options?.length>1))return null;
  return <span className="sl-pager"><Btn i="left" label="上一个版本" disabled={busy||index===0} onClick={()=>change(options[index-1])}/><span>{index+1} / {options.length}</span><Btn i="right" label="下一个版本" disabled={busy||index===options.length-1} onClick={()=>change(options[index+1])}/></span>;
}
