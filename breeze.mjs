import {createHash,randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync,renameSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {isVoiceId,performanceCue} from './performance.mjs';

const expect=(ok,msg)=>{if(!ok)throw Error(msg)};
const jsonFile=(path,data)=>{
  const tmp=path+'.'+randomUUID();
  try{
    writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flag:'wx'});
    renameSync(tmp,path);
  }finally{rmSync(tmp,{force:true})}
};
const units=text=>Array.from(text).reduce((n,c)=>n+(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(c)?2:1),0);
const today=()=>new Date().toISOString().slice(0,10);
const validText=(v,min,max)=>typeof v==='string'&&v.trim().length>=min&&v.length<=max;
export function chunks(text){
  const a=Array.from(text),out=[];
  for(let i=0;i<a.length;){
    let end=Math.min(i+480,a.length);
    if(end<a.length){
      for(let j=end;j>i+160;j--)if(/[。！？.!?…；，,、\s]/u.test(a[j-1])){end=j;break}
    }
    const value=a.slice(i,end).join('');
    if(value.trim())out.push(value);
    i=end;
  }
  return out;
}

// Host memory only. Store audio by digest, never by path or user-supplied ID.
export class AudioCache {
  entries=new Map();
  pending=new Map();
  bytes=0;
  async get(parts,load,signal){
    signal?.throwIfAborted();
    const key=createHash('sha256').update(JSON.stringify(parts)).digest('hex');
    const cached=this.entries.get(key);
    if(cached){
      this.entries.delete(key);
      this.entries.set(key,cached);
      return cached;
    }
    // Prefetch and manual play can overlap. Reserve credits once, and
    // cancel the provider request only when the last listener leaves.
    let job=this.pending.get(key);
    if(!job){
      job={controller:new AbortController(),listeners:0};
      this.pending.set(key,job);
      job.result=this.#fill(key,load,job.controller.signal).finally(()=>{
        if(this.pending.get(key)===job)this.pending.delete(key);
      });
    }
    job.listeners++;
    let abort;
    try{
      if(!signal)return await job.result;
      const cancelled=new Promise((_,reject)=>{
        abort=()=>reject(signal.reason);
        signal.addEventListener('abort',abort,{once:true});
        if(signal.aborted)abort();
      });
      return await Promise.race([job.result,cancelled]);
    }finally{
      if(signal)signal.removeEventListener('abort',abort);
      job.listeners--;
      if(!job.listeners&&this.pending.get(key)===job){
        this.pending.delete(key);
        job.controller.abort();
      }
    }
  }
  async #fill(key,load,signal){
    const audio=await load(signal);
    signal.throwIfAborted();
    this.bytes+=audio.length;
    this.entries.set(key,audio);
    while(this.bytes>32*1024*1024||this.entries.size>320){
      const first=this.entries.keys().next().value;
      this.bytes-=this.entries.get(first).length;
      this.entries.delete(first);
    }
    return audio;
  }
}

function apiError(status){
  const tip={400:'参数或输入不符合要求，请检查音色、说明和文字',401:'密钥无效或已过期',402:'可用积分不足',
    403:'账号无权使用此功能，请检查权限和服务限制',404:'音色或候选不存在，请刷新后重新选择',
    409:'请检查音色槽位或是否已保存',422:'请检查音色描述、台词或账号限制',429:'当前并发或额度已达上限，请稍后重试'};
  return Error('语音服务 BreezeBlue · '+(tip[status]||'请求失败，请稍后再试')+' ('+status+')');
}
function voiceRow(v){
  expect(isVoiceId(v?.voice_id)&&typeof v.name==='string','音色数据无效');
  return {id:v.voice_id,name:v.name.slice(0,80),gender:v.gender,age:v.age,language:v.language_code,
    tags:Array.isArray(v.tone)?v.tone.slice(0,3):[],personal:v.voice_type==='personal'};
}

export class Breeze {
  constructor(dir,transport=fetch){
    this.transport=transport;
    this.file=join(dir,'breeze-speech.json');
    this.meter=join(dir,'breeze-usage.json');
    this.cache=new AudioCache();
    this.candidates=new Map();
    try{
      if(existsSync(this.file)){
        const v=JSON.parse(readFileSync(this.file,'utf8'));
        expect(validText(v.key,1,500)&&Array.isArray(v.pool)&&v.pool.every(x=>isVoiceId(x.id))&&Number.isSafeInteger(v.limit),'配置无效');
        this.settings=v;
      }
    }catch{this.warning='语音配置无法读取，请重新连接 BreezeBlue。'}
  }
  get ready(){return !!this.settings}
  usage(){
    if(!existsSync(this.meter))return 0;
    const v=JSON.parse(readFileSync(this.meter,'utf8'));
    expect(Number.isSafeInteger(v.units)&&v.units>=0,'无法读取语音用量');
    return v.day===today()?v.units:0;
  }
  info(){
    const v=this.settings;
    let spent;
    try{spent=this.usage()/10}catch{this.warning='语音用量文件异常，已暂停计费请求。'}
    return {ready:this.ready,pool:v?.pool??[],prefer:!!v?.prefer,limit:v?.limit??0,spent,warning:this.warning,
      balance:this.balance,pending:this.pending};
  }
  reserve(text){
    const count=this.usage()+units(text),limit=this.settings.limit;
    expect(!limit||count<=limit*10,'已达到本机 BreezeBlue 每日积分上限，可调整上限或明日再试');
    jsonFile(this.meter,{day:today(),units:count});
  }
  async request(path,{key=this.settings?.key,body,signal,audio=false,method=body?'POST':'GET'}={}){
    expect(key,'请先连接 BreezeBlue');
    const stop=AbortSignal.timeout(body?60000:15000);
    let response;
    try{
      response=await this.transport('https://api.breeze.blue/v1/'+path,{
        method,redirect:'error',signal:signal?AbortSignal.any([signal,stop]):stop,
        headers:{'xi-api-key':key,...body&&!(body instanceof FormData)?{'content-type':'application/json'}:{}},
        ...body?{body:body instanceof FormData?body:JSON.stringify(body)}:{}});
    }catch{
      signal?.throwIfAborted();
      throw Error(stop.aborted?'语音请求超时，请稍后再试':'无法连接 BreezeBlue，请检查主机网络');
    }
    if(!response.ok)throw apiError(response.status);
    if(audio){
      expect(/^(audio\/(mpeg|mp3)|application\/octet-stream)\b/i.test(response.headers.get('content-type')||''),'未收到 MP3 音频');
      const buffer=Buffer.from(await response.arrayBuffer());
      expect(buffer.length>0&&buffer.length<12*1024*1024,'返回的音频为空或过长');
      return buffer.toString('base64');
    }
    return response.json();
  }
  async manage(p,inUse){
    expect(this.ready&&isVoiceId(p.id)&&validText(p.current,1,80),'请选择自己的音色');
    const account=this.settings;
    const path='voices/'+p.id;
    const row=voiceRow(await this.request(path));
    expect(account===this.settings&&row.id===p.id&&row.personal&&row.name===p.current,'音色信息已变动或不是个人音色，请刷新');
    if(p.remove===true){
      expect(p.confirm===row.name,'请填写要删除的完整音色名');
      expect(!inUse(p.id)&&!account.pool.some(v=>v.id===p.id),'仍有角色、默认设置或自动分配在用这款音色。请先更换或解除关联。');
      await this.request(path,{method:'DELETE'});
      this.cache=new AudioCache();
      return {removed:true};
    }
    expect(validText(p.name,1,80),'音色名称应为 1 至 80 个字符');
    const body=new FormData();body.set('name',p.name.trim());
    await this.request(path,{method:'PATCH',body});
    return {name:p.name.trim()};
  }
  async credit(key){
    const value=await this.request('balance',{key});
    expect(Number.isFinite(value?.balance),'暂时无法查询语音积分');
    return {balance:value.balance,pending:!!value.settlement_pending};
  }
  async list(p={},key){
    const params=new URLSearchParams({page_size:'18',voice_type:['default','personal'].includes(p.source)?p.source:'all'});
    if(!p.allLanguages)params.set('language_code','zh');
    if(['male','female','neutral'].includes(p.gender))params.set('gender',p.gender);
    if(validText(p.search,1,100))params.set('search',p.search.trim());
    if(validText(p.token,1,4096))params.set('next_page_token',p.token);
    else if(Number.isSafeInteger(p.page)&&p.page>1)params.set('page',p.page);
    const r=await this.request('voices?'+params,{key});
    expect(Array.isArray(r?.voices),'暂时无法读取音色库');
    return {items:r.voices.map(voiceRow),more:!!r.has_more,token:r.next_page_token||''};
  }
  async configure(p,azure){
    expect(!this.saving,'正在更新连接，请稍后再试');
    if(p.clear){
      rmSync(this.file,{force:true});
      this.settings=this.balance=this.warning=this.pending=undefined;
      this.cache=new AudioCache();
      this.candidates.clear();
      return;
    }
    const limit=Number(p.limit??0);
    expect(Number.isSafeInteger(limit)&&limit>=0&&limit<=10000000,'每日积分上限须为非负整数');
    const provided=typeof p.key==='string'&&p.key.trim(),key=provided||this.settings?.key;
    expect(validText(key,1,500)&&/^[\x21-\x7E]+$/.test(key),'请填写有效的 BreezeBlue 密钥');
    this.saving=true;
    try{
      const status=await this.credit(key);
      const {items}=await this.list({source:'default'},key);
      const prefer=typeof p.prefer==='boolean'?p.prefer:this.settings?.prefer??!azure;
      const pool=(items.length?items:(await this.list({allLanguages:true},key)).items).map(({id,name})=>({id,name}));
      const settings={key,limit,prefer,pool};
      jsonFile(this.file,settings);
      if(this.settings?.key!==key){this.cache=new AudioCache();this.candidates.clear()}
      this.settings=settings;
      Object.assign(this,status);
      this.warning='';
    }finally{this.saving=false}
  }
  async design(p,session){
    expect(this.ready,'请先连接 BreezeBlue');
    expect(validText(p.description,3,500)&&validText(p.line,3,500),'音色描述和试读文字各需要 3 至 500 个字符');
    const text=p.line.trim(),key=this.settings.key;
    this.reserve(text);
    const response=await this.request('voice-previews/design?output_format=mp3',{body:{
      language_code:'zh',voice_description:p.description.trim(),text,preview_count:3}});
    expect(key===this.settings?.key&&response?.previews?.length,'未生成候选，请重试');
    const previews=response.previews.slice(0,3).map(v=>{
      expect(isVoiceId(v.generated_voice_id)&&typeof v.audio_base_64==='string'&&v.audio_base_64.length>0&&
        v.audio_base_64.length<=12*1024*1024,'候选音频无效');
      this.candidates.set(v.generated_voice_id,session);
      if(this.candidates.size>96)this.candidates.delete(this.candidates.keys().next().value);
      return {id:v.generated_voice_id,audio:v.audio_base_64,duration:Number(v.duration_secs)||0};
    });
    return {previews,spent:this.usage()/10};
  }
  async save(p,session){
    expect(this.ready&&isVoiceId(p.id)&&this.candidates.get(p.id)===session,'请重新生成候选再保存');
    expect(validText(p.name,1,80),'请给音色取名，最多 80 个字符');
    this.candidates.delete(p.id);
    const key=this.settings.key;
    try{
      const row=await this.request('voice-previews/'+p.id+'/save',{body:{voice_name:p.name.trim(),language_code:'zh'}});
      expect(this.settings?.key===key,'账号已切换，请检查原账号的音色库');
      return voiceRow(row);
    }catch(e){
      if(this.settings?.key===key)this.candidates.set(p.id,session);
      throw e;
    }
  }
  async speak(text,cast,part,signal,check=()=>{}){
    const settings=this.settings;
    expect(settings,'请先连接 BreezeBlue');
    expect(isVoiceId(cast.voice)&&validText(text,1,9000),'请检查角色音色和台词长度');
    const instructions=performanceCue(part,cast);
    const clips=[];
    for(const line of chunks(text)){
      signal?.throwIfAborted();
      check();
      signal?.throwIfAborted();
      expect(this.settings===settings,'语音配置已变更');
      const body={text:line,language_code:'zh',...instructions?{instructions,
        voice_settings:{guidance_scale:cast.level==='rich'?3:cast.level==='subtle'?1:2}}:{}};
      const clip=await this.cache.get([cast.voice,body],shared=>{
        this.reserve(line);
        return this.request('text-to-speech/'+cast.voice+'?output_format=mp3',{body,signal:shared,audio:true});
      },signal);
      clips.push(clip);
    }
    expect(this.settings===settings,'语音配置已变更');
    return clips.length===1?clips[0]:clips;
  }
}
