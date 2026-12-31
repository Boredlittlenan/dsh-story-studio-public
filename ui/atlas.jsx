import React,{useState,useRef,useEffect} from 'react';
import {Icon,Btn} from './icon.jsx';
import {Manage,canDiscard,markDraft} from './manage.jsx';
import {Seal} from './illustration.jsx';

export const category=label=>/父|母|爸|妈|爹|兄|姊|哥|姐|弟|妹|女儿|儿子|侄|姨|叔|舅|婶|孙|爷|奶|妻|夫|亲属|长辈|表亲/.test(label)?'kin':
  /同事|助理|负责人|家政|服务员|仆|雇|上司|下属|工作|员工|领导|学生|老师|同学|客户|同僚/.test(label)?'work':'other';
export const kinds={kin:'家人',work:'工作与学业',other:'其他往来'};
const unique=a=>[...new Set(a)];

function Address({item:e,byId,read,rev,data,write,busy}){
  const [history,set]=useState(null);
  const token=useRef(0);
  useEffect(()=>{token.current++;set(null)},[rev]);
  async function toggle(){
    const current=++token.current;
    if(history){set(null);return}
    const res=await read('addressLog',{actor:e.owner,target:e.target,use:e.use,scene:e.scene});
    if(token.current===current)set(res?.rows);
  }
  return <div className="sl-rule">
    <div className="sl-row"><strong>{byId(e.owner)}</strong><Icon i="arrow" size={15}/><strong>{byId(e.target)}</strong><span className="sl-space"/>
      <Btn i="rewind" label="称呼沿革" aria-expanded={!!history} onClick={toggle}/>
    </div>
    <small>{e.scene} · {e.use==='direct'?'当面':'转述'}</small>
    {e.forms.map(f=><div key={f.name} className="sl-facet"><b>{f.name}</b><small>{f.when}</small></div>)}
    <Manage row={e} {...{data,write,busy}}/>
    {!history&&e.reason&&<p className="sl-basis">{e.reason}</p>}
    {history&&<div className="sl-log">{history.map(r=><article key={r.key}><small>{r.n?'第 '+r.n+' 条记录':'开局'}</small><strong>{r.forms.map(f=>f.name).join(' / ')}</strong>{r.reason&&<p>{r.reason}</p>}</article>)}</div>}
  </div>
}

export function Network({actor,data,read,write,busy,pick,addAddress,initialPeer}){
  const detail=useRef();
  const [selected,select]=useState(initialPeer||''),[page,go]=useState(null),[list,setList]=useState(false);
  const byId=id=>data.actors.find(a=>a.id===id)?.name||'未知';
  const links=data.fields.filter(e=>e.kind==='relationship'||e.kind==='address').map(e=>{
    const d=e.kind==='address'?JSON.parse(e.body):{};
    return {...e,...d,target:d.target||e.slot.slice(4)}
  }).filter(e=>e.owner===actor||e.target===actor);
  const relation=(a,b)=>links.find(r=>r.owner===a&&r.target===b&&!r.forms)?.body.replace(byId(b)+'是我的','');
  const peers=unique(links.map(e=>e.owner===actor?e.target:e.owner)).map(id=>{
    const forward=relation(actor,id),reverse=relation(id,actor);
    const rules=links.filter(e=>e.forms&&(e.owner===id||e.target===id));
    const type=category([forward,reverse].join(' '));
    const label=forward||(!reverse?'仅有称呼':'我是'+reverse);
    return {id,forward,reverse,rules,label,type};
  }).sort((a,b)=>Number(!!b.rules.length)-Number(!!a.rules.length));
  if(!peers.length)return <div className="sl-empty"><Icon i="network" size={29}/>还没有与{byId(actor)}相关的关系或称呼<small>点右上角加号补充，也可以随剧情建立。</small></div>;
  const last=Math.floor((peers.length-1)/8),group=Math.min(last,page??Math.max(0,Math.floor(peers.findIndex(e=>e.id===initialPeer)/8)));
  const items=peers.slice(group*8,group*8+8);
  const current=items.find(e=>e.id===selected)||items[0];
  const points=items.map((entry,i)=>{
    const theta=items.length===1?0:items.length===2?Math.PI*i:Math.PI*2*i/items.length-Math.PI/2+(items.length%2?0:Math.PI/items.length);
    const x=items.length===1?76:50+37*Math.cos(theta),y=50+38*Math.sin(theta);
    return {...entry,x,y};
  });
  const cx=items.length===1?24:50;
  const choose=id=>{if(id!==current.id&&canDiscard(detail.current))select(id)};
  const move=n=>{if(canDiscard(detail.current))go(n)};
  return <div className="sl-network">
    <section className="sl-graph">
      <div className="sl-row sl-graph-title"><strong>人物关系</strong><small>{peers.length} 人</small><span className="sl-space"/>
        {last>0&&<><Btn i="left" label="上一组" onClick={()=>move(group-1)} disabled={!group}/><small>{group+1} / {last+1}</small><Btn i="right" label="下一组" onClick={()=>move(group+1)} disabled={group>=last}/></>}
        <Btn i={list?'network':'list'} label={list?'显示关系图':'显示关系列表'} onClick={()=>setList(!list)}/>
      </div>
      {list?<div className="sl-peers">{items.map(e=><button key={e.id} aria-pressed={current.id===e.id} onClick={()=>choose(e.id)}><Seal name={byId(e.id)}/><strong>{byId(e.id)}</strong><span className="sl-space"/><small>{e.label}</small><Icon i="right" size={15}/></button>)}</div>:
      <div className="sl-map" data-size={items.length}>
        <svg className="sl-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {points.map(({id,x,y,type})=><g key={id} data-kind={type} data-chosen={current.id===id}>
            <path d={'M'+cx+' 50 Q'+((cx+x)/2+(50-y)*.21)+' '+((50+y)/2+(x-cx)*.21)+' '+x+' '+y} fill="none" vectorEffect="non-scaling-stroke"/>
          </g>)}
        </svg>
        <div className="sl-center" style={{left:cx+'%'}}><span>{byId(actor)}</span></div>
        {points.map(({id,x,y,label,type})=><button key={id} className="sl-node" style={{left:x+'%',top:y+'%'}} title={byId(id)+' · '+label} aria-pressed={current.id===id} data-kind={type} onClick={()=>choose(id)}>
          <Seal name={byId(id)}/><strong>{byId(id)}</strong><small>{label}</small>
        </button>)}
      </div>}
      <div className="sl-legend">{unique(items.map(e=>e.type)).map(t=><small key={t} data-kind={t}><i/>{kinds[t]}</small>)}</div>
    </section>
    <section className="sl-pair" key={current.id} ref={detail}>
      <div className="sl-row"><strong>关系与称呼</strong><span className="sl-space"/><Btn label={'补充对'+byId(current.id)+'的称呼'} i="write" onClick={()=>addAddress(current.id)}/><Btn label={'切换到'+byId(current.id)+'的视角'} i="flip" onClick={()=>pick(current.id)}/></div>
      <div className="sl-edge">
        <div><Seal name={byId(actor)}/><strong>{byId(actor)}</strong></div>
        <div className="sl-arcs">{!current.forward&&!current.reverse?<small>关系待定</small>:[current.forward,current.reverse].map((label,i)=><div key={i} title={label||'还没有关系设定'}>{label||'未设定'}<i/></div>)}</div>
        <button title={'查看'+byId(current.id)+'的关系'} onClick={()=>pick(current.id)}><Seal name={byId(current.id)}/><strong>{byId(current.id)}</strong></button>
      </div>
      {links.filter(e=>e.kind==='relationship'&&(e.owner===current.id||e.target===current.id)).map(row=><Manage key={row.key} {...{row,data,write,busy}}/>)}
      {current.rules.map(e=><Address key={e.key} {...{item:e,byId,read,rev:data.rev,data,write,busy}}/>)}
      {!current.rules.length&&<small className="sl-no-terms">还没有记录这两人的称呼。</small>}
    </section>
  </div>
}

const marks={speech:'reply',action:'motion',observation:'scene',hearsay:'letter',thought:'thought',relationship:'network',world:'book',profile:'person',promise:'star'};
function Highlight({body,query}){
  const q=query.trim();
  if(!q||!body.includes(q))return body;
  return body.split(q).map((s,i)=><React.Fragment key={i}>{i>0&&<mark>{q}</mark>}{s}</React.Fragment>);
}
export function Memory(props){
  const {data,actor}=props;
  const [open,enter]=useState(false),panel=useRef();
  const who=data.actors.find(a=>a.id===actor)?.name;
  if(!open)return <section className="sl-group sl-reader-gate">
    <strong><Icon i="lock"/>{who}的私人记忆</strong>
    <p>这里可能包含玩家没有亲历的事。进入导演视角后，可以检索这个人的记录和来源。</p>
    <Btn i="eye" label="查看私人记忆" cls="sl-accent" onClick={()=>enter(true)}>查看私人记忆</Btn>
  </section>;
  return <div ref={panel}>
    <div className="sl-row sl-memory-scope"><strong className="sl-space">导演视角 · {who}</strong>
      <Btn label="收起私人记忆" i="hidden" onClick={()=>{if(canDiscard(panel.current))enter(false)}}>收起</Btn></div>
    <Records {...props}/>
  </div>;
}
function Commitments({data,read,write,actor,editor}){
  const [items,show]=useState(null),[waiting,wait]=useState(false);
  const {branch,rev}=data;
  useEffect(()=>{
    let active=true;
    read('commitments',{branch,actor,perspective:'director'}).then(v=>{
      if(active&&v?.rev===rev)show(v.items);
    });
    return ()=>{active=false};
  },[actor,branch,rev]);
  async function dismiss(item){
    if(!canDiscard(editor.current)||!window.confirm('停止跟进这项约定？原话和记忆仍会保留，旧分支可以恢复。'))return;
    wait(true);
    try{await write('dismissCommitment',{branch,actor,key:item.key,rev})}finally{wait(false)}
  }
  if(!items?.length)return null;
  return <details className="sl-promises">
    <summary><Icon i="threads"/><strong className="sl-space">待跟进的约定 · {items.length}</strong><Icon i="down"/></summary>
    <small>根据本人的发言和发信识别，最多保留 32 项供核对。停止跟进只会关闭这条提醒。</small>
    {items.map(item=><article key={item.key}>
      <div className="sl-row"><strong className="sl-space">{item.report?'答应报信':'约定'}{item.peer?' · '+item.peer:''}</strong>
        <small>{item.private?'私信':'现场'} · #{item.n}</small></div>
      <p>{item.body}</p>
      <div className="sl-row">
        <small className="sl-space">{item.condition?'条件线索 · '+item.condition:'需要本人核对'}</small>
        <Btn i="check" disabled={waiting||data.busy||!data.config.active} label={'停止跟进 #'+item.n} onClick={()=>dismiss(item)}>停止跟进</Btn>
      </div>
    </article>)}
  </details>;
}

function Records({data,read,write,actor,initial,remember}){
  const [query,setQuery]=useState(initial),[page,go]=useState(0),[hits,show]=useState(),[edit,change]=useState();
  const [dense,toggle]=useState(true);
  const anchor=useRef(),editor=useRef();
  useEffect(()=>{
    let stale=false;
    const t=setTimeout(()=>{read('search',{actor,query,offset:page*20}).then(v=>{
      if(!v||stale)return;
      if(page&&!v.rows.length)go(page-1);else show({...v,query,page});
    })},110);
    return ()=>{stale=true;clearTimeout(t)};
  },[actor,data.rev,data.config.thoughts,query,page]);
  const filter=(q,reveal=false)=>{
    if(!canDiscard(editor.current))return;
    go(0);setQuery(q);remember(q);change(null);
    if(reveal)scroll();
  };
  const move=n=>{if(canDiscard(editor.current)){change(null);go(n);scroll()}};
  const stale=edit&&(edit.branch!==data.branch||edit.rev!==data.rev);
  function forget(r){
    if(!canDiscard(editor.current))return;
    const name=data.actors.find(a=>a.id===actor)?.name;
    if(window.confirm('让「'+name+'」忘记这条记忆吗？将保留原分支，其他角色的记忆和原始记录不变。')){
      change(null);
      write('deleteMemory',{actor,key:r.key});
    }
  }
  const scroll=()=>anchor.current?.scrollIntoView({block:'nearest',behavior:'instant'});
  async function save(e,r){
    e.preventDefault();
    if(stale)return;
    const f=new FormData(e.target);
    const terms=k=>f.get(k).split(/[、,，\n]/u).map(s=>s.trim()).filter(Boolean);
    const payload={actor,key:r.key,text:f.get('body')};
    for(const k of ['words','tags'])if(f.get(k)!==r[k].join('、'))payload[k]=terms(k);
    if(await write('editMemory',payload))change(null);
  }
  const rows=hits?.rows||[],counts=new Map(),groups=new Map();
  for(const row of rows){
    for(const w of unique(row.words))counts.set(w,(counts.get(w)||0)+1);
    if(!groups.has(row.n))groups.set(row.n,[]);
    groups.get(row.n).push(row);
  }
  const topics=[...counts].filter(([word,n])=>n>1&&!/^(轻轻|我在|一个|大家|旁边|前面|就把|就在|那边|这里|刚才|一下|这次|看着|看向|说的|有点|知道|起来|这样|抬手|我们|自己)$/.test(word)).sort((a,b)=>b[1]-a[1]).slice(0,6);
  return <>
    <Commitments key={data.rev} {...{actor,read,write,data,editor}}/>
    <div className="sl-memories">
    <div className="sl-index" ref={anchor}>
      <div className="sl-search"><Icon i="search"/><input aria-label="检索记忆" placeholder="搜索记忆、关键词、标签" maxLength={500} value={query} onChange={e=>filter(e.target.value)}/>{query&&<Btn label="清空搜索" i="close" onClick={()=>filter('')}/>}</div>
      {!!topics.length&&<div className="sl-topics"><strong><Icon i="threads" size={16}/>本页线索</strong><div className="sl-chips">{topics.map(([w,n])=><button key={w} aria-pressed={query===w} onClick={()=>filter(query===w?'':w)}>{w}<span>{n}</span></button>)}</div></div>}
    </div>
    <div>
      <div className="sl-row sl-section"><strong>记忆脉络</strong><small>{query?'检索结果':'最近记录'}</small><span className="sl-space"/><Btn i={dense?'text':'list'} label={dense?'展开详情':'精简显示'} aria-pressed={dense} onClick={()=>toggle(!dense)}/></div>
      <div className="sl-timeline">{[...groups].map(([n,group])=><article key={n}>
        <div className="sl-row sl-moment"><strong>{n?'# '+n:'开局'}</strong><span>{unique(group.map(r=>r.speaker).filter(Boolean)).join('、')||'记忆记录'}</span><span className="sl-space"/><small>{group.length} 条</small></div>
        {[...group].reverse().map(r=><div key={r.key} className="sl-fragment">
          <div className="sl-row"><Icon i={marks[r.kind]||'text'} size={15}/><small>{r.tags.join(' · ')}{r.edited?' · 已编辑':''}</small><span className="sl-space"/>
            <Btn i="edit" label="编辑记忆" onClick={()=>{
              if(edit?.key!==r.key&&canDiscard(editor.current))change({key:r.key,branch:data.branch,rev:data.rev});
            }}/><Btn i="trash" label="删除记忆" onClick={()=>forget(r)}/>
          </div>
          {edit?.key===r.key?<form ref={editor} onInputCapture={markDraft} onSubmit={e=>save(e,r)}>
            <textarea name="body" required aria-label="记忆内容" maxLength={r.limit} defaultValue={r.body}/>
            <label>关键词<input name="words" defaultValue={r.words.join('、')}/></label>
            <label>标签<input name="tags" defaultValue={r.tags.join('、')}/></label>
            <div className="sl-row"><small>{stale?'版本已变化，请复制草稿后重新编辑。':'只修改该角色的记忆。用顿号分隔，修改正文时重建索引'}</small><span className="sl-space"/><Btn label="取消" i="close" onClick={()=>change(null)}/><Btn i="check" type="submit" label="保存记忆" disabled={stale||data.busy}/></div>
          </form>:<><p><Highlight body={r.body} query={hits.query}/></p>
            <details className="sl-sheet-source"><summary>为什么知道？</summary>
              <p>{r.origin}{r.speaker?' · '+r.speaker:''}{r.edited?' · 后来手动编辑过':''}</p>
            </details>
            {!dense&&<div className="sl-chips">{r.words.slice(0,6).map(w=><button key={w} aria-pressed={query===w} onClick={()=>filter(query===w?'':w,true)}>{w}</button>)}</div>}</>}
        </div>)}
      </article>)}</div>
      {!rows.length&&<div className="sl-empty"><Icon i="motion" size={27}/>{hits?(query?'没有匹配的记忆':'还没有亲历记录'):'正在读取记忆'}</div>}
      {(!!page||hits?.more)&&<div className="sl-row sl-pagination"><Btn i="left" label="上一页" disabled={!page} onClick={()=>move(page-1)}/>第 {page+1} 页<Btn i="right" label="下一页" disabled={!hits?.more} onClick={()=>move(page+1)}/></div>}
    </div>
  </div>
  </>
}
