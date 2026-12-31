import React,{useEffect,useRef,useState} from 'react';
import {Icon,Btn} from './icon.jsx';
import {Seal} from './illustration.jsx';

function Recent({peers,counts,names,filter,only}){
  const list=peers.filter(id=>names.has(id)&&(!only||counts.has(id)))
    .sort((a,b)=>Number(counts.has(b))-Number(counts.has(a)));
  if(!list.length)return null;
  return <div className="sl-recent" role="group" aria-label="最近联系人">
    {list.map(id=>{
      const n=counts.get(id);
      return <button type="button" key={id} onClick={()=>filter(id)} aria-label={'查看与'+names.get(id)+'的通讯'+(n?'，'+n+' 条未读':'')}>
        <Icon i={n?'letter':'person'} size={16}/><span>{names.get(id)}</span>{!!n&&<small>{n} 未读</small>}
      </button>;
    })}
  </div>;
}

function Contacts({data,contacts,write,locked}){
  const [draft,edit]=useState(),[query,search]=useState('');
  const saved=data.contacts,manual=draft?.manual??Array.isArray(saved),ids=draft?.ids??saved??[];
  const stale=draft&&draft.rev!==data.rev;
  const disabled=locked||stale;
  const choices=contacts.filter(([,name])=>name.toLowerCase().includes(query.trim().toLowerCase()));
  function update(manual,ids){
    const same=manual?Array.isArray(saved)&&saved.length===ids.length&&saved.every(id=>ids.includes(id)):!saved;
    edit(same?null:{manual,ids,rev:data.rev});
  }
  async function apply(){
    if(await write('setContacts',{contacts:manual?ids:null,branch:data.branch,player:data.config.player}))edit(null);
  }
  return <div className="sl-contact-edit" data-sl-dirty={!!draft||undefined}>
    <button type="button" className="sl-choice" role="switch" aria-checked={manual} disabled={disabled}
      onClick={()=>update(!manual,ids)}>手动选择联系人<span/></button>
    {manual?<><small>只允许你与所选角色互发新消息。历史消息和在途信件保留，角色间联络不受影响。</small>
      {contacts.length>8&&<input aria-label="搜索联系人" placeholder="搜索联系人" value={query} onChange={e=>search(e.target.value)}/>}
      <div className="sl-chips" role="group" aria-label="允许联络的角色">
        {choices.map(([id,name])=><button type="button" key={id} aria-label={'允许联络 '+name} aria-pressed={ids.includes(id)} disabled={disabled}
          onClick={()=>update(true,ids.includes(id)?ids.filter(k=>k!==id):[...ids,id])}>{name}</button>)}
        {!choices.length&&<small>没有匹配的角色</small>}
      </div>
      <small>{ids.length?'已选择 '+ids.length+' 人':'未选择任何人，你将无法收发新消息。'}</small>
    </>:<small>可与本分支的所有角色联络。</small>}
    {draft&&<>
      <small role={stale?'alert':undefined}>{stale?'分支已变化，请取消修改并重新选择。':'保存后生效，可切回原分支。'}</small>
      <div className="sl-row">
        <Btn label="取消联系人修改" i="close" disabled={locked} onClick={()=>edit(null)}>取消</Btn><span className="sl-space"/>
        <Btn label="保存联系人" i="save" cls="sl-accent" disabled={disabled} onClick={apply}>保存联系人</Btn>
      </div>
    </>}
  </div>;
}

// This component exists only within the director's explicit, read-only view.
function Source({id,branch,read}){
  const [rows,list]=useState(),[pending,wait]=useState(false),[visible,set]=useState(false);
  async function toggle(){
    if(visible||rows)return set(!visible);
    wait(true);
    try{
      const result=await read('mailSource',{branch,id,perspective:'director'});
      if(result){list(result.rows);set(true)}
    }finally{wait(false)}
  }
  return <div className="sl-mail-source">
    <Btn i="inspect" label={visible?'收起来源':'查看来源'} disabled={pending} aria-expanded={visible} onClick={toggle}>
      {pending?'正在查看…':visible?'收起来源':'查看来源'}
    </Btn>
    {visible&&<div>
      {rows.map(({label,text,n},i)=><div key={i}><strong>{label}</strong>{n!=null&&<small>记录 {n}</small>}
        {text&&<p>{text}</p>}</div>)}
      {!rows.length&&<small>来源未确认</small>}
    </div>}
  </div>;
}

export function Mailbox({data,read,write,roster,Pick,configure,busy,address,refresh,unreadOnly}){
  const [director,change]=useState(false),[box,show]=useState(),[only,restrict]=useState(!!unreadOnly);
  const [playerPeer,setPlayerPeer]=useState(''),[directorPeer,setDirectorPeer]=useState('');
  const peer=director?directorPeer:playerPeer,filter=director?setDirectorPeer:setPlayerPeer;
  const [pending,wait]=useState(false),[error,warn]=useState('');
  const seq=useRef(0),{config,branch,rev}=data,method=config.channel||'手机';
  const contacts=roster.filter(([id])=>id!==config.player),names=new Map(contacts);
  const allowed=id=>!data.contacts||data.contacts.includes(id);
  const name=names.get(peer),unread=!director&&only,key=JSON.stringify([branch,director,peer,unread]);
  const current=box?.next?.rev===rev?box.next:box;
  const page=current?.key===key&&current.rev===rev?current:null;
  const rows=page?.rows??[];
  const counts=new Map(page?.unread?.map(({peer,count})=>[peer,count]));
  const count=peer?counts.get(peer)||0:[...counts.values()].reduce((sum,n)=>sum+n,0);
  const locked=pending||!!page?.next||busy||data.busy||!config.active;
  async function load(before){
    if(!config.active)return;
    const token=++seq.current;
    wait(true);warn('');
    try{
      const result=await read('mailbox',{branch,before,peer,unreadOnly:unread,perspective:director?'director':'player'});
      if(token!==seq.current||result?.rev!==rev)return;
      show({...result,key,rows:before?[...rows,...result.rows]:result.rows});
    }finally{if(token===seq.current)wait(false)}
  }
  useEffect(()=>{
    if(!page)load();else wait(false);
    return ()=>{++seq.current};
  },[key,rev,config.active]);
  async function open(id){
    const token=++seq.current;
    wait(true);
    try{
      const result=await read('openMail',{branch,id});
      if(!result)return;
      // Retain the exact page across this receipt only. A just-read letter
      // must remain readable even when it came from an older unread page.
      if(token===seq.current&&result.item?.id===id){
        const next={...page,rev:result.rev,rows:rows.map(r=>r.id===id?result.item:r),
          unread:page.unread.map(r=>r.peer===result.item.from?{...r,count:r.count-1}:r).filter(r=>r.count>0)};
        show({...page,next});
      }
      refresh();
    }finally{if(token===seq.current)wait(false)}
  }
  function send(who){try{warn('');address(who)}catch(e){warn(e.message)}}
  if(!config.active)return <div className="sl-view-empty"><Icon i="phone"/>请先在「本局」启用故事</div>;
  return <div className="sl-post">
    <div className="sl-post-tools">
      <div className="sl-view-switch" role="group" aria-label="通讯视角">
        <button aria-pressed={!director} onClick={()=>change(false)}><Icon i="lock"/>我的私信</button>
        <button aria-pressed={director} onClick={()=>{if(!director&&window.confirm('导演视角会显示玩家尚未知晓的内容。进入查看吗？'))change(true)}}><Icon i="scene"/>导演视角</button>
      </div>
      <div className="sl-post-contact">
        <Pick label="通讯对象" items={[['','全部联系人'],...contacts]} value={peer} onChange={id=>{filter(id);if(!director)restrict(false)}}/>
        <Btn i="send" cls="sl-accent" label="写私信" disabled={!name||!allowed(peer)||locked||method==='关闭'} onClick={()=>send(name)}>写私信</Btn>
      </div>
      <small>{name&&!allowed(peer)?'此人不在手动联系人中，可查看历史记录。':director?'包含角色间的私信。查看不会让玩家或他人知情。':
        name?(page?.present.includes(peer)?'对方在现场，只有收件人能看见消息。':'写信会在对话输入框里填入收件人。'):
        '选择联系人，再点写私信。原有输入草稿会保留。'}</small>
      {error&&<small role="alert">{error}</small>}
      <details>
        <summary><Icon i="phone"/><span className="sl-space">通讯设置</span><small>{method}{data.contacts?' · '+data.contacts.length+' 人':''}</small><Icon i="down"/></summary>
        <div className="sl-row"><span>通讯方式</span><Pick label="通讯方式" value={method} disabled={locked}
          items={['手机','书信','传音','关闭'].map(k=>[k,k])} onChange={channel=>configure({channel})}/></div>
        <button className="sl-choice" role="switch" aria-checked={config.proactive!==false} disabled={locked||method==='关闭'}
          onClick={()=>configure({proactive:config.proactive===false})}>角色可主动联系<span/></button>
        <small>{method==='书信'?'下一次现场剧情推进时送到。':method==='关闭'?'暂停收发，保留历史和在途信件。':'消息即刻送达，玩家点开才算已读。'} 角色可联系你或彼此，每轮至多一发一回。</small>
        <Contacts {...{data,contacts,write,locked}}/>
      </details>
    </div>
    <div className="sl-post-stream">
      {!director&&!peer&&page&&<Recent peers={page.peers} {...{counts,names,filter,only}}/>}
      <div className="sl-row sl-post-label"><strong>{name||'全部通讯'}</strong><span className="sl-space"/>
        {peer&&<Btn i="left" label="返回全部通讯" onClick={()=>filter('')}>全部</Btn>}
        {!director&&(unread||!!count)?<Btn i="letter" aria-pressed={unread} label="只看未读" onClick={()=>restrict(!only)}>未读 {count}</Btn>:<small>最近在前</small>}
        <Btn i="reload" label="刷新通讯" disabled={pending} onClick={()=>load()}/></div>
      {unread&&page&&<small>刚读过的来信暂留在本页，再点「未读」可查看全部记录。</small>}
      {rows.map(r=>{
        const mine=r.from==='@player',toMe=r.to==='@player',person=mine?r.to:r.from;
        const title=mine?r.recipient:r.sender;
        const who=names.get(person);
        return <article key={r.id} className="sl-letter" data-out={mine} data-hidden={!r.text}>
          <div className="sl-row">
            {data.faces[person]?<img src={data.faces[person]} alt=""/>:<Seal name={title}/>}
            <strong className="sl-space">{mine?'我 → '+r.recipient:toMe?r.sender:r.sender+' → '+r.recipient}</strong>
            <small>{r.channel} · {toMe&&!r.opened&&r.status!=='在途'?'未读':r.status}</small>
            {toMe&&r.text&&who&&allowed(person)&&!director&&<Btn i="send" label={'回复'+who} disabled={locked||method==='关闭'} onClick={()=>send(who)}/>}
          </div>
          {r.text?<p>{r.text}</p>:<button disabled={locked} onClick={()=>open(r.id)}><Icon i="letter"/>查看私信</button>}
          {director&&<Source id={r.id} {...{branch,read}}/>}
        </article>
      })}
      {!pending&&page&&!rows.length&&<div className="sl-view-empty"><Icon i="letter" size={26}/>{unread?'没有未读消息':name?'还没有与这位角色的消息':'当前分支还没有通讯记录'}</div>}
      {pending?<small role="status">正在读取…</small>:page?.more?<button className="sl-older" onClick={()=>load(rows.at(-1).n)}>查看更早的消息</button>:null}
    </div>
  </div>;
}
