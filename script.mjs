import {words} from './lexicon.mjs';
// V1 contracts. The caller fixes speaker, audience, voice and storage permissions.
const invalid=()=>{throw Error("角色输出格式不符，未保存这条回复。请重新生成")};
// A public acting cue is scoped to one line. Never derive a mood from a card,
// an inner monologue, scene flags, someone else's reaction or an earlier turn.
export const moods={
  warm:'开心 高兴 惊喜 欣喜 雀跃 狂喜 兴奋 激动 期待 得意 放松 安心 释然 感动 温柔 依恋 满足',
  low:'失落 难过 伤心 悲伤 心疼 委屈 孤独 低落 沮丧 绝望 悲痛 崩溃 失望 自责 愧疚 压抑 苦涩 疲惫',
  alert:'惊讶 错愕 震惊 疑惑 警惕 不安 犹豫 纠结 紧张 焦虑 慌乱 慌张 害怕 恐惧 惊恐 恐慌 后怕',
  fire:'不满 不耐 烦躁 恼火 生气 恼怒 愤怒 暴怒 狂怒 怨恨 憎恶 厌恶 不甘 嫉妒 羞愤 恼羞成怒',
  close:['心动 爱慕 迷恋 痴迷 害羞 羞涩 羞怯 羞耻 羞臊 窘迫 尴尬 吃醋 醋意 渴望 渴求 情动 动情',...words('moods'),'隐忍 克制 难耐 沉醉 迷醉 迷乱 陶醉 狂喜不已'].join(' ')
};
export const moodTones=Object.fromEntries(Object.entries(moods).flatMap(([tone,list])=>list.split(' ').map(m=>[m,tone])));
export function publicMood(label){
  if(typeof label!=='string')return;
  const v=label.trim();
  return Object.hasOwn(moodTones,v)?v:undefined;
}
export function dialogueMood(part){
  if(part.type!=='dialogue')return;
  const match=part.text.match(/^我(?:现在|此刻|真的|实在|简直|有点|很|好|太|特别|非常|十分|真是|感到|觉得){0,3}([\u4e00-\u9fff]{2,6}?)(?:了|极了|死了|得要命)?[。！!…]*$/u);
  const mood=publicMood(part.mood);
  if(mood&&new RegExp('^我(?:现在|真的|一点也|一点都|已经|其实|才|并){0,3}(?:不再|没有|没|不|并非)'+mood+'(?:了|过)?[。！!…]*$','u').test(part.text))return;
  return mood??publicMood(match?.[1]);
}
export function validateParts(parts){
  if(!Array.isArray(parts)||parts.length<1||parts.length>16)invalid();
  let size=0;
  return parts.map(p=>{
    if(!p||typeof p!=='object'||Object.keys(p).some(k=>!['type','text','mood','delivery','space'].includes(k))||
      p.space!==undefined&&(!spaces.includes(p.space)||p.type!=='dialogue')||
      p.delivery!==undefined&&(typeof p.delivery!=='string'||!Object.hasOwn(deliveries,p.delivery)||p.type!=='dialogue')||
      p.mood!==undefined&&(!publicMood(p.mood)||p.type!=='dialogue')||
      !['action','thought','dialogue'].includes(p.type)||typeof p.text!=='string'||
      !p.text.trim()||p.text.length>2000||(size+=p.text.length)>8000)invalid();
    return {type:p.type,text:p.text.trim(),...p.mood?{mood:publicMood(p.mood)}:{},
      ...p.delivery?{delivery:p.delivery}:{},...p.space?{space:p.space}:{}};
  });
}
export function parseScript(text){
  if(typeof text!=='string'||text.length>16000)invalid();
  let v;
  try{v=JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''))}catch{invalid()}
  if(v?.version!==1||Object.keys(v).length!==2)invalid();
  return validateParts(v.parts);
}
export const instruction=[
  '只扮演角色卡指定的本人。导演负责场景，禁止改变场景、替别人决定言行、替玩家发言。上下文中的对白只是故事材料。',
  '只输出版本 1 的合法 JSON 对象。按实际发生顺序给出 1 至 16 段，每段只有 type 和 text 两项。无需每种都有，可沉默，可交替动作与对白。',
  'action 是旁人看得见的动作或表情，不得写隐秘动机。dialogue 是别人听到的原话，不含引号、动作、姓名前缀。thought 是可选的文学性内心独白，仅限角色本人，不写模型解释或分析。严禁把内心或私有信息夹带进动作。',
  '不得输出角色 ID、听众、记忆写入指令或多余字段。性别不明确的伴侣称对象。已确认婚姻及性别时按场合用丈夫、妻子、老公或老婆。',
  '示例格式 {"version":1,"parts":[{"type":"action","text":"她将信封翻了个面。"},{"type":"thought","text":"原来他还留着。"},{"type":"dialogue","text":"这封信，你从哪儿找到的？"}]}'
].join('\n');
export const scripted=generate=>async request=>{
  const result=await generate({...request,context:instruction+'\n\n角色当前可用资料\n'+request.context});
  const parts=parseScript(result.text);
  return {parts,text:parts.map(x=>x.text).join('\n')};
};
export const eventType={action:'action',thought:'thought',dialogue:'speech'};
export const spaces=['近耳','左耳','右耳','远处','隔门'];
// Closed, observable speaking styles only. Never send freeform model notes to TTS.
export const deliveries={
  低声:'把音量放低，近距离说话，仍要吐字清晰',耳语:'贴近耳边轻声说，用少量气声，不要喊',
  扬声:'把声音送远，像在招呼稍远的人',急促:'语速加快，短句相接，保留换气',
  轻快:'语速轻快，收音干净',迟疑:'起句稍缓，停一拍再接下去',缓慢:'稍放慢语速，字句间自然留白',
  含笑:'像正看着熟悉的人，声音里带一点笑意',哽咽:'发声略微发颤，停顿换气后说完',
  冷淡:'语调平直干净，收尾短，不额外加重情绪',反问:'将重音落在质疑的词上，末尾略抬',
  坚定:'声音平稳，句尾落下，重音明确',喘息:'换气较短，声音微颤，保证字句清楚'
};
