import {randomUUID} from 'node:crypto';

export function relationTerm({married,gender,casual=false}){
  if(!married)return '对象';
  if(gender==='男')return casual?'老公':'丈夫';
  if(gender==='女')return casual?'老婆':'妻子';
  return '对象';
}
const validate=(ok)=>{if(!ok)throw Error('导演返回的场景或角色格式不完整，本次未保存')};
export async function plan(generate,story,signal){
  const prompt=[
    '你是故事导演。只推进一个短场景，不能替玩家行动或说话。根据已有出场名单选择本场发言顺序，可按需创建最多两位新人物，禁止重复创造已有身份。',
    '只输出含 version、scene、newActors、cast 的 JSON 对象。version 必须为 1。scene 仅写环境、时间、场景变化或旁白，不得夹带人物对白、内心、动作或秘密。newActors 数组每项含 name 和 card 两个字符串，card 只写此时的身份、性格与已知信息。cast 是一至三位本场互相听得到且依次发言的角色姓名，禁止让玩家代言。不要给不在场的人分配记忆。',
    'directorNotes 是仅供导演核对的世界书参考，条目提及的人物和事件未必已经出场或发生，不可把秘密写入场景或自动赋予新角色。',
    '对已婚角色，只有明确知道对方的性别才称丈夫、妻子或老公、老婆。无法确认时用对象，不能根据名字、声线推测性别。',
    '{"version":1,"scene":"…","newActors":[{"name":"…","card":"…"}],"cast":["…"]}',
    JSON.stringify(story)
  ].join('\n');
  const result=await generate({context:prompt,sessionId:randomUUID(),signal,actor:'@director'});
  return parsePlan(result.text,story);
}
export function parsePlan(text,story,{allowEmpty=false}={}){
  let draft;
  try{draft=JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''))}catch{validate(false)}
  validate(draft?.version===1&&Object.keys(draft).length===4);
  const {scene,cast,newActors}=draft;
  validate(typeof scene==='string'&&scene.trim()&&scene.length<=1500&&Array.isArray(cast)&&(allowEmpty||cast.length>=1)&&cast.length<=3&&new Set(cast).size===cast.length&&Array.isArray(newActors)&&newActors.length<=2);
  const names=new Set(story.actors);
  const created=newActors.map(a=>{
    validate(a&&Object.keys(a).length===2&&typeof a?.name==='string'&&a.name.trim()===a.name&&/^[^\r\n@]{1,40}$/u.test(a.name)&&!names.has(a.name)&&cast.includes(a.name)&&typeof a.card==='string'&&a.card.trim()&&a.card.length<=1800);
    names.add(a.name);
    const id=randomUUID();
    return {key:'card-'+id,kind:'role',owner:id,slot:'@role',body:a.name+'\n'+a.card};
  });
  validate(cast.every(n=>names.has(n)));
  return {scene,cast,created};
}
