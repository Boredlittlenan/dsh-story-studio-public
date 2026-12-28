import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {StoryStore} from './story-store.mjs';
import {addressChange} from './address.mjs';

const role=id=>({owner:id,key:id,kind:'role',slot:'@role',body:id});
const where={target:'peer',scene:'家里',use:'direct'};
function open(s){
  s.create('book',{},[role('lead'),role('peer'),{key:'start',kind:'world',owner:'@world',slot:'location',body:'公司'}]);
  return s.say(s.openStory('book'),{text:'下班去哪里？',hearers:['lead']});
}
function first(){
  return {text:'去茶馆吃饭吧。',events:[
    {key:'door',kind:'world',owner:'@world',slot:'location',body:'茶馆'},
    {key:'secret',kind:'observation',owner:'lead',body:'信箱里有一封信。'},
    {key:'tie',kind:'relationship',slot:'tie.peer',owner:'lead',body:'更信任他了。'},
    {key:'heard',kind:'hearsay',owner:'peer',body:'收到新称呼。'},
    {key:'tag',kind:'profile',owner:'peer',slot:'job',body:'临时借调'},
    {key:'director',kind:'plan',owner:'@director',body:'旧分支伏笔'},
    {key:'promise',kind:'promise',owner:'lead',slot:'meeting',body:'相约周六'},
    role('aunt'),
    addressChange({key:'nickname',speaker:'lead',...where,basis:'agreed',reason:'双方约好',links:['tie'],forms:[{name:'小秦',when:'单独见面'}]})
  ]};
}
test('重生成保留输入，舍弃整组旧后果；可切回、重启、回退、编辑和嵌套分支',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'version-')),path=join(dir,'story.sqlite');
  let s=new StoryStore(path);
  t.after(()=>{s.close();rmSync(dir,{recursive:true,force:true})});
  let c=open(s);
  const sessions=new Set();
  c=await s.reply(c,{actor:'lead',generate:async d=>{sessions.add(d.sessionId);return first()}});
  c=s.say(c,{text:'这次我请客。',hearers:['lead']});
  const old=await s.reply(c,{actor:'lead',generate:async()=>({text:'就这么定了。'})});
  const alternate=await s.reply(old,{actor:'lead',replace:2,options:{address:where},generate:async d=>{
    sessions.add(d.sessionId);
    assert.match(d.context,/下班去哪里/);
    assert.match(d.context,/公司/);
    assert.doesNotMatch(d.context,/去茶馆|茶馆|信箱|临时借调|信任|小秦|相约|请客|定了/);
    return {text:'今天得留在公司。'};
  }});
  assert.equal(sessions.size,2);
  assert.deepEqual(s.transcript(alternate).map(x=>x.body),['下班去哪里？','今天得留在公司。']);
  assert.deepEqual(s.addresses(alternate.branch,'lead',where),[]);
  assert.throws(()=>s.context(alternate.branch,'aunt'),/unknown role/);
  assert.doesNotMatch(s.context(alternate.branch,'peer'),/借调|新称呼/);
  assert.deepEqual(s.trace(alternate.branch,'@director','director'),[]);
  assert.deepEqual(s.trace(alternate.branch,'lead','secret'),[]);
  assert.equal(s.addresses(old.branch,'lead',where)[0].forms[0].name,'小秦');
  assert.match(s.context(old.branch,'peer'),/借调/);
  s.close();s=new StoryStore(path);
  const again=s.cursor('book');
  assert.deepEqual(again,alternate);
  c=s.switchTo(again,old.branch);
  assert.equal(s.transcript(c).length,4);
  const undo=s.rewind(c,0);
  assert.deepEqual(s.transcript(undo),[]);
  assert.doesNotMatch(s.context(undo.branch,'lead'),/下班去哪里|请客/);
  const edited=s.say(undo,{text:'已经下班了。',hearers:['lead']});
  c=await s.reply(edited,{actor:'lead',generate:async()=>({text:'明天见。'})});
  c=await s.reply(c,{actor:'lead',replace:2,generate:async()=>({text:'回去吧。'})});
  assert.deepEqual(s.transcript(c).map(x=>x.body),['已经下班了。','回去吧。']);
  assert.equal(s.versions('book').length,4);
  assert.equal(s.transcript(s.switchTo(c,alternate.branch))[1].body,'今天得留在公司。');
});
test('损坏或取消的重生成不发布，迟到回复不能修改已切走的版本',async t=>{
  const s=new StoryStore(':memory:');t.after(()=>s.close());
  const original=await s.reply(open(s),{actor:'lead',generate:async()=>first()});
  await assert.rejects(s.reply(original,{actor:'lead',replace:2,generate:async()=>{throw Error('disconnect')}}),/disconnect/);
  await assert.rejects(s.reply(s.cursor('book'),{actor:'lead',replace:2,generate:async()=>({text:'废稿',events:[{key:'oops',owner:'lead',kind:'belief',body:'旧记忆',links:['secret']}]})}),/missing or private/);
  const c=s.cursor('book');
  assert.equal(c.branch,original.branch);
  assert.equal(s.versions('book').length,1);
  assert.equal(s.transcript(c)[1].body,first().text);
  let resolve,signal;
  const late=s.reply(c,{actor:'lead',replace:2,generate:d=>{signal=d.signal;return new Promise(done=>resolve=done)}});
  const rewind=s.rewind(s.cursor('book'),1);
  assert.ok(signal.aborted);
  const previous=s.switchTo(rewind,original.branch);
  resolve({text:'迟到消息'});
  await assert.rejects(late,/abort/i);
  assert.equal(s.transcript(previous)[1].body,first().text);
  assert.throws(()=>s.say(original,{text:'stale'}),/stale story/);
  s.create('other');
  assert.throws(()=>s.switchTo(previous,'other'),/unrelated/);
});
test('只重生成第二个角色时保留前一个人的回复；导演私语不可见',async t=>{
  const s=new StoryStore(':memory:');t.after(()=>s.close());
  let c=open(s);
  c=await s.reply(c,{actor:'lead',generate:async()=>first()});
  c=s.say(c,{text:'导演的秘密要求'});
  c=await s.reply(c,{actor:'peer',generate:async()=>({text:'旧的次要台词'})});
  c=await s.reply(c,{actor:'peer',replace:4,generate:async({context})=>{
    assert.doesNotMatch(context,/秘密要求|信箱|旧的次要台词/);
    assert.match(context,/收到新称呼/);
    return {text:'再试一次。'};
  }});
  assert.equal(s.transcript(c)[1].body,first().text);
  assert.equal(s.transcript(c)[3].body,'再试一次。');
});

test('同一场景按旁观者和身份筛选，回复按人重算，当前台词不被历史搜索挤走',async t=>{
  const s=new StoryStore(':memory:');t.after(()=>s.close());
  s.create('party',{},[role('lead'),role('peer'),role('guest'),
    addressChange({key:'terms',speaker:'peer',target:'lead',use:'direct',scene:'晚宴',basis:'prior',reason:'约定的身份与称呼',forms:[
      {name:'小方',when:'可以私下说话',if:{旁人:false,身份:'本人'}},
      {name:'组长',when:'以项目成员身份出现',if:{身份:'项目成员'}},
      {name:'方女士',when:'礼貌问候'}
    ]})]);
  let c=s.say(s.openStory('party'),{text:'今晚有个问题。',hearers:['lead','peer']});
  c=await s.reply(c,{actor:'lead',hearers:['peer'],generate:async()=>({text:'还记得上次的约定吗？'})});
  const before=c;
  const opts={query:'没有的关键词',address:{scene:'晚宴',use:'direct',target:'lead',facts:{身份:'本人'}}};
  assert.doesNotMatch(s.context(c.branch,'guest'),/约定|今晚/);
  assert.match(s.context(c.branch,'peer',{address:{...opts.address,facts:{旁人:false,身份:'本人'}}}),/小方/);
  const ctx=s.context(c.branch,'peer',{address:{...opts.address,facts:{旁人:true,身份:'项目成员'}}});
  assert.match(ctx,/组长/);assert.doesNotMatch(ctx,/小方/);
  await assert.rejects(s.reply(c,{actor:'peer',options:{maxChars:18},generate:()=>assert.fail()}),/live dialogue too large/);
  c=await s.reply(c,{actor:'peer',options:opts,generate:async({context})=>{
    assert.match(context,/今晚.*\n.*还记得/);
    assert.match(context,/方女士/);
    assert.doesNotMatch(context,/小方|组长/);
    return {text:'方女士，当然记得。'};
  }});
  await assert.rejects(s.reply(c,{actor:'lead',replace:3,generate:()=>assert.fail()}),/this actor/);
  assert.equal(s.transcript(c)[2].actor,'peer');
  c=s.rewind(c,before.tip);
  assert.throws(()=>s.openStory(c.branch),/original story root/);
  assert.match(s.context(c.branch,'peer'),/还记得/);
  assert.doesNotMatch(s.context(c.branch,'peer'),/当然记得/);
});
