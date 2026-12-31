// Personal retrieval hints derived from effective memories. Nothing here is
// a world fact or a reason to share the original message with the director.
import {keywords} from './memory.mjs';

const cancel=/取消|撤销|作废|算了|不算数|不用.{0,12}了|别再|不必|不需要|不要再|不送了|不用等/;
const cancelReport=/(?:不用|不必|别|不要|不需要)(?:再)?(?:(?:通知|提醒|联系|告诉)我|[给向]我(?:报信|发(?:个|条)?(?:消息|短信|信)|打电话))/;
const uncertain=/[?？]|假如|如果|要是|假设|可能|据说|听说|还没|尚未|没有|并未|未曾|不曾|并不|没响|没到|打算|计划|预计|将要|准备|还要|假装|梦里|回忆|上次|昨天|明天|是否|万一|并非|才会|好像|似乎|传闻|曾经|想起|盼着|快要|即将|马上就|届时|模拟|录音/;
const conditional=/一旦|等待|等到|等着|等候|要等|之前|以前|(?:^|[（(，,：:])\s*(?:等|若)[^。！？\n]{1,45}(?:[，,]|我就|再|就)/u;
const future=/明早|明晚|明日|下周|稍后|过会|待会|一会儿|将于|将会|将把|会有|会在|会收到|将收到|将发布|将公布|将响起/;
const promise=/我(?:会|一定|向你)?(?:保证|承诺|答应|说好了)|说好(?:了)?我|我一定|我负责/;
const notify=/通知你|提醒你|告诉你|给你(?:报个?信|发(?:条|个)?(?:消息|短信|信)|打电话)|发(?:条|个)?(?:消息|短信|信)给你|联系你|跟你说一声/;
const performed=/交给|递给|交到|送到|送给|归还|还给|寄出|交还|递到|办完|完成了/;
const occurrence=/响起|传来|到达|到了|收到|送达|出现|抵达|公布|发布|宣布|接到|开始|结束|亮起|熄灭|发出|打开|落下|进站|到站|走进|回来了|来了|发生/;
const sentences=body=>body.split(/(?<=[\n。！？!?；;])/u);
const plain=s=>s.replace(/^【[^】\n]*私信[^】\n]*】/u,'').trim();
const terms=s=>keywords(s,24,false).filter(t=>!/^(?:答应|负责|约定|承诺|保证|通知|提醒|消息|一定|收到|听到|联系|完成|告诉|给你|发给|送给|交给|递给|归还给?|还给|寄出|到时|之前|以后|时候|如果|我们|就会|我会|已经|广播)$/u.test(t));
// Segmentation loses single-character differences such as 金钥匙 and 银钥匙.
// Keep the whole object when the speaker explicitly names a handover.
const objectOf=text=>text.match(/[把将]([^，,。！？\n]{1,32}?)(?:交给|递给|交到|送到|送给|归还|还给|寄出|交还|递到)/u)?.[1].toLowerCase();

function readPromise(sentence){
  const text=sentence.trim().replace(/[。！!；;]$/u,'');
  if(!text||text.length>360||cancel.test(text)||/[?？]|没答应|不答应|不保证|不能|不会|也许|可能|开玩笑|听说|你说过|他说|她说|我以为|答应过|曾经|并未|还没|尚未|没有/.test(text))return;
  const m=text.match(/^(?:我答应你[，,：:]?\s*)?(?:等到?|一旦|如果)(?:我)?(?:收到|听到|看见|拿到|等到)?([^，,]{2,42}?)(?:[，,]\s*|(?:后|时)(?=我)|(?=我就))(.+)$/u);
  const action=m?.[2]??text;
  if(!promise.test(text)&&!(m&&/^我(?:就|会|马上|立刻|一定|再|来|给你|通知你|提醒你|告诉你|联系你)/.test(action)))return;
  const condition=m?.[1].replace(/(?:到了|来了|的时候|以后|之后|一到|后|时)$/u,'')||'';
  const subject=terms(action),object=objectOf(action);
  if(condition.length<2&&!subject.length&&!object)return;
  const report=!!condition&&notify.test(action)&&!/(?:不|没|别|拒绝|避免)/.test(action);
  return {condition,subject,object,report};
}

function resolve(open,text,own,peer,kind,player){
  if(!open.length)return open;
  const stop=!own&&text.match(cancelReport);
  const withdrawn=stop||cancel.test(text);
  if(!withdrawn&&(!own||!performed.test(text)))return open;
  if(uncertain.test(text)||conditional.test(text)||future.test(text)||/(?:别|不要|不|未|没).{0,4}(?:取消|撤销|作废)/.test(text))return open;
  // A proposed handover, or the other person's description of it, is not
  // an observed action. A spoken confirmation needs an explicit result.
  if(!withdrawn&&(/未|没|不|别|以后|会把|我会|我就|再把|等|答应|保证|要把|想把|正要|给了?(?:别人|他|她)|(?:他|她|别人)(?:已经)?把/.test(text)||
      kind!=='action'&&!/已经|刚刚|了|办完/.test(text)))return open;
  const candidates=open.filter(item=>{
    if(item.peer==='@player'&&player!=null&&item.player!=null&&item.player!==player)return false;
    return own?!peer||!item.peer||item.peer===peer:item.peer===peer;
  });
  const clauses=withdrawn?[text.toLowerCase()]:text.toLowerCase().split(/[，,]/).filter(s=>performed.test(s));
  let matches=candidates.filter(item=>{
    if(stop&&!item.report||!withdrawn&&item.report)return false;
    if(item.object)return clauses.some(line=>line.includes(item.object));
    return item.subject.length&&clauses.some(line=>item.subject.every(term=>line.includes(term)));
  });
  if(!matches.length&&withdrawn){
    matches=candidates.filter(item=>(!stop||item.report)&&!item.object&&item.condition&&text.includes(item.condition));
    // A bare withdrawal can resolve the only report for this correspondent,
    // never a differently named report or several unrelated obligations.
    if(!matches.length&&stop&&/^(?:请|你|以后|那|真的|\s)*$/.test(text.slice(0,stop.index))&&
       /^[了啦啊哦呀吧呢哈嘛喔\p{P}\s]*$/u.test(text.slice(stop.index+stop[0].length)))
      matches=candidates.filter(item=>item.report);
  }
  if(matches.length>1)matches=matches.filter(item=>item.condition&&text.includes(item.condition));
  return matches.length===1?open.filter(item=>item!==matches[0]):open;
}

// Run this for committed history and again for observations staged in the
// current turn. A withdrawal can coincide with a change in the scene.
export function outstandingAfter(open,{body,peer,key,kind,player}){
  const own=key.startsWith('outbox-')||key.startsWith('said-');
  if(!open.length||!own&&!peer)return open;
  for(const line of sentences(plain(body)))open=resolve(open,line.trim(),own,peer,kind,player);
  return open;
}

// Only the speaker's own words can create a commitment. Original dispatch
// links resolve an automatic notification without copying the text again.
export function trackCommitments(previous,rows,digest){
  let open=previous.slice();
  for(const r of rows){
    const outgoing=r.key.startsWith('outbox-'),own=outgoing||r.key.startsWith('said-');
    const settled=r.key.startsWith('settled-');
    const links=settled||outgoing?JSON.parse(r.links??'[]'):[];
    if(links.length)open=open.filter(item=>!links.includes(item.key)||r.hash&&digest(item.body)!==r.hash);
    if(settled)continue;
    if(!own||r.kind==='action'||r.body.length>800){
      if(!links.length)open=outstandingAfter(open,r);
      continue;
    }
    // One entry per source key. Process later sentences in order so a
    // retraction within the very same message can still take effect.
    let recorded=false;
    for(const line of sentences(plain(r.body))){
      if(!links.length)open=resolve(open,line.trim(),true,r.peer,r.kind,r.player);
      const intent=!recorded&&readPromise(line);
      if(!intent)continue;
      open=open.filter(item=>item.peer!==r.peer||item.body!==r.body||item.peer==='@player'&&item.player!==r.player);
      open.push({...intent,key:r.key,n:r.n,pos:r.pos,peer:r.peer,player:r.player,kind:r.kind,body:r.body});
      recorded=true;
      if(open.length>32)open.shift();
    }
  }
  return open;
}

export function relevantCommitments(open,query,player){
  if(!open.length||!query)return [];
  const text=query.toLowerCase();
  return open.filter(item=>(player==null||item.peer!=='@player'||item.player===player)&&
    (item.condition&&text.includes(item.condition.toLowerCase())||
    (item.object?text.includes(item.object):item.subject.some(t=>text.includes(t))))).slice(-3);
}

// A verbatim excerpt from a hypothetical sentence is not confirmation.
function affirmative(text){
  return !conditional.test(text)&&!uncertain.test(text)&&!future.test(text)&&!cancel.test(text)&&
    !/尚|未|没|不|别|仿佛|就提醒|再通知|就通知|据传|据称|谣言|误报|听错|误以为|我会|等.{1,40}(?:响起|通知|广播)/.test(text);
}
export function confirms(line,quote){
  return !!quote&&sentences(line).map(plain).some(s=>s.includes(quote)&&affirmative(s));
}

// More restrictive than recall. Only an explicit promise to the original
// correspondent and an affirmative cue witnessed now may prompt a check.
export function promisedReport(open,witnessed){
  return witnessedPromise(open.filter(item=>item.report&&item.peer),witnessed);
}

export function witnessedPromise(open,witnessed){
  const lines=witnessed.flatMap(sentences);
  for(const item of open.toReversed()){
    if(item.condition.length<3)continue;
    // An unrelated door opening elsewhere in this sentence cannot prove
    // that a notice has arrived. Keep the full line for quote validation.
    const proof=[];
    for(const line of lines){
      if(!line.includes(item.condition))continue;
      if(/并未|还没|没有|不曾|误报|听错|谣言/.test(line)){proof.length=0;continue}
      if(affirmative(line)&&line.split(/[，,；;：:]/u).some(clause=>clause.includes(item.condition)&&occurrence.test(clause)))proof.push(line);
    }
    if(proof.length)return {...item,proof};
  }
}
