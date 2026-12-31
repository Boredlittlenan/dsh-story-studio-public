import {tendencies,triggers} from '../scene.mjs';
import React,{useState,useEffect,useLayoutEffect,useRef} from 'react';
import {importFiles} from '../tavern.mjs';
import {Icon,Btn} from './icon.jsx';
import {Voice} from './sound.jsx';

import {GlobalMap} from './global.jsx';
import {Paths,Inspect,Portrait} from './versions.jsx';
import {Manage,canDiscard,markDraft} from './manage.jsx';
import {Navigation,Overview,Section} from './navigation.jsx';
import {Openings} from './stories.jsx';
import {StoryCatalog,Templates,useCatalog} from './catalog.jsx';
import {branchCard} from './roster.mjs';
import {Shelf,ActorBooks} from './worldbooks.jsx';
import {Viewpoints} from './offstage.jsx';
import {Mailbox} from './mail.jsx';
import {Network,Memory} from './atlas.jsx';
import {Evening,Seal} from './illustration.jsx';

function Pick({value,items,onChange,label,disabled=false,audition}){
  const [open,set]=useState(false),[q,search]=useState(''),[above,flip]=useState(false),root=useRef(),input=useRef();
  const people=['查看角色','玩家身份','关系对象','发声角色','通讯对象'].includes(label);
  const choices=items.filter(([,n])=>n.toLowerCase().includes(q.trim().toLowerCase()));
  const selected=items.find(r=>r[0]===value);
  const name=(key,n)=><>{people&&key&&<Seal name={n}/>}<span className="sl-pick-name">{n}</span></>;
  const close=()=>{set(false);search('')};
  function expand(){
    const rect=root.current.getBoundingClientRect(),bounds=root.current.closest('.sl-page').getBoundingClientRect();
    const top=rect.top-Math.max(0,bounds.top)-54,bottom=Math.min(window.innerHeight,bounds.bottom)-rect.bottom;
    const up=bottom<Math.min(310,items.length*44+28)&&top>bottom;
    flip(up);
    const step=people?41:38,padding=items.length>7?62:14;
    const rows=Math.max(2,Math.floor((Math.min(330,(up?top:bottom)-14)-padding)/step));
    root.current.style.setProperty('--room',(rows*step+padding)+'px');
    set(true);
  }
  useEffect(()=>{
    const out=e=>{if(!root.current?.contains(e.target))close()};
    if(open){
      document.addEventListener('pointerdown',out);
      if(input.current)input.current.focus({preventScroll:true});
      const selected=root.current.querySelector('[aria-selected=true]');
      if(selected)selected.closest('[role=listbox]').scrollTop=Math.max(0,selected.offsetTop-90);
    }
    return ()=>document.removeEventListener('pointerdown',out);
  },[open]);
  function keys(e){
    if(e.key==='Escape'&&open){e.stopPropagation();close();root.current.firstChild.focus()}
    if(!['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    if(!open)expand();
    requestAnimationFrame(()=>{
      if(!root.current)return;
      const buttons=[...root.current.querySelectorAll('[role=option]')];
      const n=buttons.indexOf(document.activeElement);
      buttons[n<0?Math.max(0,choices.findIndex(x=>x[0]===value)):(n+(e.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length]?.focus();
    });
  }
  return <div className="sl-pick" data-up={above} ref={root} onKeyDown={keys} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))close()}}>
    <button type="button" aria-label={label} title={selected?.[1]||label} aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={()=>open?close():expand()}>{name(value,selected?.[1]||label)}<Icon i={disabled?'lock':open?'up':'down'} size={16}/></button>
    {open&&<div className="sl-menu">
      {items.length>7&&<div className="sl-search"><Icon i="search" size={16}/><input value={q} placeholder="输入名称筛选" aria-label={'筛选'+label} ref={input} onChange={e=>search(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();root.current.querySelector('[role=option]')?.click()}}}/></div>}
      <div role="listbox" aria-label={label}>{choices.map(([k,n])=>{
        const option=<button key={k} type="button" role="option" aria-selected={k===value} onClick={()=>{close();onChange(k);root.current.firstChild.focus({preventScroll:true})}}>{name(k,n)}{value===k&&<Icon i="check"/>}</button>;
        return audition?<div key={k} className="sl-voice-option">{option}{audition(k,n)}</div>:option;
      })}{!choices.length&&<small>没有匹配项</small>}</div>
    </div>}
  </div>;
}
function Choice({label,value,onChange,disabled}){
  return <button className="sl-choice" role="switch" disabled={disabled} aria-checked={!!value} onClick={()=>onChange(!value)}>{label}<span/></button>
}
function Profile({actor,roster,pick,data,fields,navigate,update,write,busy,copy,extract}){
  const person=roster.find(([k])=>k===actor)?.[1];
  const meta=data.cards.find(x=>x.id===actor);
  const card=meta?.body.split('\n').slice(1).join('\n')||'';
  const notes=fields.filter(f=>f.owner===actor&&f.kind==='observation'&&f.slot?.startsWith('manual.observation.'));
  const sections=card.split(/(?=^【[^】]+】)/mu).filter(Boolean);
  return <div className="sl-profile">
    {roster.length>1&&roster.length<=7&&<div className="sl-avatars">{roster.map(([k,n])=><button key={k} aria-pressed={actor===k} onClick={()=>pick(k)}><Seal name={n}/><span>{n}</span></button>)}</div>}
    <section className="sl-group sl-bio">
      <div className="sl-row"><Portrait name={person} id={actor} photo={data.faces?.[actor]} update={update} scope={data.pictures?.[actor]} started={data.started}/><div className="sl-space"><strong>{person}</strong><small>{data.config.player===actor?'玩家身份':'角色档案'}</small></div></div>
      {meta&&<Manage row={{kind:'role',owner:actor,name:person,body:meta.body}} {...{data,write,busy}}/>}
      {card&&<div className="sl-card-actions">
        <Btn i="fork" cls="sl-new-story" label="复制到新故事" disabled={busy} onClick={copy}>复制到新故事</Btn>
        <Btn i="save" label="存为角色模板" disabled={busy} onClick={extract}>存为模板</Btn>
      </div>}
      <ActorBooks {...{actor,person,data,write,busy,navigate}}/>
      <details className="sl-traits">
        <summary><Icon i="direct" size={16}/><strong>表演倾向</strong><span className="sl-space"/><small>{meta?.desire} · {meta?.conflict}</small><Icon i="down" size={15}/></summary>
        <div className="sl-temper">
          {Object.entries(tendencies).map(([slot,values])=>{
            const current=fields.find(f=>f.owner===actor&&f.slot==='manual.profile.'+slot)?.body;
            return <label key={slot}>{slot}
              <Pick label={slot} disabled={busy||data.busy} value={values.includes(current)?current:values[0]}
                items={values.map(v=>[v,v])} onChange={text=>write('note',{kind:'profile',actor,slot,text})}/>
            </label>;
          })}
        </div>
        <small>跟随设定会参考个人资料和世界书。手动选择只影响本局，下一次接话时生效。</small>
      </details>
      {sections.map((block,i)=>{const m=block.match(/^【([^】]+)】/u);return <div key={i}>{m&&<strong className="sl-kicker">{m[1]}</strong>}<p>{block.slice(m?.[0].length||0).trim()}</p></div>})}
      {fields.filter(f=>f.owner===actor&&f.kind==='profile'&&!Object.keys(tendencies).some(k=>f.slot==='manual.profile.'+k&&tendencies[k].includes(f.body))).map(r=><div key={r.key}><strong className="sl-kicker">{r.slot.replace(/^manual\.profile\./,'')}</strong><p>{r.body}</p><Manage row={r} {...{data,write,busy}}/></div>)}
      {!!notes.length&&<details key={data.branch} className="sl-personal-notes">
        <summary><Icon i="lock"/>查看手填的私人记忆 · {notes.length} 条</summary>
        {notes.map(r=><div key={r.key}><p>{r.body}</p><Manage row={r} {...{data,write,busy}}/></div>)}
      </details>}
    </section>
  </div>
}
function World({fields,data,q,write,busy,library}){
  const pos=data.library.findIndex(x=>x.id===data.currentBook);
  const book=data.library[pos];
  const next=book&&data.library.slice(0,pos).find(x=>x.storyId===book.storyId&&x.title===book.title&&x.characters===book.characters);
  const [scope,set]=useState('');
  const all=[...fields.filter(x=>x.kind==='world'&&x.n>0).map(x=>({row:x,title:x.slot.replace(/^manual\.world\./,''),text:x.body,scope:x.owner==='@world'?'public':'private'})),...data.world.map((w,i)=>({...w,row:w.sourceBook?null:w.scope==='director'?{kind:'rule',index:data.ruleIndices[i],...w}:fields.find(f=>f.kind==='world'&&f.owner==='@world'&&f.slot==='manual.world.'+w.title)}))];
  const category=w=>w.scope==='public'?'公共':w.scope==='private'?'导演 · 本局':w.constant?'导演 · 常驻':'导演 · 触发';
  const rows=all.filter(w=>(!scope||category(w)===scope)&&[w.title,w.text,...w.keys||[],...w.secondaryKeys||[],...w.performers||[],triggers[w.trigger]].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  return <>
    {book&&<div className="sl-book-revision">
      <span>导演条目 · {book.id.slice(0,6)}</span>
      {next&&data.config.active&&<><Btn i="reload" label="更新导演条目" disabled={busy||data.busy}
        onClick={()=>write('updateWorld',{book:next.id})}>更新至 {next.id.slice(0,6)}</Btn>
        <small>将另存一个可切换的版本，保留人物、记忆和公共设定。</small></>}
    </div>}
    {!!all.length&&<div className="sl-chips">{['',...new Set(all.map(category))].map(k=><button key={k} aria-pressed={scope===k} onClick={()=>{if(scope!==k&&canDiscard(library.current))set(k)}}>{k||'全部'}<span>{k?all.filter(w=>category(w)===k).length:all.length}</span></button>)}</div>}
    {!rows.length?<div className="sl-empty"><Icon i="book" size={27}/>{all.length?'没有匹配的条目':'暂无世界条目，可以在对话中补充。'}</div>:<section className="sl-library" ref={library}>{rows.map((w,i)=><details key={w.title+i}>
      <summary><Icon i={category(w)==='公共'?'book':w.constant?'moon':'direct'} size={17}/><strong className="sl-space">{w.title}</strong><small>{category(w)}</small><Icon i="down" size={16}/></summary>
      {w.row&&<Manage key={JSON.stringify([scope,q])} row={w.row} {...{data,write,busy}}/>}
      {w.enabled===false&&<small>已停用</small>}
      {w.sourceBook&&<small>独立书库 · {data.shelf?.find(b=>b.id===w.sourceBook)?.title}</small>}
      {(w.until||w.after)&&<small>{w.until||w.after} · {w.until?'完成前':'完成后'}启用</small>}
      {w.trigger&&<div className="sl-condition"><Icon i="motion" size={15}/>{triggers[w.trigger]}{w.temperament&&<span> · {{high:'欲望强烈',restrained:'长期压抑',reserved:'慢热'}[w.temperament]}</span>}</div>}
      <p>{w.text}</p>{w.keys?.length>0&&<small>主关键词　{w.keys.join(' · ')}</small>}
      {w.secondaryKeys?.length>0&&<small>{w.trigger?'额外场景线索':'还需命中'}　{w.secondaryKeys.join(' · ')}</small>}
      {w.performers?.length>0&&<small>命中后同步给　{w.performers.includes('*')?'登场角色':w.performers.join(' · ')}</small>}
    </details>)}</section>}
  </>;
}
const schemes=[['auto','跟随 DSH'],['light','浅色'],['dark','深色']];
const tones=[['sea','深海蓝'],['iris','月夜紫'],['wine','莓果红'],['lake','湖青']];
function appearance(key,options){
  const saved=localStorage.getItem('story-'+key);
  return options.some(([id])=>id===saved)?saved:options[0][0];
}
export function Panel({id,api,side,open,newProject,tick,refresh,docked,focus,audio,branch,address,sessions}){
  const [mode,setMode]=useState('person'),[chosen,select]=useState(''),[initialPeer,pair]=useState(''),[messageId,inspect]=useState('');
  const [request,pin]=useState(null);
  const [memoryQuery,findMemory]=useState(''),queries=useRef(new Map());
  const [tab,setTab]=useState('start'),[data,setData]=useState(),[error,report]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!docked||!focus)return;
    const receive=()=>{
      const target=focus.get(id);
      if(!target)return;
      focus.delete(id);
      if(!canDiscard(page.current))return;
      seed(null);findMemory('');setTab(target.tab);if(target.actor)pick(target.actor);if(target.mode)setMode(target.mode);inspect(target.messageId||"");pin(target);show(false);search('');
    };
    receive();window.addEventListener('story-studio-focus',receive);
    return ()=>window.removeEventListener('story-studio-focus',receive);
  },[id,docked,focus]);
  const [look,style]=useState(()=>appearance('look',schemes)),[tone,color]=useState(()=>appearance('tone',tones));
  const [selected,pick]=useState(''),[prefs,toggle]=useState(false),[project,projectName]=useState('');
  const [kind,kindOf]=useState('profile'),[target,choose]=useState(''),[use,usage]=useState('direct');
  const [extra,show]=useState(false),[q,search]=useState('');
  const [newMode,setNewMode]=useState(''),[starter,seed]=useState(null);
  const [receipt,saved]=useState('');
  const projectForm=useRef();
  const file=useRef(),generation=useRef(0),editorRef=useRef();
  useEffect(()=>{
    const sync=()=>{style(appearance('look',schemes));color(appearance('tone',tones))};
    window.addEventListener('story-studio-look',sync);
    return ()=>window.removeEventListener('story-studio-look',sync);
  },[]);
  function preference(key,value){
    localStorage.setItem('story-'+key,value);
    window.dispatchEvent(new Event('story-studio-look'));
  }
  async function read(op,p={}){
    try{return await api(id,op,{rev:data?.rev,expectedMode:op==='panel'?undefined:data?.config.mode,...p})}catch(e){report(e.message);return null}
  }
  useEffect(()=>{
    const order=++generation.current;
    read('panel').then(v=>{if(v&&generation.current===order)setData(v)});
  },[tick]);
  async function write(op,p={}){
    report('');setBusy(true);
    try{
      const v=await read(op,p);
      if(v){generation.current++;setData(v);refresh(id)}
      return v;
    }finally{setBusy(false)}
  }
  const page=useRef(),library=useRef();
  const catalog=useCatalog({tab,read,sessions,mode:data?.config.mode,tick,running:data?.started&&data.config.active});
  const shell={ref:page,className:'sl-page','data-docked':!!docked,'aria-busy':busy||!data&&!error,
    'data-conversation-composer-overlay':docked?undefined:''};
  // Revisions can reorder the roster. Remember the first actual selection
  // before a role edit moves it to the end of the list.
  const actor=data?.actors.find(a=>a.id===selected)?.id||data?.actors[0]?.id;
  useLayoutEffect(()=>{if(data&&actor!==selected)pick(actor||'')},[data,actor,selected]);
  useLayoutEffect(()=>{
    const root=page.current;
    if(!root)return;
    root.scrollTop=0;
    const strip=root.querySelector('.sl-tabs'),active=strip?.querySelector('[aria-pressed=true]');
    if(!active)return;
    function reveal(){
      if(strip.scrollWidth<=strip.clientWidth)return;
      const item=active.getBoundingClientRect(),row=strip.getBoundingClientRect();
      if(item.left<row.left)strip.scrollLeft+=item.left-row.left;
      if(item.right>row.right)strip.scrollLeft+=item.right-row.right;
    }
    reveal();
    const observer=new ResizeObserver(reveal);
    observer.observe(strip);
    return ()=>observer.disconnect();
  },[tab,!!data]);
  if(!data)return <div {...shell}><div className="sl-wait" role={error?'alert':'status'}>{error||'正在读取故事…'}{error&&<Btn label="重新载入" i="reload" onClick={()=>{report('');refresh(id)}}>重试</Btn>}</div></div>;
  const {actors,fields,config:cfg}=data;
  const seen=new Set(),same=new Set(),hidden=new Set(data.archive?.opening.map(b=>b.id));
  for(const b of data.library)if(seen.has(b.title))same.add(b.title);else seen.add(b.title);
  const openings=[[ 'blank','空白故事' ],...data.library.filter(b=>!hidden.has(b.id)||cfg.mode==='book:'+b.id).map(b=>['book:'+b.id,b.title+' · '+b.characters+' 人'+(same.has(b.title)?' · '+b.id.slice(0,6):'')])];
  const nextMode=newMode&&openings.some(([id])=>id===newMode)?newMode:cfg.mode;
  const fromSeed=nextMode===cfg.mode&&nextMode!=='blank'&&/^role-\d+$/.test(cfg.player);
  const roster=actors.map(a=>[a.id,a.name]);
  const others=roster.filter(([x])=>x!==actor);
  const peer=others.find(([x])=>x===target)?.[0]||others[0]?.[0];
  const title=data.library.find(v=>'book:'+v.id===cfg.mode)?.title||(cfg.active&&data.cwd?.includes('DSH Stories')?data.cwd.split(/[\\/]/).at(-1):'空白故事');
  const configuring=busy||data.busy;
  const configure=p=>write('configure',{partial:true,...p});
  async function selectOpening(book,name){
    const mode='book:'+book;
    seed(null);
    if(!name&&!data.started){setNewMode('');return configure({mode,player:''})}
    setNewMode(mode);
    if(name)projectName(name.slice(0,70));
    refresh(id);
    requestAnimationFrame(()=>projectForm.current?.scrollIntoView({block:'center'}));
  }
  async function load(e){
    const files=[...e.target.files];e.target.value='';
    if(!files.length)return;
    report('');setBusy(true);
    try{
      if(files.reduce((a,f)=>a+f.size,0)>16*1024*1024)throw Error('源文件合计最多 16 MiB');
      const payload=importFiles(await Promise.all(files.map(async f=>JSON.parse((await f.text()).replace(/^\uFEFF/,'')))));
      const v=await read('importOpening',{data:payload});
      if(v){
        if(!data.started)await configure({mode:'book:'+v.book,player:''});
        else {setNewMode('book:'+v.book);refresh(id)}
      }
    }catch(e){report(e instanceof SyntaxError?'请选择有效的 JSON 文件':e.message)}
    finally{setBusy(false)}
  }
  async function download(op){
    const v=await read(op);if(!v)return;
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([v.text]));a.download=v.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  }
  const global=tab==='network'&&mode==='global';
  const editor=!global&&['actors','network','memory','world'].includes(tab);
  async function portrait(actor,photo,saveDefault=false){
    if(await read('portrait',{actor,photo,saveDefault}))refresh(id);
  }
  function selectActor(next){
    if(next===actor||!canDiscard(page.current))return;
    show(false);findMemory('');pair('');pick(next);
  }
  function drill(a,b=''){setMode('person');pick(a);pair(b)}
  function navigate(k){
    if(k===tab||!canDiscard(page.current))return;
    saved('');
    findMemory('');
    if(k==='network')drill(actor);
    if(k==='mail')pin(null);
    if(k==='inspect'){inspect('');pin(null)}
    setTab(k);show(false);search('');toggle(false);seed(null);return true;
  }
  function create(value){if(navigate('setup'))seed(value)}
  function projectFrom(item){
    if(!navigate('setup'))return;
    setNewMode('book:'+item.id);projectName(item.title.slice(0,70));
    requestAnimationFrame(()=>projectForm.current?.scrollIntoView({block:'center'}));
  }
  const memoKey=JSON.stringify([data.branch,actor]);
  const shortRoster=tab==='actors'&&roster.length>0&&roster.length<=7;
  const noteScope={actor,branch:data.branch,rev:data.rev};
  const stale=extra&&(extra.actor!==actor||extra.branch!==data.branch||extra.rev!==data.rev);
  const canReplaceNote=()=>canDiscard(editorRef.current);
  function addAddress(target){
    if(extra&&kind==='address'&&target===peer){
      editorRef.current?.scrollIntoView({block:'center'});
      return;
    }
    if(extra&&!canReplaceNote())return;
    choose(target);kindOf('address');usage('direct');show(noteScope);
    requestAnimationFrame(()=>editorRef.current?.scrollIntoView({block:'center'}));
  }
  async function note(e){
    e.preventDefault();
    if(stale||!extra)return;
    const p=Object.fromEntries(new FormData(e.target));
    const saved=kind==='role'?await write('role',p):await write('note',{...p,actor:extra.actor,target:peer,use,kind});
    if(saved){show(false);if(kind==='role')pick(saved.actors.at(-1).id)}
  }
  const running=data.started&&cfg.active;
  const scene=data.lines.findLast(row=>row.kind==='scene')?.body;
  const palette=<div className="sl-inline" role="group" aria-label="主题色">
    {tones.map(([id,label])=><button className="sl-dot" type="button" key={id} title={label} aria-label={label}
      data-tone={id} aria-pressed={tone===id} onClick={()=>preference('tone',id)}/>)}
  </div>;
  return <div {...shell} data-tone={tone} data-theme={look} data-section={tab}>
    <div className="sl-cover">
      <Evening/>
      <div className="sl-head">
      <div className="sl-space"><small><Icon i="studio" size={15}/>{cfg.active?'故事进行中':'当前会话未启用'}<i/>{actors.length} 位角色</small><strong title={title}>{title}</strong></div>
      <div className="sl-toolbar">
      <Btn i={cfg.thoughts?'eye':'hidden'} label="角色内心" disabled={configuring} aria-pressed={cfg.thoughts} onClick={()=>configure({thoughts:!cfg.thoughts})}/>
      <Btn i="palette" label="外观" aria-expanded={prefs} onClick={()=>toggle(!prefs)}/>
      {!docked&&<Btn i="side" label="在右侧打开" onClick={()=>side(id,{tab,actor,mode,messageId})}/>}
      </div>
      </div>
    </div>
    {prefs&&<div className="sl-row sl-prefs">{palette}<Pick label="明暗" items={schemes} value={look} onChange={v=>{preference('look',v)}}/></div>}
    <div className="sl-frame">
      <Navigation {...{tab,navigate}} unread={data.unread}/>
      {busy&&<div className="sl-writing" role="status"><span>正在处理…</span></div>}
      <Section {...{tab,navigate}}/>
      <div className="sl-content" data-tab={global?'global':tab} key={JSON.stringify([tab,cfg.mode])}>
        {(error||data.error)&&<div role="alert">{error||data.error}<Btn i="reload" label="重新载入" onClick={()=>{report('');refresh(id)}}/></div>}
        {tab==='start'&&running&&<Overview {...{data,scene,navigate,pick}}/>}
        {tab==='stories'&&<StoryCatalog {...{id,data,read,write,busy,catalog,navigate,open,create}} project={projectFrom}/>}
        {tab==='templates'&&<Templates {...{data,read,catalog,Pick,starter,create}}/>}
        {(tab==='setup'||tab==='start'&&!running)&&<div className="sl-start">
          <div className="sl-lead">
            <div className="sl-row"><strong><Icon i="book"/>{data.started?'本局资料':'故事开局'}</strong><span className="sl-space"/><Btn label="导入开局" disabled={configuring} i="upload" onClick={()=>file.current.click()}/><Btn label="刷新资料库" i="reload" onClick={()=>refresh(id)}/></div>
            <input hidden type="file" multiple accept=".json" disabled={configuring} ref={file} onChange={load}/>
            {!data.started&&<small>选择开局与身份，启用后回到对话发出第一句话。</small>}
            <Pick label="选择开局" items={openings} value={cfg.mode}
              disabled={configuring||data.started} onChange={mode=>{if(canDiscard(page.current)){setNewMode('');configure({mode,player:''})}}}/>
            <Openings {...{data,read,write,Pick,starter,saved}} templates={catalog.templates.filter(t=>!t.archived)} disabled={busy||data.busy} select={selectOpening}/>
            {receipt&&<small role="status">{receipt}</small>}
            <div className="sl-row sl-shortcuts"><Btn i="book" label="故事库" onClick={()=>navigate('stories')}>故事库</Btn>
              <Btn i="people" label="角色库" onClick={()=>navigate('templates')}>角色库</Btn></div>
          </div>
          <section className="sl-group sl-session">
            <strong><Icon i="person"/>身份与会话</strong>
            <label>玩家身份<Pick label="玩家身份" disabled={configuring} items={[[ '','自定义玩家' ],...roster]} value={cfg.player} onChange={player=>configure({player})}/></label>
            <Choice label="在此会话启用故事" disabled={configuring} value={cfg.active} onChange={active=>configure({active,intent:'toggle'})}/>
            <small>{cfg.active?'在对话中发送消息。以「导演，」开头可单独补充设定。':data.started?'故事已暂停，重新开启后从当前版本继续。':'也可以在下方新建独立项目。'}</small>
            <details className="sl-options">
              <summary>更多会话设置</summary>
              {data.cwd&&<Choice label="此项目的新会话默认启用" value={data.project} onChange={project=>configure({project})}/>}
              {data.canSpawn&&<Choice label="角色使用原生子智能体" value={cfg.nativeActors!==false} onChange={nativeActors=>configure({nativeActors})}/>}
              <small>{data.canSpawn&&cfg.nativeActors!==false?'每位角色复用一个 DSH 子会话，每轮只读取本分支中自己知情的内容。':'轻量模式，角色独立接话。'}</small>
              <Choice label="跟随 Purge 提示设置" value={cfg.purge!==false} onChange={purge=>configure({purge})}/>
              <small>仅使用当前会话或该角色已启用的提示段，在「调用」查看实际段数。</small>
            </details>
          </section>
          <div className="sl-group sl-project" ref={projectForm}>
            <strong><Icon i="fork"/>新建故事项目</strong>
            {(data.started||newMode)&&<Pick label="新项目开局" items={openings} value={nextMode} onChange={setNewMode}/>}
            <small>{data.started||newMode?'新项目从选定开局开始，不带入本局进度。':'沿用上方开局和玩家身份。'}</small>
            {!data.started&&nextMode!==cfg.mode&&<Btn i="check" label="在当前会话使用" onClick={async()=>{
              if(canDiscard(page.current)&&await configure({mode:nextMode,player:''}))setNewMode('');
            }}>在当前会话使用</Btn>}
            <div className="sl-row"><input className="sl-space" aria-label="项目名称" value={project} placeholder="项目名称" onChange={e=>projectName(e.target.value)}/>
              <Btn cls="sl-accent" i="plus" label="新建项目" disabled={busy||!project.trim()} onClick={async()=>{setBusy(true);try{await newProject(id,project,{...cfg,mode:nextMode,player:fromSeed?cfg.player:'',voices:{},casting:{}})}catch(e){report(e.message)}finally{setBusy(false)}}}/></div>
          </div>
          <div className="sl-group sl-save"><strong><Icon i="data"/>导出</strong>
            <div className="sl-actions">{[['exportOpening','开局'],['exportState','当前设定'],['exportText','对话']].map(([op,label])=><Btn i="download" label={'导出'+label} key={op} disabled={!data.tip&&op==='exportText'||op==='exportOpening'&&cfg.mode==='blank'} onClick={()=>download(op)}>{label}</Btn>)}</div>
          </div>
        </div>}
        {tab==='network'&&<div className="sl-modes">
          <button aria-pressed={global} onClick={()=>{if(!global&&canDiscard(page.current)){setMode('global');show(false)}}}><Icon i="network"/>导演全局</button>
          <button aria-pressed={!global} onClick={()=>{if(global)drill(chosen||actor)}}><Icon i="person"/>人物视角</button>
        </div>}
        {global&&<GlobalMap data={data} selected={chosen} select={select} drill={drill}/>}
        {tab==='offstage'&&<Viewpoints {...{data,read,roster,Pick,configure,busy}} memory={id=>{pick(id);navigate('memory');findMemory('场外')}} calls={id=>{navigate('inspect');inspect(id)}}/>}
        {tab==='mail'&&<Mailbox key={JSON.stringify([data.branch,cfg.player,request?.mailVisit])} unreadOnly={request?.unread&&data.unread}
          {...{data,read,write,roster,Pick,configure,busy}} refresh={()=>refresh(id)} address={name=>address(id,name)}/>}
        {tab==='paths'&&<Paths {...{id,read,data,refresh,branch}}/>}
        {tab==='inspect'&&<Inspect {...{data,read,Pick,messageId,request}}/>}
        {editor&&<div className="sl-row sl-tools">
          {tab==='world'?<div className="sl-search sl-space"><Icon i="search" size={17}/><input aria-label="搜索世界书" placeholder="搜索世界书" value={q} onChange={e=>{if(canDiscard(library.current))search(e.target.value)}}/></div>:shortRoster?<strong className="sl-space">角色档案 · {roster.length} 位</strong>:roster.length?<Pick label="查看角色" items={roster} value={actor} onChange={selectActor}/>:<small className="sl-space">可手动建角或让导演安排登场</small>}
          <Btn cls="sl-accent" i={extra?'close':'plus'} label={extra?'收起设定':'补充设定'} onClick={()=>{
            if(extra){if(canReplaceNote())show(false);return}
            kindOf(!actor&&tab!=='world'?'role':{actors:'role',network:'relationship',memory:'observation',world:'world'}[tab]);
            show(noteScope);
          }}>{shortRoster||tab==='world'?extra?'收起':shortRoster?'新增角色':'加条目':null}</Btn>
        </div>}
        {extra&&<form key={JSON.stringify([kind,target])} ref={editorRef} className="sl-group sl-add" onInputCapture={markDraft} onSubmit={note}>
          {stale?<small role="alert">角色或版本已变化。请复制草稿后重新打开设定。</small>:
            kind!=='role'&&kind!=='world'&&<strong>为{roster.find(([id])=>id===actor)?.[1]}补充设定</strong>}
          <Pick label="类型" disabled={stale} items={[[ 'role','新角色' ],['world','公共世界'],...(actor?[[ 'observation','私人记忆' ],['profile','个人设定']]:[]),...(peer?[[ 'relationship','关系' ],['address','称呼']]:[])]} value={kind} onChange={k=>{if(k!==kind&&canReplaceNote())kindOf(k)}}/>
          {['address','relationship'].includes(kind)&&<Pick label="关系对象" disabled={stale} items={others} value={peer} onChange={id=>{if(id!==peer&&canReplaceNote())choose(id)}}/>}
          {kind==='address'&&<Pick label="用法" items={[[ 'direct','当面' ],['mention','提及']]} value={use} onChange={usage}/>}
          {kind!=='relationship'&&<input required name={kind==='role'?'name':'slot'} placeholder={kind==='role'?'人物姓名':kind==='address'?'场合，如公司':'条目名，同名更新'}/>}
          <textarea name="text" required maxLength={kind==='relationship'?240:kind==='role'?8192:1800} placeholder={kind==='relationship'?'对方是我的…':kind==='address'?'多个称呼用顿号隔开':'内容'}/>
          <Btn cls="sl-accent" type="submit" i="check" label="保存设定" disabled={busy||stale||data.busy}/>
        </form>}
        {tab==='actors'&&actor&&<Profile key={actor} update={portrait} pick={selectActor}
          copy={()=>create({...branchCard(data,actor),transfer:{source:{kind:'branch',actor,branch:data.branch,rev:data.rev}}})}
          extract={()=>{if(navigate('templates'))seed({...branchCard(data,actor),source:'branch',branch:data.branch,rev:data.rev})}}
          {...{actor,roster,data,fields,navigate,write,busy}}/>}
        {tab==='memory'&&actor&&<Memory key={memoKey} initial={memoryQuery||queries.current.get(memoKey)||''}
          remember={value=>{if(value)queries.current.set(memoKey,value);else queries.current.delete(memoKey)}} {...{actor,data,read,write}}/>}
        {tab==='network'&&!global&&actor&&<Network key={actor} pick={selectActor} {...{actor,data,read,write,busy,addAddress,initialPeer}}/>}
        {tab==='world'&&<Shelf key={data.branch+':'+data.rev} {...{data,read,write,busy,catalog}} refresh={()=>refresh(id)}/>}
        {tab==='world'&&<World {...{fields,data,q,write,busy,library}}/>}
        {tab==='voice'&&<Voice {...{data,roster,configure,write,audio,busy,Pick,Choice}} request={(op,params)=>api(id,op,params)}/>}
      </div>
    </div>
  </div>
}
