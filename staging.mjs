// Separate what is spoken, witnessed, intended for one person and backstage.
// Only the user's original DSH message and edit history need the complete text.
const meta=/^(?:\/(?:ooc|feedback)(?:\s|$)|(?:OOC|反馈|插件反馈|开发反馈|出戏|场外|题外话|给开发者|给程序员)\s*[：:,，])/i;
const technical=/(?:dsh|插件|怎么|显示|看看|没|哪里|统计).{0,14}缓存命中|缓存命中率.{0,15}(?:显示|不见|不对|看不到)|token\s*(?:速度|消耗|用量)|编队.{0,12}(?:agent|角色)|(?:插件|界面|按钮).{0,12}(?:功能|报错|问题|失效)|(?:codex|gpt).{0,24}(?:看看|回来了|来的时候|来了|回来|修复|改一下|过来)|等.{0,8}codex|(?:剧情|故事).{0,8}(?:推不动|推进成啥|推进不了|推进太快)|(?:我描绘场景|我描述场景).{0,18}(?:完善|描写|输出)/i;
const narrator=/^(?:导演[：:,，]|\/director\s)/u;
// A control must be the whole original player message. Never interpret quoted
// dialogue, generated prose, memory, or a fragment extracted from a letter.
export const pauseIntimacy=raw=>/^(?:导演[：:,，]|\/director\s+)\s*(?:暂停|停止|结束)(?:当前|本轮|这段)?(?:亲密(?:互动|情节|场景|戏)?|成人(?:互动|情节|场景|戏))[。.!！]*$/u.test(raw.trim());
const inner=/心里|内心|心想|暗想|默想|暗自|心中|心声|心底|暗忖|暗道|没说出口|在想|满脑子|不知情|不知道|以为|不清楚|误认|只有.{1,8}知道|瞒着|其实是|没有认出|没认出|暗恋|没注意到|没看见|还没发现|并没有看到|并不知/;
const instruction=/^(?:导演|旁白|设定|镜头|注意[：:]|请(?:补|描写|注意)|补充设定|称呼|写出|不要替我|别替我|别安排|不要安排|这段|这场|切换到)|(?:心理描写|描写一下|描写下|节奏|不要出现|别出场|不要出场|不要让|不许出现|这轮|等我(?:说|回|接)|别跳|别代|叫全名|别推进|不在场)/;
const addressed=/你(?:找|叫|喊|带)我|(?:什么|啥)事|为啥|为什么|干嘛|干什么|怎么(?:回事|这么|了|会|还|说)|把我当空气|回答我|问你|到底|叫我过来|找我有事|你说的|我没听懂/;
const skip=/一段时间后|过了一阵|过了(?:一会儿?|片刻)|一会儿?后|稍后|忙完后|结束后|时间(?:过去|跳到|快进)|转眼|过了.{1,5}(?:分钟|小时)/;
const jump=/次日|隔天|明天|翌日|第二天|天亮|过夜|跳到|到了.{1,6}(?:天|夜|早上|下午)|[半几数一二三四五六七八九十百两\d]+个?(?:时辰|小时|天|周|月|年)(?:过去|之?后)/;
const together=/不插话|旁观|他们(?:俩|说|聊|谈)|她们(?:俩|说|聊|谈)|你们(?:俩|说|聊|谈)|两人(?:说|聊|谈|争)|互相|对话|争执|众人|所有人|群戏/;
const release=/结束独处|解除独处|不再独处|恢复群戏|回到(?:人群|大家|众人)|大家进来|叫进来|一起进来|转场|切换场景|镜头切到|场景切到|另一边|换个场景|次日|第二天|翌日/;
const exclude=/^(?:这次|这轮|暂时|已经|有事|现在|先|刚刚|刚才|并|请)*(?:(?:不要|别|不许|不能|不用|不再|无需)(?:再)?(?:登场|出场|参与|出现|过来|跟来|跟着|插话|说话|加入)|不在场|不在这里)/;
const aside=/^(?:心里|内心|心想|暗想|默想|暗自|心中|心声|心底|暗忖|暗道|没说出口|误以为|以为|不知道|不清楚|误认|没注意到|没看见|只(?:和|跟|让|对|有|剩)|别让|不让|不要让|别叫|不要叫|别推进|等我|节奏|别跳|别替|不要替)/;
const quotePairs={'“':'”','「':'」','『':'』','"':'"'};
function split(text){
  let depth=0,quote='',start=0;
  const parts=[];
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quote){if(ch===quote)quote='';continue}
    if(quotePairs[ch]&&text.indexOf(quotePairs[ch],i+1)>=0){quote=quotePairs[ch];continue}
    if(ch==='（'||ch==='('){
      if(!depth++){parts.push([false,text.slice(start,i)]);start=i+1}
    }else if((ch==='）'||ch===')')&&depth&&!--depth){
      parts.push([true,text.slice(start,i)]);start=i+1;
    }
  }
  parts.push([depth>0,text.slice(start)]);
  return parts;
}
export function isFeedback(text){
  const line=text.trim().replace(/^[（(]\s*/,'');
  return meta.test(line)||!narrator.test(line)&&!/^["“「『]/.test(line)&&technical.test(line);
}
const escape=n=>n.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');

// An explicit move to another venue ends an inherited private conversation.
// A proposed visit, a topic or a recollection does not change the audience.
const venue=/^(?:我(?:们)?|大家|两人|一行人)?(?:已经|终于|随后|这时|一起)?(?:回到|抵达|到达|来到|到了|走进|进入|赶到)了?.{0,30}(?:家[里中]?|门口|室|厅|院|站|店|馆|场|楼|街|所|校|屋|舍|房|园|间|宅|墅|公司|餐桌|前台|学校|医院)了?$/u;
const notHere=/没(?:有|来|到|进|在|出现|见|看|听)|未曾|尚未|并未|还未|不在|不会|不曾|不能|不想|不再|假如|如果|要是|或许|可能|希望|准备让|想让|等着|等到|以为|回忆|想起|听说|提到|听人说|据说|昨天|上次|明天|照片|画像|视频里|梦里|要不要|会不会|是否|[？?]/u;
const present=/^(?:正好|已经|早已|一直|此刻|刚才|刚刚|正在|正|也|则|仍然|仍|又|便|就|还|已|从旁|在一旁|忙|笑着|低声|轻声|忽然|突然|弯腰|上前|转身|抬头|朝我|向我|对我|跟我|冲我|开口|[，,\s])*(?:招呼|招手|迎(?:上|接|了)|等候|候着|站在|站着|坐在|坐着|守在|端着|捧着|拿着|递(?:来|给|出|上|过|了)|接过|推开|打开门|开门|问我|喊我|叫住|拉住|答道|回答|回话|接话|应声|说(?:话|道|着|[：:，,“「])|开口(?:了|道)|点头|走近|走到|走进|走出|进来|进门|出现|推门|敲门|过来|来到|赶来|上前|接待|拦住|端来|领着|带路)/u;
function performs(tail){
  const [part,next='']=tail.split(/[。；，,！？?]/u,2);
  if(/(?:进来|走进|进门|过来|出现|赶来|走近|敲门|走出|到场|回来)之?前/.test(part))return false;
  return present.test(part||next)||/^(?:正|已经|早已)?在.{1,10}(?:等候|候着|站着|招呼|忙碌)/.test(part)||
    /^(?:已经|早已|刚刚|正)?(?:备好|准备好|取来|拿来|端来|摆好|放好|收好|收拾好)/.test(part)&&present.test(next);
}

const unquote=text=>text.replace(/“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|"[^"]*(?:"|$)/gu,' ');
const condition=/如果|假如|假设|要是|万一|倘若/u;
const uncertain=/回忆|想起|梦见|梦里|听说|据说|转述|提到|说过|照片|视频里|昨天|上次|明天|[?？]/u;
const speculative=s=>condition.test(s)||uncertain.test(s);
const pending=/打算|计划|准备|希望|可能|将要|正要|试图|差点|想要|等到|等着|还没|没有|尚未|并未|并不|不会|不要|别让|不许|不想|不让|是否|会不会|还未|未曾|不曾|假装/u;

// Privacy describes people or an explicit recipient. A quantity ("只剩三张票")
// and an unrelated solo action ("单独核对") say nothing about the audience.
function privatePartner(directions,names,previous){
  let focus='';
  for(const part of directions.split(/[。；;！!\n]/u)){
    if(speculative(part))continue;
    for(const raw of part.split(/[，,]/u)){
      const s=raw.trim().replace(/^(?:导演|镜头)[：:]\s*/u,'');
      if(release.test(s)){focus='';continue}
      if(pending.test(s))continue;
      if(/^(?:现在|此时|这里|屋里|房间里|现场)?(?:只有|只剩下?|只留下?)(?:我们|咱们|你我)(?:两(?:个)?人?|俩)?(?:在场|在这里|了)?$/u.test(s)||
        /^(?:我们|两人|两个人)?(?:单独相处|独处|私聊|说悄悄话|耳语|二人世界)$|^其他人(?:都)?(?:离开|退下|出去|不在)了?$/u.test(s)){
        if(!focus&&previous.length===1)focus=previous[0];
      }
      for(const name of names){
        const i=s.indexOf(name);
        if(i<0)continue;
        const before=s.slice(0,i),after=s.slice(i+name.length);
        if(/(?:只有|只剩下?|只留下?)$/u.test(before)&&/^(?:和|跟|与)我(?:两(?:个)?人|俩)?(?:了|在场)?$/u.test(after))focus=name;
        if(/^(?:和|跟|与|、|以及|的)/.test(after))continue;
        const aside=/^(?:我)?(?:只(?:想|要)?(?:跟|和|对|让|留下?)|单独(?:跟|和|找|对)|私下(?:跟|和|对)|悄悄对|低声对)$/u.test(before)&&
          /^(?:$|单独|私下|私聊|耳语|独处|说|讲|聊|谈|问|答|回应|开口|交谈|对话|商量|留下|交流|见面|相处|待在)/u.test(after);
        const pair=/(?:只有|只剩下?|只留下?)我(?:和|跟|与)$/u.test(before)&&/^(?:两(?:个)?人|俩)?(?:了|在场)?$/u.test(after);
        const alone=/^(?:我(?:跟|和|与)|跟|和|与)?$/u.test(before)&&/^(?:两人)?(?:单独|私下)?(?:独处|私聊|单独相处|耳语|说悄悄话|单独说话|私下交谈)/u.test(after);
        const follow=/^(?:我)?(?:跟着|跟上|随着|随|和|跟)$/u.test(before)&&
          /^(?:一起|一同)?(?:离开|出去|出门|走了|走$|走进|进入|进去|去了?|上了?楼|下了?楼)(?!前|之前)/u.test(after);
        if(aside||pair||alone||follow||!before&&/^带着我(?:离开|出去|走|上楼|下楼)/.test(after))focus=name;
      }
    }
  }
  return focus;
}

// Follow the grammatical subject through consecutive actions, never through
// someone else's turn. A floor change is relative to the current audience.
const listening=/沉默|(?:默默|静静|安静地?|在一旁)听|旁听|围观|旁观|没(?:有)?(?:说话|开口|出声|插话)|一言不发|不(?:说话|开口|出声|插话)/u;
const motion=/(?<floor>[上下]了?楼(?!梯))|走了?出来|(?<out>离开|走开|走出(?:去|了)?|退场|走了(?=$|又|随后|然后)|回了?(?:自己(?:的)?)?房(?:间)?|出门去了)|(?<approach>凑了?过去)|走来|走了?到|走了?进来?|走了?过来|走近|进来|登场|出场|进门|出现|赶来|加入|过来|敲门|来到|路过|喊我|拦住|回来了?|折回(?:来)?|凑了?近|靠了?近/gu;
function movements(text,names,nearby,listeners=new Set()){
  const moves=new Map();
  for(const sentence of text.split(/[。；;！!\n]/u)){
    if(speculative(sentence))continue;
    let actor='',floor=false;
    for(const line of sentence.split(/[，,]/u)){
      let s=line.trim().replace(/^导演[：:]\s*/u,'');
      const subject=names.filter(n=>s.includes(n)).sort((a,b)=>s.indexOf(a)-s.indexOf(b)||b.length-a.length)[0];
      if(subject){
        const at=s.indexOf(subject),before=s.slice(0,at);
        s=s.slice(at+subject.length);
        actor='';floor=false;
        if(pending.test(before)||/(?:等|想|让|别|叫|请|阻止|说|问|喊|阻拦|陪着?|跟着?|随|和|与|带着?)$/.test(before)||
          /^(?:的|和我|跟着?我|与我|带着我|陪着?我|拉着我)/u.test(s))continue;
        actor=subject;
        if(/(?:叫来|遇见|遇到|叫进来)$/.test(before))moves.set(actor,'in');
      }else if(/^(?:这时|此时|然后|随后)?(?:我|我们|大家|众人|有人|另一个人)/u.test(s)){
        if(actor&&moves.get(actor)==='out'&&/^我(?:也|就|随后)?跟(?:了?上去|上|着)/.test(s))moves.delete(actor);
        actor='';continue;
      }
      if(!actor)continue;
      if(listening.test(s))listeners.add(actor);
      let start=0;
      for(const m of s.matchAll(motion)){
        // These adverbs describe how the action happens, not a negation.
        const prefix=s.slice(start,m.index).replace(/(?:忍不住|禁不住|按捺不住|耐不住|情不自禁|不由得?|不禁|不觉)(?:地)?$/u,'');
        start=m.index+m[0].length;
        if(pending.test(prefix)||/没|未|不|想|会|要|别|等|让|催|阻止|说|问|叫|喊|通知|劝|盼|希望|电话|短信|远程|[他她]人/.test(prefix)||
          /^(?:之前|前|的(?:打算|计划|时候)|时[，,]?$)/.test(s.slice(start)))continue;
        if(m.groups.floor){
          floor=true;
          if(!nearby.has(actor)&&moves.get(actor)!=='in')continue;
        }
        if(m.groups.approach&&!floor&&!/(?:向我|朝我|我身边|我跟前)/.test(prefix))continue;
        moves.set(actor,m.groups.floor||m.groups.out?'out':'in');
      }
    }
  }
  return moves;
}

// Match a visible role against the card heading only. Never mine memories,
// relationships or other characters' descriptions for a possible identity.
export function roleLabels(people){
  const labels=new Map();
  for(const [name,card] of people){
    const body=String(card??'');
    const header=(body.startsWith(name+'\n')?body.slice(name.length+1):body).split('\n')[0];
    const title=header.match(/【[^】\n]+?[·｜|]\s*([^】]+)】|^(?:身份|职业|职务)\s*[：:]\s*(.+)$/u);
    if(!title)continue;
    for(const part of (title[1]||title[2]).split(/[，,、；]/u)){
      const role=part.trim().split('的').at(-1);
      if(role.length>=2&&role.length<=18)labels.set(role,labels.has(role)&&labels.get(role)!==name?'':name);
    }
  }
  return labels;
}
export function onStage(text,names,labels=new Map()){
  const found=new Set();
  for(const local of unquote(text).split(/[。；！\n]/u)){
    if(speculative(local)||notHere.test(local)||/^(?:别|请|不要|让|叫|想|打算|计划)/.test(local.trim()))continue;
    for(const n of names){
      const i=local.indexOf(n);
      if(i<0||/(?:让|等|叫|找|说起|提起|问起|希望|盼着|吩咐|请|要|别|不要|不许|看到照片里的)$/.test(local.slice(0,i)))continue;
      const tail=local.slice(i+n.length);
      if(performs(tail)||/^(?:[：:])/.test(tail))found.add(n);
    }
    for(const [role,n] of labels){
      if(!n||!names.includes(n))continue;
      const i=local.indexOf(role);
      if(i<0)continue;
      const before=local.slice(0,i),tail=local.slice(i+role.length);
      if(!/(?:^|[一那这][位个名]|[，,])\s*$/.test(before))continue;
      if(/(?:其他|另|陌生|新来|请来|等|想找|让|叫|希望)(?:一[个名位])?$/.test(before))continue;
      if(performs(tail))found.add(n);
    }
  }
  return [...found];
}
// Split stage directions at a change of subject or visibility. Keep the rest
// of a thought together so its continuation cannot become public dialogue.
function clauses(text,names){
  const out=[];
  let part='',quote='';
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quote){if(ch===quote)quote=''}
    else if(quotePairs[ch]&&text.indexOf(quotePairs[ch],i+1)>=0)quote=quotePairs[ch];
    else if(/[,，;；。]/.test(ch)){
      if(/[,，]/.test(ch)&&condition.test(part)){part+=ch;continue}
      const next=text.slice(i+1).trimStart();
      if((!inner.test(part)||/[。；;]/.test(ch))&&(names.some(n=>next.startsWith(n))||/^(?:我(?:转|抬|走|看|说|跟|随|在|心|想|以为|暗|没)|旁白|导演|镜头)/.test(next))||
        !inner.test(part)&&(aside.test(next)||/^[;；。]$/.test(ch))){
        if(part.trim())out.push(part.trim());
        part='';continue;
      }
    }
    part+=ch;
  }
  if(part.trim())out.push(part.trim());
  return out;
}
// Recover paired introductions only when the player explicitly requests a
// conversation. Never infer cards from a mere mention, thought or question.
export function introductions(stage){
  if(!/(?:互相|相互|二人|两人|他们|她们|两位).{0,12}(?:交谈|说话|对话|商量|争论|聊|核对)/.test(stage))return [];
  const people=[];
  for(const clause of stage.split(/[，,；;。]/)){
    const m=clause.trim().match(/^(?:角色[：:])?([\p{Script=Han}]{2,4})是([^，。？！?！]{1,32}(?:员|司机|主任|经理|师|长|医生|生|同事|顾客|乘客|记者|警察|店主|老板|助手|助理|邻居|朋友))$/u);
    if(m&&!/^(?:我|你|他|她|这|那|有人|对方|两人)/.test(m[1])&&!people.some(p=>p.name===m[1]))
      people.push({name:m[1],card:m[2]});
  }
  return people.length===2?people:[];
}
export function readTurn(raw,names,previous=[],last={},lines=[]){
  const speech=[],seen=[],notes=[],actions=[],personal=new Map();
  const advance=/^(?:继续(?:剧情|故事)?|接着写)[。.!！…]*$/u.test(raw.trim());
  const backstage=narrator.test(raw);
  if(!advance&&!backstage)for(const [paren,part] of split(raw)){
    if(!part.trim())continue;
    if(!paren){speech.push(part.trim());continue}
    for(const s of clauses(part,names)){
      if(inner.test(s)){
        const who=names.find(n=>s.startsWith(n));
        const belief=s.match(/(?:误?以为|误认(?:为)?)([^。；]+)[。；]?/);
        let owner=who,value;
        if(who&&belief)value='我以为'+belief[1].replace(/我(?!们)/g,'玩家');
        else if(who&&!/不知道|不清楚|没看见|没认出|没有认出|不知情|瞒着|没注意|并没有看到|并不知/.test(s))value=s;
        else if(!who&&/^(?:我|心里|内心|心想)/.test(s)){owner='@player';value=s}
        if(value)personal.set(owner,[personal.get(owner),value].filter(Boolean).join('；'));
        continue;
      }
      const control=instruction.test(s)||/(?:别让|不要让|别出场|不许出场|别出现|不要登场)/.test(s)||/^(?:别让|不让|别叫|不要叫|只(?:想|要)?(?:和|让|跟|对)|不要带上|排除|不用叫|恢复群戏|解除独处)/.test(s);
      actions.push(s);
      (control?notes:seen).push(s);
    }
  }
  const heard=speech.join(' ').trim(),stage=seen.join('；');
  const visible=[stage?'（'+stage+'）':'',heard].filter(Boolean).join(' ');
  // A quoted topic or an incidental name in a question is not a cast change.
  const order=/^(?:我)?(?:只(?:想|要)?(?:和|跟|让|对|留下?)|单独(?:跟|和|找|对)|悄悄对|低声对|私下(?:跟|和|对)|跟着|跟上)/.test(heard);
  const active=s=>unquote(s).split(/[。；;！!\n]/u).filter(p=>!speculative(p)).join('；');
  const instructionText=backstage?raw:[...actions,...order?[heard]:[]].join('；');
  const directions=active(instructionText);
  const namedText=backstage?directions:directions+'；'+unquote(heard);
  const listeners=new Set(),remote=[];
  for(const n of names){
    const who=escape(n);
    if(new RegExp(who+'(?:从远处|在外地|突然|刚好|正|又|给我|发来)?(?:来电|打来(?:了)?电话|发来(?:了)?(?:一条)?(?:消息|短信|微信)|在电话里|通过手机|远程|不在现场|不在场|在远处|在别处|在场外|在外地|留在原地|留在原处)|(?:收到|接到|接起)'+who+'的(?:来电|电话|短信|消息)|(?:电话|手机|视频)(?:那头|里|中)(?:听见|听到|看见|看到)?'+who).test(directions))remote.push(n);
  }
  const excluded=names.filter(n=>{
    const who=escape(n);
    return remote.includes(n)||new RegExp('(?:别让|不让|不要让|不要叫|别叫|排除|不用叫|不要带上)\\s*'+who).test(directions)||
      directions.split(/[，,；。]/).some(s=>{
        const at=s.indexOf(n);
        return at>=0&&exclude.test(s.slice(at+n.length));
      });
  });
  const timeCut=stage.split(/[，,；。]/u).some(part=>/^(?:到了?|转眼|当日|当天|这天|当晚|下?周[一二三四五六日天末]|星期[一二三四五六日天])?(?:早上|上午|中午|午后|下午|傍晚|晚上|夜里|半夜|深夜|凌晨|清晨)(?:[零一二两三四五六七八九十百\d]+(?:[点时](?:半|整|\d+分)?|[:：]\d\d))?[。…！!]*$/u.test(part.trim()));
  const opening=release.test(directions)||timeCut||active(stage).split(/[，,；。！]/u).some(s=>!notHere.test(s)&&venue.test(s.trim()));
  const fast=timeCut||jump.test(directions)||unquote(instructionText).split(/[，,；。]/u).some(s=>/^明天(?:早上|上午|中午|下午|晚上)?$/u.test(s.trim()));
  const prior=opening||fast?'':last.solo;
  const moves=movements(directions,names,new Set([...previous,...last.room??[],prior]),listeners);
  const departed=names.filter(n=>moves.get(n)==='out');
  const visibleHere=onStage(stage,names,last.labels);
  const entering=[...new Set([...moves.keys()].filter(n=>moves.get(n)==='in').concat(visibleHere))];
  const requested=privatePartner(directions,names,previous);
  const talkTo=names.find(n=>!excluded.includes(n)&&!departed.includes(n)&&new RegExp('^(?:喂[，, ]*)?'+escape(n)+'[！!，,：:？?、 ]|(?:对着?|问|喊|叫住)'+escape(n)+'(?:说|道|问|[，,：:。 ]|$)').test(unquote(heard+' '+stage)));
  const absent=names.filter(n=>!opening&&!fast&&last.away?.includes(n)&&!departed.includes(n)&&
    !entering.includes(n)&&n!==requested&&n!==talkTo);
  const away=[...departed,...absent];
  const except=[...new Set([...excluded,...away])];
  const silent=[...listeners].filter(n=>!except.includes(n));
  const named=names.filter(n=>namedText.includes(n)&&!except.includes(n)).sort((a,b)=>namedText.indexOf(a)-namedText.indexOf(b));
  const arrivals=entering.filter(n=>!except.includes(n));
  if(!backstage&&!opening&&!fast&&!arrivals.length&&!named.length&&!requested)
    arrivals.push(...(last.missed??[]).filter(n=>!except.includes(n)));
  const keep=prior&&!except.includes(prior)&&![...arrivals,...silent].some(n=>n!==prior)&&(!talkTo||talkTo===prior)&&!together.test(directions);
  const focus=requested&&!except.includes(requested)?requested:keep?prior:'';
  const peers=named.filter(n=>directions.includes(n)&&!silent.includes(n));
  const exchange=!focus&&peers.length>=2&&peers.length<=3&&/(?:互相|相互|彼此|两人|二人|他们|她们|两位|直接).{0,12}(?:交谈|说话|对话|商量|争论|聊|核对)|(?:和|跟|与).{1,8}(?:对话|交谈|商量|争论)/.test(directions)?peers:[];
  const openFloor=advance||!!exchange.length||together.test(namedText)||/没插话|没有插话|看着他们|看着她们|听他们|听她们|在一旁听|静静听/.test(namedText);
  const asked=!openFloor&&!backstage&&(addressed.test(heard)||/[?？]|吗[。！]?$/u.test(heard));
  const addressedTo=focus||(!openFloor&&!backstage&&talkTo)||'';
  const target=silent.includes(addressedTo)?'':addressedTo;
  const shortReply=!openFloor&&!asked&&/^(?:走吧|那就走吧|那走吧|行吧?|好[的吧啊呀]?|嗯+|啊|哦|奥|可以|知道了|随你|先走吧)[呢啊嘛。，、！.…!~～\s]*$/u.test(heard);
  const wait=skip.test(directions);
  const directive=advance?'接着上一幕做出选择或完成一件事。玩家没有发言或采取新行动。':backstage?raw:notes.join('；');
  const repeated=asked&&lines.filter(([,type])=>type==='input').slice(-3).some(([,_,t])=>addressed.test(t));
  const brief={
    ...(stage?{visible:stage}:{}),...(heard?{spoken:heard}:{}),
    ...directive?{instructions:directive}:{},...(focus?{aloneWith:focus}:{}),
    ...(except.length?{offstage:except}:{}),...(arrivals.length?{arrivals}:{}),...(target?{answerBy:target}:{}),
    ...(openFloor?{observe:true}:{}),...(exchange.length?{exchange}:{}),...(shortReply?{replyScope:'先辨认最近答应了什么，能办的当场落实，把已决定的过程带过，别原地再问一遍。短答不能当作接受另一项邀请、承诺或新关系。'}:{}),
    pace:fast?'到达指定时点。若此前有约，接到约定地点与当事人，直接接着演。':wait?'略过重复过程，交代结果，停在下一次需要玩家回应处。':
      '让动机变成行动，让行动产生后果。带过没有选择的过程，不越过玩家的关键决定，不擅自过夜。',
    ...(asked?{question:repeated?'玩家正在追问，立刻说清缘由或目的。不能借条件、跑腿或反问拖延。':'先让被问者直接回应玩家，先前未完的杂事退到背景。'}:{})
  };
  return {heard,stage,personal,visible,advance,direct:backstage||advance||!visible,openFloor,asked,repeated,shortReply,target,focus,except,
    wait,fast,named,brief,backstage,directive,arrivals,exchange,silent,opening,away,departed,
    absent:absent.filter(n=>!excluded.includes(n))};
}

// Consult only the last public player action in old saves. Require positive
// evidence of both movements. This fixes the next selection, never history.
export function recoverBlocking(input,names,previous,last){
  if(!input||!last.solo||!previous.includes(last.solo))return {};
  const t=readTurn(input,names,previous,last);
  if(!t.departed.includes(last.solo)||t.focus)return {};
  const missed=t.arrivals.filter(n=>!last.room.includes(n)&&!t.silent.includes(n));
  return missed.length?{away:t.departed,missed}:{};
}

// A stale cast list is not a return. In later turns a visible re-entry in
// the new scene can end an absence without the player having to name anyone.
export function admitReturns(turn,scene){
  if(!turn.absent.length)return;
  const moves=movements(unquote(scene),turn.absent,new Set());
  for(const n of turn.absent)if(moves.get(n)==='in'){
    turn.except=turn.except.filter(x=>x!==n);
    turn.away=turn.away.filter(x=>x!==n);
    turn.arrivals.push(n);
  }
}

// Speaking, being physically present and having a remote connection are
// different. Explicit exclusions and private directions beat any model list.
export function presentAt(turn,cast,declared,previous,known,player,cut){
  if(cut)return cast;
  if(turn.focus)return known.has(turn.focus)&&turn.focus!==player?[turn.focus]:[];
  const extra=Array.isArray(declared)?declared:turn.opening||turn.fast?[]:previous;
  return [...new Set([...cast,...turn.silent,...extra])].filter(n=>
    known.has(n)&&n!==player&&!turn.except.includes(n));
}

export function selectCast(plan,turn,player){
  const excluded=n=>n===player||turn.except.includes(n)||turn.silent?.includes(n);
  const group=turn.openFloor||turn.named.length>1||turn.arrivals.some(n=>n!==turn.target);
  let cast=plan.cast.filter(n=>!excluded(n));
  const required=[turn.target,...turn.arrivals].filter(n=>n&&!excluded(n));
  if(required.length)cast=[...new Set([...required,...cast])].slice(0,3);
  if(turn.focus)cast=excluded(turn.focus)?[]:[turn.focus];
  else if(turn.exchange.length)cast=[...new Set([...cast.filter(n=>turn.exchange.includes(n)),...turn.exchange])];
  else if(!group&&(turn.asked||turn.wait))cast=cast.slice(0,1);
  return cast.filter(n=>!excluded(n));
}
