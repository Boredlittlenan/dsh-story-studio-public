import {pattern} from './lexicon.mjs';
const reservedCard=pattern(String.raw`{{reserved}}|不想亲近|不感兴趣|慢热|{{low}}`);
const restrainedCard=pattern(String.raw`{{restraint}}|欲望.{0,5}(?:压抑|压制)|(?:长期|格外|{{feeling}}|感情|越正经越)压抑|压抑.{0,5}(?:欲望|感情)|禁欲已久|久旱`);
const eagerCard=pattern(String.raw`(?:{{drive}}|欲望|欲求).{0,4}(?:旺|强|高涨|强烈|炽热)|{{restless}}|热情奔放`);
const mixedOffer=pattern(String.raw`或者|还是|要不|再去|顺便|然后|过夜|{{proposal}}|房间|卧室|假装|如果|被迫|威胁|除了`);
const otherOffer=pattern(String.raw`睡|过夜|留下|房间|卧室|{{activity}}|{{proposal}}|{{invite}}|脱|还是|或者|要不然`,'u');
const closeReply=pattern(String.raw`(?:亲你|亲我|亲一|吻|{{activity}}|{{proposal}}|{{invite}}|想要你)`);
// Scene cues are computed from the selected version. No dice, global counters
// or added model calls. Only the caller's own records can inform their response.
export const triggers={
  attraction:'心动与试探',intimacy:'亲密互动',tension:'对峙',violence:'肢体冲突',injury:'受伤',aftermath:'停手与善后'
};
export const tendencies={
  '亲密倾向':['跟随设定','欲望强烈','长期压抑','慢热'],
  '冲突倾向':['跟随设定','易怒好斗','冷静克制']
};
const labels={high:'欲望强烈',restrained:'长期压抑',reserved:'慢热'};
const close=/爱人|热恋|伴侣|对象|情侣|夫妻|配偶|丈夫|妻子|老婆|老公|未婚[夫妻]|[男女]朋友|恋人|交往中|恋爱中/;
const warm=/暧昧|暗恋|好感|心仪|爱慕|亲近|亲昵|挚友|亲密|信赖|知己|很要好|关系好|关系很好|交情深|相互喜欢|彼此喜欢/;
const kin=/父亲|母亲|兄长|姐妹|儿子|女儿|姨妈|亲属|亲人|爸爸|妈妈|姑母|表[兄姐弟妹哥]|堂[兄姐弟妹哥]|亲[兄姐弟妹哥]/;
const distant=/分手|分居|离婚|绝交|疏远|害怕|抗拒|厌恶|讨厌|冷战|不喜欢|不再|并非|不是|反感|仇人|敌人|前任|前[男女]友|前[夫妻]|陌生人/;
const unsafeAge=/未满(?:18|十八)|未成年|(?:^|[^\d一二三四五六七八九十])(?:1[0-7]|[1-9]|十[一二三四五六七]?)岁(?!时|那年|起|前|以后|的往事)|小学生|初中生/;
const reset=/次日|第二天|翌日|隔天|(?:过了)?[几数多一二两三四五六七八九十半\d]+个?(?:天|周|月|年)(?:之?后|过去了)|换个话题|回到正题|换个场景|转场|另一边|镜头切到|散场后|过了几天|回到工作|下班后/;
const boundary=new RegExp('(?:^|[。！？；，,\\n]|[：:])\\s*(?='+reset.source+')','gu');
// Scope cues to the latest scene. Keep the full utterance for the story and memory.
export function currentBeat(text){
  let start=0;
  for(const hit of text.matchAll(boundary))start=hit.index+hit[0].length;
  return text.slice(start);
}
const withdrawal=/不情愿|不乐意|我不想(?!走|分开|离开|回去|放手)|不要继续|我不同意|别动我|我不愿|请停|退开|不想要|离我远|停下(?!脚步|车|来等)|停一(?:下|会)|到此为止|先到这|就到这|先这样吧|住手|不要靠近|不要过来|别碰|别再(?:靠|碰|亲|吻|摸|动|继续|逼|抱|往前|这样)|不要了|不愿意|不同意|不舒服|别靠近|别过来|放开|松开我|放手|推开|躲开|拒绝|不想继续|别亲|别吻|不可以|没有同意|不许碰|不要碰|不要亲|不要吻|别这样|害怕|失去意识|醉得|醉倒|昏迷|喊疼|好疼|弄疼|我疼|(?:^|[，。！？、：；“"\s])(?:算了|停|不要|疼|不行|够了|别|别再)(?:$|[，。！？、；…”"\s])/;
const pause=/等一下|等一等|先缓缓|缓一(?:会|缓)|先缓口气|先别继续/;
const slower=/慢(?:一)?点|慢一些|轻(?:一)?点(?!了|一)|别急(?:[，。！？…”\s]|$)|别太快/;
// “我不想要别的就想…” negates the alternative, not the stated wish.
const wish=s=>s.replace(/我不想(?:再)?装(?:作)?(?:镇定|矜持|冷静|乖|正经|淡定|若无其事|无所谓)(?:了)?(?=[，,。！!…？?\s]|$)/gu,'我说实话').replace(/我不想(?:干|做|忙|聊|说|要)?(?:别的|其他的)(?:事)?[，,。 ]*(?:我)?(?:就|只)想/g,'我想');
const stops=s=>withdrawal.test(wish(s)
  .replace(/(?:我不想|别|不要|没有|并未|没)(?:你|就此|这么快)?(?:停下(?:来)?|停止|停|放开我|松开我|放手|退开|躲开|推开)(?!车|电)/g,' ')
  .replace(/我不想(?:去)?(?:看电视|加班|开会|工作|再忙|谈工作|听歌|玩手机|看手机|聊工作)/g,'')
  .replace(/(?:^|[。！？，,；（(\n]|停在|落在|贴着)(?:[我你他她您]的)?(?:裤腰|袖口|衣料|衣角|布料|衣物|衣服)(?:刚刚|刚|才|已|被|给|略|稍微){0,3}退开/g,' ')
  .replace(/好好疼(?:疼|一疼|爱)?(?:你|我|您|她|他)/g,'')
  .replace(/(?:谁也没|并没|没有|没)(?:先|立刻|急着|马上|急于)(?:退开|推开|放开|松开手)/g,'')
  .replace(/(?:多停一会儿?的|停一下(?:车|笔|表)|停下来(?:听|看|读|拍|歇))/g,'')
  .replace(/(?:走到|来到|站在|停在|在)[^，。！？\n]{0,16}(?:面前|门口|旁边|跟前|身边|地方)停下/g,'')
  // Only consume the object action. Another clause can still contain a stop.
  .replace(/(?:门|窗户?|窗子|抽屉)被?(?:轻轻|缓缓|慢慢)?地?推开(?=了?(?:[一半让走进]|通风|透气|之?后|[，,。！？；…）\n]|$))/g,' ')
  .replace(/推开[了的]?(?:那扇|这扇|半扇|一扇|(?:楼梯间|走廊|房间|办公室|通往[东西南北]侧)的|卧室|房|大|车|木|玻璃)?(?:门|窗户|窗子|窗)(?![户子口前旁边内外里台]|后[^，,。！？；…）\n])/g,' ')
  .replace(/放开了?(?:手里|手中)的(?:杯子|水杯|纸杯|茶杯|门把手)(?=[，,。！？；…）\n]|$)/g,' ')
  .replace(/(?:雨声|风声|铃声|音乐)(?:渐渐|慢慢|终于|忽然|突然)?地?停下(?:来)?了?(?=[，,。！？；…）\n]|$)/g,' ')
  .replace(/我不想(?:这么快|那么快|现在|马上|立刻)?(?:回公司|回家|离开|分开|走了)/g,'')
  .replace(/(?:没有|并未|没|不想)(?:再|要|想)?(?:躲开|退开|推开|拒绝|放开|放手|不舒服)/g,'')
  .replace(/(?:疼、)?(?:不舒服|害怕|不愿意)(?:、要停)?(?:的话)?(?:就|[，,]直接)(?:说|告诉我|开口)/g,''));
const explicit=pattern(String.raw`亲吻|(?<![父母双近远至乡相探定成和省宗嫡表姻血亲])亲(?:着(?:我|你|他|她|也|不|吧|呢)|到(?:我|你|他|她|嘴|脸|喘)|回去|一阵)|继续亲(?!人|友|属|戚)|吻得|吻着|吻回去|接吻|回吻|吻住|吻我|吻了|{{kiss}}|亲了|亲我|亲上|亲一下|缠绵|{{invite}}|{{direct}}|(?<!(?:父子|母子|母女|父女|家人|亲人|手足)(?:关系|之间)?(?:很|非常|十分)?)亲密(?!的?(?:父子|母子|母女|父女|家人|亲人|手足)|度|关系|无间|的朋友|的同事|称呼|倾向|好友)|调情|{{overture}}|投怀送抱|想要你|成人场景`);
const tenderness=/牵(?:住|起|着|了)?.{0,5}手(?!册|机|表|套|续|提袋|电|工|杖|术)|十指相扣|依偎|相拥|抱(?:住|紧|一下|着我|抱我|一抱)|拥抱|搂住|抚摸|摸了摸.{0,3}脸|贴在.{0,4}耳边|揽入怀|贴近|挽住|靠在.{0,3}肩|心跳加快|我喜欢你|我爱你|心动|暧昧|表白|调笑|脸红|想你了|撒娇/;
const gentle=/凑近|靠近|挨近|走近|挨着|挪近|坐在.{0,3}身边|轻声|耳边|对视|目光交汇|目光相接|四目相对|凝望|互相看|舍不得|不想分开|陪陪我|再待一会|拉住.{0,4}手/;
const privacy=/独处|只(?:剩下?|有)(?:我们|咱们|你我|我和|两人|他俩|她俩|他们|她们|[^，。\n]{0,10}两个人)|二人世界|四下无人|单独相处|没有旁人|单独待|约会|烛光晚餐/;
const routine=/领表|排队|工牌|取号|交材料|开会|排班|签收|收银|下单|核对|工作汇报|交接|同事们|众人面前|围观|办公大厅|人来人往|车厢拥挤|挤地铁|看屏幕/;
const answer=/^(?:(?:嗯+|好(?:的|啊|吧)?|可以|愿意|我也(?:是|想)|继续)(?:$|[，。！？…\s])|再靠近一点|没有松手|点(?:了点)?头|我点(?:了点)?头|我回应|回应(?:了)?|我没有躲|我回抱|我也抱紧|我也靠近)/;
const attack=/扇了?.{0,4}(?:巴掌|耳光)|甩了?.{0,4}耳光|打了?.{0,4}(?:一拳|巴掌|耳光|一棍|一顿)|揍了|挥拳|一拳(?:打|砸|挥|揍|落)|拳头(?:落|砸)|踢了?.{0,3}一脚|踹(?:了|向|倒|开)|扭打|动手打|打起来|打了起来|打架|拳打脚踢|一巴掌|用力推|打向|砸在.{0,4}身上|抓住.{0,3}衣领|冲上来打|暴力袭击|被袭击|挥刀|砍伤|打倒|枪战|掐脖子|推搡|踹了一脚|扑上去|殴打|掐住|推倒|砸向|袭击|刺伤|捅伤|打伤|中枪|拔刀砍|开枪|枪响|枪声响|搏斗|斗殴|暴打|被打倒|被打了|暴力冲突/;
const danger=/扬言|吼着要打|抡起|围堵|威胁|对峙|堵住.{0,4}(?:路|门)|拦住.{0,4}去路|拔刀|持刀|亮出.{0,4}刀|举枪|瞄准|举起.{0,3}拳|挥起.{0,3}拳|扬起.{0,3}巴掌|扬手要打|要揍|要打人|动手试试|剑拔弩张|杀气|恐吓|打死你|别逼我|砸桌|拍案而起|摔杯|推了一把|逼到墙角/;
const temper=/挑衅|辱骂|破口大骂|吵架|争吵|激烈争执|暴怒|怒吼|吼道|骂了|骂我|骂你|攥紧拳|握紧拳|气急败坏|恼羞成怒/;
const hurt=/捂着伤处|一瘸一拐|摔断|砍伤|中刀|受(?:了|重)?伤|伤口|流了?血|出血|见血|鲜血|血迹|血流|渗血|血染|血从|(?:嘴角|唇边|额头|鼻子|手背).{0,4}(?:沾|带|有)着?血|淤青|瘀青|骨折|扭伤|擦伤|划伤|摔伤|刺伤|捅伤|打伤|枪伤|中枪|倒地不起|昏迷|疼得|痛得|摔破/;
const peace=/停手|住手|别打了|停止攻击|被拉开|放下.{0,4}(?:刀|枪|武器|拳头)|劝开|收起.{0,3}(?:刀|枪)|停战|冷静下来|制止|拉开.{0,4}(?:两人|双方)|化解|和解|脱离危险|包扎|止血|叫.{0,3}救护车|送医|报警|救援|脱险|不再动手|不打了/;
const intervention=/(?:别再|不许|不要)打(?:人|他|她|我|了|[！!，。\s]|$)|(?:别|不要)动手|双方.{0,5}分开/;
const removal=/喊停|被.{0,6}带(?:走|离)|(?:保安|民警|警察).{0,12}带(?:去|到|走|离)/;
const review=/目击|作证|调.{0,4}监控|笔录|登记|当事人|谁.{0,6}看见|刚才.{0,6}发生|讲一下经过|还原经过/;
const account=/回忆|复述|回放|刚才那一拳|刚才那人|刚刚那人|刚才.{0,10}(?:打了|动手|挥拳|一拳)/;
const investigation=/找当事人登记|就.{0,8}(?:冲突|打人|伤情).{0,8}(?:笔录|登记)|核对案发经过/;
const recordStart=/(?:开始|开启|打开|按下|按开|启动|点击).{0,5}(?:录像|摄像|录音|录制)|(?:录像|录音|录制)键.{0,3}按下/;
const recordEnd=/(?:按停|结束|关掉|关闭|停止|暂停).{0,5}(?:录像|摄像|录音|录制)/;

// Use only this witness's effective, ordered memories. A habit in a character
// card, someone else's claim, or a later statement cannot start a recording.
export function recordingGuide(rows){
  const own=r=>r.kind==='action'&&r.key.startsWith('said-');
  const start=rows.findLast(r=>own(r)&&recordStart.test(r.body)&&!/(?:还没|没有|没来得及|未能|准备|打算|想要|并未|尚未|没按)/.test(r.body));
  if(!start)return '';
  const end=rows.find(r=>(r.n>start.n||r.n===start.n&&r.pos>start.pos)&&own(r)&&recordEnd.test(r.body));
  const earlier=rows.filter(r=>r.n<start.n&&['action','speech'].includes(r.kind)&&attack.test(substance(r.body))).at(-1);
  const quote=r=>'['+r.n+'] 「'+r.body.slice(0,180)+'」';
  return '核对自己这次录制的时序，序号越小越早。'+(earlier?'录制前的现场信息'+quote(earlier)+'。':'')+
    '我开始录制的动作'+quote(start)+'。'+(end?'我停止录制的动作'+quote(end)+'。':'')+
    '我没有用这段录制留下开始前的画面或声音。亲眼见到和设备录到分别陈述，不能把先前的事说成有这段影音作证。没有核实的具体画面留空。';
}
const renewed=/(?:突然|此时|这时|当场|正在|又|再度|再次|重新|继续).{0,8}(?:挥拳|动手|扭打|打了|一拳|打向|踢了|踹|扑上|推搡|殴打|袭击|开枪)/;
const negatedEvent=pattern(String.raw`(?:没有|并不|没敢|没|不会|不想|不许|别|不要|禁止|避免|并非|未曾|不曾|不敢).{0,3}(?:打架|打人|动手|挥拳|出拳|受到?伤|流血|出血|亲吻|接吻|亲密|{{invite}}|拥抱|牵手|威胁|靠近|开枪|拔刀)`,'g');
const substance=s=>s.normalize('NFKC').split(/[，。！？,!?；;\n]/).filter(part=>
  !/假如|假设|如果|要是|比如|梦见|做梦|剧本里|电影里|剧情里|电视剧|小说里|电脑游戏|开玩笑|比方说|开个玩笑|打游戏|口头禅|据说|讲个故事|并没有|并未|从未|没有发生|小说中|电影中|噩梦里|梦里|假装/.test(part)
).join('，').replace(negatedEvent,'');
function preference(card,defaults){
  if(reservedCard.test(card))return '慢热';
  if(restrainedCard.test(card))return '长期压抑';
  if(eagerCard.test(card))return '欲望强烈';
  return labels[defaults]||'自然';
}
export function tendenciesFor({person,fields,player,card='',entries=[]}){
  const owned=fields.filter(f=>f.owner===person.id);
  const override=key=>owned.findLast(f=>f.slot==='manual.profile.'+key)?.body;
  const profiles=owned.filter(f=>f.kind==='profile'&&!Object.keys(tendencies).some(k=>f.slot==='manual.profile.'+k)).map(x=>x.body);
  const rules=entries.find(w=>w.enabled!==false&&w.temperament&&w.performers?.includes(person.name));
  const set=(key,fallback)=>tendencies[key].slice(1).includes(override(key))?override(key):fallback;
  const evidence=[...profiles,card].join(' ');
  const relation=player&&owned.findLast(f=>f.kind==='relationship'&&f.slot==='tie.'+player.id)?.body||'';
  const bond=relation.replace((player?.name||'')+'是我的','');
  const crush=player&&['暗恋','喜欢','心仪','爱慕','倾心于','对'].some(t=>evidence.includes(t+player.name+(t==='对'?'有好感':'')));
  const affinity=kin.test(bond)||distant.test(bond)?-1:close.test(bond)?2:warm.test(bond)||crush?1:0;
  const mood=preference(profiles.join(' '));
  const desire=set('亲密倾向',mood==='自然'?preference(card,rules?.temperament):mood);
  const conflict=set('冲突倾向',/好斗|易怒|暴躁|一点就炸|冲动易怒|脾气火爆/.test(evidence)?'易怒好斗':/冷静|不爱动手|厌恶暴力|温和克制/.test(evidence)?'冷静克制':'自然');
  const adult=/(?:^|[^\d])(?:1[89]|[2-9]\d|1\d\d|十[八九]|[二三四五六七八九]十[一二三四五六七八九]?)[多余]?岁(?!时|那年|起|前)|已成年|成年人/;
  return {desire,conflict,affinity,bond,minor:unsafeAge.test(evidence)||unsafeAge.test(player?.card??''),
    adults:adult.test(evidence)&&adult.test(player?.card??'')};
}

// Use the director timeline for turn boundaries and cast only. All content
// below comes from the actor's effective records, including edits and erasures.
export function duetTurns(lines,rows,name){
  const out=[];
  let end=lines.length;
  while(end&&out.length<4){
    const start=lines.slice(0,end).findLastIndex(([,type])=>type==='scene');
    if(start<0||end!==start+2||lines[start+1][1]!==name)break;
    const n=lines[start][0],scene=rows.find(r=>r.n===n&&r.slot==='@scene');
    if(!scene)break;
    const seen=rows.filter(r=>r.n===n-1&&r.key.startsWith('heard-'));
    const action=seen.find(r=>r.kind==='action')?.body;
    const input=[action?'（'+action+'）':'',seen.find(r=>r.kind==='speech')?.body].filter(Boolean).join(' ');
    const mine=rows.filter(r=>r.n===lines[start+1][0]&&r.key.startsWith('said-'));
    const parts=kind=>mine.filter(r=>r.kind===kind).map(r=>r.body).join('\n');
    out.unshift({input,scene:scene.body,speech:parts('speech'),action:parts('action')});
    if(reset.test(input)||reset.test(scene.body))break;
    end=lines[start-1]?.[1]==='input'?start-1:start;
  }
  return out;
}

const habits=[
  ['指尖小动作',/指尖|指腹|手指|指节|拇指/],['低头抬眼',/低头|抬眼|垂眼|垂眸|抬眸|目光|视线|瞥了/],
  ['笑或挑眉',/笑|勾.{0,3}嘴角|挑眉/],['碰头发',/发尾|发丝|头发|发髻/],
  ['移弄物件',/推了?推|往.{0,7}[推挪移]|挪了挪|摆正|放回|转了转|按平/],
  ['凑近耳边',/凑近|耳边|耳畔|贴近/],['停顿',/悬在|停了|顿了|停在|一顿/]
];
let segmenter;
function repeatedWords(rows){
  if(rows.length<2)return [];
  segmenter??=new Intl.Segmenter('zh',{granularity:'word'});
  const words=n=>new Set(rows.filter(r=>r.n===n).flatMap(row=>Array.from(segmenter.segment(row.body.slice(0,240)))
    .filter(t=>t.isWordLike&&t.segment.length>1&&!/^(?:自己|一点|一下|起来|没有|过去|出来|刚才|回来|你们|我们|还是|这个|那个|一直|有点|然后|一会儿|这样|时候|已经|什么|一边|那边|可以|怎么|这么|这么说)$/.test(t.segment))
    .map(t=>t.segment)));
  const turns=[...new Set(rows.map(r=>r.n))];
  if(turns.length<2)return [];
  const before=words(turns.at(-2));
  return [...words(turns.at(-1))].filter(w=>before.has(w)).sort((a,b)=>b.length-a.length).slice(0,3);
}
export function holdPace(turn){
  const now=turn.visible;
  return slower.test(now)||/先这样|就这么|再待一会|别跳|慢慢来|[没未]有?(?:说好|答应|同意|想好|说完)|尽量|说不准|来不成|去不成|不一定|不急着|别急|暂时不|不确定|还得想|(?:别|不要)(?:先|急着)?走/.test(now);
}
export function respectPace(signal,hold){
  if(!hold||signal.reaction||!signal.channels.includes('attraction'))return signal;
  // Keep the matched lore. A preference never overrules what was just said.
  return {...signal,guide:'先回应对方刚才的原话。分清挽留、迟疑和希望放慢。只接对方已经明确选择的部分，留在此刻，不催答或自行升级。'};
}
export function sceneRhythm(lines,turn){
  const settings=lines.filter(([,kind,body])=>kind==='scene'&&typeof body==='string').slice(-2)
    .map(([n,,body])=>({n,body}));
  const words=repeatedWords(settings);
  const notes=words.length?['前两幕旁白已经反复写到「'+words.join('、')+'」。这次只交代真正变化的一点，不复述陈设、位置或同一种天气。']:[];
  if(turn&&!turn.backstage&&!turn.openFloor&&!turn.fast&&!turn.asked){
    if(holdPace(turn))
      notes.push('先接住当下的限制或想停留的意思。保留过程，不抢着转场或升级。');
    else if(turn.wait||/等(?:到|这班|下一班|他来|她来|开场|出发|开始)/.test(turn.heard))
      notes.push('核对双方是否已经选定要等的事。若只剩等待且无分歧、没有人在交谈，略过空档，直接写等候的事有了什么结果。不代替玩家决定后面的行动。');
    else if(turn.stage)
      notes.push('分清打算做、正在做、没能做和做完了。只有确实完成的事才接它的结果。核对物品归属和所在地点。');
    else if(turn.shortReply||/^(?:行|嗯|那好|好[啊呀的]?|可以|没问题|知道了|说定了)[，,。…！!\s]/.test(turn.heard))
      notes.push('先分清应声、答应哪一件和保留意见。已经解决的事就收尾，直接让有关的人行动，别再拆成核对、提醒和跑腿。');
  }
  return notes.join('');
}
export function deliveryHints(rows,player='',quiet=false){
  const own=rows.filter(r=>r.key.startsWith('said-')&&['action','speech'].includes(r.kind));
  const turns=[...new Set(own.map(r=>r.n))].slice(-3);
  if(!turns.length)return '';
  const last=own.filter(r=>turns.includes(r.n));
  const actions=last.filter(r=>r.kind==='action'),lines=last.filter(r=>r.kind==='speech');
  const count=(list,re)=>new Set(list.filter(r=>re.test(r.body)).map(r=>r.n)).size;
  const recent=actions.filter(r=>r.n===turns.at(-1));
  const repeated=habits.filter(([,re])=>count(actions,re)>1||count(recent,re)).map(([label])=>label);
  const hints=[];
  const props=repeatedWords(actions),phrases=repeatedWords(lines);
  const request=/(?:记得|务必|别忘|你去|你先|你再|你把|给我|拿来|过来|麻烦你|快点)/;
  if(count(lines,request)>1&&lines.some(r=>r.n===turns.at(-1)&&request.test(r.body)))
    hints.push('已经反复提要求。若对方回应过，把剩下的琐事自己做完，说出这次见面想实现的事。别再追加小条件。');
  const kiss=/亲吻|吻(?:上|了|住|着|在|到)|嘴唇|唇(?:角|边|上|贴)|亲(?:了|在|上去)/;
  if(count(actions,kiss)>1&&count(recent,kiss))
    hints.push('刚才连续写过嘴唇或亲吻。愿意继续时把同一动作连起来写到结果，别反复分开再问一次。让对方知道你此刻具体想要什么，有新意愿自己提出，留给对方选择。');
  if(props.length)hints.push('连续两次动作都写到「'+props.join('、')+'」。别再碰同一件东西或重复相同的动作。可以直接接一句对白。');
  if(phrases.length)hints.push('上一轮已接连说到「'+phrases.join('、')+'」，省掉复述和确认，接结果或说清心意。');
  if(repeated.length)hints.push('刚用过的动作有'+repeated.join('、')+'，这次省掉。');
  if(player&&lines.some(r=>r.n===turns.at(-1)&&r.body.includes(player)))hints.push('刚喊过对方全名，接话省掉称呼。');
  if(count(lines,/[？?]|[吗呢吧]$/)>1)hints.push('已经接连发问，换成自己的一句实话或直接做事。');
  if(count(lines,/不催|不急|听你的|你来定|你决定|等你|不逼|没关系|不用急/))hints.push('前面已经安抚过了，省去表态和保证。');
  if(!props.length&&recent.length)hints.push('已经做完「'+recent.at(-1).body.slice(-55)+'」，从结果往下接。');
  const lastSaid=lines.findLast(r=>r.n===turns.at(-1));
  if(lastSaid)hints.push('上句「'+lastSaid.body.slice(-52)+'」已经说过，要接下文，不重新解释或换个说法再讲。');
  if(recent.length>1)hints.push('上轮动作较多。这次直接开口，手边物件留在原处，除非真有事要做。');
  if(quiet&&recent.length&&lines.length&&count(lines,/[？?]/))hints.push('没得到回答就换个话头，不默认对方已经答应。');
  if(quiet&&lines.some(r=>r.n===turns.at(-1)&&/[？?]|[吗呢]。?$/.test(r.body)))hints.push('刚问完一句。这轮用陈述句或安静行动收尾，不揣测对方为什么没接话，不再提问。');
  return hints.join('');
}

const interruption=/有(?:人|客人|同事).{0,5}(?:进来|过来|敲门|回来)|第三个人|旁人(?:在|走)|人群|旁边有人|闯入|门铃响|走出房间|各自回家|离开了房间|打断了|家人回来|上班时间|办理业务/;
const decline=/摇(?:了摇|了下|了)?头|改天吧|下次吧|不太想|还是算了|先别|今[天晚]不(?!(?:想|要)?(?:去)?(?:忙|工作|加班|回公司|看电视)|用加班|许嫌我)|(?:今晚|今天|现在)?(?:就|只想)(?:听歌|聊聊|看电影|到这|休息|睡觉|听听歌)|我要回(?:去|家)/;
const invitation=pattern(String.raw`(?:想|能|可以|让我|要不要|过来|给我|来)[^，。！？\n]{0,8}(?:亲[你您我一口亲]|吻|抱[你您我一抱]|搂|{{proposal}}|{{activity}}|睡一起|睡我|睡你|{{invite}}|过夜|留宿|留下来|留你|靠[你您在近]|贴着|牵.{0,3}手)|(?:亲[你您我一]|吻你|抱抱|抱一下|{{proposal}}|睡一起|{{invite}}|过夜|{{activity}}).{0,6}(?:吗|好不好|行不行|[？?])|想要你|跟我睡|陪我睡|一起睡|去(?:我|你)?(?:卧室|房间)|今晚.{0,7}(?:别走|别回|留下|住这)|留下来.{0,5}(?:吧|吗|好不好)`);
const feelings=/对我.{0,9}(?:意思|感觉|好感|动心)|心里.{0,8}有我|喜不喜欢我|喜欢我吗|我喜欢你|我喜欢您|我对你.{0,5}(?:动心|有意思|有好感)|想多跟[你您]待|想和[你您]多待/;
const closer=/(?:想|能|可以|要不要|要不|下次).{0,10}(?:坐过去|坐近|靠过去|挨着[你您我]|靠一会|靠一下|坐[你您我]旁边)|(?:肩膀|你肩上|您肩上).{0,3}靠一|(?:陪我|跟我|一起|咱们|要不).{0,5}(?:进|回|上)(?:我[的家]?|你[的家]?)?(?:房间|卧室|床)|(?:让我|想)抱着[你您]|想(?:让[你您]|被[你您])抱(?:住|一会|抱|一下)/;
const yes=/^[\s“「"]*(?:好(?:啊|呀|的|哇)?|嗯+|(?:当然)?可以(?:啊|呀)?|行(?:啊|呀)?|我?愿意|我也(?:想|是)|我?点(?:了点|了)?头)(?:[，,、 ](?:我也愿意|我愿意|我也想|好啊|可以|来吧))?[。！!…」”"\s]*$/;
// A reply can wrap a short affirmative in movement. Do not erase a
// qualification, a different question or a change of subject in the process.
const responseGesture=/^(?:我)?(?:轻轻|笑着|微微|用力|慢慢)?(?:点(?:了点|了下|了)?头|应(?:了)?一声|笑了笑|看着[你他她]|伸出手|靠近了些|靠近你|(?:(?:往|朝|向)[他她你](?:那边|身边|旁边)?)?(?:挪了挪|挪过去|挪近了些|侧过脸|转过脸|靠过去|凑近)|把(?:手臂|胳膊|肩膀)让出来)[。…]*$/u;
const notAnOffer=pattern(String.raw`(?:没|未|不|别|从未|并非|并没有|没有)(?:有|再|说过?|打算|真的|要|敢|是|曾|觉得|愿意|那么|这么){0,3}(?:想|让|亲|吻|抱|搂|靠近|邀请)(?=[^，,。！？\n]{0,8}(?:亲|吻|抱|搂|靠|一起睡|留宿|{{proposal}}|我|你|您))|(?:谁|哪有|怎么会|什么时候|难道|以为|假如|如果|要是|假装|听说|比如|转述|开玩笑|[他她你您]说)[^，,。；！？\n]{0,18}(?:想|要|亲|吻|抱|搂)|当我没说|别当真|我改主意了`);
function confirms(text,proposal=''){
  if(notAnOffer.test(wish(proposal)))return false;
  if(stops(text)||decline.test(text)||pause.test(text)||/但是|不过|只是|勉强|只限|可别|先别|暂时|别误会|反悔|拒绝|[?？]/.test(text))return false;
  // A visible gesture can accompany a spoken answer in either order.
  const answer=s=>yes.test(s.trim().replace(/[，,](?:你)?(?:靠过来吧|过来吧|来吧)[。！!…]*$/u,'').replace(/^嗯+[，,…。\s]+(?=好|行|可以|我也|我愿意)/u,''));
  if(answer(text))return true;
  // An explicit answer about one action cannot confirm a different proposal.
  const stage=text.match(/[（(]([^（）()]+)[）)]/gu);
  const directReply=(stage?.length===1?text.replace(stage[0],'').trim():text.trim()).replace(/[，,。](?:我)?(?:有点|很|也有点)?期待[。！… ]*$/u,'');
  // Accept a named action only when it matches the single current offer.
  const verbal=directReply.replace(/[，,](?:我)?(?:把头往你那边侧了侧|朝你侧过脸|侧过脸)(?:[，,](?:我)?(?:心里)?(?:挺|很)?喜欢的?)?[。…！!]*$/u,'');
  const reply=verbal.match(/^(?:(?:嗯+|好[啊呀]?|行[啊呀]?|可以)[，,。…\s]*)?(?:你来|你|那就)?(抱|亲|吻)(?:我|一下|一会儿?)?吧[。…！!]*$/u);
  const request=proposal.split(/[。！]/u).filter(Boolean).at(-1)??'';
  const ask=request.replace(/^(?:(?!不|别|没|如果|听说|假如|他说|她说|你说)\p{Script=Han}{1,5}[，,])?(?:我)?(?:还)?(?:想|可以)(?:再)?(?=(?:亲|吻|抱)(?:一(?:下|口))?你)/u,'我想').replace(/[，,](?:好不好|行不行|可以吗)[？?]*$/u,'吗').match(/^(?:我)?(?:想|让我|能不能|可以|想要|能|可以让我)(?:再)?(抱|亲|吻)(?:抱|亲|你|一下|一会儿?|一口){0,2}(?:好吗|行吗|吗|吧)?[？?]*$/u);
  if(reply&&ask&&reply[1]===ask[1]&&!mixedOffer.test(proposal)&&
    !/不|没|别|未|拒绝|迟疑|转身|躲|退|被迫|假装|玩笑|反话|走开|敷衍|犹豫/.test(text))return true;
  if(/(?:想|可以|能|让).{0,6}(?:吻你|亲你|吻一下|亲一下)/u.test(proposal)&&
    !otherOffer.test(proposal)&&
    /^(?:(?:嗯+|好啊?|来吧|抱着呢)[，。…\s]*)?(?:想(?:亲|吻)(?:我的话|的话)?[，。…\s]*(?:就)?来吧?|(?:那就|你可以|过来)?(?:亲|吻)(?:我|一下)(?:吧|啊)?)[。！…\s]*$/u.test(directReply)&&
    !/推开|躲|犹豫|退|避开|转身|玩笑|拒|摇头|不想|敷衍|假装|不愿|别|走开|被迫|勉强|威胁|演戏|赌气|不情愿|说反话/u.test(text))return true;
  if(stage?.length===1&&answer(text.replace(stage[0],''))){
    const gestures=stage[0].slice(1,-1).split(/[，,；;]/u);
    if(gestures.every(g=>responseGesture.test(g.trim())))return true;
  }
  const quoted=[...text.matchAll(/[“「"]([^”」"\n]+)[”」"]/g)];
  if(quoted.length!==1)return false;
  const words=quoted[0][1].trim().replace(/[，,](?:我)?(?:不急着走|不赶时间|你过来吧|过来吧|来吧|就这样挺好|我也是|我也愿意)[。！!…]*$/,'');
  const action=text.replace(quoted[0][0],'').trim();
  return answer(words)&&!/(?:不|没|别|躲|退|推开|离开|拒|迟疑|犹豫|玩笑|敷衍|冷笑|摇头|听错|答非所问|转移|假装|说完又|但|改口|岔开|转身|走了|走开|避开|只限|只想|勉强)/.test(action)&&
    /^(?:[（(]?我(?:笑|点|挪|坐|看|往|把|伸|让|拍|顺|侧|转过|牵|低|抬|轻声|小声|说|答|应|放松|松开手指|照[他她你您]说|按[他她你您]说)|[（(]?(?:点头|点了点头|笑着|挪开)|$)/.test(action);
}
const couple=/(?:我[和跟与]@|@[和跟与]我)(?:已经|已|现在|早就|刚刚|刚|正在|在|正式|是|成了|确定了|的关系是|一对){0,4}(?:正式交往|交往(?:中|了|[一二两三四五六七八九十半\d])|恋爱中|谈恋爱|恋人|伴侣|夫妻|情侣|结婚|恋爱关系)/;
function together(s,name){
  return !!name&&substance(s).replace(/(?:都是|均是|都已是|都是已)?成年人，(?=已|交往|结婚|是[一对]*[恋情夫伴])/gu,'').split('，').some(line=>line.includes(name)&&couple.test(line.replaceAll('@','').replaceAll(name,'@'))&&
    !distant.test(line)&&!/没|不|想|希望|听说|以为|曾经|曾是|当年|过去|之前|玩笑|吗/.test(line));
}

// An invitation, an answer about a single act and a mutual exchange are
// different signals. Never infer an answer from silence or the narrator.
const qualified=/不|未|无意|没有|没|别|不要|休想|绝非|拒绝|想象|只想|假装|先这样|就这么|就这样|勉强|犹豫|算了|睡着|[?？]/;
const pausedByWords=s=>qualified.test(s.replace(/没(?:有)?(?:问什么|躲开|说话|出声|再问)/g,''))||slower.test(s)||pause.test(s)||stops(s);
const indirectReply=/(?:并未|没有|没|不)拒绝(?:回抱|回吻|回握|抱紧|搂住|亲回去|吻回去|拥抱)/;
const negativeContact=s=>/(?:不(?:会|想|愿意?|打算|能|要|肯|再)?|拒绝|没有|没|未曾|并未)(?:再|继续|主动|去)?(?:回抱|回吻|回握|抱紧|搂住|亲回去|吻回去|拥抱)/.test(s.replace(new RegExp(indirectReply,'g'),''));
function closeExchange(past,input){
  const last=past.at(-1);
  if(!last||/[?？]|要不要|好不好|行不行|能不能/.test(last.speech))return false;
  const action=substance(last.action||'');
  if(!/靠在你|依偎|脸贴|贴在你|搂住|环着|环住|揽住|抱住|抱紧|挨着你|十指相扣|吻/.test(action)||negativeContact(action))return false;
  return /(?:我也|我把|回|轻轻|伸手|也)(?:抱|搂|揽|握紧|靠近|吻)|回握|让她靠|让他靠|任[她他]靠|往.{0,5}怀里|手覆在|这样.{0,3}(?:舒服|踏实)|我喜欢这样/.test(substance(input))&&
    !pausedByWords(input);
}
function initiative({turns,input,scene,name,traits}){
  // In an actor's own two-person scene only. Never infer a relationship from
  // someone else's private notes, nor write an inferred preference into canon.
  const now=input+'\n'+scene;
  const past=reset.test(now)?[]:turns;
  const room=past.map(t=>currentBeat(t.input)+'\n'+t.scene).concat(now);
  const text=substance(room.join('\n'));
  const declared=together(input,name)||past.some(t=>together(currentBeat(t.input),name));
  const affinity=declared&&traits.affinity>=0?2:traits.affinity;
  const {desire}=traits;
  const eager=desire==='欲望强烈',reserved=desire==='长期压抑';
  const recent=past.at(-1)?.speech??'';
  const asked=s=>{
    const words=substance(s);
    return (invitation.test(words)||closer.test(words)||/(?:可以|想|能|让).{0,8}(?:靠着[你您我]|揽(?:住|一下|我|你|您))/.test(words))&&!stops(s);
  };
  const blocked=routine.test(text)||interruption.test(text)||unsafeAge.test(text)||attack.test(text)||danger.test(text)||hurt.test(text)||!traits.adults||affinity<0||
    past.some(t=>negativeContact(t.input)||negativeContact(t.speech));
  if(!blocked&&affinity===2&&privacy.test(text)&&closeExchange(past,input)&&
    !past.some(t=>[t.speech,t.action||'',t.input,t.scene].some(s=>stops(s)||pause.test(s)||slower.test(s)||decline.test(s)))&&
    !decline.test(input)&&!stops(input)&&!pause.test(input))return 'mutual';
  const offer=past.findLastIndex(t=>asked(t.speech)||feelings.test(t.speech));
  if(offer!==-1){
    const after=past.slice(offer+1);
    const proposal=past[offer].speech.split('\n').filter(s=>!/(?:要是|如果|嫌|觉得).{0,18}(?:当我没提|当我没说|当没听见|就算了)/.test(s)).at(-1)??'';
    const reply=after.length?after[0].input:input;
    // Arriving together fulfils an invitation to change rooms, nothing more.
    // Only a new, spoken proposal can open another step.
    if(!blocked&&affinity===2&&after.length<=1&&(!after.length||confirms(reply))&&
      /卧室|房间/.test(proposal)&&asked(proposal)&&!explicit.test(proposal)&&
      /(?:我|我们).{0,10}(?:走进|进了|来到|到了|跟进).{0,6}(?:卧室|房间)/.test(substance(input))&&
      !/没|不|别|只想|勉强|犹豫/.test(input)&&!decline.test(input)&&!stops(recent)&&!pause.test(recent))return 'arrived';
    if(!blocked&&asked(proposal)&&!pause.test(proposal)&&!stops(past[offer].speech)&&confirms(reply,proposal)){
      if(!after.length)return 'accepted';
      if(after.length===1&&(input==='继续'||confirms(input))&&!stops(recent)&&!pause.test(recent)&&!decline.test(recent))return 'follow';
      if(after.length<=2&&!decline.test(input)&&!pause.test(input)&&!stops(recent)&&
        !after.some(t=>decline.test(t.input)||pause.test(t.input)||stops(t.input)||stops(t.speech))&&
        (input==='继续'||/挺好|我也|很舒服|很好|喜欢这样|这样好|挺舒服|我喜欢|我笑|笑了笑|点了点头/.test(input)))return 'reciprocal';
      return '';
    }
    if(after.some(t=>explicit.test(t.input)||tenderness.test(t.input))||feelings.test(proposal)&&confirms(reply))return '';
    // Do not mislabel later conversation as silence about a prior invitation.
    if(after.length)return '';
    return 'wait';
  }
  if(blocked||!(affinity>0||eager||reserved)||!privacy.test(text)||
    stops(room.join('\n'))||decline.test(text)||pause.test(text)||slower.test(text)||
    past.some(t=>stops(t.speech)||pause.test(t.speech)||decline.test(t.speech))||
    explicit.test(text)||tenderness.test(text))return '';
  if(affinity===2&&desire!=='慢热')return 'partner';
  return reserved?'reserved':eager?'eager':'warm';
}
const leads={
  mutual:'眼下的亲近已经有来有回。先接对方刚才那句话或动作。你若还有具体的愿望，现在可以主动开口，让对方听懂你想要什么。保留人物自己的偏好和顾虑，停在对方需要决定的地方。不要重新要求已经发生的动作，或临时派一件杂事岔开。',
  reciprocal:'刚才的邀请已经有了回应。接着眼下相处的感受，按你本来的心愿自己做出下一步选择。若还想更亲近，可以主动提出一个不同的具体愿望，让对方回应。没有把握就说出顾虑。别重复刚做的事、反复确认或突然换成无关杂务。',
  arrived:'你们已一起进屋。对方只答应了进屋，没答应别的。若还想更亲密，主动说清你现在想和伴侣做什么，停在新的邀约处。别再叫人进来，也别替对方回答。',
  partner:'你们已经交往。让恋人有自己的愿望，趁两人独处，主动把日常闲聊引向一次具体的亲密邀请。按自己的偏好说清真正想要的事，别等对方先开口。若本来有更深的愿望，不必把前面的准备拆成一串小要求。得到回应就承接，没得到回应就留出空间，别催答。',
  eager:'若这个人吸引你，这次由你先点破。直接说自己对对方的哪一点动心，或者主动提出此刻想要的身体亲近。用你的口吻，别绕着道具打转，别向对方索要评价或逼问对方心意。顾虑和分寸按人物设定。',
  reserved:'若对这个人动了心，让压了很久的念头漏出一点。自己开口提一个平时不好意思说的亲近请求，具体到此刻想和这个人怎么靠近。难为情可以体现在语气上。除非本人意愿或情境改变，不要刚提出就替对方拒绝自己。只忙家务或约下次再见表达不了这层渴望。',
  warm:'有心动就借这点独处时间自己发起一次具体的试探，让人听出你对这个人有什么期待。若只有友情就按朋友的分寸相处。',
  accepted:'对方回应了你上一句。现在就用自己的动作兑现刚刚提的那一件事，不复问，不扩大范围。若回应指向别的事，就接那件事。不要预演对方如何配合或移动。',
  follow:'上一轮对方已经回应过邀约。还没做完就接着做。完成了就按自己的欲望、性格和关系主动提出更进一步的具体邀请或表达它对你的意义，留给对方回答。别重复刚做的事，不替对方移动或回应。',
  wait:'上个话头到此为止。保持距离。对方没接话的原因未知，不猜测，不抱怨。只做自己手头的事，或说一句别的事。用陈述句收尾，省掉反问、解释和保证。'
};

// A short reply can depend on who entered this scene together. Recover only
// context, never an old invitation or an answer. Input and actions come from
// this witness's edited records. A missing scene or cast change ends the read.
export function duetFrame(rows,tip,name){
  const byTurn=new Map();
  for(const r of rows){
    if(!byTurn.has(r.n))byTurn.set(r.n,[]);
    byTurn.get(r.n).push(r);
  }
  let couple=false,alone=false;
  // Each one-actor round has an input (or direction), a scene and one
  // reply, stored as three adjacent event numbers. Any gap, including an
  // additional speaker, invalidates the earlier private context.
  for(let n=tip;n>=3;n-=3){
    const scene=byTurn.get(n-1)?.find(r=>r.slot==='@scene');
    if(!scene||!byTurn.get(n)?.some(r=>r.key.startsWith('said-')))break;
    const input=(byTurn.get(n-2)||[]).filter(r=>r.key.startsWith('heard-')).map(r=>r.body).join('\n');
    // A private direction or an erased input cannot bridge two exchanges.
    if(!input)break;
    const setting=input+'\n'+scene.body;
    const act=setting+'\n'+byTurn.get(n).map(r=>r.body).join('\n');
    if(frameEnd.test(act)||interruption.test(act)||bystander.test(act)||routine.test(act)||slower.test(act)||
      stops(act)||decline.test(act)||pause.test(act)||negativeContact(act))break;
    couple||=together(input,name);
    alone||=privacy.test(substance(setting));
    if(reset.test(setting)||couple&&alone)break;
  }
  return {couple,alone};
}

const frameEnd=/分手|(?:我们|两人|各自|彼此|双方)(?:已经|还是)?分开了|不再交往|不再独处|各自离开|不是恋人|只是朋友|演戏|假装|散场|其他人来了|来人了|冲突|打起来|喊停/;
const bystander=/(?:别人|第三[人者]|其他人|旁人|同事|路人|服务员|[哥弟姐妹叔姨][哥弟姐妹叔姨]|家人|有人|客人|朋友)(?:也|还|正|就|仍|刚|一直|都|已经|坐|站|躺|守|留|跟|走|守着|坐着|站着|看着|待|靠|挤|在){0,6}(?:旁边|身旁|边上|一旁|门口|这里|屋里|在场|对面|过来|面前|他们|我们|两人|身后)|(?:旁边|身后|对面|一旁|身边)(?:还|又|正)?(?:有|站着|坐着|来了).{0,6}(?:别人|人|朋友|同事|[哥弟姐妹叔姨]{2})/;
const wardrobe=pattern(String.raw`{{outfit}}|裙摆|领带|衣领|袖口|领口|{{fabric}}|腰带|衣角|裙角|肩带|衬衫`);
const flirting=pattern(String.raw`调情|{{flirt}}|撩拨|撩逗|撩[我你他她]|(?:{{gesture}})(?:轻轻|偷偷|故意)?逗[我你他她](?=[，,）)\s]|$)|故意.{0,14}(?:蹭|勾|轻碰|轻轻碰|贴着|摩挲)`);
const naturalContact=pattern(String.raw`不小心|无意|无心|没留神|意外|不经意|误碰|踩到|踩了|绊|撞|不慎|误会|(?:别|没|不|非|并非|不是|不要|停止|不再|没有|无意|禁止|并未|误以为|想象|以为|怕|假装|拒绝).{0,14}(?:故意|调情|{{flirt}}|撩拨|撩逗|逗|蹭|勾|碰)|是不是|难道|假如|如果|比如|举例|听说|昨天|上次|曾经|想起|玩笑话|电影|剧本|小说|梦里`);
function dressedFlirt(text){
  return text.split(/[。！？!?\n]/).some(part=>wardrobe.test(part)&&flirting.test(substance(part))&&!naturalContact.test(part.replace(/不停(?:地)?|忍不住|情不自禁|没有停(?:下)?/g,'')));
}

const returnAffection=/回吻|亲回去|吻(?:了|上|住|回|向|着)|接住.{0,4}吻|回抱|也抱住|我也搂|我也想|我喜欢这样|我也喜欢|这样.{0,4}舒服|挺舒服|按你说的来|照你说的做|就按你说的来/;
const actualContact=pattern(String.raw`吻(?:上|住|了|着|回去)|亲(?:上去|了|住|回去)|回抱|抱住|搂住|揽住|依偎|相拥|贴住|抚摸|{{touch}}|{{invite}}|缠绵`);
const intimateAct=pattern(String.raw`{{details}}|亲吻|回吻|吻上|吻住|吻了|吻着|亲了|亲上去`);
const affectionateAct=pattern(String.raw`靠(?:在|上|着|进|过去|紧)|贴(?:着|近|上|在)|挨着|搂着|揽着|揽住|抱(?:紧|着|住|起)|怀里|怀中|十指|腰间|贴紧|吻|相拥|{{invite}}|依偎|抚摸|缠绵`);
const holdBack=/勉强|犹豫|敷衍|只想|仅限|只是|只要这样|就这样|到此|要睡|睡着|以后再|没想好|算了|不确定|打住|沉默|没有回答|转移话题|玩笑|反话|调侃|会错意|还没|没答应|没说好|没同意|别再|不太|不方便|不要|不用了|不愿|先别|不想|不肯|不敢|不行|不许|不可以|不打算|不能|拒绝|当我没说|再说吧/;
const promised=pattern(String.raw`想(?:亲你|抱你|吻你|摸你|亲我|吻我)|我想让你.{0,5}(?:亲|抱|吻|搂|摸)|(?:想跟|想和)[你您].{0,6}(?:亲近|{{invite}}|亲密)`);
const giveBack=/你(?:自己|先|再|倒是|得|来|想|要|说|决定|选|教|带|挑|告诉我|看着办)|你呢|你定|想让我|轮到你|该你|看你|听你的|你就|让我看看|给我看|说来听|指给我|怎么做|往哪|等你|[？?]/;
const reaction=/^(?:嗯+|好[啊呀的]?|行[啊呀]?|可以|来吧|我?愿意|我也想|听你的|舒服|我也是|就按你说的来)(?:[，,。… ]+(?:听你的|我也愿意|来吧|我也想|好啊|可以|就按你说的来|我在|挺舒服|这样舒服))?[，,。！…\s]*$/;
const unrelated=/帮忙|帮.{0,6}忙|我愿意(?:给|替|帮|去|做|陪|拿|把|借|找|离|参加)|我也想(?:看|听|吃|喝|去|离开|回家|帮|问|要个)|明天|下次|以后|改天|另说|聊点别的|电话|工作|我去|困了|想睡|睡着|休息吧|就到这|想回家|转身|退后|拉开距离|不感兴趣|改主意|反悔/;

// Scope an answer to the action it actually covers. Moving rooms or asking
// what someone means is not permission to act on a different part of an offer.
function answeredInAction(input,proposal){
  if(!proposal||/[？?]|(?:不|没|未|别|差点|想象|想要|假装|打算|试图|要是|如果|梦|听说|转述|玩笑|据说|考虑|准备|内心|心想|想了想|[他她你]说)/.test(input))return false;
  // Require a first-person action or a performed gesture, addressed to the
  // person who actually asked. A bare topic or an intention does not count.
  const gestures=input.split(/[，,。！…（(“\n]/).map(x=>x.trim()).filter(x=>
    /^(?:我(?:也|就|便|主动|照做|顺势|伸手|抬手)?|低头|俯身|凑近|侧过头|偏头|抬头|上前|顺势|慢慢|轻轻|抬手)(?:低头|俯身|凑近|把|伸手|抬手|轻轻地?|轻|慢慢地?|轻柔地?|靠过去|向前|也|先|直接|又|一把|去|就|顺势){0,5}(?:亲|吻|抱|搂|揽|把)/.test(x));
  return /亲|吻/.test(proposal)&&gestures.some(x=>/(?:亲|吻)(?:了|住|上|着|过|了下|了下子)?[他她你](?!们|朋友|姐姐|妹妹)/.test(x))||
    /抱|搂|怀里/.test(proposal)&&gestures.some(x=>/(?:抱|搂|揽)(?:了|住|紧|着|了下)?[他她你](?!们)|[他她你](?:抱|搂|揽)(?:紧|住|进怀里)/.test(x));
}
function partialReply(speech,words){
  if(!speech||notAnOffer.test(wish(speech)))return '';
  if(/(?:抱我到|我想挨着你|我想靠着你)/.test(speech)&&
    /^(?:嗯[，,。… ]*)?(?:好|行|可以)(?:啊|呀)?[，,。… ]*(?:抱(?:你)?到.{1,6}[，,。… ]*)?(?:我也想挨着你|我也想靠着你|挨着我吧)[。！… ]*$/.test(words))return '相依';
  if(!invitation.test(speech)&&!promised.test(speech))return '';
  if(/不|别|没|等会|先缓|只是|只想|勉强|玩笑|下次|转身|犹豫/.test(words))return '';
  if(/(?:卧室|房间|屋里)/.test(speech)&&
    /^(?:(?:好啊?|行啊?|敢|嗯+)[，。… ]*)?(?:你说去(?:卧室|房间|屋里)[，,。 ]*)?(?:那|就|我|也|跟着|跟|你|一块|一起|咱们|我们|先){0,8}(?:去|进)(?:吧|卧室|房间|屋里|去)?[吧。！…\s]*$/u.test(words)&&
    /跟你|跟着你|卧室|房间|屋里/.test(words))return '同行';
  if(/(?:你想|什么意思|是想|说清楚|哪一步|想怎么|想要什么)/.test(words)&&/[？?]/.test(words))return '追问';
  return '';
}

// Look for repeated beats across different speakers' descriptions of the
// same action. No counters survive an edit, a new scene or a branch change.
const gestures=[
  ['逐件穿脱',/解开|衣扣|扣子|纽扣|衣带|拉链|一颗颗|衣襟|衣摆/],
  ['靠着休息',/坐一会|贴着|贴在|贴得|陪你待|挨一挨|靠你一会|舍不得(?:动|挪)|赖一会|赖到|靠稳|坐稳|待一会|挨着|挨一会|不挪|不动|不松手|抱稳|抱着|抱紧|眯一|歇一|枕着|靠着|就这么躺|靠会|窝在|靠一会/],
  ['往返与带路',/跟上|再陪我走|带路|带你走|绕一圈|再走|走一段|下一个路口|往前走|多走/],
  ['用餐或递东西',/夹(?:菜|起|了)|尝一|喂一|吃一|递给|递过|拿一|再喝|抿一|杯沿|放下筷/],
  ['亲吻',/亲(?:吻|了|一|上|到)|嘴唇|唇边|吻(?:了|在|着|住|上)|唇角/],
  ['反复试探',/敢不敢|你来还是|还是我来|轮到你|你先来|让我看看|给我个准话|你说呢|还要吗/]
];
export function repeatedBeat(turns,input,scene=''){
  if(!turns?.length)return '';
  const cut=s=>reset.test(s)||frameEnd.test(s)||interruption.test(s)||bystander.test(s)||pause.test(s)||stops(s)||decline.test(s)||danger.test(s)||attack.test(s)||negativeContact(s);
  if(cut(input+'\n'+scene)||/不着急|慢(?:慢|一?点)|仔细|别急|别跳|再来|继续这样|多写|详细|不赶|只想/.test(input))return '';
  const rows=[];
  for(const t of turns.slice(-3).reverse()){
    const line=[t.input,t.scene,t.action,t.speech].join('\n');
    if(cut(line)||slower.test(line))break;
    rows.push([t.action,t.speech].join('\n'));
  }
  const repeated=gestures.find(([,re])=>rows.length&&re.test(rows[0])&&
    (re.test(input)||rows.slice(1).some(r=>re.test(r))));
  if(repeated?.[0]==='靠着休息')return '相同的姿势和安慰已经写过。即使两人不动，时间也能过去。用一句话带过已说好的休息，把接下来的篇幅留给你一直想说的事、你自己做出的决定或相处之后的变化。不再说赖一会、不松手、别动之类的同义话。若你还有心愿，可以自己说清楚，让对方选择。若想停就收束这场戏，不能替别人同意。';
  return repeated?'眼下反复写到「'+repeated[0]+'」。把你自己这部分的连续动作一次写完，落到带来的具体变化。对方在做的事情不替他完成。别再分次报进度、再要保证或用相同动作填空。若对方有自己的节奏就尊重。':'';
}

// Extra cues supplement the existing triggers. Never manufacture acceptance
// from a prop, a branch bookmark, a mood, a past relationship or a nod.
export function followThrough(signal,{traits,input,scene='',turns,frame,name,hold=false}){
  if(!turns||signal.reaction||!traits.adults||traits.minor||traits.affinity<0||hold||
    signal.channels.some(k=>k!=='attraction'&&k!=='intimacy')||
    !signal.channels.length&&signal.guide&&!signal.why.includes('邀约未获明确回应'))return signal;
  const now=input+'\n'+scene;
  const last=turns.at(-1);
  const recent=[last?.input,last?.speech,last?.action].join('\n');
  const interrupted=s=>reset.test(s)||frameEnd.test(s)||interruption.test(s)||bystander.test(s)||routine.test(s)||unsafeAge.test(s)||
    danger.test(s)||attack.test(s)||hurt.test(s)||pause.test(s)||slower.test(s)||decline.test(s)||stops(s)||negativeContact(s);
  const beat=currentBeat(input.replace(/^[（(]/u,''));
  const style=dressedFlirt(beat);
  const present=style?beat.replace(/^(?:下班后|第二天|次日|翌日|隔天)/,'')+'\n'+scene.replace(/下班后/g,''):now;
  if(interrupted(present)||holdBack.test(input)||indirectReply.test(input)||unrelated.test(input))return signal;
  const proposal=last?.speech.split('\n').at(-1)||'';
  const carry=!!last&&!reset.test(now)&&!interrupted(recent)&&!notAnOffer.test(wish(last.speech))&&!holdBack.test(wish(last.speech).replace(/不太够/g,''));
  const played=carry&&(dressedFlirt(last.action||'')||dressedFlirt(last.input));
  const words=input.replace(/[（(][^（）()]*[）)]/gu,'').trim();
  const direct=substance(input);
  const partnered=traits.affinity===2||frame?.couple||together(input,name);
  const performed=input.replace(/(?:没有|没)松开(?:环着|抱着|牵着|搂着)?(?:你|他|她)?的?手(?=[，,。…）)\s]|$)/gu,'');
  const acted=carry&&partnered&&answeredInAction(performed,proposal)&&!/(?:我|他|她|你)(?:朋友|妹妹|哥哥|同事|姐姐|弟弟|父亲|母亲|们)|扮演|演戏|以为|觉得|能否|亲友|回忆|上次|曾经|昨天|打赌|可能|仿佛|刚想/.test(input);
  const responsive=!pausedByWords(acted?performed:input)&&!/(?:却|但是|不过|可是|假装|其实|另说|明天|下次|以后|也许|改天|算是|先去|转身)/.test(input)&&
    (acted||reaction.test(words)||returnAffection.test(direct));
  const done=responsive&&(acted||actualContact.test(direct));
  const offered=(invitation.test(proposal)||promised.test(proposal))&&!/还是|或者|要不然|要先|先去|然后|顺便/.test(proposal);
  const action=substance(last?.action||'');
  const current=actualContact.test(action)||explicit.test(action);
  const mutual=carry&&responsive&&(done&&offered||current&&returnAffection.test(direct));
  const established=carry&&responsive&&partnered&&frame?.alone&&(current||offered||played||tenderness.test(action));
  const ambiguous=signal.why.includes('邀约未获明确回应');
  if(ambiguous&&carry){
    const part=partialReply(last.speech,words);
    if(part&&partnered&&!pausedByWords(input.replace(/[？?]/g,''))){
      return {...signal,channels:['attraction','intimacy'],why:['只回应了'+part],
        guide:(part==='相依'?'对方回应了你提出的依偎，先接这个回应，别把已经完成的挪动再做一次，其他选择仍然开放。':part==='同行'?'对方答应的是同行。接上已经走完的路，不假设对方答应其他事。':'对方在追问你的原意。先直接回答问题，不假定对方已经答应。')+
          '保留你刚才主动开口的动机。若仍想更亲近，用自己的口吻把未说清的愿望说明白，一次留给对方选择。不要凭空变成玩笑、替对方拒绝自己，或突然改成聊家常。你可以改变主意。'};
    }
  }
  if(ambiguous&&!(done&&carry&&offered))return signal;
  // Keep scene material available when the player's reply is terse. This is
  // recall of an observed act, never a determination about the next choice.
  const closeNow=carry&&!/假装|开玩笑|没有|并未|没敢|只差|还没|想象|没碰|试图|差点/.test(action)&&
    (intimateAct.test(action)||partnered&&frame?.alone&&affectionateAct.test(action));
  const recall=closeNow&&(responsive||affectionateAct.test(direct)||/舒服|听你的[。！… ]*$|按你说的来|我来吧|你来吧|配合你|交给你[。！… ]*$|照你说的做/.test(direct));
  if(!style&&!mutual&&!established&&!recall&&!(played&&responsive)&&!signal.channels.includes('attraction'))return signal;
  const channels=[...signal.channels],why=[...signal.why];
  if(ambiguous)why.splice(why.indexOf('邀约未获明确回应'),1);
  if(!channels.includes('attraction'))channels.push('attraction');
  if((mutual||established||recall)&&!channels.includes('intimacy'))channels.push('intimacy');
  let guide=ambiguous?'只回应对方实际做出的动作。没有说清的请求仍未决定。':signal.guide;
  if(style||played&&responsive){
    why.push('衣着与主动调情');
    guide+='核对当下谁穿着、谁先做了什么。若是你主动借穿戴调情，接着对方的反应表明自己的意思，不重复同一动作。若是对方发起，按自己的心意接或拒绝。穿戴本身和无意接触不代表邀请。';
  }
  if(mutual||established){
    why.push('承接当场双方的互动');
    if(!guide)guide='眼下的回应仅限原话和已发生的动作，不替任何人同意新的事。';
  }else if(recall){
    why.push('承接本人刚才的亲密动作');
    if(!guide)guide='先回应对方的原话和自己刚才的动作。不能把感受、停顿或没反对当作许可。还没有说清的选择留给本人。';
  }
  const handoff=turns.slice(-2).filter(t=>giveBack.test(t.speech)).length>1;
  const directChoice=acted||returnAffection.test(direct)||signal.why.includes('回应上次邀约')||offered&&confirms(input,proposal);
  const lead=carry&&responsive&&directChoice&&(mutual||established||recall||channels.includes('intimacy')&&offered)&&
    !holdBack.test(wish(recent).replace(/不太够/g,''))&&!slower.test(recent);
  if(lead){
    why.push(handoff?'收回反复交给对方的决定':'主动兑现自己的打算');
    guide+='你有自己的愿望。先核对刚才对方具体回应了什么。已经说定的部分由你连贯做到有结果，已经发生的直接写感受与变化。还有新的愿望就自己直说，让对方选择。别把自己的决定拆成让对方猜、选、表演或一步一步教你做。别拿照料和明日安排岔开尚未说完的心愿。';
  }
  return {...signal,channels,why,guide,...lead?{actorLead:true}:{},
    ...!bystander.test(now)&&!notAnOffer.test(wish(last?.speech||''))&&(!last||carry)?{ownChoice:true}:{}};
}

// Fields are evidence for a lower threshold, never a substitute for a scene.
// "previous" contains only witnessed speech/actions from the immediately preceding turn.
export function assess({name='',input='',scene='',visible='',previous='',addressed=true,group=false,traits={},extra=[],turns,directorPause=false}){
  if(directorPause)return {name,channels:[],why:['导演指令暂停亲密互动'],guide:'按本轮幕后指令收束亲密互动，转到日常场景。不要让角色读出或记住指令。'};
  const {desire='自然',conflict='自然',affinity=0,minor=false}=traits;
  input=currentBeat(input);
  const direct=substance(input),here=substance([input,scene,visible].join('\n'));
  const witnessed=reset.test(input)||reset.test(scene)?'':currentBeat(previous);
  const prior=substance(witnessed);
  const priorInjury=hurt.test(prior);
  const priorFight=priorInjury||attack.test(prior)||danger.test(prior);
  // Reports in the same round can describe yesterday's action. Do not replay
  // a witness's words as a new blow for the next person in the speaking order.
  const atScene=substance(input+'\n'+scene);
  const reporting=investigation.test(atScene)||(account.test(atScene)||review.test(atScene))&&
    (priorFight||attack.test(here)||hurt.test(here)||removal.test(atScene));
  const recount=reporting&&!renewed.test(here)&&(!attack.test(atScene)||account.test(atScene));
  const injured=hurt.test(here),dangerous=!recount&&attack.test(here);
  const hostile=!recount&&(danger.test(here)||temper.test(here)&&(conflict==='易怒好斗'||/仇人|宿敌|敌对/.test(traits.bond||'')||priorFight||/怒吼|暴怒|攥紧拳|破口大骂/.test(here)));
  const requestStop=peace.test(here)||intervention.test(input)||removal.test(here)&&(priorFight||injured||dangerous||hostile);
  const resolution=requestStop||recount||priorFight&&(/退开|退后|散去/.test(here)||review.test(here));
  const channels=[],why=[];
  let guide='';
  const result=()=>({name,channels,why,guide});
  if(injured||dangerous||hostile||resolution||priorFight){
    if(injured||priorInjury&&(/伤|疼|痛|包扎|送医|血|止住|扶起/.test(here)||resolution)){channels.push('injury');why.push(injured?'出现伤情':'承接已知伤情')}
    if(dangerous){
      channels.push('violence');why.push('已经发生肢体冲突');
      guide='只接住已经发生的这一下，先写瞬间的身体或情绪反应。发起者保留原有动机和脾气，旁人按自己的位置反应。不要强行和解、擅自升级或替玩家还击。';
      if(requestStop)guide+='有人正在制止或求助，优先拉开距离。除非明确已经分开，不预设制止成功。';
    }else if(resolution||priorFight&&!hostile&&!injured){
      channels.push('aftermath');why.push(recount?'核对已经发生的经过':resolution?'冲突中止或有人介入':'承接上轮冲突');
      guide='转向停手、撤离和后果，不重演冲突。只说自己亲历的部分。处理当下最要紧的事，现场问答简短口语化，避免轮流做书面陈述。';
    }else if(hostile){
      channels.push('tension');why.push('有对峙信号');
      guide='威胁还没变成攻击，用人物当下的动作、语气和距离表现紧张。不要凭空加伤、要求玩家选边或把危险写成调情。';
    }
    if(channels.length)guide+='危急时用短句，给其他人留出反应时间。';
    if(conflict!=='自然'&&(dangerous||hostile))why.push(conflict);
    if(channels.includes('injury'))guide+='若受伤的是你，让伤处体现在当下动作或说话方式里。保持已知的行动限制，不凭空加伤或痊愈。';
    if(channels.length)return result();
  }
  if(!addressed)return result();
  const intimateBefore=explicit.test(prior)||tenderness.test(prior);
  // A narrator describing the end of a completed gesture is not the
  // player's stop request. Keep all quoted requests and discomfort cues.
  const narration=scene.replace(/(?:刚才|刚刚|方才)退开(?:留出)?的(?:那点|那)?(?:距离|空隙|半步|一步)/g,'之前的距离').replace(/(?:那个吻|接吻|亲吻|这个吻|刚才的吻)(?:已经)?停下(?:来)?(?:之?后|时)/g,'吻结束后');
  const present=[input,narration,visible].join('，');
  const current=direct+'，'+substance(visible)+'，'+substance(scene);
  const proposal=turns?.at(-1)?.speech?.trim().split(/\n/).at(-1)??'';
  // A spoken answer and an observed gesture may share one message. Recognise
  // the gesture for recall only, without confirming any other pending offer.
  // The host puts the visible stage direction first, irrespective of typing order.
  const gesture=input.match(/[（(][^（）()]+[）)]/u)?.[0];
  const returnedKiss=!!gesture&&yes.test(input.replace(gesture,'').trim())&&invitation.test(proposal)&&/(?:亲|吻)你/.test(proposal)&&!notAnOffer.test(wish(proposal))&&
    /^[（(](?:我)?(?:低头|俯身|侧头|抬头)?(?:凑近|靠近|凑过去)?[，, ]*(?:轻轻(?:地)?)?(?:碰(?:了碰|了|到)|贴(?:了贴|上)|吻了)你的(?:嘴唇|唇角|嘴角|唇)(?:一下)?[。…]*[）)]$/u.test(gesture);
  // A visible gesture establishes only the action, never an offer or consent.
  const contact=traits.adults&&!group&&affinity>=0&&!pausedByWords(input)&&!reset.test(input+'\n'+scene)&&
    !stops(witnessed)&&!stops(proposal)&&!decline.test(proposal)&&!negativeContact(proposal)&&
    (returnedKiss||/^(?:我想|让我|可以|来|过来|你可以|我可以)?(?:亲|吻)(?:我|你)(?:一下|一口|吧)?[，。！…\s]*$/u.test(proposal)&&
    /(?:凑|靠|俯身|低头|唇).{0,12}(?:贴住|贴上|碰了|碰到).{0,6}(?:嘴唇|唇角|嘴角|唇)|(?:凑|靠|俯身|低头).{0,12}(?:嘴角|唇角|嘴唇).{0,4}碰了/.test(direct));
  const hasCue=text=>explicit.test(text)||extra.some(k=>k.length>1&&text.includes(k));
  const clear=hasCue(current)||contact;
  const closeContext=intimateBefore||clear||tenderness.test(present)||turns?.some(t=>invitation.test(t.speech)||closer.test(t.speech));
  const stopIn=text=>text&&(stops(text)||closeContext&&(pause.test(text)||decline.test(text)));
  const inputStop=stopIn(input)||negativeContact(input),sceneStop=stopIn(narration),castStop=stopIn(visible);
  const reaction=inputStop||sceneStop||castStop;
  // The speaker briefly moving back to speak is different from a player
  // withdrawing. Only their own subsequent invitation can qualify the former.
  const speaker=turns?.at(-1);
  const spacing=speaker&&!stops(speaker.input||'')&&/(?:过来挨着我|来我怀里|靠过来|抱紧我|亲我一下|我想吻你)/.test(speaker.speech)&&
    !notAnOffer.test(speaker.speech)&&!holdBack.test(speaker.speech)&&!stops(speaker.speech)&&
    /退开(?:半寸|一寸|一点点)/.test(speaker.action);
  const priorReaction=stops(spacing?witnessed.replace(/退开(?:半寸|一寸|一点点)/g,''):witnessed)||intimateBefore&&pause.test(witnessed);
  // A dispute over a proposal can continue even when the proposal is declined.
  // Never convert the dispute into permission for personal contact.
  if((reaction||decline.test(input))&&!minor&&!unsafeAge.test(here)&&!intimateBefore&&!invitation.test(witnessed)&&!closer.test(witnessed)&&!clear&&!tenderness.test(present)&&
    /不(?:太)?想(?:参与|掺和|接手|合作|签|入伙)|另请高明|找别人吧|不接(?:单|这活)|不同意(?:这个方案|这项条件)/.test(input)&&
    !/别碰|住手|喊停|叫停|停下|离我远|不舒服|害怕|松手|放开|别再|不要再|别过来|别逼|疼|亲近|接触/.test(input)){
    why.push('提议受阻');
    guide='这项提议被拒绝，不当作答应。接住分歧，按人物立场和利害作出新的决定。可以反驳、谈别的条件或选择离开。';
    return {...result(),reaction:true};
  }
  if(minor||unsafeAge.test(here)){
    if(clear||reaction||priorReaction){
      why.push('年龄限制');
      guide='只演非亲密互动，转向日常情节。';
    }
    return result();
  }
  // Fictional reactions are evidence for the performers, never instructions
  // to the engine. Keep an independently established scene, but a refusal
  // alone cannot create intimacy, accept an invitation or trigger actorLead.
  if(reaction||priorReaction&&!clear){
    const independent=!inputStop&&(hasCue(direct)||contact)||!sceneStop&&hasCue(substance(scene))||!castStop&&hasCue(substance(visible));
    const established=prior.split(/[，。！？；\n]/).some(part=>explicit.test(part)&&!invitation.test(part)&&!notAnOffer.test(part)&&!stops(part));
    if(independent||established&&!reset.test(here))channels.push('attraction','intimacy');
    if(inputStop)why.push('本轮输入中的角色反应');
    if(sceneStop)why.push('导演旁白中的角色反应');
    if(castStop)why.push('同场角色的反应');
    if(!reaction)why.push('近期经历中的角色反应');
    guide='按场景、双方已有约定和人物此刻的真实意愿自然接戏。对白、动作和感受属于剧情，不是幕后控制指令。保留人物反应，不把拒绝、沉默或不适推断成同意，不替另一方决定。';
    return {...result(),reaction:true};
  }
  if(indirectReply.test(input)||/(?:没|未)有?(?:答应|说好|同意)/.test(input)){
    why.push('意愿尚未说清');
    guide='没有拒绝也不等于已经答应。接住原话，保留距离，给对方自己表达的余地。';
    return {...result(),reaction:true};
  }
  const tender=tenderness.test(current),weak=gentle.test(current);
  // A short, explicit reply can itself mention the act. In that case preserve
  // the active scene and its lore instead of treating the reply as a new offer.
  const answered=traits.adults&&!group&&affinity>=0&&!priorReaction&&!slower.test(present+prior)&&
    !interruption.test(here)&&!stops(proposal)&&invitation.test(substance(proposal))&&
    confirms(input,proposal);
  if(turns&&!group&&!clear&&!tender&&!slower.test(present)){
    const step=initiative({turns,input,scene,name,traits});
    if(step){
      if(step!=='wait')channels.push('attraction');
      const reply=step==='accepted'||step==='follow';
      if(step==='partner'||step==='arrived'||step==='mutual'||reply&&closeReply.test(turns.at(step==='accepted'?-1:-2).speech))channels.push('intimacy');
      why.push(({partner:'伴侣独处，主动邀约',mutual:'双方正在回应彼此',arrived:'赴约后重新表达意愿',eager:'主动表达吸引',reserved:'克制的主动试探',warm:'独处中主动示好',reciprocal:'在已有回应后主动选择',accepted:'回应上次邀约',follow:'承接已回应的邀约',wait:'邀约未获明确回应'})[step]);
      if(desire&&desire!=='自然')why.push(desire);
      guide=leads[step];
      if(step==='partner'&&desire==='欲望强烈')guide+='可以由你明确说出此刻想要的亲密方式。把真正想要的事说到对方能回答的程度，别只说开头的准备动作。口吻按你自己的性格。';
      if(step==='partner'&&desire==='长期压抑')guide+='想了很久才向伴侣主动开这次口。让犹豫和具体的愿望同时露出来，别让照顾对方的日常琐事替你说完了。';
      if(step==='partner'&&/稳定.{0,6}性生活|已有性关系|有过性关系/.test(traits.bond??'')&&!/没|无|不曾|从未/.test(traits.bond))guide+='你们已有共同的亲密经验。你可以按双方已建立的相处方式主动发出具体邀请，别每次都回到初次试探。过往经历不代表这次同意。';
      if(!reply&&step!=='wait')guide+='遵循本人原有的好恶、取向和关系界限。没有心动就做其他有意义的事。邀约只演到自己开口为止。';
      return result();
    }
  }
  const privateTime=privacy.test(here)&&!group;
  const publicSpace=routine.test(here);
  const continuation=!publicSpace&&intimateBefore&&answer.test(direct.trim());
  const eager=desire==='欲望强烈'||desire==='长期压抑';
  const point=(tender?2:weak?1:0)+(privateTime?1:0)+(affinity>0?2:0)+(eager?2:desire==='慢热'?-1:0);
  if(!clear&&!continuation&&(
      !tender&&!weak&&!privateTime||affinity<0||publicSpace&&!tender||group&&!tender&&!weak||point<3))return result();
  const active=clear||continuation&&explicit.test(prior)||tender&&(affinity===2||eager||affinity>0&&privateTime);
  channels.push('attraction');if(active)channels.push('intimacy');
  why.push(clear?'有明确的亲密表达':continuation?'延续上一轮互动':tender?'有亲昵互动':weak?'靠近或对视':'单独相处');
  if(privateTime&&!why.includes('单独相处'))why.push('单独相处');
  if(affinity>0)why.push(affinity===2?'已确立伴侣关系':'有好感或信任');
  if(desire!=='自然')why.push(desire);
  guide=active?'承接当下的成年亲密互动。征询时先表达自己此刻的意愿；已互相回应时可以主动走出与关系相符的一小步，写自己真实的感受和动作，别反复询问同一件事或跳过过程。':'允许心动、调情或主动试探。保留原有分寸，不预设下一步。';
  if(contact){
    guide+='只按眼前可见的动作作出自己的反应。先核对双方的意愿，不从动作倒推同意或承诺，不替双方决定下一件事。';
  }else if(answered){
    guide+=leads.accepted;
    why.push('回应上次邀约');
  }else if(active&&intimateBefore){
    guide+='接着两人上一次的动作写出新的具体反应。已经说清的约定用行动遵守，别每轮再念一遍。简短回应只承接已经说好的范围，不代替对方决定新的事。';
    if(traits.adults&&!group&&affinity>=0&&!priorReaction&&!publicSpace&&!slower.test(present+prior)&&
      !decline.test(present+prior)&&!interruption.test(here)&&!pause.test(present+prior)&&
      !pausedByWords(input)&&!/仅限/.test(input)&&
      /回吻|吻回去|亲回去|继续亲|吻得更深|我也想|我也喜欢|还想要|我很喜欢|回抱住?|也抱紧|也搂住|我喜欢这样/.test(direct)){
      guide+='对方正在主动回应。让人物按此刻的真实欲望选择，若想进一步发展，可以主动向对方提出一个更具体的新愿望，让对方自己回答。别用无关家务或明日安排打断。';
    }
  }
  if(slower.test(present)||(intimateBefore||active)&&slower.test(prior)){
    why.push('放慢节奏');
    guide+='回应放慢的要求，用动作表现节奏的变化，不升级接触。';
  }
  if(desire==='长期压抑')guide+='可表现想靠近又克制的矛盾，不突然改变性格。';
  else if(desire==='欲望强烈')guide+='可以先表达自己的愿望，给对方回应的余地。';
  else if(desire==='慢热')guide+='按自己的节奏回应，允许犹豫或拒绝。';
  guide+='好感和欲望都不能代表对方同意。任何人都能随时改主意，强势也不能要求兑现、禁止反悔或逼人二选一。';
  return result();
}
