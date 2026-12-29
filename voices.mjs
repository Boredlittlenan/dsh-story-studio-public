import {name as pluginName} from './identity.mjs';
const base={
  '@director':'zh-CN-YunyangNeural','@narrator':'zh-CN-XiaochenNeural','@player':'zh-CN-YunyeNeural'
};
const extra=['Xiaoxiao','Yunjian','Xiaoyi','Yunxi','Xiaohan','Yunfeng','Xiaomeng','Yunhao','Xiaomo','Yunxia','Xiaoqiu','Yunye','Xiaorui','Yunze','Xiaoshuang','Xiaorou','Xiaoyan','Xiaoyou','Xiaozhen'];
export const voices=[...new Set([...Object.values(base),...extra.map(k=>'zh-CN-'+k+'Neural')])];
export function defaults(actors){
  const assigned={'@director':base['@director'],'@narrator':base['@narrator'],'@player':base['@player']};
  for(const a of actors)if(!assigned[a.id])assigned[a.id]=voices.find(v=>!Object.values(assigned).includes(v))||voices[Object.keys(assigned).length%voices.length];
  return assigned;
}
export function voiceOf(line){
  if(line.kind==='scene')return '@narrator';
  if(line.kind==='direction')return '@director';
  return line.actor??'@player';
}
export function azureSpeech({region,key,transport=fetch}){
  if(!region||!/^[a-z0-9]{2,32}$/.test(region)||!key)throw Error('请检查 Azure 语音区域和密钥');
  return async (text,voice,signal)=>{
    if(!voices.includes(voice)||!text.trim()||text.length>9000)throw Error('请检查声线或台词长度');
    const safe=text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    const body='<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="zh-CN"><voice name="'+voice+'">'+safe+'</voice></speak>';
    const timeout=AbortSignal.timeout(30000);
    const res=await transport('https://'+region+'.tts.speech.microsoft.com/cognitiveservices/v1',{
      method:'POST',redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout,body,
      headers:{'Ocp-Apim-Subscription-Key':key,'Content-Type':'application/ssml+xml','X-Microsoft-OutputFormat':'audio-24khz-48kbitrate-mono-mp3','User-Agent':pluginName}
    });
    if(!res.ok||!res.headers.get('content-type')?.includes('audio/'))throw Error('语音合成失败，请核对区域、密钥和声线');
    return Buffer.from(await res.arrayBuffer()).toString('base64');
  };
}
