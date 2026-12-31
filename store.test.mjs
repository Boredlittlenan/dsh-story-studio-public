import { test } from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,statSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {StoryStore} from "./story-store.mjs";


const role=(key,owner,body)=>({key,owner,body,slot:"@role",kind:"role"});
const change=(key,owner,kind,body,slot,links=[])=>({key,owner,kind,body,slot,links});

test("空白局，玩家补充，导演新建，失败回滚，重试去重",()=>{
  const store=new StoryStore(":memory:");
  try{
    store.create("empty");
    const user={request:"add",expected:0,source:"player",events:[role("A","a","我是店主。")]};
    store.commit("empty",user);
    assert.equal(store.commit("empty",user),1);
    assert.throws(()=>store.commit("empty",{...user,events:[]}),/conflict/);
    assert.throws(()=>store.commit("empty",{...user,request:"late"}),/stale/);
    store.commit("empty",{request:"npc",expected:1,source:"director",events:[role("B","b","我是来客。")]});
    assert.throws(()=>store.commit("empty",{request:"privacy",expected:2,source:"director",events:[
      change("p","a","observation","客房钥匙在茶壶里。"),
      change("q","b","hearsay","有人知道钥匙在哪里。",null,["p"])
    ]}),/private/);
    assert.equal(store.info("empty").tip,2);
    assert.deepEqual(store.trace("empty","@director","p"),[]);
    assert.throws(()=>store.context("empty","@director"),/unknown/);
    assert.throws(()=>store.context("empty","a",{maxChars:1}),/too large/);
    assert.doesNotMatch(store.context("empty","b"),/店主/);
  }finally{store.close()}
});

test("15 人，2,000 轮，离线重开，记忆修正，信息隔离，回到旧时点",t=>{
  const dir=mkdtempSync(join(tmpdir(),"load-test-")),file=join(dir,"pilot.sqlite");
  let store=new StoryStore(file);
  try{
    const ids=Array.from({length:15},(_,i)=>'person-'+i);
    const initial=ids.map(id=>role(id,id,id)),pack={};
    const [first,second,third,,fourth]=ids;
    const version=store.create('play',pack,initial);
    store.create('new',pack,initial);
    for(let n=1;n<=2000;n++){
      const events=[
        change("turn"+n,"@director","action","模拟剧情的原文记录 "+n+"。"+"桌面的通知灯又闪了一下。".repeat(32)),
        change("scene"+n,"@world","world","日期序号 "+n,"date"),
        change("line"+n,ids[n%15],"speech","第 "+n+" 次听到门口的脚步声。"+"雨点敲在玻璃上。".repeat(30))
      ];
      if(n===1)events.push(change("invite",first,"promise","欠他一份维修单。","cake"));
      if(n===3)events.push(change("note",third,"observation","我把糖包藏进了信封。"));
      if(n===16)events.push(change("hint",fourth,"observation","咖啡馆的那张脸很眼熟。"));
      if(n===17)events.push(change("guess",fourth,"belief","我猜她在大学时就在用化名。","identity",["hint"]));
      if(n===18)events.push(change("closer",fourth,"relationship","我想再靠近一点。","trust",["guess"]));
      if(n===120)events.push(change("plan","@director","plan","未发生的测试路线。"));
      if(n===1740)events.push(change("evidence",fourth,"hearsay","测试角色说那是另外一个身份。"),
        change("update",fourth,"correction","之前猜错了，技术细节不清楚。","identity",["guess","evidence"]),
        change("caution",fourth,"relationship","我得先听他亲口解释。","trust",["update","closer"]));
      if(n===1822)events.push(change("kept",first,"resolved","维修单已交给本人。","cake",["invite"]));
      store.commit("play",{source:"dialogue",request:"req"+n,expected:n-1,events});
      if(n===1000){store.close();store=new StoryStore(file);assert.match(store.context("play",first),/维修单/)}
    }
    store.close();store=new StoryStore(file);
    assert.equal(store.info("play").tip,2000);
    assert.equal(store.info("play").pack,version);
    assert.match(store.context("play",fourth),/之前猜错了/);
    assert.doesNotMatch(store.context("play",fourth),/我猜她|再靠近|测试路线|维修单已/);
    assert.match(store.context("play",third,{query:"糖包"}),/糖包/);
    for(const actor of ids){
      const ctx=store.context("play",actor,{query:"糖包"});
      if(actor!==third)assert.doesNotMatch(ctx,/糖包/);
      if(actor!==fourth)assert.doesNotMatch(ctx,/猜错了/);
      assert.doesNotMatch(ctx,/未发生的测试/);
      assert.ok(store.context("play",actor,{maxChars:1800}).length<=1800);
    }
    assert.deepEqual(store.trace("play",second,"caution"),[]);
    assert.equal(store.trace("play",fourth,"caution").length,6);
    assert.doesNotMatch(store.context("new",fourth),/之前猜错了|日期序号/);
    store.fork("play","alternate",1384);
    assert.match(store.context("alternate",fourth),/我猜她/);
    assert.match(store.context("alternate",first),/维修单/);
    assert.doesNotMatch(store.context("alternate",fourth),/猜错了|日期序号 2000/);
    store.commit("alternate",{source:"player",request:"change",expected:1384,events:[change("note2",third,"profile","已经离开办公室。","job")]});
    assert.doesNotMatch(store.context("play",third),/已经离开/);
    assert.match(store.context("play",first),/维修单已交/);
    t.diagnostic("SQLite file after restart and fork (bytes): "+statSync(file).size);
  }finally{
    store.close();
    rmSync(dir,{recursive:true,force:true});
  }
});

test('约定按交付物而非共同词结案，未完成、转述和其他收件人的取消都不生效',async()=>{
  const {trackCommitments,outstandingAfter}=await import('./commitments.mjs');
  const rows=['金钥匙','银钥匙'].map((object,i)=>({key:'outbox-'+i,peer:'a',kind:'observation',
    body:'等闭馆通知到了，我答应把'+object+'交给你。',n:1,pos:i,links:'[]'}));
  const open=trackCommitments([],rows);
  const observe=(body,peer='a')=>outstandingAfter(open,{key:'heard-1',peer,kind:'speech',body});
  assert.equal(open.length,2);
  for(const words of ['别取消金钥匙的约定。','金钥匙的约定取消了吗？','我已经把金钥匙交给你了。','如果取消金钥匙的约定就说一声。'])
    assert.deepEqual(observe(words),open,words);
  assert.deepEqual(observe('金钥匙的约定取消了。','b'),open);
  assert.deepEqual(observe('金钥匙的约定取消了。'),[open[1]]);
  const act=body=>trackCommitments(open,[{key:'said-1',kind:'action',body}]);
  for(const words of ['我已经看过银钥匙了。','我把金钥匙放在口袋里。','我正要把银钥匙交给你。','我还没把金钥匙交给你。','我拿着银钥匙，把雨伞交给你。','我稍后把金钥匙交给你。','我看着他把银钥匙交给你。'])
    assert.deepEqual(act(words),open,words);
  assert.deepEqual(act('我把金钥匙递给你。'),[open[1]]);
  assert.deepEqual(trackCommitments([],rows.concat({key:'said-1',kind:'action',body:'我把银钥匙交给你。'})),[open[0]]);
  assert.deepEqual(trackCommitments([],[{...rows[0],body:rows[0].body+'金钥匙的事取消了。'}]),[]);
});

test('报信只据当事人的确定条件，撤销和来源链接只结清对应的约定',async()=>{
  const {trackCommitments,promisedReport,outstandingAfter,confirms}=await import('./commitments.mjs');
  const rows=['改道通知','转运通知'].map((name,i)=>({key:'outbox-'+i,peer:'a',kind:'observation',
    body:'等收到'+name+'，我给你发消息。',n:i+1,pos:1,links:'[]'}));
  const open=trackCommitments([],rows);
  const witness=(...evidence)=>promisedReport(open,evidence);
  assert.equal(open.length,2);
  for(const line of ['我收到改道通知了吗？','我听说大家收到改道通知了。','他们还没收到改道通知。','预计会收到改道通知。','改道通知稍后公布。','门打开了，墙上写着改道通知。','收到改道通知之前先别走。'])
    assert.equal(witness(line),undefined,line);
  const cue='大厅收到改道通知。';
  assert.equal(witness(cue,'刚才是误报，没有收到改道通知。'),undefined);
  assert.equal(witness('还没收到改道通知。',cue).key,rows[0].key);
  assert.equal(confirms('并未收到改道通知。','收到改道通知'),false);
  assert.equal(confirms(cue,'收到改道通知'),true);
  assert.equal(confirms('【手机私信 · 我发给小江】改道通知已送达。','我发给小江'),false);
  const cancel=(body,list=open)=>outstandingAfter(list,{key:'heard-2',peer:'a',kind:'speech',body});
  assert.deepEqual(cancel('不用再通知我了。'),open);
  assert.deepEqual(cancel('转运通知不用再通知我了。',[open[0]]),[open[0]]);
  assert.deepEqual(cancel('改道通知不用再通知我了。还有别的事情吗？'),[open[1]]);
  assert.deepEqual(cancel('不用再通知我了。',[open[0]]),[]);
  const [bell]=trackCommitments([],[{...rows[0],body:'等交接铃响起，我会通知你。'}]);
  assert.deepEqual(cancel('不用再通知我末班车时间了。',[bell]),[bell]);
  assert.deepEqual(cancel('以后请别再提醒我啦！',[bell]),[]);
  const refusal=trackCommitments([],[{...rows[0],body:'等交接铃响起，我一定不通知你。'}]);
  assert.equal(promisedReport(refusal,['交接铃响起。']),undefined);
  const sent={key:'outbox-3',peer:'a',links:JSON.stringify([rows[0].key]),body:'改道通知到了，转运通知的事暂时算了。'};
  assert.deepEqual(trackCommitments(open,[sent]),[open[1]]);
});

test('约定的逐项了结、交付、回退、重演和记忆变更只影响对应分支',async t=>{
  const store=new StoryStore(':memory:');
  t.after(()=>store.close());
  store.create('story',{},[role('a','a','顾禾'),role('b','b','夏琳')]);
  const start=store.say(store.openStory('story'),{text:'记得分开交还。',hearers:['a','b']});
  const reply=(c,parts,replace)=>store.reply(c,{actor:'a',hearers:['b'],replace,generate:async()=>({text:parts[0].text,parts})});
  const promised=await reply(start,['金钥匙','银钥匙'].map(o=>({type:'dialogue',text:'我答应把'+o+'交给你。'})));
  const list=c=>store.commitments(c.branch,'a');
  const keys=c=>list(c).map(r=>r.key);
  const [gold,silver]=keys(promised);
  assert.equal(list(promised).length,2);
  assert.deepEqual(store.commitments(promised.branch,'b'),[]);
  const closed=store.dismissCommitment(promised,'a',gold);
  assert.deepEqual(keys(closed),[silver]);
  const changed=store.changeMemory(closed,'a',gold,'我答应把门票交给你。');
  assert.deepEqual(keys(changed),[gold,silver]);
  assert.deepEqual(keys(closed),[silver]);
  const restored=store.switchTo(changed,promised.branch);
  assert.deepEqual(keys(restored),[gold,silver]);
  const delivered=await reply(restored,[{type:'action',text:'我把银钥匙交给你。'}]);
  assert.deepEqual(keys(delivered),[gold]);
  const alternate=await reply(delivered,[{type:'action',text:'我把金钥匙交给你。'}],delivered.tip);
  assert.deepEqual(keys(alternate),[silver]);
  const edited=store.changeMemory(alternate,'a',gold,'我答应把铜钥匙交给你。');
  assert.deepEqual(keys(edited),[gold,silver]);
  const forgotten=store.changeMemory(edited,'a',silver,null);
  assert.deepEqual(keys(forgotten),[gold]);
  const back=store.rewind(store.switchTo(forgotten,delivered.branch),promised.tip);
  assert.deepEqual(keys(back),[gold,silver]);
});
