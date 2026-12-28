import React,{useState,useRef,useMemo,useEffect} from 'react';
import {Btn,Icon} from './icon.jsx';
import {Seal} from './illustration.jsx';
import {category,kinds} from './atlas.jsx';
import {graphData,arrange} from './graph.mjs';

export function GlobalMap({data,selected,select,drill}){
  const {actors,fields}=data;
  const [scale,zoom]=useState(1),[narrow,small]=useState(false),[filter,mode]=useState('all'),viewport=useRef(),hold=useRef();
  const [selectedEdge,edge]=useState(null);
  const links=useMemo(()=>graphData(actors,fields),[actors,fields]);
  const {positions,width,height,adj}=useMemo(()=>arrange(actors,links,narrow),[actors,links,narrow]);
  const who=id=>actors.find(a=>a.id===id)?.name;
  const focus=selected&&positions.has(selected)?selected:null;
  const visible=links.filter(e=>filter==='all'||e[filter].length);
  const type=e=>e.relations.length?category(e.relations.map(x=>x.text).join(' ')):'term';
  const joined=e=>!focus||e.a===focus||e.b===focus;
  const neighbors=visible.filter(joined);
  const current=neighbors.find(e=>e.key===selectedEdge)??neighbors[0];
  const near=new Set(neighbors.flatMap(e=>[e.a,e.b]));
  useEffect(()=>{
    const el=viewport.current;
    if(!el)return;
    const ro=new ResizeObserver(()=>small(el.clientWidth<520));ro.observe(el);
    return ()=>ro.disconnect();
  },[]);
  function center(id){
    const v=viewport.current;
    if(!v||!id)return;
    const target=[...v.querySelectorAll('[data-person]')].find(e=>e.dataset.person===id);
    if(target)v.scrollTo({left:target.offsetLeft-v.clientWidth/2,top:target.offsetTop-v.clientHeight/2,behavior:'smooth'});
  }
  useEffect(()=>{if(focus)center(focus)},[focus,scale,narrow]);
  function pan(e){
    if(e.pointerType==='touch'||e.target.closest('button'))return;
    if(e.target.closest('path'))return;
    const v=viewport.current;hold.current={x:e.clientX,y:e.clientY,l:v.scrollLeft,t:v.scrollTop};
    v.setPointerCapture(e.pointerId);
  }
  function drag(e){
    const v=viewport.current,h=hold.current;
    if(h&&v.hasPointerCapture(e.pointerId)){v.scrollLeft=h.l+h.x-e.clientX;v.scrollTop=h.t+h.y-e.clientY}
  }
  if(!actors.length)return <div className="sl-empty">还没有人物</div>;
  const degreeOrder=actors.slice().sort((a,b)=>adj.get(b.id).size-adj.get(a.id).size);
  return <div className="sl-global">
    <section className="sl-graph sl-chart">
      <div className="sl-row"><strong>全局关系</strong><small>{actors.length} 人 · {visible.length} 组</small><span className="sl-space"/>
        <Btn i="minus" label="缩小" disabled={scale<=1} onClick={()=>zoom(Math.max(1,scale-.25))}/>
        <Btn i="plus" label="放大" disabled={scale>=2.5} onClick={()=>zoom(scale+.25)}/>
        <Btn i="target" label="还原全图" onClick={()=>{zoom(1);select('');viewport.current.scrollTo(0,0)}}/>
      </div>
      <div className="sl-plane" ref={viewport} onPointerDown={pan} onPointerMove={drag} onLostPointerCapture={()=>{hold.current=null}}>
        <div className="sl-canvas" style={{width:scale*100+'%',minWidth:(width*(narrow?.69:.82))*scale,height:height*scale}}>
          <svg aria-hidden="true" viewBox={'0 0 '+width+' '+height} preserveAspectRatio="none">
            {visible.slice().sort((a,b)=>Number(joined(a))-Number(joined(b))).map(e=>{
              const p=positions.get(e.a),q=positions.get(e.b);
              const span=Math.hypot(q.x-p.x,q.y-p.y);
              const bend=span>185?.205:.07;
              return <path data-kind={type(e)} key={e.key} onClick={()=>{edge(e.key);select(joined(e)&&focus?focus:e.a)}} className={e.relations.length?'':'is-term'} data-selected={focus&&current===e?'yes':'no'} opacity={joined(e)?1:.13} data-on={focus&&joined(e)?'yes':'no'}
                d={'M'+p.x+' '+p.y+' Q'+((p.x+q.x)/2+(p.y-q.y)*bend)+' '+((p.y+q.y)/2+(q.x-p.x)*bend)+' '+q.x+' '+q.y} vectorEffect="non-scaling-stroke"/>;
            })}
          </svg>
          {actors.map(a=>{
            const pos=positions.get(a.id),photo=data.faces?.[a.id];
            const dim=focus&&focus!==a.id&&!near.has(a.id);
            const peer=focus&&focus!==a.id&&current&&[current.a,current.b].includes(a.id);
            return <button key={a.id} data-pair={peer?'yes':'no'} data-person={a.id} className={'sl-vertex'+(dim?' is-dim':'')} aria-pressed={a.id===focus}
              title={a.name+' · '+adj.get(a.id).size+' 组关系'} onClick={()=>{edge(null);select(focus===a.id?'':a.id)}} style={{left:100*pos.x/width+'%',top:100*pos.y/height+'%'}}>
              {photo?<img alt="" src={photo}/>:<Seal name={a.name}/>}<strong>{a.name}</strong>
            </button>
          })}
        </div>
      </div>
      <div className="sl-legend">{[...new Set(visible.map(type))].sort().map(t=><small key={t} data-kind={t}><i/>{kinds[t]||'仅有称呼'}</small>)}</div>
      <div className="sl-chips sl-filter">{[['all','全部'],['relations','人物关系'],['addresses','称呼']].map(([id,n])=><button key={id} aria-pressed={filter===id} onClick={()=>mode(id)}>{n}</button>)}</div>
    </section>
    <section className="sl-group sl-overview">
      <div className="sl-row"><strong>{focus?who(focus):'人物索引'}</strong><span className="sl-space"/>
        {focus&&<><Btn label="切到人物视角" i="person" onClick={()=>drill(focus)}/><Btn label="显示所有人" i="close" onClick={()=>select('')}/></>}
      </div>
      {!focus?<div className="sl-peers">{degreeOrder.map(a=><button key={a.id} onClick={()=>select(a.id)}><Seal name={a.name}/>{a.name}<span className="sl-space"/><small>{adj.get(a.id).size} 组</small><Icon i="right" size={14}/></button>)}</div>:<>
        <div className="sl-chips">{neighbors.map(e=><button key={e.key} aria-pressed={current===e} onClick={()=>edge(e.key)}>{who(e.a===focus?e.b:e.a)}</button>)}</div>
        {current?<div className="sl-rule">
          {current.relations.map(r=><p key={r.from}>{who(r.to)}是{who(r.from)}的{r.text}</p>)}
          {current.addresses.map((a,i)=><div className="sl-facet" key={i}><small>{who(a.from)} → {who(a.to)} · {a.scene}</small><b>{a.forms.join(' / ')}</b></div>)}
          <Btn label="展开这组关系" i="arrow" onClick={()=>drill(focus,current.a===focus?current.b:current.a)}>查看双向关系</Btn>
        </div>:<small>当前筛选中没有相连的人物。</small>}
      </>}
    </section>
  </div>
}
