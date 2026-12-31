import {triggers} from './scene.mjs';
import {createHash} from 'node:crypto';
import {addressChange} from './address.mjs';

export const format='dsh-story/opening-v1';
export const maxBytes=4*1024*1024;
const check=(ok,why)=>{if(!ok)throw Error(why)};
const msg=(field,why)=>'设定中的 '+field+' '+why;
function str(v,field,max=500){
  check(typeof v==='string'&&v.trim()&&v.length<=max&&!v.includes('\0'),msg(field,'需要填写 1 到 '+max+' 个字符'));
  return v.trim();
}
function list(v,field,max=1000){
  if(v===undefined)return [];
  check(Array.isArray(v)&&v.length<=max,msg(field,'应为数组，最多 '+max+' 项'));
  return v;
}
function shape(v,allowed,field){
  check(v&&typeof v==='object'&&!Array.isArray(v),msg(field,'应为对象'));
  for(const k of Object.keys(v))check(allowed.includes(k),msg(field,'包含不支持的字段 '+k.slice(0,60)));
}
function distinct(set,key,why){
  check(!set.has(key),why);
  set.add(key);
}
export function readOpening(raw){
  check(typeof raw==='string'&&Buffer.byteLength(raw)<=maxBytes,'设定文件需为 UTF-8 JSON，不能超过 4 MiB');
  try{return JSON.parse(raw.replace(/^\uFEFF/,''))}catch{throw Error('设定文件不是有效的 JSON')}
}

// Only semantic seed fields can cross the boundary. No executable commands or historical messages.
export function prepareOpening(input){
  check(input?.format===format,'请选择 dsh-story/opening-v1 格式的开局设定');
  shape(input,['format','title','storyId','characters','relationships','addresses','world','books'],'顶层');
  // An explicit story family survives revisions. Keep old openings byte-for-byte
  // stable: their canonical representation never contains this optional field.
  const {storyId}=input;
  if(storyId!==undefined)check(typeof storyId==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(storyId),'故事标识无效，请使用新建故事生成标识');
  const title=str(input.title,'title',80);
  const ids=new Map(),initial=[],seen=new Set();
  const actor=(name,path)=>{
    check(ids.has(name),msg(path,'引用了未定义的角色 '+String(name).slice(0,60)));
    return ids.get(name);
  };
  const characters=list(input.characters,'characters',160).map((c,i)=>{
    const path='characters['+i+']';
    shape(c,['name','card','memories'],path);
    const name=str(c.name,path+'.name',40);
    check(!/[\r\n]/.test(name)&&!ids.has(name),msg(path,'名字重复或包含换行'));
    const card=str(c.card,path+'.card',32000),owner='role-'+i;
    ids.set(name,owner);
    initial.push({key:'r'+i,kind:'role',owner,slot:'@role',body:name+'\n'+card});
    const memories=list(c.memories,path+'.memories',100).map((x,j)=>{
      const body=str(x,path+'.memories['+j+']',4000);
      initial.push({key:'m'+i+'-'+j,owner,slot:'past.'+j,kind:'observation',body});
      return body;
    });
    return {name,card,memories};
  });
  const relationships=list(input.relationships,'relationships').map((r,i)=>{
    const field='relationships['+i+']';
    shape(r,['from','to','relation'],field);
    const owner=actor(r.from,field),target=actor(r.to,field);
    check(owner!==target,msg(field,'不能指向自己'));
    distinct(seen,owner+'→'+target,msg(field,'重复定义了同方向关系'));
    const relation=str(r.relation,field+'.relation',240);
    initial.push({key:'rel'+i,kind:'relationship',owner,slot:'tie.'+target,body:r.to+'是我的'+relation});
    return {from:r.from,to:r.to,relation};
  });
  const addresses=list(input.addresses,'addresses').map((r,i)=>{
    const field='addresses['+i+']';
    shape(r,['from','to','scene','use','forms','reason'],field);
    const speaker=actor(r.from,field),target=actor(r.to,field);
    const scene=str(r.scene,field+'.scene',48),use=r.use??'direct';
    check(['direct','mention'].includes(use),msg(field,'用法应为 direct 或 mention'));
    const forms=list(r.forms,field+'.forms',24).map((v,j)=>{
      if(typeof v==='string')return {name:str(v,field,32),when:j?'备选':'平常'};
      shape(v,['name','when','if'],field);
      const form={name:str(v.name,field+'.name',32),when:str(v.when,field+'.when',80)};
      if(v.if!==undefined){
        check(v.if&&typeof v.if==='object'&&!Array.isArray(v.if),msg(field,'条件需要键值对'));
        form.if=Object.fromEntries(Object.entries(v.if).sort(([a],[b])=>a.localeCompare(b,'en')));
      }
      return form;
    });
    check(forms.length,msg(field,'至少填写一个称呼'));
    const reason=str(r.reason??'开局设定',field+'.reason');
    let event;
    try{event=addressChange({speaker,target,scene,use,forms,reason,key:'a'+i,basis:'prior'})}
    catch{throw Error(msg(field,'请检查称呼方向、条件和候选词是否重复'))}
    distinct(seen,speaker+event.slot,msg(field,'与已有称呼重复，请将同场合的多种叫法放到 forms 中'));
    initial.push(event);
    return {from:r.from,to:r.to,scene,use,forms,reason};
  });
  const world=list(input.world,'world').map((w,i)=>{
    const field='world['+i+']';
    shape(w,['title','text','scope','keys','secondaryKeys','performers','constant','enabled','trigger','temperament','until','after','evidence','subject'],field);
    const title=str(w.title,field+'.title',160),text=str(w.text,field+'.text',50000);
    const scope=w.scope??'director';
    check(['director','public'].includes(scope),msg(field,'范围应为 director 或 public'));
    const keys=list(w.keys,field+'.keys',100).map(k=>str(k,field+'.keys',100));
    const constant=w.constant??false,enabled=w.enabled??true;
    check(typeof constant==='boolean'&&typeof enabled==='boolean',msg(field,'启用与常驻开关需使用布尔值'));
    if(scope==='public'&&enabled){
      distinct(seen,'world:'+title,msg(field,'公共条目名称重复，请合并同名内容'));
      initial.push({key:'w'+i,kind:'world',owner:'@world',slot:'manual.world.'+title,body:title+' · '+text});
    }
    const secondaryKeys=list(w.secondaryKeys,field+'.secondaryKeys',100).map(k=>str(k,field,100));
    const performers=list(w.performers,field+'.performers',160).map(n=>str(n,field,40));
    check(!performers.length||scope==='director'&&performers.every(n=>n==='*'||ids.has(n)),msg(field,'表演提示只可定向给已有角色或全体出场者'));
    check(!secondaryKeys.length||scope==='director'&&keys.length&&!constant,msg(field,'副关键词只能与非固定主关键词一起使用'));
    const {trigger,temperament}=w;
    if(trigger!==undefined)check(scope==='director'&&!constant&&typeof trigger==='string'&&Object.hasOwn(triggers,trigger),msg(field,'场景触发器无效，或与常驻冲突'));
    if(temperament!==undefined)check(['high','restrained','reserved'].includes(temperament)&&['attraction','intimacy'].includes(trigger)&&performers.length===1&&performers[0]!=='*',msg(field,'个人倾向必须绑定单个角色的亲密条目'));
    const phase={};
    if(w.until!==undefined||w.after!==undefined){
      check(scope==='director'&&(w.until===undefined||w.after===undefined),msg(field,'进度条件只能选一项且不可用于公开事实'));
      const key=w.until===undefined?'after':'until';
      phase[key]=str(w[key],field+'.'+key,64);
    }
    if(w.evidence!==undefined||w.subject!==undefined){
      check(phase.until,msg(field,'完成动作必须填写 until'));
      const phrase=x=>{
        const word=str(x,field,70);
        check(word.length>=3,msg(field,'完成动作短语至少三个字'));
        return word;
      };
      phase.evidence=list(w.evidence,field+'.evidence',128).map(x=>{
        if(x&&typeof x==='object'&&!Array.isArray(x)){
          shape(x,['recent','action'],field);
          const recent=list(x.recent,field+'.recent',12).map(v=>str(v,field,60));
          check(recent.length&&recent.every(k=>k.length>=2),msg(field,'指代短语需要近期上下文'));
          return {recent,action:phrase(x.action)};
        }
        if(!Array.isArray(x))return phrase(x);
        check(x.length===2,msg(field,'组合动作需按顺序提供两个短语'));
        return x.map(phrase);
      });
      check(phase.evidence.length,msg(field,'需要填写完成动作'));
      if(w.subject!==undefined)phase.subject=str(w.subject,field+'.subject',40);
    }
    return {title,text,scope,keys,constant,enabled,...trigger?{trigger}:{},...temperament?{temperament}:{},...secondaryKeys.length?{secondaryKeys}:{},...performers.length?{performers}:{},...phase};
  });
  const data={format,title,characters,relationships,addresses,world};
  if(storyId)data.storyId=storyId;
  // An opening can carry a self-contained, immutable set of initially linked
  // books. Later shelf changes live in the playthrough, never in the opening.
  if(input.books!==undefined){
    const used=new Set(),links=[];
    const books=list(input.books,'books',24).map((b,i)=>{
      const path='books['+i+']';
      shape(b,['format','title','world','actors'],path);
      check(b.format==='dsh-story/worldbook-v1'&&Array.isArray(b.world)&&b.world.length&&b.world.every(w=>w&&(w.scope??'director')==='director'),msg(path,'请提供非空独立世界书'));
      // A reusable volume may target an absent actor in a different story.
      // Validate its own vocabulary, then restrict the actual links to this cast.
      const names=new Set(b.world.flatMap(w=>Array.isArray(w.performers)?w.performers.filter(n=>n!=='*'):[]));
      const {data:{title,world}}=prepareOpening({format,title:b.title,characters:Array.from(names,name=>({name,card:'关联范围'})),world:b.world});
      const volume={format:b.format,title,world};
      const id=createHash('sha256').update(JSON.stringify(volume)).digest('hex');
      distinct(used,id,msg(path,'同一本书重复挂载'));
      const actors=[...new Set(list(b.actors,path+'.actors',160).map(n=>str(n,path,40)))];
      check(actors.every(n=>ids.has(n)&&world.some(w=>w.performers?.includes(n)||w.performers?.includes('*'))),msg(path,'关联角色超出该书范围'));
      links.push({id,actors:actors.map(n=>ids.get(n)).sort()});
      return {...volume,actors};
    });
    if(books.length){
      check(books.reduce((n,b)=>n+b.world.length,world.length)<=1000,'挂载后超过 1000 条');
      data.books=books;
      initial.push({key:'initial-books',kind:'plan',owner:'@director',slot:'@shelf',body:JSON.stringify(links)});
    }
  }
  check(characters.length||world.length||data.books?.length,'开局至少需要一个角色或一条世界设定');
  const json=JSON.stringify(data);
  check(Buffer.byteLength(JSON.stringify(data,null,2))<=maxBytes-8,'规范化后的设定包超过 4 MiB，请拆分内容');
  const id=createHash('sha256').update(json).digest('hex');
  const summary={id,title,characters:characters.length,relationships:relationships.length,addresses:addresses.length,
    memories:characters.reduce((a,c)=>a+c.memories.length,0),world:world.length,publicWorld:world.filter(w=>w.scope==='public'&&w.enabled).length};
  if(storyId)summary.storyId=storyId;
  return {data,initial,summary};
}

// Keep the immutable book and a same-titled director note intact when a public fact changes.
export function openingWorld(entries,fields){
  const changed=new Set(fields.filter(r=>r.n>0&&r.kind==='world'&&r.owner==='@world').map(r=>r.slot));
  return entries.filter(w=>w.scope!=='public'||!w.enabled||!changed.has('manual.world.'+w.title));
}

// Compile only whitelisted fields from an opening, or an explicit current-state export.
export function exportSettings(pack,rows,{current=false,title}={}){
  if(!current&&pack.opening)return pack.opening;
  const actors=rows.filter(x=>x.kind==='role');
  const names=new Map(actors.map(x=>[x.owner,pack.seed?.actors?.find(a=>a.id===x.owner)?.name??x.body.split('\n')[0]]));
  const characters=actors.map(x=>{
    const name=names.get(x.owner);
    const own=rows.filter(r=>r.owner===x.owner);
    const description=x.body.startsWith(name+'\n')?x.body.slice(name.length+1):x.body;
    const card=[description,...own.filter(r=>r.kind==='profile'&&!(r.body==='跟随设定'&&['manual.profile.亲密倾向','manual.profile.冲突倾向'].includes(r.slot))).map(r=>r.body)].join('\n');
    const memories=own.filter(r=>r.kind==='observation'&&(r.n===0||r.slot?.startsWith('manual.observation.'))).map(r=>r.body);
    return {name,card,memories};
  });
  const relationships=[],addresses=[];
  for(const r of rows){
    const from=names.get(r.owner);
    if(r.kind==='relationship'&&r.slot?.startsWith('tie.')){
      const to=names.get(r.slot.slice(4));
      const head=to+'是我的';
      relationships.push({from,to,relation:r.body.startsWith(head)?r.body.slice(head.length):r.body});
    }else if(r.kind==='address'){
      const {target,scene,use,forms,reason}=JSON.parse(r.body);
      if(forms.length)addresses.push({from,to:names.get(target),scene,use,forms,reason});
    }else if(r.kind==='relationship'&&from){
      characters.find(c=>c.name===from).memories.push(r.body);
    }
  }
  // Worldbooks may contain hidden material. Imported archive entries are director-only by default.
  const world=pack.opening?.world?openingWorld(pack.opening.world,rows):(pack.world?.entries??[]).map(e=>({
    title:e.name,text:e.content,keys:e.keys??[],constant:!!e.constant,enabled:e.enabled!==false,scope:'director',...e.selective&&e.keysecondary?.length?{secondaryKeys:e.keysecondary}:{}
  }));
  for(const r of rows.filter(r=>r.kind==='world'&&['@world','@director'].includes(r.owner)&&!(pack.opening&&r.n===0))){
    world.push({title:r.slot?.replace(/^manual\.world\./,'')||'世界设定',text:r.body,scope:r.owner==='@world'?'public':'director'});
  }
  if(current)for(const {sourceBook,...w} of pack.supplements??[])world.push(w);
  const base=title||pack.opening?.title||pack.world?.name||(pack.mode==='rehearsal'?'下班以后':'我的故事');
  return prepareOpening({format,storyId:pack.opening?.storyId,title:current?base.slice(0,70)+' · 当前设定':base,characters,relationships,addresses,world}).data;
}

// Match names and cues in dialogue, never in serialized metadata or card descriptions.
export function lore(entries,lines,{actor='',cast=[],signals=[],trace,limit=actor?5200:8500,supplement=false}={}){
  // Supplements have a separate allowance. Linking a book cannot evict
  // a rule already sent from the base opening.
  if(!supplement&&entries?.some(w=>w.sourceBook)){
    const ctx={actor,cast,signals,trace,limit};
    const result=lore(entries.filter(w=>!w.sourceBook),lines,ctx);
    const supplements=entries.filter(w=>w.sourceBook);
    const add=lore(supplements,lines,{...ctx,supplement:true,limit:Math.min(limit,actor?2200:3400)});
    return [...new Set([...result,...add])];
  }
  const text=lines.slice(-12).map(line=>{
    if(typeof line==='string')return line;
    const [n,who,content]=line;
    if(line.length===1)return n;
    return [who,Array.isArray(content)?content.map(p=>p.text).join(' '):content].join(' ');
  }).join(' ').normalize('NFKC').toLowerCase();
  const primary=[actor,...cast].join(' ').normalize('NFKC').toLowerCase()+' '+text;
  const matches=(haystack,keys)=>keys.some(k=>k&&haystack.includes(k.normalize('NFKC').toLowerCase()));
  const candidates=[];
  for(const w of entries??[]){
    if(w.enabled===false||w.scope==='public')continue;
    const targets=w.performers??[];
    if(actor&&!targets.includes(actor)&&!targets.includes('*'))continue;
    const secondary=w.secondaryKeys??(w.selective?w.keysecondary:undefined);
    if(w.trigger){
      // A targeted cue belongs to the named participant. It cannot be activated
      // by another guest's stronger disposition or by an old line on its own.
      if(!signals.some(s=>s.channels.includes(w.trigger)&&(!targets.length||targets.includes('*')||targets.includes(s.name))))continue;
      if(w.keys?.length&&!matches(primary,w.keys))continue;
    }else if(!w.constant){
      if(w.keys?.length&&!matches(primary,w.keys))continue;
      if(secondary?.length&&!matches(text,secondary))continue;
    }
    const priority=w.trigger?0:w.constant?1:secondary?.length?2:targets.length?3:4;
    const title=w.title||w.name;
    candidates.push({priority,title,sourceBook:w.sourceBook,via:triggers[w.trigger]||(w.constant||!w.keys?.length?'常驻':secondary?.length?'双关键词':'关键词'),line:title+' · '+(w.text||w.content)});
  }
  const result=[];
  for(const {line,title,via,sourceBook} of candidates.sort((a,b)=>a.priority-b.priority)){
    const sent=line.length<=limit;
    if(sent){result.push(line);limit-=line.length}
    if(trace)trace.push({title,via,sent,...sourceBook?{sourceBook}:{}});
  }
  return result;
}
export function phaseEntries(entries,done){
  return entries.filter(w=>(!w.until||!done.has(w.until))&&(!w.after||done.has(w.after)));
}

// Only player-authored, visible stage directions can close a milestone.
// Literal phrases, never executable patterns from an imported file.
export function accomplishments(entries,stage,player,done,lines=[]){
  const found=new Set();
  if(!stage)return found;
  const context=lines.slice(-7).map(([,who,body])=>who==='scene'?'':Array.isArray(body)?
    body.filter(p=>p.type==='dialogue'||p.type==='action').map(p=>p.text).join(' '):body).join('\n').normalize('NFKC');
  const clauses=stage.normalize('NFKC').split(/[。！!；;\n]/u).filter(s=>s&&!/[:：?？“”"「」『』]|回忆|想起|曾经|上次|转述|复述|假定|假使|声称|如果|假如|要是|假设|想象|梦见|梦里|开玩笑|打算|准备|计划|明天|将来|只要|口头|谎称|万一|并未|没有|尚未|还没|并没|差点|假装|假扮|以为|决定要|听说|似乎|拒绝|不曾|未来|内心|心想|说过|骗[他她]/u.test(s));
  for(const w of entries){
    if(!w.enabled||!w.until||!w.evidence||done.has(w.until))continue;
    if(clauses.some((s,index)=>w.evidence.some(raw=>{
      const pair=Array.isArray(raw);
      if(raw.recent&&!raw.recent.some(term=>context.includes(term.normalize('NFKC'))))return false;
      const key=(pair?raw[1]:raw.action??raw).normalize('NFKC'),i=s.indexOf(key);
      if(i<0)return false;
      if(pair){
        const first=raw[0].normalize('NFKC');
        if(!clauses[index-1]?.includes(first)&&!s.slice(0,i).includes(first))return false;
      }
      const prefix=s.slice(0,i).split(/[,，]/).at(-1);
      const tail=s.slice(i+key.length).split(/[,，]/)[0];
      if(raw.recent&&!/^(?:了|后|之后)?[.…\s]*$/.test(tail))return false;
      if(/没|别|不|未|无意|会|想|等|能|才肯|敢|必须|答应|要求|劝|试图|逼着|为了|希望|让|要|问|听|说|看见|看到|看着|帮|替|给|开始|正要|正在|尝试|准备|一旦/.test(prefix)||/的话|之前|以后再|才行|为止|没有|了没|的样子|就能|就会|的(?:人|话|事|建议|提议|请求)|吗|打算|还未/.test(tail))return false;
      if(/旁观|围观|眼看|望着|盯着|瞧着|目睹|发现|看[到见]?着/.test(prefix))return false;
      if(!w.subject)return true;
      if(prefix.includes(w.subject)){
        const rest=prefix.slice(prefix.lastIndexOf(w.subject)+w.subject.length);
        return !/[他她你我]|别人|旁人|看|听|提起|描述/.test(rest);
      }
      return w.subject===player&&!/[他她你]|别人|有人/.test(prefix)&&(!prefix||prefix.includes('我')||/^(?:终于|已经|已|刚才|刚|自己|亲手|独自|亲自|直接|还是|只好|再次|被迫|悄悄|慢慢|总算|最终|就|才|也|默默|试着|地)+$/.test(prefix));
    })))found.add(w.until);
  }
  return found;
}
export function helpForDirector(pack,lines,{done=new Set(),...opts}={}){
  return lore(phaseEntries([...(pack.opening?.world??pack.world?.entries??[]),...pack.supplements??[]],done),lines,opts);
}
