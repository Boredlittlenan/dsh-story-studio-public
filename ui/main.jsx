import React,{useState,useEffect,useRef} from 'react';
import {Btn,Icon} from './icon.jsx';
import {Panel} from './panel.jsx';
import css from './story.css';
import layout from './workspace.css';
import sound from './sound.css';
import room from './reading-room.css';
import {Cast,Pager,Projection,shade} from './chat.jsx';
import {createReader,watchTurns} from './reading.mjs';
import {name,route,dataFolder} from '../identity.mjs';
export {name};
export const inject=['slots','workspaces','sessions','conversation','uiWorkspace','commandUi','sidebarRight','sidebarRightTabs','remote','remote.agentPresets'];
const tab=dataFolder;
async function api(sessionId,op,data={},attempt=0,signal){
  const r=await fetch('.'+route,{method:'POST',signal,headers:{'content-type':'application/json'},body:JSON.stringify({sessionId,op,...data})});
  const a=await r.json();
  // The native view can mount before DSH attaches its session after a reload.
  // Only repeat idempotent reads while the binding becomes available.
  if(r.status===403&&a.error==='请先打开一个 DSH 本地会话'&&['status','panel','extras'].includes(op)&&attempt<4){
    await new Promise(resolve=>setTimeout(resolve,120*(2**attempt)));
    return api(sessionId,op,data,attempt+1,signal);
  }
  if(!a.value)throw Error(a.error||'无法读取当前故事');
  return a.value;
}
export function apply(ctx){
  const style=document.createElement('style');style.textContent=css+'\n'+layout+'\n'+sound+'\n'+room;
  ctx.effect(()=>{document.head.append(style);return ()=>style.remove()},'story styles');
  const revisions=new EventTarget();
  const crewRows=new Map(),crewEvents=new EventTarget(),emptyCrew=[];
  const publishCrew=(id,rows)=>{
    if(rows.length)crewRows.set(id,rows);else crewRows.delete(id);
    crewEvents.dispatchEvent(new Event(id));
  };
  // These are isolated model requests, not DSH child sessions. Register a
  // separate native activity so "go to" opens the right version and request.
  ctx.inject(['sessionPanelActivities'],scope=>{
    scope.effect(()=>scope.sessionPanelActivities.register({
      id:name,order:205,title:()=>'故事编队',
      observe:id=>({
        getSnapshot:()=>crewRows.get(id)??emptyCrew,
        subscribe:cb=>{crewEvents.addEventListener(id,cb);return ()=>crewEvents.removeEventListener(id,cb)}
      })
    }),'story cast activity');
  });
  const refresh=id=>{
    if(!id.endsWith('-turn')){reader.stop(id);pictures.delete(id)}
    revisions.dispatchEvent(new Event(id));
  };
  function useRefresh(id){
    const [tick,set]=useState(0);
    useEffect(()=>{if(!id)return;const run=()=>set(v=>v+1);revisions.addEventListener(id,run);return ()=>revisions.removeEventListener(id,run)},[id]);
    return tick;
  }
  const focus=new Map();
  let mailVisit=0;
  const side=(id,target)=>{
    if(target)focus.set(id,target.tab==='mail'?{...target,mailVisit:++mailVisit}:target);
    ctx.sidebarRight.openTabIn(id,tab);
    if(target)window.dispatchEvent(new Event('story-studio-focus'));
  };
  const audioEvents=new EventTarget();
  const audioErrors=new Map(),preferences=new Map();
  const notify=id=>audioEvents.dispatchEvent(new Event(id));
  const reader=createReader({api,notify});
  const preference=id=>{
    if(!preferences.has(id)){
      let value;
      try{value=sessionStorage.getItem(name+'.read.'+id)}catch{}
      preferences.set(id,['reply','dialogue'].includes(value)?value:'off');
    }
    return preferences.get(id);
  };
  function useAudio(id){
    const [,tick]=useState(0);
    useEffect(()=>{
      const changed=()=>tick(n=>n+1);
      audioEvents.addEventListener(id,changed);
      return ()=>audioEvents.removeEventListener(id,changed);
    },[id]);
    return {mode:preference(id),error:audioErrors.get(id),playing:reader.current()?.id===id,
      preview:reader.current()?.id===id?reader.current().preview:null,
      audition:(voice,sample,clip,space)=>{
        if(reader.current()?.preview===voice)return reader.stop(id);
        audioErrors.delete(id);
        reader.play(id,{preview:voice,sample,clip,space}).catch(err=>{audioErrors.set(id,err.message);notify(id)});
      },
      stop:()=>reader.stop(id),change:mode=>{
        reader.stop(id);audioErrors.delete(id);preferences.set(id,mode);
        try{sessionStorage.setItem(name+'.read.'+id,mode)}catch{}
        notify(id);
      }};
  }
  ctx.effect(()=>{
    let attached,unwatch;
    const follow=()=>{
      const main=Object.values(ctx.sessions.list.getSnapshot().byId).find(s=>s.retainedBy?.mainView>0);
      const binding=main&&ctx.sessions.binding(main.id);
      if(attached===binding)return;
      unwatch?.();reader.stop();attached=binding;
      if(!binding)return;
      const id=main.id;
      unwatch=watchTurns(binding.eventSource,{
        preset:()=>refresh(id),
        start:()=>{reader.stop();audioErrors.delete(id);notify(id);refresh(id+'-turn');return preference(id)!=='off'&&!document.hidden},
        finish:(seq,armed)=>{
          if(attached!==binding)return;
          refresh(id+'-turn');
          const kind=preference(id);
          if(armed&&kind!=='off'&&!document.hidden)
            reader.play(id,{seq,kind}).catch(err=>{audioErrors.set(id,err.message);notify(id)});
        }
      });
    };
    const hide=()=>{if(document.hidden)reader.stop()};
    document.addEventListener('visibilitychange',hide);
    const off=ctx.sessions.list.subscribe(follow);
    follow();
    return ()=>{off();unwatch?.();reader.stop();document.removeEventListener('visibilitychange',hide)};
  },'story foreground audio');
  const register=(slot,meta,component)=>ctx.effect(()=>ctx.slots.inject(slot,()=>ctx.slots.register({
    name:slot,inject:id=>({storySid:id}),...meta
  },component)),'story '+slot);
  const open=id=>ctx.uiWorkspace.openSession(id);
  const priorModes=new Map();
  async function selectMode(id,enabled){
    const summary=ctx.sessions.list.getSnapshot().byId[id];
    if(!summary)throw Error('请等待会话连接');
    if(!summary.blank||summary.projectionValues?.agentPresetSelectable===false)return;
    const current=summary.projectionValues?.agentPreset;
    if(current===name&&!enabled||current!==name&&enabled){
      const target=enabled?name:priorModes.get(id)||'standard';
      const result=await ctx.remote.agentPresets.select(id,target);
      if(!result.ok||result.value!==target)throw Error('DSH 未能切换模式，请重新选择');
      if(enabled&&current)priorModes.set(id,current);
    }
  }
  const panelApi=async(id,op,p)=>{
    if(op==='configure'&&p.intent==='toggle')await selectMode(id,p.active);
    const result=await api(id,op,p);
    if(['azure','breeze'].includes(op)&&p.clear&&!result.speech||op==='configure'&&p.active===false){
      reader.stop();
      preferences.set(id,'off');audioErrors.delete(id);notify(id);
      try{sessionStorage.removeItem(name+'.read.'+id)}catch{}
    }
    return result;
  };
  async function newProject(id,name,config){
    if(!name.trim()||/[\\/:*?"<>|]/.test(name)||/^\.+$/.test(name))throw Error('请填写有效项目名称');
    const {path}=await api(id,'createProject',{name});
    const workspace=await ctx.workspaces.create({path});
    const child=await ctx.uiWorkspace.connectWorkspace(workspace.workspaceId);
    open(child);
    for(let i=0;i<60;i++){
      try{await selectMode(child,true);await api(child,'configure',{...config,voices:{},casting:{},player:config.mode.startsWith('book:')?config.player:'',project:true,active:true});refresh(child);return}
      catch(e){if(!/请先打开|等待会话连接/.test(e.message))throw e}
      await wait();
    }
    throw Error('已创建项目，请在新会话中启用故事');
  }
  function address(id,recipient){
    if(/[】\]\r\n]/.test(recipient))throw Error('角色名包含地址分隔符，请先修改名称');
    const binding=ctx.sessions.binding(id);
    if(!binding)throw Error('请先连接会话');
    const result=ctx.conversation.input.requestDraftInitialization(binding,{
      prompt:'【私信·'+recipient+'】',whenDraftExists:'keep'
    });
    if(result!=='applied')throw Error(result==='preserved'?'输入框保留了原草稿。清空后再选择收件人，或另起一行输入【私信·'+recipient+'】。':'请等待输入框可用');
    if(ctx.sidebarRight.isFullscreen?.())ctx.sidebarRight.toggleExpanded();
    const tabs=[...document.querySelectorAll('[data-conversation-tabs]')].find(n=>n.getClientRects().length);
    const chat=tabs?.querySelector('[role=tab]');
    if(chat&&chat.getAttribute('aria-selected')!=='true')chat.click();
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const box=[...document.querySelectorAll('[contenteditable=true]')].find(n=>n.getClientRects().length&&n.textContent.includes('【私信·'+recipient+'】'));
      if(box){box.focus();window.getSelection()?.collapse(box,box.childNodes.length)}
    }));
  }
  function View({storySid:id,docked}){
    const tick=useRefresh(id)+useRefresh(id+'-turn');
    const audio=useAudio(id);
    return <Panel key={id} api={panelApi} sessions={()=>Object.keys(ctx.sessions.list.getSnapshot().byId)} {...{id,side,open,newProject,tick,refresh,docked,focus,audio,branch,address}}/>;
  }
  register('conversation.view',{id:tab,order:18,label:()=>'故事'},View);
  ctx.effect(()=>ctx.sidebarRightTabs.register({id:name,kind:tab,title:()=>'故事',guide:[
    {id:'story',order:25,title:()=>'故事',description:()=>'人物、关系、记忆与世界书',icon:()=> <Icon i="studio"/>}
  ]}),'story notebook');
  register('sidebar.right.pane.tab',{key:name},props=><View {...props} docked/>);
  register('sidebar.right.pane.tab.title',{key:name},()=> <span className="sl-inline"><Icon i="studio"/>故事</span>);
  ctx.effect(()=>ctx.commandUi.register({name:'story',label:()=>'故事',description:()=>'在右侧查看人物、关系与记忆',
    available:s=>!!s.sessionId,ui:{kind:'action',run:s=>side(s.sessionId)}}),'story command');
  const introduced=new Set();
  function Launch({storySid:id}){
    const [info,set]=useState(null),anchor=useRef();
    const tick=useRefresh(id),turn=useRefresh(id+'-turn'),audio=useAudio(id);
    useSpeakers(id,info?.active,anchor,tick);
    useEffect(()=>{
      if(!info?.active)return;
      let off=false,timer;
      async function update(){
        let result;
        try{result=await api(id,'crew')}catch{if(!off)publishCrew(id,[]);return}
        if(off)return;
        publishCrew(id,result.calls.map((call,index)=>{
          const {status,name,started,ms,tokens,model}=call;
          const label={running:'生成中',waiting:'等待接话',done:'已完成'}[status];
          return {
            id:'story-'+index,text:name,status,time:started==null?null:started+(ms??0),
            ...status==='waiting'?{}:{action:{kind:'goto',onClick:()=>side(id,{tab:'inspect',index,messageId:result.messageId})}},
            details:{title:name,statusText:label,description:model?[model]:[],
              ...ms!=null?{usage:{durationMs:ms,tokens}}:{}}
          };
        }));
        if(result.busy)timer=setTimeout(update,700);
      }
      update();
      return ()=>{off=true;clearTimeout(timer);publishCrew(id,[])};
    },[id,info?.active,tick,turn]);
    useEffect(()=>{
      let alive=true;
      api(id,'status').then(x=>{
        if(!alive)return;
        set(x);
        if(!x.preset)introduced.delete(id);
        if(x.active&&!x.preset&&!x.started&&ctx.sessions.list.getSnapshot().byId[id]?.blank)
          selectMode(id,true).catch(()=>{});
        if(x.active&&x.preset&&!x.started&&!introduced.has(id)&&ctx.sessions.retainInfo(id).getSnapshot().retainedBy.mainView){
          introduced.add(id);side(id,{tab:'start'});
        }
      }).catch(()=>{});
      return ()=>{alive=false};
    },[id,tick,turn]);
    const on=audio.mode!=='off';
    return <span className="sl-inline" ref={anchor}>
      <Btn i="studio" label="打开故事侧栏" cls={info?.active?'sl-live':''} onClick={()=>side(id)}/>
      {info?.active&&<Btn i="phone" label={info.unread?'故事通讯，有未读消息':'故事通讯'} cls={info.unread?'sl-mail-dot':''} onClick={()=>side(id,{tab:'mail',unread:info.unread})}/>}
      {info?.active&&info.speech&&<Btn i={audio.playing?'stop':on?'speaker':'muted'} aria-pressed={on}
        label={audio.playing?'停止本次朗读':on?'关闭自动朗读':'开启自动朗读'} cls={on?'sl-live':''}
        onClick={()=>audio.playing?audio.stop():audio.change(on?'off':'reply')}/>}
      {audio.error&&<button className="sl-read-error" title={audio.error} onClick={()=>side(id,{tab:'voice'})}>朗读受阻</button>}
    </span>;
  }
  register('conversation.input.left',{id:name,order:16},Launch);
  const wait=()=>new Promise(r=>setTimeout(r,120));
  async function branch(id,messageId,rev,retry,edited){
    reader.stop();
    if(!retry){
      await api(id,'rollback',{messageId,rev});
      refresh(id);return;
    }
    const session=ctx.sessions.binding(id)?.session;
    if(!session)throw Error('当前会话没有连接');
    const {key,prompt}=Array.isArray(edited)?await api(id,'rewrite',{messageId,rev,edits:edited}):
      await api(id,edited===undefined?'retry':'edit',{messageId,rev,prompt:edited});
    try{
      const result=await session.prompt([{type:'text',text:prompt}],'queue');
      if(!result.ok)throw Error('消息未发出，请重试');
    }catch(e){
      await api(id,'cancelRetry',{key}).catch(()=>{});
      throw e;
    }
  }
  const pictures=new Map();
  function portraits(id){
    const cache=pictures.get(id);
    if(cache)return cache;
    const loading=api(id,'faces');
    loading.catch(()=>{if(pictures.get(id)===loading)pictures.delete(id)});
    if(pictures.size>=10)pictures.delete(pictures.keys().next().value);
    pictures.set(id,loading);return loading;
  }
  async function lineAudio(id,part,rev){
    if(!part)return reader.stop(id);
    audioErrors.delete(id);
    return reader.play(id,{part,rev});
  }
  // Only our dedicated italic + bold heading in a story assistant step
  // gets a streaming portrait. Leave regular bold text and process output alone.
  function useSpeakers(id,active,anchor,tick){
    useEffect(()=>{
      if(!active)return;
      const root=anchor.current?.closest('[data-conversation-scroll]')||anchor.current?.closest('[data-conversation-content]');
      if(!root)return;
      const selector='p > em:only-child > strong:only-child, p > strong:only-child > em:only-child';
      let alive=true,photos=new Map();
      const reset=p=>{
        delete p.dataset.slSpeaker;delete p.dataset.slShade;
        p.style.removeProperty('--sl-image');delete p.dataset.slPhoto;
      };
      function mark(p){
        const label=p.querySelector(selector),name=label?.textContent?.trim();
        if(!name||name.length>40||name!==p.textContent.trim()||!p.closest('[data-chat-flow-kind="assistant-step"]')||
          p.closest('[data-chat-group-part="process"],[data-chat-group-part="reasoning"]')){
          if(p.dataset.slSpeaker)reset(p);
          return;
        }
        const img=photos.get(name);
        p.dataset.slSpeaker=Array.from(name)[0];p.dataset.slShade=shade(name);
        if(img&&/^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(img)){
          p.dataset.slPhoto='';p.style.setProperty('--sl-image','url("'+img+'")');
        }
      }
      function scan(el){
        el.querySelectorAll(selector).forEach(v=>mark(v.parentElement.parentElement));
      }
      const watch=new MutationObserver(rows=>{
        const changed=new Set();
        for(const row of rows){
          const node=row.target.nodeType===1?row.target:row.target.parentElement;
          const p=node?.closest('p');
          if(p)changed.add(p);
          else for(const el of row.addedNodes)if(el.nodeType===1)scan(el);
        }
        changed.forEach(mark);
      });
      watch.observe(root,{childList:true,subtree:true,characterData:true});
      scan(root);
      portraits(id).then(({names,faces})=>{
        if(!alive)return;
        photos=new Map(names.map(([n,key])=>[n,faces[key]]));scan(root);
      }).catch(()=>{});
      return ()=>{alive=false;watch.disconnect();root.querySelectorAll('[data-sl-speaker]').forEach(reset)};
    },[id,active,tick]);
  }
  const pending=new Map();
  // Group visible rows of a session and request private monologues only on demand.
  function lookup(id,item){
    return new Promise((resolve,reject)=>{
      let requests=pending.get(id);
      if(!requests){
        pending.set(id,requests=[]);
        setTimeout(async()=>{
          pending.delete(id);
          requests.sort((a,b)=>(b.item.seq||0)-(a.item.seq||0));
          while(requests.length){
            const batch=requests.splice(0,64);
            try{
              const values=await api(id,'extras',{items:batch.map(r=>r.item)});
              batch.forEach((r,i)=>r.resolve(values[i]));
            }catch(err){batch.forEach(r=>r.reject(err))}
          }
        },16);
      }
      requests.push({item,resolve,reject});
    });
  }
  function Transcript({storySid:id,seq}){
    const [info,set]=useState(),[photos,show]=useState({});
    const tick=useRefresh(id),turn=useRefresh(id+'-turn');
    useEffect(()=>{
      let current=true;
      lookup(id,{seq,script:true}).then(x=>{
        if(!current)return;
        set(x);
        if(x?.active&&!x.hidden)portraits(id).then(p=>{if(current)show(p.faces)}).catch(()=>{});
      }).catch(()=>{if(current)set(null)});
      return ()=>{current=false};
    },[id,seq,tick,turn]);
    return <Cast info={info} photos={photos} play={info?.speech?p=>lineAudio(id,p,info.rev):null}
      readMail={async item=>{await api(id,'openMail',{id:item.id,branch:info.branch,rev:info.rev});refresh(id)}}
      replyMail={async item=>{
        const {name}=await api(id,'replyAddress',{id:item.id,branch:info.branch,rev:info.rev});
        address(id,name);
      }}
      onOpen={actor=>side(id,{tab:'actors',actor})}/>;
  }
  register('conversation.chat.turnTail',{id:name,order:10},Transcript);
  function Actions({storySid:id,messageId,user}){
    const [info,set]=useState(null),[error,report]=useState(''),[busy,lock]=useState(false);
    const [edit,change]=useState(null);
    const tick=useRefresh(id);
    const turn=useRefresh(id+'-turn');
    useEffect(()=>{
      if(!user)refresh(id+'-turn');
    },[id,messageId]);
    useEffect(()=>{
      let live=true;
      lookup(id,{messageId,user}).then(v=>{if(live)set(v?.active?v:null)}).catch(()=>{});
      return ()=>{live=false};
    },[id,messageId,tick,turn]);
    if(!info)return null;
    if(info.hidden)return <Projection hidden/>;
    function choose(version){
      run(async()=>{
        await api(id,'choosePath',{branch:version,rev:info.rev});refresh(id);
      });
    }
    async function run(fn){
      if(busy)return;
      report('');lock(true);
      try{await fn()}catch(e){report(e.message)}finally{lock(false)}
    }
    async function read(){
      audioErrors.delete(id);
      await reader.play(id,{messageId,rev:info.rev,kind:user?'user':'reply'});
    }
    if(user&&edit)return <form className="sl-edit" onSubmit={e=>{
      e.preventDefault();
      if(edit.prompt.trim())run(async()=>{
        await branch(id,messageId,edit.rev,true,edit.prompt);
        change(null);
      });
    }} onKeyDown={e=>{
      if(e.nativeEvent.isComposing)return;
      e.stopPropagation();
      if(e.key==='Escape'&&!busy){e.preventDefault();change(null);report('')}
      if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();e.currentTarget.requestSubmit()}
    }}>
      <textarea autoFocus aria-label="编辑已发消息" rows={Math.min(9,Math.max(3,Math.ceil(edit.prompt.length/32)))} maxLength={16000}
        value={edit.prompt} disabled={busy} onChange={e=>change({...edit,prompt:e.target.value})}/>
      <div><small>{edit.branch?'原剧情保留在分支里':'替换未完成的消息'}</small>
        <Btn i="close" disabled={busy} label="取消编辑" onClick={()=>{change(null);report('')}}/>
        <Btn i="send" disabled={busy||!edit.prompt.trim()} type="submit" label="发送修改"/>
      </div>{error&&<small role="alert">{error}</small>}
    </form>;
    return <span className="sl-inline sl-turn-actions" data-speech={!!info.speech}>
      <Pager {...{busy,info,change:choose}}/>
      {user&&<Btn i="edit" label="编辑消息" disabled={busy} onClick={()=>run(async()=>{
        reader.stop();
        const source=await api(id,'editSource',{messageId,rev:info.rev});
        change({...source,rev:info.rev});
      })}/>}
      {!user&&<Btn i="inspect" label="本轮调用" onClick={()=>side(id,{tab:'inspect',messageId})}/>}
      {info.speech&&<Btn i={busy?'stop':'speaker'} label={busy?'停止':'朗读'} onClick={()=>busy?reader.stop(id):run(read)}/>}
      {user&&info.draft&&<Btn i="trash" label="丢弃未完成的消息" disabled={busy} onClick={()=>run(async()=>{
        if(window.confirm('从当前故事移除这条中断的发言？')){await api(id,'discardDraft',{messageId,branch:info.branch,rev:info.rev});refresh(id)}
      })}/>}
      {!info.draft&&<Btn i="rewind" disabled={busy} label={user?'回到发言前':'撤回本轮'} onClick={()=>{if(window.confirm('回到这条发言之前？原剧情会保留在旧分支。'))run(()=>branch(id,messageId,info.rev,false))}}/>}
      {!user&&<Btn i="again" disabled={busy} label="重新生成本轮" onClick={()=>{if(window.confirm('重新生成本轮会再次调用模型，原剧情保留在旧分支。继续吗？'))run(()=>branch(id,messageId,info.rev,true))}}/>}
      {error&&<span role="alert">{error}</span>}
    </span>
  }
  register('conversation.chat.assistant-actions',{id:name,order:15},Actions);
  register('conversation.chat.user-actions',{id:name,order:15},props=><Actions {...props} user/>);
}
