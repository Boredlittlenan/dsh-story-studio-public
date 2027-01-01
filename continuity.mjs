// Pointers into this edition, never a second copy of speech or private memory.
// These are retrieval candidates. An invitation is not evidence of agreement.
const movement=/抵达|到达|来到|到了|走进|走出|离开|回到|转场|换到|赶到|次日|翌日|第二天|当晚|清晨|中午|傍晚|下午|晚上|半夜|凌晨|[点时]整|纠正|弄错|说反了|认错了/;
const proposal=/约好|说好|说定|一言为定|答应|保证|等(?:我|你|会|到|下|着)|稍后|到时|过会|待会|下次|回头|(?:周|星期)[一二三四五六日天末]|明[天早晚日]|今晚|下班|一会儿|几点|[一二两三四五六七八九十\d](?:点|时[半整]|[:：]\d\d)|要不要|愿不愿意|跟我|我带|我请|我们去|一起去|我来(?:做|办|查|问|找|处理|解决)|还欠|还给|没来得及|没办完/;
const futureIntent=text=>text.split(/[。！？；\n]/u).some(sentence=>
  !/(?:要是|假如|如果|假设|比如|听说|据说|还没定|取消|不去|别等我|拒绝|开玩笑|说着玩|算了|作废|不算数)/u.test(sentence)&&
  sentence.split(/[，,、]/u).some(part=>proposal.test(part)&&!/(?:没答应|并未|不必|不用|不能|不要|别等|没约|不约|不想|没说好)/u.test(part)));
const spoken=row=>row.parts?.filter(p=>p.type==='dialogue').map(p=>p.text).join('\n')||'';
// Keep intentions distinguishable from props and errands. These are references
// to spoken lines, not durable facts and never a message to a different actor.
const motive=/我(?:真正|本来|其实|原本|就是|一直|只)?(?:想|希望|担心|介意|害怕|舍不得|喜欢|在意|不甘心|打算|决定)|来找你|特意来|单独.{0,6}(?:说|谈|聊|见)|瞒着|没说完|没说透|我有话|我等你|我来负责|只跟你|就你跟我|为了你/;
const passing=/帮我|顺便|你再|你把|替我|交给|再看|拿[来去]|给我|放在|走两步|下一[个段处步]|别忘|记得|提前|等你|到了再|到时|到时候|跟我说|回头|记下|说好|我记着|你先|等会儿|提醒|一会儿/;
const handing=/你来|你选|你定|你决定|自己挑|你说呢|你想怎么|你觉得|行不行|好不好|你说说|告诉我|[？?]/;
export function sceneFocus(trail,turn){
  if(turn.backstage||turn.fast||turn.directive||turn.arrivals?.length)return '';
  const lines=trail.lines.filter(([,kind,body])=>kind!=='input'&&Array.isArray(body));
  const speech=([,,parts])=>parts.filter(p=>p.type==='dialogue').map(p=>p.text).join('\n');
  const recent=lines.slice(-4).map(speech);
  const repeated=re=>recent.filter(t=>re.test(t)).length>1;
  const earlier=trail.earlier.filter(([n])=>trail.motives?.includes(n)).map(([n])=>n);
  const marks=[...earlier,...lines.filter(r=>motive.test(speech(r))).map(r=>r[0])].slice(-3);
  if(!marks.length&&!repeated(passing)&&!repeated(handing)&&!recent.length)return '';
  const busy=repeated(passing)||repeated(handing);
  return (marks.length?'核对这些发言的本人原意和后续变化 ['+marks.join(', ')+']。已经完成、作废或被拒绝的不重提。':'')+
    (busy?'最近接连有交代或追问。没有新选择的流程一次带到结果。回答眼前的问题，把接话机会交给有事情要做的人，旁观者不必每次都发言。':'')+
    '接住玩家当下的兴趣。当前细节若只是借口，把无关过程略到它结束，演出背后真正的愿望、冲突或代价。来意已经显露，就让它面临一个结果。谁有最想办的事就把镜头给谁，配角的事办完就退到背景。旁白只写新增的局面，不复述刚才输入，不替人行动。';
}
export function actorFocus(rows,turn){
  const lines=rows.filter(r=>r.kind==='speech'&&r.key.startsWith('said-'));
  const latest=[...new Set(lines.map(r=>r.n))].slice(-4);
  const own=lines.filter(r=>latest.includes(r.n));
  const repeats=re=>new Set(own.filter(r=>re.test(r.body)).map(r=>r.n)).size>1;
  const motiveLine=own.findLast(r=>motive.test(r.body));
  const parts=[];
  if(motiveLine)parts.push('回看自己说过的「'+motiveLine.body.slice(0,78)+'」。只核对当时为何开口，按后来发生的事决定现在怎么做，不复读也不重开已结束的话题。');
  if(own.length)parts.push('如果正事已解决，或手里的东西只是让对方留下的借口，就让它过去。对方留下了，就兑现你要留下这个人的本意。想争取什么就亲自行动，无事便自然散场。');
  if(repeats(passing))parts.push('手续和提醒到此收住。能自己办的直接办完，说出办完以后你真正要做的事。');
  if(repeats(handing))parts.push('你已经接连发问。自己拿个主意，交代你自己的选择或行动，省掉尾句的考问和二选一。');
  if(turn.asked&&parts.length)parts.unshift('先正面答问。');
  return parts.join('');
}

export function advancePins(before,round,tip){
  const [first,scene]=round;
  const input=first.events[0].kind==='input'?first.events[0].body:'';
  const origin=before.origin||tip+2;
  const settings=[...before.settings];
  if(movement.test(input)||movement.test(scene.events[0].body))settings.push(tip+2);
  const pending=before.pending.filter(n=>!scene.closed?.includes(n));
  const motives=(before.motives||[]).filter(n=>!scene.closed?.includes(n));
  for(const [i,row] of round.entries()){
    if(i>1&&motive.test(spoken(row)))motives.push(tip+i+1);
    if(futureIntent(i===0?input:spoken(row)))pending.push(tip+i+1);
  }
  return {origin,motives:motives.slice(-4),settings:settings.slice(-3),pending:pending.slice(-6)};
}
export function references({origin,settings,pending,motives=[]}){
  const refs=new Set([...pending,...motives]);
  for(const n of [origin,...settings])if(n>0){refs.add(n-1);refs.add(n)}
  return [...refs].sort((a,b)=>a-b);
}
export function excerpts(rows){
  return rows.filter(r=>r.kind!=='direction').map(r=>{
    const body=r.parts?r.parts.filter(p=>p.type!=='thought').map(p=>p.text).join(' '):r.kind==='reply'?'':r.body;
    return [r.n,r.actor||r.kind,body.length>320?body.slice(0,140)+'…'+body.slice(-175):body];
  }).filter(r=>r[2]);
}

// Only explicit identity fields help disambiguate the participants. Never send
// another participant's card, goals or memories as part of an acting cue.
export function identity(name,card){
  const header=(card??'').split('\n').slice(1,4).join('\n').slice(0,140);
  const gender=header.match(/(?:^|\n)\s*(?:[-*]\s*)?性别\s*[：:]\s*([男女])(?:性)?(?:$|[，,。；;\s])/u)?.[1]??
    header.match(/(?:^|\n)\s*(?:(?:年龄[：:]\s*)?\d{1,3}岁[，,、\s]+)?(?:成年)?([男女])(?:性)?(?:$|[，,。；;\s])/u)?.[1];
  return gender?{name,gender}:{name};
}

// The director can choose an intention, but cannot smuggle free text from a
// private instruction into the actor channel.
const moves=new Map(Object.entries({
  发起:'按你自己的动机挑起一件和对方有关的事。想见面就提出能赴的约，不要指望对方猜来意。',
  落实:'看清上一句究竟答应了什么。在这个范围里当场做完你能做的部分，给出结果，不重新征询同一件事。',
  跟进:'抓住此刻最要紧的未竟事项，到了约定时机就履行自己的部分，已经完成的别重演。',
  转折:'让眼前的选择真正改变你的做法。收住已经说尽的琐事，露出新的打算或顾虑。',
  交锋:'向真正的当事人表明立场，用行动改变眼前的局面，回应对方刚做的选择。',
  靠近:'按自己的吸引和顾虑主动表达或靠近，接住对方已有的回应。新的邀请留给本人决定。',
  回应:'先直接回答对方真正关心的事，再按自己的目标行动。',
  收束:'把琐事自然带过，给出办完后的结果或下一步打算，不再派生新的小要求。',
  纠正:'接受对方对现场事实的更正，直接按正确情况往下演。别临时编造经历替口误圆场。'
}));
export function directionFor(cast,name){
  return moves.get(cast.find(a=>a?.name===name)?.move)||'';
}

// The director classifies the live exchange. A label is neither an event nor
// evidence of consent. The performer checks it against its own observations.
const beats=new Map(Object.entries({
  起意:'让对方看出你这次真正想要什么。对人有兴趣，就把兴趣落在这个人身上，别靠虚构一件差事把人留下。',
  待答:'只处理眼下还悬着的选择。有疑问就说清来意或条件，给本人决定的余地，不替人答也不换个问法再问。',
  执行:'核对刚才的回应具体指什么。确已说定的事，把你这一边能做的连贯动作做到有结果，省去中间的交接和再次确认。',
  已成:'事情若已办完，直接从结果起笔。说清这件事背后的心意、利益或分歧，让它改变你接下来的做法。别换个地方再来一遍。没有别的来意就自然散场。',
  岔路:'原来的办法走不通或立场有变化，按自己的利害改做法。让当事人直接处理，不给旁观者添任务。',
  留白:'顺着对方眼下想停留的感受来写。允许安静、放慢或结束。别另派任务或催促决定。'
}));
export function beatFor(cast,name,signal){
  const beat=cast.find(a=>a?.name===name)?.beat;
  // A concrete boundary, an emergency or an unanswered invitation takes
  // precedence over a generic instruction to move things along.
  if(signal.guide){
    if(!signal.channels.includes('attraction'))return '';
    return '现在优先演 sceneGuide 中自己能做的部分。看清对方真正回应了什么。若行动已完成，写它对你的影响和你接下来的愿望。想停留就停留，别拿闲杂问题代替心里那件事。不把前一步扩成新的许可。';
  }
  return beats.get(beat)||'';
}

// Emphasize handovers and completed travel in the already public part of the
// current turn. This never reads another actor's private history or thoughts.
export function stageCues(stage,visible){
  const done=/接过|接了|交给|交还|收下|收好|收回|拿过|拿走|拿到|还给|放下|取下|脱下|脱了|穿上|戴上|摘下|递给|递到|装进|抵达|上了车|下了车|付过|付完|关上|打开了/;
  const rows=[{name:'玩家',text:stage},...visible.filter(p=>p.type==='action')];
  return rows.filter(r=>r.text&&done.test(r.text)).slice(-3).map(r=>r.name+'：'+r.text.slice(-140)).join('\n');
}

export function nextScene({lines,pending},turn){
  if(turn.backstage||turn.asked||turn.fast||turn.directive||turn.arrivals.length||!pending.length)return '';
  const recent=lines.slice(-9);
  const goodbye=recent.some(([,_,body])=>Array.isArray(body)&&body.some(p=>
    (!p.type||p.type==='dialogue')&&/再见|到时见|回头见|明[天早晚]见|(?:周|星期)[一二三四五六日天末]见|[点时]见|先走|放你走|回去吧|慢走|路上小心|不耽误你/.test(p.text)));
  const leaving=/走远|走出|离开|告别|回去|走了|出门|挥手|道别|再见|回见|路上小心|慢走/.test(turn.visible);
  if(uncertain.test(turn.visible)||recent.some(([,kind,body])=>{
    const words=Array.isArray(body)?body.filter(p=>p.type==='dialogue').map(p=>p.text).join(' '):kind==='input'?body:'';
    return /取消|改期|作废|(?:别|不|不要|不用|不能|不必|甭)(?:再)?(?:来|去|过来|过去)|来不了|去不了|没答应/.test(words);
  }))return '';
  if(!goodbye||!(turn.advance||leaving||turn.shortReply))return '';
  return '前一场正在收尾。双方已经告别就让人分开，别把离场者又拉回来追问。若有双方明确接受、尚未履行的约定且眼下没有别的选择，带过空档，到约定时点写发起人的新行动。不能替玩家赴约、答应或改变路线。没有确立的约定就按玩家自己的行动继续。没有当下的理由，不要插入新人物，也别把离场拆成沿途的停顿。';
}

// A time cut requires matching dates and a concluded conversation.
// Consult witnessed messages only, so a private or erased agreement cannot
// bring an uninvolved person back into the scene.
const farewell=/((?:(?:下?周|星期)[一二三四五六日天末]|明天|明日|后天|今天|明早|明晚|今晚|下班后?)(?:上午|下午|晚上|中午|早上)?(?:[一二三四五六七八九十两\d]{1,3}点半?)?|(?:上午|下午|晚上|中午|早上)(?:[一二三四五六七八九十两\d]{1,3}点半?)?|[一二三四五六七八九十两\d]{1,3}点半?)见[啦了啊吧呀。！!…~～\s]*$/u;
const uncertain=/(?:别|不|没|未|无需|无须|取消|改期|作废|甭)(?:再|用|要|方便|能|会|必|愿意|打算|曾|可以|能够|想|准|同意)?(?:过来|过去|来|去|见|赴约|答应|约|到|说好)|来不了|去不了|改天|不见|不去|先不|没说|不一定|如果|要是|但|等等|别走|等一下|临时|取消|不跳|先别|再说|还要|还有|看情况|也许|再定|再等等|好像|可能|再联系|算了|[?？]/;
export function agreedCut(turn,trail,previous){
  if(turn.fast||turn.wait||turn.asked||turn.openFloor||turn.backstage||turn.directive||
    turn.arrivals.length||turn.except.some(n=>!turn.absent?.includes(n)||previous.includes(n))||
    turn.named.some(n=>n!==previous[0])||previous.length!==1||turn.heard.length>32||
    turn.target&&turn.target!==previous[0]||uncertain.test(turn.visible))return '';
  // A suffix such as "尽量，明天见" is ambiguous. Authorize this shortcut
  // only for plain goodbyes. Other utterances stay with the director.
  const dateOnly=s=>{
    const m=s.trim().match(farewell);
    if(!m||!/^(?:(?:好啊?|好的|好嘞|嗯+|行啊?|可以|那|那就|就这么定了)[，,。…！!\s]*)*$/u.test(m.input.slice(0,m.index)))return '';
    return m[1];
  };
  if(turn.stage&&!turn.stage.split(/[，,；]/).every(s=>/^(?:我)?(?:笑着|轻轻)?(?:挥了挥手|挥手|点头|点了点头|道别|告别|转身|出门|离开)[。！…]*$/u.test(s.trim())))return '';
  const when=dateOnly(turn.heard);
  if(!when)return '';
  const last=trail.lines.at(-1);
  if(last?.[1]!==previous[0]||!Array.isArray(last[2]))return '';
  const words=last[2].filter(p=>p.type==='dialogue').map(p=>p.text).join(' ');
  if(uncertain.test(words)||dateOnly(words)!==when)return '';
  if(!trail.witnesses.some(([from,to,who])=>from<=last[0]&&last[0]<=to&&who.includes(previous[0])))return '';
  return when;
}
