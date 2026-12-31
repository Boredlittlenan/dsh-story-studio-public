import React,{useState,useEffect,useRef} from 'react';
import {Icon,Btn} from './icon.jsx';
import {spaces} from '../script.mjs';
import {casting,levels,suggestVoice,performanceCue,sampleLine} from '../performance.mjs';

const services={breeze:'BreezeBlue',azure:'Azure'};
const moods=['平常','惊喜','温柔','压抑','紧张','愤怒','害羞','心动','克制','兴奋','疲惫','难过'];
const toneNames={warm:'温暖',calm:'沉着',bright:'明亮',gentle:'柔和',energetic:'活力',authoritative:'威严',sincere:'真挚',weary:'疲惫',precise:'精准',refined:'优雅',urgent:'急促',friendly:'亲切',articulate:'清晰',steady:'平稳',playful:'俏皮',compassionate:'体贴',reflective:'沉思',measured:'从容',rhythmic:'韵律',passionate:'热情'};
const genders={female:'女声',male:'男声',neutral:'中性'};
const ageNames={child:'童声',young:'年轻',middle_aged:'成熟',old:'年长'};
const azureName=v=>v?.replace('zh-CN-','').replace('Neural','');
const labelOf=v=>v.provider==='azure'?azureName(v.azure):v.label||'待选声线';
const art=v=>({level:v.level,direction:v.direction});
function Switches({items,value,onChange,label}){
  return <div className="sl-v-switch" role="group" aria-label={label}>{items.map(([key,title])=>
    <button type="button" key={key} aria-pressed={value===key} onClick={()=>onChange(key)}>{title}</button>)}</div>;
}
function Face({name,photo}){
  return <span className="sl-v-face">{photo?<img alt="" src={photo}/>:Array.from(name)[0]}</span>;
}
function Listen({audio,id,title,sample,clip,disabled}){
  const playing=audio?.preview===id;
  return <Btn cls="sl-v-play" i={playing?'stop':'play'} disabled={!audio||disabled} aria-pressed={playing}
    label={(playing?'停止试音 ':'试音 ')+title} onClick={()=>audio.audition(id,sample,clip)}/>;
}
function Account({service,data,busy,write,request,close,Choice}){
  const cloud=service==='breeze',b=data.breeze,ready=cloud?b.ready:data.azure;
  const [prefer,setPrefer]=useState(b.ready?b.prefer:!data.azure);
  const [report,show]=useState(b),[error,warn]=useState(''),[remove,ask]=useState(false);
  const update=async()=>{
    warn('');
    try{show(await request('breezeCredit'))}catch(e){warn(e.message)}
  };
  useEffect(()=>{if(cloud&&ready)update()},[cloud,ready]);
  async function save(e){
    e.preventDefault();
    const f=e.currentTarget;
    const params=Object.fromEntries(new FormData(f));
    if(await write(service,cloud?{...params,prefer}:params)){f.elements.key.value='';close()}
  }
  return <form onSubmit={save} className="sl-group sl-v-account">
    <div className="sl-v-top"><strong>{services[service]} · {ready?'已连接':'连接语音服务'}</strong>
      <Btn i="close" label="收起语音设置" onClick={close}/></div>
    {cloud&&ready&&<div className="sl-v-meter">
      <div><small>账户余额{report.pending?' · 待结算':''}</small><b>{report.balance?.toLocaleString()??'—'}</b></div>
      <div><small>本机今日预估</small><b>{report.spent??0} 积分</b></div>
      <Btn i="reload" label="刷新积分" onClick={update}/>
    </div>}
    {!cloud&&<input name="region" aria-label="Azure 区域" required placeholder="区域，如 eastasia" defaultValue={data.region}/>}
    <label>{cloud?<span>API 密钥　<a target="_blank" rel="noopener noreferrer" href="https://breezeblue.ai/app/developer/api-keys">获取密钥 ↗</a></span>:'Azure 语音密钥'}
      <input name="key" type="password" required={!cloud||!ready} placeholder={cloud&&ready?'留空沿用现有密钥':'粘贴密钥'} autoComplete="off"/></label>
    {cloud&&<>
      <label>每日积分上限<input type="number" name="limit" min="0" max="10000000" required defaultValue={b.limit||0}/></label>
      <small>0 表示不限。按 UTC 日预估本机请求，含试听与设计。服务商结算可能有延迟。</small>
      <Choice label="未分配角色默认用 BreezeBlue" value={prefer} onChange={setPrefer}/>
    </>}
    <small>密钥只保存在 DSH 主机，项目共用。朗读会将所选文字{cloud?'和演绎说明':''}发送到 {services[service]}，按用量计费。{cloud&&<a href="https://breezeblue.ai/legal/privacy" target="_blank" rel="noopener noreferrer">隐私说明 ↗</a>}</small>
    {(error||(cloud?b.warning:data.speechWarning))&&<small role="alert">{error||(cloud?b.warning:data.speechWarning)}</small>}
    <div className="sl-v-top">
      <Btn cls="sl-v-primary" type="submit" i="check" disabled={busy} label={cloud?'连接并保存':'保存 Azure 配置'}>{busy?'处理中…':cloud?'连接并保存':'保存 Azure 配置'}</Btn>
      {ready&&!remove&&<Btn i="trash" label={'清除 '+services[service]+' 配置'} onClick={()=>ask(true)}/>}
      {remove&&<Btn disabled={busy} i="trash" label="确认断开" onClick={async()=>{if(await write(service,{clear:true}))close()}}>确认断开</Btn>}
    </div>
  </form>;
}

function Library({cloud,data,cast,apply,audio,request,Pick,busy}){
  const [filter,change]=useState({source:'all',gender:'',search:'',allLanguages:false});
  const [page,setPage]=useState({items:[]}),[loading,pending]=useState(false),[error,warn]=useState('');
  const order=useRef(0);
  const [operation,editVoice]=useState(null),[saving,saveVoice]=useState(false);
  async function submit(e){
    e.preventDefault();
    const {v,remove}=operation;
    const value=new FormData(e.currentTarget).get('value').trim();
    warn('');saveVoice(true);audio.stop();
    try{
      await request('breezeManage',{id:v.id,current:v.name,remove,...remove?{confirm:value}:{name:value}});
      editVoice(null);await load(false);
    }catch(e){warn(e.message)}
    finally{saveVoice(false)}
  }
  const load=async more=>{
    const seq=++order.current;
    pending(true);warn('');
    try{
      const n=more?page.n+1:1;
      const r=await request('breezeList',{...filter,page:n,token:more?page.token:''});
      if(order.current!==seq)return;
      const all=more?[...page.items,...r.items]:r.items;
      setPage({...r,n,items:[...new Map(all.map(v=>[v.id,v])).values()]});
    }catch(e){if(order.current===seq)warn(e.message)}
    finally{if(order.current===seq)pending(false)}
  };
  useEffect(()=>{
    if(!cloud)return;
    setPage({items:[]});pending(true);
    const timer=setTimeout(()=>load(false),filter.search?300:0);
    return ()=>{clearTimeout(timer);order.current++};
  },[filter,cloud]);
  const q=filter.search.trim().toLowerCase();
  const items=cloud?page.items:data.voices.map(id=>({id,name:azureName(id)})).filter(v=>v.name.toLowerCase().includes(q));
  const update=p=>change({...filter,...p});
  return <>
    <div className="sl-v-filter">
      <div className="sl-search"><Icon i="search"/><input aria-label="搜索音色" value={filter.search} placeholder="搜索音色" maxLength={100} onChange={e=>update({search:e.target.value})}/></div>
      {cloud&&<><Pick label="音色来源" items={[['all','全部'],['personal','我的'],['default','公共']]} value={filter.source} onChange={source=>update({source})}/>
        <Pick label="声线筛选" value={filter.gender} items={[[ '', '声线' ],...Object.entries(genders)]} onChange={gender=>update({gender})}/>
        <button type="button" aria-pressed={!filter.allLanguages} onClick={()=>update({allLanguages:!filter.allLanguages})}>中文</button></>}
    </div>
    {cloud&&operation&&<form key={operation.v.id+operation.remove} className="sl-setting" onSubmit={submit}>
      <strong>{operation.remove?'删除云端个人音色':'修改云端名称'} · {operation.v.name}</strong>
      <small>{operation.remove?'删除会影响此账号的所有设备与项目，插件无法恢复。只想换声线可在当前角色上另选。':'修改会同步到 BreezeBlue 音色库，已保存的角色分配沿用原名称。'}</small>
      <label>{operation.remove?'输入完整名称确认删除':'新名称'}<input name="value" autoComplete="off" maxLength={80} defaultValue={operation.remove?'':operation.v.name} required/></label>
      <div className="sl-row"><Btn i="close" label="取消音色操作" disabled={saving} onClick={()=>{warn('');editVoice(null)}}>取消</Btn>
        <Btn type="submit" i={operation.remove?'trash':'save'} label={operation.remove?'确认删除云端音色':'保存云端名称'} disabled={saving||busy}>{operation.remove?'删除云端音色':'保存名称'}</Btn></div>
      {error&&<small role="alert">{error}</small>}
    </form>}
    <div className="sl-v-catalog" aria-label="音色库" aria-busy={loading}>
      {items.map(v=>{
        const sample=cloud?{provider:'breeze',voice:v.id,...art(cast)}:{voice:v.id};
        const selected=cast.provider===(cloud?'breeze':'azure')&&(cloud?cast.voice:cast.azure)===v.id;
        return <div className="sl-v-item" data-current={selected} key={v.id}>
          <Listen id={'catalog-'+v.id} title={v.name} {...{audio,sample}}/>
          <button type="button" aria-label={'采用 '+v.name} aria-pressed={selected} disabled={busy}
            onClick={()=>apply(cloud?{provider:'breeze',voice:v.id,label:v.name}:{provider:'azure',azure:v.id})}>
            <span><b>{v.name}</b>{cloud&&<small>{[v.personal&&'我的',genders[v.gender],ageNames[v.age],...(v.tags||[]).map(t=>toneNames[t]),v.language!=='zh'&&v.language].filter(Boolean).join(' · ')||'普通话'}</small>}</span>
            {selected&&<Icon i="check"/>}
          </button>
          {cloud&&v.personal&&<>
            <Btn i="edit" disabled={saving||busy} label={'修改云端名称 '+v.name} onClick={()=>{warn('');editVoice({v,remove:false})}}/>
            <Btn i="trash" disabled={saving||busy} label={'删除云端音色 '+v.name} onClick={()=>{warn('');editVoice({v,remove:true})}}/>
          </>}
        </div>;
      })}
      {error?<div role="alert">{error}<Btn label="重新读取音色" i="reload" onClick={()=>load(false)}/></div>:
        loading?<small>正在读取音色…</small>:!items.length?<small>没有匹配的音色，试试其他筛选条件。</small>:
        cloud&&page.more&&<Btn i="down" label="更多音色" onClick={()=>load(true)}>更多音色</Btn>}
    </div>
    <small>点播放键试听，点名称采用。试听使用固定例句，合成会消耗服务额度。</small>
  </>;
}

function Design({who,card,apply,audio,request,busy,done}){
  const suggestion=()=>suggestVoice(who,card);
  const [description,describe]=useState(suggestion),[line,script]=useState('等一下，听见窗外的声音了吗？雨停了。走吧，我们去看看。');
  const [clips,setClips]=useState([]),[selected,select]=useState(''),[name,rename]=useState('');
  const [working,wait]=useState(''),[error,warn]=useState(''),[saved,remember]=useState(null);
  const lock=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false}},[]);
  const run=async(key,fn)=>{
    if(lock.current)return;
    lock.current=true;wait(key);warn('');
    try{await fn()}catch(e){warn(e.message)}finally{lock.current=false;wait('')}
  };
  const build=()=>run('正在设计…',async()=>{
    audio.stop();
    const result=await request('breezeDesign',{description,line});
    setClips(result.previews);select('');remember(null);
  });
  const save=()=>run('正在保存…',async()=>{
    const v=saved||await request('breezeSave',{id:selected,name});
    remember(v);
    if(!alive.current)return;
    if(await apply({provider:'breeze',voice:v.id,label:v.name}))done();
    else warn('音色已保存至「我的音色」，请在故事空闲时采用。');
  });
  const disabled=!!working||busy;
  const reset=()=>{setClips([]);select('');remember(null)};
  return <div className="sl-v-design">
    <div className="sl-v-top"><strong>声音描述</strong><Btn i="star" disabled={disabled} label="根据角色生成建议" onClick={()=>{describe(suggestion());reset()}}>角色建议</Btn></div>
    <textarea aria-label="声音描述" maxLength={500} disabled={disabled} value={description} onChange={e=>{describe(e.target.value);reset()}}/>
    <label>试读台词<textarea aria-label="试读台词" maxLength={500} disabled={disabled} value={line} onChange={e=>{script(e.target.value);reset()}}/></label>
    <small>建议在本机按角色特征生成。只提交上面两段文字，生成最多三个候选，按一份台词计费。离开前请保存喜欢的声音。</small>
    <Btn i="voices" cls="sl-v-primary" label="生成候选音色" disabled={disabled||description.trim().length<3||line.trim().length<3} onClick={build}>{working||(clips.length?'重新设计':'生成候选音色')}</Btn>
    {!!clips.length&&<>
      <div className="sl-v-trials">{clips.map(({id,audio:clip,duration},i)=>
        <div key={id} data-current={selected===id}>
          <Listen {...{audio:{...audio,audition:(...args)=>{if(!saved)select(id);audio.audition(...args)}},id,clip}} title={'候选 '+(i+1)}/>
          <button type="button" disabled={disabled||!!saved} aria-pressed={selected===id} onClick={()=>select(id)}>
            <b>候选 {i+1}</b><small>{duration?duration.toFixed(1)+' 秒':'试听'}</small>
          </button>
        </div>)}</div>
      <input maxLength={80} aria-label="音色名称" placeholder="为音色取名（将同步至 BreezeBlue）" disabled={disabled||!!saved} value={name} onChange={e=>rename(e.target.value)}/>
      <Btn i="save" cls="sl-v-primary" label="保存并采用" disabled={disabled||!selected||!name.trim()} onClick={save}>{saved?'采用已保存音色':'保存并采用'}</Btn>
      <small>保存会占用账户的音色槽。选择候选后再保存，其他候选不占位置。</small>
    </>}
    {error&&<small role="alert">{error}</small>}
  </div>;
}

function Expression({cast,apply,audio,busy}){
  const [level,strength]=useState(cast.level),[direction,direct]=useState(cast.direction),[mood,choose]=useState('平常');
  const hint=performanceCue({type:'dialogue',text:sampleLine,mood},{level,direction});
  const sample={provider:'breeze',voice:cast.voice,mood,level,direction};
  return <div className="sl-v-design">
    <strong>情绪表现</strong>
    <Switches label="情绪强度" value={level} items={levels} onChange={v=>{audio.stop();strength(v)}}/>
    <label>常用语气<input value={direction} onChange={e=>direct(e.target.value)} maxLength={140} placeholder="例如，略带笑意，停顿从容，尾音轻收"/></label>
    <small>说明会随朗读发给 BreezeBlue。角色可逐句标注低声、含笑等语气和情绪。关闭后只用常用语气。</small>
    <div className="sl-v-audition">
      <div className="sl-v-top"><strong>同一句，换个情绪</strong>
        <Listen id={'mood-'+mood} sample={sample} audio={audio} title={mood} disabled={!cast.voice}/></div>
      <p>{sampleLine}</p>
      <div className="sl-v-moods">{moods.map(v=><button key={v} type="button" aria-pressed={v===mood} onClick={()=>{audio.stop();choose(v)}}>{v}</button>)}</div>
      <small>{hint||'原声试读，不附加情绪。'}</small>
    </div>
    <Btn cls="sl-v-primary" i="save" label="应用演绎设置" disabled={busy||!cast.voice} onClick={()=>apply({provider:'breeze',level,direction})}>
      {cast.provider!=='breeze'?'采用 '+cast.label+' 并应用演绎':cast.level===level&&cast.direction===direction.trim()?'已应用':'应用演绎设置'}
    </Btn>
    <small>试读情绪只用于对比，不会固定为角色的日常情绪。</small>
  </div>;
}
function Space({audio,sample,data,configure,Choice,busy}){
  return <div className="sl-v-design">
    <Choice label="跟随剧情空间" value={data.config.spatial} onChange={yes=>{if(!busy)configure({spatial:yes})}}/>
    <small>两种声源共用。在新对白有明确位置标注时生效，其余保持原声。耳机更容易听出方位。</small>
    <div className="sl-v-audition">
      <strong>同一句，听听距离</strong><p>{sampleLine}</p>
      <div className="sl-v-spaces">{['原声',...spaces].map(space=>{
        const id='space-'+space,playing=audio.preview===id;
        return <Btn key={space} label={'试听'+space} i={playing?'stop':'play'} aria-pressed={playing}
          onClick={()=>audio.audition(id,sample,null,space==='原声'?undefined:space)}>{space}</Btn>;
      })}</div>
      <small>使用上面已绑定的声线。空间效果由浏览器处理，切换效果会复用已缓存的试音。</small>
    </div>
  </div>;
}
function Desk({scope,who,cast,caption,photo,apply,settings,data,audio,request,Pick,busy,configure,Choice}){
  const [service,source]=useState(cast.provider),[tab,select]=useState('library');
  const cloud=service==='breeze',ready=cloud?data.breeze.ready:data.azure;
  const audition=cast.provider==='breeze'?{...art(cast),provider:'breeze',voice:cast.voice}:{voice:cast.azure};
  const available=cast.provider==='breeze'?data.breeze.ready&&cast.voice:data.azure;
  const common={cast,audio,request,apply,busy};
  const card=data.cards.find(c=>c.id===(who==='@player'?data.config.player:who))?.body.split('\n').slice(1).join('\n')||'';
  const modes=[['library','list','音色库'],...cloud?[['design','star','设计'],['style','motion','演绎']]:[],['space','speaker','空间']];
  return <section className="sl-v-desk sl-group">
    <div className="sl-v-current" data-playing={!!audio.preview}>
      <Face name={caption} photo={photo}/>
      <div><strong>{caption}</strong><small>{services[cast.provider]} · {labelOf(cast)}</small></div>
      <svg viewBox="0 0 108 42" aria-hidden="true">{[4,9,17,9,22,31,17,11,21,38,30,16,6,10,19,26,14,8,17,10,5].map((v,i)=>
        <path key={i} style={{animationDelay:(i%7)*-.14+'s'}} d={'M'+(i*5+3)+' '+(21-v/2)+'v'+v}/>)}</svg>
      <Listen audio={audio} id={'current-'+who} sample={audition} title={'当前声线 '+caption} disabled={!available}/>
    </div>
    {scope}
    <Switches label="浏览声源" items={Object.entries(services)} value={service} onChange={v=>{audio.stop();source(v);select('library')}}/>
    {!ready?<div className="sl-v-connect">
      <Icon i="voices" size={28}/><strong>{cloud?'为角色设计声音':'使用 Azure 声线'}</strong>
      <small>{cloud?'连接后可筛选公共音色、生成候选，并跟随对白的情绪试读。':'输入语音区域和密钥，即可为角色分配 Azure 声线。'}</small>
      <Btn cls="sl-v-primary" i="right" label={'连接 '+services[service]} onClick={()=>settings(service)}>连接 {services[service]}</Btn>
    </div>:<>
      <div className="sl-v-tabs">{modes.map(([id,i,title])=>
        <Btn key={id} i={i} label={title} aria-pressed={tab===id} onClick={()=>{audio.stop();select(id)}}>{title}</Btn>)}</div>
      {service!==cast.provider&&tab!=='design'&&tab!=='space'&&<div className="sl-v-top"><small>当前仍用 {services[cast.provider]}，采用后切换。</small>
        {(!cloud||cast.voice)&&<Btn i="check" disabled={busy} label="采用该声源" onClick={()=>apply({provider:service})}>采用 {cloud?cast.label:azureName(cast.azure)}</Btn>}</div>}
      {tab==='library'&&<Library key={service} {...common} {...{cloud,data,Pick}}/>}
      {cloud&&<div hidden={tab!=='design'}><Design {...common} {...{who,card}} done={()=>select('library')}/></div>}
      {cloud&&tab==='style'&&<Expression {...common}/>}
      {tab==='space'&&(available?<Space sample={audition} {...{audio,data,configure,Choice,busy}}/>:<small>请先为角色选择可用声线。</small>)}
      {audio.error&&<small role="alert">{audio.error}</small>}
    </>}
  </section>;
}

export function Voice({data,roster,configure,write,audio,busy,Pick,Choice,request}){
  const [chosen,pick]=useState('@director'),[account,open]=useState(''),anchor=useRef();
  const player=roster.find(([id])=>id===data.config.player);
  const roles=[['@director','导演'],['@narrator','旁白'],['@player',player?'玩家 · '+player[1]:'玩家'],...roster.filter(([id])=>id!==data.config.player)];
  const [who,caption]=roles.find(([id])=>id===chosen)||roles[0];
  const cfg=data.config,get=id=>casting(data.sound||cfg,id,data.defaults,data.breeze),cast=get(who);
  const meta=data.sound?.sources?.[who]||{};
  const [onlyHere,local]=useState(false);
  const canSave=!data.started&&meta.canSave;
  const saveDefault=canSave&&!onlyHere;
  const title=who[0]==='@'&&!(who==='@player'&&cfg.player)?'开局默认':'角色卡默认';
  const save=(params,shared=saveDefault)=>{
    audio.stop();
    return write('voiceSetting',{mode:cfg.mode,actor:who,saveDefault:shared,...params});
  };
  const scope=<div className="sl-identity">
    <div className="sl-row"><b>{meta.local?'本局自定义':meta.inherited?title:'自动分配'}</b><span className="sl-space"/>
      {meta.local&&<Btn label="恢复默认音色" i="rewind" disabled={busy} onClick={()=>save({reset:true},false)}>恢复默认</Btn>}
      {saveDefault&&meta.inherited&&<Btn label="取消默认音色" i="trash" disabled={busy} onClick={()=>{if(window.confirm('取消'+title+'？跟随默认的会话也会更新。'))save({reset:true})}}/>}
    </div>
    {canSave?<Choice label={'修改'+title} value={saveDefault} onChange={on=>local(!on)}/>:null}
    <small>{saveDefault?'选中的音色和演绎将作为默认。关闭上方开关可只设置本局。':'更改只对本局有效，不影响其他会话。'}</small>
  </div>;
  const change=id=>{audio.stop();pick(id)};
  const settings=id=>{
    open(id);
    if(id)requestAnimationFrame(()=>anchor.current?.scrollIntoView({block:'nearest'}));
  };
  const apply=patch=>{
    const next={...cast,...patch};
    const {provider,voice,label,level,direction}=next;
    return save({cast:{provider,voice,label,level,direction},azure:next.azure});
  };
  return <div className="sl-sound">
    <div className="sl-v-tools" ref={anchor}>
      <div className="sl-v-services"><strong>语音服务</strong>{Object.entries(services).map(([id,title])=>{
        const active=id==='breeze'?data.breeze.ready:data.azure;
        return <button key={id} type="button" aria-expanded={id===account} aria-label={title+' 设置'} data-ready={active}
          onClick={()=>settings(account===id?'':id)}><i/>{title}<Icon i={account===id?'up':'down'} size={15}/></button>;
      })}</div>
      {!account&&!data.speech&&<small>需要朗读或试听时，点上方服务名连接。文字故事可直接使用。</small>}
      {account&&<Account key={account} service={account} {...{data,write,busy,request,Choice}} close={()=>settings('')}/>}
    </div>
    <div className="sl-v-body">
      <div className="sl-v-side">
        <div className="sl-v-auto sl-group" data-playing={audio.playing}>
          <div className="sl-v-top"><strong className="sl-inline"><Icon i="speaker"/>自动朗读</strong>
            {audio.playing&&<Btn i="stop" label="停止本次朗读" onClick={audio.stop}/>}</div>
          {data.speech?<Switches label="自动朗读" value={audio.mode} onChange={audio.change} items={[['off','关闭'],['dialogue','仅对白'],['reply','含旁白']]}/>:<small>先连接一个语音服务。</small>}
          {audio.mode!=='off'&&data.speech&&<small>只读本页的新回复，跳过内心和玩家输入。</small>}
          {!audio.preview&&audio.error&&<small role="alert">{audio.error}</small>}
        </div>
        <div className="sl-v-mobile"><Pick label="发声角色" items={roles} value={who} onChange={change}/></div>
        <div className="sl-group sl-v-roster">
          <div className="sl-v-top"><strong>角色配音</strong><small>{roles.length} 位</small></div>
          <div>{roles.map(([id,name])=>{
            const v=get(id);
            return <button key={id} type="button" aria-pressed={id===who} onClick={()=>change(id)}>
              <Face name={name} photo={data.faces?.[id==='@player'?cfg.player:id]}/>
              <span><b>{name}</b><small>{services[v.provider]} · {labelOf(v)}</small></span>
              {who===id&&<Icon i="voices"/>}
            </button>;
          })}</div>
        </div>
      </div>
      <Desk scope={scope} key={who+':'+data.breeze.ready+':'+cast.provider} photo={data.faces?.[who==='@player'?cfg.player:who]} {...{who,cast,caption,apply,settings,data,audio,request,Pick,busy,configure,Choice}}/>
    </div>
  </div>;
}
