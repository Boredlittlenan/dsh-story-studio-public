function actionClauses(stage){
  return stage.normalize('NFKC').split(/[。！!；;\n]/u).filter(s=>s&&!/[:：?？“”"「」『』]|回忆|想起|曾经|上次|转述|复述|假定|假使|声称|如果|假如|要是|假设|想象|梦见|梦里|开玩笑|打算|准备|计划|明天|将来|只要|口头|谎称|万一|并未|没有|尚未|还没|并没|差点|假装|假扮|以为|决定要|听说|似乎|拒绝|不曾|未来|内心|心想|说过|骗[他她]/u.test(s));
}

// Keep object references local to one affirmative action. Do not derive
// standalone shortcuts from a sequence or a rule that needs recent context.
const objectAction=/^(穿上|穿好|戴上|戴好|披上|套上|换上|系好|扣好|打开|拆开|收好|挂上|装上)了?(?:[这那][件个双顶条身张本只副套把封])?([\p{Script=Han}]{1,12})$/u;
function objectRules(entries,done){
  const rules=[];
  for(const w of entries){
    if(!w.enabled||!w.until||!w.evidence||done.has(w.until))continue;
    const verbs=new Map();
    for(const literal of w.evidence){
      if(typeof literal!=='string')continue;
      const m=objectAction.exec(literal.normalize('NFKC'));
      if(!m||m[2].length<2)continue;
      if(!verbs.has(m[1]))verbs.set(m[1],new Set());
      verbs.get(m[1]).add(m[2]);
    }
    if(verbs.size)rules.push({w,verbs});
  }
  return rules;
}

function refersTo(names,object){
  if(names.has(object))return true;
  // A shorter noun needs support from two different wordings in the book,
  // e.g. "红靴子" and "大红靴" both identify "红靴".
  return object.length>=2&&[...names].some(n=>n.length===object.length+1&&n.startsWith(object))&&
    [...names].some(n=>n.endsWith(object));
}

function objectCompletion(verbs,clause){
  const s=clause.trim();
  if(s.length>96||/没|未|别|不|想|等|让|帮|给|替|试图|试着|要|会|能|看|听|问|说|正[在要]|之前|以后|他们?|她们?|你|别人|有人|旁人|我们/.test(s))return;
  // A first-person subject can carry over a move and a change of clothes.
  // The object and the resulting action must agree, down to the end of
  // the clause. Never match a prefix of a different object.
  const parts=s.split(',');
  if(!s.startsWith('我')||parts.length>2)return;
  const carried=parts.length===2&&parts[0].match(/^我(?:带着|拿着|拎着|抱着|捧着|提着|拿起|取出)([\p{Script=Han}]{2,12}?)(?:(?:走到|来到|到|去|走进|进入)[\p{Script=Han}]{1,16})?$/u)?.[1];
  if(parts.length===2&&!carried)return;
  const last=parts.at(-1).trim().replace(/^我/,'');
  for(const [verb,names] of verbs){
    const i=last.indexOf(verb);
    if(i<0||!/^(?:(?:脱下|脱掉|脱光|解下|摘下|换下|放下)[\p{Script=Han}]{1,6})?(?:已经|终于|随即|直接|再|就)?$/u.test(last.slice(0,i)))continue;
    const short=objectAction.exec(last.slice(i))?.[2],object=carried||short;
    if(!short||object.length<2||!refersTo(names,object))continue;
    if(object.endsWith(short)||names.has(short)&&short.startsWith(object))return {verb,object,short};
  }
}

// Only player-authored, visible stage directions can close a milestone.
// Literal phrases, never executable patterns from an imported file.
export function accomplishments(entries,stage,player,done,lines=[]){
  const found=new Set();
  if(!stage)return found;
  const context=lines.slice(-7).map(([,who,body])=>who==='scene'?'':Array.isArray(body)?
    body.filter(p=>p.type==='dialogue'||p.type==='action').map(p=>p.text).join(' '):body).join('\n').normalize('NFKC');
  const clauses=actionClauses(stage);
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
  for(const {w,verbs} of objectRules(entries,new Set([...done,...found]))){
    if(w.subject&&w.subject!==player)continue;
    if(clauses.some(s=>objectCompletion(verbs,s)))found.add(w.until);
  }
  return found;
}

export function phaseWitnesses(stage,scene,hearers,byId){
  // A director correction changes the stage, not anyone's knowledge.
  // Only witnesses to an on-screen event get its subsequent acting notes.
  const view=stage+'；'+scene;
  // Being outside a door does not prevent someone from seeing the player
  // who has just walked out to meet them. Only credit an explicit observer.
  return /没看|不知情|看不见|看不到|没发现|未见|看不清|背对|避开|瞒着|无人|没人|离场|闭眼|闭着眼/.test(view)?[]:
    !/独自|隔着|门外|门后|偷偷|反锁|反扣/.test(view)?hearers:
    hearers.filter(id=>{
      const name=byId.get(id);
      return !!name&&view.split(/[，,。；;\n]/).some(line=>
        !/隔着|尚未|别|没|未|不|假如|想象|如果|准备|打算|计划|假装|会不会|[?？]/.test(line)&&
        ['走到','来到','站到','站在','走到了','来到了','停在'].some(move=>
          line.includes(move+name+'面前')||line.includes(move+name+'的面前')));
    });
}

// Some older inputs predate cue.player. Never borrow today's player. A
// same-turn update can disambiguate the author of an already matched action,
// but cannot supply the action, its object, or an actor's knowledge.
function confirmsAuthor(facts,name,{object,verb}){
  return facts.some(({body})=>{
    const part=body.normalize('NFKC').split(/[,。;]/,1)[0].trim();
    if(!part.startsWith(name))return false;
    // A quoted item label is allowed immediately before the noun. A
    // quotation containing the action itself is never confirmation.
    const rest=part.slice(name.length).replace(/“([^“”]{1,12})”/gu,(s,label,i,text)=>
      text.startsWith(object,i+s.length)?label:s);
    if(!actionClauses(rest).length)return false;
    if(/没|未|不|想|要|让|给|替|帮|请|猜|试图|听|看|说|问|等|希望|正在|之前|[他她你我]/.test(rest))return false;
    const i=rest.indexOf(verb);
    if(i<0)return false;
    const head=rest.slice(0,i),tail=rest.slice(i+verb.length);
    return /^(?:已|已经|终于)?把/.test(head)&&head.endsWith(object)&&/^(?:了|了身|身上|了身上)?$/.test(tail)||
      /^(?:已|已经|终于)?$/.test(head)&&tail.replace(/^了/,'')===object;
  });
}

// A speaker may already have discussed the result despite an obstructed
// view. Retrieve only their own unedited line from that exact scene. This
// does not turn them into a witness or reveal the book's next phase.
function priorReply(sql,id,n,cut,owner,{object,verb,short}){
  const cast=sql("SELECT body FROM history WHERE save=? AND n=? AND owner='@director' AND slot='onstage'").get(id,n+1);
  if(!cast)return;
  const index=JSON.parse(cast.body).indexOf(owner),at=n+2+index;
  if(index<0||at>cut)return;
  const said=sql("SELECT body FROM history h WHERE save=? AND n=? AND owner=? AND kind='speech' AND key GLOB 'said-*' AND NOT EXISTS (SELECT 1 FROM memory_map WHERE branch=h.save AND actor=h.owner AND key=h.key AND at_n<=?) ORDER BY pos").all(id,at,owner,cut);
  const hit=said.find(({body})=>body.length<=160&&body.includes(verb[0])&&(body.includes(object)||body.includes(short)));
  if(hit)return {at,text:hit.body,object,verb};
}

// Read-only projection over this path. Retain a manual "not done" as a
// decision too. No scan for books without an eligible, unmarked rule.
export function recoverPhases(sql,id,cut,entries,marks,replies){
  const rules=objectRules(entries,marks);
  const recovered=new Map();
  if(!rules.length)return recovered;
  const inputs=sql("SELECT n,origin,body FROM history WHERE save=? AND owner='@director' AND kind='input' AND n<=? AND body LIKE '（%我%' ORDER BY n").iterate(id,cut);
  const roles=sql("SELECT n,owner,kind,substr(body,1,instr(body||char(10),char(10))-1) name FROM history WHERE save=? AND slot='@role' AND n<=? ORDER BY n").all(id,cut);
  const current=new Map(roles.map(r=>[r.owner,r.kind==='role'?r.name:'']));
  const base=entries.filter(w=>!w.sourceBook&&w.scope==='director');
  const changes=sql("SELECT n,slot FROM history WHERE save=? AND owner='@director' AND (slot='@lore' OR slot GLOB '@entry.*') AND n<=? ORDER BY n").all(id,cut);
  const pending=new Set(rules.map(r=>r.w.until));
  for(const {n,origin,body} of inputs){
    if(!pending.size)break;
    const end=body.indexOf('）');
    if(end<0)continue;
    const stage=body.slice(1,end),clauses=actionClauses(stage);
    for(const {w,verbs} of rules){
      if(!pending.has(w.until))continue;
      let action;
      for(const clause of clauses)if((action=objectCompletion(verbs,clause)))break;
      if(!action)continue;
      if(w.sourceBook){
        const row=sql("SELECT body FROM history WHERE save=? AND owner='@director' AND slot='@shelf' AND n<=? ORDER BY n DESC LIMIT 1").get(id,n);
        if(!row||!JSON.parse(row.body).some(b=>b.id===w.sourceBook))continue;
      }else if(changes.some(r=>r.n>n&&(r.slot==='@lore'||r.slot.endsWith('.'+base.indexOf(w)))))continue;
      const names=new Map(roles.filter(r=>r.n<=n).map(r=>[r.owner,r.kind==='role'?r.name:'']));
      if(w.subject){
        const cue=sql("SELECT json_extract(options,'$.player') player FROM cue WHERE save=? AND n=?").get(origin,n);
        if(cue?.player!=null){
          if(current.get(cue.player)!==w.subject)continue;
        }else{
          const subject=[...current].find(([,name])=>name===w.subject)?.[0];
          const facts=sql("SELECT body FROM events WHERE save=? AND n=? AND owner='@director' AND kind='world'").all(origin,n);
          if(!names.get(subject)||!confirmsAuthor(facts,names.get(subject),action))continue;
        }
      }
      // Only a committed public input with an identical player-action copy
      // qualifies. Neither a scene nor a later edit can create this evidence.
      const copies=sql("SELECT owner,key FROM events WHERE save=? AND n=? AND kind='action' AND key GLOB 'heard-*' AND body=?").all(origin,n,stage);
      if(!copies.length)continue;
      const scene=sql("SELECT body FROM history WHERE save=? AND n=? AND owner='@director' AND kind='scene' AND n<=?").get(id,n+1,cut);
      if(!scene)continue;
      const hearers=copies.filter(r=>!sql('SELECT 1 FROM memory_map WHERE branch=? AND actor=? AND key=? AND at_n<=?').get(id,r.owner,r.key,cut)).map(r=>r.owner);
      const witnesses=phaseWitnesses(stage,scene.body,hearers,names);
      recovered.set(w.until,witnesses);
      pending.delete(w.until);
      if(replies)for(const owner of hearers){
        if(witnesses.includes(owner)||!w.performers?.some(name=>name==='*'||name===current.get(owner)))continue;
        const line=priorReply(sql,id,n,cut,owner,action);
        if(line)replies.set(owner,line);
      }
    }
  }
  return recovered;
}
