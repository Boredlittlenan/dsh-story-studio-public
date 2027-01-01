import {test} from 'node:test';
import assert from 'node:assert/strict';
import {repeatedBeat,duetFrame,followThrough,assess,currentBeat,deliveryHints,duetTurns,holdPace,recordingGuide,respectPace,sceneRhythm,tendenciesFor} from './scene.mjs';
import {prepareOpening,lore,accomplishments} from './openings.mjs';
import {testOpening} from './fixtures.mjs';
import {actorFocus,sceneFocus,beatFor} from './continuity.mjs';
import {pauseIntimacy,readTurn} from './staging.mjs';

test('具体行动只承接当事人提出的那件事，跟去或追问没有替对方同意',()=>{
  const ask=(input,speech='我想窝到你怀里，让你亲我一会儿，好不好？')=>{
    const opts={name:'甲',traits:pair('恋人','27岁'),input,previous:speech,
      frame:{couple:true,alone:true},turns:[{input:'在家。',scene:'',speech,action:'我侧过身靠近你一点。'}]};
    return followThrough(assess(opts),opts);
  };
  for(const text of ['嗯，好，来我怀里吧，我亲你一会儿。我抬手把她接进怀里，低头轻轻亲她。','（俯身轻轻吻她）','（我抱紧你）']){
    const r=ask(text);
    assert.ok(r.actorLead,JSON.stringify([text,r]));
    assert.ok(r.channels.includes('intimacy'));
  }
  for(const text of ['（我想象我低头亲她）','我准备抱紧她。','（我没亲她）','她说我亲她。','先别，我不想。','我差点抱紧她。','你是说让我亲她？','如果我亲她呢？'])
    assert.ok(!ask(text).actorLead,text);
  for(const text of ['敢。你说去卧室，我就跟你去。','你想怎么做？']){
    const r=ask(text,'陪我去卧室吧，我想吻你。');
    assert.ok(!r.actorLead);
    assert.match(r.guide,/只|答应|追问/);
    assert.ok(r.channels.includes('intimacy'),JSON.stringify([text,r]));
  }
});
test('重复动作提醒跟随当场经历，换场、放慢或停下时不催促',()=>{
  const rows=[{action:'解开外套的第一颗扣子。'},{action:'再解开一颗衣扣。'}];
  assert.match(repeatedBeat(rows,'好啊'),/逐件穿脱/);
  assert.equal(repeatedBeat(rows.slice(0,1),'嗯。'),'');
  for(const text of ['慢一点','等一下','第二天','先别继续','我不想。','再来一次'])assert.equal(repeatedBeat(rows,text),'',text);
  assert.equal(repeatedBeat([...rows,{scene:'第二天。',action:'他伸手去拿外套。'}],'嗯。'),'');
  assert.match(repeatedBeat([{action:'递过一杯水。'}],'我再喝一口'),/用餐/);
});
const person={id:'a',name:'甲'},player={id:'b',name:'乙',card:'25岁'};
const pair=(relation,card='',fields=[])=>tendenciesFor({person,player,card,
  fields:[{kind:'relationship',slot:'tie.b',owner:'a',body:'乙是我的'+relation},...fields]});
function inStoryReaction(signal,label){
  assert.equal(signal.reaction,true,label);
  assert.ok(!signal.actorLead,label);
  assert.match(signal.guide,/不把拒绝、沉默或不适推断成同意/,label);
  assert.doesNotMatch(signal.guide,/立刻停下|收束亲密互动|主动兑现/,label);
}
const cues=(input,traits={},options={})=>assess({input,traits,...options}).channels;

test('独处中的主动性来自当事人已知的关系和偏好，不随其他人的关系串场',()=>{
  const room='屋里只有我们两人。';
  const tryWith=(traits,input=room,options={})=>assess({name:'甲',turns:[],traits,input,...options});
  const lovers=pair('恋人','二十多岁'),plain=pair('朋友','25岁');
  assert.deepEqual(tryWith(lovers).channels,['attraction','intimacy']);
  assert.match(tryWith(plain,'我和甲已交往半年。'+room).guide,/交往/);
  for(const text of ['我和丙是恋人，甲知道。','我和甲不是恋人。','如果我和甲是恋人。','我和甲是恋人吗？']){
    assert.deepEqual(tryWith(plain,text+room).channels,[],text);
  }
  for(const relation of ['前任','亲人','陌生人'])assert.deepEqual(tryWith(pair(relation,'四十多岁，欲望强烈')).channels,[]);
  assert.match(tryWith(pair('朋友','四十多岁，欲望旺盛')).guide,/主动提出/);
  assert.match(tryWith(pair('朋友','三十岁，长期压抑')).guide,/请求/);
  assert.match(tryWith(pair('同事','22岁，一直暗恋乙')).guide,/心动/);
  assert.deepEqual(tryWith(pair('伴侣','17岁')).channels,[]);
  assert.doesNotMatch(tryWith(pair('伴侣')).guide,/主动把日常/);
  assert.deepEqual(tryWith(lovers,room,{group:true}).channels,[]);
  assert.deepEqual(tryWith(lovers,room+'我来交材料。').channels,[]);
  const turns=[{input:room,scene:'门关了。',speech:'还有几页？'}];
  assert.match(tryWith(lovers,'我翻了一页。',{turns}).guide,/主动/);
  assert.match(tryWith(lovers,'我翻了一页。',{turns,previous:'没有一张值得多停一会儿的？'}).guide,/主动/);
  assert.match(tryWith(pair('对象','34岁，欲望强烈')).guide,/亲密方式/);
  assert.match(tryWith(pair('对象','34岁，长期压抑')).guide,/犹豫/);
  for(const text of ['次日。','有人进来了。','我先去排队。','门铃响了。'])assert.deepEqual(tryWith(lovers,text,{turns}).channels,[],text);
  assert.deepEqual(tryWith(lovers,'他挥拳打人。',{turns}).channels,['violence']);
});

test('角色发出邀请后区分继续、岔开、拒绝、应允及应允后的续写',()=>{
  const request={input:'只有我们两人。',scene:'灯光暗了。',speech:'我想亲你。'};
  const step=(input,turns=[request])=>assess({input,turns,traits:pair('对象','28岁'),previous:turns.at(-1).speech});
  for(const speech of ['我想亲你。','今晚留下来吧。','能不能靠您坐一会儿？','我想抱抱你。','你对我到底有没有意思？']){
    for(const input of ['继续','我不作声。','好啊，那本书我看过了。']){
      const v=step(input,[{...request,speech}]);
      assert.deepEqual(v.channels,[],speech+input);
      assert.match(v.guide,/到此为止/);
    }
  }
  inStoryReaction(step('我摇摇头。'));
  assert.match(step('好啊，我愿意。').guide,/兑现/);
  for(const ok of ['“好啊。”我把包挪到一边。','我笑着说：“当然可以。”','“可以。”我照她说的往前坐。']){
    assert.match(step(ok).guide,/兑现/,ok);
  }
  for(const no of ['“好啊。”我摇头往后躲。','“可以。”但我说的是车票。','我说：“好啊。”又说：“等一下。”','我笑着问：“可以？”','“嗯。”我转身走了。']){
    assert.deepEqual(step(no).channels,[],no);
  }
  const settled=[request,{input:'“好啊。”我点了点头。',scene:'窗外有风。',speech:'这里挺暖和。'}];
  assert.match(step('我也觉得挺好。',settled).guide,/下一步选择/);
  assert.match(step('“好啊。”我松开手指，摊开手掌。',[{...request,speech:'我想牵你的手。'}]).guide,/兑现/);
  assert.match(step('“好呀。”我照你说的做。',[{...request,speech:'能让我揽一下吗？'}]).guide,/兑现/);
  assert.match(step('“好呀，我不急着走。”我放松了肩膀。',[{...request,speech:'我能靠着你吗？'}]).guide,/兑现/);
  assert.deepEqual(step('我摇头，今晚就听歌吧。',settled).channels,[]);
  assert.match(sceneRhythm([[1,'scene','台灯亮了。'],[2,'甲',[{text:'信封'}]],[3,'scene','台灯还是亮着。']]),/台灯/);
  assert.deepEqual(step('好啊，我愿意。').channels,['attraction','intimacy']);
  assert.deepEqual(step('好的',[{...request,speech:'我想亲你。\n要先喝水吗？'}]).channels,[]);
  assert.deepEqual(step('好啊',[{...request,speech:'我能靠您坐一会儿吗？'}]).channels,['attraction']);
  assert.deepEqual(step('可以呀。',[{...request,speech:'我能往您那边坐近一点吗？\n要是觉得奇怪，您就当没听见。'}]).channels,['attraction']);
  assert.deepEqual(step('好啊',[{...request,speech:'我能靠您坐一会儿吗？\n算了，当我没提。'}]).channels,[]);
  const next={input:'好呀',scene:'灯还亮着。',speech:'过来。'};
  assert.match(step('继续',[request,next]).guide,/已经回应过/);
  assert.match(step('继续',[request,{...next,speech:'我走到你面前停下。'}]).guide,/已经回应过/);
  assert.match(step('继续',[request,{...next,speech:'我把门推开半扇。'}]).guide,/已经回应过/);
  assert.deepEqual(step('继续',[request,{...next,speech:'我把对方推开。'}]).channels,[]);
  assert.match(step('继续',[{...request,speech:'先陪我进卧室，行吗？'}]).guide,/到此为止/);
  const room={...request,speech:'陪我进卧室好吗？'};
  assert.match(step('我跟她走进了卧室。',[room]).guide,/只答应了进屋/);
  assert.doesNotMatch(step('我没跟她走进卧室。',[room]).guide,/已经一起|只答应了进屋/);
  assert.deepEqual(step('继续',[room,{...next,speech:'先让我抱一会儿。'}]).channels,[]);
  assert.deepEqual(step('继续',[request,{...next,input:'继续'}]).channels,[]);
  assert.deepEqual(step('继续',[request,{...next,input:'我摇头。'}]).channels,[]);
  assert.deepEqual(step('第二天，好啊。').channels,[]);
});

test('表演提示仅用本人可见记录，多人场景隔断双人独处',()=>{
  const lines=[[1,'input'],[2,'scene'],[3,'甲']];
  const rows=[{n:1,key:'heard-a',kind:'speech',body:'只有我们两个'},
    {n:2,key:'s',slot:'@scene',body:'屋里'},
    {n:3,key:'said-b',kind:'action',body:'我用指尖敲了敲桌面'},
    {n:3,key:'said-c',kind:'speech',body:'乙，猜猜看？'},
    {n:3,key:'said-d',kind:'thought',body:'没有说出口的告白'},
    {n:3,key:'heard-e',kind:'action',body:'别人摆弄头发'}];
  const hints=deliveryHints(rows,'乙');
  assert.match(hints,/指尖.*称呼/);
  assert.doesNotMatch(hints,/头发|告白/);
  const twice=deliveryHints([...rows,{n:6,key:'said-f',kind:'action',body:'我用手敲了敲桌面。'}]);
  assert.match(twice,/连续两次动作.*桌面/);
  assert.deepEqual(duetTurns(lines,rows,'甲'),[{input:'只有我们两个',scene:'屋里',speech:'乙，猜猜看？',action:'我用指尖敲了敲桌面'}]);
  assert.equal(duetTurns(lines,rows.filter(r=>r.kind!=='action'),'甲')[0].action,'');
  assert.deepEqual(duetTurns([...lines,[4,'丙']],rows,'甲'),[]);
  assert.deepEqual(duetTurns(lines,rows.filter(r=>r.n!==2),'甲'),[]);
});

test('只有当事人的关系和个人倾向降低试探门槛，压抑保留克制表达',()=>{
  const subtle='我靠近了一点。';
  assert.deepEqual(cues(subtle,pair('同事')),[]);
  assert.deepEqual(cues(subtle,pair('合作者','只是在工作上很克制')),[]);
  for(const traits of [pair('妻子'),pair('关系很好的朋友'),pair('同学','她一直暗恋乙'),
    pair('新朋友','欲望强烈'),pair('同事','感情长期压抑')]){
    assert.deepEqual(cues(subtle,traits),['attraction']);
    for(const input of ['你好。','工牌在哪里？','我挨着你看屏幕。','我们一起去开会。','下班了。','她穿上裙子。']){
      assert.deepEqual(cues(input,traits),[],input);
    }
  }
  assert.match(assess({input:subtle,traits:pair('同事','长期压抑')}).guide,/克制/);
  assert.deepEqual(cues(subtle,pair('同事','',[
    {kind:'relationship',owner:'b',slot:'tie.a',body:'暗恋'},
    {kind:'relationship',owner:'a',slot:'tie.c',body:'伴侣'},
    {kind:'profile',owner:'c',slot:'manual.profile.亲密倾向',body:'欲望强烈'}])),[]);
  assert.deepEqual(cues('我牵住你的手',pair('伴侣')),['attraction','intimacy']);
  assert.deepEqual(cues('我牵住你的手',pair('同事')),[]);
  assert.deepEqual(cues('我牵住你的手',pair('同事','欲望旺盛')),['attraction','intimacy']);
  assert.deepEqual(cues('我牵住你的手',pair('前任','欲望旺盛')),[]);
  assert.deepEqual(cues('我和你单独相处',pair('同事','长期压抑')),['attraction']);
  assert.deepEqual(cues('我想亲吻你',pair('同事'),{addressed:false}),[]);
  assert.deepEqual(cues('我想亲吻你',pair('同事','慢热')),['attraction','intimacy']);
});
test('仅凭否定和非现实描述不能发起亲密互动，转场后不承接上一幕',()=>{
  const traits=pair('伴侣','欲望旺盛');
  for(const input of ['别碰我，我不想接吻','我说停下，别靠近了','我不想亲吻你','电影里在接吻','假如他们亲吻会怎样','他并没有亲吻她','她口吻平静']){
    assert.deepEqual(cues(input,traits),[],input);
  }
  assert.deepEqual(cues('我走近你',traits,{previous:'别碰我！'}),[]);
  assert.deepEqual(cues('我想亲吻你',pair('同学','17岁')),[]);
  assert.deepEqual(cues('好啊',traits,{previous:'我可以亲吻你吗？'}),['attraction','intimacy']);
  assert.deepEqual(cues('次日，好啊',traits,{previous:'我可以亲吻你吗？'}),[]);
  assert.deepEqual(cues('好啊',traits,{previous:'我们抱了一下。随后他拒绝了。'}),[]);
});
test('威胁、动手、受伤和停手分别命中，未发生的事不升级',()=>{
  const traits=pair('朋友','欲望旺盛');
  assert.deepEqual(cues('有人上前挑衅',traits),[]);
  assert.deepEqual(cues('有人上前挑衅',pair('朋友','易怒好斗')),['tension']);
  assert.deepEqual(cues('他举起拳头威胁我'),['tension']);
  assert.deepEqual(cues('两个人扭打起来'),['violence']);
  assert.deepEqual(cues('他一拳砸过来，我嘴角流血。',traits),['injury','violence']);
  assert.deepEqual(cues('住手！两人被拉开了',traits,{previous:'两个人扭打起来'}),['aftermath']);
  assert.deepEqual(cues('我给她包扎伤口',traits),['injury','aftermath']);
  assert.deepEqual(cues('我退后一步',traits,{previous:'刚才有人动手打人'}),['aftermath']);
  assert.deepEqual(cues('我抱住她，她受伤躺在地上',traits),['injury']);
  assert.deepEqual(cues('次日我们到车站了',traits,{previous:'当时有人受伤'}),[]);
  for(const input of ['我打个电话','打个招呼','如果发生冲突','电影里两人打架','我没有受伤','我没打人','我没动手','她在打包','他开玩笑说要揍我']){
    assert.deepEqual(cues(input,traits),[],input);
  }
});
test('场景标记按角色独立匹配，只有真正发出的条目才算投放',()=>{
  const data=testOpening();
  data.world.push({title:'定向',text:'发给甲',trigger:'attraction',keys:['秦禾'],secondaryKeys:['亲吻'],temperament:'high',performers:['秦禾']},
    {title:'交锋',text:'留意当事人动作',trigger:'violence',performers:['*']});
  const {world}=prepareOpening(data).data;
  const a={name:'秦禾',channels:[]},b={name:'方理',channels:['attraction']},trace=[];
  assert.deepEqual(lore(world,['秦禾亲吻'],{signals:[a,b]}),[]);
  a.channels.push('attraction');
  assert.deepEqual(lore(world,['我靠近'],{signals:[a,b],cast:['秦禾']}),['定向 · 发给甲']);
  assert.deepEqual(lore(world,['我靠近'],{signals:[a,b],actor:'方理'}),[]);
  assert.deepEqual(lore(world,['我靠近'],{signals:[a,b],actor:'秦禾',trace,limit:1}),[]);
  assert.equal(trace[0].sent,false);
  const via=assess({input:'扭打起来'});
  assert.deepEqual(lore(world,['扭打起来'],{signals:[via],actor:'方理'}),['交锋 · 留意当事人动作']);
  assert.throws(()=>prepareOpening({...data,world:[{...world.at(-1),trigger:'invalid'}]}));
  assert.throws(()=>prepareOpening({...data,world:[{...world.at(-2),performers:['*']}]}));
});

test('切换场景后重新确定当事人和短期反应，旧句中的拒绝不会跟到新场景',()=>{
  const text='甲和乙在商量排班。下班后，丙向我走近了一点。';
  assert.equal(currentBeat(text),'下班后，丙向我走近了一点。');
  assert.deepEqual(cues(text,pair('很要好的朋友'),{previous:'别碰我'}),['attraction']);
  assert.deepEqual(cues('三个月后，我们十指相扣。',pair('恋人'),{previous:'有人挥拳'}),['attraction','intimacy']);
  assert.deepEqual(cues('我靠近她',pair('暗恋'),{previous:'别再拿迟到开玩笑。'}),['attraction']);
  assert.deepEqual(cues('我靠近她',pair('暗恋'),{previous:'别再靠近我。'}),[]);
  assert.deepEqual(cues('下班后，别再吻我了',pair('恋人')),[]);
});

test('回应、减速、拒绝、提及停止约定要区分',()=>{
  const traits=pair('恋人');
  for(const previous of ['我想接吻，没有躲开。','我回吻你，不舒服就说。','回吻时我说，疼、不舒服、要停，直接说。']){
    assert.deepEqual(cues('继续',traits,{previous}),['attraction','intimacy'],previous);
  }
  for(const input of ['“停。”','先停一下。','等一下','今天先到这里','我想缓一会儿','我不想再接吻']){
    const outcome=assess({input,traits,previous:'接吻'});
    assert.ok(outcome.channels.includes('intimacy'),input);
    inStoryReaction(outcome,input);
  }
  assert.deepEqual(cues('继续',traits,{previous:'我不想接吻。'}),[]);
  const slow=assess({input:'我回吻她。',previous:'可以，慢一点就好。',traits});
  assert.deepEqual(slow.channels,['attraction','intimacy']);
  assert.match(slow.guide,/放慢/);
});

test('一边动手一边求助不等于已经分开，证词不重演一拳',()=>{
  const crisis=assess({input:'他挥拳打人，对方嘴角流了血。我喊住手！'});
  assert.deepEqual(crisis.channels,['injury','violence']);
  assert.match(crisis.guide,/不预设制止成功/);
  const previous='他嘴角还有血，保安把人带走了。';
  const input='警员来找当事人登记。';
  assert.deepEqual(cues(input,{}, {previous,visible:'刚才那人一拳打到我脸上。'}),['injury','aftermath']);
  assert.deepEqual(cues(input,{}, {visible:'刚才那人一拳打到我脸上。'}),['aftermath']);
  const renewed=assess({input:input+'这时他又挥拳打了过来。',previous});
  assert.deepEqual(renewed.channels,['injury','violence']);
  assert.ok(renewed.why.includes('承接已知伤情'));
  assert.deepEqual(cues('我想登记。'),[]);
  assert.deepEqual(cues('我拉开了椅子，回忆起第一次约会。'),[]);
  assert.deepEqual(cues('不要打电话，我的东西被人带走了。'),[]);
  assert.deepEqual(cues('保安把对方带走。谁刚才看见了？'),['aftermath']);
  assert.deepEqual(cues('保安把对方带走。刚才谁看见了？'),['aftermath']);
});

test('影音依据只认本人的录制动作，录制前的冲突和停止后的事分开',()=>{
  const action=(n,body)=>({n,body,kind:'action',key:'said-'+n});
  const start=action(3,'我按下录像键。');
  assert.equal(recordingGuide([{...start,key:'heard-3'}]),'');
  assert.equal(recordingGuide([{...start,kind:'speech'}]),'');
  assert.equal(recordingGuide([action(3,'我没来得及按下录像键。')]),'');
  const before=action(2,'对方挥拳打人。'),end=action(4,'我关掉录像。');
  const note=recordingGuide([before,start,end,action(5,'后来又有人推搡。')]);
  assert.match(note,/录制前.*挥拳.*按下录像键.*关掉录像/);
  assert.doesNotMatch(note,/推搡/);
});

test('亲历的动作与口头短答合读，承接本次回应，不替对方扩大承诺',()=>{
  const traits=pair('对象','28岁');
  const request={input:'这里只有我们两个人。',scene:'灯亮着。',speech:'我想被你抱一会儿。'};
  const reply=input=>assess({input,turns:[request],traits,previous:request.speech});
  for(const yes of ['（往她那边挪了挪，把手臂让出来）嗯…好，靠过来吧。','好啊（点了点头）','（应了一声，侧过脸）嗯…好。']){
    assert.match(reply(yes).guide,/兑现/);
  }
  for(const no of ['（摇了摇头）好吧','（往后躲）嗯…好。','（看着你）但我没想好','（侧过脸）','我在想要不要答应']){
    assert.doesNotMatch(reply(no).guide,/兑现/);
  }
  const start=assess({name:'甲',input:'（我和甲都是成年人，已经交往两年了。屋里只有我们俩）',traits:pair('朋友','28岁'),turns:[]});
  assert.match(start.guide,/交往/);
  const closer=assess({input:'（我回吻她）',previous:'我轻轻吻了你。',traits});
  assert.match(closer.guide,/自己回答/);
  assert.doesNotMatch(assess({input:'我回吻她，慢一点。',previous:'我吻了你。',traits}).guide,/自己回答/);
});

test('动机、已完成的动作与保留意见决定节奏，重复短答不构成转场',()=>{
  const inputs=Array.from({length:20},(_,n)=>[n,'input','好']);
  assert.equal(sceneRhythm(inputs),'');
  const note=(text,lines=inputs)=>sceneRhythm(lines,readTurn(text,['甲'],['甲']));
  assert.equal(note('嗯'),note('嗯',[]));
  assert.match(note('（交完凭证，跟上她）',[]),/只有确实完成/);
  for(const stage of ['已经到了下午','还没领完','准备走进去','要是办完就好了','无法办完','正在走进门'])
    assert.doesNotMatch(note('（'+stage+'）'),/承接结果/);
  assert.match(note('好，我也等这班。'),/略过空档/);
  assert.match(note('（先这样吧）'),/不抢着转场/);
  assert.match(note('好，我没答应。'),/不抢着转场/);
  assert.equal(note('等一下，我什么时候说过？'),'');
  assert.equal(note('（下午）'),'');
  const cast=[{name:'甲',beat:'已成'},{name:'乙',beat:'秘密不能透传'}];
  assert.match(beatFor(cast,'甲',{channels:[]}),/从结果起笔/);
  assert.equal(beatFor(cast,'乙',{channels:[]}),'');
  assert.equal(beatFor(cast,'甲',{channels:[],guide:'停下'}),'');
  assert.equal(beatFor(cast,'甲',{channels:['violence'],guide:'退开'}),'');
});

test('挽留与保留意见仍可检索原有资料，不覆盖角色反应和紧急事件',()=>{
  const signal=assess({input:'客厅只有我们两人。',traits:pair('恋人','28岁'),turns:[]});
  assert.match(signal.guide,/主动/);
  for(const words of ['不要走','别走','我尽量。','还说不准','慢一点']){
    const result=respectPace(signal,holdPace(readTurn(words,['甲'])));
    assert.match(result.guide,/留在此刻/);
    assert.deepEqual(result.channels,signal.channels);
  }
  assert.equal(respectPace(signal,false),signal);
  assert.equal(holdPace(readTurn('我要回去了。',['甲'])),false);
  for(const input of ['别碰我。','他挥拳打人。']){
    const s=assess({input});
    assert.equal(respectPace(s,true),s);
  }
});

test('明确回应只落实本人刚才的提议，双方互动可以延续，放慢时不催',()=>{
  const traits=pair('对象','28岁');
  const speech='我想亲你。';
  const reply=input=>assess({traits,input,previous:speech,turns:[{input:'屋里只有我们俩。',scene:'',speech}]});
  assert.match(reply('可以，亲我吧。').guide,/兑现/);
  assert.doesNotMatch(reply('不可以，别亲我。').guide,/兑现/);
  for(const input of ['（我也抱紧了你）就这样吧。','（我也抱紧了你）慢点。'])
    assert.doesNotMatch(assess({traits,input,previous:'抱住你。'}).guide,/自己回答/);
  assert.match(assess({traits,input:'（我也抱紧了你）',previous:'抱住你。'}).guide,/自己回答/);
});

test('当场互动由双方动作支持，旧场景、旁观者和暂停不会产生新邀约',()=>{
  const traits=pair('对象','28岁');
  const last={input:'这里只有我们两个。',scene:'灯亮着。',speech:'今天终于见到你了。',action:'我环着你的肩。'};
  const react=(input,options={},turn=last)=>assess({traits,turns:[turn],input,...options});
  const yes='（我往她怀里挪了挪）';
  assert.match(react(yes).guide,/有来有回/);
  for(const input of ['第二天，'+yes,yes+'慢一点。',yes+'我只想听歌。','我低头看书。','我没有往她怀里靠。']){
    assert.doesNotMatch(react(input).guide,/有来有回/);
  }
  for(const options of [{group:true},{traits:pair('朋友','28岁')},{traits:pair('对象','17岁')},{scene:'有人进来了。'}])
    assert.doesNotMatch(react(yes,options).guide,/有来有回/);
  for(const patch of [{action:''},{speech:'我可以靠一下吗？'},{input:'我们去排队。'},{speech:'等一下。'}])
    assert.doesNotMatch(react(yes,{}, {...last,...patch}).guide,/有来有回/);
  assert.ok(!react('嗯',{previous:'想好好疼疼你。'}).reaction);
  inStoryReaction(react('好疼。'));
  assert.match(react('我没有拒绝拥抱。').guide,/不等于已经答应/);
  for(const input of ['我不回抱你。','我不会回吻。','我并未回握。','我拒绝拥抱。']){
    assert.deepEqual(react(input).channels,[]);
    inStoryReaction(react(input));
  }
  const request={...last,speech:'亲我。',action:''};
  const gesture='（我凑过去贴住了你的嘴唇）';
  assert.match(react(gesture,{},request).guide,/眼前可见的动作/);
  for(const input of ['（我没有凑过去贴住你的嘴唇）','（我凑过去看了看表）','第二天，'+gesture])
    assert.doesNotMatch(react(input,{},request).guide,/眼前可见的动作/);
  for(const speech of ['别亲我。','我什么时候说要亲你？','我没说要亲你。','我不想亲你。'])
    assert.doesNotMatch(react(gesture,{}, {...request,speech}).guide,/眼前可见的动作|兑现|已.*回应了刚才的邀请/);
});

test('亲属的到达与普通家庭关系不触发亲密场景',()=>{
  for(const v of ['父亲到了。','母亲着急。','她们是关系亲密的母女。','父子关系很亲密。']){
    assert.deepEqual(cues(v,pair('同事','28岁')),[],v);
  }
});

test('指明只回应眼前动作时，不能把它当作答应另一项提议',()=>{
  const reply=(speech,input)=>assess({input,previous:speech,traits:pair('对象','28岁'),
    turns:[{input:'屋里只有两个人。',scene:'没有旁人。',speech}]});
  assert.match(reply('我想吻你。','（我伸出手）想吻的话，来。').guide,/兑现/);
  assert.doesNotMatch(reply('我想吻你。','（我摇了摇头）想吻的话，来。').guide,/兑现/);
  assert.doesNotMatch(reply('今晚留下来吧。','想吻的话，来。').guide,/兑现/);
  assert.doesNotMatch(reply('我想吻你，还是跟我去卧室？','想吻的话，来。').guide,/兑现/);
});

test('穿戴物仅在主动调情时补充本人的表演资料，无意触碰或单纯穿戴无效',()=>{
  const traits=pair('同事','26岁');
  const entries=[{title:'造型',keys:['衣领','袖口','白衬'],text:'服饰',performers:['*'],trigger:'attraction'}];
  const attempt=(input,options={})=>{
    const args={input,traits,turns:[],name:'甲',...options};
    const result=followThrough(assess(args),args);
    return lore(entries,[input],{actor:'甲',signals:[result]});
  };
  for(const input of ['（下班后她故意用袖口在桌边轻轻碰了碰我的手）嗯？','她用袖口撩拨我。','她借整理衣领撩我。']){
    assert.equal(attempt(input).length,1,input);
  }
  for(const input of ['袖口不小心碰到了我的脚。','她用袖口勾住掉在地上的东西。','她穿着白衬衫。','她没有用袖口撩拨我。','小说里写了用袖口撩拨我。','别用袖口撩拨我。','如果她用袖口撩我。','她整理衣领。','我请她停下，她用袖口撩拨我。','昨天她用袖口撩拨我。第二天我们领表。'])
    assert.deepEqual(attempt(input),[],input);
  for(const options of [{traits:pair('同事','17岁')},{traits:pair('亲人','25岁')},{turns:undefined},{hold:true}])
    assert.deepEqual(attempt('她用袖口撩拨我。',options),[]);
});

test('只保留当事人亲历的本场背景，不能把邀请或同意延长到以后',()=>{
  const rows=[];
  for(let n=3;n<=33;n+=3){
    rows.push({n:n-2,key:'heard-'+n,body:n===3?'我和甲交往两年了，现在屋里只有我们两人':'我在这里。'},
      {n:n-1,key:'s'+n,slot:'@scene',body:'灯亮着。'},{n,key:'said-'+n,body:'嗯。'});
  }
  const facts=duetFrame(rows,33,'甲');
  assert.deepEqual(facts,{alone:true,couple:true});
  assert.equal(duetFrame(rows,33,'丙').couple,false);
  assert.equal(duetFrame(rows.filter(r=>r.n!==1),33,'甲').couple,false);
  assert.equal(duetFrame(rows.filter(r=>r.n!==20),33,'甲').alone,false);
  assert.equal(duetFrame(rows.filter(r=>r.n!==19),33,'甲').alone,false);
  for(const body of ['第二天','我们分手了','门铃响了，有人进来。','请停下。']){
    const changed=rows.map(r=>r.n===13?{...r,body}:r);
    assert.deepEqual(duetFrame(changed,33,'甲'),{alone:false,couple:false},body);
  }
  const args={traits:pair('朋友','26岁'),turns:[{input:'',scene:'',speech:'我想亲你。',action:''}],input:'继续',frame:facts};
  assert.deepEqual(followThrough(assess(args),args).channels,[]);
});

test('只对眼前已经做出的回应接戏，不让演员要求玩家重复引导',()=>{
  const last={input:'今晚只有我们两人',speech:'你能吻我吗？',action:'我拉住你的手。',scene:'灯亮着。'};
  const take=(input,overrides={})=>{
    const args={traits:pair('恋人','26岁'),input,name:'甲',turns:[last],previous:last.speech,frame:{alone:true},...overrides};
    return followThrough(assess(args),args);
  };
  const done=take('（侧过身，轻轻吻上去）好。');
  assert.ok(done.channels.includes('intimacy'));
  assert.ok(done.actorLead);
  assert.doesNotMatch(done.guide,/到此为止/);
  assert.match(done.guide,/不替任何人|没有说清/);
  for(const input of ['继续','好吧，先别。','不愿意。','（没有吻上去）','（回吻）慢一点。','（侧过身）我改主意了。','嗯，我只想听歌。','我不回吻。','（摇头）好。','（回吻）有人进来了。','假装回吻。']){
    assert.ok(!take(input).actorLead,input);
  }
  assert.ok(!take('（回吻）',{hold:true}).actorLead);
  assert.ok(!take('（回吻）',{scene:'突然被人袭击。'}).actorLead);
  assert.ok(!take('（回吻）',{turns:undefined,group:true}).actorLead);
  assert.ok(!take('（回吻）',{traits:pair('恋人','17岁')}).actorLead);
});

test('日常事项的否定、衣料位移与人物明确的拒绝分开',()=>{
  const attempt=(input,previous='')=>assess({input,previous,traits:pair('对象','26岁'),turns:[{input:'这里只有我们两人。',scene:'',speech:'我能吻你吗？'}]});
  assert.ok(!attempt('今晚不去忙工作。').reaction);
  assert.ok(!attempt('好。','袖口刚退开一点。').reaction);
  for(const input of ['今晚不行。','我不想被吻。','我拉着袖口，退开一步。','我不想看电视，停下。'])
    inStoryReaction(attempt(input,'我想亲你。'));
});

test('主线与演员使用各自的发言，幕后信息、旁人发言和无效记忆不能充当本人目标',()=>{
  const trail={lines:[[2,'scene','厅内。'],[3,'甲',[{type:'dialogue',text:'我来找你是有原因的。'}]],[6,'甲',[{type:'dialogue',text:'你先给我拿来。'}]],[9,'甲',[{type:'dialogue',text:'记得提前给我。'}]]],earlier:[]};
  assert.match(sceneFocus(trail,{}),/发言.*3.*流程/);
  assert.equal(sceneFocus(trail,{fast:true}),'');
  const rows=[{n:2,kind:'speech',key:'heard-a',body:'我想要私人甲'},{n:3,kind:'thought',key:'said-b',body:'我想要私人乙'},{n:6,kind:'speech',key:'said-c',body:'我想要公开甲。'}];
  assert.doesNotMatch(actorFocus(rows,{}),/私人/);
  assert.match(actorFocus(rows,{}),/公开甲/);
  assert.equal(actorFocus(rows.slice(0,-1),{}),'');
});

test('普通肯定不代表答应另一个要求，人物与衣物的动作分别判断',()=>{
  const traits=pair('恋人','28岁');
  const probe=(input,action='我吻住你。',speech='')=>{
    const args={name:'甲',traits,input,turns:[{input:'在家。',speech,action,scene:''}],frame:{couple:true,alone:true},previous:action+'\n'+speech};
    return followThrough(assess(args),args);
  };
  for(const line of ['我愿意帮这个忙。','（点头）我愿意离开。','我也想吃饭。','好，我去取票。','我可以帮你。','我愿意给你拿书。'])
    assert.ok(!probe(line).actorLead,line);
  for(const action of ['袖口被退开一点。','裤腰刚退开。','衣料稍微退开。','（我的袖口刚退开一点）','她的衣角刚退开。','衣物退开一点。','衣服稍微退开。','推开楼梯间的门。','推开通往东侧的门。'])
    assert.ok(!probe('行啊。',action).reaction);
  for(const line of ['今天不去工作','今晚不去加班','今晚不想加班','今天不想看电视','我不想去加班','我不想去看电视','我不想干别的，就想黏着你。'])
    assert.ok(!probe(line).reaction);
  for(const input of ['我不想。','我不想去你家。','我不想去工作，别碰我。','（我抓住她的袖口退开）','我推开她，关上门。'])
    inStoryReaction(probe(input),input);
  assert.ok(probe('好。','','我不想要别的就想亲你。').actorLead);
  assert.match(probe('（低下头）嗯，亲吧。','','我想亲你。').guide,/兑现/);
  for(const line of ['行，抱吧。','行，亲吧。不过不是现在。','（推开她）嗯，亲吧。'])
    assert.doesNotMatch(probe(line,'','我想亲你。').guide,/兑现/);
  for(const line of ['她不停用袖口撩拨我。','她情不自禁地用袖口撩我。','她忍不住用袖口撩我。'])
    assert.ok(probe(line,'').why.includes('衣着与主动调情'),line);
});


test('角色持有主动权不等于替另一方做决定，拒绝、转述和旁观者中止承接',()=>{
  const act=(speech,input='好。',scene='')=>{
    const opts={traits:pair('恋人','27岁'),input,scene,name:'甲',previous:speech,frame:{alone:true},
      turns:[{input:'',scene:'',speech,action:''}]};
    return followThrough(assess(opts),opts);
  };
  for(const line of ['我没想亲你。','她说想亲你。','谁说我想亲你？','我不想亲你。','我没说要抱你。','我只是开玩笑。']){
    const r=act(line);
    assert.ok(!r.actorLead,line);
    assert.doesNotMatch(r.guide,/兑现刚刚提的/);
  }
  inStoryReaction(act('我想亲你。','我抓住袖口退开。'));
  assert.ok(!act('我想亲你。','好。','她妹妹坐在旁边看手机。').actorLead);
  assert.ok(act('光是坐着不太够了。今晚我想让你吻我，就在这儿。','（低头吻上去）好，就在这儿。').actorLead);
  assert.ok(act('','（下班后她用袖口撩拨我）嗯？','店里下班后只剩两人。').why.includes('衣着与主动调情'));
});

test('否定限定在所指的事，日常玩笑不追加服饰表演',()=>{
  const traits=pair('恋人','27岁');
  const reply=speech=>assess({traits,input:'好。',turns:[{input:'',speech,scene:'',action:''}],previous:speech});
  assert.match(reply('我不想要别的，就想亲你。').guide,/兑现/);
  assert.match(reply('我不想要别的就想亲你。').guide,/兑现/);
  assert.doesNotMatch(reply('我不想要别的就想让你别亲我。').guide,/兑现/);
  assert.doesNotMatch(reply('还没想亲你。').guide,/兑现/);
  for(const input of ['她整理衣领，逗我笑。','她整理衣领，逗我说话。','她用袖口擦桌子，逗我玩。']){
    const opts={traits,input,turns:[],name:'甲'};
    assert.deepEqual(followThrough(assess(opts),opts).channels,[]);
  }
  const rows=[{n:1,key:'heard-a',body:'我和甲交往两年了，这里只有我们两人。'},
    {n:2,key:'scene',slot:'@scene',body:'灯亮了。'},{n:3,key:'said-a',body:'在。'},
    {n:4,key:'heard-b',body:'你好。'},{n:5,key:'scene2',slot:'@scene',body:'一群人。'},
    {n:6,key:'said-b',body:'你好。'},{n:7,key:'heard-c',body:'再见。'},
    {n:9,key:'scene3',slot:'@scene',body:'又见面了。'},{n:10,key:'said-c',body:'好。'}];
  assert.deepEqual(duetFrame(rows,10,'甲'),{couple:false,alone:false});
});

test('连续相同的亲昵动作提醒演员接结果，听到的描述不计入自己的动作',()=>{
  const rows=[1,2].map(n=>({n,kind:'action',key:'said-'+n,body:'低头吻了他。'}));
  assert.match(deliveryHints(rows),/同一动作连起来/);
  assert.doesNotMatch(deliveryHints([rows[0],{...rows[1],key:'heard-2'}]),/同一动作连起来/);
});

test('口头明确作答并回应亲吻可接住当场动作，不扩大成对其他提议的答复',()=>{
  const probe=(input,speech='我可以亲你吗，乙？')=>assess({traits:pair('恋人','27岁'),input,previous:speech,
    turns:[{input:'',speech,action:'',scene:''}]});
  const answer='可以。（低头凑近，轻轻碰了碰你的嘴唇）';
  const result=probe(answer);
  assert.ok(result.channels.includes('intimacy'));
  assert.deepEqual(probe(readTurn(answer,[]).visible),result);
  assert.doesNotMatch(result.guide,/没.*明确回应|兑现刚刚提的/);
  assert.match(result.guide,/只按眼前可见的动作/);
  for(const line of ['还是算了。','可以，不过先等一下。','（他碰了碰你的嘴唇）','可以。（低头凑近，碰了碰她的嘴唇）','可以。（没有碰你的嘴唇）'])
    assert.doesNotMatch(probe(line).guide,/只按眼前可见的动作/,line);
  assert.doesNotMatch(probe(answer,'她说想亲你。').guide,/只按眼前可见的动作/);
  assert.doesNotMatch(probe(answer,'我想亲你，还想留下过夜。').guide,/兑现刚刚提的/);
});

test('明说一次亲吻、挪近和动作已结束分开处理，旁白不抵消当事人的拒绝',()=>{
  const ask=(input,speech,action='',scene='')=>{
    const opts={name:'甲',traits:pair('恋人','27岁'),input,scene,previous:[action,speech].join('\n'),
      frame:{couple:true,alone:true},turns:[{input:'在家。',scene:'',speech,action}]};
    return followThrough(assess(opts),opts);
  };
  const line='我想亲你一下，可以吗？';
  assert.ok(ask('可以，你亲吧，我有点期待。（我低下头）',line).channels.includes('intimacy'));
  assert.ok(!ask('好，我过来挨着你。','来，过来挨着我。','我退开半寸坐到床边。').reaction);
  assert.ok(!ask('我还抱着你。','我舍不得松手。','','那个吻停下后，两个人还靠着。').reaction);
  inStoryReaction(ask('我想停下。',line,'','那个吻停下后，两人还靠着。'));
  inStoryReaction(ask('（我退开半寸）','过来挨着我。','我退开半寸坐到床边。'));
  const partial=ask('好，抱到床边，我也想挨着你。（把你放下）','抱我到床边吧，我想挨着你。');
  assert.ok(!partial.actorLead);
  assert.match(partial.guide,/依偎/);
  assert.match(repeatedBeat([{speech:'那就赖一会儿。'},{speech:'舍不得动。'}],'嗯。'),/时间也能过去/);
  assert.equal(repeatedBeat([{input:'我抱着你。'},{scene:'他们抱着。'}],'嗯。'),'');
});

test('带动作的简短答复不需要逐字复述邀请，同轮拒绝仍优先',()=>{
  const probe=(input,speech='还想再亲一下你。')=>{
    const opts={name:'甲',traits:pair('伴侣','27岁'),input,previous:speech,
      frame:{couple:true,alone:true},turns:[{input:'在家。',scene:'',speech,action:'我挨着你坐下。'}]};
    return followThrough(assess(opts),opts);
  };
  assert.ok(probe('嗯，你亲吧，我把头往你那边侧了侧，心里挺喜欢的。').channels.includes('intimacy'));
  assert.ok(probe('嗯，好，我亲你。（没松开环着你的手，慢慢吻你）','我还想亲你。').actorLead);
  for(const line of ['嗯，你亲吧，不过先别。','嗯，你亲吧，我其实不太愿意。','我想再等等。'])
    assert.ok(!probe(line).actorLead,line);
});

test('门窗、物件与雨声的变化不当作人物反应，也不构成邀约或同意',()=>{
  const traits=pair('伴侣','28岁');
  for(const scene of ['她把窗户轻轻推开。','风从推开的窗子吹来。','她推开门后，走了进去。','她把门推开让我进来。',
    '雨声慢慢停下来。','她放开了手里的杯子。','刚刚退开的那点空隙还在。']){
    const input='我想和你亲吻，你愿意吗？';
    assert.ok(assess({input,scene,traits}).channels.includes('intimacy'),scene);
    assert.ok(!assess({input,scene,traits}).reaction,scene);
    assert.deepEqual(assess({scene,traits}).channels,[],scene);
    inStoryReaction(assess({input,scene:scene+'她说：“请停下。”',traits}),scene);
    inStoryReaction(assess({input:'不要继续。',scene,traits}),scene);
  }
});

test('区分本轮反应与来源，旁白和在场者不会把剧情变成控制指令',()=>{
  const ask=opts=>assess({input:'我想和你亲吻，你愿意吗？',traits:pair('伴侣','28岁'),...opts});
  for(const scene of ['她把我推开。','她往后退开半步。','她推开窗前的人。','她推开门后的我。','她放开我的手。','她说：“请停下。”']){
    const r=ask({scene});
    assert.ok(r.channels.includes('intimacy'));
    assert.deepEqual(r.why,['导演旁白中的角色反应']);
    inStoryReaction(r);
  }
  assert.deepEqual(ask({visible:'请停下。'}).why,['同场角色的反应']);
  assert.deepEqual(ask({input:'我想停下。',scene:'她退开半步。'}).why,['本轮输入中的角色反应','导演旁白中的角色反应']);
  assert.deepEqual(ask({input:'嗯。',previous:'我想停下。'}).why,['近期经历中的角色反应']);
});

test('单独的幕后指令可以收束场景，引用、私信、动作和否定不触发命令',()=>{
  for(const raw of ['导演：暂停亲密互动','导演: 停止亲密场景。','/director 结束亲密戏']){
    assert.ok(readTurn(raw,[]).backstage);
    assert.ok(pauseIntimacy(raw));
    const signal=assess({input:raw,directorPause:pauseIntimacy(raw),previous:'两人接吻。'});
    assert.deepEqual(signal.channels,[]);
    assert.match(signal.guide,/收束亲密互动/);
  }
  for(const raw of ['停下。','我不舒服。','（我说导演：暂停亲密互动）','“导演：暂停亲密互动”','【私信·甲】导演：暂停亲密互动','导演：不要停止亲密互动','导演：暂停亲密互动是口令吗？']){
    assert.equal(pauseIntimacy(raw),false,raw);
  }
  for(const input of ['不要停下。','我不想停下来。','别放开我。']){
    assert.equal(holdPace(readTurn(input,[])),false,input);
    assert.ok(!assess({input,previous:'亲吻'}).reaction,input);
  }
});
test('场景提及此前退开的距离、拒绝任务和本轮人物反应分开处理',()=>{
  const ask=(input,scene='',previous='')=>assess({traits:pair('恋人','27岁'),name:'甲',input,scene,previous});
  assert.ok(!ask('（我低头又吻住她）','刚才退开的那点空隙已消失。').reaction);
  inStoryReaction(ask('（我退开）我想停下。','刚才退开的那半步仍然留着。'));
  assert.match(ask('我不太想掺和，你找别人吧。').guide,/提议被拒绝/);
  inStoryReaction(ask('我不想掺和。别碰我。'));
  inStoryReaction(ask('我不想掺和，你找别人吧。','','我想亲你。'));
});

test('有主语的单步与有序组合动作，只认已发生的记录',()=>{
  const match=(stage,p='甲')=>accomplishments([{enabled:true,subject:'甲',until:'通信',evidence:['打开了电台',['打开电台','发报完成']]}],stage,p,new Set()).size;
  for(const text of ['打算打开了电台','如果我打开了电台','我还没有打开了电台','她打开了电台','我看着她打开了电台','我开始打开电台','发报完成；我开始打开电台','我打开了电台吗？','我想象着自己打开了电台','我回答：我打开了电台','回忆上次我打开了电台'])assert.equal(match(text),0,text);
  assert.equal(match('我打开了电台','乙'),0);
  assert.equal(match('甲旁观乙打开了电台','甲'),0);
  assert.equal(match('甲目睹乙打开了电台','甲'),0);
  assert.equal(match('甲打开了电台','乙'),1);
  assert.equal(match('我打开了电台'),1);
  assert.equal(match('我开始打开电台；我发报完成，转身'),1);
  const action=stage=>lines=>accomplishments([{enabled:true,subject:'甲',until:'通信',evidence:[{recent:['电台'],action:'按下去'}]}],stage,'甲',new Set(),lines).size;
  const conversation=[[4,'乙',[{type:'dialogue',text:'电台已经复原。'}]]];
  assert.equal(action('我按下去')([]),0);
  assert.equal(action('我按下去')([[1,'乙',[{type:'thought',text:'电台'}]]]),0);
  assert.equal(action('我按下去')(conversation),1);
  assert.equal(action('我按下去的不是按钮')(conversation),0);
  assert.equal(action('我按下去')([...conversation,...Array(7).fill([2,'input','别的事情'])]),0);
});

test('同句带来的物件可以用简称完成动作，不能靠一个字、其他人或未遂动作结算',()=>{
  const match=(stage,evidence=['穿上红靴子','穿上了那双大红靴'],player='甲')=>
    accomplishments([{enabled:true,subject:'甲',until:'登台',evidence}],stage,player,new Set()).size;
  const action='我带着红靴到后台，脱下旧鞋穿上靴';
  assert.equal(match(action),1);
  assert.equal(match('我穿上了红靴'),1);
  assert.equal(match('我拿着礼帽走到窗边，戴上帽',['戴上礼帽']),1);
  assert.equal(match('我带着红靴到后台，脱下旧鞋穿上红靴子'),1);
  for(const s of ['我穿上靴','我穿上蓝靴','我带着蓝靴到后台，穿上靴','我拿着红靴，穿上靴带',
    '我带着红靴，试图穿上靴','我带着红靴到后台，没穿上靴','我带着红靴，给她穿上靴',
    '我拿着红靴，她穿上靴','我带着红靴到后台，秦禾脱下旧鞋穿上靴','我带着红靴，想象自己穿上靴',
    '假如'+action,'我说：“'+action+'”',action+'吗？',action+'之前','我带着红靴；我穿上靴']){
    assert.equal(match(s),0,s);
  }
  assert.equal(match(action,undefined,'乙'),0);
  assert.equal(match(action,['穿上红靴子']),0);
  assert.equal(match(action,[['拿起红靴','穿上红靴']]),0);
  assert.equal(match(action,[{recent:['后台'],action:'穿上红靴'}]),0);
});

test('不想再装镇定、装乖是描述心态，和明确提出停止分开',()=>{
  const ask=previous=>assess({traits:pair('恋人','27岁'),name:'甲',input:'我听到了。',previous});
  for(const line of ['我不想再装镇定了。','我不想装乖了。','我不想再装矜持。']){
    assert.ok(!ask(line).reaction,line);
    inStoryReaction(ask(line+'现在我不想继续。'),line);
  }
  inStoryReaction(ask('我不想再装作愿意了。'));
});
