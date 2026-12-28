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
