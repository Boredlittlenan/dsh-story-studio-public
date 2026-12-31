import {name as storyPreset} from './identity.mjs';
import {Stage,idFor} from './stage.mjs';
import {perform} from './native-stream.mjs';
import {dialogueMood} from './script.mjs';
import {tendenciesFor} from './scene.mjs';
import {openingWorld} from './openings.mjs';
import {azureSpeech,voices,defaults} from './voices.mjs';
import {AudioCache,Breeze} from './breeze.mjs';
import {casting,cleanCast,sampleLine} from './performance.mjs';
import {homedir} from 'node:os';
import {mkdirSync,existsSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

const expect=(v,m)=>{if(!v)throw Error(m)};
const plain=m=>m.content.filter(x=>x.type==='text').map(b=>b.text).join('\n').trim();
const eligible=s=>s&&!['side','subagent'].includes(s.header.origin);
// Keep pre-0.3 modal saves intact even when the same DSH session ID is reused.
const nativeId=id=>'dsh-native-v1/'+id;
const fresh=()=>({mode:'blank',active:false,player:'',offstage:true,thoughts:false,voices:{}});
export class NativeStories {
  constructor(file,dir,preset=session=>session.header.agentPreset,actors,transport=fetch){
    this.actors=actors;
    this.stage=new Stage(file);
    this.db=this.stage.db;
    this.j=this.db.journal;
    this.dir=dir;
    this.preset=preset;
    this.finished=new Map();
    this.live=new Map();
    this.links=new Map();
    this.pending=new Map();
    this.paths=new Map();
    this.errors=new Map();
    this.lenses=new Map();
    this.transport=transport;
    this.azureCache=new AudioCache();
    if(dir){
      this.breeze=new Breeze(dir,transport);
      this.speechFile=join(dir,'azure-speech.json');
      if(existsSync(this.speechFile)){
        try{
          const data=JSON.parse(readFileSync(this.speechFile,'utf8'));
          this.stage.speech=azureSpeech({...data,transport});this.region=data.region;
        }catch{this.speechWarning='语音配置无法读取，请重新保存或清除。'}
      }
    }
  }
  close(){for(const input of this.live.values())this.db.discardReplay(input.c);this.stage.close()}
  config(session){
    if(!eligible(session))return fresh();
    const bound=this.j.get(session.id);
    const story=this.preset(session)===storyPreset;
    if(bound)return bound;
    const project=this.j.project(session.header.cwd);
    if(project&&session.header.createdAt>=project.created&&!session.header.isSeeded){
      const config={...project.config,voices:{},casting:{},active:true};
      this.j.put(session.id,config);
      return config;
    }
    return story?{...fresh(),active:true}:fresh();
  }
  cursor(id,config){
    const c=this.stage.start(idFor(nativeId(id),config.mode),config.mode);
    this.j.indexLegacy(id,c);
    return c;
  }
  routes(id,c){
    const hit=this.paths.get(id);
    if(hit?.rev===c.rev&&hit.root===c.root)return hit.rows;
    const rows=this.j.paths(id,c);
    if(this.paths.size>=12)this.paths.delete(this.paths.keys().next().value);
    this.paths.set(id,{root:c.root,rev:c.rev,rows});
    return rows;
  }
  tree(id,c){
    const routes=this.routes(id,c);
    const labels=new Map(this.j.descriptions(id).map(x=>[x.answerId,x]));
    const versions=this.db.versions(c.root);
    const ends=this.j.endings(id,c.root);
    const nodes=[];
    for(const entry of routes.values()){
      const {answerId,userId,previous,destination,selected}=entry;
      nodes.push({answerId,userId,previous,destination,selected,...labels.get(answerId)});
    }
    for(const v of versions){
      v.end=ends.get(v.branch)??null;
      const r=labels.get(v.end);
      v.label=r?.label;v.sample=r?.sample;
    }
    const rounds=[...routes.values()].filter(r=>r.selected).reverse().map(r=>[r.answerId,'#'+r.afterN+' · '+labels.get(r.answerId)?.label]);
    return {versions,current:c.branch,rev:c.rev,rounds,nodes,removed:this.db.versions(c.root,true)};
  }
  copy(parent,child,cut){
    if(this.j.get(child))return;
    const config=this.j.get(parent);
    expect(config,'没有找到来源故事');
    const c=this.cursor(parent,config);
    this.db.inheritStory(c,idFor(nativeId(child),config.mode),cut,()=>this.j.inherit(parent,child,cut,config,c.branch));
  }
  async inherit(session){
    if(!eligible(session)||!session.header.isSeeded||this.j.get(session.id))return;
    const link=this.links.get(session.id);
    if(link&&link.end===session.inheritedEventCount){
      this.copy(link.parent,session.id,link.cut);
      this.links.delete(session.id);
      return;
    }
    // Native forks preserve durable message IDs even when the new session has no parent header.
    const end=session.inheritedEventCount;
    for(let i=end;i>0;i-=128){
      const list=await session.readEvents(Math.max(0,i-128),i);
      const answer=[...list].reverse();
      const last=answer.find(e=>e.type==='assistant/message'&&!e.data.interrupted);
      if(!last)continue;
      const source=this.j.owner(last.data.message.id);
      if(source&&this.j.get(source.sid)?.active)this.copy(source.sid,session.id,source.afterN);
      break;
    }
  }
  event(session,e){
    if(!eligible(session))return;
    const id=session.id;
    if(e.type==='agent-preset/selected'){
      const preset=e.data.agentPreset;
      const bound=this.j.get(id);
      if(!bound&&preset!==storyPreset&&!this.j.project(session.header.cwd))return;
      const config=bound??this.config(session);
      this.j.put(id,{...config,active:preset===storyPreset});
      this.pending.delete(id);this.finished.delete(id);
      return;
    }
    if(e.type==='turn/start'){
      this.finished.delete(id);
      this.live.set(id,{startSeq:e.seq,text:''});return;
    }
    if(e.type==='turn/end'){
      const turn=this.live.get(id);
      if(turn?.userId&&!turn.note&&!turn.answerId&&turn.text&&!turn.commitError&&turn.text.length<=16000){
        const cfg=this.config(session);
        if(cfg.active)this.j.interrupted(id,turn,turn.base??this.cursor(id,cfg));
      }
      if(turn?.answerId&&Number.isSafeInteger(e.seq)&&!['error','cancelled','aborted','interrupted'].includes(e.data?.reason?.kind)){
        if(this.finished.size>=64)this.finished.delete(this.finished.keys().next().value);
        this.finished.set(id,{seq:e.seq,messageId:turn.answerId,rev:turn.committedRev});
      }
      this.db.discardReplay(turn?.c);this.live.delete(id);return;
    }
    const input=this.live.get(id);
    if(!input)return;
    if(e.type==='user/message'&&e.data.source?.kind==='user'){
      input.userId=e.data.id;
      input.text=[input.text,plain(e.data)].filter(Boolean).join('\n');
    }
    if(e.type==='assistant/message'&&input.round&&!e.data.interrupted){
      try{
        const {round,c}=input;
        const saved=this.db.recordRound(c,round,n=>this.j.add(id,input,e,c.tip,n,c));
        this.lenses.delete(id);
        input.answerId=e.data.message.id;
        input.committedRev=saved.rev;
        this.errors.delete(id);
      }catch(err){
        input.commitError=true;
        this.errors.set(id,'故事状态未保存，请先检查本轮记录。');
        throw err;
      }finally{delete input.round}
    }
  }
  async *route(runtime,session,options,next){
    if(!eligible(session)||options.purpose||!this.live.has(session.id)){yield* next();return}
    await this.inherit(session);
    const config=this.config(session);
    if(!config.active){yield* next();return}
    if(!this.j.get(session.id))this.j.put(session.id,config);
    const input=this.live.get(session.id);
    expect(input?.userId,'缺少本轮玩家原文，未提交故事');
    expect(!this.errors.has(session.id),'请先检查上一轮的状态');
    const selected=this.cursor(session.id,config);
    input.base=selected;
    const pending=this.pending.get(session.id);
    this.pending.delete(session.id);
    if(pending&&pending.expires>Date.now()){
      expect(pending.rev===selected.rev&&pending.prompt===input.text,'重生成请求已变化，请重试');
      if(pending.replace)this.j.supersede(session.id,pending.replace);
      if(pending.cut!==undefined){
        input.rewriteCut=pending.cut;
        input.c=this.db.prepareReplay(selected,pending.cut);
        if(pending.authored){input.authored=pending.authored;input.c.action='rewrite'}
        else if(pending.edited)input.c.action='edit';
      }
    }
    const c=input.c??selected;
    // A DSH fork replays queued, unclaimed input. Cut before the inbox insertion.
    if(session.readEvents){
      const log=await session.readEvents(Math.max(0,input.startSeq-256),input.startSeq);
      const enqueue=log.find(e=>e.type==='agent/inbox/spliced'&&e.data.inserted.some(m=>m.id===input.userId));
      if(enqueue)input.startSeq=enqueue.seq;
    }
    delete input.round;
    input.calls=[];
    const lens=this.lenses.get(session.id);
    if(!c.parent&&lens?.rev===c.rev&&lens.root===c.root&&lens.branch===c.branch)input.lens=lens.actor;
    const names=Object.create(null),original=new Map();
    for(const r of this.db.roleNames(c.branch)){
      if(!original.has(r.id))original.set(r.id,r.name);
      names[r.name]=original.get(r.id);
    }
    const engine=config.nativeActors!==false&&this.actors?this.actors.bind(session,runtime,selected.root,names):runtime;
    const sound=this.breeze?.ready?this.preferences(session.id,c,config):null;
    const voiceDirection=id=>sound&&sound.casting[id]?.level!=='off'&&
      casting(sound,id,{},this.breeze.settings).provider==='breeze';
    yield* perform(engine,options,{db:this.db,c,config,input,voiceDirection,prepare:round=>{
      expect(this.live.get(session.id)===input&&this.db.cursor(selected.root).rev===selected.rev,'本轮已经失效');
      Object.assign(input,{round,c});
    }});
  }
  preferences(id,c,config,{photos=false}={}){
    const actors=this.db.snapshot(c.branch).actors,identities=this.db.cardKeys(c.branch);
    if(config.player&&identities[config.player])identities['@player']=identities[config.player];
    const voices={},casting={},sources={},faces={},pictures={},local=photos?this.j.faces(id):{};
    for(const actor of ['@director','@narrator','@player',...actors.map(a=>a.id)]){
      const key=identities[actor],base=key?this.j.defaults(key):{};
      const selected=actor==='@player'&&config.player?config.player:actor;
      const custom=k=>config.voices?.[k]||config.casting?.[k];
      const pick=custom(actor)?actor:custom(selected)?selected:null;
      const pref=pick?{azure:config.voices?.[pick],cast:config.casting?.[pick]}:base.sound;
      if(pref?.azure)voices[actor]=pref.azure;
      if(pref?.cast)casting[actor]=pref.cast;
      sources[actor]={local:!!pick,inherited:!!base.sound,canSave:!!key};
      if(photos&&!actor.startsWith('@')){
        const picture=local[config.mode+'/'+actor]??local[actor];
        if(picture||base.portrait)faces[actor]=picture||base.portrait;
        pictures[actor]={local:!!picture,inherited:!!base.portrait};
      }
    }
    return {voices,casting,sources,faces,pictures};
  }
  // Explicit maintenance operation for transferring an existing cast. The Web
  // endpoint never accepts a foreign session as the source of preferences.
  saveDefaults(id,chosen){
    const config=this.j.get(id);
    expect(config,'当前会话尚未绑定故事');
    const c=this.cursor(id,config),keys=this.db.cardKeys(c.branch);
    if(config.player)keys['@player']=keys[config.player];
    const changed=[],values=[];
    for(const actor of chosen){
      const cast=cleanCast(config.casting)[actor],azure=config.voices?.[actor];
      if(!keys[actor]||!cast&&!azure)continue;
      expect(!azure||voices.includes(azure),'无效声线');
      values.push([keys[actor],{cast,azure}]);
      changed.push(actor);
    }
    this.j.db.exec('SAVEPOINT cast_defaults');
    try{
      for(const [key,value] of values)this.j.setDefault(key,'sound',value);
      this.j.db.exec('RELEASE cast_defaults');
    }catch(error){
      this.j.db.exec('ROLLBACK TO cast_defaults; RELEASE cast_defaults');
      throw error;
    }
    return changed;
  }
  get canRead(){return !!(this.stage.speech||this.breeze?.ready)}
  async renderVoice(text,cast,part,signal,check){
    if(cast.provider==='breeze'){
      expect(this.breeze?.ready,'请先连接 BreezeBlue，或为该角色另选 Azure 声线');
      return this.breeze.speak(text,cast,part,signal,check);
    }
    expect(this.stage.speech,'请先连接 Azure，或为该角色另选 BreezeBlue 声线');
    expect(voices.includes(cast.azure),'请检查声线');
    return this.azureCache.get([cast.azure,text],()=>this.stage.speech(text,cast.azure,signal),signal);
  }
  async handle(id,p,session,signal){
    expect(eligible(session),'请在普通 DSH 项目会话打开故事');
    const {op}=p;
    if(op==='createProject'){
      const name=p.name?.trim();
      expect(name&&name.length<=70&&!/[\\/:*?"<>|\x00-\x1f]/.test(name)&&!name.endsWith('.'),'项目名称无效');
      const base=join(homedir(),'DSH Stories');
      mkdirSync(base,{recursive:true});
      const path=join(base,name);
      try{mkdirSync(path)}catch(e){if(e.code==='EEXIST')throw Error('同名项目已存在，请在工作区打开或另取名称');throw e}
      return {path};
    }
    if(op==='link'){
      const r=this.j.round(id,p.messageId);
      expect(r&&typeof p.child==='string'&&p.child.length<=180&&p.child!==id,'未找到分支来源');
      this.links.set(p.child,{parent:id,end:p.after?r.endSeq+1:r.startSeq,cut:p.after?r.afterN:r.beforeN});
      return {ok:true};
    }
    if(op==='adopt'){
      const parent=this.j.get(p.parent);
      const r=parent&&this.j.round(p.parent,p.messageId);
      expect(r&&session.header.isSeeded&&session.inheritedEventCount===(p.after?r.endSeq+1:r.startSeq),'回退位置与会话不一致');
      const sample=await session.readEvents(Math.max(0,session.inheritedEventCount-80),session.inheritedEventCount);
      const tail=[...sample].reverse().find(e=>e.type==='assistant/message'&&!e.data.interrupted);
      if(p.after)expect(tail?.data.message.id===r.answerId,'回退消息不一致');
      else if(tail){
        const previous=this.j.round(p.parent,tail.data.message.id);
        const last=this.j.previous(p.parent,r.beforeN);
        expect(previous?previous.afterN<=r.beforeN:!last||tail.seq>last.endSeq,'请检查上一个回合');
      }
      const current=this.j.get(id);
      this.links.delete(id);
      if(!current)this.copy(p.parent,id,p.after?r.afterN:r.beforeN);
      else expect(current.parent===p.parent,'子会话已有独立进度');
    }else if(op!=='status'||!this.live.has(id))await this.inherit(session);
    let config=this.config(session);
    const busy=this.live.has(id);
    if(op==='previewVoice'){
      const cast=p.provider==='breeze'?cleanCast({preview:p}).preview:{provider:'azure',azure:p.voice};
      const part={type:'dialogue',text:sampleLine,mood:p.mood};
      return {audio:await this.renderVoice(sampleLine,cast,part,signal)};
    }
    if(op==='breezeManage'){
      expect(this.breeze?.ready&&config.active&&!busy,'请连接语音服务，等待本轮结束');
      return this.breeze.manage(p,voice=>this.j.voiceInUse(voice));
    }
    if(['breezeList','breezeCredit','breezeDesign','breezeSave'].includes(op)){
      const b=this.breeze;
      expect(b?.ready,'请先连接 BreezeBlue');
      if(op==='breezeList')return b.list(p);
      if(op==='breezeDesign')return b.design(p,id);
      if(op==='breezeSave')return b.save(p,id);
      const account=b.settings;
      const credit=await b.credit();
      expect(account===b.settings,'语音账号已切换');
      Object.assign(b,credit);
      return b.info();
    }
    if(op==='status')return {active:config.active,busy,thoughts:config.thoughts,speech:this.canRead,
      preset:this.preset(session)===storyPreset,started:!!this.j.last(id),tip:config.active?this.cursor(id,config).tip:0};
    if(op==='finished'){
      const last=this.finished.get(id);
      if(!last||busy||!config.active||!this.canRead||last.seq!==p.seq)return {ready:false};
      const c=this.cursor(id,config);
      return c.rev===last.rev&&this.routes(id,c).get(last.messageId)?.selected
        ?{ready:true,messageId:last.messageId,rev:c.rev}:{ready:false};
    }
    if(op==='cancelRetry'){
      if(this.pending.get(id)?.key===p.key)this.pending.delete(id);
      return {ok:true};
    }
    if(op==='crew'||op==='inspect'&&p.live){
      if(!config.active)return {busy:false,calls:[]};
      const turn=this.live.get(id);
      if(turn?.note)return {busy:true,calls:[]};
      let calls=turn?.calls??[],messageId;
      if(!turn){
        const c=this.cursor(id,config);
        const r=this.j.lastVisible(id,c.branch,c.tip);
        if(r){calls=this.j.calls(id,r.answerId);messageId=r.answerId}
      }
      if(op==='inspect')return {busy:!!turn,calls,messageId};
      const rows=calls.map(({name,started,ms,model,tokens})=>({
        name,started,ms,model,tokens,status:ms==null&&turn?'running':'done'
      }));
      for(const name of (turn?.cast??[]).slice(Math.max(0,calls.length-(turn?.castOffset??1))))rows.push({name,status:'waiting'});
      return {busy:!!turn,calls:rows,messageId};
    }
    if(op==='viewpoints'||op==='lens'){
      const c=this.cursor(id,config);
      expect(c.rev===p.rev,'版本已变化，请刷新后再试');
      if(op==='lens'){
        expect(!busy&&config.active&&config.offstage!==false,'请启用场外剧情并等待本轮结束');
        if(p.actor){
          expect(p.actor!==config.player&&this.db.snapshot(c.branch).actors.some(a=>a.id===p.actor),'请选择非玩家角色');
          if(this.lenses.size>=64)this.lenses.delete(this.lenses.keys().next().value);
          this.lenses.set(id,{...c,actor:p.actor});
        }else this.lenses.delete(id);
        return {ok:true};
      }
      const director=p.perspective==='director';
      const page=this.db.viewpoints(c,{director,before:p.before});
      const routes=[...this.routes(id,c).values()].filter(r=>r.selected);
      const index=new Map(routes.map((r,i)=>[r.beforeN+2,{round:i+1,messageId:r.answerId}]));
      for(const row of page.rows)Object.assign(row,index.get(row.n));
      const lens=this.lenses.get(id);
      if(director&&lens?.rev===c.rev&&lens.root===c.root&&lens.branch===c.branch)page.lens=lens.actor;
      return page;
    }
    const manage=['forkPath','renamePath','restorePath','deletePath'].includes(op);
    if(manage||['rewrite','edit','editSource','retry','rollback','choosePath','tree','inspect','portrait','faces'].includes(op)){
      const c=this.cursor(id,config);
      if(op==='tree')return this.tree(id,c);
      if(op==='faces'){
        const {faces}=this.preferences(id,c,config,{photos:true});
        return {faces,names:this.db.snapshot(c.branch).actors.map(a=>[a.name,a.id])};
      }
      if(op==='inspect'){
        const r=p.messageId?this.j.round(id,p.messageId):this.j.lastVisible(id,c.branch,c.tip);
        if(!r)return {calls:[]};
        expect(this.routes(id,c).get(r.answerId)?.selected,'请切换到对应版本');
        return {calls:this.j.calls(id,r.answerId),n:r.afterN};
      }
      expect(config.active&&!busy,'请等待当前故事生成完成');
      expect(p.rev===c.rev,'版本已变化，请刷新后再试');
      if(manage){
        let cut=p.start?0:c.tip;
        if(op==='forkPath'&&p.messageId){
          const point=this.routes(id,c).get(p.messageId);
          expect(point?.selected,'该轮已不在当前分支');
          cut=point.answerId===this.j.lastVisible(id,c.branch,c.tip)?.answerId?c.tip:point.afterN;
        }
        const next=this.db.changePath(c,op,{branch:p.branch,title:p.title,cut});
        this.pending.delete(id);
        return {ok:true,branch:next.branch,rev:next.rev};
      }
      if(op==='edit'||op==='editSource'){
        expect(typeof p.messageId==='string','缺少玩家消息');
        const r=this.j.round(id,p.messageId);
        const draft=!r&&this.j.draft(id,p.messageId,c);
        expect(r?r.userId===p.messageId&&this.routes(id,c).get(r.answerId)?.selected:
          draft&&!draft.hidden,'这条发言已不在当前版本');
        const cut=r?r.beforeN:draft.rewriteCut??(draft.beforeN<c.tip?draft.beforeN:undefined);
        if(op==='editSource')return {prompt:(r||draft).prompt,branch:cut!==undefined};
        const prompt=typeof p.prompt==='string'?p.prompt.trim():'';
        expect(prompt&&prompt.length<=16000,'请输入 1 至 16000 字');
        expect(!this.errors.has(id),'请先检查上一轮的状态');
        const key=randomUUID();
        this.pending.set(id,{key,cut,prompt,edited:true,replace:draft?.userId,rev:c.rev,expires:Date.now()+60000});
        return {key,prompt};
      }
      if(op==='portrait'){
        expect(this.db.snapshot(c.branch).actors.some(x=>x.id===p.actor),'未知角色');
        const photo=p.photo;
        expect(typeof photo==='string'&&(!photo||photo.length<41000&&/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(photo)),'请使用缩小后的头像');
        if(p.saveDefault){
          expect(!this.j.last(id),'开演后只能设置本局头像');
          this.j.setDefault(this.db.cardKeys(c.branch)[p.actor],'portrait',photo);
        }
        this.j.portrait(id,p.actor,'');
        this.j.portrait(id,config.mode+'/'+p.actor,p.saveDefault?'':photo);
        return {ok:true};
      }
      if(op==='choosePath'){
        expect(this.db.versions(c.root).some(v=>v.branch===p.branch),'无法切换到其他会话的版本');
        this.db.switchTo(c,p.branch);
      }else{
        const r=this.j.round(id,p.messageId);
        expect(r&&this.routes(id,c).get(r.answerId)?.selected,'该消息已不在当前路径');
        if(op==='retry'||op==='rewrite'){
          const key=randomUUID();
          const authored=op==='rewrite'?this.db.reviseRound(c,r,p.edits):undefined;
          this.pending.set(id,{key,cut:r.beforeN,prompt:r.prompt,authored,rev:c.rev,expires:Date.now()+60000});
          return {key,prompt:r.prompt};
        }
        this.db.rewind(c,p.after?r.afterN:r.beforeN);
      }
      this.pending.delete(id);
      this.errors.delete(id);
      return {ok:true};
    }
    if(op==='cut'){
      const r=this.j.round(id,p.messageId);
      expect(r&&!busy,'这条消息没有可用的故事版本，或仍在生成');
      if(!p.after){
        const previous=this.j.previous(id,r.beforeN);
        expect(!previous||previous.endSeq<r.startSeq,'这条输入在上一轮完成前已排队，请从上一轮重新开始');
      }
      return {atSeq:p.after?r.endSeq:r.startSeq-1,prompt:r.prompt};
    }
    if(op==='extra'||op==='extras'){
      const list=op==='extras'?p.items:[p];
      expect(Array.isArray(list)&&list.length<=64,'一次最多读取 64 条消息');
      let cursor;
      const rows=list.map(item=>{
        if(!config.active)return {active:false};
        const seq=Number.isSafeInteger(item?.seq);
        expect(seq||typeof item?.messageId==='string','缺少消息标识');
        const r=seq?this.j.at(id,item.seq):this.j.round(id,item.messageId);
        if(!r){
          if(seq||!item.user)return {active:false};
          const c=cursor??=this.cursor(id,config);
          const draft=this.j.draft(id,item.messageId,c);
          return draft?{active:true,draft:true,hidden:draft.hidden,rev:c.rev,branch:c.branch}:{active:false};
        }
        const c=cursor??=this.cursor(id,config);
        const route=this.routes(id,c).get(r.answerId);
        if(!route?.selected)return {active:true,hidden:true,rev:c.rev};
        const base={active:true,rev:c.rev,speech:this.canRead,index:route.index,options:route.options};
        if(op==='extras'&&!seq)return base;
        if(op==='extras'&&!config.thoughts&&!item.script)return {...base,parts:[]};
        const lines=this.db.transcript(c,r.beforeN+1,r.afterN);
        return {...base,parts:lines.flatMap(x=>
          (x.parts||[{type:x.kind,text:x.body}]).map((b,i)=>({n:x.n,i,type:b.type,actor:x.actor,
            ...item.script&&b.type==='dialogue'?{mood:dialogueMood(b)}:{},
            name:x.actor?this.db.roleCard(c.branch,x.actor).split('\n')[0]:undefined,
            text:b.type==='thought'?(config.thoughts?b.text:undefined):item.script?b.text:undefined})).filter(b=>b.type!=='thought'||b.text))};
      });
      return op==='extra'?rows[0]:rows;
    }
    const read=['panel','search','exportOpening','exportText','exportState','addressLog','speak','checkOpening','adopt'];
    if(!read.includes(op))expect(!busy,'请先停止本轮生成');
    if(op==='editSetting'||op==='discardDraft'){
      const c=this.cursor(id,config);
      expect(p.rev===c.rev&&p.branch===c.branch&&config.active,'当前分支已变化或未启用故事');
      if(op==='discardDraft'){
        const draft=this.j.draft(id,p.messageId,c);
        expect(draft&&!draft.hidden,'未完成的消息已变化');
        this.j.supersede(id,p.messageId);
      }else this.db.editSetting(c,p,config.player);
      this.pending.delete(id);this.lenses.delete(id);
    }else if(op==='archive'){
      expect(['book','opening'].includes(p.kind)&&typeof p.remove==='boolean','请选择资料');
      if(p.kind==='opening')this.db.readOpening(p.book);else this.db.readWorldbook(p.book);
      this.j.archive(p.kind,p.book,p.remove);
    }else if(op==='configure'){
      const {mode,player,active,thoughts,project}=p;
      expect(mode==='blank'||typeof mode==='string'&&/^book:[a-f0-9]{64}$/.test(mode),'请选择有效的开局');
      expect(typeof active==='boolean'&&typeof thoughts==='boolean'&&typeof player==='string','设置不完整');
      expect(!this.j.last(id)||config.mode===mode,'切换开局请新建会话');
      const c=this.cursor(id,{mode});
      expect(!player||this.db.snapshot(c.branch).actors.some(a=>a.id===player),'请选择玩家身份');
      const assigned={};
      for(const [key,value] of Object.entries(p.voices??{}))if(voices.includes(value))assigned[key]=value;
      const switchBook=config.mode!==mode;
      const sound=switchBook?this.j.switchSound(id,config,mode):{voices:assigned,casting:cleanCast(p.casting??config.casting)};
      if(!switchBook&&player!==config.player){
        delete sound.casting['@player'];delete sound.voices['@player'];
      }
      config={...config,active,mode,player,thoughts,...sound};
      if(typeof p.spatial==='boolean')config.spatial=p.spatial;
      if(typeof p.offstage==='boolean')config.offstage=p.offstage;
      if(config.offstage===false||!active||config.player===this.lenses.get(id)?.actor)this.lenses.delete(id);
      if(typeof p.nativeActors==='boolean')config.nativeActors=p.nativeActors;
      if(typeof p.purge==='boolean')config.purge=p.purge;
      this.j.put(id,config);
      if(session.header.cwd&&typeof project==='boolean'){
        const basePlayer=player&&mode!=='blank'&&/^role-\d+$/.test(player)?player:'';
        this.j.setProject(session.header.cwd,project?{...config,voices:{},casting:{},player:basePlayer,active:true,parent:undefined}:null);
      }
    }else if(op==='voiceSetting'){
      const c=this.cursor(id,config),actor=p.actor;
      expect(c.rev===p.rev&&p.mode===config.mode,'版本已变化，请刷新');
      expect(['@narrator','@director','@player'].includes(actor)||this.db.snapshot(c.branch).actors.some(a=>a.id===actor),'请选择角色');
      const key=actor==='@player'&&config.player?config.player:actor;
      const next={...config,voices:{...config.voices},casting:{...config.casting}};
      if(key===config.player){delete next.voices['@player'];delete next.casting['@player']}
      const cast=cleanCast({[key]:p.cast})[key];
      if(!p.reset)expect(cast&&(cast.provider==='breeze'?cast.voice:voices.includes(p.azure)),'请选择有效的声线');
      const value=p.reset?null:{cast,azure:voices.includes(p.azure)?p.azure:undefined};
      if(p.saveDefault){
        expect(!this.j.last(id),'开演后只能设置本局声线');
        this.j.setDefault(this.db.cardKeys(c.branch)[key],'sound',value);
      }
      delete next.voices[key];delete next.casting[key];
      if(value&&!p.saveDefault){
        next.casting[key]=value.cast;
        if(value.azure)next.voices[key]=value.azure;
      }
      this.j.put(id,next);config=next;
    }else if(op==='breeze'){
      expect(this.breeze,'当前环境不支持存储语音设置');
      await this.breeze.configure(p,!!this.stage.speech);
      config=this.config(session);
    }else if(op==='azure'){
      expect(this.speechFile,'当前环境不支持存储语音设置');
      if(p.clear===true){
        rmSync(this.speechFile,{force:true});this.stage.speech=null;this.region='';
      }else{
        expect(typeof p.key==='string'&&p.key.trim()&&p.key.length<=500&&typeof p.region==='string','请填写语音区域与密钥');
        const data={region:p.region.trim(),key:p.key.trim()},speech=azureSpeech({...data,transport:this.transport});
        const tmp=this.speechFile+'.'+randomUUID();
        writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flag:'wx'});
        renameSync(tmp,this.speechFile);this.stage.speech=speech;this.region=data.region;
      }
      this.speechWarning='';
      this.azureCache=new AudioCache();
    }else if(op==='importOpening'){
      const {id:book}=this.db.installOpening(p.data);
      this.j.archive('opening',book,false);
      return {library:this.db.library(),book};
    }else if(op==='readWorldbook'){
      return this.db.readWorldbook(p.book);
    }else if(op==='saveWorldbook'){
      const saved=this.db.saveWorldbook(p.data);
      this.j.archive('book',saved.id,false);
      return {saved,shelf:this.db.worldbooks().filter(b=>!this.j.archived('book').includes(b.id))};
    }else if(op==='setMilestone'){
      const c=this.cursor(id,config);
      expect(p.rev===c.rev&&config.active&&!busy,'版本有变动或正在生成，请稍后再试');
      this.db.setMilestone(c,p.name,p.done);
    }else if(op==='setWorldLinks'){
      const c=this.cursor(id,config);
      expect(p.rev===c.rev&&config.active&&!busy,'版本有变动或正在生成，请稍后再试');
      this.db.setWorldLinks(c,p.links);
    }else if(op==='updateWorld'){
      const c=this.cursor(id,config);
      expect(p.rev===c.rev&&config.active&&!busy,'版本有变动或正在生成，请稍后再试');
      this.db.updateWorld(c,p.book);
    }else if(op==='book'){
      return p.mode==='blank'?{characters:[],world:[]}:this.db.readOpening(p.mode.slice(5));
    }else if(op!=='panel'&&op!=='adopt'){
      expect(['role','note','search','editMemory','deleteMemory','exportOpening','exportText','exportState','addressLog','speak','switch','checkOpening'].includes(op),'请用 DSH 输入框发送故事');
      if(op==='switch'){
        const c=this.cursor(id,config);
        expect(this.db.versions(c.root).some(v=>v.branch===p.branch&&v.tip===c.tip),'跨轮次回退请用消息旁的按钮');
      }
      const render=op==='speak'?(text,who,part,c,check)=>{
        expect(config.active,'请在故事模式下朗读');
        // Authoritative casting and mood come from this exact branch, never from client text.
        const cast=casting(this.preferences(id,c,config),who,defaults(this.db.snapshot(c.branch).actors),this.breeze?.settings);
        return this.renderVoice(text,cast,part,signal,check);
      }:null;
      const result=await this.stage.handle(nativeId(id),{...p,mode:config.mode,showThoughts:config.thoughts,spatial:config.spatial},render);
      if(!['role','note','editMemory','deleteMemory','switch'].includes(op))return result;
    }
    const c=this.cursor(id,config),db=this.db;
    const view=this.stage.view(c,Infinity,config.thoughts);
    const info=db.snapshot(c.branch);
    const currentBook=config.mode.startsWith('book:')?db.worldId(c.branch)??config.mode.slice(5):null;
    const rawWorld=db.activeWorld(c.branch),world=openingWorld(rawWorld,info.fields);
    const cards=info.actors.map(person=>{
      const body=db.roleCard(c.branch,person.id);
      const {desire,conflict}=tendenciesFor({person,fields:info.fields,card:body,entries:world});
      return {id:person.id,body,desire,conflict};
    });
    const {faces,pictures,...sound}=this.preferences(id,c,config,{photos:true});
    const links=db.worldLinks(c.branch),hidden=new Set(this.j.archived('opening')),removed=new Set(this.j.archived('book'));
    const aliases=db.roleNames(c.branch);
    const shelf=db.worldbooks().map(b=>!b.eligible?b:{...b,eligible:[...new Set(b.eligible.map(n=>info.actors.find(a=>a.id===aliases.find(r=>r.name===n)?.id)?.name??n))]});
    const archive={opening:view.library.filter(b=>hidden.has(b.id)),book:shelf.filter(b=>removed.has(b.id))};
    const library=view.library.filter(b=>!hidden.has(b.id)||config.mode==='book:'+b.id||b.id===currentBook);
    return {...view,sound,pictures,archive,library,currentBook,shelf:shelf.filter(b=>!removed.has(b.id)||links.some(l=>l.id===b.id)),links,progress:db.progress(c.branch),faces,fields:info.fields,config,started:!!this.j.last(id),busy,region:this.region||'',speechWarning:this.speechWarning,
      speech:this.canRead,azure:!!this.stage.speech,breeze:this.breeze?.info()??{ready:false},
      cwd:session.header.cwd,project:!!this.j.project(session.header.cwd),canSpawn:!!this.actors?.available(),
      error:this.errors.get(id),cards,world,ruleIndices:world.map(w=>rawWorld.indexOf(w))};
  }
}
