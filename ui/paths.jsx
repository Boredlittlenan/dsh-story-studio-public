import React,{useState,useEffect,useRef,useLayoutEffect,useMemo} from 'react';
import {Btn,Icon} from './icon.jsx';
import {pathLayout} from './paths.mjs';
import {canDiscard,markDraft} from './manage.jsx';

const kinds={settings:'设定修订',world:'世界书更新',original:'主线',editMemory:'修改记忆',forget:'删除记忆',rewind:'回退',retry:'重新生成',fork:'新分支',edit:'修改发言',rewrite:'改写正文'};
const title=v=>v.title||kinds[v.action]||'故事版本';
const point=v=>'V'+v.number+' · '+title(v);
const caption={scene:'场景',dialogue:'对白',action:'动作'};
const editable=p=>Object.hasOwn(caption,p.type);

function Diagram({layout,locked,chosen,select,horizontal,detail,toggle,expand}){
  const viewport=useRef(),drag=useRef(),[zoom,scale]=useState(null),[box,resize]=useState({w:0,h:0});
  const {nodes,width,height}=layout;
  const fit=Math.max(.89,Math.min(1,(box.w||width)/width));
  const z=zoom??fit;
  const selected=nodes.find(n=>n.key===chosen)??nodes.find(n=>n.version&&n.active);
  useLayoutEffect(()=>{
    const view=viewport.current;
    const measure=()=>resize({w:view.clientWidth,h:view.clientHeight});
    const observer=new ResizeObserver(measure);
    measure();observer.observe(view);
    return ()=>observer.disconnect();
  },[]);
  function center(target=selected){
    if(!target)return;
    const v=viewport.current;
    v.scrollLeft=target.x*z+82*z-v.clientWidth/2;
    v.scrollTop=target.y*z+41*z-v.clientHeight/2;
  }
  useLayoutEffect(()=>center(),[z,horizontal,detail,box.w,box.h,selected?.key,width,height]);
  const narrow=box.w<450;
  useEffect(()=>{scale(null)},[narrow,horizontal,detail]);
  function down(e){
    if(e.pointerType!=='mouse'||e.button!==0||e.target.closest('button'))return;
    const v=viewport.current;
    v.setPointerCapture(e.pointerId);
    drag.current=[e.clientX+v.scrollLeft,e.clientY+v.scrollTop];
  }
  function move(e){
    if(!drag.current)return;
    viewport.current.scrollLeft=drag.current[0]-e.clientX;
    viewport.current.scrollTop=drag.current[1]-e.clientY;
  }
  return <div className="sl-path-tree">
    <div className="sl-tree-tools">
      <div role="group" aria-label="生长方向">
        <Btn i="vertical" label="从上到下" aria-pressed={!horizontal} onClick={()=>toggle(false)}/>
        <Btn i="horizontal" label="从左到右" aria-pressed={horizontal} onClick={()=>toggle(true)}/>
      </div>
      <Btn i="list" label={detail?'只看分叉':'展开每一轮'} aria-pressed={detail} onClick={expand}>{detail?'逐轮':'概览'}</Btn>
      <span className="sl-space"/>
      <Btn i="minus" label="缩小" disabled={z<=.4} onClick={()=>scale(Math.max(.4,z-.15))}/>
      <button type="button" title="恢复自动缩放" onClick={()=>scale(null)}>{Math.round(z*100)}%</button>
      <Btn i="plus" label="放大" disabled={z>=1.6} onClick={()=>scale(Math.min(1.6,z+.15))}/>
      <Btn i="fit" label="适应全图" onClick={()=>scale(Math.max(.22,Math.min(1,box.w/width,box.h/height)))}/>
      <Btn i="target" label="定位当前分支" onClick={()=>center(nodes.find(n=>n.version&&n.active))}/>
    </div>
    <div className="sl-branches" data-layout={horizontal?'horizontal':'vertical'} ref={viewport} role="group" aria-label="故事树"
      onPointerDown={down} onPointerMove={move} onLostPointerCapture={()=>{drag.current=null}}>
      <div style={{width:Math.ceil(width*z),height:Math.ceil(height*z),position:'relative',margin:'auto',overflow:'hidden'}}>
        <div className="sl-branch-canvas" style={{width,height,transform:'scale('+z+')'}}>
          <svg width={width} height={height} aria-hidden="true">
            {[false,true].map(active=><g key={String(active)} data-active={active}>
              {nodes.map(n=>n.active===active&&n.d&&<path key={n.key} d={n.d}/>)}
            </g>)}
          </svg>
          {nodes.map(n=>{
            const v=n.version,start=n.key==='start',current=v&&n.active;
            const text=start?'故事起点':v?title(v):n.round.label;
            const sub=start?'从这里开始':v?n.round?.reply||n.round?.sample||n.round?.label||'等待第一句':n.round.sample;
            const summary=start?'回到开局节点':(v?'预览 '+point(v):'查看第 '+n.turn+' 轮')+' · '+(sub||text);
            return <button type="button" key={n.key} data-version={v?.number} data-current={current||undefined}
              data-path={n.active} aria-pressed={selected===n} aria-label={summary} title={summary}
              disabled={locked} onClick={()=>select(n)} style={{left:n.x,top:n.y}} className="sl-tree-node">
              <span className="sl-node-meta">{v?<b>V{v.number}</b>:<Icon i={start?'book':n.children.length>1?'fork':'reply'} size={14}/>}
                {start?'开局':'第 '+n.turn+' 轮'}<span className="sl-space"/>
                {current?'当前':n.children.length>1?n.children.length+' 路':v?'预览':''}</span>
              <strong>{text}</strong><span>{sub||'查看本轮'}</span>
            </button>
          })}
        </div>
      </div>
    </div>
  </div>;
}

export function Paths({id,data,read,refresh,branch}){
  const [tree,load]=useState(),[busy,wait]=useState(false),[error,warn]=useState('');
  const [horizontal,orient]=useState(()=>localStorage.getItem('story-tree')==='horizontal'),[detail,expand]=useState(false);
  const [selection,pick]=useState(''),[form,edit]=useState(),[draft,write]=useState(''),[parts,setParts]=useState([]);
  const destination=useRef(),editor=useRef(),root=useRef(),preview=useRef();
  const [candidate,peek]=useState(null),[small,narrow]=useState(false),[list,layoutChoice]=useState(null);
  const compact=list??small;
  useLayoutEffect(()=>{
    const el=root.current;
    if(!el)return;
    const observer=new ResizeObserver(([e])=>narrow(e.contentRect.width<460));
    observer.observe(el);
    return ()=>observer.disconnect();
  },[!!tree]);
  useLayoutEffect(()=>{
    if(candidate)preview.current?.scrollIntoView({block:'nearest'});
  },[candidate]);
  useEffect(()=>{
    let active=true;
    read('tree').then(v=>{
      if(!active||!v)return;
      load(v);
      const target=destination.current;
      pick(target?.branch===v.current&&target.rev===v.rev?target.focus:'');
      destination.current=null;
      edit(null);peek(null);warn('');
    });
    return ()=>{active=false};
  },[id,data.rev]);
  const layout=useMemo(()=>tree&&pathLayout(tree,{horizontal,detail}),[tree,horizontal,detail]);
  if(!tree)return <small>正在读取分支…</small>;
  const proposed=candidate&&tree.versions.find(v=>v.branch===candidate.branch);
  const endpoint=proposed&&layout.rounds.get(candidate.target||proposed.end);
  const end=proposed&&layout.rounds.get(proposed.end);
  const current=tree.versions.find(v=>v.branch===tree.current);
  if(!current)return <small>请先建立故事。</small>;
  const byTurn=tree.nodes.filter(n=>n.selected);
  const start=selection==='start';
  const round=start?undefined:layout.rounds.get(selection||current.end)?.round;
  const number=round?layout.rounds.get(round.answerId).turn:0;
  const chosen=start?'start':round&&round.answerId!==current.end?'r:'+round.answerId:'v:'+current.branch;
  const locked=busy||data.busy||data.rev!==tree.rev||!data.config.active;
  const atEnd=!start&&(!round||round.answerId===current.end);
  const rev=tree.rev;
  function clear(){edit(null);warn('');write('');setParts([])}
  async function act(fn){
    if(locked)return;
    wait(true);warn('');
    try{await fn()}catch(e){warn(e.message)}finally{wait(false)}
  }
  const apply=(op,p={},target='')=>act(async()=>{
    if(!await read(op,{...p,rev})){refresh(id);return}
    clear();
    if(target)destination.current={branch:p.branch,rev:rev+1,focus:target};
    refresh(id);
  });
  function select(n){
    if(!canDiscard(editor.current))return;
    const next=n.version?.branch||(!n.active&&n.round?.destination);
    const target=n.version?'':n.round?.answerId||'start';
    clear();
    if(next&&next!==tree.current){peek({branch:next,target});return}
    peek(null);pick(target);
  }
  const open=mode=>act(async()=>{
    if(form===mode||!canDiscard(editor.current))return;
    clear();
    if(mode==='edit'){
      const result=await read('editSource',{messageId:round.userId,rev});
      if(!result)return;
      write(result.prompt);
    }else if(mode==='rewrite'){
      const result=await read('extra',{messageId:round.answerId,script:true});
      if(!result||result.rev!==rev||result.hidden)return;
      setParts(result.parts.filter(editable).map(({n,i,type,name,text})=>({n,i,type,name,text,original:text})));
    }else if(mode==='renamePath')write(current.title);
    edit(mode);
  });
  const changes=parts.filter(p=>p.remove||p.original!==p.text).map(({n,i,text,remove})=>({n,i,text,remove}));
  const move=target=>{if(canDiscard(editor.current)){clear();pick(target)}};
  const resend=form==='edit'||form==='rewrite';
  const label={jump:'定位轮次',edit:'重演这一轮',rewrite:'保存改写',renamePath:'保存名称',deletePath:'确认删除',forkPath:'新建并采用'}[form];
  function submit(e){
    e.preventDefault();
    if(form==='jump'){
      const i=Number(draft);
      if(!Number.isInteger(i)||i<0||i>byTurn.length||!draft)return warn('请输入 0 到 '+byTurn.length+' 之间的轮次');
      clear();pick(i?byTurn[i-1].answerId:'start');expand(true);
      return;
    }
    if(resend)return act(async()=>{
      await branch(id,form==='edit'?round.userId:round.answerId,rev,true,form==='edit'?draft:changes);
      clear();refresh(id);
    });
    return apply(form,form==='forkPath'?{start,messageId:round?.answerId,title:draft}:{branch:current.branch,title:draft});
  }
  return <section className="sl-group sl-paths" ref={root}>
    <div className="sl-row sl-path-head"><strong>故事分支</strong><span className="sl-space"/>
      <Btn i={compact?'network':'list'} label={compact?'显示故事树':'显示分支列表'} onClick={()=>layoutChoice(!compact)}>{compact?'故事树':'列表'}</Btn>
    </div>
    <small>当前 V{current.number} · 第 {byTurn.length} 轮　共 {tree.versions.length} 个分支</small>
    {compact?<div className="sl-path-list" role="group" aria-label="分支列表">
      {[...tree.versions].reverse().map(v=>{
        const node=layout.rounds.get(v.end),active=v===current;
        return <button key={v.branch} type="button" data-version={v.number} data-current={active||undefined}
          aria-pressed={proposed?proposed===v:active} disabled={locked} onClick={()=>select({version:v})}>
          <span className="sl-space"><strong>{point(v)}</strong><small>第 {node?.turn||0} 轮 · {node?.round.sample||node?.round.reply||'故事起点'}</small></span>
          {active&&<span className="sl-tag">当前</span>}<Icon i="right"/>
        </button>;
      })}
    </div>:<Diagram {...{layout,locked,chosen,select,horizontal,detail}} expand={()=>expand(!detail)}
      toggle={x=>{orient(x);localStorage.setItem('story-tree',x?'horizontal':'vertical')}}/>}
    {proposed?<div className="sl-path-preview" ref={preview}>
      <div className="sl-row"><strong className="sl-space">预览 · {point(proposed)}</strong>
        <Btn label="关闭分支预览" i="close" onClick={()=>peek(null)}/></div>
      <small>{kinds[proposed.action]||'故事版本'} · {end?.turn||0} 轮 · {
        !end?'回到开局':end.shared===end.turn&&end.turn===byTurn.length?'对话轮次相同':
        end.shared?('与当前分支共享前 '+end.shared+' 轮对话'):'从第 1 轮起不同'}</small>
      {candidate.target&&endpoint&&endpoint!==end&&<small>选中的第 {endpoint.turn} 轮</small>}
      <p>{[endpoint?.round.sample,endpoint?.round.reply].filter(Boolean).join('\n')||'暂无公开片段'}</p>
      <small>采用后切换到 V{proposed.number} 的对话、记忆和读信状态。V{current.number} 保留。</small>
      <Btn i="check" cls="sl-accent" label="采用此分支" disabled={locked}
        onClick={()=>apply('choosePath',{branch:proposed.branch},candidate.target)}>采用此分支　V{proposed.number}</Btn>
    </div>:<div className="sl-node-detail">
      <div className="sl-row">
        <strong className="sl-space">{point(current)}</strong>
        <Btn i="write" label="重命名分支" disabled={locked} onClick={()=>open('renamePath')}/>
        <Btn i="trash" label="删除当前分支" disabled={locked||tree.versions.length===1} onClick={()=>open('deletePath')}/>
      </div>
      <div className="sl-row sl-point-nav">
        <Btn i="left" label="上一轮" disabled={locked||!number} onClick={()=>move(byTurn[number-2]?.answerId||'start')}/>
        <button type="button" disabled={locked||!byTurn.length} aria-label="跳转到指定轮次" title="跳转到指定轮次"
          onClick={()=>open('jump')}>{number?'第 '+number+' 轮':'故事起点'}</button>
        <Btn i="right" label="下一轮" disabled={locked||number>=byTurn.length} onClick={()=>move(byTurn[number]?.answerId)}/>
        <span className="sl-space"/>
        {!atEnd&&<Btn i="last" label="回到分支末尾" onClick={()=>move('')}/>}
        <Btn i="fork" label={start?'从开局分出':'从这里分出'} disabled={locked} onClick={()=>open('forkPath')}>分出</Btn>
      </div>
      {round&&<>
        <div className="sl-excerpt"><span>{round.label}</span><Btn i="edit" label="编辑玩家发言" disabled={locked} onClick={()=>open('edit')}/></div>
        {round.sample&&<div className="sl-excerpt"><span>{[round.sample,round.reply].filter(Boolean).join('\n')}</span><Btn i="write" label="编辑本轮正文" disabled={locked} onClick={()=>open('rewrite')}/></div>}
      </>}
      {form&&<form key={form} ref={editor} className="sl-tree-editor" onInputCapture={markDraft}
        data-sl-dirty={!!changes.length||undefined} onSubmit={submit}>
        {form==='jump'?<input autoFocus aria-label="目标轮次" type="number" inputMode="numeric" min="0" max={byTurn.length}
          placeholder={'0 至 '+byTurn.length+' 轮，0 为开局'} value={draft} onChange={e=>write(e.target.value)}/>:
        form==='deletePath'?<p>删除「{point(current)}」并切换到其他分支？其余分支不变，可从「已删除」恢复。</p>:
        form==='edit'?<label>玩家发言<textarea autoFocus value={draft} maxLength={16000} onChange={e=>write(e.target.value)}/></label>:
        form==='rewrite'?parts.map((p,i)=><div key={p.n+':'+p.i}>
          <div className="sl-row"><span className="sl-space">{p.name} {caption[p.type]}{p.remove?' · 将删除':''}</span>
            {p.type!=='scene'&&<Btn i={p.remove?'rewind':'trash'} label={(p.remove?'恢复':'删除')+'这段'+caption[p.type]} onClick={()=>setParts(parts.map((v,j)=>j===i?{...v,remove:!p.remove}:v))}/>}
          </div>
          {!p.remove&&<textarea aria-label={(p.name||'')+caption[p.type]} maxLength={2000} value={p.text} onChange={e=>setParts(parts.map((v,j)=>j===i?{...v,text:e.target.value}:v))}/>}
        </div>):<input autoFocus aria-label="分支名称" placeholder="分支名（可选）" maxLength={60} value={draft} onChange={e=>write(e.target.value)}/>}
        {resend&&<small>{form==='edit'?'用新发言重新生成本轮。':'直接改写公开段落，保留本轮角色与设定变化，不调用模型。'}自动切到新分支，原文和后续保留在原分支。</small>}
        <div className="sl-row"><span className="sl-space"/><Btn i="close" label="取消编辑" onClick={clear}>取消</Btn>
          <Btn i={form==='deletePath'?'trash':'check'} cls="sl-accent" type="submit" label={label}
            disabled={locked||form==='edit'&&!draft.trim()||form==='rewrite'&&(!changes.length||changes.some(p=>!p.remove&&!p.text.trim()))}>{label}</Btn></div>
      </form>}

      {locked&&<small>{!data.config.active?'启用故事后可编辑':data.busy?'正在生成，请稍候…':'正在同步…'}</small>}
    </div>}
    {error&&<span role="alert">{error}</span>}
    {!!tree.removed.length&&<details><summary>已删除 · {tree.removed.length}</summary>
      {tree.removed.map(v=><div className="sl-row" key={v.branch}><span className="sl-space">{point(v)}</span>
        <Btn i="rewind" label={'恢复并采用 V'+v.number} disabled={locked} onClick={()=>canDiscard(editor.current)&&apply('restorePath',{branch:v.branch})}>恢复并采用</Btn>
      </div>)}</details>}
    <small>点其他分支先看预览。选中当前分支的历史轮次，可以从那里分出新剧情。</small>
  </section>;
}
