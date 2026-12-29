import {tendencies,triggers} from '../scene.mjs';
import React,{useState,useEffect,useRef} from 'react';
import {importFiles} from '../tavern.mjs';
import {Icon,Btn} from './icon.jsx';

import {GlobalMap} from './global.jsx';
import {Paths,Inspect,Portrait} from './versions.jsx';
import {Shelf} from './worldbooks.jsx';
import {Viewpoints} from './offstage.jsx';
import {Network,Memory} from './atlas.jsx';
import {Evening,Seal} from './illustration.jsx';

function Pick({value,items,onChange,label,disabled=false,audition}){
  const [open,set]=useState(false),[q,search]=useState(''),[above,flip]=useState(false),root=useRef(),input=useRef();
  const people=['查看角色','玩家身份','关系对象','发声角色'].includes(label);
  const choices=items.filter(([,n])=>n.toLowerCase().includes(q.trim().toLowerCase()));
  const selected=items.find(r=>r[0]===value);
  const name=(key,n)=><>{people&&key&&<Seal name={n}/>}<span className="sl-pick-name">{n}</span></>;
  const close=()=>{set(false);search('')};
  function expand(){
    const rect=root.current.getBoundingClientRect(),bounds=root.current.closest('.sl-page').getBoundingClientRect();
    const page=root.current.closest('.sl-page');
    const inset=page.dataset.docked==='false'?155:0;
    const top=rect.top-Math.max(0,bounds.top)-54,bottom=Math.min(window.innerHeight,bounds.bottom)-rect.bottom-inset;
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
function Choice({label,value,onChange}){
  return <button className="sl-choice" role="switch" aria-checked={!!value} onClick={()=>onChange(!value)}>{label}<span/></button>
}
function Profile({actor,roster,pick,data,fields,navigate,update,write,busy}){
  const person=roster.find(([k])=>k===actor)?.[1];
  const meta=data.cards.find(x=>x.id===actor);
  const card=meta?.body.split('\n').slice(1).join('\n')||'';
  const sections=card.split(/(?=^【[^】]+】)/mu).filter(Boolean);
  return <div className="sl-profile">
    <div className="sl-avatars">{roster.map(([k,n])=><button key={k} aria-pressed={actor===k} onClick={()=>pick(k)}><Seal name={n}/><span>{n}</span></button>)}</div>
    <section className="sl-group sl-bio">
      <div className="sl-row"><Portrait name={person} id={actor} photo={data.faces?.[actor]} update={update}/><div className="sl-space"><strong>{person}</strong><small>{data.config.player===actor?'玩家身份':'角色档案'}</small></div><Btn label="关系与称呼" i="network" onClick={()=>navigate('network')}/><Btn label="记忆脉络" i="motion" onClick={()=>navigate('memory')}/></div>
      <details key={actor} className="sl-traits">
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
      {fields.filter(f=>f.owner===actor&&f.kind==='profile'&&!Object.keys(tendencies).some(k=>f.slot==='manual.profile.'+k&&tendencies[k].includes(f.body))).map(r=><div key={r.key}><strong className="sl-kicker">{r.slot.replace(/^manual\.profile\./,'')}</strong><p>{r.body}</p></div>)}
    </section>
  </div>
}
function World({fields,data,q,write,busy}){
  const pos=data.library.findIndex(x=>x.id===data.currentBook);
  const book=data.library[pos];
  const next=book&&data.library.slice(0,pos).find(x=>x.title===book.title&&x.characters===book.characters);
  const [scope,set]=useState('');
  const all=[...fields.filter(x=>x.kind==='world'&&x.n>0).map(x=>({title:x.slot.replace(/^manual\.world\./,''),text:x.body,scope:x.owner==='@world'?'public':'private'})),...data.world];
  const category=w=>w.scope==='public'?'公共':w.scope==='private'?'导演 · 本局':w.constant?'导演 · 常驻':'导演 · 触发';
  const rows=all.filter(w=>(!scope||category(w)===scope)&&[w.title,w.text,...w.keys||[],...w.secondaryKeys||[],...w.performers||[],triggers[w.trigger]].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  return <>
    {book&&<div className="sl-book-revision">
      <span>导演条目 · {book.id.slice(0,6)}</span>
      {next&&data.config.active&&<><Btn i="reload" label="更新导演条目" disabled={busy||data.busy}
        onClick={()=>write('updateWorld',{book:next.id})}>更新至 {next.id.slice(0,6)}</Btn>
        <small>将另存一个可切换的版本，保留人物、记忆和公共设定。</small></>}
    </div>}
    {!!all.length&&<div className="sl-chips">{['',...new Set(all.map(category))].map(k=><button key={k} aria-pressed={scope===k} onClick={()=>set(k)}>{k||'全部'}<span>{k?all.filter(w=>category(w)===k).length:all.length}</span></button>)}</div>}
    {!rows.length?<div className="sl-empty"><Icon i="book" size={27}/>{all.length?'没有匹配的条目':'暂无世界条目，可以在对话中补充。'}</div>:<section className="sl-library">{rows.map((w,i)=><details key={w.title+i}>
      <summary><Icon i={category(w)==='公共'?'book':w.constant?'moon':'direct'} size={17}/><strong className="sl-space">{w.title}</strong><small>{category(w)}</small><Icon i="down" size={16}/></summary>
      {w.sourceBook&&<small>独立书库 · {data.shelf?.find(b=>b.id===w.sourceBook)?.title}</small>}
      {(w.until||w.after)&&<small>{w.until||w.after} · {w.until?'完成前':'完成后'}启用</small>}
      {w.trigger&&<div className="sl-condition"><Icon i="motion" size={15}/>{triggers[w.trigger]}{w.temperament&&<span> · {{high:'欲望强烈',restrained:'长期压抑',reserved:'慢热'}[w.temperament]}</span>}</div>}
      <p>{w.text}</p>{w.keys?.length>0&&<small>主关键词　{w.keys.join(' · ')}</small>}
      {w.secondaryKeys?.length>0&&<small>{w.trigger?'额外场景线索':'还需命中'}　{w.secondaryKeys.join(' · ')}</small>}
      {w.performers?.length>0&&<small>命中后同步给　{w.performers.includes('*')?'登场角色':w.performers.join(' · ')}</small>}
    </details>)}</section>}
  </>;
}
const tabs=[['start','book','开局'],['actors','person','角色'],['offstage','scene','场外'],['network','network','关系'],['memory','motion','记忆'],['world','text','世界书'],['paths','fork','分支'],['inspect','inspect','调用'],['voice','voices','语音']];
const schemes=[['auto','跟随 DSH'],['light','浅色'],['dark','深色']];
export function Panel({id,api,side,open,newProject,tick,refresh,docked,focus,audio,branch}){
  const [mode,setMode]=useState('global'),[chosen,select]=useState(''),[initialPeer,pair]=useState(''),[messageId,inspect]=useState('');
  const [request,pin]=useState(null);
  const [memoryQuery,findMemory]=useState('');
  const [tab,setTab]=useState('start'),[data,setData]=useState(),[error,report]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!docked||!focus)return;
    const receive=()=>{
      const target=focus.get(id);
      if(!target)return;
      focus.delete(id);
      findMemory('');setTab(target.tab);if(target.actor)pick(target.actor);if(target.mode)setMode(target.mode);inspect(target.messageId||"");pin(target);show(false);search('');
    };
    receive();window.addEventListener('story-studio-focus',receive);
    return ()=>window.removeEventListener('story-studio-focus',receive);
  },[id,docked,focus]);
  const [look,style]=useState(()=>localStorage.getItem('story-look')||'auto'),[tone,color]=useState(()=>localStorage.getItem('story-tone')||'sea');
  const [selected,pick]=useState(''),[prefs,toggle]=useState(false),[project,projectName]=useState('');
  const [kind,kindOf]=useState('profile'),[target,choose]=useState(''),[use,usage]=useState('direct');
  const [extra,show]=useState(false),[q,search]=useState('');
  const [newMode,setNewMode]=useState('');
  const file=useRef(),generation=useRef(0),editorRef=useRef();
  useEffect(()=>{
    const sync=()=>{style(localStorage.getItem('story-look')||'auto');color(localStorage.getItem('story-tone')||'sea')};
    window.addEventListener('story-studio-look',sync);
    return ()=>window.removeEventListener('story-studio-look',sync);
  },[]);
  function preference(key,value){
    localStorage.setItem('story-'+key,value);
    window.dispatchEvent(new Event('story-studio-look'));
  }
  async function read(op,p={}){
    try{return await api(id,op,{rev:data?.rev,...p})}catch(e){report(e.message);return null}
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
  if(!data)return <div className="sl-page">{error||'正在读取故事…'}{error&&<Btn label="重新载入" i="reload" onClick={()=>refresh(id)}/>}</div>;
  const {actors,fields,config:cfg}=data;
  const openings=[[ 'blank','空白故事' ],...data.library.map(b=>['book:'+b.id,b.title+' · '+b.characters+' 人'+(data.library.some(x=>x.id!==b.id&&x.title===b.title)?' · '+b.id.slice(0,6):'')])];
  const nextMode=data.started&&newMode||cfg.mode;
  const fromSeed=nextMode===cfg.mode&&nextMode!=='blank'&&/^role-\d+$/.test(cfg.player);
  const roster=actors.map(a=>[a.id,a.name]);
  const actor=actors.find(a=>a.id===selected)?.id||actors[0]?.id,others=roster.filter(([x])=>x!==actor);
  const peer=others.find(([x])=>x===target)?.[0]||others[0]?.[0];
  const title=data.library.find(v=>'book:'+v.id===cfg.mode)?.title||(cfg.active&&data.cwd?.includes('DSH Stories')?data.cwd.split(/[\\/]/).at(-1):'空白故事');
  const configure=p=>write('configure',{...cfg,...p});
  async function load(e){
    const files=[...e.target.files];e.target.value='';
    if(!files.length)return;
    report('');
    try{
      if(files.reduce((a,f)=>a+f.size,0)>16*1024*1024)throw Error('源文件合计最多 16 MiB');
      const payload=importFiles(await Promise.all(files.map(async f=>JSON.parse((await f.text()).replace(/^\uFEFF/,'')))));
      const v=await read('importOpening',{data:payload});
      if(v){
        if(!data.started)await configure({mode:'book:'+v.book,player:''});
        else {setNewMode('book:'+v.book);refresh(id)}
      }
    }catch(e){report(e instanceof SyntaxError?'请选择有效的 JSON 文件':e.message)}
  }
  async function download(op){
    const v=await read(op);if(!v)return;
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([v.text]));a.download=v.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  }
  const global=tab==='network'&&mode==='global';
  const editor=!global&&['actors','network','memory','world'].includes(tab);
  async function portrait(actor,photo){
    if(await read('portrait',{actor,photo}))refresh(id);
  }
  function drill(a,b=''){setMode('person');pick(a);pair(b)}
  function navigate(k){findMemory('');if(k==='network'&&tab==='actors')drill(actor);if(k==='inspect'){inspect('');pin(null)}setTab(k);show(false);search('');toggle(false)}
  function addAddress(target){
    choose(target);kindOf('address');usage('direct');show(true);
    requestAnimationFrame(()=>editorRef.current?.scrollIntoView({block:'center'}));
  }
  async function note(e){
    e.preventDefault();
    const p=Object.fromEntries(new FormData(e.target));
    const saved=kind==='role'?await write('role',p):await write('note',{...p,actor,target:peer,use,kind});
    if(saved){show(false);if(kind==='role')pick(saved.actors.at(-1).id)}
  }
  const scene=data.lines.findLast(row=>row.kind==='scene')?.body;
  const palette=<div className="sl-inline">{['sea','lake','iris','wine'].map(t=><button className="sl-dot" key={t} title={{sea:'深海蓝',lake:'湖青',iris:'月夜紫',wine:'莓果红'}[t]} data-tone={t} aria-pressed={tone===t} onClick={()=>{preference('tone',t)}}/>)}</div>;
  return <div className="sl-page" data-docked={!!docked} data-tone={tone} data-theme={look}>
    <div className="sl-cover">
      <Evening/>
      <div className="sl-head">
      <div className="sl-space"><small><Icon i="studio" size={15}/>{cfg.active?'故事进行中':'当前会话未启用'}<i/>{actors.length} 位角色</small><strong title={title}>{title}</strong></div>
      <div className="sl-toolbar">
      <Btn i={cfg.thoughts?'eye':'hidden'} label="角色内心" aria-pressed={cfg.thoughts} onClick={()=>configure({thoughts:!cfg.thoughts})}/>
      <Btn i="palette" label="外观" aria-expanded={prefs} onClick={()=>toggle(!prefs)}/>
      {!docked&&<Btn i="side" label="在右侧打开" onClick={()=>side(id,{tab,actor,mode,messageId})}/>}
      </div>
      </div>
    </div>
    {prefs&&<div className="sl-row sl-prefs">{palette}<Pick label="明暗" items={schemes} value={look} onChange={v=>{preference('look',v)}}/></div>}
    <div className="sl-frame">
      <div className="sl-tabs">{tabs.map(([k,i,n])=><Btn key={k} i={i} label={n} aria-pressed={tab===k} onClick={()=>navigate(k)}>{n}</Btn>)}</div>
      <div className="sl-content" data-tab={global?'global':tab} key={tab}>
        {(error||data.error)&&<div role="alert">{error||data.error}<Btn i="reload" label="重新载入" onClick={()=>{report('');refresh(id)}}/></div>}
        {tab==='start'&&<div className="sl-start">
          <div className="sl-lead">
            <div className="sl-row"><strong><Icon i="book"/>{data.started?'本局资料':'故事开局'}</strong><span className="sl-space"/><Btn label="导入开局" i="upload" onClick={()=>file.current.click()}/><Btn label="刷新资料库" i="reload" onClick={()=>refresh(id)}/></div>
            <input hidden type="file" multiple accept=".json" ref={file} onChange={load}/>
            {scene&&<p className="sl-excerpt">{scene}</p>}
            <Pick label="选择开局" items={openings} value={cfg.mode}
              disabled={data.started} onChange={mode=>configure({mode,player:''})}/>
            <div className="sl-stats">{[['角色',actors.length,'actors','people'],['关系',fields.filter(f=>f.kind==='relationship').length,'network','network'],['世界书',data.world.length+fields.filter(x=>x.kind==='world'&&x.n>0).length,'world','book']].map(([n,count,to,icon])=><button key={to} onClick={()=>navigate(to)}><Icon i={icon} size={18}/><b>{count}</b>{n}</button>)}</div>
          </div>
          <section className="sl-group sl-session">
          <strong><Icon i="direct"/>会话设置</strong>
          <Choice label="在此会话启用故事" value={cfg.active} onChange={active=>configure({active,intent:'toggle'})}/>
          {data.started&&<small>DSH 已锁定这段会话的原生模式。{cfg.active?'关闭可暂停故事，保留进度。':'故事已暂停，重新开启后从当前版本继续。'}</small>}
          {data.cwd&&<Choice label="此项目的新会话默认启用" value={data.project} onChange={project=>configure({project})}/>}
          {data.canSpawn&&<Choice label="角色使用原生子智能体" value={cfg.nativeActors!==false} onChange={nativeActors=>configure({nativeActors})}/>}
          <small>{data.canSpawn&&cfg.nativeActors!==false?'同一角色复用一个 DSH 子会话，现场和场外共用。每轮只读取当前分支中角色知情的内容。':(data.canSpawn?'轻量模式。':'当前宿主未提供原生派遣。')+'角色独立接话，进度在故事编队中查看。'}</small>
          <label>玩家身份<Pick label="玩家身份" items={[[ '','自定义玩家' ],...roster]} value={cfg.player} onChange={player=>configure({player})}/></label>
          <small>{cfg.active?'回到「对话」发送消息。用「导演，」开头可给导演单独补充设定。':'开启本会话的故事模式，或在下方新建独立项目。'}</small>
          </section>
          <div className="sl-group sl-project">
            <strong><Icon i="fork"/>新建故事项目</strong>
            {data.started&&<Pick label="新项目开局" items={openings} value={nextMode} onChange={setNewMode}/>}
            <small>{data.started?'新项目从选定开局开始，不带入本局进度。':'沿用上方开局和玩家身份。'}</small>
            <div className="sl-row"><input className="sl-space" aria-label="项目名称" value={project} placeholder="项目名称" onChange={e=>projectName(e.target.value)}/>
              <Btn cls="sl-accent" i="plus" label="新建项目" disabled={busy||!project.trim()} onClick={async()=>{setBusy(true);try{await newProject(id,project,{...cfg,mode:nextMode,player:fromSeed?cfg.player:'',voices:nextMode===cfg.mode?cfg.voices:{}})}catch(e){report(e.message)}finally{setBusy(false)}}}/></div>
          </div>
          <div className="sl-group sl-save"><strong><Icon i="data"/>保存与版本</strong>
            <div className="sl-actions">{[['exportOpening','开局'],['exportState','当前设定'],['exportText','对话']].map(([op,label])=><Btn i="download" label={'导出'+label} key={op} disabled={!data.tip&&op==='exportText'||op==='exportOpening'&&cfg.mode==='blank'} onClick={()=>download(op)}>{label}</Btn>)}</div>
          </div>
        </div>}
        {tab==='network'&&<div className="sl-modes">
          <button aria-pressed={global} onClick={()=>{setMode('global');show(false)}}><Icon i="network"/>导演全局</button>
          <button aria-pressed={!global} onClick={()=>{drill(chosen||actor)}}><Icon i="person"/>人物视角</button>
        </div>}
        {global&&<GlobalMap data={data} selected={chosen} select={select} drill={drill}/>}
        {tab==='offstage'&&<Viewpoints {...{data,read,roster,Pick,configure,busy}} memory={id=>{pick(id);navigate('memory');findMemory('场外')}} calls={id=>{navigate('inspect');inspect(id)}}/>}
        {tab==='paths'&&<Paths {...{id,read,data,refresh,branch}}/>}
        {tab==='inspect'&&<Inspect {...{data,read,Pick,messageId,request}}/>}
        {editor&&<div className="sl-row sl-tools">
          {tab==='world'?<div className="sl-search sl-space"><Icon i="search" size={17}/><input aria-label="搜索世界书" placeholder="搜索世界书" value={q} onChange={e=>search(e.target.value)}/></div>:roster.length?<Pick label="查看角色" items={roster} value={actor} onChange={a=>{pair("");pick(a)}}/>:<small className="sl-space">可手动建角或让导演安排登场</small>}
          <Btn cls="sl-accent" i={extra?'close':'plus'} label={extra?'收起设定':'补充设定'} onClick={()=>{kindOf(!actor&&tab!=='world'?'role':{actors:'role',network:'relationship',memory:'observation',world:'world'}[tab]);show(!extra)}}/>
        </div>}
        {extra&&<form ref={editorRef} className="sl-group sl-add" onSubmit={note}>
          <Pick label="类型" items={[[ 'role','新角色' ],['world','公共世界'],...(actor?[[ 'observation','私人记忆' ],['profile','个人设定']]:[]),...(peer?[[ 'relationship','关系' ],['address','称呼']]:[])]} value={kind} onChange={kindOf}/>
          {['address','relationship'].includes(kind)&&<Pick label="关系对象" items={others} value={peer} onChange={choose}/>}
          {kind==='address'&&<Pick label="用法" items={[[ 'direct','当面' ],['mention','提及']]} value={use} onChange={usage}/>}
          {kind!=='relationship'&&<input required name={kind==='role'?'name':'slot'} placeholder={kind==='role'?'人物姓名':kind==='address'?'场合，如公司':'条目名，同名更新'}/>}
          <textarea name="text" required placeholder={kind==='relationship'?'对方是我的…':kind==='address'?'多个称呼用顿号隔开':'内容'}/>
          <Btn cls="sl-accent" type="submit" i="check" label="保存设定" disabled={busy}/>
        </form>}
        {tab==='actors'&&actor&&<Profile update={portrait} {...{actor,roster,pick,data,fields,navigate,write,busy}}/>}
        {tab==='memory'&&actor&&<Memory key={actor} initial={memoryQuery} {...{actor,data,read,write}}/>}
        {tab==='network'&&!global&&actor&&<Network key={actor} {...{actor,data,read,pick,addAddress,initialPeer}}/>}
        {tab==='world'&&<Shelf key={data.branch+':'+data.rev} {...{data,read,write,busy}} refresh={()=>refresh(id)}/>}
        {tab==='world'&&<World {...{fields,data,q,write,busy}}/>}
        {tab==='voice'&&<Voice {...{data,roster,configure,write,audio}}/>}
      </div>
    </div>
  </div>
}
function Voice({data,roster,configure,write,audio}){
  const cfg=data.config,[who,set]=useState('@director');
  const selected=cfg.voices[who]||data.defaults[who];
  const listen=data.speech&&audio?(voice,title)=>(
    <Btn i={audio.preview===voice?'stop':'play'} label={(audio.preview===voice?'停止试音 ':'试音 ')+title}
      cls={audio.preview===voice?'sl-live':''} onClick={()=>audio.audition(voice)}/>
  ):null;
  return <div className="sl-voice">
    {audio&&<div className="sl-group">
      <strong><Icon i="speaker"/>自动朗读{audio.playing&&<Btn i="stop" label="停止本次朗读" onClick={audio.stop}/>}</strong>
      {data.speech?<><Choice label="读出新回复" value={audio.mode!=='off'} onChange={yes=>audio.change(yes?'reply':'off')}/>
        {audio.mode!=='off'&&<Choice label="只读角色对白" value={audio.mode==='dialogue'} onChange={yes=>audio.change(yes?'dialogue':'reply')}/>}
        <small>只在当前标签页的这段对话生效。回复完成后按声线依次朗读。跳过玩家输入和内心独白。切换页面或版本会停止。</small>
      </>:<small>先在下方配置 Azure 语音，再开启新回复朗读。</small>}
      {audio.error&&<small role="alert">{audio.error}</small>}
    </div>}
    <div className="sl-group"><strong><Icon i="voices"/>角色声线</strong>
      <Pick label="发声角色" items={[[ '@director','导演' ],['@narrator','旁白'],['@player','玩家'],...roster]} value={who} onChange={set}/>
      <div className="sl-voice-option">
        <Pick label="声线" audition={listen} items={data.voices.map(v=>[v,v.replace('zh-CN-','').replace('Neural','')])} value={selected} onChange={voice=>configure({voices:{...cfg.voices,[who]:voice}})}/>
        {listen?.(selected,'当前声线')}
      </div>
      {listen&&<small>播放固定示例，不会发送剧情内容。点列表里的播放键可先试听，再选用。</small>}
    </div>
    <form className="sl-group" onSubmit={async e=>{
      e.preventDefault();const f=e.currentTarget;if(await write('azure',Object.fromEntries(new FormData(f))))f.elements.key.value='';
    }}>
      <strong><Icon i="speaker"/>Azure 语音 · {data.speech?'已配置':'未配置'}</strong>
      {data.speechWarning&&<small role="alert">{data.speechWarning}</small>}
      <small>手动或自动朗读会把对应文字发送给 Azure，按服务用量计费。语音密钥保存于 DSH 主机，项目共用。</small>
      <input name="region" required placeholder="区域，如 eastasia" defaultValue={data.region}/><input name="key" type="password" required placeholder="语音密钥" autoComplete="off"/>
      <div className="sl-row"><Btn type="submit" i="save" label="保存语音配置"/>{data.speech&&<Btn i="trash" label="清除语音配置" onClick={()=>write('azure',{clear:true})}/>}</div>
    </form>
  </div>
}
