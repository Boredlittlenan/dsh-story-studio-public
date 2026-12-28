import {lore} from './openings.mjs';
import {randomUUID} from 'node:crypto';

// The public director may nominate a name. No text from that plan, or from
// the foreground input, is passed to the person who was not there.
export function sidePlan(db,c,actors,player){
  const cast=new Map(actors.filter(a=>a.id!==player).map(a=>[a.id,a.name]));
  const latest=new Map();
  for(const row of db.away(c,{limit:24})){
    if(cast.has(row.actor)&&!latest.has(row.actor))latest.set(row.actor,row);
  }
  return {
    recently:[...latest.values()].filter(a=>!a.returned).slice(0,4).map(a=>cast.get(a.actor)),
    seeking:[...latest.values()].filter(a=>a.meet&&!a.returned).slice(0,4).map(a=>cast.get(a.actor))
  };
}

export function ownThread(db,c,id){
  return db.away(c,{actor:id,limit:3}).reverse().map(a=>[a.n,a.text.slice(0,500)]);
}

const rules=[
  '你扮演独自行动的角色。此刻不在主场景，也没有听见玩家这轮说了什么。只根据本人已知经历和长期动机，选择自己现在确实能做的一件事。本人上次露面后经过了多久没有定论，不改日期，不提前兑现约定。',
  '只写这次的新进展，一次演到有后果。允许失败或改变打算。不要复写已有行动、凭空收到新情报或给他人安排反应。人物卡里未来才可能发生的事不能当成事实。没有合适的事就只输出 {}。',
  '只返回一个 JSON 对象 {"place":"地点","action":"我实际做了什么，出现了什么结果","seek":false}。动作以第一人称写一两句，限 180 字。只有本人决定要找玩家当面谈，才将 seek 设为 true。此处没有真正联系上别人。不要使用对白标签、独白、解释或调用工具。'
].join('\n');

function key(text){return text.normalize('NFKC').replace(/[\s\p{P}]/gu,'')}

// The extra request is optional, isolated and never streams into the main
// answer. A parent cancellation always cancels the entire uncommitted round.
export async function cutaway({db,c,person,player,run,signal,entries=[],trace}){
  const {id,name}=person;
  const previous=ownThread(db,c,id);
  const facts=db.context(c.branch,id,{query:'',live:true,maxChars:18000});
  // Never reuse foreground matches. Only personal history can satisfy
  // keywords, and trigger-based rules receive no foreground signals.
  const eligible=entries.filter(w=>w.sourceBook&&w.performers?.includes(name));
  const notes=lore(eligible,previous.map(([,text])=>text),{actor:name,trace,limit:1600});
  const body=rules+'\n'+JSON.stringify({name,player,facts,previous,...notes.length?{notes}:{}});
  const limit=AbortSignal.timeout(90000);
  const stop=signal?AbortSignal.any([limit,signal]):limit;
  const stream=run(body,stop);
  let packet;
  do{packet=await stream.next();stop.throwIfAborted()}while(!packet.done);
  const raw=packet.value.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  const item=JSON.parse(raw);
  if(!item||typeof item.action!=='string'||typeof item.place!=='string')return;
  const action=item.action.trim(),place=item.place.trim();
  if(!place||place.length>36||action.length<3||action.length>300||/[\r\n\u0000]/.test(place+action)||
    !key(action)||previous.some(([,t])=>key(t).endsWith(key(action))))return;
  return {owner:id,kind:'observation',key:'away-'+(item.seek===true?'meet-':'solo-')+randomUUID(),body:place+' · '+action};
}
