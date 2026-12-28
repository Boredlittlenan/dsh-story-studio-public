import React,{useState,useRef,useEffect} from 'react';
import {Icon,Btn} from './icon.jsx';
import {importFiles} from '../tavern.mjs';

const fmt='dsh-story/worldbook-v1';
const empty=()=>({title:'',text:'',keys:[],constant:true,scope:'director',enabled:true,performers:['*']});
function source(file,fallback){
  const v=importFiles([file]);
  if(v.format===fmt)return v;
  if(v.format!=='dsh-story/opening-v1')throw Error('请选择独立世界书、酒馆世界书或含导演条目的开局。');
  const world=v.world?.filter(e=>e.scope!=='public');
  return {format:fmt,title:v.title==='导入资料'?fallback:v.title,
    world:file.format?world:world?.map(e=>({...e,performers:['*']}))};
}
function download(data){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  a.download=data.title.replace(/[\\/:*?"<>|]/g,'_')+'.world.json';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}

export function Shelf({data,read,write,refresh,busy}){
  const [links,change]=useState(data.links),[shelf,list]=useState(data.shelf);
  const [draft,edit]=useState(),[index,page]=useState(0),[waiting,wait]=useState(false);
  const [message,notify]=useState(''),file=useRef();
  const disabled=busy||waiting||data.busy;
  const dirty=JSON.stringify(links)!==JSON.stringify(data.links);
  const entry=draft?.world[index];
  useEffect(()=>list(data.shelf),[data.shelf]);
  function patch(values){
    edit({...draft,world:draft.world.map((w,i)=>i===index?{...w,...values}:w)});
  }
  function update(id,actors){
    const rows=links.filter(x=>x.id!==id);
    if(actors)rows.push({id,actors:[...actors].sort()});
    change(rows);
  }
  async function save(value){
    const out=await read('saveWorldbook',{data:value});
    if(!out)return;
    list(out.shelf);
    return out.saved;
  }
  async function upload(e){
    const files=[...e.target.files];e.target.value='';
    if(!files.length)return;
    wait(true);notify('');
    let count=0;
    try{
      for(const f of files){
        if(f.size>4*1024*1024)throw Error('每本书限 4 MiB');
        const value=source(JSON.parse((await f.text()).replace(/^\uFEFF/,'')),f.name.replace(/\.json$/i,''));
        if(!await save(value))return;
        count++;
      }
      notify('已读取 '+count+' 本，重复内容自动复用。勾选后应用到本分支。');
    }catch(err){notify('已读取 '+count+' 本。'+(err instanceof SyntaxError?'请检查 JSON 格式。':err.message))}
    finally{wait(false);refresh()}
  }
  async function open(id){
    wait(true);const v=id?await read('readWorldbook',{book:id}):{title:'',format:fmt,world:[empty()]};
    if(v){edit(v);page(0);notify('')}
    wait(false);
  }
  return <div className="sl-shelf">
    <div className="sl-row">
      <Icon i="book"/><strong>独立书库</strong><small>已启用 {data.links.length} / {shelf.length}</small><div className="sl-space"/>
      <input hidden ref={file} type="file" accept=".json" multiple onChange={upload} aria-label="选择世界书文件"/>
      <Btn i="upload" label="导入世界书" disabled={disabled} onClick={()=>file.current.click()}/>
      <Btn i="write" label="新建世界书" disabled={disabled||!!draft} onClick={()=>open()}/>
    </div>
    <small>书库跨会话共用。选择本局用书，点选可接收提示的角色。未选角色时仅导演可见。</small>
    {data.progress?.map(m=><details className="sl-step" key={m.name}>
      <summary><Icon i={m.done?'check':'motion'} size={17}/><strong>{m.name}</strong><small>{m.done?'已完成':'进行中'}</small><Icon i="down" size={16}/></summary>
      <p>根据本分支里的玩家动作自动记录。仅在识别有误时校正，校正会保留旧版本，不改对白和角色记忆。</p>
      <button className="sl-btn" disabled={disabled||dirty||!data.config.active} onClick={()=>write('setMilestone',{name:m.name,done:!m.done})}>{m.done?'改为未完成':'确认已发生'}</button>
    </details>)}
    {message&&<small role="status">{message}</small>}
    {draft&&<form className="sl-edition" onSubmit={async e=>{
      e.preventDefault();wait(true);const saved=await save({...draft,world:draft.world.map(w=>({...w,keys:w.keys.map(k=>k.trim()).filter(Boolean)}))});wait(false);
      if(saved){edit(null);refresh();notify(saved.added?'新版本已入库，选择后应用。':'已有相同版本，已复用。')}
    }}>
      <label>书名<input value={draft.title} maxLength={80} required onChange={e=>edit({...draft,title:e.target.value})}/></label>
      {(entry.until||entry.after)&&<small>进度条件　{entry.until||entry.after} · {entry.until?'完成前':'完成后'}启用</small>}
      <div className="sl-row">
        <Btn i="left" label="上一条" disabled={!index} onClick={()=>page(index-1)}/><span>{index+1} / {draft.world.length}</span>
        <Btn i="right" label="下一条" disabled={index===draft.world.length-1} onClick={()=>page(index+1)}/>
        <div className="sl-space"/>
        <Btn i="plus" label="增加条目" disabled={!entry.title.trim()||!entry.text.trim()} onClick={()=>{edit({...draft,world:[...draft.world,empty()]});page(draft.world.length)}}/>
        <Btn i="trash" label="移除草稿条目" disabled={draft.world.length<2} onClick={()=>{edit({...draft,world:draft.world.filter((_,i)=>i!==index)});page(Math.max(0,index-1))}}/>
      </div>
      <label>条目标题<input value={entry.title} maxLength={160} required onChange={e=>patch({title:e.target.value})}/></label>
      <label>内容<textarea value={entry.text} maxLength={50000} rows={5} required onChange={e=>patch({text:e.target.value})}/></label>
      <label>主关键词<input placeholder="用逗号分隔" value={entry.keys.join('，')} onChange={e=>patch({keys:e.target.value.split(/[,，]/),...!entry.trigger&&!entry.keys.length&&e.target.value?{constant:false}:{}})}/></label>
      {entry.performers?.length&&!entry.performers.includes('*')?<small>条目范围　{entry.performers.join('、')}。关联只会缩小此范围。</small>:
        <button type="button" className="sl-choice" role="switch" aria-checked={!!entry.performers?.length} onClick={()=>patch({performers:entry.performers?.length?[]:['*']})}>允许关联给指定角色<span/></button>}
      {entry.trigger&&<small>保留原场景条件 · {entry.trigger}</small>}
      {entry.secondaryKeys?.length>0&&<small>附加线索　{entry.secondaryKeys.join('、')}</small>}
      <div className="sl-chips">
        {!entry.trigger&&!entry.secondaryKeys?.length&&<button type="button" aria-pressed={entry.constant} onClick={()=>patch({constant:!entry.constant})}>常驻</button>}
        <button type="button" aria-pressed={entry.enabled} onClick={()=>patch({enabled:!entry.enabled})}>条目启用</button>
      </div>
      <div className="sl-row"><Btn label="放弃草稿" i="close" onClick={()=>edit(null)}/><div className="sl-space"/>
        <button disabled={disabled||draft.world.some(w=>!w.title.trim()||!w.text.trim())} className="sl-btn sl-accent" type="submit"><Icon i="save"/>另存新版本</button>
      </div>
    </form>}
    {shelf.map(b=>{
      const link=links.find(l=>l.id===b.id);
      const allowed=data.actors.filter(a=>a.id!==data.config.player&&(!b.eligible||b.eligible.includes(a.name)));
      const names=data.actors.filter(a=>link?.actors.includes(a.id)).map(a=>a.name);
      return <div className="sl-volume" key={b.id} data-on={!!link}>
        <div className="sl-row">
          <button className="sl-volume-toggle" aria-label={'启用世界书 '+b.title} aria-pressed={!!link} disabled={disabled} onClick={()=>update(b.id,link?null:b.eligible?allowed.map(a=>a.id):[])}>
            <i>{link&&<Icon i="check" size={15}/>}</i>
            <span><strong>{b.title}</strong><small>{b.count} 条 · {b.id.slice(0,6)}{link?' · '+(names.join('、')||'仅导演'):''}</small></span>
          </button>
          <Btn i="edit" label={'查看或另存 '+b.title} disabled={disabled||!!draft} onClick={()=>open(b.id)}/>
          <Btn i="download" label={'导出 '+b.title} onClick={async()=>{const v=await read('readWorldbook',{book:b.id});if(v)download(v)}}/>
        </div>
        {b.eligible&&<small>{b.eligible.length?'仅可关联　'+b.eligible.join('、'):'只供导演使用'}</small>}
        {link&&!!allowed.length&&<div className="sl-chips">{allowed.map(a=>
          <button key={a.id} aria-pressed={link.actors.includes(a.id)} disabled={disabled} onClick={()=>update(b.id,link.actors.includes(a.id)?link.actors.filter(x=>x!==a.id):[...link.actors,a.id])}>{a.name}</button>)}</div>}
      </div>;
    })}
    {dirty&&<div className="sl-row sl-shelf-save">
      <Btn i="close" label="取消关联变更" onClick={()=>change(data.links)}/><small className="sl-space">保留原分支</small>
      <Btn i="check" cls="sl-accent" label="应用到本分支" disabled={disabled||!data.config.active} onClick={()=>write('setWorldLinks',{links})}>应用到本分支</Btn>
    </div>}
  </div>;
}
