// Per-line performance and casting are separate from story state. No actor prompts
// or private role text are sent to a speech service by this module.
import {dialogueMood,moodTones,deliveries} from './script.mjs';

export const sampleLine='你好，能听见我的声音吗？雨停了，我们出去走走吧。';
export const levels=[['off','关闭'],['subtle','克制'],['natural','自然'],['rich','鲜明']];
export const isVoiceId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
export function cleanCast(raw){
  const out={};
  for(const [role,v] of Object.entries(raw??{})){
    if(!role||role.length>128||Object.hasOwn(Object.prototype,role)||!v||!['azure','breeze'].includes(v.provider))continue;
    const text=(x,n)=>typeof x==='string'?x.trim().slice(0,n):'';
    out[role]={provider:v.provider,level:levels.some(([id])=>id===v.level)?v.level:'natural',
      direction:text(v.direction,140),...isVoiceId(v.voice)?{voice:v.voice,label:text(v.label,80)}:{}};
  }
  return out;
}
export function casting(config,who,defaults,breeze){
  const azure=config.voices?.[who]||defaults[who];
  const saved=config.casting?.[who];
  const provider=saved?.provider||(breeze?.prefer&&!config.voices?.[who]?'breeze':'azure');
  const roles=Object.keys(defaults);
  const pool=breeze?.pool??[];
  const pick=pool[Math.max(roles.indexOf(who),0)%pool.length];
  return {level:'natural',direction:'',...saved,provider,azure,
    voice:saved?.voice||pick?.id,label:saved?.label||(!saved?.voice&&pick?.name)||saved?.voice||''};
}

const cues=[
  ['惊喜 欣喜 雀跃','起音明亮，微微提速，句尾带一点笑意'],
  ['狂喜 兴奋 激动','气息更充沛，重音跳出来，节奏向前赶'],
  ['得意','语调轻扬，把最后几个字说得稍慢'],
  ['温柔 依恋 安心 放松 释然','放松气息，柔和地慢下来，轻轻收尾'],
  ['压抑 隐忍 克制','压住声量，吐字收紧，停顿后再平稳说完'],
  ['疲惫','气息偏轻，尾音略沉，留一点换气的空隙'],
  ['失望 苦涩 失落','语调缓慢下落，最后几个字轻一点'],
  ['委屈 悲痛 崩溃 伤心','嗓音轻颤，换气略有停顿，别哭喊'],
  ['紧张 不安 慌张 焦虑','呼吸略短，开头稍急，后半句刻意放稳'],
  ['惊讶 震惊 错愕','起音短促，稍停一拍再接下去'],
  ['疑惑 犹豫 纠结','前半句斟酌着说，尾音微微上扬'],
  ['害怕 恐惧 惊恐 恐慌 警惕','压低声量，字句短而轻，像怕被听见'],
  ['不耐 不满 烦躁','缩短停顿，干脆地收住尾音'],
  ['愤怒 生气 暴怒 恼怒 恼火 狂怒','咬字有力，刻意压低音高，重读关键词，避免吼叫'],
  ['害羞 羞涩 羞怯 窘迫 尴尬','音量稍低，开口略迟疑，轻轻带过尾音'],
  ['心动 爱慕 渴望 迷恋','声音靠近，语速略缓，重音落得很轻'],
  ['嫉妒 吃醋 醋意','声音保持平静，重音稍重，句尾略带不甘']
];
const hints={warm:'音色明亮，节奏轻快',low:'音量放低，语速稍缓',alert:'声线绷紧，轻微停顿',
  fire:'吐字清晰有力，尾音收住',close:'声音柔和，放慢节奏，留出呼吸'};
export function performanceCue(part,{level='natural',direction=''}={}){
  const mood=part&&level!=='off'&&dialogueMood(part);
  const cue=mood&&(cues.find(([words])=>words.split(' ').includes(mood))?.[1]||hints[moodTones[mood]]);
  const weight={subtle:'只流露一点',natural:'自然地表现',rich:'更鲜明地表现'}[level];
  const way=level!=='off'&&part?.type==='dialogue'&&Object.hasOwn(deliveries,part.delivery)&&deliveries[part.delivery];
  return [direction.trim(),cue&&weight+'「'+mood+'」'+(way?'':'，'+cue)+'。',way&&way+'。'].filter(Boolean).join(' ');
}

// Optional editor suggestions are assembled from a fixed vocabulary on-device.
// Never copy a role's name, personal details, or card passages into the prompt.
export function suggestVoice(who,card=''){
  const style=who==='@narrator'?'叙述沉稳，音色温润，停连清晰，保留故事感':
    who==='@director'?'声音沉着有分量，句子简洁有节奏，清晰地交代场景':
    /活泼|开朗|俏皮/.test(card)?'明亮灵动，咬字轻快，带一点俏皮的笑意':
    /沉稳|冷静|内敛|冷淡/.test(card)?'音区稍低，吐字干净，语气内敛从容':
    /温柔|温和|耐心/.test(card)?'柔和温暖，气息平稳，耐心而亲切':
    /果断|强势|干练/.test(card)?'干练有力度，发音清晰，停顿利落':
    '自然松弛，音色清亮，像面对面聊天，句尾轻收';
  const gender=card.match(/(?:性别|声音)[\s：:]*([男女])/u)?.[1];
  return '自然的普通话'+(gender?gender+'声':'')+'。'+style+'。保持稳定的音色，近距离录音，背景安静。';
}
