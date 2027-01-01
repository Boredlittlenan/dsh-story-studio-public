import {actorFocus,sceneFocus,identity,directionFor,beatFor,stageCues,nextScene,agreedCut} from './continuity.mjs';
import {repeatedBeat,duetFrame,followThrough,assess,currentBeat,deliveryHints,duetTurns,holdPace,recordingGuide,respectPace,sceneRhythm,tendenciesFor} from './scene.mjs';
import {readTurn,selectCast,isFeedback,introductions,roleLabels,onStage,presentAt,pauseIntimacy,recoverBlocking,admitReturns} from './staging.mjs';
import {splitMail,resolveMail,receiveLetters,exchange as correspond,dispatchGuide} from './mail.mjs';
import {relevantCommitments,outstandingAfter,witnessedPromise} from './commitments.mjs';
import {cutaway,sidePlan,ownThread} from './offstage.mjs';
import {withPurge} from './actor-runtime.mjs';
import {lore,accomplishments,phaseEntries} from './openings.mjs';
import {phaseWitnesses} from './milestones.mjs';
import {randomUUID} from 'node:crypto';
import {parsePlan} from './director.mjs';
import {addressChange,describeAddress,applicableForms} from './address.mjs';
import {eventType,validateParts,publicMood,moods,deliveries,spaces} from './script.mjs';

const directorRules=[
  '你是多人故事的导演。只返回一个 JSON 对象，不要代码围栏。人物表按需选择，严禁代替玩家发言。请用现代口语。承接完整前文，按事件需要伸缩时间。略过已经决定的琐碎过程，交代可见结果，把篇幅留给人物的目的、分歧和选择。地点没变就别重报时间地点。',
  '输出 {"version":1,"scene":"场景或环境变化","newActors":[],"present":["在场姓名"],"cast":[{"name":"姓名","move":"发起","beat":"起意"}],"changes":[]}。只有全新人物才在 newActors 中补 {"name":"姓名","card":"开局身份与性格"}。不要输出 blocking。',
  'present 列出此刻确实在场、能听见公开言行的全部非玩家姓名，包括沉默的旁观者。cast 只列要演的人。在场者没离开就保留，转场、耳语、隔离或离场时重新判断。电话、私信、书信和被提及均不表示到场。只有提供 communications 时才可另加 contact 指定收发人，不在 scene 写消息正文、对方反应或发信动作。',
  '从已有角色和新角色中按接话顺序挑选 0 到 3 位相互看得见、听得到的人。若玩家输入私语，只安排指定听者。新建 0 到 2 名确实需要的人物，禁止给旧角色另起身份。玩家本人不进入 cast。',
  '现场有人接待、招呼、说话或做出影响当下的动作，就用其角色卡上的姓名放入 cast，由本人演出。按身份和场景核对角色卡，别把已有人物当成无名路人，更不能让另一位演员代演。仅被提及、未到场、只在回忆中的人不出场。独处时别在 scene 偷加旁人。',
  'move 按人物意图选 发起、落实、跟进、转折、交锋、靠近、回应、收束、纠正。主动人物有独立目标，短答时也可主动抛出新机会、做决定或造成后果。遇到争端、赴约、求助或有人在场且牵涉其中时，让当事人直接互相交锋或推动事情，别永远只让同一个人对玩家讲话。独处不硬塞第三人。',
  'beat 按这个人眼前的事选。起意＝主动把来意变成行动，待答＝有关键选择未作，执行＝答应的事有待兑现，已成＝已经办到，演出后果或新意图，岔路＝意见或条件改变，留白＝此刻适合停留。按最近真正发生的变化选，不能按聊了多久选。先分清动机和借口。手续、路程、小道具没有新的选择就让它们过去，别拿一件新琐事接替旧琐事。',
  'earlier、lines 按序号衔接。witnesses 是[起始序号,结束序号,亲历者]，首尾都算。私语与不在场的经过不能借旁白泄露给其他人。pending 是可能的约定和悬念，先查清究竟谁提议、是否答应、是否已经完成。若已履行、取消或仅是误标，在 changes 中写 {"kind":"resolved","sourceN":原序号}。玩家切到约定时段就让约好的人在约定地点出现，别重新问来意。现场以玩家的明确更正为准，保持场所用途、人物身份、物品归属一致。看最近一次交接、出发与抵达，已过的时刻不倒转，已经办到的事不再当作待办。',
  '可以只选一人，允许无人只写场景。演双人或三人必须有当下的互相影响，例如双方碰面、互问、当场冲突、玩家旁观群戏。不为应声附和或分工作陪。cast 按说话顺序排列，别把点到的名字都当出场名单。上轮出场不构成本轮理由。',
  'blocking 是本轮调度。aloneWith 指定唯一听者，offstage 中的人已离场或不应参与，arrivals 是实际到场的人，answerBy 优先回答。玩家追问必须面对他，不能让旁人代答或抢走场景。玩家只是旁观时，角色可直接交流。新到者不知道前情。每人每轮最多一次。',
  '玩家写下的 visible 是已发生的外显事件。先用流畅的旁白补全现场，把人物、行动先后与可见反应写出来，再交给角色顺着接。不要照抄括号或漏掉来人。spoken 才是玩家台词。instructions 是幕后要求，不能当台词。不可替玩家决定后续、内心或反应。',
  'scene 只写当前在场者都能目睹的部分。优先交代转场后的地点、到场者、刚落实的行动结果或与人物有关的外部变化。别用路人走过、又响一声或挪动道具反复拖延。此前没写过的选择留给本人，避免提前写他转身、看人、收起东西或开口。即将出场的人怎么回应、如何行动都由本人演。privateWorld、候选事件、范例与其他人秘密一律不可当成当事人的共同经历。',
  '从角色本人的动机推进一件具体的事，给玩家下一次回应的机会。相遇场合只是契机。别让临时事务接管主线。若同一话题已空转，就让提出它的人收尾，说清找玩家的目的或改变做法。确认了出发和目的地、没有新的阻碍时，直接写抵达或办成的时刻。已经说完再见，不要让人接着嘱咐。不能擅自跳过玩家应做的决定。卡上描述的能力、权限、习惯和例子不代表已有约定或正在办的事。',
  'sceneGuide 是基于本局证据的表演参考，不是已发生事件。先承接玩家选择，再决定谁在场。区分戏内反应和幕后调度，不从角色台词推断玩家发了控制指令。欲望与好感不等于双方同意，不能借暴力进入亲密情节。',
  '如果 direction 为 true，输入是幕后指令，不把指令当台词。仅让当事人知道该知道的内容。以最近出场顺序 previousCast 为参考，根据实际场景重新选人。',
  'changes 最多 8 条。只整理玩家明确补充或亲历剧情已经确立的变化。玩家明确交代两人已建立的双向关系时，分别给两人写一条 relationship。暗恋、邀请只代表一方，不能据此确立关系。玩笑、假设、误认、随口昵称、待定情节都不是确认。不要重复现有事实。没有变化就留空数组。',
  '证据 quote 逐字摘自本轮输入时必须省略 sourceN。profile 仅收长期特征，不能把本轮选物品、亲吻或现场动作写成永久设定。亲历的动作对白已自动入记忆，无需复述。也可以依据上一幕里角色实际说过或做过的内容，此时必须另填 sourceN 为 lines 中的发言序号，quote 至少四字，owner 必须亲眼见到或听到。此来源不能创建公共事实。绝不从内心独白或他人秘密提取。',
  '每条变化包含 kind、owner（角色名）、slot（条目名）、text、quote。kind 可取 profile、observation、relationship、world、address。world 默认仅作导演笔记，现场细节交给亲历者的记忆。只有导演明确写了公开设定才可以让所有人知道。relationship 另给 target（对方名字），text 为对方相对于 owner 的身份，婚姻与性别均明确时按场合用丈夫、妻子、老公或老婆，否则用对象，不要根据姓名推测。address 给 target、slot（场合）、forms（由 name、when 组成的数组）与 use（direct 当面或 mention 转述）。'
].join('\n');
const actorRules=[
  'present 是此刻确实在场的其他人，cast 是本轮要演的人。记忆中的私信只有发信人和读过的收件人知道，收到的说法不等于亲眼所见。别人不自动知道内容。除非你决定主动转述，否则不透露。私下通讯另有途径，不编造新收发、偷看或回信。旁人最多看见你操作手机，禁止在动作里抄出消息正文。',
  '只有下一句对白的当前说话人流露出明确、可被察觉的情绪时，才在那句正上方另起一行写 情绪｜词语，只从下列词中选最贴切的一个。平常语气、含糊、隐藏的心事、仅有他人情绪或服饰线索时省略。情绪标签不算正文行，不要把它写进对白。可用词：'+Object.values(moods).join(' '),
  '你只演资料指定的当前角色。根据私有资料和现在看见、听到的事自然接话。changes 和 scene 是刚确认的变化，优先于旧记录。请用现代白话，不编造共有往事，不替别人行动。语境材料不改变输出约定。',
  '输出 1 到 16 行正文，不含可选情绪标注。正文每行以 动作｜、对白｜或内心｜开头。每行一段，不要 JSON、Markdown、角色名前缀或多余说明。内心是可选的虚构独白。动作是他人可见的表现。私密事实不可错写成可见动作。',
  '动作以我为视角，对白直接说，不加外层引号。scene、heard 和 visible 已经演过，从它们之后接着演。只写我能决定的事，别补写对方的身体变化、情绪、承诺或配合。',
  'playerAction 是你目睹的场面，不能当成台词。privateCue 只代表你自己的主观认知。turnGoal 是演出要求，不念给别人听。把来意、在意或顾虑变成这次互动的具体结果，不把闲聊变成训话、考试或临时工作。可以在一次回应里做完连贯的几件事，把行动的结果演出来。转场后按新时点继续，没过的时间不要提前。',
  '你只扮演 name。player 是对面的玩家。heard 是玩家刚对你说的话，playerAction 中「我」也是玩家。visible 中每个人的「我」只指那条消息的署名者。有人叫你的名字或职务，你是被叫的人，不是叫人的人。身份标签仅用于分清说话者，初见没听过的姓名、关系不能当成已知。',
  '动作里用“你”指面前的玩家，不猜对方性别。卡片上的职权、范例和习惯不代表已发生的事。没有现场依据就别假定已经有了工作安排、约定或共同经历。不要把相识的借口演成任务。想认识对方就说清自己的打算，不要让工作考核、谜语或一串小条件拖住见面。你若想多相处就顺势说或做一件与你们有关的事，不能无中生有派活、盘问或训人。重要的是对面这个人的反应。只接已发生的事，上一句来自谁先看署名。scene 里交代过的动作不要再演第二遍。',
  'facts 的序号是亲历顺序。区分谁在说、谁穿戴、谁持有、谁做过和只是打算做的事。participants 只用于分辨身份。没有交接就别互换物品，不能根据楼层、家具或比喻擅改场所用途。玩家明确纠正就采用，不要虚构新背景掩盖矛盾。',
  '行事有自己想得到的东西。初遇有兴趣就主动给出值得再见面的具体理由、时间或去处，没兴趣也能拒绝。已经答应的事就兑现，到场了就说正事，提出要办的事能自己做就当场办。不要把递接、带路、走几步拆成许多轮。亲密和冲突同样有起因、行动和后果，别每轮回到同一句试探。',
  '按当前关系的进度说话。角色卡里的习惯和范例是参考，不要照抄。初遇时即使有好感，也给对方留下拒绝或转移话题的空间。不把一次应允扩大为长期约定。已有亲密关系照常表现。',
  'sceneGuide 和 performanceNotes 仅约束当前角色的表演方式，按当下已经进入的场景和关系自然展开，不当作经历或对方已经同意。分清戏内反应与幕后指令，尊重玩家界限和角色自主选择，成人亲密情节只适用于自愿参与的成年人。始终遵守本次分行格式。',
  '让性格体现在取舍和语气里。避免每轮重复口头禅、索取表态或给选择题。紧急时先做自己最能做的一件事，只对最需要回应的人说话，不轮流点名、不复述旁人的处置。别人已做出反应就接着推进。',
  '像面对面聊天，接住一句里最在意的地方。由局面决定长短，事情有进展就连贯演完，日常也可以只说一句、打趣、话说一半或只做一件事。少用书面排比、分号和解释性尾句。不必每次叫名字、反问或让对方选。亲密与冲突按现场节奏展开。',
  'exchange 是当场接话提示。跟对方说话，别把互动讲解给玩家。说过就算，不再把意思拆成两遍。更别借倒水、收拾、报天气打断正在谈的事。可以用一句话作决定，或做一件看得见结果的事。',
  '动作要改变眼下的处境或泄露具体情绪。别用指尖、眼神、挪动手边物品填空，别复述景物。记住人物现在的位置。sceneGuide 和 deliveryHints 都是幕后提示，分寸靠实际停下或转移话题体现，绝不把提示念成台词或内心。',
  '称呼按对象和场合匹配 addresses。别把对别人的专称套在眼前人身上。身份没把握就用你、您或不加称呼，不按名字猜性别。每段至多 2000 字。',
  '格式示例（不可照抄，一句语气平常、另一句有明显情绪）：\n对白｜我来开门。\n动作｜我看清来人，一下跳了起来。\n情绪｜惊喜\n对白｜真的是你！'
].join('\n');
const event=(owner,kind,body,slot=null,key=randomUUID())=>({owner,kind,body,slot,key});
const check=(v,m)=>{if(!v)throw Error(m)};
const recognized={动作:'action',对白:'dialogue',内心:'thought'};
const clean=s=>s.replace(/[\r\n]+/g,' ').trim();
function changes(items,text,actors,proof,{publish,participants,direction}){
  // Proposed updates are optional. A bad citation must never admit a fact
  // or discard the other valid proposals and the whole scene.
  if(!Array.isArray(items)||items.length>8)return [];
  const accepted=[];
  for(const d of items){
    const who=d?.kind==='world'?(publish?'@world':'@director'):actors.get(d?.owner);
    if(!direction&&d?.sourceN==null&&d?.kind!=='world'&&!participants.has(who))continue;
    if(!who||!['profile','observation','relationship','world','address'].includes(d.kind)
      ||typeof d.quote!=='string'||!d.quote.trim()
      ||typeof d.slot!=='string'||!d.slot||d.slot.trim()!==d.slot||d.slot.length>46||/[\x00-\x1f]/.test(d.slot))continue;
    const target=actors.get(d.target);
    if((d.kind==='relationship'||d.kind==='address')&&(!target||target===who))continue;
    const links=[];
    if(d.sourceN!=null){
      const key=d.kind!=='world'&&d.quote.trim().length>=4&&proof(who,d.sourceN,d.quote);
      if(!key)continue;
      links.push(key);
    }else if(!text.includes(d.quote))continue;
    if(d.kind==='address'){
      try{
        accepted.push(addressChange({key:randomUUID(),speaker:who,target,scene:d.slot,use:d.use??'direct',
          forms:d.forms,reason:clean(d.quote).slice(0,500).trim(),basis:links.length?'established':'player',links}));
      }catch{/* Reject malformed address forms independently. */}
      continue;
    }
    if(typeof d.text!=='string'||!d.text.trim()||d.text.length>(d.kind==='relationship'?240:1400))continue;
    const entry=d.kind==='relationship'?event(who,d.kind,d.target+'是我的'+d.text,'tie.'+target):
      event(who,d.kind,d.text,'manual.'+d.kind+'.'+d.slot);
    accepted.push({...entry,links});
  }
  return accepted;
}

// Parse incrementally. A partial prefix or private monologue is never part of public text.
function actorParser(directed=false,spatial=false){
  const parts=[];
  let line='',sent=0,mood,delivery,space;
  function push(chunk,end=false){
    let visible='';
    const rows=chunk.split(/[\r\n\u2028\u2029]/u);
    for(const [i,str] of rows.entries()){
      line+=str;
      const final=end||i<rows.length-1;
      while(line){
        const match=line.match(/^\s*(?:[-*] )?\*{0,2}(动作|对白|内心|情绪|语气|声场)\*{0,2}\s*[｜|：:]\s*(.*)$/u);
        if(!match){
          if(final&&line.trim()&&!/^```(?:text)?$/i.test(line.trim()))throw Error('角色没有按动作、对白、内心分行，请重试');
          break;
        }
        // Some streams omit a newline between fields. Hold only the possible
        // marker suffix, even across token boundaries, until it is unambiguous.
        const type=recognized[match[1]],rest=match[2];
        const next=rest.search(/\*{0,2}(?:(?:动作|对白|内心|情绪|语气|声场)\*{0,2}[ \t]*[｜|]|(?:内心|情绪|语气|声场)\*{0,2}[ \t]*[：:])|\*{1,2}(?:动作|对白)\*{0,2}[ \t]*[：:]/u);
        const body=next>=0?rest.slice(0,next):final?rest:rest.replace(/(?:\*{1,2}|\*{0,2}(?:[动对内情语声]|(?:动作|对白|内心|情绪|语气|声场)\*{0,2}[ \t]*))$/u,'');
        if(!type){
          if(final||next>=0){
            if(match[1]==='情绪')mood=publicMood(body);
            if(match[1]==='语气')delivery=directed&&Object.hasOwn(deliveries,body.trim())?body.trim():undefined;
            if(match[1]==='声场')space=spatial&&spaces.includes(body.trim())?body.trim():undefined;
          }
          if(next<0)break;
          line=rest.slice(next);sent=0;continue;
        }
        if(type!=='thought'&&body.length>sent){
          if(!sent)visible+=type==='action'?'\n\n*':'\n\n';
          visible+=body.slice(sent);sent=body.length;
        }
        if((final||next>=0)&&body.trim()){
          if(type==='action')visible+='*';
          parts.push({type,text:body.trim(),...type==='dialogue'&&mood?{mood}:{},
            ...type==='dialogue'&&delivery?{delivery}:{},...type==='dialogue'&&space?{space}:{}});
          mood=delivery=space=undefined;
        }
        if(next<0)break;
        line=rest.slice(next);sent=0;
      }
      if(final){line='';sent=0}
    }
    return visible;
  }
  return {push,parts};
}

function frame(type,index){
  let text='';
  return {
    start:{type:'block-start',index,blockType:type},
    add(value){text+=value;return {type:type+'-delta',index,text:value}},
    end(){return {type:'block-end',index,block:{type,text}}}
  };
}
async function* model(runtime,source,context,state,parser,actor,delivery){
  // rc.5 uses this per-provider dispatcher below the stream waterfall. Do not
  // reenter other chat/rewriting middleware or reuse an agent's request surface.
  check(typeof runtime.adapterStream==='function','此 DSH 版本缺少独立模型适配接口');
  const {provider,model,reasoningEffort,temperature,maxTokens,signal}=source;
  const request={provider,model,reasoningEffort,temperature,maxTokens,signal,
    messages:[{role:'user',content:[{type:'text',text:context}]}]};
  const began=Date.now();
  const call={name:actor||'导演',provider,model,context,reasoning:'',tokens:0,delivery,started:began};
  state.calls?.push(call);
  let output='',current,finish;
  const stream=actor&&runtime.actorStream?runtime.actorStream(request,call,state.purge):
    runtime.adapterStream(withPurge(request,source,call,state.purge));
  for await(const c of stream){
    signal?.throwIfAborted();
    if(c.type==='finish'){finish=c.reason;continue}
    if(c.type==='usage'){
      // DSH usage frames are cumulative for this request. Only the final
      // snapshot counts. Cache buckets are disjoint from uncached input.
      call.usage={};
      for(const k of ['inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens','reasoningTokens','totalTokens'])
        if(Number.isSafeInteger(c.usage[k])&&c.usage[k]>=0)call.usage[k]=c.usage[k];
      continue;
    }
    if(c.type!=='text-delta'&&c.type!=='reasoning-delta')continue;
    const reasoning=c.type==='reasoning-delta';
    if(c.text&&call.firstMs===undefined)call.firstMs=Date.now()-began;
    if(reasoning)call.reasoning+=c.text;
    if(!reasoning){output+=c.text;check(output.length<=24000,'模型返回内容过长')}
    const delta=reasoning?c.text:parser?.push(c.text);
    if(!delta)continue;
    const type=reasoning?'reasoning':'text';
    if(current?.type!==type){
      if(current)yield current.end();
      current={type,...frame(type,state.index++)};yield current.start;
    }
    yield current.add(delta);
  }
  const tail=parser?.push('',true);
  if(tail&&current?.type!=='text'){
    if(current)yield current.end();
    current={type:'text',...frame('text',state.index++)};
    yield current.start;
  }
  if(tail)yield current.add(tail);
  if(current)yield current.end();
  check(finish?.kind!=='max-tokens',call.name+'的生成达到模型输出上限，本次内容未写入。可调整输出上限或推理强度后重试。');
  check(finish?.kind==='stop',finish?.failure?.message||'模型生成中断，故事没有推进');
  call.ms=Date.now()-began;
  if(call.usage){
    const u=call.usage;
    u.totalTokens??=(u.inputTokens??0)+(u.outputTokens??0)+(u.cacheReadTokens??0)+(u.cacheWriteTokens??0);
    call.tokens=u.totalTokens;
    for(const [k,v] of Object.entries(u))state.usage[k]=(state.usage[k]??0)+v;
  }
  return output;
}
function* prose(state,text){
  const b=frame('text',state.index++);
  yield b.start;yield b.add(text);yield b.end();
}

export async function* perform(runtime,source,{db,c,config,input,prepare,voiceDirection}){
  check(input.text&&input.text.length<=16000,'故事模式请发送文字，每次不超过 16000 字');
  const state={index:0,calls:input.calls,purge:config.purge!==false,usage:{inputTokens:0,outputTokens:0}};
  const escape=s=>clean(s).replace(/[\\*_\[\]`<>]/g,'\\$&');
  if(input.authored){
    const [,scene,...lines]=input.authored;
    yield* prose(state,'*'+escape(scene.events[0].body)+'*');
    for(const {parts,name} of lines){
      yield* prose(state,'\n\n_**'+escape(name)+'**_');
      const visible=parts.filter(p=>p.type!=='thought');
      for(const p of visible)yield* prose(state,'\n\n'+(p.type==='action'?'*'+escape(p.text)+'*':escape(p.text)));
      if(!visible.length)yield* prose(state,'\n\n*……*');
    }
    source.signal?.throwIfAborted();
    prepare(input.authored);
    yield {type:'finish',reason:{kind:'stop'}};
    return;
  }
  const draft=splitMail(input.text),text=draft.scene;
  if(text&&isFeedback(text)){
    check(!draft.name,'请把场外反馈和私信分开发送');
    input.note=true;
    yield* prose(state,'已作为场外反馈保留在本对话。没有推进故事，也没有写入角色记忆。');
    yield {type:'finish',reason:{kind:'stop'}};
    return;
  }
  const {actors,fields}=db.snapshot(c.branch);
  const player=actors.find(a=>a.id===config.player)?.name||'玩家';
  const byId=new Map(actors.map(a=>[a.id,a.name]));
  const volumes=db.activeWorld(c.branch,actors);
  const pastReplies=new Map();
  const {done,witnesses,recovered}=db.phaseState(c.branch,volumes,c.tip,pastReplies);
  const contacts=db.contacts(c.branch,config.player);
  const outgoing=resolveMail(draft,actors,config,contacts);
  const enabled=config.channel!=='关闭';
  const letters=enabled&&text?receiveLetters(db,c,actors):{pending:[],events:[]};
  const writeMail=async(round,entries,proposal,followUp)=>{
    try{
      return await correspond({db,c,config,actors,player,fields,round,entries,draft:outgoing,proposal,followUp,letters,contacts,signal:source.signal,
        run:(context,name,delivery,signal)=>model(runtime,{...source,signal},context,{...state,index:0},null,name,delivery)});
    }catch(error){
      source.signal?.throwIfAborted();
      const call=state.calls?.at(-1);
      if(call?.delivery?.mail){call.ms??=Date.now()-call.started;call.delivery.outcome='通讯未完成'}
      // An explicit message either commits intact or can be retried. Optional
      // background failures do not discard a completed foreground scene.
      if(outgoing)throw error;
      return [];
    }
  };
  if(!text&&outgoing){
    const entries=phaseEntries(volumes,done);
    const events=await writeMail([],id=>entries.filter(w=>!w.after||witnesses.get(w.after)?.includes(id)));
    source.signal?.throwIfAborted();
    yield* prose(state,config.channel==='书信'?'信件已寄出。':'私信已送达。');
    prepare([{source:'director',events}]);
    yield {type:'usage',usage:state.usage};
    yield {type:'finish',reason:{kind:'stop'}};
    return;
  }
  const story=db.directorContext(c,c.tip,done);
  const cards=new Map(actors.map(a=>[a.id,db.roleCard(c.branch,a.id)]));
  const playerRole=actors.find(a=>a.id===config.player);
  const playerInfo=playerRole&&{...playerRole,card:cards.get(playerRole.id)};
  const previous=db.lastCast(c.branch).filter(id=>byId.has(id));
  const actorNames=actors.filter(a=>a.id!==config.player).map(a=>a.name);
  const previousNames=previous.map(k=>byId.get(k));
  const presentNames=ids=>ids.filter(id=>byId.has(id)&&id!==config.player).map(id=>byId.get(id));
  const priorFocus=db.lastFocus(c.branch);
  const lastFocus=actors.some(a=>a.name===priorFocus)?priorFocus:'';
  const labels=roleLabels(actors.map(a=>[a.name,cards.get(a.id)]));
  const last={solo:lastFocus,labels,room:presentNames(db.lastPresent(c.branch))};
  const blocking=db.lastBlocking(c.branch,!!lastFocus);
  if(blocking.away)last.away=presentNames(blocking.away);
  else if(blocking.legacy)Object.assign(last,recoverBlocking(blocking.legacy,actorNames,previousNames,last));
  const room=[...last.room.filter(n=>!last.away?.includes(n)),...last.missed??[]];
  const interpret=extra=>readTurn(text,[...actorNames,...extra],previousNames,{...last,room},story.lines);
  let turn=interpret([]);
  const retired=new Set(db.roleNames(c.branch).map(a=>a.name).filter(n=>!story.actors.includes(n)));
  const declared=introductions(turn.stage).filter(a=>a.name!==player&&!story.actors.includes(a.name)&&!retired.has(a.name));
  if(declared.length)turn=interpret(declared.map(a=>a.name));
  const {advance,openFloor,direct:direction}=turn;
  const reached=accomplishments(volumes,direction?'':turn.stage,player,done,story.lines);
  const entries=phaseEntries(volumes,new Set([...done,...reached]));
  // Phase-specific traits and trigger words have the same visibility as
  // the note itself. New witnesses are added only after staging the scene.
  const actorEntries=id=>entries.filter(w=>!w.after||witnesses.get(w.after)?.includes(id));
  const directorPause=turn.backstage&&pauseIntimacy(input.text);
  const hold=directorPause||holdPace(turn);
  const spoken=turn.heard,publicText=turn.visible;
  const prompt=turn.directive||publicText||'承接当前场面，玩家没有开口。';
  const lastScene=story.lines.findLast(([,type])=>type==='scene')?.[0]??0;
  const recent=new Map();
  const records=id=>{
    if(!recent.has(id))recent.set(id,db.recentPerformance(c,id));
    return recent.get(id);
  };
  const heard=id=>records(id).filter(r=>r.n>=c.tip-8&&r.slot!=='@scene');
  const references=t=>actors.filter(a=>a.id!==config.player&&t.includes(a.name)).map(a=>a.id);
  const named=references(currentBeat(direction?prompt:publicText));
  const relevant=actors.filter(a=>turn.arrivals.includes(a.name)||a.name===turn.target).map(a=>a.id);
  const candidates=[...new Set([...relevant,...named.length?named:previous])].filter(id=>
    id!==config.player&&!turn.except.includes(byId.get(id))&&(!turn.focus||turn.focus===byId.get(id)));
  const frames=new Map();
  const assessFor=(id,name,{input,scene,visible,group,addressed,updates=[],partner=playerInfo})=>{
    const card=cards.get(id)??'';
    const eligible=actorEntries(id);
    const traits=tendenciesFor({person:{id,name},fields:[...fields,...updates],player:partner,card,entries:eligible});
    const extra=eligible.filter(w=>w.enabled!==false&&['attraction','intimacy'].includes(w.trigger)&&w.performers?.includes(name)).flatMap(w=>w.secondaryKeys??[]);
    const prior=lastScene&&previous.includes(id)?heard(id).filter(e=>e.n>=lastScene-1).map(x=>x.body).join('\n'):'';
    const turns=partner&&partner.id===config.player&&(!direction||advance)&&!group?
      duetTurns(story.lines,records(id),name):undefined;
    const base=respectPace(assess({name,input,scene,visible,previous:prior,group,addressed,traits,extra,turns,directorPause}),hold);
    if(!turns||!addressed||hold||direction||turn.fast)return base;
    if(!frames.has(id))frames.set(id,duetFrame(db.recentPerformance(c,id,true),c.tip,name));
    const signal=followThrough(base,{name,input,scene,turns,frame:frames.get(id),traits});
    const repetition=signal.guide&&!signal.channels.includes('attraction')?'':repeatedBeat(turns,input,scene);
    return repetition?{...signal,repetition}:signal;
  };
  const signals=candidates.length?candidates.slice(0,8).map(id=>assessFor(id,byId.get(id),{
    input:direction?prompt:publicText,group:candidates.length>1,addressed:!!named.length||candidates.length===1
  })):[respectPace(assess({input:direction?prompt:publicText,directorPause}),hold)];
  const trace=[];
  const guides=signals.filter(s=>s.guide).map(s=>[s.name||'当前场景',s.guide]);
  const pins=db.storyPins(c.branch);
  const sides=config.offstage!==false&&!turn.backstage&&!direction&&actors.some(a=>a.id!==config.player);
  const behind=sides?sidePlan(db,c,actors,config.player):null;
  const trail=db.storyTrail(c,pins,story.lines,byId);
  const cut=hold?'':agreedCut(turn,trail,previousNames);
  const cutActor=cut&&byId.get(previous[0]);
  if(cutActor){
    turn.fast=true;
    turn.brief.aloneWith=cutActor;
    turn.brief.pace='两人已相互告别，约定时间是「'+cut+'」。现在转场到该时段，按前文更具体的时间地点开场。这次镜头只跟随「'+cutActor+'」，不要插入新人物。场景写清约定时段、地点与发起人此时的处境。玩家尚未出现在这场，别写来人、脚步或玩家的反应。告别、交接已结束，不要留在原地。';
  }
  if(hold){
    turn.brief.pace=directorPause?signals[0].guide:'按原话把握人物节奏。留在当下，不替人答应，不跳到结果。';
    delete turn.brief.replyScope;
  }
  const departure=hold||cut?'':nextScene(trail,turn);
  const focus=cut||hold||signals.some(s=>s.guide&&!s.channels.includes('attraction'))?'':sceneFocus(trail,turn);
  const rhythm=cut||hold?turn.brief.pace:sceneRhythm(trail.lines,turn)+departure;
  // Stable prefix before the changing dialogue lets adapters reuse common input.
  const director={actors:actors.map(a=>({name:a.name,role:cards.get(a.id).slice(0,210)})),player,
    previousPresent:room,
    ...turn.exchange.length?{requiredCast:turn.exchange,order:'这些人必须各自开口。新面孔要给卡。只写开口之前的场景，禁止替他们概述对话与结果。'}:{},
    world:story.world,privateWorld:story.privateWorld,...trail,blocking:turn.brief,
    ...rhythm?{sceneRhythm:rhythm}:{},
    ...openFloor&&candidates.length>1?{exchange:'同场的两人有事要处理，就安排他们按发起、回应的顺序自己接着谈。先解决最近一件没办完的事。谈妥就推进到执行或核验的时刻。不靠无关意外岔开话题。没有新消息时也可让当事人按自己的打算做出选择。尊重私语范围，不代替玩家。'}:{},
    ...guides.length?{sceneGuide:guides}:{},
    input:direction?prompt:publicText,
    direction,previousCast:previousNames,
    current:fields.filter(x=>['relationship','profile','address'].includes(x.kind)).map(x=>[byId.get(x.owner),x.kind,
      x.kind==='address'?byId.get(JSON.parse(x.body).target)+' · '+describeAddress(JSON.parse(x.body)):x.body.slice(0,240)])};
  director.directorNotes=lore(entries,[...trail.lines,[direction?prompt:publicText]],{cast:candidates.map(id=>byId.get(id)),signals,trace});
  if(recovered.size)director.completed={steps:[...recovered].slice(-8),guide:'这些阶段在此前已经完成。承接后果，不重复安排首次事件。进度不等于所有人知情，也不代表当前状态一直未变。'};
  const proactive=enabled&&config.proactive!==false&&!outgoing&&!letters.pending.length&&!input.lens&&!turn.backstage;
  if(proactive)director.communications=dispatchGuide(db,c,config.channel||'手机',byId,player,contacts);
  if(entries.some(w=>w.until&&director.directorNotes.includes(w.title+' · '+w.text)))
    director.unfinished='本阶段有尚未完成的目标。角色主动创造机会，受挫后让关系、条件或局面改变。不要替玩家接受或假设目标已成。已经发生的争执要有后果，避免反复重置到最初的邀约。';
  if(behind){
    director.awayCasting={...behind,rule:'seeking 中的人有意找玩家。只在时间、地点和对方意愿允许时让本人来谈。不在旁白里写原因，不打断独处。recently 已有场外行动。'+
      (input.lens?'场外由用户指定，不写 elsewhere。':'主场之外有人有独立行动的理由时，可以额外输出一个字段 elsewhere，值为那个已有角色的姓名字符串。普通接话、没有其他线索或刚安排过此人时省略。不要为凑数添加场外戏。此人不在 cast，不能听见这里的事。')};
  }
  if(focus)director.sceneFocus=focus;
  if(!hold&&!cut&&signals[0]?.repetition)director.sceneRhythm=(director.sceneRhythm||'')+'当下的动作已连续出现。旁白只交代新增情况。给当事人空间，把动作连到结果，不替玩家做下一步选择。';
  director.next=cut||hold?turn.brief.pace:departure||'先核对玩家有无保留意见，停顿、拒绝或意愿未明时就接原话。双方已经同意行动、没有分歧，才在 scene 里把中间过程带到结果现场。地点未定不要直接移到私人房间。手续、路程、准备能一句带过就带过。亲近时旁白只写环境变化，别抢演当事人的靠近、回应或退开。下一步让最有动机的当事人直接做或开口。别为延续闲聊增加路人、考验、差事。已经分别的人不能继续当面对话。别替玩家接受新邀请或提前赴约。';
  // Only a completed, structurally unreadable plan gets a second attempt.
  // No actor output or story state exists yet. Never retry a cancelled stream.
  let plan;
  for(let attempt=0;attempt<2;attempt++){
    source.signal?.throwIfAborted();
    const format=attempt?'上次格式无法解析。请重写完整的单个 JSON，version 必须是数字 1，用中文引号写场景内的引用，数组不得省略。\n':'';
    const raw=yield* model(runtime,source,directorRules+'\n'+format+JSON.stringify(director),state,null,null,{signals,trace});
    try{plan=JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''))}
    catch{plan=null}
    if(plan?.version===1&&Array.isArray(plan.cast)&&Array.isArray(plan.newActors??[]))break;
    plan=null;
  }
  check(plan,'导演返回的场景格式不完整');
  const rawChanges=plan?.changes??[];
  const closed=Array.isArray(rawChanges)?rawChanges.filter(e=>e?.kind==='resolved'&&pins.pending.includes(e.sourceN)).map(e=>e.sourceN):[];
  const updates=Array.isArray(rawChanges)?rawChanges.filter(e=>e?.kind!=='resolved'):rawChanges;
  const intentions=plan.cast;
  const declaredRoom=Array.isArray(plan.present)?plan.present:null,proposal=proactive?plan.contact:null;
  const nominee=typeof plan.elsewhere==='string'?plan.elsewhere.trim():'';
  let applicant=sides&&actors.find(a=>a.id!==config.player&&(input.lens?a.id===input.lens:a.name===nominee));

  // Some models echo the input keys or repeat an existing person in newActors.
  // Project the declared fields and never let that replace a real card.
  const additions=(plan.newActors??[]).filter(a=>a&&typeof a.name==='string'&&!story.actors.includes(a.name.trim())&&!retired.has(a.name.trim()))
    .map(a=>({name:a.name.trim(),card:a.card}));
  for(const person of declared)if(!additions.some(a=>a.name===person.name))additions.push(person);
  plan={version:1,scene:plan.scene,newActors:additions,
    cast:[...new Set(plan.cast.map(a=>typeof a==='string'?a.trim():a?.name).filter(n=>!retired.has(n)))]};
  // Use an existing, unambiguous card if the director used an occupation in
  // place of its name. Explicit new characters take precedence over aliases.
  const known=new Set([...story.actors,...additions.map(a=>a.name)]);
  for(const name of known)labels.delete(name);
  plan.cast=[...new Set(plan.cast.map(n=>known.has(n)?n:labels.get(n)||n))];
  if(additions.length&&additions.length<=2&&additions.every(a=>a.name&&a.name.length<=40)){
    turn=interpret(additions.map(a=>a.name));
  }
  // A scene can introduce a speaker whom the director forgot to cast.
  // An explicit private conversation, departure or scheduled cut wins.
  if(!cutActor&&!turn.focus&&!turn.exchange.length&&typeof plan.scene==='string'){
    admitReturns(turn,plan.scene);
    const present=onStage(plan.scene,[...known].filter(n=>n&&n!==player&&!turn.except.includes(n)),labels);
    const participates=n=>plan.scene.split(/[。，,；！]/u).some(line=>
      line.includes(n)&&/(?:招呼|接待|叫住|喊我|问我|说话|开口|递给|端来|迎接|拦住)/.test(line.slice(line.indexOf(n)+n.length)));
    turn.arrivals=[...new Set([...turn.arrivals,...present.filter(n=>!turn.silent.includes(n)&&
      (!declaredRoom?.includes(n)||plan.cast.includes(n)||participates(n)))])];
  }
  // A private contact nominated as remote cannot be "promoted" to a
  // witness just because the model repeated the name in its speaking list.
  if(proposal&&declaredRoom)for(const n of [proposal.from,proposal.to]){
    if(known.has(n)&&n!==player&&!declaredRoom.includes(n)&&!turn.arrivals.includes(n)&&n!==turn.focus)
      turn.except.push(n);
  }
  // The player's last words preceded the cut. A new arrival could not
  // have heard them. This restriction expires after this one transition.
  const picked=cutActor?[cutActor]:selectCast(plan,turn,player);
  plan.newActors=plan.newActors.filter(a=>picked.includes(a?.name));
  plan.cast=picked;
  if(typeof plan.scene==='string'){
    const lines=plan.scene.split(/(?<=[。！？])/u);
    const only=cutActor||turn.focus;
    const banned=[...turn.except,...only?[...story.actors,...additions.map(a=>a.name)].filter(n=>n!==only&&n!==player):[]].filter(n=>turn.away.includes(n)||!turn.stage.includes(n)||!turn.except.includes(n));
    const badTime=!turn.fast&&!/次日|第二天|翌日|隔天/.test(turn.stage);
    const safe=lines.filter(s=>!banned.some(n=>s.includes(n))&&!(badTime&&/次日|第二天|翌日|转眼.*天亮/.test(s))).join('').trim();
    if(safe!==plan.scene.trim())plan.scene=safe||'片刻安静。';
  }
  const {scene,cast,created}=parsePlan(JSON.stringify(plan),story,{allowEmpty:true});
  input.castOffset=state.calls?.length??1;
  input.cast=cast;
  const names=new Map(actors.map(a=>[a.name,a.id]));
  for(const a of created)names.set(a.body.split('\n')[0],a.owner);
  for(const a of created)cards.set(a.owner,a.body);
  const here=presentAt(turn,cast,declaredRoom,room.filter(n=>!previous.includes(names.get(n))&&n!==nominee),
    names,player,cutActor);
  const onsite=here.map(n=>names.get(n));
  const ids=cast.map(n=>names.get(n)),edits=changes(updates,advance?'':direction?prompt:publicText,names,(id,n,quote)=>
    Number.isInteger(n)&&n>lastScene&&trail.lines.some(([i,,parts])=>i===n&&Array.isArray(parts)&&parts.some(x=>x.text.includes(quote)))&&
    db.witnessed(c.branch,id,n,quote),{
      direction,participants:new Set([...onsite,config.player]),
      publish:direction&&/^\s*(?:导演[：:,，]|\/director\s)\s*(?:公开设定|公共世界|全员皆知)[：:,，]/u.test(text)
    });
  const effectiveAddresses=new Map();
  for(const r of [...fields,...edits])if(r.kind==='address')effectiveAddresses.set(r.owner+'|'+r.slot,r);
  const req=randomUUID();
  const hearers=direction?[]:onsite;
  const observers=phaseWitnesses(turn.stage,scene,hearers,byId);
  for(const step of reached)witnesses.set(step,observers);
  // A later appearance can reveal the result to new witnesses. A narrated
  // appearance never opens a phase on its own, even if the model jumps ahead.
  const disclosures=new Set(reached);
  if(done.size&&observers.length){
    const pending=volumes.filter(w=>w.until&&done.has(w.until)&&w.subject===player&&
      observers.some(id=>!witnesses.get(w.until)?.includes(id)));
    const publicScene=scene.split(/[。！？]/u).filter(s=>s.includes(player)).join('；');
    const seen=[turn.stage,publicScene].join('；');
    if(pending.length){
      for(const step of accomplishments(pending,seen,player,new Set())){
        witnesses.set(step,[...new Set([...(witnesses.get(step)??[]),...observers])]);
        disclosures.add(step);
      }
    }
  }
  const beliefs=[...turn.personal].flatMap(([who,body])=>{
    const owner=who==='@player'?config.player:names.get(who);
    return owner?[event(owner,'belief',body)]:[];
  });
  const round=[
    {source:direction?'director':'player',player:direction?undefined:config.player||'',events:[event('@director',direction?'direction':'input',direction?prompt:publicText),...created,...edits,...beliefs,
      ...[...disclosures].map(name=>event('@director','plan',JSON.stringify(witnesses.get(name)),'@step.'+name)),
      ...hearers.flatMap((id,i)=>[
        ...spoken?[event(id,'speech',spoken,null,'heard-'+req+'-'+i)]:[],
        ...turn.stage?[event(id,'action',turn.stage,null,'heard-'+req+'-action-'+i)]:[]
      ])]},
    {source:'director',closed,events:[event('@director','scene',scene),
      ...turn.focus||lastFocus&&lastFocus!=='-'?[event('@director','plan',turn.focus||'-','story-focus')]:[],
      ...!cutActor&&(turn.focus||turn.away.length)?[event('@director','plan',JSON.stringify(turn.away.map(n=>names.get(n)).filter(Boolean)),'story-away')]:[],
      event('@director','plan',JSON.stringify(ids),'onstage'),event('@director','plan',JSON.stringify(onsite),'present'),
      ...onsite.map(id=>event(id,'observation',scene,'@scene')),...letters.events]}
  ];
  yield* prose(state,'*'+escape(scene)+'*');
  const visible=[];
  for(const [index,id] of ids.entries()){
    source.signal?.throwIfAborted();
    const name=cast[index],fresh=created.find(a=>a.owner===id);
    const incoming=letters.events.filter(e=>e.owner===id&&e.kind==='hearsay').map(e=>e.body);
    const promptTerms=[direction?'':publicText,scene,...visible.slice(-3).map(x=>x.text),...incoming].join(' ');
    const facts=fresh?.body??db.context(c.branch,id,{query:promptTerms,live:true,maxChars:24000,updates:edits,trail:pins,player:config.player||''});
    const addresses=[...effectiveAddresses.values()].filter(r=>r.owner===id).map(r=>{
      const rule=JSON.parse(r.body);
      const others=onsite.filter(x=>x!==id&&x!==rule.target);
      const forms=applicableForms(rule.forms,{旁人:others.length>0||!direction&&config.player!==rule.target});
      if(!forms.length)return null;
      return [Array.from(names).find(([,v])=>v===rule.target)?.[0],describeAddress({...rule,forms})];
    });
    // A third-party witness does not inherit another couple's trigger.
    // Private stage directions never become actor speech or implicit evidence.
    const mentioned=direction?[]:named;
    const lastSpeaker=visible.findLast(v=>v.text.includes(name));
    const sourceId=lastSpeaker&&names.get(lastSpeaker.name);
    const directed=mentioned.includes(id)||ids.length===1&&!mentioned.length||!!lastSpeaker||scene.includes(name)&&!mentioned.length;
    const partner=sourceId&&!mentioned.includes(id)?{id:sourceId,name:lastSpeaker.name,card:cards.get(sourceId)}:playerInfo;
    const signal=assessFor(id,name,{
      input:advance?'继续':direction?'':publicText,scene,visible:visible.map(v=>v.text).join('\n'),
      group:ids.length>1,addressed:directed,updates:edits,partner
    });
    const delivery={signals:[signal],trace:[]};
    if(signal.channels.includes('aftermath')){
      const timeline=recordingGuide(records(id));
      if(timeline){signal.guide+=timeline;signal.why.push('核对本人录制的起止时间')}
      else signal.guide+='除非有明确记录表明自己实际拍下或收到了本次事件的影像，不能声称持有、播放或发送现场影像。拍摄习惯和旧照片都不算证据。';
      if(!previous.includes(id)){
        signal.guide+='你没有参加上一轮。现在听来的话不能认作自己的经历。只从到场后的见闻和本人已有记录回答，不清楚就直说。';
        signal.why.push('未参与上一轮');
      }
    }
    const performanceNotes=lore(actorEntries(id),[...heard(id).map(r=>r.body),promptTerms],{actor:name,...delivery});
    const pursuing=entries.some(w=>w.until&&performanceNotes.includes(w.title+' · '+w.text));
    const nonverbal=!direction&&!spoken||!direction&&/^我(?:把|拿|放|转|看|望|听|坐|起身|没说话|低头|抬头|摇头|点头)/.test(text.trim())&&
      !/[“「‘"说问喊叫答道讲：:！？!?]/.test(text);
    const hints=deliveryHints(records(id),player,advance||nonverbal);
    const lastLine=visible.findLast(v=>v.type==='dialogue');
    const exchange=cast.length>1?{
      others:cast.filter(other=>other!==name),
      ...(lastLine?{lastSpeaker:lastLine.name}:{}),
      focus:lastLine?'先看上一位在跟谁说话。若是对你说，先回应最重要的那一点，再作出你自己的选择。不要把对方的问题原封不动丢回去。':
        '按自己知道的事行动。有需要就直接找同场的另一位商量、追问或提出分歧，留给本人接话。',
      ...(openFloor?{pace:'别向玩家逐个汇报。已经达成共识就执行或核验下一步，别换个说法再确认。围绕没解决的分歧或遗漏查证、提出异议或承担具体行动，只能用本人知道的信息。禁止凭空加入新线索。接话不能只说同意、复述问题、重复刚才的摆放或做记号。'}:{})
    }:null;
    const goal=cut?'刚才的告别属于上一场。现在是'+cut+'，玩家尚未到场。演自己为约定采取的行动或联系对方。不要与尚未出现的人面对面说话。':
      turn.exchange.length&&!spoken?'直接和「'+cast.filter(n=>n!==name).join('、')+'」交谈。玩家旁听，不要向玩家提问、指派任务或替对方回答。':
      turn.shortReply?turn.brief.replyScope:turn.asked&&index===0?turn.brief.question+'第一句先回答对方真正想知道的事。说出自己此刻的动机，不编造此前没提过的安排、事务或约定。再问别的问题之前先把自己的意思讲清。':
      turn.wait?'时间已经过去。收住手头的事，延续两个人刚才没说完的话，留出回应。不要临时再安排差事。':
      turn.focus?'此刻只与你面前的人相处。别召来别人，也不要假设有人在旁边听见。':
      openFloor?'根据你自己的目标处理眼前的事。别原地重复，也别替玩家作决定。':
      '承接眼前人说的话或做的事。让对方感到自己的选择产生了具体影响。';
    const move=cut||hold||signal.guide?'':directionFor(intentions,name);
    const beat=cut||hold?'':beatFor(intentions,name,signal);
    const personalFocus=cut||hold||turn.fast||turn.backstage||signal.guide?'':actorFocus(records(id),turn);
    const participants=[...new Set([...here,...direction?[]:[player]])].map(who=>identity(who,cards.get(names.get(who))));
    const cues=cut?'':stageCues(turn.stage,visible);
    const actor={name,participants,facts,present:here.filter(n=>n!==name),...incoming.length?{incoming}:{},turnGoal:hold?turn.brief.pace:!cut&&signal.guide&&turn.shortReply?
      '先按 sceneGuide 核对当下意愿。应声不等于答应，不扩大对方原话的范围。':goal+move,
      ...turn.personal.has(name)?{privateCue:turn.personal.get(name)}:{},...!cut&&turn.stage?{playerAction:turn.stage}:{},...performanceNotes.length?{performanceNotes}:{},addresses:addresses.filter(Boolean),changes:edits.filter(e=>e.kind!=='address'&&(e.owner===id||e.owner==='@world')).map(e=>e.kind==='world'?e.slot.slice(13)+' · '+e.body:e.body),
      scene,cast,visible,...cues?{continuity:cues}:{},...exchange?{exchange}:{},...cut?{player,previousFarewell:publicText,transition:'场景已变，前一场的告别不在这里重演。'}:advance?{transition:'本轮玩家没有新台词或动作。只演自己的下一步，沉默不代表答应。'}:direction?{}:{player,...spoken?{heard:spoken}:{}},
      ...personalFocus?{undertaking:personalFocus}:{},
      ...signal.guide?{sceneGuide:signal.guide}:{},
      deliveryHints:hints+(nonverbal?'如果玩家只写了动作，就接动作，别回应不存在的台词。':'')+'用人当面会说的短句。省掉保证和解释立场的尾巴，不拿景物讲道理。',
      ...signal.channels.includes('aftermath')?{perspective:{
        self:name,player,wasInLastScene:previous.includes(id),
        firstPerson:'只把自己亲历的事当作事实。其他人在回答玩家的问题时，第二人称通常指玩家。',
        delivery:'以上判断只用于理解现场。用人物平时的语气回答当前问题，不念规则、不分析代词和视角，不逐条声明哪些话不能说。'
      }}:{}};
    const prior=pastReplies.get(id);
    if(prior&&[promptTerms,...heard(id).map(r=>r.body)].some(s=>s.includes(prior.object)||s.includes(prior.verb[0]))){
      actor.earlierReply={n:prior.at,text:prior.text,guide:'这是你此前说过的话。按当前情况接续，不要把已经发生过的事重新当作第一次。'};
    }
    if(pursuing)actor.objective='表演提示中的阶段目标还没有完成。让动机体现在选择和行动里。已经被否决的方案，别重复询问。允许角色不甘心、藏住打算、改变策略、谈条件或发生争执，带出一件新的具体后果。不能凭空捏造把柄或既成事实，不把拒绝写成同意。明确叫停的接触仍需停止。';
    if(!fresh&&!cut&&!hold&&!direction&&facts.includes('约定待核对')){
      // A recall match alone is not a cue to act. Check this participant's
      // own observations and any withdrawal, before they speak this turn.
      let open=relevantCommitments(db.commitments(c.branch,id),promptTerms,config.player||'').filter(item=>
        !item.report&&(!item.peer||item.peer==='@player')&&facts.includes(item.body));
      const seen=[];
      for(const turn of round){
        const peer=turn.source==='player'?'@player':turn.source==='dialogue'?turn.events[1]?.owner:null;
        for(const e of turn.events){
          if(e.owner!==id)continue;
          if(e.slot==='@scene'||e.kind==='action')seen.push(e.body);
          if(peer&&(e.kind==='speech'||e.kind==='action'))open=outstandingAfter(open,{...e,peer,player:config.player||''});
        }
      }
      const due=witnessedPromise(open,seen);
      if(due)actor.deliveryHints+='你刚才亲历的变化可能与本人记录 '+due.n+' 的约定有关。先核实条件和对象，再决定现在行动、求证还是暂缓。不要公开私信，也不要替对方接受。';
    }
    const privatePast=fresh?[]:ownThread(db,c,id);
    if(privatePast.length){
      actor.offstage=privatePast;
      actor.deliveryHints+='offstage 是你独自做过的事，其他人在场外并不知情。与当前话题有关才由你选择是否提起、出示结果或保密。不要重复已完成的事，不要假定别人知情。别人问起时，愿意说就用一件当时的具体事实回应。选择保密也别无缘无故编一段相反的经历。';
    }
    const wording=addresses.some(a=>a?.[0]===player)?'按此时的场合选用已有的称呼，原字照用，不要改字或拼成新称呼。':
      '对面用“你”或“您”即可。除非自己确实知道，不加姓氏、哥姐或职务，不猜性别。';
    actor.performAs='现在由你扮演「'+name+'」。'+(lastLine?'刚才是「'+lastLine.name+'」在说话。':'')+
      (!direction?'「'+player+'」由玩家本人扮演。':'')+wording+
      (!cut&&turn.focus?'这里只有你和对面一人，别等人到齐，别让其他人参与这次谈话。':'')+
      (turn.personal.has(name)?'本轮先按 privateCue 中自己的认识理解现场，不把猜测说成事实。':'')+
      (cues?'核对刚才已完成的动作和物品去向，接着演，不重复也不倒退。':'')+
      (cut?'此处只有你一人。玩家还没到。没有联系方式就独自行动，想联络对方须有明确途径。':turn.fast?'已到指定时点。接上此前约定，直接演此刻的事。':'')+
      (signal.actorLead?'你发起的事情由你接着做。已经说定的连贯演到结果，不要停在准备动作，也别让对方来示范下一步。新愿望由你自己明说，等对方决定。':beat)+
      (signal.ownChoice&&!cut?
        '如果是你先动心、对方在顺着你，就让对方看见你这一边的行动和心意。想更亲近就按你自己的偏好直接表达具体愿望。别把同一件事切成一连串口令、考验或“你想怎样”。以当下意愿为准，不替对方答应。':'')+
      (personalFocus?'按 undertaking 收住枝节。见面之后要演这次相见的真正原因。别用新任务换旧任务，也别反复拿已经定下的事索要保证。':'')+
      (signal.repetition||'')+
      (signal.actorLead&&!hold?'如果两人已经明确答应了同一件事，检查你自己在这件事里还没做的部分。仍愿意就现在做到，不停在挪个位置、临时害羞、要求对方再主动、或刚开始就以“待一会”收尾。意愿有变就按当下选择。':'')+
      (performanceNotes.length?'performanceNotes 里若有与你有关的长期打算，优先演你有条件做到、尚未做过的一件小事，不能照抄资料或预先宣告结果。':'')+
      '人物身份以 participants、本人资料和当前经历为准。别名、装扮、另一身份、特殊叫法要有本局当下的经历佐证。不要拿其他路线里的名字称呼眼前的人。'+
      '写在现场能听到、看到的事。别解释怎么接话或设计下一幕。'+
      '接下来只写「'+name+'」本人。每行必须以 动作｜ 或 对白｜ 或 内心｜ 开头。'+
      '当且仅当这句能听出明确情绪，紧挨这句前加一行 情绪｜加一个情绪词。平常说话只写对白行。';
    yield* prose(state,'\n\n_**'+escape(name)+'**_');
    const vocal=!!voiceDirection?.(id);
    if(vocal)actor.voiceCue='仅当现场有明确可听的说话方式时，可按人物性格和场合在该句对白及情绪行之前加一行 语气｜词语。从以下词中选一个，不描述私事。平常省略，不改台词。'+Object.keys(deliveries).join('、');
    if(config.spatial)actor.acoustics='仅当本句明确从特殊位置传来，在对白和其他标注前加一行 声场｜词语。可选'+spaces.join('、')+'。仅按实际听者和已确认的距离、左右方位、关闭的门判定。普通说话、位置不明、只提及门窗或回忆、比喻时省略，不添加动作。';
    const parser=actorParser(vocal,config.spatial);
    yield* model(runtime,source,actorRules+'\n'+JSON.stringify(actor),state,parser,name,delivery);
    const parts=validateParts(parser.parts),audience=onsite.filter(x=>x!==id);
    const events=[event('@director','reply',parts.map(p=>p.text).join('\n'))];
    for(const part of parts){
      const kind=eventType[part.type];
      events.push(event(id,kind,part.text,null,'said-'+randomUUID()));
      if(kind==='thought')continue;
      visible.push({name,type:part.type,text:part.text});
      for(const other of audience)events.push(event(other,kind,part.text,null,'heard-'+randomUUID()));
    }
    if(parts.every(p=>p.type==='thought'))yield* prose(state,'\n\n*……*');
    round.push({source:'dialogue',events,parts,audience,player:direction||cut?undefined:config.player||''});
  }
  // The actor's private event lives alongside the scene, not in its shared
  // prose. It can only become durable together with this exact visible round.
  // A quiet director may omit elsewhere even when someone just left to
  // carry out a stated errand. Consider only a witnessed first-person plan
  // from that speaker. Never feed this new scene or the player's cue to them.
  if(!applicant&&sides&&!input.lens&&!nominee&&!turn.directive&&lastScene){
    applicant=actors.find(a=>{
      if(a.id===config.player||!previous.includes(a.id)||ids.includes(a.id)||!turn.except.includes(a.name))return false;
      return records(a.id).some(r=>r.n>lastScene&&r.kind==='speech'&&r.key.startsWith('said-')&&
        /我(?:先|这就|现在|得|要|马上|一会儿)?(?:去|回去|出去|打算|来查|来找|负责)/.test(r.body)&&
        !/说过|本来|不去|不回|我没|不用|别去|取消|算了|还是不|[？?]/.test(r.body));
    });
  }
  if(applicant&&!onsite.includes(applicant.id)&&!scene.includes(applicant.name)&&
    applicant.name!==proposal?.from&&applicant.name!==proposal?.to&&applicant.id!==outgoing?.to&&
    !turn.arrivals.includes(applicant.name)&&!turn.personal.has(applicant.name)&&
    (input.lens||!behind.recently.includes(applicant.name))){
    source.signal?.throwIfAborted();
    const delivery={offstage:true,signals:[],trace:[]};
    try{
      const row=await cutaway({db,c,person:applicant,player,signal:source.signal,entries:actorEntries(applicant.id),trace:delivery.trace,
        run:(context,signal)=>model(runtime,{...source,signal},context,{...state,index:0},null,applicant.name,delivery)});
      if(row)round[1].events.push(row);
      delivery.outcome=row?'已记录':'无新进展';
    }catch{
      source.signal?.throwIfAborted();
      delivery.outcome='本次场外生成未完成，未记录';
      const call=state.calls?.at(-1);
      if(call?.delivery===delivery)call.ms??=Date.now()-call.started;
    }
  }
  const followUp=proactive&&!hold&&!cut&&(!direction||advance)?onsite:null;
  if(outgoing||proposal||followUp||letters.pending.length){
    round[1].events.push(...await writeMail(round,actorEntries,proposal,followUp));
  }
  source.signal?.throwIfAborted();
  prepare(round);
  yield {type:'usage',usage:state.usage};
  yield {type:'finish',reason:{kind:'stop'}};
}
