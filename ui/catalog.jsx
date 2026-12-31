import React,{useEffect,useRef,useState} from 'react';
import {Btn,Icon} from './icon.jsx';
import {Evening,Seal} from './illustration.jsx';
import {markDraft,canDiscard} from './manage.jsx';
import {copyCard,parallelDraft,branchCard} from './roster.mjs';

const covers=[['night','夜航'],['lake','月湖'],['sunset','落日'],['forest','远山']];
const base={cover:covers[0][0],category:'',tags:[],description:'',favorite:false};
const short=id=>id.slice(0,6);
const nameOf=b=>b.title+' · '+short(b.id);

export function useCatalog({tab,read,sessions,mode,tick,running}){
  const [result,set]=useState(),[key,reload]=useState(0);
  const enabled=!!mode&&(tab==='start'&&!running||['setup','stories','templates','world'].includes(tab));
  useEffect(()=>{
    if(!enabled)return;
    let active=true;
    read('catalog',{sessions:tab==='stories'?sessions().slice(0,256):[]}).then(value=>{
      if(active&&value)set({...value,mode});
    });
    return ()=>{active=false};
  },[enabled,tab,tick,mode,key]);
  const value=mode===result?.mode?result:null;
  const index=new Map(value?.labels.map(r=>[r.kind+'/'+r.id,r]));
  return {
    templates:(value?.templates??[]).map(t=>({...t,category:index.get('template/'+t.id)?.category})),sessions:value?.sessions??[],ready:!!value,
    info:(kind,item)=>index.get(kind+'/'+(item.storyId||item.id))??base,
    reload:()=>reload(v=>v+1),
    save:async(kind,item,version,details)=>{
      const v=await read('annotate',{kind,item:item.id,version,details});
      if(v)set(previous=>({...previous,labels:[...(previous?.labels??[]).filter(l=>l.kind!==v.kind||l.id!==v.id),v]}));
      return !!v;
    }
  };
}

function allowLabels(e){
  return canDiscard(e.currentTarget.closest('.sl-library-view,.sl-shelf')?.querySelector('.sl-labels [data-sl-dirty]'));
}

export function useFilter(rows,kind,catalog,label){
  const [term,type]=useState(''),[favorite,only]=useState(false);
  const normalized=term.trim().toLocaleLowerCase();
  const filtered=rows.filter(row=>{
    const m=catalog.info(kind,row);
    return (!favorite||m.favorite)&&[row.name,row.title,row.origin,short(row.id),m.category,m.description,...m.tags].some(x=>x?.toLocaleLowerCase().includes(normalized));
  });
  const controls=<div className="sl-row sl-filters">
    <div className="sl-search sl-space"><Icon i="search" size={16}/><input aria-label={'搜索'+label} placeholder="名称、编号、分类或标签" value={term} onChange={e=>{if(allowLabels(e))type(e.target.value)}}/>{term&&<Btn label="清除筛选" i="close" onClick={e=>{if(allowLabels(e))type('')}}/>}</div>
    <Btn label={'只看收藏的'+label} i="star" aria-pressed={favorite} onClick={e=>{if(allowLabels(e))only(!favorite)}}>收藏</Btn>
  </div>;
  return {filtered,controls,active:!!term||favorite};
}

export function Labels({kind,item,catalog,disabled=false}){
  const [draft,edit]=useState(),[busy,wait]=useState(false);
  const info=catalog.info(kind,item),title=item.name||item.title;
  const save=async(record,rev)=>{
    wait(true);
    try{if(await catalog.save(kind,item,rev,record))edit(null)}finally{wait(false)}
  };
  const blocked=disabled||busy||!catalog.ready;
  return <div className="sl-labels">
    <div className="sl-row">
      <Btn i="star" label={'收藏 '+title} aria-pressed={info.favorite} disabled={blocked||!!draft}
        onClick={()=>save({...info,favorite:!info.favorite},info.rev??0)}/>
      <small className="sl-space">{[info.category,...info.tags.map(t=>'#'+t)].filter(Boolean).join('　')||'未分类'}</small>
      <Btn i="palette" label={'整理 '+title} disabled={blocked||!!draft} onClick={()=>edit({...info,tag:info.tags.join('、')})}>整理</Btn>
    </div>
    {draft&&<form className="sl-setting" onInputCapture={markDraft} onSubmit={e=>{
      e.preventDefault();
      save({...draft,tags:draft.tag.split(/[、,，]/).map(t=>t.trim()).filter(Boolean)},draft.rev??0);
    }}>
      {kind==='opening'&&<div className="sl-chips">{covers.map(([value,title])=><button key={value} type="button" data-cover={value} aria-pressed={draft.cover===value}
        onClick={e=>{e.currentTarget.form.dataset.slDirty='true';edit({...draft,cover:value})}}>{title}</button>)}</div>}
      <label>分类<input maxLength={32} value={draft.category} onChange={e=>edit({...draft,category:e.target.value})}/></label>
      <label>标签<input maxLength={310} placeholder="用顿号分隔，最多 12 个" value={draft.tag} onChange={e=>edit({...draft,tag:e.target.value})}/></label>
      <label>简介<textarea rows={3} maxLength={500} value={draft.description} onChange={e=>edit({...draft,description:e.target.value})}/></label>
      <div className="sl-row">
        <Btn i="close" label="取消整理" onClick={()=>edit(null)}>取消</Btn><span className="sl-space"/>
        <Btn i="check" type="submit" label="保存整理" disabled={blocked} cls="sl-accent">保存</Btn>
      </div>
    </form>}
    {!draft&&info.description&&<p>{info.description}</p>}
  </div>;
}

function download(data){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  a.download=data.title.replace(/[\\/:*?"<>|]/g,'_')+'.story.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function StoryTile({item,catalog,read,write,busy,removed,project,create,open,id,data,navigate}){
  const meta=catalog.info('opening',item),active=data.config.mode==='book:'+item.id;
  const [copy,select]=useState(null),[loading,wait]=useState(false);
  const sessions=catalog.sessions.filter(s=>s.book===item.id);
  async function load(exporting=false){
    wait(true);
    try{
      const v=await read('book',{mode:'book:'+item.id});
      if(!v)return;
      if(exporting)download(v);else select({book:v});
    }finally{wait(false)}
  }
  return <article className="sl-volume-card">
    <header className="sl-jacket" data-cover={meta.cover}>
      <Evening/><small>{active?'当前开局':removed?'已归档':'开局'}　{short(item.id)}</small><strong>{item.title}</strong>
    </header>
    <div className="sl-catalog-body">
      <small>{item.characters} 位角色　·　{item.world} 条世界设定　·　{item.memories} 条初始记忆</small>
      <Labels kind="opening" {...{item,catalog}} disabled={busy}/>
      {!!sessions.length&&<details className="sl-attached"><summary>可用会话 · {sessions.length}<span className="sl-space"/>
        {!!sessions[0].played&&<small>最近 {new Date(sessions[0].played).toLocaleDateString('zh-CN')}</small>}<Icon i="down"/></summary>
        {sessions.map(s=><div key={s.id}>
          <Btn i="fork" label={'打开会话 '+s.id.slice(-6)} onClick={e=>{if(s.id===id)navigate('paths');else if(allowLabels(e))open(s.id)}}>{s.id===id?'当前会话':'会话 '+s.id.slice(-6)} · {s.versions.length} 个分支</Btn>
          <small>{s.versions.map(v=>'V'+v.number+(v.title?' '+v.title:'')).join('　')}</small>
        </div>)}
      </details>}
      <div className="sl-row sl-book-actions">
        {!removed&&<>
          <Btn i="play" label={'用于新项目 '+item.title} cls="sl-accent" onClick={()=>project(item)}>新项目</Btn>
          <Btn i="fork" label={'复制平行故事 '+item.title} disabled={loading||!!copy} onClick={()=>load()}>平行故事</Btn>
        </>}
        <Btn i="download" label={'导出开局 '+item.title} disabled={loading} onClick={()=>load(true)}/>
        <Btn i={removed?'rewind':'list'} label={(removed?'恢复开局 ':'归档开局 ')+item.title} disabled={busy} onClick={e=>{
          if(!allowLabels(e))return;
          if(removed||window.confirm('归档「'+nameOf(item)+'」？已使用的会话仍可继续。'))write('archive',{kind:'opening',book:item.id,remove:!removed});
        }}>{removed?'恢复':'归档'}</Btn>
      </div>
      {copy&&<div className="sl-parallel">
        <strong>复制为独立故事</strong><small>保留角色卡和开局世界条目。可选内容如下，已发生的剧情和私信不会带入。</small>
        {[['memories','开局记忆'],['relations','关系和称呼'],['books','世界书及原接收人'],['portrait','默认头像'],['sound','默认声线']].map(([k,text])=>
          <button key={k} type="button" role="switch" className="sl-choice" disabled={k==='books'&&!copy.book.books?.length} aria-checked={!!copy[k]} onClick={()=>select({...copy,[k]:!copy[k]})}>{text}<span/></button>)}
        <div className="sl-row"><Btn i="close" label="取消平行故事" onClick={()=>select(null)}>取消</Btn><span className="sl-space"/>
          <Btn i="edit" label="编辑平行故事" cls="sl-accent" onClick={()=>create({draft:parallelDraft(copy.book,item.id,copy)})}>编辑副本</Btn></div>
      </div>}
    </div>
  </article>;
}

export function StoryCatalog(props){
  const {data,catalog,navigate}=props;
  const [removed,archive]=useState(false);
  const hidden=new Set(data.archive.opening.map(v=>v.id));
  const recent=new Map(catalog.sessions.slice().reverse().map(s=>[s.book,s.played]));
  const rows=removed?data.archive.opening:data.library.filter(b=>!hidden.has(b.id)).sort((a,b)=>(recent.get(b.id)||0)-(recent.get(a.id)||0));
  const {filtered,controls}=useFilter(rows,'opening',catalog,'故事库');
  return <div className="sl-library-view">
    <div className="sl-row"><strong className="sl-space">{removed?'已归档':'全部开局'} · {filtered.length}</strong>
      <Btn label="故事库归档" i={removed?'left':'list'} onClick={e=>{if(allowLabels(e))archive(!removed)}}>{removed?'返回':'归档'}</Btn>
      <Btn label="管理和导入开局" i="upload" onClick={()=>navigate('setup')}>导入</Btn>
    </div>
    {controls}
    <small>每张封面是一个开局版本，包含角色、起始记忆和世界设定，按最近游玩时间排列。可复用的规则和资料在「更多 → 世界书」管理。</small>
    <div className="sl-catalog-grid">{filtered.map(item=><StoryTile key={item.id} {...props} {...{item,removed}}/>)}</div>
    {!filtered.length&&<div className="sl-view-empty">没有符合条件的开局</div>}
  </div>;
}

function TemplateEditor({initial,read,done,data,Pick}){
  const [name,who]=useState(initial.name||''),[body,change]=useState(initial.card||''),[memories,remember]=useState(initial.memories??[]);
  const [source,choose]=useState(''),[characters,list]=useState([]),[pending,wait]=useState(false);
  const [index,select]=useState(0),form=useRef();
  const from=data.library.filter(b=>!data.archive.opening.some(a=>a.id===b.id));
  useEffect(()=>{form.current?.scrollIntoView({block:'nearest'})},[]);
  async function load(id){
    wait(true);
    try{
      const arr=id==='branch'?data.actors.map(a=>branchCard(data,a.id)).filter(Boolean):(await read('book',{mode:'book:'+id}))?.characters;
      if(arr){choose(id);list(arr);select(0)}
    }finally{wait(false)}
  }
  const [origin,record]=useState({source:initial.source,branch:initial.branch,rev:initial.rev});
  const card=characters[index];
  return <form className="sl-setting sl-template-editor" ref={form} onInputCapture={markDraft} data-sl-dirty={initial.source?'true':undefined}
      onSubmit={async e=>{
        e.preventDefault();wait(true);
        try{
          const result=await read('saveTemplate',{item:initial.item,version:initial.version,...origin,card:{name,card:body,memories}});
          if(result)done(true);
        }finally{wait(false)}
      }}>
    <strong>{initial.item?'编辑模板':'新建模板'}</strong>
    {!initial.item&&<details className="sl-copy"><summary>从故事提取角色</summary>
      <Pick label="提取来源" items={[[ 'branch','当前分支' ],...from.map(b=>[b.id,nameOf(b)])]} value={source} disabled={pending} onChange={load}/>
      {card?<><Pick label="提取角色" items={characters.map((c,i)=>[i,c.name])} value={index} onChange={select}/>
        <Btn label="提取姓名和正文" i="plus" disabled={pending} onClick={()=>{
          if((body||name||memories.length)&&!window.confirm('用所选角色的姓名与正文替换草稿，清空草稿记忆？'))return;
          who(card.name);change(card.card);remember([]);record({source,branch:data.branch,rev:data.rev});form.current.dataset.slDirty='true';
        }}>提取姓名和正文</Btn></>:source&&<small>没有可选人物</small>}
    </details>}
    <label>模板姓名<input required maxLength={40} value={name} onChange={e=>who(e.target.value)}/></label>
    <label>模板正文<textarea required rows={7} maxLength={32000} value={body} onChange={e=>change(e.target.value)}/></label>
    {memories.map((text,i)=><label key={i}>模板记忆 {i+1}<textarea required maxLength={4000} value={text} onChange={e=>remember(memories.map((v,j)=>j===i?e.target.value:v))}/>
      <Btn i="trash" label={'移除模板记忆 '+(i+1)} onClick={()=>{remember(memories.filter((_,j)=>j!==i));form.current.dataset.slDirty='true'}}/></label>)}
    <Btn i="plus" label="添加模板记忆" disabled={memories.length>=100} onClick={()=>{remember([...memories,'']);form.current.dataset.slDirty='true'}}>添加模板记忆</Btn>
    <small>模板仅保存姓名、正文和手填的初始记忆。更改模板不会自动更新任何故事。</small>
    <div className="sl-row"><Btn i="close" label="取消模板" onClick={()=>done(false)}>取消</Btn><span className="sl-space"/>
      <Btn i="save" cls="sl-accent" label="保存模板" type="submit" disabled={pending}>保存模板</Btn></div>
  </form>;
}

export function Templates({catalog,data,read,starter,create,Pick}){
  const [removed,archive]=useState(false),[draft,edit]=useState(starter),[notice,notify]=useState(''),[pending,wait]=useState(false);
  const rows=catalog.templates.filter(t=>t.archived===removed);
  const {filtered,controls}=useFilter(rows,'template',catalog,'角色库');
  async function act(t,op){
    wait(true);notify('');
    try{
      const ref={item:t.id,version:t.rev};
      if(op==='archive'){
        if((removed||window.confirm('归档模板「'+t.name+'」？已复制的角色保持原样。'))&&await read('archiveTemplate',{...ref,remove:!removed}))catalog.reload();
        return;
      }
      const c=await read('template',ref);
      if(!c)return;
      if(op==='edit')edit({...c,...ref});else create(copyCard(c,op==='withMemory'));
    }finally{wait(false)}
  }
  if(draft)return <TemplateEditor {...{data,read,Pick}} initial={draft} done={saved=>{
    edit(null);if(saved){archive(false);notify('已保存到角色库。');catalog.reload()}
  }}/>;
  return <div className="sl-library-view">
    <div className="sl-row">
      <strong className="sl-space">{removed?'已归档':'角色模板'} · {filtered.length}</strong>
      <Btn label="模板归档" i={removed?'left':'list'} onClick={e=>{if(allowLabels(e))archive(!removed)}}>{removed?'返回':'归档'}</Btn>
      <Btn label="新建模板" cls="sl-accent" i="plus" onClick={e=>{if(allowLabels(e)){notify('');edit({})}}}>新建模板</Btn>
    </div>
    {controls}
    {notice&&<small role="status">{notice}</small>}
    <small>在开局编辑器里选择模板，可与同名角色对比，单独替换正文或开局记忆。</small>
    <div className="sl-catalog-grid">{filtered.map(t=><article className="sl-volume-card" key={t.id}>
      <div className="sl-catalog-body">
        <div className="sl-row"><Seal name={t.name}/><strong className="sl-space">{t.name}</strong><small>{short(t.id)} · 第 {t.rev} 版</small></div>
        <small>{t.origin||'独立创建'} · {t.memories} 条开局记忆</small>
        <Labels kind="template" item={t} catalog={catalog} disabled={pending}/>
        <div className="sl-row sl-book-actions">
          {!removed&&<><Btn label={'从模板新建故事 '+t.name} cls="sl-accent" i="fork" disabled={pending} onClick={()=>act(t,'copy')}>新故事</Btn>
            {!!t.memories&&<Btn label={'带记忆使用模板 '+t.name} i="threads" disabled={pending} onClick={()=>act(t,'withMemory')}>带记忆使用</Btn>}
            <Btn label={'编辑模板 '+t.name} i="edit" disabled={pending} onClick={e=>{if(allowLabels(e))act(t,'edit')}}>编辑</Btn></>}
          <Btn label={(removed?'恢复模板 ':'归档模板 ')+t.name} i={removed?'rewind':'list'} disabled={pending} onClick={e=>{if(allowLabels(e))act(t,'archive')}}>{removed?'恢复':'归档'}</Btn>
        </div>
      </div>
    </article>)}</div>
    {!filtered.length&&<div className="sl-view-empty">{catalog.ready?'没有符合条件的角色模板':'正在读取模板…'}</div>}
  </div>;
}
