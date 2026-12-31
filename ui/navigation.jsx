import React from 'react';
import {Icon,Btn} from './icon.jsx';
import {Seal} from './illustration.jsx';

const primary=[['start','book','本局'],['actors','people','人物'],['mail','letter','通讯'],['paths','fork','分支'],['more','list','更多']];
const people=[['actors','档案'],['network','关系'],['memory','记忆']];
const tools=[
  ['stories','book','故事库','最近游玩、整理开局与平行故事'],
  ['templates','people','角色库','独立模板、从故事提取与跨故事复用'],
  ['setup','studio','开局管理','新建故事、复制角色卡、项目与导出'],
  ['world','text','世界书','本局条目、独立书库与接收范围'],
  ['voice','voices','语音','角色声线、试听与服务连接'],
  ['inspect','inspect','调用','按轮次检查导演和演员的输入输出']
];
const group=tab=>people.some(([k])=>k===tab)?'actors':tools.some(([k])=>k===tab)?'more':tab==='offstage'?'start':tab;

export function Navigation({tab,navigate,unread}){
  return <nav className="sl-tabs" aria-label="故事导航">{primary.map(([k,i,n])=>
    <Btn key={k} i={i} label={n} aria-pressed={group(tab)===k} onClick={()=>navigate(k)}>
      {n}{k==='mail'&&unread&&<i className="sl-unread" title="有未读私信"/>}
    </Btn>)}</nav>;
}

function Link({icon,label,detail,onClick}){
  return <button type="button" className="sl-route" aria-label={label} onClick={onClick}>
    <Icon i={icon} size={20}/><span className="sl-space"><strong>{label}</strong>{detail&&<small>{detail}</small>}</span><Icon i="right"/>
  </button>;
}
export function Section({tab,navigate}){
  if(group(tab)==='actors')return <nav className="sl-people-nav" aria-label="人物资料">
    {people.map(([k,n])=><button type="button" key={k} aria-pressed={tab===k} onClick={()=>navigate(k)}>{n}</button>)}
  </nav>;
  if(tab==='more')return <div className="sl-catalog">
    <h2>更多</h2>
    {tools.map(([k,icon,label,detail])=><Link key={k} {...{icon,label,detail}} onClick={()=>navigate(k)}/>)}
  </div>;
  const item=tools.find(([k])=>tab===k);
  if(!item&&tab!=='offstage')return null;
  return <div className="sl-crumb">
    <Btn label={item?'返回更多':'返回本局'} i="left" onClick={()=>navigate(item?'more':'start')}>{item?'更多':'本局'}</Btn>
    <span>/</span><strong>{item?item[2]:'场外'}</strong>
  </div>;
}

export function Overview({data,scene,navigate,pick}){
  const {actors,config,versions,present=[],faces,unread}=data;
  const here=actors.filter(a=>present.includes(a.id)),player=actors.find(a=>a.id===config.player);
  const visible=[...here,...actors.filter(a=>!present.includes(a.id))].slice(0,4);
  const v=versions.find(v=>v.branch===data.branch);
  return <div className="sl-overview">
    <section className="sl-now">
      <div className="sl-row"><small className="sl-kicker"><Icon i="scene"/>当前场景</small>
        <span className="sl-space"/><span className="sl-tag">{player?'扮演 '+player.name:'自定义玩家'}</span></div>
      <p>{scene||'还没有现场描述。可以回到对话继续故事。'}</p>
      <div className="sl-row">
        <Btn i="fork" label="查看当前分支" onClick={()=>navigate('paths')}>V{v?.number} · {v?.title||'当前分支'}</Btn>
        <span className="sl-space"/><Btn i="studio" label="开局管理" onClick={()=>navigate('setup')}>开局管理</Btn>
      </div>
    </section>
    {unread&&<Link icon="letter" label="查看未读私信" detail="打开来信后才会显示正文" onClick={()=>navigate('mail')}/>}
    <section className="sl-cast-list">
      <div className="sl-row"><strong>故事人物</strong><small>{actors.length} 位</small><span className="sl-space"/>
        <Btn i="people" label="全部人物" onClick={()=>navigate('actors')}>全部人物</Btn></div>
      {visible.map(a=><button key={a.id} type="button" className="sl-route" onClick={()=>{if(navigate('actors'))pick(a.id)}}>
        {faces[a.id]?<img src={faces[a.id]} alt=""/>:<Seal name={a.name}/>}
        <strong className="sl-space">{a.name}</strong>
        {player===a&&<small>玩家</small>}{present.includes(a.id)&&<span className="sl-tag">在场</span>}<Icon i="right"/>
      </button>)}
      {!actors.length&&<small>可以在人物页添加角色，或由导演安排登场。</small>}
    </section>
    <section className="sl-access">
      <Link icon="eye" label="场外" detail="默认只看现场，导演视角可查异地动向" onClick={()=>navigate('offstage')}/>
      <Link icon="book" label="世界书" detail={'本分支已挂载 '+data.links.length+' 本独立书'} onClick={()=>navigate('world')}/>
    </section>
  </div>;
}
