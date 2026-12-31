import React,{useState} from 'react';
import {Icon,Btn} from './icon.jsx';

const labels={role:'角色',world:'世界设定',rule:'导演条目',address:'称呼',relationship:'关系',profile:'个人设定',observation:'手填记忆'};
function makeDraft(data,row){
  const type=row.kind,actor=row.owner;
  const text=row.body||'';
  if(type==='role')return {actor,name:row.name,text:text.split('\n').slice(1).join('\n')};
  if(type==='rule')return {index:row.index,title:row.title,text:row.text,enabled:row.enabled!==false};
  if(type==='address'){
    const {forms,scene,use}=JSON.parse(text);
    return {forms:forms.map(f=>({...f,condition:f.if?JSON.stringify(f.if):''})),scene,use};
  }
  if(type==='relationship'){
    const name=data.actors.find(a=>a.id===row.slot.slice(4))?.name;
    return {text:text.startsWith(name+'是我的')?text.slice(name.length+3):text};
  }
  return {title:row.slot.replace(/^manual\.[^.]+\./,''),text:row.n===0&&type==='world'?text.slice(row.slot.slice(13).length+3):text};
}
export function Manage({row,write,data,busy}){
  const [mode,set]=useState(''),[value,edit]=useState(null),[error,warn]=useState('');
  const type=row.kind,label=labels[type],role=type==='role',addr=type==='address',rule=type==='rule';
  const manual=row.slot?.startsWith('manual.');
  const blocked=busy||data.busy||!data.config.active;
  const open=m=>{warn('');edit({...makeDraft(data,row),branch:data.branch,rev:data.rev});set(m)};
  const action=mode==='remove'?'移除':mode==='reset'?'恢复原值':'保存';
  const patch=p=>edit({...value,...p});
  const stale=value&&(value.rev!==data.rev||value.branch!==data.branch);
  const item=(i,p)=>patch({forms:value.forms.map((f,j)=>i===j?{...f,...p}:f)});
  const save=async e=>{
    e.preventDefault();if(blocked||stale)return;
    let changes=value;
    if(addr&&mode==='edit'){
      try{
        changes={...value,forms:value.forms.map(f=>({name:f.name,when:f.when,...f.condition?.trim()?{if:JSON.parse(f.condition)}:{}}))};
        if(changes.forms.some(f=>'if' in f&&(!f.if||typeof f.if!=='object'||Array.isArray(f.if))))throw Error();
      }catch{return warn('条件请填写 JSON 对象，留空表示不限。')}
    }
    const ok=await write('editSetting',{key:row.key,type,...changes,remove:mode==='remove',reset:mode==='reset'});
    if(ok)set('');else warn('未保存，请检查输入或查看页面上方的提示。');
  };
  const who=id=>data.actors.find(a=>a.id===id)?.name;
  const linked=role&&data.fields.filter(f=>['address','relationship'].includes(f.kind)&&(f.owner===row.owner||f.slot==='tie.'+row.owner||f.kind==='address'&&JSON.parse(f.body).target===row.owner)).length;
  return <div className="sl-manage">
    <div className="sl-row">
      {type==='relationship'&&<small className="sl-space">{who(row.owner)} → {who(row.slot.slice(4))}</small>}
      {type==='observation'&&<small className="sl-space">{row.slot.slice(19)}</small>}
      <Btn label={'编辑'+label} i="edit" disabled={blocked} onClick={()=>open('edit')}/>
      {(role||rule||row.n>0)&&<Btn label={'恢复'+label+'原值'} i="rewind" disabled={blocked} onClick={()=>open('reset')}/>}
      <Btn label={'移除'+label} i="trash" disabled={blocked||role&&row.owner===data.config.player} onClick={()=>open('remove')}/>
    </div>
    {mode&&<form className="sl-setting" onSubmit={save}>
      <strong>{mode==='edit'?'编辑'+label:action+' · '+(row.name||value.title||label)}</strong>
      {mode==='edit'?<>
        {role&&<label>角色名<input required maxLength={40} value={value.name} onChange={e=>patch({name:e.target.value})}/></label>}
        {manual&&<label>条目名<input required maxLength={type==='world'?160:46} value={value.title} onChange={e=>patch({title:e.target.value})}/></label>}
        {addr?<>
          <label>场合<input required maxLength={48} value={value.scene} onChange={e=>patch({scene:e.target.value})}/></label>
          <div className="sl-chips">{[['direct','当面'],['mention','提及']].map(([key,t])=><button key={key} type="button" aria-pressed={value.use===key} onClick={()=>patch({use:key})}>{t}</button>)}</div>
          {value.forms.map((f,i)=><div key={i} className="sl-forms">
            <input aria-label={'称呼 '+(i+1)} placeholder="称呼" required maxLength={32} value={f.name} onChange={e=>item(i,{name:e.target.value})}/>
            <input aria-label={'使用时机 '+(i+1)} placeholder="使用时机" required maxLength={80} value={f.when} onChange={e=>item(i,{when:e.target.value})}/>
            <Btn label={'移除第'+(i+1)+'项称呼'} i="trash" disabled={value.forms.length===1} onClick={()=>patch({forms:value.forms.filter((_,j)=>i!==j)})}/>
            <details><summary>使用条件 {f.condition?'· 已设置':''}</summary>
              <input aria-label={'条件 '+(i+1)} placeholder={'例如 {"旁人":false}'} value={f.condition||''} onChange={e=>item(i,{condition:e.target.value})}/>
              <small>留空不限。条件值支持文字与 true / false。</small></details>
          </div>)}
          <Btn label="增加称呼" i="plus" disabled={value.forms.length>=24} onClick={()=>patch({forms:[...value.forms,{name:'',when:'备选'}]})}>增加称呼</Btn>
        </>:<label>{role?'角色卡正文':type==='relationship'?'对方是我的':'内容'}<textarea required rows={role?9:4} value={value.text} maxLength={role?32000:type==='relationship'?240:type==='observation'?4000:rule||type==='world'?50000:1800} onChange={e=>patch({text:e.target.value})}/></label>}
        {rule&&<button className="sl-choice" type="button" role="switch" aria-checked={value.enabled} onClick={()=>patch({enabled:!value.enabled})}>本分支启用<span/></button>}
      </>:<p>{mode==='remove'?(role?'将从当前阵容移除，并解除 '+linked+' 条关系或称呼与这个角色的世界书关联。保留历史对白、旧版本与原始卡片。':rule?'本分支停用此条目，仍可在此恢复。':'所选设定将从当前分支移除。'):'恢复开局值，开局没有的条目会移除。'}</p>}
      <small>保存会保留原分支。{role?'改名不重写旧对白和卡片正文里的称呼。':''}</small>
      {stale||error?<small role="alert">{stale?'版本已切换，请重新打开。':error}</small>:null}
      <div className="sl-row"><span className="sl-space"/><Btn i="close" label="取消修改" onClick={()=>set('')}>取消</Btn><Btn type="submit" cls="sl-accent" label={action+label} disabled={blocked||stale} i="check">{action}</Btn></div>
    </form>}
  </div>;
}

export function Archive({kind,data,write,disabled}){
  const rows=data.archive?.[kind]||[];
  if(!rows.length)return null;
  return <details className="sl-archive"><summary>已移除 · {rows.length}</summary>
    {rows.map(b=><div key={b.id} className="sl-row"><small className="sl-space">{b.title} · {b.id.slice(0,6)}</small>
      <Btn label={'恢复 '+b.title} i="rewind" disabled={disabled} onClick={()=>write('archive',{kind,book:b.id,remove:false})}>恢复</Btn></div>)}
  </details>;
}
export function Retire({kind,book,data,write,disabled}){
  if(data.archive?.[kind].some(b=>b.id===book.id))return <small>已移除 · 仍在用</small>;
  return <Btn i="trash" disabled={disabled} label={'从资料库移除 '+book.title} onClick={()=>{
    if(window.confirm('从资料库移除「'+book.title+' · '+book.id.slice(0,6)+'」？已使用的会话和分支仍可读取，可在已移除中恢复。'))write('archive',{kind,book:book.id,remove:true});
  }}/>;
}
export function Openings({data,read,write,disabled,select}){
  const [draft,edit]=useState(null),[error,warn]=useState(''),[actor,pick]=useState(0);
  const [raw,setRaw]=useState(null);
  const current=draft?.characters[actor];
  const patch=p=>edit({...draft,characters:draft.characters.map((c,i)=>i===actor?{...c,...p}:c)});
  async function save(e){
    e.preventDefault();warn('');
    try{
      const data=raw===null?{...draft,world:JSON.parse(draft.world)}:JSON.parse(raw);
      const v=await read('importOpening',{data});
      if(v){edit(null);await select(v.book)}
    }catch{warn('请检查开局或条目的 JSON 格式。')}
  }
  return <details className="sl-archive"><summary><Icon i="edit" size={16}/>管理开局</summary>
    {draft?<form className="sl-setting" onSubmit={save}>
      {raw!==null?<label>完整开局 · JSON<textarea rows={18} value={raw} onChange={e=>setRaw(e.target.value)}/><small>改名或移除角色后，请同步检查关系、称呼和世界书里的人员引用。</small></label>:<>
      <label>开局名称<input required maxLength={80} value={draft.title} onChange={e=>edit({...draft,title:e.target.value})}/></label>
      {current&&<><div className="sl-chips">{draft.characters.map((c,i)=><button type="button" key={i} aria-pressed={i===actor} onClick={()=>pick(i)}>{c.name}</button>)}</div>
        <label>角色卡正文<textarea required rows={7} value={current.card} maxLength={32000} onChange={e=>patch({card:e.target.value})}/></label>
        <details key={actor}><summary>开局记忆 · {current.memories?.length||0}</summary>
          {current.memories?.map((m,i)=><div key={i}><div className="sl-row"><span className="sl-space">记忆 {i+1}</span>
            <Btn label={'移除记忆 '+(i+1)} i="trash" onClick={()=>patch({memories:current.memories.filter((_,j)=>i!==j)})}/></div>
            <textarea required aria-label={'开局记忆 '+(i+1)} maxLength={4000} value={m} onChange={e=>patch({memories:current.memories.map((v,j)=>i===j?e.target.value:v)})}/></div>)}
          <Btn i="plus" label="补充开局记忆" onClick={()=>patch({memories:[...current.memories||[],'']})}>补充记忆</Btn>
        </details></>}
      <details><summary>开局世界条目 · JSON</summary><textarea rows={9} aria-label="开局世界条目" value={draft.world} onChange={e=>edit({...draft,world:e.target.value})}/></details>
      <Btn i="edit" label="编辑完整开局" onClick={()=>{
        try{setRaw(JSON.stringify({...draft,world:JSON.parse(draft.world)},null,2));warn('')}
        catch{warn('请检查世界条目的 JSON 格式。')}
      }}>完整开局 · 角色、关系与称呼</Btn></>}
      <small>另存开局保留旧版与正在进行的故事。修改后的卡片可重新设置默认配音。</small>
      {error&&<small role="alert">{error}</small>}
      <div className="sl-row"><Btn label="放弃开局编辑" i="close" onClick={()=>edit(null)}/><Btn type="submit" cls="sl-accent" i="save" label="另存开局" disabled={disabled}>另存开局</Btn></div>
    </form>:data.library.filter(b=>!data.archive.opening.some(x=>x.id===b.id)).map(b=><div className="sl-row" key={b.id}>
      <span className="sl-space">{b.title}<small>{b.characters} 人 · {b.id.slice(0,6)}</small></span>
      <Btn i="edit" label={'编辑开局 '+b.title} disabled={disabled} onClick={async()=>{
        const value=await read('book',{mode:'book:'+b.id});
        if(value){warn('');setRaw(null);pick(0);edit({...value,world:JSON.stringify(value.world,null,2)})}
      }}/>
      <Retire {...{data,write,disabled,book:b}} kind="opening"/>
    </div>)}
    <Archive {...{data,write,disabled}} kind="opening"/>
  </details>;
}
