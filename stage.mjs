import {memoryLimit} from './memory.mjs';
import {prepareOpening} from './openings.mjs';
import {scripted} from './script.mjs';
import {defaults,voiceOf,voices} from './voices.mjs';
import {plan,relationTerm} from './director.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {addressChange} from './address.mjs';
import {initialPack} from './pack.mjs';
import {StoryStore} from './story-store.mjs';

const role=(id,name,card)=>({key:'card-'+id,kind:'role',owner:id,slot:'@role',body:name+'\n'+card});
const field=(owner,kind,slot,body,links=[])=>({key:randomUUID(),owner,kind,slot,body,links});
const expect=(ok,message)=>{if(!ok)throw new Error(message)};
const text=(s,limit=8192)=>{expect(typeof s==='string'&&s.trim()&&s.length<=limit,'请检查内容和长度');return s.trim()};
export const idFor=(session,mode)=>createHash('sha256').update(JSON.stringify([session,mode])).digest('hex');

export class Stage {
  constructor(file,{generate,packDir,speech}={}){
    this.jobs=new Map();this.speech=speech;this.db=new StoryStore(file);this.generate=generate;this.packDir=packDir;
  }
  close(){this.db.close()}
  start(root,mode){
    const db=this.db;
    try{return db.cursor(root)}catch(err){if(err.message!=='story not open')throw err}
    let start=mode==='pack'?initialPack(this.packDir):{pack:{},initial:[]};
    if(mode.startsWith('book:')){
      const opening=db.readOpening(mode.slice(5));
      start={pack:{opening},initial:prepareOpening(opening).initial};
    }
    try{db.info(root)}catch(e){
      if(e.message!=='unknown save')throw e;
      db.create(root,{...start.pack,mode},start.initial);
    }
    return db.openStory(root);
  }
  view(c,before=Infinity,showThoughts=false,snapshot=this.db.snapshot(c.branch)){
    const db=this.db,{mode,actors,fields}=snapshot;
    const end=Math.min(c.tip,before-1);
    const lines=db.transcript(c,Math.max(0,end-24),end);
    const page=lines.slice(-24).map(row=>{
      if(!row.parts||showThoughts)return row;
      // Keep original block positions for TTS without sending a hidden text or a replacement copy.
      const parts=row.parts.flatMap((part,index)=>part.type==='thought'?[]:[{...part,index}]);
      return {...row,parts,body:parts.map(p=>p.text).join('\n')};
    });
    return {mode,library:db.library(),actors,rev:c.rev,tip:c.tip,lines:page,more:lines.length>24,
      branch:c.branch,versions:db.versions(c.root),fields:fields.filter(x=>x.n>0||x.kind==='address'||x.kind==='relationship'),
      online:!!this.generate,hasPack:!!this.packDir,speech:!!this.speech,voices,defaults:defaults(actors)};
  }
  async handle(sessionId,p,renderVoice){
    const {mode,op}=p;
    expect(typeof sessionId==='string'&&sessionId.length>0&&(['blank','pack'].includes(mode)||typeof mode==='string'&&/^book:[a-f0-9]{64}$/.test(mode))&&
      (mode!=='pack'||this.packDir),'无法打开该故事');
    const root=idFor(sessionId,mode),db=this.db;
    let c=this.start(root,mode);
    const showThoughts=p.showThoughts===true;
    if(op==='view')return this.view(c,Number.isSafeInteger(p.before)?p.before:Infinity,showThoughts);
    if(op==='stop'){
      const active=this.jobs.get(root);
      expect(active&&active.job===p.job&&active.rev===p.rev,'该任务已经结束');
      this.jobs.delete(root);
      return this.view(db.cancel(c),Infinity,showThoughts);
    }
    expect(c.rev===p.rev,'版本已变动，请重新载入');
    if(['rewind','switch'].includes(op))this.jobs.delete(root);
    if(op==='checkOpening'){
      const {summary}=prepareOpening(p.data);
      return {...summary,exists:db.library().some(x=>x.id===summary.id)};
    }
    if(op==='importOpening'){
      const item=db.installOpening(p.data);
      return {...this.view(c,Infinity,showThoughts),imported:item};
    }
    if(op==='exportOpening'||op==='exportState'){
      const data=db.exportSettings(c,op==='exportState');
      return {text:JSON.stringify(data,null,2)+'\n',name:data.title+'.story.json'};
    }
    if(op==='exportText'){
      const labels=new Map(db.snapshot(c.branch).actors.map(x=>[x.id,x.name]));
      const lines=[];
      for(const r of db.transcript(c)){
        if(r.kind==='direction')continue;
        const speaker=r.kind==='input'?'玩家':r.kind==='scene'?'旁白':labels.get(r.actor);
        const parts=r.parts||[{type:'dialogue',text:r.body}];
        for(const block of parts)if(block.type!=='thought'){
          lines.push('〔'+speaker+(block.type==='action'?' · 动作':'')+'〕'+block.text);
        }
      }
      expect(lines.length,'当前版本没有可导出的对话');
      return {text:lines.join('\n\n')+'\n',name:'故事对话-'+c.tip+'.txt'};
    }
    if(op==='addressLog'){
      return {rows:db.addresses(c.branch,p.actor,{target:p.target,scene:p.scene,use:p.use},{history:true}).slice(0,50)};
    }
    if(op==='search'){
      expect(typeof p.query==='string'&&p.query.length<=500,'检索词过长');
      const rows=db.recall(c.branch,p.actor,p.query,21,{includeThoughts:showThoughts,offset:p.offset});
      return {more:rows.length>20,rows:rows.slice(0,20).map(({n,key,words,tags,body,kind,edit,slot})=>({
        n,key,words,tags,body,kind,edited:edit!=null,
        origin:n===0?'开局记录':slot?.startsWith('manual.')?'手动补充':key.startsWith('away-')?'场外经历':
          ({speech:'听见的对白',action:'现场行动',observation:'亲历记录',thought:'个人内心',hearsay:'他人转述',summary:'记忆摘要',belief:'个人认知'})[kind]||'这条记录没有更详细的来源',
        speaker:['speech','action','thought'].includes(kind)?db.memorySpeaker(c.branch,n,p.actor):'',
        limit:memoryLimit({body,n,kind,slot})
      }))};
    }
    if(op==='editMemory'||op==='deleteMemory'){
      expect(!this.jobs.has(root),'请先停止正在进行的演出');
      if(op==='editMemory')expect(typeof p.text==='string','请填写记忆内容');
      c=db.changeMemory(c,p.actor,p.key,op==='deleteMemory'?null:p.text,{includeThoughts:showThoughts,words:p.words,tags:p.tags});
      return this.view(c,Infinity,showThoughts);
    }
    if(op==='speak'){
      expect(renderVoice||this.speech,'请先连接语音服务');
      expect(Number.isSafeInteger(p.n)&&p.n>0,'请检查消息序号');
      const row=db.transcript(c,p.n,p.n)[0];
      expect(row&&(renderVoice||voices.includes(p.voice)),'请检查声线和消息');
      const part=row.parts?.[p.part];
      if(row.parts)expect(Number.isSafeInteger(p.part)&&part&&part.type!=='thought','不朗读内心独白');
      const speaker=part?.type==='action'?'@narrator':voiceOf(row);
      const check=()=>expect(db.cursor(root).rev===p.rev,'版本已变动，取消朗读');
      const audio=renderVoice
        ?await renderVoice(part?.text??row.body,speaker,part,c,check)
        :await this.speech(part?.text??row.body,p.voice);
      check();
      return {audio,speaker,...part?.space&&p.spatial?{space:part.space}:{}};
    }
    const external=(op==='direct'||op==='replan'||(['retry','reply'].includes(op)&&!p.manual));
    const entry={job:p.job,rev:p.rev};
    if(external){
      expect(this.generate&&typeof p.job==='string'&&p.job.length>=8,'当前请求缺少模型适配器');
      expect(!this.jobs.has(root),'请先停止正在进行的演出');
      this.jobs.set(root,entry);
    }
    try{
      if(op==='rewind')c=db.rewind(c,p.cut);
      else if(op==='switch')c=db.switchTo(c,p.branch);
      else{
        const {actors}=db.snapshot(c.branch);
        const cast=actors.map(x=>x.id);
        const witnesses=()=>{expect(Array.isArray(p.hearers)&&p.hearers.every(a=>cast.includes(a)),'请检查在场角色');return p.hearers};
        if(op==='direct'||op==='replan'){
          const result=await db.direct(c,{replace:op==='replan'?p.n:undefined,generate:(story,signal)=>plan(this.generate,story,signal)});
          c=result.cursor;
          for(const actor of result.actors){
            if(this.jobs.get(root)!==entry)break;
            const target=result.actors.find(id=>id!==actor);
            const options=target?{address:{target,scene:"日常",use:"direct",facts:{旁人:result.actors.length>2}}}:{};
            c=await db.reply(c,{actor,hearers:result.actors,options,generate:scripted(this.generate)});
          }
        }else if(op==='role'){
          const name=text(p.name,40);
          expect(!name.includes('\n')&&!db.roleNames(c.branch).some(a=>a.name===name),'请用不重复的单行角色名');
          c=db.say(c,{kind:'direction',text:'导演加入角色 · '+name,events:[role(randomUUID(),name,text(p.text))]});
        }else if(op==='scene'){
          const body=text(p.text);
          c=db.say(c,{kind:'scene',text:body,events:witnesses().map(id=>field(id,'observation','@scene',body))});
        }else if(op==='say'){
          c=db.say(c,{text:text(p.text),hearers:witnesses()});
        }else if(op==='note'){
          const kind=p.kind,actor=p.actor;
          const target=actors.find(a=>a.id===p.target);
          const partner=kind==='relationship'&&p.relation==='spouse';
          if(partner)expect(target&&actor!==p.target,'请指定关系的另一方');
          const term=partner?relationTerm({married:true,gender:p.gender}):'';
          const body=partner?target.name+'是我的'+term:text(p.text,kind==='relationship'?240:1800);
          if(kind==='relationship')expect(target,'请选择关系对象');
          expect(['world','profile','relationship','observation','address'].includes(kind),'不支持的设定类型');
          expect(kind==='world'||cast.includes(actor),'请选择角色');
          const slot=kind==='relationship'&&target?'关系':text(p.slot,46);
          let event;
          if(kind==='address'){
            expect(cast.includes(p.target)&&p.target!==actor,'请选择另一位角色');
            const old=db.addresses(c.branch,actor,{target:p.target,scene:slot,use:p.use??'direct'})[0]?.forms||[];
            const forms=[...old];
            for(const name of body.split(/[、,，]/u).map(x=>x.trim()).filter(Boolean)){
              if(!forms.some(f=>f.name===name))forms.push({name,when:forms.length?'备选':'通常'});
            }
            expect(forms.length>old.length&&forms.length<=24&&forms.every(f=>f.name.length<=32),'请添加新的称呼，每项至多 32 字，每组最多 24 项');
            event=addressChange({key:randomUUID(),speaker:actor,target:p.target,scene:slot,use:p.use,forms,basis:'player',reason:'玩家指定'});
          }else if(kind==='relationship'&&target){
            expect(actor!==p.target,'请指定另一位角色');
            event=field(actor,kind,'tie.'+p.target,partner?body:target.name+'是我的'+body);
          }
          else event=field(kind==='world'?'@world':actor,kind,'manual.'+kind+'.'+slot,body);
          const prior=db.snapshot(c.branch).fields.find(r=>r.owner===event.owner&&r.slot===event.slot);
          if(kind==='profile'&&['亲密倾向','冲突倾向'].includes(slot)&&body==='跟随设定'){
            if(prior)c=db.editSetting(c,{key:prior.key,reset:true});
          }else c=db.say(c,{kind:'direction',text:'导演补充 · '+slot+' · '+body,events:[event],versioned:!!prior});
        }else{
          expect(['reply','retry'].includes(op),'未知操作');
          const reroll=op==='retry';
          const line=reroll?db.transcript(c).find(x=>x.n===p.n):null;
          const actor=reroll?line?.actor:p.actor;
          expect(cast.includes(actor),'请选择说话角色');
          const manual=p.manual===true;
          expect(manual||this.generate,'当前请求缺少模型适配器');
          const generate=manual?async()=>({text:text(p.text),parts:[{type:p.type||'dialogue',text:text(p.text)}]}):scripted(this.generate);
          const options={};
          if(!reroll&&p.target&&p.target!==actor&&cast.includes(p.target)){
            options.address={target:p.target,scene:text(p.scene||'日常',46),use:p.use==='mention'?'mention':'direct',facts:{旁人:!!p.public}};
          }
          c=await db.reply(c,{actor,replace:reroll?p.n:undefined,hearers:reroll?undefined:witnesses(),options,generate});
        }
      }
      return this.view(c,Infinity,showThoughts);
    }finally{
      if(this.jobs.get(root)===entry)this.jobs.delete(root);
    }
  }
}
