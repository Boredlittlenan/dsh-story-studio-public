import {test} from 'node:test';
import assert from 'node:assert/strict';
import {StoryStore} from './story-store.mjs';
import {addressChange} from './address.mjs';

const role=id=>({owner:id,key:id,kind:'role',slot:'@role',body:id});
const scope=(target,scene='家里',use='direct')=>({target,scene,use});
const preset=(key,speaker,where,...names)=>addressChange({
  key,speaker,...where,forms:names.map((name,i)=>({name,when:i?'开玩笑':'平常'})),
  reason:'开局前的习惯',basis:'prior'
});
function prepare(t){
  const db=new StoryStore(':memory:');
  t.after(()=>db.close());
  db.create('story',{},[
    ...['father','child','peer'].map(role),
    preset('dad','child',scope('father'),'爸','爹'),
    preset('formal','child',scope('father','正式场合'),'父亲'),
    preset('mention','child',scope('father','正式场合','mention'),'我父亲'),
    preset('daughter','father',scope('child'),'阿青'),
    preset('office','child',scope('peer','公司'),'林工'),
    preset('first','child',scope('peer'),'阿林')
  ]);
  return db;
}
test('同一对人物分别选择日常、正式和转述称呼，方向独立',t=>{
  const db=prepare(t);
  const say=(actor,address)=>db.context('story',actor,{address});
  assert.match(say('child',scope('father')),/爸.*爹/);
  assert.doesNotMatch(say('child',scope('father')),/父亲|阿青|林工/);
  assert.match(say('child',scope('father','正式场合','mention')),/我父亲/);
  assert.doesNotMatch(say('child',scope('father','正式场合')),/爸|我父亲/);
  assert.match(say('father',scope('child')),/阿青/);
  assert.doesNotMatch(say('child',scope('father','陌生场合')),/爸|爹|父亲/);
  assert.doesNotMatch(say('peer',scope('father')),/父亲|爹|爸/);
  assert.doesNotMatch(db.context('story','child'),/爸|爹|林工|阿林/);
});
test('说过不等于改口，关系改变不自动替换称呼，旧存档按原时点读',t=>{
  const db=prepare(t);
  const send=(n,source,...events)=>db.commit('story',{expected:n-1,request:'r'+n,source,events});
  const who=scope('peer');
  const current=()=>db.addresses('story','child',who)[0].forms.map(f=>f.name);
  send(1,'dialogue',{owner:'child',kind:'speech',key:'line',body:'开玩笑时叫了一声大工程师。'});
  send(2,'director',{owner:'child',kind:'relationship',slot:'tie.peer',key:'wed',body:'结婚。'});
  assert.deepEqual(current(),['阿林']);
  const change={speaker:'child',...who,key:'agreedName',basis:'agreed',forms:[{name:'老婆',when:'两个人在家'},{name:'阿林',when:'认真说事'}],reason:'双方约定私下改口',links:['agreement']};
  assert.throws(()=>send(3,'director',addressChange(change)),/missing or private/);
  send(3,'director',{owner:'child',key:'agreement',kind:'observation',body:'约定称呼。'},addressChange(change));
  assert.deepEqual(current(),['老婆','阿林']);
  assert.equal(db.addresses('story','child',who,{history:true}).length,2);
  assert.deepEqual(db.addresses('story','peer',scope('child')),[]);
  assert.deepEqual(db.trace('story','child','agreedName').map(r=>r.key),['agreedName','agreement']);
  const work=db.context('story','child',{address:scope('peer','公司')});
  assert.match(work,/林工/);
  assert.doesNotMatch(work,/老婆|阿林/);
  db.fork('story','before',2);
  assert.equal(db.addresses('before','child',who)[0].forms[0].name,'阿林');
  const end=addressChange({...change,key:'stop',forms:[],links:[],basis:'player',reason:'玩家取消该场合的称呼'});
  assert.throws(()=>send(4,'director',end),/player confirmation/);
  send(4,'player',end);
  assert.deepEqual(current(),[]);
  assert.doesNotMatch(db.context('story','child',{address:who}),/老婆|阿林/);
});
test('拒绝无依据改口、重复候选或绕过保留字段',t=>{
  const db=prepare(t);
  assert.throws(()=>preset('dupe','child',scope('peer'),'阿林','阿林'),/invalid address form/);
  assert.throws(()=>addressChange({speaker:'child',key:'n',...scope('peer'),basis:'agreed',reason:'未证实',forms:[]}),/evidence/);
  assert.throws(()=>db.commit('story',{request:'bypass',source:'director',expected:0,events:[{owner:'child',kind:'profile',slot:'@address:abc',body:'x',key:'y'}]}),/reserved/);
});
