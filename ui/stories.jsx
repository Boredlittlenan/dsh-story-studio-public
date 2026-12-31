import React,{useState,useRef,useEffect} from 'react';
import {Btn,Icon} from './icon.jsx';
import {Archive,Retire} from './manage.jsx';
import {branchCard,copyCard,canReceive,appendCards,relink,compileDraft,reorder} from './roster.mjs';

const empty=()=>({format:'dsh-story/opening-v1',title:'',characters:[],world:'[]',books:[]});
const label=b=>b.title+' · '+b.id.slice(0,6);

function CopyFrom({data,read,Pick,library,add,templates,draft,sync}){
  const [source,choose]=useState(''),[book,list]=useState(),[index,pick]=useState(0);
  const [waiting,wait]=useState(false),[past,include]=useState(false),[batch,many]=useState(false);
  const [chosen,check]=useState([]),[relations,edges]=useState(false);
  const choices=book?.characters??data.actors.flatMap(a=>{
    const card=branchCard(data,a.id);
    return card?[{...card,actor:a.id}]:[];
  });
  const card=choices[index],template=source.startsWith('template:');
  const same=card&&draft.characters.find(c=>c.name.trim()===card.name);
  const selected=batch?choices.filter((_,i)=>chosen.includes(i)):[card];
  function reset(){include(false);check([]);edges(false)}
  async function load(id){
    if(waiting)return;
    wait(true);
    try{
      if(id.startsWith('template:')){
        const row=templates.find(t=>t.id===id.slice(9));
        const value=row&&await read('template',{item:row.id,version:row.rev});
        if(!value)return;
        list({characters:[value]});
      }else if(id){
        const value=await read('book',{mode:'book:'+id});
        if(!value)return;
        list(value);
      }else list(null);
      choose(id);pick(0);many(false);reset();
    }finally{wait(false)}
  }
  function insert(){
    const cards=selected.map(c=>{
      const copy=copyCard(c,past);
      if(!template)copy.transfer={source:source?{kind:'opening',id:source,index:choices.indexOf(c)}:
        {kind:'branch',branch:data.branch,rev:data.rev,actor:c.actor}};
      return copy;
    });
    add(cards,batch&&relations?book:null);
  }
  return <details className="sl-copy">
    <summary>从其他故事复制角色卡</summary>
    <Pick label="来源故事" disabled={waiting} items={[[ '', '当前分支 · 已保存的角色卡' ],...templates.map(t=>['template:'+t.id,['模板',t.name,t.category,t.id.slice(0,6),'第 '+t.rev+' 版'].filter(Boolean).join(' · ')]),...library.map(b=>[b.id,label(b)])]} value={source} onChange={load}/>
    {card?<>{choices.length>1&&<button type="button" className="sl-choice" role="switch" aria-checked={batch} onClick={()=>{reset();many(!batch)}}>批量挑选<span/></button>}
      {batch?<><div className="sl-row"><strong className="sl-space">已选 {chosen.length} / {choices.length}</strong>
        <Btn i="check" label="全选来源角色" onClick={()=>check(chosen.length===choices.length?[]:choices.map((_,i)=>i))}>{chosen.length===choices.length?'清空':'全选'}</Btn></div>
        <div className="sl-chips sl-multi">{choices.map((c,i)=><button key={i} type="button" aria-pressed={chosen.includes(i)}
          onClick={()=>check(chosen.includes(i)?chosen.filter(n=>n!==i):[...chosen,i])}>{c.name}</button>)}</div>
        {!!book&&<button type="button" className="sl-choice" role="switch" aria-checked={relations} onClick={()=>edges(!relations)}>复制所选人物之间的关系和称呼<span/></button>}
      </>:<>
        <Pick label="来源角色" disabled={waiting} items={choices.map((c,i)=>[i,c.name])} value={index} onChange={i=>{pick(i);include(false)}}/>
        <small className="sl-card-preview">{card.card}</small>
        {same&&<details className="sl-compare" key={source+':'+index}><summary>对比同名角色 · {card.name}</summary>
          <small>目标故事 · 当前草稿</small><p>{same.card}</p>
          <small>所选来源 · {same.card===card.card?'正文相同':'正文不同'}</small><p>{card.card}</p>
          {same.card!==card.card&&<Btn i="edit" label="采用来源正文" onClick={()=>sync(same,{card:card.card})}>仅替换正文</Btn>}
          {book&&!!card.memories?.length&&<details>
            <summary>比较开局记忆 · 目标 {same.memories?.length||0} 条，来源 {card.memories.length} 条</summary>
            <small>目标故事</small><p>{same.memories?.join('\n')||'暂无开局记忆'}</p>
            <small>所选来源</small><p>{card.memories.join('\n')}</p>
            <Btn i="threads" label="采用来源记忆" onClick={()=>sync(same,{memories:[...card.memories]})}>仅替换开局记忆</Btn>
          </details>}
          <small>替换只影响当前草稿，保存时另存版本。</small>
        </details>}
      </>}
      {selected.some(c=>c.memories?.length)&&<button type="button" className="sl-choice" role="switch" aria-checked={past} onClick={()=>include(!past)}>同时复制开局记忆（{selected.reduce((n,c)=>n+(c.memories?.length??0),0)}）<span/></button>}
      <Btn cls="sl-accent" disabled={waiting||!selected.length} label={batch?'批量复制角色卡':'复制角色卡 '+card.name} i="plus" onClick={insert}>{batch?'复制所选 '+chosen.length+' 人':'复制「'+card.name+'」'}</Btn>
    </>:<small>这里没有角色，请选择其他来源。</small>}
    <small>默认只取姓名和卡片正文。私信、经历和用书不会复制。请检查正文里提到的旧设定。</small>
  </details>;
}

function Volumes({data,read,Pick,draft,patch,waiting,wait}){
  const [selected,select]=useState('');
  const shelf=data.shelf.filter(b=>!data.archive.book.some(x=>x.id===b.id));
  const books=draft.books??[];
  const available=shelf.filter(b=>!books.some(v=>v.title===b.title));
  const current=available.find(b=>b.id===selected)??available[0];
  async function attach(){
    wait(true);
    const book=await read('readWorldbook',{book:current.id});
    wait(false);
    if(book)patch({books:[...books,{...book,actors:[]}]});
  }
  const names=[...new Set(draft.characters.map(c=>c.name.trim()).filter(Boolean))];
  return <div className="sl-volumes">
    <strong>开局用书 · {books.length} / 24</strong>
    <small>可为同一人勾选多本。默认仅导演可用，角色还须满足条目范围。</small>
    {books.map((b,i)=><div className="sl-volume" key={i}>
      <div className="sl-row"><strong className="sl-space">{b.title}</strong>{books.length>1&&<><Btn i="up" disabled={!i||waiting} label={'提前 '+b.title} onClick={()=>patch({books:reorder(books,i,-1)})}/><Btn i="down" disabled={i===books.length-1||waiting} label={'推后 '+b.title} onClick={()=>patch({books:reorder(books,i,1)})}/></>}<Btn i="close" disabled={waiting} label={'取消挂载 '+b.title} onClick={()=>patch({books:books.filter(v=>v!==b)})}/></div>
      <small>{b.world.length} 条 · {b.actors.join('、')||'仅导演'}</small>
      <div className="sl-chips">{names.filter(n=>canReceive(b,n)).map(n=><button key={n} type="button" disabled={waiting}
        aria-label={b.title+' 关联 '+n} aria-pressed={b.actors.includes(n)} onClick={()=>{
          const actors=b.actors.includes(n)?b.actors.filter(x=>x!==n):[...b.actors,n];
          patch({books:books.map(v=>v===b?{...v,actors}:v)});
        }}>{n}</button>)}</div>
    </div>)}
    {current&&books.length<24?<div className="sl-row">
      <Pick label="从独立书库选书" value={current.id} items={available.map(b=>[b.id,label(b)])} disabled={waiting} onChange={select}/>
      <Btn label="挂载世界书" i="plus" disabled={waiting} onClick={attach}>挂载</Btn>
    </div>:!shelf.length?<small>可先保存开局，再到「世界书」新建或导入独立书。</small>:null}
  </div>;
}

export function Openings({data,read,write,disabled,select,Pick,starter,templates=[],saved}){
  const [draft,edit]=useState(()=>starter?.draft??(starter?{...empty(),characters:[starter]}:null));
  const [original,base]=useState(null),[actor,pick]=useState(0),[error,warn]=useState('');
  const [raw,setRaw]=useState(null),[waiting,wait]=useState(false);
  const editor=useRef();
  const library=data.library.filter(b=>!data.archive.opening.some(x=>x.id===b.id));
  const fresh=!original,current=draft?.characters[actor];
  const added=actor>=(original?.characters.length??0);
  const dirty=draft&&(raw!==null||(fresh?!!(draft.title||draft.characters.length||draft.books.length||draft.world!=='[]'):draft!==original));
  useEffect(()=>{if(draft)editor.current?.scrollIntoView({block:'nearest'})},[!!draft]);
  useEffect(()=>{if(error)editor.current?.querySelector('[role=alert]')?.scrollIntoView({block:'center'})},[error]);
  function begin(value){
    base(value);edit(value||empty());setRaw(null);pick(0);warn('');
  }
  function patch(changes){
    warn('');edit(prev=>({...prev,...changes}));
  }
  function update(changes){
    const characters=draft.characters.map((c,i)=>i===actor?{...c,...changes}:c);
    if(changes.name!==undefined&&changes.name.trim()!==current.name.trim()){
      const name=changes.name.trim();
      if(characters.some((c,i)=>i!==actor&&c.name.trim()===name))return warn('角色姓名不能重复，请先选择其他名字。');
      try{patch({characters,...relink(draft,current.name.trim(),name)})}catch(e){warn(e.message)}
    }else patch({characters});
  }
  function add(cards,source){
    try{
      const changes=appendCards(draft,cards,source);
      pick(draft.characters.length);patch(changes);
    }catch(e){warn(e.message)}
  }
  function sync(card,changes){
    if(!window.confirm('替换「'+card.name+'」的'+(changes.card?'卡片正文':'开局记忆')+'？其余设定保持不变。'))return;
    pick(draft.characters.indexOf(card));
    patch({characters:draft.characters.map(c=>c===card?{...c,...changes}:c)});
  }
  function remove(){
    if(!window.confirm('移除草稿中的这张卡、相关关系、称呼和用书选择？仅面向此人或指定其完成动作的开局条目将停用。来源故事不变。'))return;
    try{
      patch({characters:draft.characters.filter(c=>c!==current),...relink(draft,current.name.trim(),null)});
      pick(Math.max(0,actor-1));
    }catch(e){warn(e.message)}
  }
  function compile(){
    const value=raw===null?compileDraft(draft):{data:JSON.parse(raw),personal:[]};
    if(!fresh&&value.data.storyId!==original.storyId)throw Error('另存版本不能变更故事标识。请用「新建故事」制作独立副本。');
    return value;
  }
  async function save(e){
    e.preventDefault();
    if(waiting||disabled)return;
    wait(true);warn('');
    try{
      const {data:value,personal}=compile();
      const v=await read('importOpening',{data:value,newStory:fresh,...fresh&&personal.length?{personal}:{}});
      if(!v){warn('没有保存，请查看上方的校验提示。');return}
      edit(null);await select(v.book,fresh?value.title.trim():'');
      if(fresh)saved('已独立保存「'+value.title.trim()+'」。'+(personal.length?'已复制 '+v.copied+' 项头像或声线，未设置的项目会略过。':'')+'可以在下方新建项目。');
    }catch(err){warn(err instanceof SyntaxError?'请检查开局或条目的 JSON 格式。':err.message)}
    finally{wait(false)}
  }
  if(!draft)return <>
    <Btn label="新建故事" cls="sl-new-story" i="plus" disabled={disabled||waiting} onClick={()=>begin(null)}>新建故事 · 复制角色卡</Btn>
    <details className="sl-archive"><summary><Icon i="edit" size={16}/>管理开局</summary>
      {library.map(b=><div className="sl-row" key={b.id}>
        <span className="sl-space">{b.title}<small>{b.characters} 人 · {b.id.slice(0,6)}</small></span>
        <Btn i="edit" label={'编辑开局 '+b.title} disabled={disabled||waiting} onClick={async()=>{
          wait(true);const value=await read('book',{mode:'book:'+b.id});wait(false);
          if(value)begin({...value,world:JSON.stringify(value.world,null,2)});
        }}/>
        <Retire {...{data,write,disabled,book:b}} kind="opening"/>
      </div>)}
      <Archive {...{data,write,disabled}} kind="opening"/>
    </details>
  </>;
  return <form ref={editor} className="sl-setting sl-stories" data-sl-dirty={dirty||undefined} onSubmit={save}>
    <div className="sl-row"><strong className="sl-space">{fresh?'新建独立故事':'编辑开局副本'}</strong>
      <Btn label="放弃开局编辑" i="close" disabled={waiting} onClick={()=>edit(null)}>取消</Btn></div>
    {error&&<small role="alert">{error}</small>}
    {raw!==null?<label>完整开局 · JSON<textarea rows={18} value={raw} onChange={e=>setRaw(e.target.value)}/><small>改名或移除角色后，请同步检查关系、称呼和世界书里的人员引用。</small></label>:<>
      <label>开局名称<input required maxLength={80} value={draft.title} onChange={e=>patch({title:e.target.value})}/></label>
      <div className="sl-row"><strong className="sl-space">角色卡 · {draft.characters.length}</strong>
        <Btn i="plus" label="添加空白角色卡" onClick={()=>add([{name:'',card:'',memories:[]}])}>空白卡</Btn></div>
      <CopyFrom {...{data,library,read,Pick,add,templates,draft,sync}}/>
      {current&&<>
        <div className="sl-chips">{draft.characters.map((c,i)=><button type="button" key={i} aria-pressed={i===actor} onClick={()=>pick(i)}>{c.name||'未命名'}</button>)}</div>
        {added&&<div className="sl-row">
          <input className="sl-space" aria-label="副本姓名" placeholder="角色姓名" required maxLength={40} value={current.name} onChange={e=>update({name:e.target.value})}/>
          <Btn label="移除草稿角色" i="trash" onClick={remove}/>
        </div>}
        <label>角色卡正文<textarea required rows={7} value={current.card} maxLength={32000} onChange={e=>update({card:e.target.value})}/></label>
        {fresh&&current.transfer&&<div className="sl-transfer">
          {['portrait','sound'].map(field=><button key={field} type="button" role="switch" className="sl-choice" aria-checked={!!current.transfer[field]}
            onClick={()=>update({transfer:{...current.transfer,[field]:!current.transfer[field]}})}>{field==='portrait'?'复制头像':'复制声线'}<span/></button>)}
          <small>{current.transfer.source.kind==='branch'?'读取当前分支使用的本局设置或默认值。':'读取来源开局的角色默认值。'}保存后独立修改。</small>
        </div>}
        <details key={actor}><summary>开局记忆 · {current.memories?.length||0}</summary>
          {current.memories?.map((m,i)=><div key={i}><div className="sl-row"><span className="sl-space">记忆 {i+1}</span>
            <Btn label={'移除记忆 '+(i+1)} i="trash" onClick={()=>update({memories:current.memories.filter((_,j)=>i!==j)})}/></div>
            <textarea required aria-label={'开局记忆 '+(i+1)} maxLength={4000} value={m} onChange={e=>update({memories:current.memories.map((v,j)=>i===j?e.target.value:v)})}/></div>)}
          <Btn i="plus" label="补充开局记忆" onClick={()=>update({memories:[...current.memories||[],'']})}>补充记忆</Btn>
        </details>
      </>}
      <Volumes {...{data,read,Pick,draft,patch,waiting,wait}}/>
      <details><summary>开局世界条目 · JSON</summary><textarea rows={9} aria-label="开局世界条目" value={draft.world} onChange={e=>patch({world:e.target.value})}/></details>
      <Btn i="edit" label="编辑完整开局" onClick={()=>{
        try{
          const value=compile();
          if(value.personal.length&&!window.confirm('完整 JSON 不含头像与声线。切换后将放弃这两项复制选择，继续吗？'))return;
          setRaw(JSON.stringify(value.data,null,2));warn('');
        }
        catch{warn('请检查世界条目的 JSON 格式。')}
      }}>完整开局 · 角色、关系与称呼</Btn>
    </>}
    <small>{fresh?'独立保存，不切换本局。复制的卡可以修改，头像和默认声线单独设置。':'另存为新版本，旧版与正在进行的故事不变。'}</small>
    <Btn type="submit" cls="sl-accent" i="save" label={fresh?'保存独立故事':'另存开局'} disabled={disabled||waiting}>{fresh?'保存独立故事':'另存开局'}</Btn>
  </form>;
}
